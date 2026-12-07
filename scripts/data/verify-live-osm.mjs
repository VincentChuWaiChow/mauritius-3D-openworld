// Compare the data map.html draws with live OpenStreetMap, through Overpass.
// Read-only and network-dependent, so not part of npm test. Run from the repo root:
//   NODE_USE_ENV_PROXY=1 node scripts/data/verify-live-osm.mjs [interpreter URL] [cache dir]
// The first argument defaults to the main Overpass server; any mirror works. Failed
// requests (network errors, 429, 5xx) are retried up to 3 times.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {project} from '../../src/explorer/core/geo.js';
import {townLabels} from '../../src/map/build-map.js';
import {fetchWithRetry} from './fetch-retry.mjs';
const endpoint=process.argv[2]||'https://overpass-api.de/api/interpreter';
const read=file=>JSON.parse(fs.readFileSync(new URL('../../public/explorer/'+file,import.meta.url)));
const osm=read('mauritius-osm.json'),{places}=read('places.json');
const cache=process.argv[3]||fs.mkdtempSync(path.join(os.tmpdir(),'osm-verify-'));fs.mkdirSync(cache,{recursive:true});
const BBOX='-20.56,57.28,-19.95,57.83';

async function overpass(name,query){
  const file=path.join(cache,name+'.json');
  if(fs.existsSync(file))return JSON.parse(fs.readFileSync(file));
  const res=await fetchWithRetry(endpoint,{method:'POST',headers:{'User-Agent':'osm-data-check/1.0','Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(query)},{log:note=>console.error(`${name}: ${note}`)});
  if(!res.ok)throw new Error(name+': HTTP '+res.status);
  const json=await res.json();
  // Overpass reports a query that ran out of time or memory in a 200 reply; don't cache partial data.
  if(/runtime error/.test(json.remark||''))throw new Error(name+': '+json.remark);
  fs.writeFileSync(file,JSON.stringify(json));
  await new Promise(r=>setTimeout(r,2000)); // be gentle with a shared mirror
  return json;
}
const m=p=>{const {x,z}=project(p);return [x*10,-z*10];}; // metres, north up
const quantile=(a,q)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(q*s.length))];};
const fmt=a=>`median ${quantile(a,.5).toFixed(1)} m, p95 ${quantile(a,.95).toFixed(1)} m, max ${Math.max(...a).toFixed(1)} m`;

// Segment index on a 500 m grid for nearest-segment distances.
function segIndex(lines){
  const cell=500,grid=new Map();
  for(const line of lines)for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i];
    for(let gx=Math.floor(Math.min(a[0],b[0])/cell);gx<=Math.floor(Math.max(a[0],b[0])/cell);gx++)
      for(let gy=Math.floor(Math.min(a[1],b[1])/cell);gy<=Math.floor(Math.max(a[1],b[1])/cell);gy++){
        const k=gx+','+gy;if(!grid.has(k))grid.set(k,[]);grid.get(k).push([a,b]);
      }
  }
  return p=>{
    let best=Infinity;
    for(let r=0;r<40&&best>(r-1)*cell;r++){
      const cx=Math.floor(p[0]/cell),cy=Math.floor(p[1]/cell);
      for(let gx=cx-r;gx<=cx+r;gx++)for(let gy=cy-r;gy<=cy+r;gy++){
        if(Math.max(Math.abs(gx-cx),Math.abs(gy-cy))!==r)continue;
        for(const [a,b] of grid.get(gx+','+gy)||[]){
          const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
          best=Math.min(best,Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy));
        }
      }
    }
    return best;
  };
}
const length=line=>{let s=0;for(let i=1;i<line.length;i++)s+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);return s;};

// 1. Towns: the labels the map draws, matched by OSM id.
const live=await overpass('places',`[out:json][timeout:60];(node["place"~"^(city|town)$"](${BBOX});way["place"~"^(city|town)$"](${BBOX}););out center tags;`);
const liveById=new Map(live.elements.map(e=>[e.type[0]+e.id,e]));
const labelled=places.filter(p=>p.kind==='city'||p.kind==='town');
console.log(`\n== Towns: ${townLabels(places).length} labels; live OSM has ${live.elements.length} city/town features in the bbox`);
const townRows=[];
for(const p of labelled){
  const e=liveById.get(p.id);
  if(!e){townRows.push(`  MISSING in live OSM: ${p.name} (${p.id})`);continue;}
  const c=e.type==='node'?[e.lon,e.lat]:[e.center.lon,e.center.lat],a=m(p.center),b=m(c);
  const d=Math.hypot(a[0]-b[0],a[1]-b[1]),issues=[];
  if(e.tags.place!==p.kind)issues.push(`kind ${p.kind}→${e.tags.place}`);
  if(e.tags.name!==p.name)issues.push(`name "${p.name}"→"${e.tags.name}"`);
  townRows.push(`  ${p.name.padEnd(26)} moved ${d.toFixed(1).padStart(7)} m ${issues.join('; ')}`);
}
console.log(townRows.join('\n'));
const unlabelled=live.elements.filter(e=>!labelled.some(p=>p.id===e.type[0]+e.id));
console.log(`  live city/town not labelled: ${unlabelled.map(e=>`${e.tags.name} (${e.tags.place}, ${e.type[0]}${e.id})`).join(', ')||'none'}`);

