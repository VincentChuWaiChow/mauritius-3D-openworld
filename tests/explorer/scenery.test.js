import test from 'node:test';
import assert from 'node:assert/strict';
import {EARTH_COLORS,EARTH_OUTLINE,FOAM,POOL_WATER,RIVER_WATER,sceneryTriangles,waterTriangles} from '../../src/explorer/scenery.js';
import {project} from '../../src/explorer/core/geo.js';
import {LANDMARKS} from '../../src/explorer/world/landmarks.js';
import {LEAVES} from '../../src/explorer/world/plants.js';
import {position,surface} from './world/island-files.js';

// The real baked relief, sampled around a landmark the way the app does it.
function around(kind){
 const origin=project(LANDMARKS.find(site=>site.scenery===kind).center);
 return (x,z)=>surface.sceneHeight({x:origin.x+x,z:origin.z+z});
}
const ground=around('waterfall'),corners=triangles=>triangles.flatMap(t=>[t.a,t.b,t.c]);
const flatDunes=()=>sceneryTriangles('dunes',()=>0).map(t=>({color:t.color,...Object.fromEntries(['a','b','c'].map(k=>[k,[t[k][0],t[k][1]-.12,t[k][2]]]))}));
// Inside the bare ground, or on its edge when edge is true.
function onClearing([x,,z],edge){
 let inside=false,near=Infinity;
 EARTH_OUTLINE.forEach(([ax,az],i)=>{
  const [bx,bz]=EARTH_OUTLINE[(i+1)%EARTH_OUTLINE.length],ex=bx-ax,ez=bz-az;
  const t=Math.max(0,Math.min(1,((x-ax)*ex+(z-az)*ez)/(ex*ex+ez*ez)));
  near=Math.min(near,Math.hypot(x-ax-ex*t,z-az-ez*t));
  if(az>z!==bz>z&&x<ax+(z-az)/ez*ex)inside=!inside;
 });
 return near<1e-6?edge:inside;
}
function validate(triangles){
 for(const {color,a,b,c} of triangles){
  assert.match(color,/^#[0-9a-f]{6}$/i);
  for(const p of [a,b,c]){assert.equal(p.length,3);assert.ok(p.every(Number.isFinite));}
  const u=b.map((v,i)=>v-a[i]),v=c.map((n,i)=>n-a[i]);
  assert.ok(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])>1e-9);
 }
}
// Corners, edge middles and centre: nothing sampled dips under the terrain.
function above(triangles){
 for(const {a,b,c} of triangles)for(const weights of [[1,0,0],[0,1,0],[0,0,1],[.5,.5,0],[0,.5,.5],[.5,0,.5],[1/3,1/3,1/3]]){
  const [x,y,z]=[0,1,2].map(i=>a[i]*weights[0]+b[i]*weights[1]+c[i]*weights[2]);
  assert.ok(y>ground(x,z)-.02,`${x},${z}: ${y} under ${ground(x,z)}`);
 }
}
test('every landmark mesh is deterministic, finite, nondegenerate and within budget',()=>{
 for(const [kind,limit] of [['dunes',6000],['waterfall',1500],['boulder',60]]){
  const mesh=sceneryTriangles(kind,ground);validate(mesh);
  assert.ok(mesh.length>0&&mesh.length<limit,`${kind}: ${mesh.length}`);
  assert.deepEqual(mesh,sceneryTriangles(kind,ground));
 }
 assert.throws(()=>sceneryTriangles('mountain',ground),RangeError);
});
test('dunes lie on whatever ground they are given',()=>{
 const slope=(x,z)=>40+x*.1-z*.2,flat=corners(flatDunes()),draped=corners(sceneryTriangles('dunes',slope));
 assert.equal(draped.length,flat.length);
 draped.forEach(([x,y,z],i)=>assert.ok(Math.abs(y-slope(x,z)-.12-flat[i][1])<1e-9));
});
test('dunes are seven earth bands of rounded relief inside the surveyed outline',()=>{
 const span=list=>Math.max(...list)-Math.min(...list),size=axis=>span(EARTH_OUTLINE.map(p=>p[axis]));
 assert.ok(size(0)>7&&size(0)<8.2&&size(1)>5&&size(1)<5.8);
 const mesh=flatDunes(),earth=mesh.filter(t=>EARTH_COLORS.includes(t.color));
 assert.equal(new Set(earth.map(t=>t.color)).size,7);
 const points=earth.flatMap(t=>[t.a,t.b,t.c]),heights=points.map(p=>p[1]);
 assert.ok(Math.max(...heights)>.8&&Math.max(...heights)<1.1);assert.ok(Math.min(...heights)<.05);
 assert.ok(points.every(p=>onClearing(p,true)));
 assert.ok(span(points.map(p=>p[0]))>.95*size(0)&&span(points.map(p=>p[2]))>.95*size(1));
});
test('dunes are framed by trees that stay off the coloured ground',()=>{
 const trees=flatDunes().filter(t=>!EARTH_COLORS.includes(t.color));
 assert.ok(trees.some(t=>LEAVES.includes(t.color)));
 assert.ok(!trees.flatMap(t=>[t.a,t.b,t.c]).some(p=>onClearing(p,false)));
});
test('two streams leave the rim and fall clear of the wall into a level pool',()=>{
 const mesh=sceneryTriangles('waterfall',ground),of=colors=>mesh.filter(t=>colors.includes(t.color));
 const pool=corners(of(POOL_WATER)),level=pool[0][1];
 assert.ok(pool.every(p=>p[1]===level&&level>ground(p[0],p[2])));
 assert.ok(level-ground(-5.8,.5)<.3);
 const water=corners(of(FOAM)),top=Math.max(...water.map(p=>p[1]));
 const lip=water.filter(p=>p[1]===top),foot=water.filter(p=>Math.abs(p[1]-level)<.1);
 assert.ok(top-level>8);
 assert.ok(lip.every(p=>top-ground(p[0],p[2])<.3),'starts on the rim');
 assert.ok(foot.length&&foot.every(p=>ground(p[0],p[2])<level),'ends in the pool');
 above([...of(FOAM),...of(POOL_WATER),...of([RIVER_WATER])]);
});
test('moving highlights keep a fixed size on both streams',()=>{
 const still=waterTriangles(0,ground);
 for(const time of [0,.5,1,100,-1,NaN]){
  const flow=waterTriangles(time,ground);validate(flow);above(flow);assert.equal(flow.length,still.length);
 }
 assert.notDeepEqual(still,waterTriangles(.5,ground));
 // The streams run side by side along z at the lip: highlights fall into two separate bands.
 const top=Math.max(...corners(still).map(p=>p[1]));
 const across=corners(still).filter(p=>p[1]>top-2).map(p=>p[2]).sort((a,b)=>a-b);
 assert.ok(across.some((z,i)=>i&&z-across[i-1]>.25));
});
test('the Pieter Both boulder is about 9 m across and stands on the tip of the spire',()=>{
 const tip=around('boulder'),points=corners(sceneryTriangles('boulder',tip));
 for(const axis of [0,2]){const v=points.map(p=>p[axis]),width=Math.max(...v)-Math.min(...v);assert.ok(width>.8&&width<1,`${width*10} m across`);}
 const [x,apex,z]=points.reduce((top,p)=>p[1]>top[1]?p:top),foot=Math.min(...points.map(p=>p[1]));
 assert.ok(tip(x,z)-foot>0&&tip(x,z)-foot<.3&&apex-tip(x,z)>.6,`from ${foot} to ${apex} on ${tip(x,z)}`);
 assert.ok(Math.abs(Math.min(...corners(sceneryTriangles('boulder',()=>7)).map(p=>p[1]))-7-(foot-tip(x,z)))<1e-9,'Follows the ground it is given');
 const site=LANDMARKS.find(site=>site.scenery==='boulder'),{x:ox,z:oz}=project(site.center);
 assert.ok(Math.abs(site.height-(apex-tip(x,z)))<.05,'The pin stands on top of it');
 let highest=0;for(let i=0;i<position.length;i+=3)if(Math.hypot(position[i]-ox-x,position[i+2]-oz-z)<3)highest=Math.max(highest,position[i+1]);
 assert.ok(tip(x,z)>highest-.1,`${tip(x,z)*10} m under a ${highest*10} m neighbour`);
});
