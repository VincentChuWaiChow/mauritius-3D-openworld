// Illustrative landmark scenery near the camera, including the animated waterfall.
import {view} from '../camera/view.js';
import {fromGeo} from '../core/geometry.js';
import {collectFaces} from '../render/software-renderer.js';
import {nearbyLandmarks} from './landmarks.js';
import {compile,groundY,group,tri} from './primitives.js';
import {sceneryPlacement,scenerySkirt} from './scenery-placement.js';
import * as THREE from 'three';
// Geometry is imported only on approach; scene resources are discarded on departure.
export function updateScenery(ctx){
 // Street tiles may fall back to the overview mesh before a large landmark
 // leaves the view. Keep scenery independent of that street-data fallback.
 const sites=nearbyLandmarks(ctx.controls.target,view(ctx),ctx.overviewMode&&view(ctx)>450);
 const key=sites.map(s=>s.id).join(',')+':'+ctx.demActive+':'+ctx.reducedMotion.matches;
 if(!sites.length&&!ctx.groups.scenery)return;
 if(sites.length&&!ctx.sceneryModule){
  ctx.sceneryLoading??=import('../scenery.js').then(m=>{ctx.sceneryModule=m;ctx.sceneryKey='';}).catch(()=>{ctx.sceneryLoading=null;});
  return;
 }
 if(key===ctx.sceneryKey&&ctx.groups.scenery)return;
 if(ctx.groups.scenery){ctx.groups.scenery.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});ctx.root.remove(ctx.groups.scenery);delete ctx.groups.scenery;}
 ctx.sceneryKey=key;
 if(sites.length){
  const g=group(ctx,'scenery');g.userData.sites=sites.map(s=>s.id);
  for(const site of sites){
   const origin=fromGeo(site.center);
   const point=sceneryPlacement(site,origin,p=>groundY(ctx,p));
   const triangles=ctx.sceneryModule.sceneryTriangles(site.scenery);
   for(const f of triangles)tri(g,f.color,point(f.a),point(f.b),point(f.c));
   if(site.placement==='level')for(const f of scenerySkirt(triangles,point,origin,p=>groundY(ctx,p)))tri(g,f.color,f.a,f.b,f.c);
  }
  compile(ctx,g);
  // Static water remains available in software and reduced-motion views.
  if(!ctx.software&&!ctx.reducedMotion.matches){
   for(const site of sites.filter(s=>s.scenery==='waterfall')){
    const flow=new THREE.Group();flow.name='water-flow';flow.userData.origin=fromGeo(site.center);
    for(const f of ctx.sceneryModule.waterTriangles(0))tri(flow,f.color,f.a,f.b,f.c);
    compile(ctx,flow);g.add(flow);
   }
  }
 }
 if(ctx.software)collectFaces(ctx);ctx.markDirty();
}
export function animateScenery(ctx,time){
 if(ctx.software||ctx.reducedMotion.matches||!ctx.groups.scenery?.visible)return;
 for(const flow of ctx.groups.scenery.children.filter(g=>g.name==='water-flow')){
  const batches=new Map();
  for(const f of ctx.sceneryModule.waterTriangles(time*.001)){
   if(!batches.has(f.color))batches.set(f.color,[]);
   batches.get(f.color).push(...f.a,...f.b,...f.c);
  }
  const origin=flow.userData.origin;
  for(const mesh of flow.children){
   const src=batches.get(mesh.userData.color),attr=mesh.geometry.attributes.position;
   if(!src||src.length!==attr.array.length)continue;
   for(let i=0;i<src.length;i+=3){const x=origin.x+src[i],z=origin.z+src[i+2];attr.array[i]=x;attr.array[i+1]=groundY(ctx,{x,z})+.12+src[i+1];attr.array[i+2]=z;}
   attr.needsUpdate=true;mesh.geometry.computeBoundingSphere();
  }
  ctx.markDirty();
 }
}
