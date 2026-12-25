// Plants grow where satellite land cover says forest, cane, gardens or beach, in a disc
// around the view. The kind of ground is mapped; single plants are decoration.
import {groundReach} from '../camera/focus.js';
import {seeded} from '../core/geometry.js';
import {TO_SUN} from '../render/daylight.js';
import {collectFaces} from '../render/software-renderer.js';
import {sceneryVegetationArea} from './landmarks.js';
import {boulders,broadleaf,cane,filao,flamboyant,palm} from './plants.js';
import {compile,dye,group,tri} from './primitives.js';
import * as THREE from 'three';
const SPACING=1.3; // 13 m between sites up close, more once the view reaches further than REACH.
const REACH=56,SOFTWARE_REACH=34; // The 2D fallback draws every triangle itself, so it gets a third of the sites.
const TURN=.35;    // The lattice is turned off the compass, so rows and fields never line up with it.
const VARIANTS=3;
const STRAW=new THREE.Color(1.5,1.05,1.7); // Tint that turns green leaves dry.
// share and size: how many sites carry a plant and how large, on bare and on green ground.
// crown: its reach at size 1, kept clear of roads and walls. clump: seen from afar one plant
// stands for many, so it grows with the spacing.
const GROWS={
 forest:{share:[.8,.97],size:[.9,1.55],crown:.55,clump:true,plants:[broadleaf]},
 cane:{share:[1,1],size:[1,1],crown:.93,clump:true,plants:[cane]},
 grass:{share:[.02,.1],size:[.6,.9],crown:.55,plants:[broadleaf]},
 town:{share:[.04,.5],size:[.8,1.1],crown:.8,plants:[...Array(9).fill(broadleaf),palm,palm,flamboyant]},
 sand:{share:[.35,.35],size:[.9,.9],crown:.8,plants:[filao,palm,filao]},
};
// The plant of lattice site i,j, or null. One site always grows the same plant.
export function plantAt(i,j,step,{coverAt,canPlant,surface}){
 const spacing=SPACING*step,random=n=>seeded(i*12.9898+j*78.233+step*37.719+n*4.1414);
 const at=(u,v)=>({x:(u*Math.cos(TURN)+v*Math.sin(TURN))*spacing,z:(v*Math.cos(TURN)-u*Math.sin(TURN))*spacing});
 const {kind,tone}=coverAt(at(i,j)),rule=GROWS[kind],green=([bare,lush])=>bare+(lush-bare)*tone;
 if(!rule)return null;
 let grow=rule.plants[Math.floor(random(2)*rule.plants.length)],p,turn,size=green(rule.size)*(.82+random(3)*.36),shade=.86+random(8)*.24;
 if(kind==='cane'){
  // Fields of 210 by 160 m, each with its own row direction and tone. Up close a track runs between them.
  const along=i*step,across=j*step,band=Math.floor(across/12),field=Math.floor((along+band*5)/16),own=n=>seeded(field*31.7+band*17.3+n);
  if(step<3&&(((along+band*5)%16+16)%16<1||(across%12+12)%12<1)){if(random(4)>.04)return null;grow=boulders;}
  else if(own(1)<.16)return null; // Harvested.
  p=at(i,j);turn=TURN+(own(2)<.5?0:Math.PI/2);size=1;shade=.88+own(3)*.24;
 }else{p=at(i+random(4)*.8-.4,j+random(5)*.8-.4);turn=random(6)*Math.PI*2;}
 // Fewer and lower plants on steep ground, none on a cliff.
 const y=surface.sceneHeight(p),[east,south]=surface.gradient(p),slope=Math.hypot(east,south),flat=1-Math.min(1,slope)*.6;
 if(slope>1||random(1)>green(rule.share)*(rule.clump?1:step*step)*flat)return null;
 size*=flat;const wide=size*(rule.clump?step:1);
 // Nor any in the sea, in a lake, in a building, on a road or where the waves reach up a beach.
 if(!surface.under(p)||kind==='sand'&&y<.05||coverAt(p).kind==='lake'||!canPlant(p,rule.crown*wide)||sceneryVegetationArea(p))return null;
 // A canopy is as bright as the slope under it, or a forest would hide the shape of its mountain.
 const light=(TO_SUN.y-east*TO_SUN.x-south*TO_SUN.z)/(TO_SUN.y*Math.hypot(1,slope));
 return {grow,variant:Math.floor(random(7)*VARIANTS),x:p.x,y,z:p.z,turn,wide,tall:size*(rule.clump?step**.6:1),dry:grow===cane?1-tone:0,shade:shade*(.4+.6*Math.max(0,light))};
}
// Every plant within the disc. `sites` remembers them while the streets stay the same.
export function plantsAround({x,z},radius,step,world,sites=new Map()){
 const spacing=SPACING*step,u=(x*Math.cos(TURN)-z*Math.sin(TURN))/spacing,v=(x*Math.sin(TURN)+z*Math.cos(TURN))/spacing,r=radius/spacing,plants=[];
 for(let i=Math.ceil(u-r);i<=u+r;i++)for(let j=Math.ceil(v-r);j<=v+r;j++){
  if(Math.hypot(i-u,j-v)>r)continue;
  const site=i+','+j;
  if(!sites.has(site))sites.set(site,plantAt(i,j,step,world));
  if(sites.get(site))plants.push(sites.get(site));
 }
 return plants;
}
// One instanced mesh per species and shape, with a colour on every corner.
function species(ctx){
 const material=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,shadowSide:THREE.DoubleSide}),meshes=new Map(),all=new THREE.Group();
 all.name='plants';
 for(const grow of new Set([boulders,...Object.values(GROWS).flatMap(rule=>rule.plants)]))meshes.set(grow,Array.from({length:VARIANTS},(_,seed)=>{
  const positions=[],colors=[],color=new THREE.Color(),geometry=new THREE.BufferGeometry();
  grow((tone,...corners)=>{color.set(tone);for(const p of corners){positions.push(...p);colors.push(color.r,color.g,color.b);}},0,0,0,1,seed);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const mesh=new THREE.InstancedMesh(geometry,material,Math.ceil(Math.PI*(REACH/SPACING)**2));
  mesh.setColorAt(0,color);mesh.castShadow=true;mesh.frustumCulled=false;all.add(mesh);return mesh;
 }));
 ctx.scene.add(all);
 return {material,meshes,all};
}
const pose=new THREE.Matrix4(),place=new THREE.Vector3(),spin=new THREE.Quaternion(),size=new THREE.Vector3(),UP=new THREE.Vector3(0,1,0),tint=new THREE.Color();
export function updatePlants(ctx){
 const layout=ctx.streetLayout,state=ctx.plants??={sites:new Map()};
 const visible=!!layout&&(ctx.groups.nature?.visible??true),shown=ctx.software?ctx.groups.plants:state.all;
 if(shown&&shown.visible!==visible){shown.visible=visible;ctx.markDirty();}
 if(!visible)return;
 // Radius and centre move in steps with a margin, so small moves and zooms change nothing.
 const radius=1.1*1.15**Math.ceil(Math.log(groundReach(ctx))/Math.log(1.15)),hop=radius*.08;
 const step=2**(Math.max(0,Math.ceil(2*Math.log2(radius/(ctx.software?SOFTWARE_REACH:REACH))))/2),{x,z}=ctx.controls.target;
 const key=[step,radius,Math.round(x/hop),Math.round(z/hop)].join();
 const same=state.layout===layout&&state.step===step;
 if(same&&state.key===key)return;
 if(!same)state.sites.clear();
 Object.assign(state,{layout,step,key});
 // On a flat map the relief only tells land and beach from sea.
 const relief=ctx.island.surface,surface=ctx.surface??{under:p=>relief.under(p),sceneHeight:p=>relief.sceneHeight(p),gradient:()=>[0,0]};
 const plants=plantsAround({x,z},radius,step,{coverAt:ctx.island.coverAt,canPlant:layout.canPlant,surface},state.sites);
 const stand=p=>pose.compose(place.set(p.x,ctx.surface?p.y:0,p.z),spin.setFromAxisAngle(UP,p.turn),size.set(p.wide,p.tall,p.wide));
 if(ctx.software){
  if(ctx.groups.plants)ctx.root.remove(ctx.groups.plants);
  const g=group(ctx,'plants');g.visible=visible;
  for(const p of plants){stand(p);p.grow((color,...corners)=>tri(g,color,...corners.map(corner=>place.set(...corner).applyMatrix4(pose).toArray())),0,0,0,1,p.variant);}
  compile(ctx,g);dye(ctx,g);collectFaces(ctx);
 }else{
  Object.assign(state,state.meshes?{}:species(ctx));
  state.material.color.set(ctx.colors.plants);
  const counts=new Map();
  for(const p of plants){
   const mesh=state.meshes.get(p.grow)[p.variant],n=counts.get(mesh)??0;counts.set(mesh,n+1);
   mesh.setMatrixAt(n,stand(p));mesh.setColorAt(n,tint.setScalar(1).lerp(STRAW,p.dry).multiplyScalar(p.shade));
  }
  for(const mesh of state.all.children){
   mesh.count=counts.get(mesh)??0;mesh.visible=mesh.count>0;
   if(mesh.visible)for(const data of [mesh.instanceMatrix,mesh.instanceColor]){data.addUpdateRange(0,mesh.count*data.itemSize);data.needsUpdate=true;}
  }
 }
 ctx.markDirty();
}
