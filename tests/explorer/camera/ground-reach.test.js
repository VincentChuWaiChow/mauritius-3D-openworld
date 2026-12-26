import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {groundReach,land} from '../../../src/explorer/camera/focus.js';
import {index,surface} from '../world/island-files.js';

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
  assert.ok(Math.abs(reach/far-1)<1e-3,`${reach} for ${far} at zoom ${zoom}, camera ${offset}, shift ${shift}`);
 }
});
test('a line of sight finds the ground all over the island, as the picture shows it, and rests there',()=>{
 let seed=1,missed=0;const random=()=>(seed=seed*16807%2147483647)/2147483647,[west,north,east,south]=index.bounds,count=8000;
 for(let i=0;i<count;i++){
  // The lowest view that the controls allow to the highest one, moved across the ground as by a fast finger.
  const tilt=.07*Math.PI+random()*.43*Math.PI,camera=new THREE.OrthographicCamera(),target=new THREE.Vector3(west+random()*(east-west),0,north+random()*(south-north));
  target.y=surface.sceneHeight(target);target.x+=random()*20-10;target.z+=random()*20-10;
  camera.position.setFromSphericalCoords(250,Math.PI/2-tilt,random()*7).add(target);const from=target.clone(),sight=from.clone().sub(camera.position).normalize();
  land({camera,controls:{target},surface},target);
  assert.ok(target.clone().sub(from).cross(sight).length()<1e-6,'It stays where it was in the picture');
  if(Math.abs(surface.sceneHeight(target)-target.y)>.001)missed++; // At the brink of a cliff the ground ends.
  for(let again=0;again<9;again++){from.copy(target);land({camera,controls:{target},surface},target);}
  assert.ok(target.distanceTo(from)<.001,'It rests');
 }
 assert.ok(missed<count/500,`${missed} of ${count} off the ground`);
});
