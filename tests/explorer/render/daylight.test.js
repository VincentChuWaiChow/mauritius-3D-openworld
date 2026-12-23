import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {addDaylight,followSun,TO_SUN} from '../../../src/explorer/render/daylight.js';
import {ORIGIN} from '../../../src/explorer/core/geo.js';

// A viewport of `span` world units, seen from the default south-east camera.
function rig(span,offset=[90,170,130],aspect=16/9){
 const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-span*aspect/2,span*aspect/2,span/2,-span/2,.1,22000);
 const controls={target:new THREE.Vector3(300,4,-200)};
 camera.position.copy(controls.target).add(new THREE.Vector3(...offset));camera.lookAt(controls.target);camera.updateMatrixWorld();
 const ctx={scene,camera,controls,dirty:false,markDirty(){ctx.dirty=true;}};
 addDaylight(ctx);followSun(ctx);scene.updateMatrixWorld(true);ctx.sun.shadow.updateMatrices(ctx.sun);
 return ctx;
}

test('the sun stands where it can stand over Mauritius',()=>{
 // Solar declination that would put the sun there; the real one stays within 23.44°.
 const lat=THREE.MathUtils.degToRad(ORIGIN.lat),north=-TO_SUN.z;
 const declination=THREE.MathUtils.radToDeg(Math.asin(TO_SUN.y*Math.sin(lat)+north*Math.cos(lat)));
 assert.ok(Math.abs(TO_SUN.length()-1)<1e-12);
 assert.ok(Math.abs(declination)<1,`equinox sun, got declination ${declination.toFixed(1)}`);
});

test('open sunlit ground receives about one unit of light, so palette colours stay themselves',()=>{
 const {scene,sun}=rig(100),sky=scene.children.find(o=>o.isHemisphereLight);
 for(const channel of ['r','g','b']){
  const light=(sun.color[channel]*sun.intensity*TO_SUN.y+sky.color[channel]*sky.intensity)/Math.PI;
  assert.ok(light>.97&&light<1.08,`${channel} ${light.toFixed(3)}`);
 }
 // Grey PNG (colour type 0): grain cannot shift a palette hue.
 for(const name of ['asphalt','grassland','stucco','roof-concrete','roof-metal'])
  assert.equal(fs.readFileSync(`public/explorer/textures/${name}.png`)[25],0,name);
});

test('shadows cover every corner of the view at any zoom and tilt',()=>{
 for(const span of [12,35,240,7600])for(const offset of [[90,170,130],[0,230,.01],[200,60,40]]){
  const {camera,controls,sun}=rig(span,offset),ground=new THREE.Plane(new THREE.Vector3(0,1,0),-controls.target.y),ray=new THREE.Raycaster();
  for(const corner of [[-1,-1],[1,-1],[1,1],[-1,1]]){
   ray.setFromCamera(new THREE.Vector2(...corner),camera);
   const hit=ray.ray.origin.clone().addScaledVector(ray.ray.direction,ground.distanceToPoint(ray.ray.origin)/-ray.ray.direction.y);
   assert.ok(sun.shadow.getFrustum().containsPoint(hit),`span ${span}, camera ${offset}, corner ${corner}`);
  }
 }
});

test('a street gets sharp shadows: under a metre per shadow texel',()=>{
 const {sun}=rig(34.6),shadow=sun.shadow;
 assert.ok((shadow.camera.right-shadow.camera.left)/shadow.mapSize.x*10<1);
});

test('a settled view asks for no more frames',()=>{
 const ctx=rig(35);ctx.dirty=false;followSun(ctx);assert.equal(ctx.dirty,false);
 // The camera target approaches the ground by ever smaller steps.
 ctx.controls.target.y+=1e-5;ctx.camera.position.y+=1e-5;followSun(ctx);assert.equal(ctx.dirty,false);
 ctx.controls.target.x+=1;followSun(ctx);assert.equal(ctx.dirty,true);
 assert.ok(ctx.sun.position.clone().sub(ctx.sun.target.position).normalize().distanceTo(TO_SUN)<1e-9);
});
