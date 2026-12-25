import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {project} from '../../../src/explorer/core/geo.js';
import {LANDMARKS} from '../../../src/explorer/world/landmarks.js';
import {COLUMNS,PICTURES,Picture,ROWS,faces,index,picturePen,position,read,serve,surface} from './island-files.js';
import {applyRelief,loadIsland} from '../../../src/explorer/world/island.js';
import {THEMES,applyTheme} from '../../../src/explorer/world/style.js';
import * as THREE from 'three';
const coast=JSON.parse(readFileSync(new URL('../../../public/explorer/mauritius-osm.json',import.meta.url))).land.map(ring=>ring.slice(0,-1).map(project));
const metres=(x,z)=>surface.sceneHeight({x,z})*10;
const place=name=>project(LANDMARKS.find(site=>site.name===name).center);
// Heights on a one-unit grid around a landmark, as [distance, metres].
function around(name,radius){
 const {x,z}=place(name),out=[];
 for(let i=-radius;i<=radius;i++)for(let j=-radius;j<=radius;j++)if(Math.hypot(i,j)<=radius)out.push([Math.hypot(i,j),metres(x+i,z+j)]);
 return out;
}
const highest=list=>Math.max(...list.map(p=>p[1])),lowest=list=>Math.min(...list.map(p=>p[1]));
test('the shipped island is the one its index describes, within its download budget',()=>{
 let bytes=0;
 for(const [name,hash] of Object.entries(index.sha256)){const file=read(name);bytes+=file.length;assert.equal(createHash('sha256').update(file).digest('hex'),hash,name);}
 assert.equal(read('relief.bin').length,index.vertices*6+index.triangles*6);
 const sent=bytes-read('relief.bin').length+gzipSync(read('relief.bin')).length; // Web servers compress all but the pictures.
 assert.ok(sent<800_000,`${sent} bytes`);
});
test('relief covers the mapped land once, face up, down to the mapped coastline at sea level',()=>{
 let area=0;
 for(let i=0;i<faces.length;i+=3){
  const [a,b,c]=[0,1,2].map(n=>position.subarray(faces[i+n]*3,faces[i+n]*3+3)),up=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
  assert.ok(up>0,`Triangle ${i/3} faces down or has no area`);area+=up/2;
 }
 const mapped=coast.reduce((sum,ring)=>sum+Math.abs(ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p.x*q.z-q.x*p.z;},0))/2,0);
 assert.ok(Math.abs(area/mapped-1)<.002,`${area} of ${mapped}`);
 const shore=new Set(),near=[-1,0,1];
 for(let i=0;i<position.length;i+=3)if(position[i+1]===0)shore.add(Math.round(position[i]*10)+','+Math.round(position[i+2]*10));
 for(const {x,z} of coast.flat())assert.ok(near.some(i=>near.some(j=>shore.has(Math.round(x*10)+i+','+(Math.round(z*10)+j)))),`Coast point ${x},${z}`);
});
test('the three highest summits reach their published heights',()=>{
 const summits=[[57.40778,-20.40889,828],[57.55472,-20.19250,820],[57.52889,-20.19833,812]]; // Piton, Pieter Both, Le Pouce.
 for(const [lon,lat,published] of summits){const {x,z}=project([lon,lat]);assert.ok(Math.abs(metres(x,z)-published)<1,`${metres(x,z)} m, not ${published}`);}
 let top=0;for(let i=0;i<position.length;i+=3)if(position[i+1]>position[top+1])top=i;
 const {x,z}=project(summits[0]);
 assert.ok(Math.hypot(position[top]-x,position[top+2]-z)<1&&Math.abs(position[top+1]*10-828)<1,`Highest point ${position[top+1]*10} m at ${position[top]},${position[top+2]}`);
});
test('crater, gorge and sacred lake keep their published shape',()=>{
 assert.ok(highest(around('Le Morne Brabant',30))>=500);
 const crater=around('Trou aux Cerfs',20),floor=lowest(crater.filter(([d])=>d<6)),rim=crater.filter(([d])=>d>14);
 assert.ok(highest(rim)-floor>70&&rim.filter(([,h])=>h-floor>50).length>rim.length*.9,'A bowl with a rim all round');
 const falls=around('Chamarel Waterfall',10);assert.ok(highest(falls)-lowest(falls)>85);
 const {x:cx,z:cz}=place('Ganga Talao'),lake=index.lakes.find(({rings:[shore]})=>Math.hypot(shore[0]-cx,shore[1]-cz)<30);
 assert.ok(lake.level>64&&lake.level<67&&lake.rings.length===2,'A lake with its islet');
});
test('lakes lie flat in the relief at their own level',()=>{
 assert.ok(index.lakes.length>=20);
 for(const {level,rings:[shore]} of index.lakes)for(let i=0;i<shore.length;i+=2)assert.ok(Math.abs(metres(shore[i],shore[i+1])/10-level)<.5,`${shore[i]},${shore[i+1]}`);
});
// The app's own loader on the shipped files, with stand-ins for the pictures.
async function shipped(pictures=PICTURES){
 const before={fetch,Image:globalThis.Image,document:globalThis.document};
 Object.assign(globalThis,{fetch:serve,Image:Picture,document:{createElement(){const pen=picturePen(pictures);return {getContext:()=>pen};}}});
 try{return await loadIsland('explorer/');}finally{Object.assign(globalThis,before);}
}
const island=await shipped(),[ocean,terrain,lakes]=island.group.children,[x0,z0,x1,z1]=index.bounds;
const below=(object,{x,z})=>new THREE.Raycaster(new THREE.Vector3(x,1000,z),new THREE.Vector3(0,-1,0)).intersectObject(object)[0];
const box=object=>new THREE.Box3().setFromObject(object),hex=color=>'#'+color.getHexString();
const pixel=(texture,n)=>'#'+[...texture.image.getContext().data.subarray(n*4,n*4+3)].map(v=>v.toString(16).padStart(2,'0')).join('');
test('plants grow on the ground they are drawn on, in the colours of the theme',()=>{
 // The first picture row is the north, its first column the west.
 const cell=(column,row)=>island.coverAt({x:x0+(column+.5)*(x1-x0)/COLUMNS,z:z0+(row+.5)*(z1-z0)/ROWS});
 assert.deepEqual([cell(0,0),cell(8,0),cell(9,0),cell(0,1)],[{kind:'sea',tone:0},{kind:'forest',tone:0},{kind:'forest',tone:1/7},{kind:'grass',tone:0}]);
 assert.deepEqual(island.coverAt({x:x0-1,z:0}),{kind:'sea',tone:0});
 const {position:at,uv}=terrain.geometry.attributes,seen=new Set();
 for(const id of ['little','dusk']){
  applyTheme({colors:{},scene:{background:new THREE.Color()},island},id);
  for(let i=0;i<at.count;i+=7){
   const {kind,tone}=island.coverAt({x:at.getX(i),z:at.getZ(i)});if(kind==='sea'||kind==='lake')continue; // Lakes follow their outline.
   const column=Math.floor(uv.getX(i)*COLUMNS),row=Math.floor((1-uv.getY(i))*ROWS),[from,to]=THEMES[id].ground[kind]; // A texture starts at the bottom.
   assert.equal(pixel(terrain.material[0].map,row*COLUMNS+column),hex(new THREE.Color(from).lerp(new THREE.Color(to),tone)),`${kind} at ${at.getX(i)},${at.getZ(i)}`);seen.add(kind);
  }
  assert.equal(hex(lakes.material.color),THEMES[id].ground.lake[1]);assert.equal(hex(terrain.material[1].color),THEMES[id].ground.rock[1]);
  const depths=THEMES[id].sea;assert.equal(pixel(ocean.material.map,0),depths[0][1]);assert.equal(pixel(ocean.material.map,127),depths.at(-1)[1]);
  assert.equal(depths[0][1],THEMES[id].water,'The sea runs on into the background');
 }
 assert.deepEqual([...seen].sort(),index.kinds.filter(kind=>kind!=='sea'&&kind!=='lake').sort());
});
test('where a browser hides what it drew, a plain green island lies in a plain blue sea',async()=>{
 const noise=n=>n*37%251,hidden=await shipped({land:noise,sea:noise}),[plain]=hidden.group.children,water=[];
 for(let x=x0;x<x1;x+=97)for(let z=z0;z<z1;z+=97)if(hidden.surface.under({x,z})&&hidden.coverAt({x,z}).kind!=='lake')assert.equal(hidden.coverAt({x,z}).kind,'grass');
 hidden.paint(THEMES.little);for(let n=0;n<COLUMNS*ROWS;n++)water.push(pixel(plain.material.map,n));
 assert.deepEqual(new Set(water),new Set([THEMES.little.water]));
});
test('bare rock covers the steep triangles, and the relief takes part in the shadows',()=>{
 const [land,cliff]=terrain.geometry.groups;
 assert.deepEqual([land.start,land.count,land.materialIndex],[0,cliff.start,0]);assert.deepEqual([cliff.count,cliff.materialIndex],[index.cliffs*3,1]);
 for(let i=cliff.start;i<cliff.start+cliff.count;i+=3){
  const {normal}=new THREE.Plane().setFromCoplanarPoints(...[0,1,2].map(n=>new THREE.Vector3().fromArray(position,faces[i+n]*3)));
  assert.ok(Math.hypot(normal.x,normal.z)/normal.y>.7,`Triangle ${i/3} is no cliff`);
 }
 assert.ok(terrain.castShadow&&terrain.receiveShadow&&terrain.geometry.attributes.normal,'The shadow bias needs normals');
});
test('the sea reaches past the island on all sides and lies under all of it',()=>{
 const sea=box(ocean),margin=index.seaMargin-.01;
 assert.ok(sea.min.x<=x0-margin&&sea.max.x>=x1+margin&&sea.min.z<=z0-margin&&sea.max.z>=z1+margin);
 assert.ok(sea.max.y<0&&box(terrain).min.y>=0&&box(lakes).min.y>0);
 assert.ok(ocean.renderOrder<0&&!ocean.material.depthWrite,'Drawn first and without depth, it cannot hide the waves just above it');
 const corner=below(ocean,{x:sea.min.x+1,z:sea.min.z+1});
 assert.ok(corner.uv.x<.01&&corner.uv.y>.99,'Its picture starts in the north-west');
 for(const {map} of [ocean.material,terrain.material[0]])assert.equal(map.colorSpace,THREE.SRGBColorSpace);
});
test('an islet is land, the water around it is lake',()=>{
 const {rings:[,islet]}=index.lakes.find(lake=>lake.rings.length===2&&Math.hypot(lake.rings[0][0]-place('Ganga Talao').x,lake.rings[0][1]-place('Ganga Talao').z)<30);
 const middle=[0,1].map(axis=>islet.filter((_,i)=>i%2===axis).reduce((sum,v,_,all)=>sum+v/all.length,0)),off=share=>({x:middle[0]+(islet[0]-middle[0])*share,z:middle[1]+(islet[1]-middle[1])*share});
 assert.notEqual(island.coverAt(off(0)).kind,'lake');assert.equal(island.coverAt(off(1.3)).kind,'lake');
 assert.ok(!below(lakes,off(0))&&below(lakes,off(1.3)),'drawn as counted');
});
test('the relief switch flattens land and lakes, and the 2D fallback stays flat',()=>{ // No assert.equal: a failure would print the island.
 const toggle={checked:true},before=globalThis.document,ctx={island,software:false};globalThis.document={getElementById:id=>id==='terrain-enabled'?toggle:{}};
 try{
  applyRelief(ctx);assert.ok(ctx.surface===island.surface&&box(terrain).max.y>82&&box(lakes).max.y>50);
  toggle.checked=false;applyRelief(ctx);assert.ok(ctx.surface===null);
  assert.ok(box(terrain).max.y<box(lakes).min.y&&box(lakes).max.y<.1,'Lakes lie on the flat land');
  toggle.checked=true;ctx.software=true;applyRelief(ctx);assert.ok(ctx.surface===null&&toggle.disabled);
 }finally{globalThis.document=before;}
});
test('the 2D fallback paints land inside the coast only, and none where its picture is out of view',()=>{
 globalThis.Path2D=class{moveTo(){}lineTo(){}closePath(){}};
 const calls=seen=>{const names=[];island.drawLand(new Proxy({},{get:(_,name)=>()=>names.push(name),set:()=>true}),[],seen);return names;};
 const [x0,z0,x1,z1]=index.bounds;
 assert.deepEqual(calls(index.bounds),['save','clip','drawImage','restore','fill']);
 for(const [x,z] of [[x0-20,0],[x1+10,0],[0,z0-20],[0,z1+10]])assert.deepEqual(calls([x,z,x+10,z+10]),['save','clip','restore','fill']);
});
test('whatever stops the island from loading, the visitor reads what to do and the console names the cause',async()=>{
 const {fetch,Image}=globalThis;globalThis.Image=class{decode(){return new Promise(()=>{});}};
 try{
  for(const [answer,cause] of [[async()=>({ok:false,status:404}),/index\.json: 404/],[async()=>{throw new TypeError('offline');},/offline/],[async()=>new Response('{"kinds":['),/JSON/]]){
   globalThis.fetch=answer;
   await assert.rejects(loadIsland('explorer/'),error=>error.message==='The island could not be loaded. Please reload.'&&cause.test(error.cause.message));
  }
 }finally{Object.assign(globalThis,{fetch,Image});}
});
