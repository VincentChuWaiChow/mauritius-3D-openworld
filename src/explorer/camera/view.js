// Orthographic camera: zoom, depth fitting, framing poses and region changes.
import {cameraSpan,selectBuildingCluster} from './focus.js';
import {BASE_CAMERA_FAR} from '../core/context.js';
import {project} from '../core/geo.js';
import {vector} from '../core/geometry.js';
import {resize} from '../core/resize.js';
import {clearRoadHover,clearRoadSelection} from '../roads/road-selection.js';
import {$} from '../ui/dom.js';
import {clearPlaceSelection} from '../ui/labels.js';
import {buildWorld} from '../world/build-world.js';
import {groundY} from '../world/primitives.js';
import * as THREE from 'three';
// Orthographic scale is measured in world units across the viewport height.
const MIN_VIEW=3;
export const MAX_VIEW=15500;
export function view(ctx){return ctx.span/ctx.camera.zoom;}
export function setView(ctx,h){
 ctx.camera.zoom=ctx.span/THREE.MathUtils.clamp(h,MIN_VIEW,MAX_VIEW);
 ctx.camera.updateProjectionMatrix(); ctx.markDirty();
}
// Frame `h`, seen from the direction `from`: now, or at the end of the flight already under way.
export function frameView(ctx,h,from){
 const {animation:flight,camera,controls}=ctx;
 if(flight)flight.end=h;else setView(ctx,h);
 if(from)(flight?.to??camera.position).copy(flight?.toTarget??controls.target).add(vector(...from));
}
export function fitCameraDepth(ctx){
 const offset=ctx.cameraOffset.subVectors(ctx.camera.position,ctx.controls.target),distance=offset.length();
 if(offset.y<=0)return;
 // At shallow angles the foreground extends toward the camera as the view widens.
 // Moving along the sightline changes clip depth, not the orthographic framing.
 const vertical=offset.y/distance;
 const shift=ctx.camera.view?.enabled?Math.abs(ctx.camera.view.offsetY)/ctx.camera.view.fullHeight:0;
 const halfDepth=(view(ctx)*(.5+shift)*Math.hypot(offset.x,offset.z)/distance+200)/vertical; // Allow terrain and building relief.
 const setback=Math.max(250,halfDepth+5),far=Math.max(BASE_CAMERA_FAR,setback+halfDepth+5);
 if(Math.abs(distance-setback)>.001){ctx.camera.position.copy(ctx.controls.target).addScaledVector(offset,setback/distance);ctx.markDirty();}
 if(Math.abs(ctx.camera.far-far)>.01){ctx.camera.far=far;ctx.camera.updateProjectionMatrix();ctx.markDirty();}
}
export function watchControls(ctx){ctx.controls.addEventListener('change',()=>{ctx.roadTapVersion++;ctx.markDirty();});ctx.controls.addEventListener('start',()=>{ctx.roadTapVersion++;ctx.animation=null;ctx.desiredView=null;ctx.anchor=null;ctx.roadDragging=true;clearRoadHover(ctx);});ctx.controls.addEventListener('end',()=>{ctx.roadDragging=false;});}
// The spot under a point of the page, on level ground at a given height, or at that of the view's target.
export function groundAt({camera,controls:{target},renderer},x,y,level=target.y){
 const {left,top,width,height}=renderer.domElement.getBoundingClientRect(),sight=camera.getWorldDirection(new THREE.Vector3());
 const spot=vector((x-left)/width*2-1,1-(y-top)/height*2,0).unproject(camera);
 return spot.addScaledVector(sight,(level-spot.y)/sight.y);
}
export function queueZoom(ctx,factor,point=null){
 ctx.roadTapVersion++;ctx.animation=null; ctx.anchor=point; ctx.desiredView=THREE.MathUtils.clamp((ctx.desiredView??view(ctx))*factor,MIN_VIEW,MAX_VIEW);
}
export function closeFocus(ctx,region) {
  let chosen=ctx.focusCache.get(region.id);
  if(!chosen){chosen=selectBuildingCluster(region,project);ctx.focusCache.set(region.id,chosen);}
  return vector(chosen.x,0,chosen.z);
}
export function setCameraMode(ctx,mode) {
 ctx.cameraMode=mode;
 for(const id of ['close','district']){
   const btn=$(id+'-view');
   btn.classList.toggle('active',mode===id);
   btn.setAttribute('aria-pressed',String(mode===id));
 }
}
export function pose(ctx,target,world=false,animate=true,mode='close'){target.y=groundY(ctx,target);ctx.roadTapVersion++;ctx.topMode=false;$('top').classList.remove('active');$('top').setAttribute('aria-pressed','false');ctx.controls.enableRotate=true;ctx.controls.autoRotate=false;$('rotate').classList.remove('active');$('rotate').setAttribute('aria-pressed','false');setCameraMode(ctx,world?'overview':mode);const initial=view(ctx);ctx.span=world?7600:cameraSpan(ctx.current,mode);
 const aspect=ctx.host.clientWidth/ctx.host.clientHeight;if(world)ctx.span=Math.min(MAX_VIEW,Math.max(ctx.span,7300/aspect));else if(aspect<.8)ctx.span*=1.3;
 resize(ctx);ctx.controls.minZoom=ctx.span/MAX_VIEW;ctx.controls.maxZoom=ctx.span/MIN_VIEW;ctx.desiredView=null;ctx.anchor=null;setView(ctx,animate?initial:ctx.span);
 const pos=target.clone().add(world?vector(1700,7000,3900):mode==='building'?vector(24,48,40):vector(90,170,130));if(animate){ctx.animation={initial,end:ctx.span,start:performance.now(),from:ctx.camera.position.clone(),to:pos,fromTarget:ctx.controls.target.clone(),toTarget:target};}else{ctx.animation=null;ctx.camera.position.copy(pos);ctx.controls.target.copy(target);ctx.controls.update();}ctx.markDirty();}
export function goRegion(ctx,id,animate=true){clearRoadSelection(ctx);ctx.dismissSearch();clearPlaceSelection(ctx);ctx.streetRequest?.abort();ctx.roamingRegion=null;ctx.roamGeneration++;ctx.roamKey='';const r=ctx.data.regions.find(r=>r.id===id);if(!r)return;buildWorld(ctx,r);$('region-name').innerHTML=r.name+'<span>.</span>';$('region-description').textContent=r.description;$('world-status').textContent='Building close-up · '+r.name;$('overview').classList.remove('active');document.querySelectorAll('.destination').forEach(b=>b.classList.toggle('active',b.dataset.region===id));pose(ctx,closeFocus(ctx,r),false,animate,'close');}
