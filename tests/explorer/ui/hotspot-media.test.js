import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {hotspotPlaceId,mediaFor,verificationText,withHotspots} from '../../../src/explorer/ui/hotspot-media.js';
import {searchPlaces} from '../../../src/explorer/ui/search.js';
import {LANDMARKS,withLandmarks} from '../../../src/explorer/world/landmarks.js';

const file=path=>new URL('../../../'+path,import.meta.url);
const json=path=>JSON.parse(readFileSync(file(path),'utf8'));
const register=json('public/explorer/hotspots/index.json');
const source=json('scripts/data/hotspots-source.json');
const places=json('public/explorer/places.json').places;
const hotspots=register.hotspots;

function meters([lon1,lat1],[lon2,lat2]){
 const r=Math.PI/180,h=Math.sin((lat2-lat1)*r/2)**2+Math.cos(lat1*r)*Math.cos(lat2*r)*Math.sin((lon2-lon1)*r/2)**2;
 return 2*6371008.8*Math.asin(Math.sqrt(h));
}

test('the register is built from the curated source and covers every entry once',()=>{
 assert.deepEqual(hotspots.map(h=>h.id),source.hotspots.map(h=>h.id));
 assert.equal(new Set(hotspots.map(h=>h.id)).size,hotspots.length);
 assert.equal(new Set(hotspots.map(hotspotPlaceId)).size,hotspots.length,'one hotspot per OSM feature');
});

test('verification status follows the documented distance rule',()=>{
 const {pointMeters,areaMeters}=register.rule;
 for(const h of hotspots){
  if(!h.wikidata){assert.equal(h.status,'single-source',h.id);assert.equal(h.agreementMeters,null);continue;}
  const d=Math.round(meters(h.osm.center,h.wikidata.center));
  assert.ok(Math.abs(d-h.agreementMeters)<=1,`${h.id}: ${d} vs ${h.agreementMeters}`);
  assert.equal(h.status,d<=(h.areaFeature?areaMeters:pointMeters)?'verified':'review',h.id);
  if(h.status!=='verified'||h.areaFeature)assert.ok(h.notes||h.status==='verified',`${h.id} explains its gap`);
 }
});

test('every hotspot OSM coordinate matches the bundled map data',()=>{
 const index=json('public/explorer/tiles/index.json'),pilot=json('public/explorer/pilot/port-louis/source-overpass.json').elements;
 const known=new Map([...places,...LANDMARKS].map(p=>[p.id,p.center]));
 for(const h of hotspots){
  const id=hotspotPlaceId(h);
  if(known.has(id)){assert.ok(meters(known.get(id),h.osm.center)<5,id);continue;}
  const element=pilot.find(e=>e.type===h.osm.type&&e.id===h.osm.id);
  if(element?.bounds){
   const b=element.bounds,[lon,lat]=h.osm.center;
   assert.ok(lon>=b.minlon&&lon<=b.maxlon&&lat>=b.minlat&&lat<=b.maxlat,`${id} lies inside its pilot outline`);continue;
  }
  const [lon,lat]=h.osm.center,key=Math.floor((lon-index.origin[0])*index.cellsPerDegree)+'_'+Math.floor((lat-index.origin[1])*index.cellsPerDegree);
  const building=json(`public/explorer/${index.overrides?.[key]??'tiles/'+key+'.json'}`).buildings.find(b=>b.id===h.osm.id);
  assert.ok(building,`${id} is in street tile ${key}`);
  const centroid=[0,1].map(i=>building.points.reduce((s,p)=>s+p[i],0)/building.points.length);
  assert.ok(meters(centroid,h.osm.center)<10,id);
 }
});

