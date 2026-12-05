import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createStreetLayout,roadStyle} from '../src/explorer/roads/street-layout.js';
import {nearbyCarRoads,routedFleet} from '../src/explorer/traffic/simulated-traffic.js';
import {project,unproject} from '../src/explorer/core/geo.js';

const source=readFileSync(new URL('../src/explorer/app.js',import.meta.url),'utf8');
// app.js keeps shared state on ctx; the sandbox stands in for it.
const asContext=scope=>Object.assign(scope,{ctx:scope,markDirty(){scope.dirty=true;}});
function production(start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert(a>=0&&b>a,'Production function boundaries found');
 return source.slice(a,b);
}
const emptyRegion={id:'port-louis',roads:[],buildings:[],parks:[]};
const loadRoads=async keys=>keys.map(key=>{
 const {roads}=JSON.parse(readFileSync(new URL('../public/explorer/tiles/'+key+'.json',import.meta.url),'utf8'));
 return {roads,buildings:[]};
});
function streaming(){
 const reads=[],builds=[],root=new THREE.Group(),nodes=new Map();
 let keys=['A','B','C'],height=40,load=async ks=>ks.map(()=>({roads:[],buildings:[]}));
 const scope=asContext(createContext({THREE,createStreetLayout,roadStyle,nearbyCarRoads,routedFleet,AbortController,Set,performance,root,markers:[],cars:[],buildingHits:[],cpuFaces:[],
  groups:{},selectedBuilding:null,renderedStreet:null,localTraffic:null,sceneryKey:'',current:emptyRegion,overviewMode:false,
  roamingRegion:null,streetRequest:null,roamKey:'',roamGeneration:0,demActive:false,demToken:0,surface:null,
  tileIndex:new Set(keys),terrainMeshes:null,roadTapVersion:0,roadPickPaths:[],selectedRoad:null,trafficLines:[],
  data:{land:[],regions:[],mainRoads:[]},colors:{},marineControls:null,themeId:'little',software:false,dirty:false,lastCheck:0,
  controls:{target:new THREE.Vector3()},host:{clientWidth:1440,clientHeight:900},view:()=>height,viewportKeys:()=>keys,unproject,
  fromGeo:point=>{const {x,z}=project(point);return new THREE.Vector3(x,0,z);},
  vector:(x,y,z)=>new THREE.Vector3(x,y,z),groundY:()=>0,seeded:()=>1,path(){},box(){},
  clearRoadHover(){},compile(){},freeLabel(){},setTerrainStatus(){},requestElevation(){},
  document:{querySelectorAll:()=>[]},
  $:id=>{if(!nodes.has(id))nodes.set(id,{checked:true,hidden:true});return nodes.get(id);},
  tileStore:{read:(ks,signal)=>{reads.push({keys:[...ks],signal});return load(ks,signal);}}
 }));
 scope.group=name=>{const g=new THREE.Group();g.name=name;root.add(g);scope.groups[name]=g;return g;};
 runInContext(production('function clearWorld(){','function inPolygon('),scope);
 runInContext(production('function buildWorld(','// Geometry is imported'),scope);
 const build=scope.buildWorld;
 scope.buildWorld=(region,overview=false)=>{builds.push({region,overview});build(region,overview);};
 runInContext(production('async function trackDetail(){','function setupSearch(){'),scope);
 return {scope,reads,builds,track:()=>scope.trackDetail(),
  set keys(v){keys=v;},set view(v){height=v;},set load(v){load=v;}};
}

test('covered street subsets reuse actual meshes without accumulating tile coverage',{timeout:2000},async()=>{
 const h=streaming();await h.track();
 const meshRoot=h.scope.groups.buildings,region=h.scope.renderedStreet;
 h.keys=['B'];await h.track();await h.track();
 assert.equal(h.reads.length,1);assert.equal(h.builds.length,1);
 assert.equal(h.scope.groups.buildings,meshRoot);assert.equal(h.scope.renderedStreet,region);
 h.keys=['B','D'];await h.track();
 assert.equal(h.reads.length,2);assert.equal(h.builds.length,2);
 assert.deepEqual([...h.scope.renderedStreet.tileKeys],['B','D']);
 assert.notEqual(h.scope.groups.buildings,meshRoot);
 h.keys=['A'];await h.track();
 assert.equal(h.builds.length,3,'No union of previously visited footprints');
});

