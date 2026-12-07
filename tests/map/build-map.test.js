import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as THREE from 'three';
import {PAINTED,fitFrustum,fitView,landShapes,mapBounds,paintedAlpha,paintedPlane,placeLabels,roadPositions,seaTexture,toMap,townLabels,wrappedLines,zoomAbout} from '../../src/map/build-map.js';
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
test('the painted layer fades at its frame but keeps the land opaque',()=>{
 const plane=paintedPlane(mapBounds(osm.land)),width=192,height=256,a=paintedAlpha(osm.land,plane,width,height);
 assert.equal(a.length,width*height*4);
 const texel=([x,y])=>[Math.floor((x-plane.x+plane.width/2)/plane.width*width),Math.floor((y-plane.y+plane.height/2)/plane.height*height)];
 const at=(i,j)=>a[(j*width+i)*4+1];
 // Every land point, the west and east tips within 3% of the frame included.
 for(const ring of osm.land)for(const point of ring)assert.equal(at(...texel(toMap(point))),255,`land at ${point}`);
 // Open sea: clear at the corners, rising inwards, opaque past the fade.
 for(const [i,j] of [[0,0],[width-1,0],[0,height-1],[width-1,height-1]])assert.ok(at(i,j)<5);
 const row=Math.round(height*.97);
 for(let i=1;i<8;i++)assert.ok(at(i,row)>at(i-1,row),'the fade rises towards the inside');
 assert.equal(at(Math.ceil(width*PAINTED.fade),Math.ceil(height*PAINTED.fade)),255);
});
test('the sea beyond the painting tiles seamlessly in the painting\'s colours',()=>{
 const size=128,t=seaTexture(size),lum=n=>.2126*t[n*4]+.7152*t[n*4+1]+.0722*t[n*4+2];
 assert.deepEqual(seaTexture(size),t,'the same sea every time');
 // Neighbours across the wrap differ no more than neighbours inside it.
 const step=(a,b)=>{let s=0;for(let k=0;k<size;k++)s+=Math.abs(lum(a(k))-lum(b(k)));return s/size;};
 const inside=step(k=>k*size+60,k=>k*size+61),acrossX=step(k=>k*size+size-1,k=>k*size),acrossY=step(k=>(size-1)*size+k,k=>k);
 assert.ok(acrossX<2*inside&&acrossY<2*inside,JSON.stringify({inside,acrossX,acrossY}));
 for(let n=0;n<size*size;n++)assert.equal(t[n*4+3],255);
 // Its median brightness is the painting's border median, give or take the grain.
 const all=Array.from({length:size*size},(_,n)=>lum(n)).sort((a,b)=>a-b),[dark,mid,light]=PAINTED.sea.map(([r,g,b])=>.2126*r+.7152*g+.0722*b);
 assert.ok(Math.abs(all[all.length>>1]-mid)<3,`median ${all[all.length>>1]} vs ${mid}`);
 assert.ok(all[Math.floor(all.length*.05)]>dark-6&&all[Math.floor(all.length*.95)]<light+6,'within the painting\'s range');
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
test('labels take the first free side of their dot, wrap at the edge, or hide',()=>{
 const label=(x,y,width=60,word=30)=>({x,y,width,lineHeight:13,word});
 const sides=(labels,obstacles=[])=>placeLabels(labels,obstacles,400,300).map(p=>p&&(p.maxWidth?[p.side,p.maxWidth]:p.side));
 assert.deepEqual(sides([label(100,100),label(60,100),label(80,112)]),['right','left','below']);
 // Above: the row on both sides of the dot is blocked, the space over it is not.
 assert.deepEqual(sides([label(230,90)],[{left:233,top:94,right:300,bottom:100},{left:160,top:94,right:227,bottom:100}]),['above']);
 assert.deepEqual(sides([label(380,150)]),['left'],'left of the dot at the right edge');
 // At the right edge with the left side blocked: wrapped to the edge, three 16 px words to a
 // 23 px line, so three lines tall; without word widths it can't wrap and hides.
 const wall=[{left:300,top:140,right:366,bottom:160}],wrapping={...label(370,150,60,25),words:[16,16,16],space:1.5};
 assert.deepEqual(sides([wrapping],wall),[['right',32]]);
 const [{box}]=placeLabels([wrapping],wall,400,300);
 assert.equal(box.bottom-box.top,3*13,'the wrapped box is three lines tall');
 assert.deepEqual(sides([label(370,150,60,25)],wall),[null]);
});
test('placed labels never overlap each other, the obstacles or the screen edge',()=>{
 let seed=7;const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
 // Names of 1-4 equal words with 3 px spaces.
 const labels=Array.from({length:90},()=>{
  const width=30+random()*90,n=Math.max(1,Math.round((width-9)/24)),each=(width-9-3*(n-1))/n;
  return {x:random()*400,y:random()*300,width,lineHeight:13,word:each+9,words:Array(n).fill(each),space:3};
 });
 const card={left:0,top:0,right:120,bottom:70},overlap=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
 const placed=placeLabels(labels,[card],400,300);
 const shown=placed.map((p,i)=>p&&{...p,label:labels[i]}).filter(Boolean);
 assert.ok(shown.length>10&&shown.length<90,String(shown.length));
 assert.deepEqual([...new Set(shown.map(p=>p.side))].sort(),['above','below','left','right']);
 assert.ok(shown.some(p=>p.maxWidth),'some labels wrap');
 for(const [i,a] of shown.entries()){
  const {box,label:{x,y}}=a;
  assert.ok(box.left>=0&&box.top>=0&&box.right<=400&&box.bottom<=300&&!overlap(box,card));
  assert.ok(box.left<=x&&x<=box.right&&box.top<=y&&y<=box.bottom,'the dot is inside its own box');
  for(const b of shown.slice(i+1))assert.ok(!overlap(box,b.box));
 }
});
test('a wrapped name fills each line greedily and errs towards one line more',()=>{
 // "Bel Air Rivière Sèche": 20, 18, 41 and 34 px words, 3 px spaces.
 const words=[20,18,41,34];
 assert.equal(wrappedLines(words,3,200),1);
 assert.equal(wrappedLines(words,3,123),1,'one line with 1 px to spare');
 assert.equal(wrappedLines(words,3,122),2,'exactly full counts as wrapped');
 assert.equal(wrappedLines(words,3,90),2,'Bel Air Rivière / Sèche');
 assert.equal(wrappedLines(words,3,45),3,'Bel Air / Rivière / Sèche');
 assert.equal(wrappedLines(words,3,30),4,'a word wider than the line keeps a line to itself');
 assert.equal(wrappedLines([50],3,10),1);
});
