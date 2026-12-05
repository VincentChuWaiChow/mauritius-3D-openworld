// Simulated cars: local road plans, retargeting and per-frame motion.
import {view} from '../camera/view.js';
import {seeded} from '../core/geometry.js';
import {nearbyCarRoads} from './simulated-traffic.js';
import {groundY} from '../world/primitives.js';
import * as THREE from 'three';
export function localCarPlan(ctx,road){
 const curve=new THREE.CurvePath(),pts=road.points.map(p=>p.clone().setY(groundY(ctx,p)+.13));
 for(let i=1;i<pts.length;i++)curve.add(new THREE.LineCurve3(pts[i-1],pts[i]));
 return {road,curve,lane:road.kind==='residential'?.15:.23,offset:seeded(road.id),speed:.7/Math.max(curve.getLength(),1)};
}
export function retargetLocalTraffic(ctx,target,v){
 if(!ctx.localTraffic||!ctx.groups.traffic?.visible)return;
 const {roads,focus}=ctx.localTraffic;
 const step=Math.max(1,v*.2*Math.min(1,ctx.host.clientWidth/ctx.host.clientHeight));
 if(Math.hypot(target.x-focus.x,target.z-focus.z)<step)return;
 focus.copy(target);
 const local=ctx.cars.filter(car=>car.road);
 const pending=new Set(nearbyCarRoads(roads,focus,local.length));
 // Keep cars already on selected road fragments; reuse only the models whose
 // paths dropped out. The eligible road pool and number of slots are unchanged.
 const vacant=local.filter(car=>!pending.delete(car.road));
 let i=0;
 for(const road of pending)Object.assign(vacant[i++],localCarPlan(ctx,road));
 if(i)ctx.lastCarTime=-Infinity;
}
export function animateCars(ctx,time){
 if(!ctx.groups.traffic?.visible||ctx.overviewMode||!ctx.cars.length)return;
 // Preserve model size close up, but keep the cars legible in district views.
 const scale=Math.min(2.4,Math.max(1,7*view(ctx)/(ctx.host.clientHeight*.44)));
 if(time===ctx.lastCarTime&&ctx.cars[0].g.scale.x===scale)return;
 ctx.lastCarTime=time;
 for(const car of ctx.cars){
  car.g.scale.setScalar(scale);
  const t=(time*.001*car.speed+car.offset)%1;
  const p=ctx.carPoint,tangent=ctx.carTangent;
  if(car.sample){car.g.visible=car.sample(t,p,tangent);if(!car.g.visible)continue;}
  else {car.curve.getPoint(t,p);car.curve.getTangent(t,tangent);}
  car.g.position.set(p.x+tangent.z*car.lane,0,p.z-tangent.x*car.lane);
  car.g.position.y=groundY(ctx,car.g.position)+.056;car.g.rotation.y=Math.atan2(tangent.x,tangent.z);
 }
 ctx.markDirty();
}