test('a pan in cached Flic-en-Flac streets retargets cars without rebuilding meshes',{timeout:2000},async()=>{
 const h=streaming(),s=h.scope;
 const coverage=['72_142','72_143','73_142','73_143','73_144','74_142','74_143','74_144','74_145','74_146',
  '75_142','75_143','75_144','75_145','75_146','76_142','76_143','76_144','76_145','76_146'];
 h.keys=coverage;h.view=35;h.load=loadRoads;
 const origin=s.fromGeo([57.3725,-20.2775]),target=s.controls.target;
 target.copy(origin);await h.track();
 const groups=[s.groups.roads,s.groups.buildings,s.groups.traffic],models=[...s.groups.traffic.children];
 const curves=()=>Array.from(s.cars,car=>car.curve);
 const initial=curves();
 assert.equal(initial.length,14);
 target.x+=1;await h.track();
 assert.deepEqual(curves(),initial,'A small camera nudge keeps local paths');

 h.keys=coverage.slice(0,14).filter(key=>key!=='74_146');
 target.copy(origin).add(new THREE.Vector3(-47,0,25));s.lastCarTime=500;
 await h.track();
 assert.equal(h.reads.length,1);assert.equal(h.builds.length,1);
 assert.deepEqual([s.groups.roads,s.groups.buildings,s.groups.traffic],groups);
 assert.deepEqual(s.groups.traffic.children,models);
 const cam=new THREE.OrthographicCamera(-28,28,17.5,-17.5,.1,22000);
 cam.position.copy(target).add(new THREE.Vector3(90,170,130));cam.lookAt(target);cam.updateMatrixWorld();
 const inView=curve=>{const p=curve.getPoint(.5).project(cam);return Math.abs(p.x)<.9&&Math.abs(p.y)<.9;};
 assert.equal(initial.some(inView),false,'Old paths are outside the new frame');
 assert.ok(curves().some(inView),'At least one refreshed local road is in frame');
 assert.equal(s.lastCarTime,-Infinity,'New paths update even if the animation clock is paused');
});

test('retargeting local paths does not change the routed fleet or car budget',async()=>{
 const h=streaming(),s=h.scope;
 h.keys=['99_167','100_167','101_167'];h.view=35;h.load=loadRoads;
 s.controls.target.copy(s.fromGeo([57.5014,-20.1601]));await h.track();
 const routed=()=>Array.from(s.cars).filter(car=>car.routeId);
 const models=routed().map(({g,sample})=>[g,sample]);
 const previous=Array.from(s.cars).filter(car=>car.curve).map(car=>car.curve);
 assert.equal(models.length,8);assert.equal(previous.length,6);
 s.controls.target.x+=35;await h.track();
 assert.ok(Array.from(s.cars).some(car=>car.curve&&!previous.includes(car.curve)));
 assert.deepEqual(routed().map(({g,sample})=>[g,sample]),models);
 assert.equal(s.cars.length,14);assert.equal(h.builds.length,1);
});

test('LOD changes rebuild, while completed terrain/style rebuilds retain their coverage',{timeout:2000},async()=>{
 const h=streaming();await h.track();
 h.view=100;await h.track();
 assert.equal(h.builds.length,2);assert.equal(h.scope.renderedStreet.simple,true);
 h.scope.demActive=true;h.scope.buildWorld(h.scope.roamingRegion);
 const rebuilt=h.scope.groups.buildings;
 h.keys=['B'];await h.track();
 assert.equal(h.builds.length,3);assert.equal(h.scope.groups.buildings,rebuilt);
 assert.equal(h.scope.demActive,true,'Reuse does not reset newly applied terrain');
 h.scope.clearWorld();await h.track();
 assert.equal(h.builds.length,4,'A cleared scene must not reuse stale keys');
 h.view=40;await h.track();assert.equal(h.builds.length,5);
});

test('return to rendered coverage cancels pending expansion even if its loader ignores abort',{timeout:2000},async()=>{
 const h=streaming();await h.track();
 let resolve;
 h.load=()=>new Promise(r=>{resolve=r;});h.keys=['A','B','D'];
 const pending=h.track(),request=h.scope.streetRequest;
 await h.track();assert.equal(h.reads.length,2,'Identical pending request is shared');
 h.keys=['B'];await h.track();
 assert.equal(request.signal.aborted,true);assert.equal(h.scope.streetRequest,null);
 resolve([{roads:[],buildings:[]}]);await pending;
 assert.equal(h.builds.length,1);assert.deepEqual([...h.scope.renderedStreet.tileKeys],['A','B','C']);
});

test('newest uncovered request wins and an older finally cannot clear its controller',{timeout:2000},async()=>{
 const h=streaming();await h.track();
 const ready=[];h.load=()=>new Promise(r=>ready.push(r));
 h.keys=['D'];const older=h.track();
 h.keys=['E'];const newer=h.track(),request=h.scope.streetRequest;
 ready[0]([{roads:[],buildings:[]}]);await older;
 assert.equal(h.scope.streetRequest,request);
 ready[1]([{roads:[],buildings:[]}]);await newer;
 assert.deepEqual([...h.scope.renderedStreet.tileKeys],['E']);assert.equal(h.builds.length,2);
});

