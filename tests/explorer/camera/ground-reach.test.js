import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {groundReach} from '../../../src/explorer/camera/focus.js';

// Sloping ground, given by its rise per unit east and south, as a height function and as a plane.
const slope=(east,south)=>({sceneHeight:({x,z})=>x*east+z*south,plane:new THREE.Plane(new THREE.Vector3(-east,1,-south).normalize(),0)});
test('the ground in view reaches to the furthest corner of the frame, on any slope, zoom or shifted frame',()=>{
 for(const surface of [slope(0,0),slope(.2,-.1),slope(-.15,.2)])for(const zoom of [.5,1,8])for(const offset of [[90,170,130],[0,230,.01],[-120,110,90]])for(const shift of [0,-260]){
  const camera=new THREE.OrthographicCamera(-30,30,65,-65,.1,4000),target=new THREE.Vector3();
  camera.position.set(...offset);camera.lookAt(target);camera.zoom=zoom;
  if(shift)camera.setViewOffset(390,844,0,shift,390,844); // As on a phone while a road is selected.
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  const ray=new THREE.Raycaster(),far=Math.max(...[[-1,-1],[-1,1],[1,-1],[1,1]].map(corner=>{
   ray.setFromCamera(new THREE.Vector2(...corner),camera);const {origin,direction}=ray.ray;
   const hit=origin.clone().addScaledVector(direction,-surface.plane.distanceToPoint(origin)/surface.plane.normal.dot(direction));
   return Math.hypot(hit.x,hit.z);
  })),reach=groundReach({camera,controls:{target},surface});
  assert.ok(Math.abs(reach/far-1)<.03,`${reach} for ${far} at zoom ${zoom}, camera ${offset}, shift ${shift}`);
 }
});