test('photos are freely licensed, credited and shipped; CGI is labelled and tied to its photo',()=>{
 const free=/^(CC0|Public domain|CC BY(-SA)? [0-9.]+( de)?|FAL)$/;
 for(const h of hotspots){
  assert.ok(h.sources.length&&h.sources.every(s=>s.url.startsWith('https://')&&s.label),h.id);
  if(h.photo){
   assert.match(h.photo.license,free,h.id);assert.ok(h.photo.author&&h.photo.page.startsWith('https://commons.wikimedia.org/wiki/File:'),h.id);
  }
  if(h.cgi){
   assert.ok(h.photo,`${h.id}: CGI needs its reference photo`);
   assert.match(h.cgi.label,/AI-generated/);assert.match(h.cgi.label,/inferred/);assert.ok(h.cgi.qa&&h.cgi.prompt&&h.cgi.jobId,h.id);
   assert.ok(h.cgi.license.includes(h.photo.license),`${h.id}: CGI shares the photo licence`);
  }
  for(const media of [h.photo,h.cgi].filter(Boolean)){
   const path=file('public/explorer/'+media.src);
   assert.ok(existsSync(path),media.src);
   const head=readFileSync(path).subarray(0,12).toString('latin1');
   assert.ok(head.startsWith('RIFF')&&head.endsWith('WEBP'),`${media.src} is WebP`);
   assert.ok(statSync(path).size<=200_000,`${media.src} stays small`);
  }
 }
 const total=hotspots.flatMap(h=>[h.photo,h.cgi]).filter(Boolean).reduce((s,m)=>s+statSync(file('public/explorer/'+m.src)).size,0);
 assert.ok(total<=3_000_000,`hotspot media total ${total} bytes`);
});

test('hotspots join search by OSM id, keeping landmark scenery and disclaimers',()=>{
 const merged=withHotspots(withLandmarks(places),hotspots);
 assert.equal(merged.length,new Set(merged.map(p=>p.id)).size);
 const morne=merged.find(p=>p.id==='n828423453');
 assert.equal(morne.scenery,'mountain');assert.match(morne.description,/illustrative/);assert.equal(morne.hotspot.id,'le-morne-brabant');
 // OSM also has a separate 'Aapravasi Ghat' museum node; both stay searchable.
 const ghat=searchPlaces(merged,'Aapravasi').find(p=>p.hotspot);
 assert.equal(ghat.hotspot.id,'aapravasi-ghat');assert.equal(ghat.kind,'tourist hotspot');assert.match(ghat.description,/1849/);
 assert.ok(searchPlaces(merged,'tourist hotspot').length>=5);
 assert.deepEqual(withHotspots(places,undefined).length,places.length,'a missing register leaves search unchanged');
});

test('media mode picks the photo, the labelled CGI or nothing',()=>{
 const ghat=hotspots.find(h=>h.id==='aapravasi-ghat'),market=hotspots.find(h=>h.id==='central-market');
 assert.equal(mediaFor(ghat,'off'),null);
 const photo=mediaFor(ghat,'photo'),cgi=mediaFor(ghat,'cgi');
 assert.equal(photo.src,'hotspots/photos/aapravasi-ghat.webp');assert.equal(photo.ai,false);assert.match(photo.credit,/Suyash Dwivedi · CC BY-SA 4.0/);
 assert.equal(cgi.src,'hotspots/cgi/aapravasi-ghat.webp');assert.equal(cgi.ai,true);assert.match(cgi.alt,/AI-generated/);assert.match(cgi.credit,/Reference photo/);
 assert.match(mediaFor(market,'photo').missing,/No freely licensed photo/);
 assert.match(mediaFor(market,'cgi').missing,/no usable reference photo/);
});

test('verification wording states what was and was not checked',()=>{
 assert.match(verificationText({status:'verified',agreementMeters:9}),/agree within 9 m/);
 assert.match(verificationText({status:'verified',agreementMeters:1078,areaFeature:true}),/large area.*1078 m apart/);
 assert.match(verificationText({status:'review',agreementMeters:3700}),/needs review.*3700 m/);
 assert.match(verificationText({status:'single-source'}),/OpenStreetMap only/);
});