test('horizon fallback discards coverage and cannot be overwritten by an aborted load',{timeout:2000},async()=>{
 const h=streaming();await h.track();let resolve;
 h.load=()=>new Promise(r=>{resolve=r;});h.keys=['D'];const pending=h.track();
 h.keys=null;await h.track();
 assert.equal(h.scope.overviewMode,true);assert.equal(h.scope.renderedStreet,null);
 resolve([{roads:[],buildings:[]}]);await pending;
 assert.equal(h.scope.overviewMode,true);assert.equal(h.builds.length,2);
});

test('failed street load clears pending identity and can be retried for the same keys',{timeout:2000},async()=>{
 const h=streaming();h.load=async()=>{throw Error('offline');};await h.track();
 assert.equal(h.scope.streetRequest,null);assert.equal(h.scope.roamKey,'');
 h.load=async ks=>ks.map(()=>({roads:[],buildings:[]}));await h.track();
 assert.equal(h.reads.length,2);assert.equal(h.builds.length,1);
});

test('wide tilted orthographic views fit foreground and distant land without changing their framing',()=>{
 const maxTilt=Math.PI*.43,vertical=Math.cos(maxTilt),horizontal=Math.sin(maxTilt);
 const camera=new THREE.OrthographicCamera(-100,100,80,-80,.1,22000);
 camera.position.set(0,230*vertical,230*horizontal);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 let span=15500;
 const scope=asContext(createContext({camera,cameraOffset:new THREE.Vector3(),BASE_CAMERA_FAR:22000,
  controls:{target:new THREE.Vector3()},view:()=>span,dirty:false}));
 runInContext(production('function fitCameraDepth(','function queueZoom('),scope);
 camera.top=span/2;camera.bottom=-span/2;camera.updateProjectionMatrix();
 const samples=[-1,1].map(sign=>new THREE.Vector3(0,0,sign*.45*span/vertical));
 const original=samples.map(point=>point.clone().project(camera));
 assert.ok(original.some(p=>Math.abs(p.z)>1),'Fixture reproduces clipping before the fit');
 scope.fitCameraDepth();camera.updateMatrixWorld();
 for(const [i,point] of samples.entries()){
  const p=point.clone().project(camera);
  assert.ok(Math.abs(p.z)<1,'Depth now lies inside the clip volume');
  assert.ok(Math.abs(p.y-original[i].y)<1e-9,'Screen-space framing is unchanged');
 }
 assert.ok(camera.far>22000);
 span=35;scope.fitCameraDepth();
 assert.equal(camera.far,22000,'Zooming into town restores the normal depth range');
 assert.ok(camera.position.length()<1100);
});

test('tick refreshes camera matrices before every screen-space consumer without hover/detail side effects',()=>{
 const camera=new THREE.OrthographicCamera(-100,100,80,-80,.1,22000);
 camera.position.set(90,170,130);
 const controls=new OrbitControls(camera,null);controls.autoRotate=true;controls.autoRotateSpeed=40;
 controls.update(0);camera.updateMatrixWorld();
 const observed=[];
 const check=name=>{
  const independent=camera.clone();independent.updateMatrixWorld();
  const point=new THREE.Vector3(45,4,-30),actual=point.clone().project(camera),expected=point.project(independent);
  assert.ok(actual.distanceTo(expected)*1440<1e-6,name+' uses current matrices');observed.push(name);
 };
 const scope=asContext(createContext({camera,cameraOffset:new THREE.Vector3(),BASE_CAMERA_FAR:22000,controls,requestAnimationFrame(){},document:{hidden:false},previousFrame:0,
  motionTime:0,reducedMotion:{matches:false},marineControls:null,followSun(){},animateCars(){},
  animation:null,desiredView:null,held:new Set(),groundY:()=>0,dirty:true,lastCheck:Infinity,
  groups:{},scene:new THREE.Scene(),software:false,overviewMode:false,lastRender:0,demActive:false,surface:null,view:()=>40,
  updateRoadHover:()=>check('hover'),updateRoadLocator:()=>check('locator'),
  animateScenery(){},drawWeather:()=>check('weather'),renderer:{render:()=>check('render')},updateLabels(){}}));
 runInContext(production('function fitCameraDepth(','function queueZoom('),scope);
 runInContext(production('function tick(time){','async function init()'),scope);
 for(const time of [16,32,48])scope.tick(time);
 assert.deepEqual(observed,['hover','locator','weather','render','hover','locator','weather','render','hover','locator','weather','render']);
 camera.zoom=1.4;camera.updateProjectionMatrix();camera.position.x+=20;controls.target.x+=20;
 scope.tick(64);assert.equal(observed.length,16);
 // Null DOM controls never connected listeners (dispose requires a DOM element).
});
