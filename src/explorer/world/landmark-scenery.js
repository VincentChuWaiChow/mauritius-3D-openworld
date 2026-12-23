// Illustrative landmark scenery near the camera, including the animated waterfall.
import {view} from '../camera/view.js';
import {fromGeo} from '../core/geometry.js';
import {collectFaces} from '../render/software-renderer.js';
import {nearbyLandmarks} from './landmarks.js';
import {compile,dye,groundY,group,tri} from './primitives.js';
import * as THREE from 'three';
// Scenery comes local in x,z and absolute in y: the terrain it sits on is sampled for it.
const groundAt=(ctx,origin)=>(x,z)=>groundY(ctx,{x:origin.x+x,z:origin.z+z});
// White water glows a little, as its falling faces are turned from the sun.
function finish(ctx,g){
 compile(ctx,g);
 for(const {material,userData} of g.children)if(ctx.sceneryModule.FOAM.includes(userData.color))material.emissive.set(userData.color).multiplyScalar(.4);
 dye(ctx,g);
}
// Geometry is imported only on approach; scene resources are discarded on departure.
export function updateScenery(ctx){
 // Street tiles may fall back to the overview mesh before a large landmark
 // leaves the view. Keep scenery independent of that street-data fallback.
 // A flat map has no gorge to fall into and no summit to stand on.
 const sites=nearbyLandmarks(ctx.controls.target,view(ctx),ctx.overviewMode&&view(ctx)>450).filter(s=>ctx.surface||!s.relief);
 const key=sites.map(s=>s.id).join(',')+':'+!!ctx.surface+':'+ctx.reducedMotion.matches;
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
   const origin=fromGeo(site.center),place=p=>[origin.x+p[0],p[1],origin.z+p[2]];
   for(const f of ctx.sceneryModule.sceneryTriangles(site.scenery,groundAt(ctx,origin)))tri(g,f.color,place(f.a),place(f.b),place(f.c));
  }
  finish(ctx,g);
  if(!ctx.reducedMotion.matches){
   for(const site of sites.filter(s=>s.scenery==='waterfall')){
    const flow=new THREE.Group();flow.name='water-flow';flow.userData.origin=fromGeo(site.center);
    const {x,z}=flow.userData.origin,place=p=>[x+p[0],p[1],z+p[2]];
    for(const f of ctx.sceneryModule.waterTriangles(0,groundAt(ctx,flow.userData.origin)))tri(flow,f.color,place(f.a),place(f.b),place(f.c));
    finish(ctx,flow);g.add(flow);
   }
  }
 }
 if(ctx.software)collectFaces(ctx);ctx.markDirty();
}
export function animateScenery(ctx,time){
 if(ctx.software||ctx.reducedMotion.matches||!ctx.groups.scenery?.visible)return;
 for(const flow of ctx.groups.scenery.children.filter(g=>g.name==='water-flow')){
  const {origin}=flow.userData,[{geometry}]=flow.children,{position}=geometry.attributes; // All of one white.
  ctx.sceneryModule.waterTriangles(time*.001,groundAt(ctx,origin)).flatMap(f=>[f.a,f.b,f.c]).forEach(([x,y,z],i)=>position.setXYZ(i,origin.x+x,y,origin.z+z));
  position.needsUpdate=true;geometry.computeBoundingSphere();ctx.markDirty();
 }
}
