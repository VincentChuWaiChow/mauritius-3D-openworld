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

test('towers that rise into the view and summits that shade it are in the shadow map',()=>{
 for(const span of [12,35,240]){
  const {camera,controls:{target},sun}=rig(span),inside=p=>sun.shadow.getFrustum().containsPoint(p),ray=new THREE.Raycaster();
  assert.ok(inside(target.clone().addScaledVector(TO_SUN,(82.8-target.y)/TO_SUN.y)),`An 828 m summit between the sun and a view of ${span}`);
  for(const x of [-1,1]){
   ray.setFromCamera(new THREE.Vector2(x,-1),camera);const {origin,direction}=ray.ray;
   assert.ok(inside(origin.clone().addScaledVector(direction,(origin.y-target.y-12)/-direction.y)),`The roof of a 120 m tower at the lower edge of a view of ${span}`);
  }
 }
});
test('a street gets sharp shadows without stripes: under a metre per shadow texel, offset by one to three',()=>{
 for(const span of [12,34.6,240]){
  const {shadow,castShadow}=rig(span).sun,texel=(shadow.camera.right-shadow.camera.left)/shadow.mapSize.x;
  assert.ok(castShadow&&(span>35||texel*10<1)&&shadow.normalBias>texel&&shadow.normalBias<texel*3);
 }
});

test('the sun follows the view, keeps its direction and asks for no frame of its own',()=>{
 const ctx=rig(35);ctx.controls.target.x+=50;ctx.camera.position.x+=50;followSun(ctx);
 assert.ok(ctx.sun.target.position.distanceTo(ctx.controls.target)<1e-9);assert.equal(ctx.dirty,false);
 assert.ok(ctx.sun.position.clone().sub(ctx.sun.target.position).normalize().distanceTo(TO_SUN)<1e-9);
});