// 2. Coastline, both directions.
const coast=await overpass('coastline',`[out:json][timeout:120];way["natural"="coastline"](${BBOX});out geom;`);
const liveLines=coast.elements.map(w=>w.geometry.map(g=>m([g.lon,g.lat])));
const bundledRings=osm.land.map(r=>r.map(m));
const toLive=segIndex(liveLines),toBundled=segIndex(bundledRings);
const fwd=bundledRings.flat().map(toLive);
const box=bundledRings.flat().reduce((b,[x,y])=>({x0:Math.min(b.x0,x),x1:Math.max(b.x1,x),y0:Math.min(b.y0,y),y1:Math.max(b.y1,y)}),{x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity});
const inside=([x,y])=>x>=box.x0-2000&&x<=box.x1+2000&&y>=box.y0-2000&&y<=box.y1+2000;
const liveVerts=liveLines.flat().filter(inside),back=liveVerts.map(toBundled);
console.log(`\n== Coastline: bundled ${osm.land.length} rings / ${fwd.length} vertices; live ${coast.elements.length} ways / ${liveVerts.length} vertices near the island`);
console.log(`  bundled vertex → nearest live coast: ${fmt(fwd)}`);
console.log(`  live vertex → nearest bundled coast: ${fmt(back)}`);
const far=liveLines.filter(l=>l.some(inside)).map(l=>({l,d:Math.max(...l.filter(inside).map(toBundled))})).filter(x=>x.d>250);
console.log(`  live coastline ways more than 250 m from any bundled ring: ${far.length}` + (far.length?` (largest gap ${Math.max(...far.map(x=>x.d)).toFixed(0)} m; total ${(far.reduce((s,x)=>s+length(x.l),0)/1000).toFixed(1)} km of coast)`:''));
const fwdFar=fwd.filter(d=>d>250).length;
console.log(`  bundled vertices more than 250 m from live coast: ${fwdFar}`);
const area=r=>{let s=0;for(let i=1;i<r.length;i++)s+=r[i-1][0]*r[i][1]-r[i][0]*r[i-1][1];return Math.abs(s/2)/1e4;};
const omitted=far.filter(x=>x.l.length>3&&x.l[0].join()===x.l.at(-1).join()).map(x=>area(x.l));
console.log(`  bundled ring areas: ${bundledRings.map(r=>area(r).toFixed(1)).join(', ')} ha`);
console.log(`  omitted closed islets: ${omitted.length}, largest ${Math.max(...omitted).toFixed(1)} ha; open pieces: ${far.length-omitted.length}`);

// 3. Main roads by way id, kind and length.
const roads=await overpass('roads',`[out:json][timeout:180];way["highway"~"^(trunk|primary|secondary)$"](${BBOX});out geom tags;`);
const liveRoads=new Map(roads.elements.map(w=>[w.id,w]));
const bundled=new Map(osm.mainRoads.map(r=>[r.id,r]));
let same=0,kindChanged=[],gone=[],geomDiff=[];
for(const [id,r] of bundled){
  const w=liveRoads.get(id);
  if(!w){gone.push(id);continue;}
  if(w.tags.highway!==r.kind)kindChanged.push(`${id} ${r.kind}→${w.tags.highway}`);else same++;
  const lr=w.geometry.map(g=>m([g.lon,g.lat])),br=r.points.map(m);
  geomDiff.push(Math.abs(length(lr)-length(br)));
}
const added=[...liveRoads.keys()].filter(id=>!bundled.has(id));
const kinds=['trunk','primary','secondary'];
console.log(`\n== Main roads: bundled ${bundled.size} ways, live ${liveRoads.size} in the bbox`);
console.log(`  same id and kind: ${same}; kind changed: ${kindChanged.length}; missing from live (deleted, merged or split): ${gone.length}; new in live: ${added.length}`);
if(kindChanged.length)console.log('  kind changes: '+kindChanged.slice(0,10).join(', ')+(kindChanged.length>10?' …':''));
console.log(`  per-way length difference on shared ids: ${fmt(geomDiff)}`);
for(const k of kinds){
  const b=osm.mainRoads.filter(r=>r.kind===k).reduce((s,r)=>s+length(r.points.map(m)),0)/1000;
  const l=roads.elements.filter(w=>w.tags.highway===k).reduce((s,w)=>s+length(w.geometry.map(g=>m([g.lon,g.lat]))),0)/1000;
  console.log(`  ${k.padEnd(9)} bundled ${b.toFixed(1)} km, live ${l.toFixed(1)} km (${((l-b)/b*100).toFixed(1)}%)`);
}
console.log(`\nLive data timestamp: ${roads.osm3s?.timestamp_osm_base}; bundled extract: ${osm.extracted}`);
