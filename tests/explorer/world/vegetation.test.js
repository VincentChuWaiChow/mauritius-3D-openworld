import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual as same} from 'node:util';
import {boulders,cane,filao,palm} from '../../../src/explorer/world/plants.js';
import {plantsAround,updatePlants} from '../../../src/explorer/world/vegetation.js';
import {LANDMARKS,sceneryVegetationArea} from '../../../src/explorer/world/landmarks.js';
import {project} from '../../../src/explorer/core/geo.js';
import * as THREE from 'three';

const level={under:()=>true,sceneHeight:()=>1,gradient:()=>[0,0]},sea={...level,under:()=>undefined,sceneHeight:()=>0};
const incline=(east,south)=>({...level,gradient:()=>[east,south]});
// One kind of ground everywhere, unless the test says otherwise.
const world=(kind,{tone=1,surface=level,canPlant=()=>true,coverAt=()=>({kind,tone})}={})=>({coverAt,canPlant,surface});
const grown=(where,radius=40,step=1)=>plantsAround({x:0,z:0},radius,step,where);
const mean=(plants,key)=>plants.reduce((sum,p)=>sum+p[key],0)/plants.length;

test('a lattice site grows the same plant, whichever view asks',()=>{
 const where=world(null,{coverAt:({x})=>({kind:x<0?'forest':x<10?'town':'cane',tone:.5})});
 for(const step of [1,2]){
  const views=[{x:0,z:0},{x:11,z:6}],margin=step; // A plant stands off its site by less than this.
  const [a,b]=views.map(centre=>plantsAround(centre,30,step,where)
   .filter(p=>views.every(v=>Math.hypot(p.x-v.x,p.z-v.z)<30-margin)).sort((p,q)=>p.x-q.x||p.z-q.z));
  assert.ok(a.length>50,`${a.length} shared plants`);assert.ok(same(a,b));
 }
});
test('nothing grows in the sea, a lake, on rock, on a cliff or where there is no room',()=>{
 for(const kind of ['sea','lake','rock'])assert.equal(grown(world(kind)).length,0,kind);
 assert.equal(grown(world('forest',{surface:sea})).length,0,'off the coast');
 for(const slope of [[.8,.8],[1.01,0],[0,-1.2]])assert.equal(grown(world('forest',{surface:incline(...slope)})).length,0,`slope ${slope}`);
 assert.equal(grown(world('forest',{canPlant:()=>false})).length,0);
 // A site on land whose plant would stand in the water next to it.
 const shore=grown(world(null,{coverAt:({x})=>({kind:x>0?'lake':'forest',tone:1})}));
 assert.ok(shore.length>100&&shore.every(p=>p.x<=0));
});
test('land as low as the sea is planted, but not the wet edge of a beach',()=>{
 const shore={...level,sceneHeight:({x})=>x>0?.1:0},low=kind=>grown(world(kind,{surface:shore})).filter(p=>p.x<=0).length;
 for(const kind of ['forest','cane','town','grass'])assert.ok(low(kind)>10,kind);
 assert.equal(low('sand'),0);assert.ok(grown(world('sand',{surface:shore})).length>100);
});
test('steep ground carries fewer and lower plants',()=>{
 const flat=grown(world('forest')),steep=grown(world('forest',{surface:incline(.8,0)}));
 assert.ok(steep.length>0&&steep.length<flat.length*.7,`${steep.length} of ${flat.length}`);
 assert.ok(mean(steep,'tall')<mean(flat,'tall')*.7);
});
test('sand grows only filao and palm',()=>{
 assert.deepEqual(new Set(grown(world('sand')).map(p=>p.grow)),new Set([filao,palm]));
});
test('green ground carries more plants than bare ground',()=>{
 const [bare,lush]=[0,1].map(tone=>grown(world('grass',{tone}),60).length);
 assert.ok(bare>0&&lush>bare*3,`${bare} bare, ${lush} green`);
});
test('the room asked for a plant covers the whole reach of its mesh',()=>{
 for(const kind of ['forest','cane','grass','town','sand'])for(const step of [1,4]){
  const room=new Map(),canPlant=(p,radius)=>{room.set(p.x+','+p.z,radius);return true;};
  const plants=grown(world(kind,{canPlant}),60*step,step);assert.ok(plants.length>50,kind);
  for(const p of plants){
   let reach=0;p.grow((color,...corners)=>{for(const [x,,z] of corners)reach=Math.max(reach,Math.hypot(x,z)*p.wide);},0,0,0,1,p.variant);
   const asked=room.get(p.x+','+p.z);
   assert.ok(reach<=asked*1.02,`${p.grow.name} on ${kind}: reaches ${reach}, asked for ${asked}`);
  }
 }
});
test('cane fields run their rows in two directions, at right angles',()=>{
 const turns=[...new Set(grown(world('cane'),100).filter(p=>p.grow===cane).map(p=>p.turn))].sort();
 assert.equal(turns.length,2);assert.ok(Math.abs(turns[1]-turns[0]-Math.PI/2)<1e-9);
});
test('cane is as dry as its field, while rocks and trees keep their own colour',()=>{
 for(const tone of [0,.4,1]){
  const field=grown(world('cane',{tone}),60);
  assert.deepEqual(new Set(field.map(p=>p.grow)),new Set([cane,boulders]));
  for(const p of [...field,...grown(world('forest',{tone}))])assert.equal(p.dry,p.grow===cane?1-tone:0,p.grow.name);
 }
});
test('a canopy is darker on a slope facing away from the north-east sun',()=>{
 // Ground falling to the north-east faces the sun; the same ground turned round faces away.
 const [toward,away]=[[-.4,.4],[.4,-.4]].map(slope=>grown(world('forest',{surface:incline(...slope)})));
 assert.ok(toward.length>100);assert.equal(toward.length,away.length);
 assert.ok(toward.every((p,i)=>p.shade>away[i].shade*1.2));
});
test('remembered sites are not checked for room again',()=>{
 let asked=0;const sites=new Map(),where=world('forest',{canPlant:p=>{asked++;return p.x>0;}});
 const first=plantsAround({x:0,z:0},20,1,where,sites),before=asked;
 assert.ok(first.length>0&&before>first.length);
 assert.deepEqual(plantsAround({x:0,z:0},20,1,where,sites),first);assert.equal(asked,before);
});
// The planting state after one look at a street, 350 m from top to bottom on a 16:9 screen, or further out.
function street({software=false,surface=null,hidden=surface??level,zoom=1,groups={}}={}){
 const camera=new THREE.OrthographicCamera(-31,31,17.5,-17.5,.1,1000);camera.position.set(90,170,130);camera.lookAt(0,0,0);camera.zoom=zoom;camera.updateProjectionMatrix();
 const ctx={camera,software,surface,controls:{target:new THREE.Vector3()},island:{surface:hidden,coverAt:()=>({kind:'forest',tone:1})},streetLayout:{canPlant:()=>true},
  groups,root:new THREE.Group(),scene:new THREE.Scene(),colors:{plants:'#ffffff'},markDirty(){}};
 updatePlants(ctx);return {ctx,plants:[...ctx.plants.sites.values()].filter(Boolean)};
}
test('on a flat map the hidden relief neither thins nor shades the plants',()=>{
 const steep=incline(.8,0),even=street(),flat=street({hidden:steep}),relief=street({surface:steep});
 assert.ok(even.plants.length>1000);assert.ok(same(flat.plants,even.plants));assert.ok(relief.plants.length<even.plants.length*.7);
 // The sea is still no place for a tree.
 assert.equal(street({hidden:sea}).plants.length,0);
});
test('a street view plants trees at their own size, in the 2D fallback a third as many',()=>{
 const full=street(),few=street({software:true});
 assert.equal(full.ctx.plants.step,1);assert.ok(few.ctx.plants.step<1.5&&few.plants.length<full.plants.length*.6);
 assert.ok(few.ctx.cpuFaces.length>few.plants.length*4,'handed to the 2D renderer');
});
test('with trees and parks switched off nothing is planted, and they come back as they were',()=>{
 for(const software of [false,true]){
  const nature={visible:false},view=street({software,groups:{nature}}),shown=()=>software?view.ctx.groups.plants:view.ctx.plants.all;
  assert.equal(view.plants.length,0);
  nature.visible=true;updatePlants(view.ctx);assert.ok(shown().visible&&shown().children.length>0);
  nature.visible=false;updatePlants(view.ctx);assert.equal(shown().visible,false);
 }
});
// What the graphics card draws, plant by plant, against the plan.
function assertStanding({ctx,plants},ground=p=>p.y){
 const planned=new Map(plants.map(p=>[Math.fround(p.x)+','+Math.fround(p.z),p])),pose=new THREE.Matrix4();let standing=0;
 for(const mesh of ctx.plants.all.children)for(let n=0;n<(mesh.visible?mesh.count:0);n++,standing++){
  mesh.getMatrixAt(n,pose);const [a,,c,,,tall,,,,,,,x,y,z]=pose.elements,p=planned.get(x+','+z);
  assert.ok(p&&[[y,ground(p)],[tall,p.tall],[Math.hypot(a,c),p.wide]].every(([is,meant])=>Math.abs(is-meant)<1e-5),`${x},${z}`);
 }
 assert.equal(standing,plants.length);
}
test('every plant stands where and as large as planned: on the relief, on a flat map, and after the streets change',()=>{
 const view=street({surface:level}),inView=()=>[...view.ctx.plants.sites.values()].filter(Boolean);
 assert.ok(view.plants.length>1000);assertStanding(view);assertStanding(street(),()=>0);assertStanding(street({surface:level,zoom:.3})); // From afar a plant is wider than tall.
 const meshes=view.ctx.plants.all.children,versions=meshes.map(mesh=>mesh.instanceMatrix.version+mesh.instanceColor.version);
 Object.assign(view.ctx,{streetLayout:{canPlant:p=>p.x>0},colors:{plants:'#c08080'}});updatePlants(view.ctx);
 const kept=inView();assert.ok(kept.length>400&&kept.every(p=>p.x>0));assertStanding({ctx:view.ctx,plants:kept});
 assert.ok(meshes.every((mesh,i)=>!mesh.visible||mesh.instanceMatrix.version+mesh.instanceColor.version>=versions[i]+2),'sent again');
 assert.equal(view.ctx.plants.material.color.getHexString(),'c08080');
 view.ctx.streetLayout={canPlant:()=>false};updatePlants(view.ctx);assertStanding({ctx:view.ctx,plants:[]});
});
test('plants reach every corner of the view',()=>{
 const {ctx:{camera},plants}=street(),ray=new THREE.Raycaster();
 for(const corner of [[-1,-1],[1,-1],[1,1],[-1,1]]){
  ray.setFromCamera(new THREE.Vector2(...corner),camera);const {origin,direction}=ray.ray,at=origin.clone().addScaledVector(direction,-origin.y/direction.y);
  assert.ok(plants.some(p=>Math.hypot(p.x-at.x,p.z-at.z)<2),`corner ${corner}`);
 }
});
test('no plant stands in a landmark model',()=>{
 for(const {name,center,radius} of LANDMARKS.filter(site=>site.scenery)){
  const near=plantsAround(project(center),radius*3,1,world('forest'));
  assert.ok(near.length>20&&!near.some(sceneryVegetationArea),name);
 }
});
test('only the instances in use are sent to the graphics card',()=>{
 const {ctx,plants}=street(),used=ctx.scene.children[0].children.filter(mesh=>mesh.visible);
 assert.equal(used.reduce((sum,mesh)=>sum+mesh.count,0),plants.length);
 for(const {count,instanceMatrix,instanceColor} of used)for(const data of [instanceMatrix,instanceColor])
  assert.deepEqual(data.updateRanges,[{start:0,count:count*data.itemSize}]);
});
