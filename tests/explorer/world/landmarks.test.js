import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LANDMARKS,withLandmarks,nearbyLandmarks,sceneryVegetationArea} from '../../../src/explorer/world/landmarks.js';
import {searchPlaces} from '../../../src/explorer/ui/search.js';
import {project} from '../../../src/explorer/core/geo.js';
const places=withLandmarks(JSON.parse(readFileSync(new URL('../../../public/explorer/places.json',import.meta.url))).places);
test('landmark aliases locate dunes without replacing Chamarel village',()=>{
 for(const q of ['7 colors','seven coloured earth','Terres des Sept Couleurs'])assert.equal(searchPlaces(places,q)[0].scenery,'dunes');
 assert.equal(searchPlaces(places,'Chamarel')[0].kind,'village');
 assert.equal(searchPlaces(places,'Chamarel Waterfall')[0].scenery,'waterfall');
 assert.equal(places.filter(p=>p.id==='w133131985').length,1);
});
const modelled=LANDMARKS.filter(site=>site.scenery);
test('scenery is bounded to nearby detail views and removed at island scale',()=>{
 assert.deepEqual(modelled.map(site=>site.scenery),['dunes','waterfall','boulder']);
 assert.deepEqual(modelled.filter(site=>site.relief).map(site=>site.scenery),['waterfall','boulder']);
 for(const site of modelled){
  const center=project(site.center);
  assert(nearbyLandmarks(center,75).includes(site));
  assert.equal(nearbyLandmarks(center,7600).length,0);
  assert.equal(nearbyLandmarks(center,75,true).length,0);
  assert.equal(nearbyLandmarks({x:center.x+1000,z:center.z},75).length,0);
  assert(nearbyLandmarks({x:center.x+120,z:center.z},75).includes(site)&&!nearbyLandmarks({x:center.x+120,z:center.z},20).includes(site),'A closer view needs less around it');
  assert(site.view>site.radius*2&&site.view<450);
 }
});
test('the falls clear the pool and the drop but leave the plateau forest',()=>{
 const {x,z}=project(modelled.find(site=>site.scenery==='waterfall').center);
 const cleared=(dx,dz)=>sceneryVegetationArea({x:x+dx,z:z+dz});
 assert(cleared(-6,1)&&cleared(-2.2,-1.2)&&cleared(-8,1.5));
 assert(!cleared(1,1)&&!cleared(0,-4)&&!cleared(-5,8));
});
test('landmark names and aliases resolve without duplicates or replacing villages',()=>{
 for(const [query,name] of [['Le Morne Brabant','Le Morne Brabant'],['morne brabant','Le Morne Brabant'],['Trou-aux-Cerfs','Trou aux Cerfs'],['Curepipe volcano','Trou aux Cerfs'],['Ganga Talao','Ganga Talao'],['Peter Botte','Pieter Both'],['Grand Bassin','Ganga Talao']]){
  assert.equal(searchPlaces(places,query)[0]?.name,name,query);
 }
 assert.equal(searchPlaces(places,'Le Morne')[0].kind,'village');
 for(const site of LANDMARKS){
  assert.equal(places.filter(p=>p.id===site.id).length,1);
  assert.match(site.description,/illustrative/i);
  assert(site.view<450);
  assert(site.center[0]>57.2&&site.center[0]<57.9);
  assert(site.center[1]>-20.6&&site.center[1]<-19.9);
 }
});
test('a peak opens far enough out to show the mountain, other places as before',()=>{
 const [peak,village]=withLandmarks([{id:'n1',kind:'peak'},{id:'n2',kind:'village'}]);
 assert.equal(peak.view,120);assert.equal(village.view,undefined);
 assert(places.some(p=>p.kind==='peak'));assert(places.filter(p=>p.kind==='peak').every(p=>p.view===120));
});
