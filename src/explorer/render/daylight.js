// Daylight at 20° south, fixed at 10:00 solar time on an equinox: the sun stands in
// the north-east and shadows fall south-west. The baked relief uses the same angles.
// Sun plus sky add up to about 1 on open ground and there is no tone mapping, so a
// palette colour in world/style.js is the colour on screen.
import * as THREE from 'three';
const AZIMUTH=59,ALTITUDE=54,rad=THREE.MathUtils.degToRad;
// Unit vector toward the sun in world axes: x east, y up, z south.
export const TO_SUN=new THREE.Vector3(Math.sin(rad(AZIMUTH))*Math.cos(rad(ALTITUDE)),Math.sin(rad(ALTITUDE)),-Math.cos(rad(AZIMUTH))*Math.cos(rad(ALTITUDE)));
const OFFSCREEN=20;  // Ground beyond the frame whose buildings still cast into it.
const RELIEF=150;    // Tallest terrain, model or scaled building a sun ray must clear.
export function addDaylight(ctx){
 const sun=ctx.sun=new THREE.DirectionalLight('#fff4e2',2.6);
 sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.near=0;
 ctx.scene.add(new THREE.HemisphereLight('#d9e8f5','#d8cfb4',1.7),sun,sun.target);
}
// Follows the camera target and covers only the ground in view, so a street gets the
// whole shadow map. three's SunLight fits slices of camera depth, which an
// orthographic view does not need.
export function followSun(ctx){
 const {sun,camera}=ctx;if(!sun)return;
 const target=ctx.controls.target,box=sun.shadow.camera;
 const tilt=Math.max(.2,(camera.position.y-target.y)/camera.position.distanceTo(target));
 const reach=Math.hypot((camera.right-camera.left)/2,(camera.top-camera.bottom)/2/tilt)/camera.zoom+OFFSCREEN;
 // The target glides onto the ground forever in floating point. Ignore moves far below
 // one shadow texel, or a still view would keep redrawing.
 if(Math.abs(box.right-reach)<reach*1e-4&&sun.target.position.distanceTo(target)<reach*1e-4)return;
 const distance=reach+RELIEF;
 Object.assign(box,{left:-reach,right:reach,top:reach,bottom:-reach,far:distance*2});
 box.updateProjectionMatrix();
 sun.shadow.normalBias=3*reach/sun.shadow.mapSize.x;
 sun.target.position.copy(target);sun.position.copy(target).addScaledVector(TO_SUN,distance);ctx.markDirty();
}
