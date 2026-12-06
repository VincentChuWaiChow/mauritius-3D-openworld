import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as THREE from 'three';
import {PAINTED,edgeFade,fitFrustum,fitView,landShapes,mapBounds,paintedPlane,roadPositions,toMap,townLabels,zoomAbout} from '../../src/map/build-map.js';
const root=path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const read=file=>JSON.parse(fs.readFileSync(path.join(root,'public/explorer',file),'utf8'));
const osm=read('mauritius-osm.json'),{places}=read('places.json');

test('map units put north up and keep the explorer scale',()=>{
 const [px,py]=toMap([57.5014,-20.1601]),[mx,my]=toMap([57.707,-20.408]);
 assert.ok(my<py,'Mahébourg is south of Port Louis');assert.ok(mx>px,'and east of it');
 // About 34 km apart in 10 m units.
 assert.ok(Math.abs(Math.hypot(mx-px,my-py)-3440)<120);
});
test('every land ring becomes a shape without its repeated closing point',()=>{
 const shapes=landShapes(osm.land);
 assert.equal(shapes.length,osm.land.length);
 shapes.forEach((shape,i)=>{
  const points=shape.getPoints();
  assert.equal(points.length,osm.land[i].length-1);assert.ok(!points[0].equals(points.at(-1)));
 });
 const area=Math.abs(THREE.ShapeUtils.area(shapes[0].getPoints()))*100/1e6;
 // Mauritius main island is about 1,865 km²; the OSM ring should be close.
 assert.ok(area>1750&&area<1950,`main island area ${area.toFixed(0)} km²`);
});
test('road positions hold one segment per consecutive point pair of that kind',()=>{
 const trunks=osm.mainRoads.filter(road=>road.kind==='trunk');
 const segments=trunks.reduce((n,road)=>n+road.points.length-1,0);
 assert.equal(roadPositions(osm.mainRoads,'trunk').length,segments*6);
 assert.equal(roadPositions(osm.mainRoads,'motorway').length,0);
});
test('only cities and towns are labelled, and they sit on the island',()=>{
 const towns=townLabels(places),box=mapBounds(osm.land);
 assert.ok(towns.length>=15&&towns.length<=30);
 assert.ok(towns.some(town=>town.name==='Port Louis'));
 for(const {at:[x,y]} of towns)assert.ok(x>=box.minX&&x<=box.maxX&&y>=box.minY&&y<=box.maxY);
});
test('the fitted frustum keeps the aspect ratio and contains the island',()=>{
 const box=mapBounds(osm.land);
 for(const aspect of [16/9,1,375/812]){
  const f=fitFrustum(box,aspect);
  assert.ok(Math.abs((f.right-f.left)/(f.top-f.bottom)-aspect)<1e-9);
  assert.ok(f.left<box.minX&&f.right>box.maxX&&f.bottom<box.minY&&f.top>box.maxY);
 }
});
test('the painted layer covers its source frame and its image has that shape',()=>{
 const box=mapBounds(osm.land),plane=paintedPlane(box),f=fitFrustum(box,PAINTED.aspect);
 assert.ok(Math.abs(plane.width/plane.height-PAINTED.aspect)<1e-9);
 assert.equal(plane.x-plane.width/2,f.left);assert.equal(plane.y+plane.height/2,f.top);
 // JPEG size from the first start-of-frame marker.
 const jpeg=fs.readFileSync(path.join(root,'public',PAINTED.file));let i=2;
 while(!(jpeg[i+1]>=0xc0&&jpeg[i+1]<=0xc2))i+=2+jpeg.readUInt16BE(i+2);
 const height=jpeg.readUInt16BE(i+5),width=jpeg.readUInt16BE(i+7);
 assert.ok(Math.abs(width/height-PAINTED.aspect)<.002,`${width}x${height}`);
});
test('the painted edge fade is clear at the border and opaque inside',()=>{
 const size=64,a=edgeFade(size),at=(x,y)=>a[(y*size+x)*4+1];
 assert.equal(a.length,size*size*4);
 // Texel centres: the outermost one is half a texel in, so about 10% opaque.
 assert.ok(at(0,32)<30&&at(63,32)<30&&at(32,0)<30&&at(32,63)<30);
 for(let x=1;x<6;x++)assert.ok(at(x,32)>at(x-1,32),'the fade rises towards the inside');
 assert.equal(at(32,32),255);assert.equal(at(Math.ceil(size*PAINTED.fade),32),255);
});
test('zooming about a point keeps that point fixed and respects the limits',()=>{
 const view={x:100,y:-50,half:400},p=[250,30];
 // A point's offset from the view centre, in screen half-heights, before and after.
 const screen=(v,[x,y])=>[(x-v.x)/v.half,(y-v.y)/v.half];
 const zoomed=zoomAbout(view,...p,.25,20,4000);
 assert.equal(zoomed.half,100);assert.deepEqual(screen(zoomed,p).map(n=>+n.toFixed(12)),screen(view,p).map(n=>+n.toFixed(12)));
 assert.equal(zoomAbout(view,...p,.001,20,4000).half,20);assert.equal(zoomAbout(view,...p,1e3,20,4000).half,4000);
 assert.deepEqual(zoomAbout(view,...p,1,20,4000),view);
});
test('the island fits into the part of the screen a card leaves free',()=>{
 const box=mapBounds(osm.land);
 // Phone with a card across the top, and desktop with a card on the left.
 for(const [w,h,area] of [[375,812,{left:0,top:200,width:375,height:612}],[1440,900,{left:330,top:0,width:1110,height:900}]]){
  const v=fitView(box,w,h,area),k=h/(2*v.half),sx=x=>(x-v.x)*k+w/2,sy=y=>(v.y-y)*k+h/2;
  assert.ok(sx(box.minX)>area.left&&sx(box.maxX)<area.left+area.width&&sy(box.maxY)>area.top&&sy(box.minY)<area.top+area.height,`${w}x${h}`);
  // Centred in the area, and touching its sides in one direction, less the margin.
  assert.ok(Math.abs((sx(box.minX)+sx(box.maxX))/2-(area.left+area.width/2))<1e-6&&Math.abs((sy(box.minY)+sy(box.maxY))/2-(area.top+area.height/2))<1e-6);
  const fill=Math.max((sx(box.maxX)-sx(box.minX))/area.width,(sy(box.minY)-sy(box.maxY))/area.height);
  assert.ok(Math.abs(fill-1/1.06)<1e-9,String(fill));
 }
});
