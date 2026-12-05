import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Vector3} from 'three';
import {distanceMeters,project} from '../../../src/explorer/core/geo.js';
import {nearbyCarRoads,routedFleet} from '../../../src/explorer/traffic/simulated-traffic.js';
import portLouis from '../../../src/explorer/data/routes/port-louis-route.json' with {type:'json'};
import grandBaie from '../../../src/explorer/data/routes/grand-baie-route.json' with {type:'json'};
import mahebourg from '../../../src/explorer/data/routes/mahebourg-route.json' with {type:'json'};
import tamarin from '../../../src/explorer/data/routes/tamarin-route.json' with {type:'json'};

function tileKey([lon,lat]){
 return Math.floor((lon-57)*200)+'_'+Math.floor((lat+21)*200);
}
function routeTiles(points){
 const keys=new Set();
 keys.add(tileKey(points[0]));
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],steps=Math.ceil(distanceMeters(a,b));
  for(let j=1;j<=steps;j++)keys.add(tileKey(a.map((v,axis)=>v+(b[axis]-v)*j/steps)));
 }
 return keys;
}
const coords=portLouis.points,tiles=routeTiles(coords);
const start=new Vector3(),tangent=new Vector3();
const routes=[
 [portLouis,'port-louis',[57.5014,-20.1601],110,3055.1,279.5],
 [grandBaie,'grand-baie',[57.5812,-20.0124],26,643.1,51],
 [mahebourg,'mahebourg',[57.707,-20.408],12,412.9,37.2],
 [tamarin,'tamarin',[57.374,-20.325],21,750.8,58.5],
];

test('local cars favor nearby drivable streets even when padded tiles arrive first',()=>{
 const road=(id,kind,start,end,z)=>({id,kind,points:[{x:start,z},{x:end,z}]});
 const distant=road(1,'residential',30,34,1);
 const veryLong=road(2,'primary',-60,60,0);
 const nearby=road(3,'residential',-3,3,2);
 const duplicate=road(3,'residential',-3,3,4);
 const secondary=road(4,'secondary',0,5,4);
 const path=road(5,'footway',-3,3,0);
 const tiny=road(6,'residential',0,1,0);
 const candidates=[distant,veryLong,duplicate,secondary,path,tiny,nearby];
 assert.deepEqual(nearbyCarRoads(candidates,{x:0,z:0},2),[nearby,secondary]);
 assert.deepEqual(nearbyCarRoads(candidates,{x:32,z:1},1),[distant]);
});

test('all four route snapshots retain their source and stay near their towns',()=>{
 for(const [route,town,center,points,length,duration] of routes){
  assert.equal(route.id,town+'-osrm');
  assert.equal(route.license,'ODbL-1.0');
  assert.match(route.attribution,/OpenStreetMap contributors.*FOSSGIS OSRM/);
  assert.match(route.sourceSha256,/^[a-f0-9]{64}$/);
  assert.equal(new URL(route.source).host,'routing.openstreetmap.de');
  assert.equal(route.points.length,points);
  assert.equal(route.distanceM,length);
  assert.equal(route.durationS,duration);
  for(const point of route.points)assert.ok(distanceMeters(center,point)<2500,town);
 }
});

test('routed cars start on the route, travel forward, then hide before restarting',()=>{
 const fleet=routedFleet(tiles),car=fleet[0];
 assert.ok(fleet.length>1&&fleet.length<=8);
 assert.equal(fleet.at(-1).sample,car.sample);
 assert.equal(car.offset,0);
 assert.equal(new Set(fleet.map(v=>v.offset)).size,fleet.length);
 assert.equal(car.sample(0,start,tangent),true);
 const a=project(coords[0]),b=project(coords[1]);
 assert.deepEqual(start.toArray(),[a.x,0,a.z]);
 assert.ok(tangent.dot(new Vector3(b.x-a.x,0,b.z-a.z))>0);
 assert.equal(car.sample(portLouis.durationS*car.speed-1e-6,start,tangent),true);
 const end=project(coords.at(-1));
 assert.ok(start.distanceTo(new Vector3(end.x,0,end.z))<.002);
 assert.equal(car.sample(portLouis.durationS*car.speed,start,tangent),false);
 assert.equal(car.sample(.999,start,tangent),false);
});

test('partial coverage does not reset or draw the route on unloaded streets',()=>{
 assert.deepEqual(routedFleet(undefined),[]);
 assert.deepEqual(routedFleet(new Set(['74_144'])),[],'Flic-en-Flac still uses local simulation');
 const phase=.9,point=new Vector3();
 assert.ok(routedFleet(tiles)[0].sample(phase,point,tangent));
 const covered=new Set([tileKey(coords[0])]);
 assert.ok(routedFleet(covered)[0].sample(0,start,tangent));
 assert.equal(routedFleet(covered)[0].sample(phase,start,tangent),false);
 const restored=new Vector3();
 assert.ok(routedFleet(new Set(tiles))[0].sample(phase,restored,tangent));
 assert.deepEqual(restored.toArray(),point.toArray());
});

test('multiple covered routes share the fleet without starving a town',()=>{
 const allTiles=new Set(routes.flatMap(([route])=>[...routeTiles(route.points)]));
 const combined=routedFleet(allTiles);
 assert.equal(combined.length,8);
 for(const [route] of routes)assert.equal(combined.filter(car=>car.routeId===route.id).length,2);
});

for(const [route,town] of routes)test(town+' route samples align with the bundled streets',()=>{
 const covered=routeTiles(route.points);
 const roads=[];
 for(const key of covered){
  const tile=JSON.parse(readFileSync(new URL('../../../public/explorer/tiles/'+key+'.json',import.meta.url),'utf8'));
  for(const road of tile.roads){
   const points=road.points.map(project);
   for(let i=1;i<points.length;i++){
    const a=points[i-1],dx=points[i].x-a.x,dz=points[i].z-a.z;
    if(dx||dz)roads.push({a,dx,dz,rr:dx*dx+dz*dz});
   }
  }
 }
 const fleet=routedFleet(covered),car=fleet[0];
 assert.equal(fleet.length,8);
 assert.ok(fleet.every(v=>v.routeId===route.id),'these tiles activate only the correct route');
 for(let i=0;i<350;i++){
  const phase=(i/350)*(route.durationS*car.speed);
  assert.ok(car.sample(phase,start,tangent),'every sample resolves to a bundled tile');
  assert.ok(roads.some(({a,dx,dz,rr})=>{
   const x=start.x-a.x,z=start.z-a.z,t=Math.min(1,Math.max(0,(dx*x+dz*z)/rr));
   return (x-t*dx)**2+(z-t*dz)**2<=.25**2; // 2.5 m, in 10 m world units.
  }),`unmapped sample at phase ${phase}`);
 }
});
