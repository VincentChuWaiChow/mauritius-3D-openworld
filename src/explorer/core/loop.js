// The animation frame loop.
import {fitCameraDepth,setView,view} from '../camera/view.js';
import {vector} from './geometry.js';
import {softwareRender} from '../render/software-renderer.js';
import {trackDetail} from '../streaming/track-detail.js';
import {animateCars} from '../traffic/cars.js';
import {updateScenery} from '../world/landmark-scenery.js';
import {groundY} from '../world/primitives.js';
export function followSun(ctx){
 if(!ctx.sun)return;
 const shadow=ctx.sun.shadow.camera;
 const far=Math.max(1700,ctx.sun.position.distanceTo(ctx.sun.target.position)+Math.max(Math.abs(shadow.left),Math.abs(shadow.right),Math.abs(shadow.top),Math.abs(shadow.bottom)));
 if(shadow.far!==far){shadow.far=far;shadow.updateProjectionMatrix();ctx.markDirty();}
 ctx.sunShift.copy(ctx.controls.target).sub(ctx.sun.target.position);
 if(ctx.sunShift.lengthSq()===0)return;
 ctx.sun.position.add(ctx.sunShift);ctx.sun.target.position.copy(ctx.controls.target);ctx.markDirty();
}
// Per-frame systems come in as `systems` (wired in main.js) so tests can replace them.
export function tick(ctx,systems,time){
 const {updateRoadHover,updateRoadLocator,updateTraffic,animateScenery,updateLabels}=systems;
 requestAnimationFrame(next=>tick(ctx,systems,next));if(document.hidden){ctx.previousFrame=null;return;}const delta=ctx.previousFrame===null?0:Math.min(Math.max((time-ctx.previousFrame)/1000,0),.08);ctx.previousFrame=time;if(!ctx.reducedMotion.matches)ctx.motionTime+=delta*1000;if(ctx.animation){const t=Math.min((time-ctx.animation.start)/750,1),ease=1-(1-t)**3;setView(ctx,ctx.animation.initial*(ctx.animation.end/ctx.animation.initial)**ease);ctx.camera.position.lerpVectors(ctx.animation.from,ctx.animation.to,ease);ctx.controls.target.lerpVectors(ctx.animation.fromTarget,ctx.animation.toTarget,ease);if(t===1)ctx.animation=null;ctx.markDirty();}
 if(ctx.desiredView!==null){
   const before=view(ctx),next=ctx.desiredView*(before/ctx.desiredView)**Math.exp(-15*delta);
   const done=Math.abs(Math.log(next/ctx.desiredView))<.0003;setView(ctx,done?ctx.desiredView:next);
   if(ctx.anchor){const shift=ctx.anchor.clone().sub(ctx.controls.target).multiplyScalar(1-view(ctx)/before);ctx.camera.position.add(shift);ctx.controls.target.add(shift);}
   if(done){ctx.desiredView=null;ctx.anchor=null;}
 }
 if(ctx.held.size){const dx=Number(ctx.held.has('d'))-Number(ctx.held.has('a')), dz=Number(ctx.held.has('s'))-Number(ctx.held.has('w'));
   const a=ctx.controls.getAzimuthalAngle(), step=view(ctx)*delta*.85/(Math.hypot(dx,dz)||1);
   const shift=vector(dx*Math.cos(a)+dz*Math.sin(a),0,-dx*Math.sin(a)+dz*Math.cos(a)).multiplyScalar(step);
   ctx.camera.position.add(shift);ctx.controls.target.add(shift);ctx.anchor=null;ctx.markDirty();
 }
 if(!ctx.animation){
  const h=groundY(ctx,ctx.controls.target),dy=(h-ctx.controls.target.y)*(1-Math.exp(-8*delta));
  ctx.controls.target.y+=dy;ctx.camera.position.y+=dy;if(Math.abs(dy)>.0001)ctx.markDirty();
 }
 fitCameraDepth(ctx);ctx.controls.update(delta);
 followSun(ctx);
 // Screen-space consumers run before renderer.render refreshes camera matrices.
 ctx.camera.updateMatrixWorld();updateRoadHover(ctx,time);
 if(ctx.dirty||ctx.controls.autoRotate)updateRoadLocator(ctx);
 if(!ctx.animation&&time-ctx.lastCheck>160){ctx.lastCheck=time;trackDetail(ctx,systems);updateScenery(ctx);updateTraffic(ctx);}
 if(ctx.groups.scenery)ctx.groups.scenery.visible=ctx.groups.nature?.visible??true;
 if(ctx.software&&time-ctx.lastRender<50)return;
 animateCars(ctx,ctx.motionTime);animateScenery(ctx,ctx.motionTime);if(ctx.marineControls?.tick(ctx.motionTime*.001,view(ctx)))ctx.markDirty();
 ctx.drawWeather?.({time,camera:ctx.camera,target:ctx.controls.target,wide:view(ctx)>450,ground:ctx.ground,terrain:ctx.demActive?ctx.surface:null});
 if(ctx.dirty||ctx.controls.autoRotate){if(ctx.software)softwareRender(ctx);else ctx.renderer.render(ctx.scene,ctx.camera);updateLabels(ctx);ctx.dirty=false;}ctx.lastRender=time;
}
export function onVisibilityChange(ctx,{clearRoadHover,updateTraffic}){ctx.previousFrame=null;ctx.held.clear();clearRoadHover(ctx);updateTraffic(ctx);}
