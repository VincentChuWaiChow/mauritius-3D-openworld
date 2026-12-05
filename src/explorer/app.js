import {mountWeather} from './ui/weather.js';
import {surfaceTextures} from './world/surface-textures.js';
import {createStreetLayout,roadStyle} from './roads/street-layout.js';
import {sceneryPlacement,scenerySkirt} from './world/scenery-placement.js';
import {withLandmarks,nearbyLandmarks,sceneryVegetationArea} from './world/landmarks.js';
import {searchPlaces,panelAlpha} from './ui/search.js';
import {TerrainSurface} from './world/surface.js';
import {visibleTileKeys} from './streaming/tile-store.js';
import {trafficTile, readTraffic, refreshMs, congestionColors, normalizeTrafficToken} from './traffic/traffic-tiles.js';
import {nearbyCarRoads,routedFleet} from './traffic/simulated-traffic.js';
import {ribbon,roadPass} from './roads/road-ribbon.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {project, unproject} from './core/geo.js';
import {buildTerrainGeometry} from './world/terrain.js';
import {THEMES,selectLook,windowSlots} from './world/style.js';
import {selectBuildingCluster,cameraSpan} from './camera/focus.js';
import {createWebGLRenderer} from '../webgl-renderer.js';
import {createContext,BASE_CAMERA_FAR} from './core/context.js';
document.documentElement.dataset.started='true';
const $=id=>document.getElementById(id);
const ctx=createContext();
ctx.textures=surfaceTextures(ctx.assets,()=>{ctx.markDirty();},failedTexture);
// Orthographic scale is measured in world units across the viewport height.
const MIN_VIEW=3, MAX_VIEW=15500;
const view=()=>ctx.span/ctx.camera.zoom;
function setView(h){
 ctx.camera.zoom=ctx.span/THREE.MathUtils.clamp(h,MIN_VIEW,MAX_VIEW);
 ctx.camera.updateProjectionMatrix(); ctx.markDirty();
}
function fitCameraDepth(){
 const offset=ctx.cameraOffset.subVectors(ctx.camera.position,ctx.controls.target),distance=offset.length();
 if(offset.y<=0)return;
 // At shallow angles the foreground extends toward the camera as the view widens.
 // Moving along the sightline changes clip depth, not the orthographic framing.
 const vertical=offset.y/distance;
 const shift=ctx.camera.view?.enabled?Math.abs(ctx.camera.view.offsetY)/ctx.camera.view.fullHeight:0;
 const halfDepth=(view()*(.5+shift)*Math.hypot(offset.x,offset.z)/distance+200)/vertical; // Allow terrain and building relief.
 const setback=Math.max(250,halfDepth+5),far=Math.max(BASE_CAMERA_FAR,setback+halfDepth+5);
 if(Math.abs(distance-setback)>.001){ctx.camera.position.copy(ctx.controls.target).addScaledVector(offset,setback/distance);ctx.markDirty();}
 if(Math.abs(ctx.camera.far-far)>.01){ctx.camera.far=far;ctx.camera.updateProjectionMatrix();ctx.markDirty();}
}
function queueZoom(factor,point=null){
 ctx.roadTapVersion++;ctx.animation=null; ctx.anchor=point; ctx.desiredView=THREE.MathUtils.clamp((ctx.desiredView??view())*factor,MIN_VIEW,MAX_VIEW);
}
const fromGeo=point=>{const p=project(point);return new THREE.Vector3(p.x,0,p.z)};
const vector=(x,y,z)=>new THREE.Vector3(x,y,z);
async function getMarineControls(){
 if(ctx.marineControls)return ctx.marineControls;
 ctx.marineLoading??=import('./marine-controls.js').then(({mountMarine})=>ctx.marineControls=mountMarine({
  scene:ctx.scene,software:ctx.software,ground:groundY,coastline:ctx.data.land,toggle:$('marine-enabled'),details:$('marine-details'),status:$('marine-status'),waveButton:$('marine-waves'),
  reducedMotion:ctx.reducedMotion,url:ctx.assets+'marine/index.json',onChange(){if(ctx.software)collectFaces();ctx.markDirty();},
 }));
 try{return await ctx.marineLoading;}catch(error){
  ctx.marineLoading=null;$('marine-details').hidden=!$('marine-enabled').checked;$('marine-status').textContent='Marine layer unavailable. Toggle off and on to retry.';throw error;
 }
}
function marineSource(place){$('marine-source').hidden=!place?.marine;if(place?.marine)$('marine-source').href=place.sourceUrl;}
function seeded(n){let x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
function bucket(group,color){group.userData.buckets??=new Map();if(!group.userData.buckets.has(color))group.userData.buckets.set(color,[]);return group.userData.buckets.get(color)}
function tri(group,color,a,b,c){bucket(group,color).push(...a,...b,...c)}
function quad(g,c,a,b,d,e){tri(g,c,a,b,d);tri(g,c,a,d,e)}
function box(g,c,x,y,z,w,h,d){let x0=x-w/2,x1=x+w/2,z0=z-d/2,z1=z+d/2,y1=y+h;quad(g,c,[x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0]);quad(g,c,[x0,y,z0],[x0,y1,z0],[x1,y1,z0],[x1,y,z0]);quad(g,c,[x1,y,z0],[x1,y1,z0],[x1,y1,z1],[x1,y,z1]);quad(g,c,[x1,y,z1],[x1,y1,z1],[x0,y1,z1],[x0,y,z1]);quad(g,c,[x0,y,z1],[x0,y1,z1],[x0,y1,z0],[x0,y,z0]);}
function cone(g,c,x,y,z,r,h,sides=6){for(let i=0;i<sides;i++){let a=i/sides*Math.PI*2,b=(i+1)/sides*Math.PI*2;tri(g,c,[x+Math.cos(a)*r,y,z+Math.sin(a)*r],[x,y+h,z],[x+Math.cos(b)*r,y,z+Math.sin(b)*r]);}}
function polygon(g,c,pts,y){if(pts.length<3)return;const contour=pts.map(p=>new THREE.Vector2(p.x,p.z));const indices=THREE.ShapeUtils.triangulateShape(contour,[]);const offset=v=>g.name==='buildings'?0:groundY(v);for(const [a,b,d] of indices)tri(g,c,[pts[a].x,offset(pts[a])+y,pts[a].z],[pts[d].x,offset(pts[d])+y,pts[d].z],[pts[b].x,offset(pts[b])+y,pts[b].z]);}
function groundY(point){return ctx.demActive&&ctx.surface?ctx.surface.sceneHeight(point):0;}
function path(g,c,pts,width,y,layout=null){
 const samples=[];
 for(let i=0;i<pts.length;i++){
   const b=pts[i],a=pts[i-1]??b, dx=b.x-a.x,dz=b.z-a.z;
   const n=ctx.demActive?Math.min(60,Math.max(1,Math.ceil(Math.hypot(dx,dz)/6))):1;
   for(let j=1;j<=n;j++){
     const x=a.x+dx*j/n,z=a.z+dz*j/n;
     samples.push({x,z,y:groundY({x,z})+y});
   }
 }
 ribbon(samples,width,(a,b,d,e)=>{
  for(const patch of layout?layout.clipRoad([a,b,d,e]):[[a,b,d,e]]){
   if(ctx.demActive&&ctx.surface)ctx.surface.drape(patch.map(p=>[p[0],p[2]]),y,(v1,v2,v3)=>tri(g,c,v1,v2,v3));
   else for(let i=1;i<patch.length-1;i++)tri(g,c,patch[0],patch[i],patch[i+1]);
  }
 });
}
function materialFor(group,color){
 const name=group.name;
 if(name==='roadSelection')return new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,toneMapped:false,depthWrite:false});
 let pattern;
 if(name==='roads')pattern=color===ctx.colors.roads?'asphalt':null;
 if(name==='land')pattern=color===ctx.colors.shore?'coral-sand':color===ctx.colors.land?'grassland':null;
 if(name==='nature'&&color===ctx.colors.park)pattern='grassland';
 if(name==='buildings'){
   const wall=ctx.colors.walls.indexOf(color),roof=ctx.colors.roofs.indexOf(color);
   pattern=wall>=0?['stucco','window-grid','masonry','stucco'][wall]:roof>=0?['roof-terracotta','roof-pale','roof-metal','roof-concrete','roof-pale','roof-terracotta'][roof]:null;
 }
 const options={color,side:THREE.DoubleSide,roughness:.94,metalness:.0,flatShading:true};
 if(pattern&&!ctx.software)options.map=textureFor(pattern);
 return new THREE.MeshStandardMaterial(options);
}
function compile(g){for(const [color,positions]of g.userData.buckets||[]){
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 const uv=[];for(let i=0;i<positions.length;i+=9){
   const ax=positions[i],ay=positions[i+1],az=positions[i+2];
   const bx=positions[i+3],by=positions[i+4],bz=positions[i+5];
   const cx=positions[i+6],cy=positions[i+7],cz=positions[i+8];
   const nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay), ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az), nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
   const roof=Math.abs(ny)>Math.abs(nx)*.7&&Math.abs(ny)>Math.abs(nz)*.7;
   for(let j=i;j<i+9;j+=3){const x=positions[j],y=positions[j+1],z=positions[j+2];
     const u=roof?x*.43:(Math.abs(nx)>Math.abs(nz)?z*.6:x*.6);
     const v=roof?z*.43:y*.9;uv.push(u,v);
   }
 }
 geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
 const mesh=new THREE.Mesh(geo,materialFor(g,color));mesh.userData.color=color;
 mesh.castShadow=g.name==='buildings';mesh.receiveShadow=g.name==='buildings'||g.name==='land';g.add(mesh);
 }delete g.userData.buckets;}
function failedTexture(texture){
 ctx.root.traverse(({material})=>{if(material?.map===texture){material.map=null;material.needsUpdate=true;}});
}
function textureFor(name){return ctx.textures(name);}
function group(name){const g=new THREE.Group();g.name=name;ctx.root.add(g);ctx.groups[name]=g;return g;}
function tree(g,x,z,size=1,seed=0){if(sceneryVegetationArea({x,z}))return;const floor=groundY({x,z});box(g,'#887b51',x,floor+.1,z,.2*size,1.1*size,.2*size);cone(g,['#3f8356','#548e56','#609a5b','#408c65'][seed%4],x,floor+.75*size,z,.85*size,1.5*size,5);cone(g,'#76a966',x,floor+1.5*size,z,.6*size,1.1*size,5);}
function palm(g,x,z,size=1){if(sceneryVegetationArea({x,z}))return;const floor=groundY({x,z});box(g,'#a48a61',x,floor+.1,z,.15*size,1.7*size,.15*size);for(let i=0;i<6;i++){const a=i*Math.PI/3;const dx=Math.cos(a),dz=Math.sin(a);tri(g,i%2?'#4b9577':'#378367',[x,floor+1.9*size,z],[x+dx*1.2*size-dz*.22*size,floor+1.5*size,z+dz*1.2*size+dx*.22*size],[x+dx*1.5*size,floor+1.3*size,z+dz*1.5*size]);}}
function clearWorld(){ctx.renderedStreet=null;ctx.localTraffic=null;ctx.lastCarTime=-Infinity;ctx.sceneryKey='';ctx.markers.forEach(m=>m.el.remove());ctx.markers=[];ctx.cars=[];ctx.buildingHits=[];ctx.selectedBuilding=null;ctx.cpuFaces=[];ctx.root.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose()});ctx.root.clear();ctx.groups={};$('detail').hidden=true;}
function inPolygon(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a.z>p.z)!==(b.z>p.z))&&(p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x))inside=!inside;}return inside;}
function heightMeters(value){
 if(value==null)return NaN;
 const text=String(value).trim().toLowerCase().replace(',','.');
 const m=text.match(/^([0-9]+(?:\.[0-9]+)?)\s*(m|metre|meter|metres|meters|ft|feet|')?$/);
 if(!m)return NaN;
 return Number(m[1])*(m[2]==='ft'||m[2]==='feet'||m[2]==="'"?.3048:1);
}
function buildRoof(g,points,roof,wall,y,height,look){
 polygon(g,roof,points,y+height);
 if(points.length!==4||height>1.9||!look.pitched)return;
 const edge=points.map((p,i)=>Math.hypot(p.x-points[(i+1)%4].x,p.z-points[(i+1)%4].z));
 if(Math.min(...edge)<.65||Math.max(...edge)>9)return;
 const mids=(i,j)=>[(points[i].x+points[j].x)/2,(points[i].z+points[j].z)/2];
 const first=edge[0]>=edge[1]?[0,3,1,2]:[0,1,3,2];
 const [a,b,c,d]=first, ridgeA=mids(a,b),ridgeB=mids(c,d),rise=Math.min(.44,Math.min(...edge)*.29);
 const v=(i,yy)=>[points[i].x,yy,points[i].z],r=(mid)=>[mid[0],y+height+rise,mid[1]];
 quad(g,roof,v(a,y+height),v(c,y+height),r(ridgeB),r(ridgeA));
 quad(g,roof,v(b,y+height),v(d,y+height),r(ridgeB),r(ridgeA));
 tri(g,wall,v(a,y+height),v(b,y+height),r(ridgeA));
 tri(g,wall,v(c,y+height),v(d,y+height),r(ridgeB));
}
function marker(name,icon,position,action){const el=document.createElement('button');el.className='pin';el.setAttribute('aria-label',name);el.innerHTML=icon+'<span></span>';el.querySelector('span').textContent=name;el.onclick=action;$('labels').append(el);ctx.markers.push({el,position});}
async function loadRoadData(retry=false){
 if(ctx.roadIndex)return true;
 if(!retry&&Date.now()<ctx.roadRetryAfter)return false;
 if(!ctx.roadLoad)ctx.roadLoad=Promise.all([import('./roads.js'),fetch(ctx.assets+'roads/index.json').then(r=>{if(!r.ok)throw Error('Road names unavailable');return r.json();})])
  .then(([module,index])=>{
   if(index.version!==1||!Array.isArray(index.roads))throw Error('Road names unavailable');
   ctx.roadModule=module;ctx.roadIndex=index;
   for(const road of index.roads)for(const id of road.wayIds)ctx.roadsByWay.set(id,road);
   ctx.markDirty();return true;
  }).catch(()=>{ctx.roadRetryAfter=Date.now()+30000;return false;}).finally(()=>{ctx.roadLoad=null;});
 return ctx.roadLoad;
}
function clearRoadHover(keepPointer=false){if(!keepPointer)ctx.roadPointer=null;ctx.roadHover=null;$('road-tooltip').hidden=true;}
function drawSelectedRoad(){
 const old=ctx.groups.roadSelection;
 if(old){old.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});ctx.root.remove(old);delete ctx.groups.roadSelection;}
 if(ctx.selectedRoad?.paths){
  const g=group('roadSelection');ctx.roadOutlineWidth=Math.max(.18,view()/ctx.host.clientHeight*3.5);
  for(const points of ctx.selectedRoad.paths){const line=points.map(fromGeo);path(g,'#fffef8',line,ctx.roadOutlineWidth*2,.095);path(g,'#175b45',line,ctx.roadOutlineWidth,.105);}
  compile(g);
 }
 if(ctx.software)collectFaces();ctx.markDirty();
}
function clearRoadSelection(){
 const hadSelection=!!ctx.selectedRoad;
 ctx.roadTapVersion++;ctx.roadSelectionVersion++;ctx.roadSelectionRequest?.abort();ctx.roadSelectionRequest=null;
 ctx.selectedRoad=null;clearRoadHover();$('road-selection').hidden=true;$('road-locator').hidden=true;
 document.body.classList.remove('has-road-selection');ctx.camera.clearViewOffset();drawSelectedRoad();
 if(hadSelection)$('search-status').textContent='Road selection cleared.';
}
function screenRoads(){
 ctx.camera.updateMatrixWorld();
 return ctx.roadPickPaths.filter(r=>ctx.roadsByWay.has(r.wayId)).map(r=>({wayId:r.wayId,points:r.points.map(point=>{
  const p=point.clone().project(ctx.camera);
  return p.z>=-1&&p.z<=1?{x:(p.x+1)*ctx.host.clientWidth/2,y:(1-p.y)*ctx.host.clientHeight/2}:{x:NaN,y:NaN};
 })}));
}
function pickVisibleRoad(x,y,tolerance=8,ignoreBuildings=false){
 if(!ctx.roadModule||!ctx.groups.roads?.visible||ctx.overviewMode||ctx.roadDragging)return null;
 const picked=ctx.roadModule.pickRoad(screenRoads(),{x,y},tolerance);
 if(!picked)return null;
 if(!ignoreBuildings&&ctx.groups.buildings?.visible){
  ctx.pointer.set(x/ctx.host.clientWidth*2-1,1-y/ctx.host.clientHeight*2);ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);ctx.root.updateMatrixWorld(true);
  if(ctx.raycaster.intersectObjects(ctx.groups.buildings.children,false).length)return null;
 }
 return {...picked,road:ctx.roadsByWay.get(picked.wayId)};
}
function updateRoadHover(time){
 if(!ctx.roadPointer||ctx.roadDragging||ctx.animation||ctx.overviewMode||document.hidden||$('about').open){if(ctx.roadHover){ctx.roadHover=null;$('road-tooltip').hidden=true;}return;}
 if(time-ctx.lastRoadProbe<100)return;ctx.lastRoadProbe=time;
 if(!ctx.roadIndex){void loadRoadData();return;}
 const hit=pickVisibleRoad(ctx.roadPointer.x,ctx.roadPointer.y);
 ctx.roadHover=hit?.road??null;
 const tip=$('road-tooltip');tip.hidden=!ctx.roadHover;
 if(!ctx.roadHover)return;
 tip.querySelector('strong').textContent=ctx.roadHover.name;tip.querySelector('span').textContent=ctx.roadHover.locality;
 tip.style.left=Math.max(12,Math.min(ctx.host.clientWidth-260,ctx.roadPointer.x+14))+'px';
 tip.style.top=Math.max(90,Math.min(ctx.host.clientHeight-100,ctx.roadPointer.y+18))+'px';
}
function updateRoadLocator(){
 const marker=$('road-locator');
 if(!ctx.selectedRoad?.paths){marker.hidden=true;return;}
 const point=fromGeo(ctx.selectedRoad.anchor);point.y=groundY(point)+.11;point.project(ctx.camera);
 marker.hidden=point.z<-1||point.z>1||Math.abs(point.x)>1||Math.abs(point.y)>1;
 marker.style.left=(point.x+1)*ctx.host.clientWidth/2+'px';marker.style.top=(1-point.y)*ctx.host.clientHeight/2+'px';
 const width=Math.max(.18,view()/ctx.host.clientHeight*3.5);
 if(width/ctx.roadOutlineWidth>1.45||width/ctx.roadOutlineWidth<.69)drawSelectedRoad();
}
async function selectRoad(road){
 ctx.roadTapVersion++;const token=++ctx.roadSelectionVersion;ctx.roadSelectionRequest?.abort();ctx.roadSelectionRequest=new AbortController();
 const request=ctx.roadSelectionRequest;clearRoadHover();ctx.selectedRoad={road,paths:null};drawSelectedRoad();
 $('detail').hidden=true;$('place-results').hidden=true;
 document.body.classList.remove('search-active');document.body.classList.add('has-road-selection');
 $('road-selection').hidden=false;$('road-selection-name').textContent=road.name;$('road-selection-location').textContent=road.locality;
 $('road-selection-status').textContent='Loading mapped road…';$('road-source').href='https://www.openstreetmap.org/way/'+road.wayIds[0];
 $('place-query').value=road.name;
 try{
  let bucket=ctx.roadGeometryCache.get(road.bucket);
  if(!bucket){const response=await fetch(ctx.assets+'roads/'+road.bucket,{signal:request.signal});if(!response.ok)throw Error();bucket=await response.json();
   ctx.roadGeometryCache.set(road.bucket,bucket);while(ctx.roadGeometryCache.size>4)ctx.roadGeometryCache.delete(ctx.roadGeometryCache.keys().next().value);}
  if(token!==ctx.roadSelectionVersion||request.signal.aborted)return;
  const paths=bucket.roads?.[road.id]?.paths,anchorPoint=ctx.roadModule.pathAnchor(paths);
  if(!anchorPoint)throw Error();ctx.selectedRoad={road,paths,anchor:anchorPoint};
  ctx.searchLocation=null;ctx.streetRequest?.abort();ctx.roamGeneration++;ctx.roamKey='';
  const target=fromGeo(anchorPoint);target.y=groundY(target);
  const a=fromGeo(road.bounds.slice(0,2)),b=fromGeo(road.bounds.slice(2));
  const halfWidth=Math.max(Math.abs(a.x-target.x),Math.abs(b.x-target.x)),halfHeight=Math.max(Math.abs(a.z-target.z),Math.abs(b.z-target.z));
  const desired=Math.min(MAX_VIEW,Math.max(18,Math.max(halfHeight,halfWidth/(ctx.host.clientWidth/ctx.host.clientHeight))*2.7));
  const animate=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('road-selection-status').textContent='Selected on the map · '+road.wayIds.length+' mapped '+(road.wayIds.length===1?'segment':'segments');
  $('search-status').textContent='Road selected · '+road.locality;
  pose(target,false,animate,'close');if(ctx.animation)ctx.animation.end=desired;else setView(desired);
  drawSelectedRoad();
  $('world-status').textContent='Selected road · '+road.name;ctx.markDirty();
 }catch(error){if(token===ctx.roadSelectionVersion&&!request.signal.aborted){$('road-selection-status').textContent='Road geometry unavailable. Select the result again to retry.';}}
 finally{if(ctx.roadSelectionRequest===request)ctx.roadSelectionRequest=null;}
}
function applyTrafficToken(token) {
 ctx.trafficRequest?.abort(); ctx.trafficRequest = null;
 ctx.trafficToken = token; ctx.trafficKey = ''; ctx.nextTrafficRead = 0;
 ctx.trafficLines = []; ctx.trafficStatus = '';
 $('flow-enabled').disabled = !token;
 if (!token) $('flow-enabled').checked = false;
 drawTraffic(); updateTraffic();
}
function drawTraffic() {
 const layer = ctx.groups.flow;
 if (!layer) return;
 for (const mesh of layer.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
 layer.clear();
 for (const {level, points} of ctx.trafficLines) {
   const road = points.map(fromGeo);
   // Provider line order is normalized for a positive screen-space right offset.
   const shifted = road.map((p, i) => {
     const a = road[Math.max(0,i-1)], b = road[Math.min(road.length-1,i+1)];
     const length = Math.hypot(b.x-a.x,b.z-a.z) || 1;
     return {x:p.x-(b.z-a.z)*.16/length,z:p.z+(b.x-a.x)*.16/length};
   });
   path(layer,congestionColors[level],shifted,.16,.085);
 }
 compile(layer);
 if (ctx.software) collectFaces();
 ctx.markDirty();
}
function updateTraffic() {
 const enabled = $('flow-enabled').checked && !ctx.overviewMode && !document.hidden;
 $('flow-credit').hidden = !enabled;
 const tile = enabled ? trafficTile(unproject(ctx.controls.target)) : null;
 const key = tile?.key || '';
 if (key !== ctx.trafficKey) {
   ctx.trafficRequest?.abort(); ctx.trafficRequest = null;
   ctx.trafficKey = key; ctx.trafficLines = []; drawTraffic();
   ctx.nextTrafficRead = Date.now() + 700;
   ctx.trafficStatus = key ? 'Looking up this tile…' : '';
 }
 const status = $('flow-status');
 const message = !ctx.trafficToken ? 'Requires a Mapbox public token.' : !enabled ?
   ($('flow-enabled').checked ? 'Zoom to streets for traffic.' : '') : ctx.trafficStatus;
 if (status.textContent !== message) status.textContent = message;
 if (!enabled || !ctx.trafficToken || ctx.trafficRequest || Date.now() < ctx.nextTrafficRead) return;
 ctx.nextTrafficRead = Date.now() + refreshMs;
 const request = new AbortController();
 ctx.trafficRequest = request;
 const timeout = setTimeout(() => request.abort(), 12000);
 readTraffic(tile,ctx.trafficToken,request.signal).then(lines => {
   if (ctx.trafficRequest !== request) return;
   ctx.trafficLines = lines;
   ctx.trafficStatus = lines.length ? 'Centre tile · fetched ' + new Date().toLocaleTimeString() :
     'No reported surface traffic in this tile.';
   drawTraffic();
 }).catch(error => {
   if (ctx.trafficRequest !== request) return;
   ctx.trafficLines = []; drawTraffic();
   ctx.trafficStatus = error.name === 'AbortError' ? 'Traffic request timed out.' : error.message;
 }).finally(() => {
   clearTimeout(timeout);
   if (ctx.trafficRequest === request) ctx.trafficRequest = null;
 });
}
function buildWorld(region,isOverview=false){clearWorld();if(region.id!=='free')ctx.current=region;ctx.overviewMode=isOverview;
 ctx.roadTapVersion++;clearRoadHover(true);ctx.roadPickPaths=isOverview?[]:region.roads.flatMap(road=>{
  const points=road.points.map(fromGeo);
  return ctx.demActive&&ctx.surface?ctx.surface.trace(points.map(p=>[p.x,p.z]),.06).map(line=>({wayId:road.id,points:line.map(p=>vector(...p))})):
   [{wayId:road.id,points:points.map(p=>p.setY(.06))}];
 });
 const land=group('land'),road=group('roads'),nature=group('nature'),build=group('buildings'),traffic=group('traffic');
 group('flow');
 const polys=ctx.data.land.map(r=>r.slice(0,-1).map(fromGeo));
 const currentMesh=ctx.terrainMeshes?.overview;
 if(ctx.demActive&&currentMesh){
   // An opaque THREE namespace argument prevents pruning its unused exports.
   const g=buildTerrainGeometry({BufferGeometry:THREE.BufferGeometry,Float32BufferAttribute:THREE.Float32BufferAttribute,Color:THREE.Color},currentMesh,ctx.surface,ctx.colors);
   const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:1,side:THREE.DoubleSide}));
   mesh.receiveShadow=true;mesh.userData.color=ctx.colors.land;land.add(mesh);
 }else for(const p of polys)polygon(land,ctx.colors.land,p,0);
 for(const p of polys)path(land,ctx.colors.shore,[...p,p[0]],isOverview?7:1.2,.035);
 const projectedRoads=(isOverview?ctx.data.mainRoads:region.roads).map(r=>({...r,points:r.points.map(fromGeo)}));
 const streetLayout=isOverview?null:createStreetLayout(region.buildings.map(b=>b.points.slice(0,-1).map(fromGeo)),projectedRoads);
 for(const r of streetLayout?.roads??projectedRoads){
  const {width,casing}=r.style??roadStyle(r.kind),pts=r.points;
  path(road,ctx.colors.sidewalk,pts,isOverview?Math.max(width,6):casing,.045,streetLayout);
  path(road,ctx.colors.roads,pts,isOverview?Math.max(width*.8,4):width,.055,streetLayout);
  if(!isOverview&&['motorway','trunk','primary','secondary'].includes(r.kind))path(road,'#d6d7bd',pts,.04,.065,streetLayout);
 }
 if(!isOverview){
 for(const p of region.parks)polygon(nature,ctx.colors.park,p.slice(0,-1).map(fromGeo),.075);
 for(const b of region.buildings){
  const p=b.points.slice(0,-1).map(fromGeo);if(p.length<3)continue;
  const bounds=new THREE.Box3().setFromPoints(p),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const rawHeight=heightMeters(b.height),levels=parseFloat(b.levels);
  const known=(Number.isFinite(rawHeight)&&rawHeight>0)||(Number.isFinite(levels)&&levels>0);
  const naturalHeight=Number.isFinite(rawHeight)&&rawHeight>0?rawHeight:Number.isFinite(levels)&&levels>0?levels*3:(5+seeded(b.id)*5);
  const h=THREE.MathUtils.clamp(naturalHeight,1.5,300)/10*ctx.heightScale;
  const ground=Math.max(...p.map(groundY)),foundation=Math.min(...p.map(groundY)),look=selectLook(b);
  const roof=ctx.colors.roofs[look.roof],wall=ctx.colors.walls[look.wall];
  // Appearance is art-directed. The polygon remains the mapped OSM footprint.
  if(!ctx.demActive)polygon(land,'#8ea779',p.map(v=>vector(v.x+.8,0,v.z+.5)),.02);
  if(region.simple)polygon(build,roof,p,ground+h);else buildRoof(build,p,roof,wall,ground,h,look);
  for(let i=0;i<p.length;i++){
    const a=p[i],d=p[(i+1)%p.length];
    quad(build,wall,[a.x,foundation-.02,a.z],[d.x,foundation-.02,d.z],[d.x,ground+h,d.z],[a.x,ground+h,a.z]);
    const dx=d.x-a.x,dz=d.z-a.z,len=Math.hypot(dx,dz);
    if(region.simple||len<.7||len>18)continue;
    const nx=dz/len*.016,nz=-dx/len*.016;
    for(const w of windowSlots(len,h,look.windowStyle)){
       const x=a.x+dx*w.t+nx,z=a.z+dz*w.t+nz;
       const u=dx/len*w.width/2,v=dz/len*w.width/2;
       const y0=ground+w.y,y1=y0+w.height;
       quad(build,'#456665',[x-u,y0,z-v],[x+u,y0,z+v],[x+u,y1,z+v],[x-u,y1,z-v]);
    }
  }
  if(!region.simple&&!look.pitched&&look.equipment&&size.x>.9&&size.z>.9){
    box(build,'#a7ad9b',center.x,ground+h,center.z,Math.min(size.x*.26,.85),.12,Math.min(size.z*.24,.8));
  }
  ctx.buildingHits.push({b,points:p,center:vector(center.x,ground+h,center.z),height:h,ground,known});
 }
 // Ornamental roadside trees: deliberately not presented as mapped tree locations.
 let n=0;for(const r of region.roads){
  if(r.points.length<2||seeded(r.id)>.55)continue;
  const pts=r.points.map(fromGeo),p=pts[Math.floor(pts.length/2)],a=pts[0],b=pts.at(-1);
  const palmTree=seeded(r.id+1)<.2,size=palmTree?.9:.7+seeded(r.id+2)*.6,radius=(palmTree?1.5:.85)*size;
  const setback=radius+roadStyle(r.kind).casing*.5+.2;
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1,x=p.x-dz/len*setback,z=p.z+dx/len*setback;
  if(polys.some(poly=>inPolygon({x,z},poly))&&streetLayout.canPlant({x,z},radius)){
   if(palmTree)palm(nature,x,z,size);else tree(nature,x,z,size,n);
   if(++n>=180)break;
  }
 }
 for(const b of ctx.buildingHits.filter(b=>b.b.name).slice(0,8)){const icon=/bank/i.test(b.b.name)?'🏦':/mosq|church|temple/i.test(b.b.name)?'🏛':/market|shop|store/i.test(b.b.name)?'🛍':'📍';marker(b.b.name,icon,b.center,()=>showBuilding(b));}
 const routed=routedFleet(region.tileKeys);
 const focus=region.id==='free'?ctx.controls.target.clone():region.center?fromGeo(region.center):ctx.controls.target;
 const local=nearbyCarRoads(projectedRoads,focus,14-routed.length).map(localCarPlan);
 if(region.id==='free'&&local.length)ctx.localTraffic={roads:projectedRoads,focus};
 for(const [i,plan]of [...routed,...local].entries()){const g=new THREE.Group();traffic.add(g);const paint=['#efce67','#b95747','#e8e7dc','#367586','#94acb7'][i%5];
 box(g,paint,0,.045,0,.18,.075,.44);
 box(g,'#394f5b',0,.12,-.015,.155,.06,.22);
 box(g,paint,0,.18,-.015,.14,.016,.14);
 for(const x of [-.09,.09])for(const z of [-.135,.135])box(g,'#293133',x,.005,z,.025,.07,.075);
 for(const x of [-.061,.061]){box(g,'#fff0c5',x,.08,.22,.037,.025,.006);box(g,'#b83c37',x,.08,-.22,.037,.025,.006);}
 compile(g);g.visible=!plan.sample;ctx.cars.push({g,...plan});}
 }else{
 for(const r of ctx.data.regions)marker(r.name,r.icon,fromGeo(r.center),()=>goRegion(r.id));
 // Overview uses DEM only. Named illustrative scenery loads in nearby detail views.
 }
 for(const g of [land,road,nature,build])compile(g);
 document.querySelectorAll('[data-layer]').forEach(input=>ctx.groups[input.dataset.layer].visible=input.checked);
 if(ctx.trafficLines.length && !isOverview)drawTraffic();
 if(ctx.selectedRoad?.paths)drawSelectedRoad();
 ctx.marineControls?.refreshSurface(ctx.demActive+':'+ctx.themeId);
 if(ctx.software)collectFaces();ctx.markDirty();
 // Retain only the keys represented by this completed scene, never pending tiles.
 ctx.renderedStreet=!isOverview&&region.id==='free'?region:null;
}
function localCarPlan(road){
 const curve=new THREE.CurvePath(),pts=road.points.map(p=>p.clone().setY(groundY(p)+.13));
 for(let i=1;i<pts.length;i++)curve.add(new THREE.LineCurve3(pts[i-1],pts[i]));
 return {road,curve,lane:road.kind==='residential'?.15:.23,offset:seeded(road.id),speed:.7/Math.max(curve.getLength(),1)};
}
function retargetLocalTraffic(target,v){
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
 for(const road of pending)Object.assign(vacant[i++],localCarPlan(road));
 if(i)ctx.lastCarTime=-Infinity;
}
// Geometry is imported only on approach; scene resources are discarded on departure.
function updateScenery(){
 // Street tiles may fall back to the overview mesh before a large landmark
 // leaves the view. Keep scenery independent of that street-data fallback.
 const sites=nearbyLandmarks(ctx.controls.target,view(),ctx.overviewMode&&view()>450);
 const key=sites.map(s=>s.id).join(',')+':'+ctx.demActive+':'+ctx.reducedMotion.matches;
 if(!sites.length&&!ctx.groups.scenery)return;
 if(sites.length&&!ctx.sceneryModule){
  ctx.sceneryLoading??=import('./scenery.js').then(m=>{ctx.sceneryModule=m;ctx.sceneryKey='';}).catch(()=>{ctx.sceneryLoading=null;});
  return;
 }
 if(key===ctx.sceneryKey&&ctx.groups.scenery)return;
 if(ctx.groups.scenery){ctx.groups.scenery.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});ctx.root.remove(ctx.groups.scenery);delete ctx.groups.scenery;}
 ctx.sceneryKey=key;
 if(sites.length){
  const g=group('scenery');g.userData.sites=sites.map(s=>s.id);
  for(const site of sites){
   const origin=fromGeo(site.center);
   const point=sceneryPlacement(site,origin,groundY);
   const triangles=ctx.sceneryModule.sceneryTriangles(site.scenery);
   for(const f of triangles)tri(g,f.color,point(f.a),point(f.b),point(f.c));
   if(site.placement==='level')for(const f of scenerySkirt(triangles,point,origin,groundY))tri(g,f.color,f.a,f.b,f.c);
  }
  compile(g);
  // Static water remains available in software and reduced-motion views.
  if(!ctx.software&&!ctx.reducedMotion.matches){
   for(const site of sites.filter(s=>s.scenery==='waterfall')){
    const flow=new THREE.Group();flow.name='water-flow';flow.userData.origin=fromGeo(site.center);
    for(const f of ctx.sceneryModule.waterTriangles(0))tri(flow,f.color,f.a,f.b,f.c);
    compile(flow);g.add(flow);
   }
  }
 }
 if(ctx.software)collectFaces();ctx.markDirty();
}
function animateScenery(time){
 if(ctx.software||ctx.reducedMotion.matches||!ctx.groups.scenery?.visible)return;
 for(const flow of ctx.groups.scenery.children.filter(g=>g.name==='water-flow')){
  const batches=new Map();
  for(const f of ctx.sceneryModule.waterTriangles(time*.001)){
   if(!batches.has(f.color))batches.set(f.color,[]);
   batches.get(f.color).push(...f.a,...f.b,...f.c);
  }
  const origin=flow.userData.origin;
  for(const mesh of flow.children){
   const src=batches.get(mesh.userData.color),attr=mesh.geometry.attributes.position;
   if(!src||src.length!==attr.array.length)continue;
   for(let i=0;i<src.length;i+=3){const x=origin.x+src[i],z=origin.z+src[i+2];attr.array[i]=x;attr.array[i+1]=groundY({x,z})+.12+src[i+1];attr.array[i+2]=z;}
   attr.needsUpdate=true;mesh.geometry.computeBoundingSphere();
  }
  ctx.markDirty();
 }
}
function collectFaces(){ctx.cpuFaces=[];ctx.root.updateMatrixWorld(true);[ctx.root,ctx.marineControls?.group].filter(Boolean).forEach(parent=>parent.traverse(mesh=>{if(!mesh.isMesh)return;const a=mesh.geometry.attributes.position.array,base=new THREE.Color(mesh.userData.color||'#cccccc');for(let i=0;i<a.length;i+=9){let p1=vector(a[i],a[i+1],a[i+2]),p2=vector(a[i+3],a[i+4],a[i+5]),p3=vector(a[i+6],a[i+7],a[i+8]);const normal=p2.clone().sub(p1).cross(p3.clone().sub(p1)).normalize();const light=.76+.24*Math.abs(normal.dot(vector(-.4,.8,.3).normalize()));const c=base.clone().multiplyScalar(light);let layer=mesh;while(layer.parent&&layer.parent!==ctx.root&&layer.parent!==ctx.scene)layer=layer.parent;const maxY=Math.max(p1.y,p2.y,p3.y);let order=6;if(layer.name==='marine')order=mesh.userData.marineOcean?-1:2;else if(layer.name==='land')order=mesh.userData.color===ctx.colors.land?0:mesh.userData.color===ctx.colors.shore?1:2;else if(layer.name==='roads')order=roadPass(mesh.userData.color,ctx.colors);else if(layer.name==='roadSelection')order=5.5;else if(layer.name==='nature'&&maxY<.09)order=2;ctx.cpuFaces.push({mesh,a:p1,b:p2,c:p3,color:'#'+c.getHexString(),order});}}));}
function visible(o){for(let p=o;p;p=p.parent)if(!p.visible)return false;return true;}
function softwareRender(){const g2d=ctx.renderer.ctx,w=ctx.host.clientWidth,h=ctx.host.clientHeight;g2d.setTransform(ctx.renderer.ratio,0,0,ctx.renderer.ratio,0,0);g2d.fillStyle=ctx.colors.water;g2d.fillRect(0,0,w,h);ctx.scene.updateMatrixWorld(true);ctx.camera.updateMatrixWorld();const vp=new THREE.Matrix4().multiplyMatrices(ctx.camera.projectionMatrix,ctx.camera.matrixWorldInverse),cache=new Map(),list=[];for(const f of ctx.cpuFaces){if(!visible(f.mesh))continue;let matrix=cache.get(f.mesh);if(!matrix){matrix=new THREE.Matrix4().multiplyMatrices(vp,f.mesh.matrixWorld);cache.set(f.mesh,matrix)}const a=f.a.clone().applyMatrix4(matrix),b=f.b.clone().applyMatrix4(matrix),c=f.c.clone().applyMatrix4(matrix);if(Math.min(a.x,b.x,c.x)>1||Math.max(a.x,b.x,c.x)<-1||Math.min(a.y,b.y,c.y)>1||Math.max(a.y,b.y,c.y)<-1)continue;list.push({a,b,c,color:f.color,order:f.order,depth:(a.z+b.z+c.z)/3});}list.sort((a,b)=>a.order-b.order||b.depth-a.depth);for(const f of list){g2d.beginPath();g2d.moveTo((f.a.x+1)*w/2,(1-f.a.y)*h/2);g2d.lineTo((f.b.x+1)*w/2,(1-f.b.y)*h/2);g2d.lineTo((f.c.x+1)*w/2,(1-f.c.y)*h/2);g2d.closePath();g2d.fillStyle=f.color;g2d.fill();} }
function updateLabels(){ctx.camera.updateMatrixWorld();for(const m of ctx.markers){let p=m.position.clone();p.y=p.y+.9;p.project(ctx.camera);m.el.style.left=((p.x+1)*ctx.host.clientWidth/2)+'px';m.el.style.top=((1-p.y)*ctx.host.clientHeight/2)+'px';m.el.hidden=!$('labels-check').checked||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;}}
function resize(){ctx.roadTapVersion++;let aspect=ctx.host.clientWidth/ctx.host.clientHeight;ctx.camera.left=-ctx.span*aspect/2;ctx.camera.right=ctx.span*aspect/2;ctx.camera.top=ctx.span/2;ctx.camera.bottom=-ctx.span/2;
 // Keep the on-road arrow below the mobile search rail, never fake its position.
 if(ctx.selectedRoad?.paths&&ctx.host.clientWidth<=600){const h=ctx.host.clientHeight,y=Math.min(h-100,Math.max(h/2,$('road-selection').getBoundingClientRect().bottom+80));ctx.camera.setViewOffset(ctx.host.clientWidth,h,0,h/2-y,ctx.host.clientWidth,h);}
 else ctx.camera.clearViewOffset();
 ctx.camera.updateProjectionMatrix();ctx.renderer.setSize(ctx.host.clientWidth,ctx.host.clientHeight);ctx.markDirty();}
function closeFocus(region) {
  let chosen=ctx.focusCache.get(region.id);
  if(!chosen){chosen=selectBuildingCluster(region,project);ctx.focusCache.set(region.id,chosen);}
  return vector(chosen.x,0,chosen.z);
}
function setCameraMode(mode) {
 ctx.cameraMode=mode;
 for(const id of ['close','district']){
   const btn=$(id+'-view');
   btn.classList.toggle('active',mode===id);
   btn.setAttribute('aria-pressed',String(mode===id));
 }
}
function pose(target,world=false,animate=true,mode='close'){ctx.roadTapVersion++;if(ctx.sun){ctx.sun.target.position.copy(target);ctx.sun.position.copy(target).add(vector(world?-1800:-90,world?6000:340,world?2700:130));ctx.sun.shadow.camera.left=world?-4200:-270;ctx.sun.shadow.camera.right=world?4200:270;ctx.sun.shadow.camera.top=world?4200:270;ctx.sun.shadow.camera.bottom=world?-4200:-270;ctx.sun.shadow.camera.updateProjectionMatrix();}ctx.topMode=false;$('top').classList.remove('active');$('top').setAttribute('aria-pressed','false');ctx.controls.enableRotate=true;ctx.controls.autoRotate=false;$('rotate').classList.remove('active');$('rotate').setAttribute('aria-pressed','false');setCameraMode(world?'overview':mode);const initial=view();ctx.span=world?7600:cameraSpan(ctx.current,mode);
 const aspect=ctx.host.clientWidth/ctx.host.clientHeight;if(world)ctx.span=Math.min(MAX_VIEW,Math.max(ctx.span,6000/aspect));else if(aspect<.8)ctx.span*=1.3;
 resize();ctx.controls.minZoom=ctx.span/MAX_VIEW;ctx.controls.maxZoom=ctx.span/MIN_VIEW;ctx.desiredView=null;ctx.anchor=null;setView(animate?initial:ctx.span);
 const pos=target.clone().add(world?vector(1700,7000,3900):mode==='building'?vector(24,48,40):vector(90,170,130));if(animate){ctx.animation={initial,end:ctx.span,start:performance.now(),from:ctx.camera.position.clone(),to:pos,fromTarget:ctx.controls.target.clone(),toTarget:target};}else{ctx.camera.position.copy(pos);ctx.controls.target.copy(target);ctx.controls.update();}ctx.markDirty();}
function goRegion(id,animate=true){clearRoadSelection();ctx.dismissSearch();ctx.searchLocation=null;marineSource(null);ctx.streetRequest?.abort();ctx.roamingRegion=null;ctx.roamGeneration++;ctx.roamKey='';const r=ctx.data.regions.find(r=>r.id===id);if(!r)return;ctx.demActive=false;buildWorld(r);$('region-name').innerHTML=r.name+'<span>.</span>';$('region-description').textContent=r.description;$('world-status').textContent='Building close-up · '+r.name;$('overview').classList.remove('active');document.querySelectorAll('.destination').forEach(b=>b.classList.toggle('active',b.dataset.region===id));pose(closeFocus(r),false,animate,'close');void requestElevation();}
function showBuilding(entry){ctx.selectedBuilding=entry;$('detail').hidden=false;$('building-name').textContent=entry.b.name||'Island rooftop';$('building-description').textContent=`Footprint from OpenStreetMap. ${entry.known?'Height based on a mapped height or level count.':'Height is an illustration; no usable height was recorded.'} Shown at ${ctx.heightScale}× height. Colours and rooftop details are decorative.`;$('building-link').href=`https://www.openstreetmap.org/way/${entry.b.id}`;}
function setTerrainStatus(text){$('terrain-status').textContent=text;}
async function requestElevation(){
 const token=++ctx.demToken;
 if(!$('terrain-enabled').checked){ctx.demActive=false;setTerrainStatus('Elevation off · flat map');buildWorld(ctx.roamingRegion??ctx.current,ctx.overviewMode);return;}
 setTerrainStatus('Loading island elevation…');
 try{
  // One bounded coarse island surface. Sharing it avoids cracks when streaming
  // streets and avoids downloading new DEM images on every camera movement.
  ctx.terrainLoad??=ctx.elevation.prime({minLon:57.25,maxLon:57.85,minLat:-20.55,maxLat:-19.95},10).then(result=>{
   if(!result.requested||result.received!==result.requested||!ctx.terrainMeshes)throw Error('DEM unavailable');
   ctx.surface=new TerrainSurface(ctx.terrainMeshes.overview,p=>ctx.elevation.sceneHeight(p));
  }).catch(e=>{ctx.terrainLoad=null;throw e;});
  await ctx.terrainLoad;if(token!==ctx.demToken)return;
  ctx.demActive=true;setTerrainStatus('Mapzen elevation · shared terrain');
 }catch{if(token!==ctx.demToken)return;ctx.demActive=false;setTerrainStatus('Flat fallback · DEM unavailable');}
 buildWorld(ctx.roamingRegion??ctx.current,ctx.overviewMode);ctx.markDirty();
}
function viewportKeys(){
 ctx.camera.updateMatrixWorld();
 const points=[];
 const plane=new THREE.Plane(vector(0,1,0),-ctx.controls.target.y);
 for(const x of [-1,1])for(const y of [-1,1]){
  ctx.raycaster.setFromCamera(new THREE.Vector2(x,y),ctx.camera);
  const hit=ctx.raycaster.ray.intersectPlane(plane,new THREE.Vector3());
  if(!hit)return null;points.push(unproject(hit));
 }
 return visibleTileKeys({minLon:Math.min(...points.map(p=>p[0])),maxLon:Math.max(...points.map(p=>p[0])),
 minLat:Math.min(...points.map(p=>p[1])),maxLat:Math.max(...points.map(p=>p[1]))},ctx.tileIndex);
}
function localFrame(mode){pose(ctx.controls.target.clone(),false,true,mode);}
function freeLabel(wide){
 marineSource(ctx.searchLocation);
 const island=wide&&view()>450;
 $('region-name').textContent=ctx.searchLocation?.name??'Mauritius.';
 $('region-description').textContent=ctx.searchLocation?.description??'WASD to travel. Point and scroll to explore anywhere on the island.';
 $('world-status').textContent=island?'Island map':ctx.searchLocation?.scenery?'Illustrative landmark':'Mapped streets';$('overview').classList.toggle('active',island);
 document.querySelectorAll('.destination.active').forEach(b=>b.classList.remove('active'));
 setCameraMode(island?'overview':'free');
}
async function trackDetail(){
 const v=view(), p=ctx.controls.target;
 if(!ctx.tileIndex)return;
 const keys=v<=240?viewportKeys():null;
 if(v>(ctx.overviewMode?180:240)||keys===null){
   ctx.streetRequest?.abort();
   if(ctx.overviewMode&&ctx.roamKey){ctx.roamGeneration++;ctx.roamKey='';}
   if(!ctx.overviewMode){ctx.roamGeneration++;ctx.roamKey='';ctx.roamingRegion=null;ctx.demActive=false;ctx.demToken++;buildWorld(ctx.current,true);freeLabel(true);void requestElevation();}
   return;
 }
 const [lon,lat]=unproject(p);
 const lod=ctx.software||v>65?'simple':'detailed';
 const key=keys.join(',')+':'+lod;
 // Rotation often requests a subset of the current padded footprint. Keep its
 // meshes (and fresh terrain/style rebuilds) instead of rebuilding cached JSON.
 if(ctx.renderedStreet?.simple===(lod==='simple')&&ctx.renderedStreet.tileKeys&&keys.every(k=>ctx.renderedStreet.tileKeys.has(k))){
  if(ctx.streetRequest){ctx.streetRequest.abort();ctx.streetRequest=null;ctx.roamGeneration++;}
  retargetLocalTraffic(p,v);
  ctx.roamKey=key;return;
 }
 if(ctx.roamKey===key&&ctx.streetRequest&&!ctx.streetRequest.signal.aborted)return;
 ctx.streetRequest?.abort();ctx.streetRequest=new AbortController();
 const request=ctx.streetRequest,signal=request.signal;
 ctx.roamKey=key;const token=++ctx.roamGeneration;
 try{
  const parts=await ctx.tileStore.read(keys,signal);if(token!==ctx.roamGeneration||signal.aborted)return;

  ctx.roamingRegion={id:'free',center:[lon,lat],roads:parts.flatMap(t=>t.roads),buildings:parts.flatMap(t=>t.buildings),parks:[],simple:lod==='simple',tileKeys:new Set(keys)};
  ctx.demActive=!!ctx.surface&&$('terrain-enabled').checked;setTerrainStatus(ctx.demActive?'Mapzen elevation · shared terrain':'Flat fallback · elevation off or unavailable');
  buildWorld(ctx.roamingRegion);freeLabel(false);
 }catch{if(token===ctx.roamGeneration&&!signal.aborted){ctx.roamKey='';$('world-status').textContent='Street data unavailable';ctx.lastCheck=performance.now()+3000;}}
 finally{if(ctx.streetRequest===request)ctx.streetRequest=null;}
}
function setupSearch(){
 let places=null,matches=[],placesLoading=null,queryVersion=0;
 const input=$('place-query'),results=$('place-results'),status=$('search-status');
 function closeResults(){queryVersion++;results.hidden=true;document.body.classList.remove('search-active');}
 ctx.dismissSearch=closeResults;
 function loadPlaces(){
  if(places)return Promise.resolve(true);
  if(!placesLoading){
   status.textContent='Loading place search…';
   placesLoading=fetch(ctx.assets+'places.json').then(r=>{if(!r.ok)throw Error();return r.json();})
    .then(d=>{places=withLandmarks(d.places);return true;})
    .catch(()=>{status.textContent='Place search unavailable. Focus or type to retry.';return false;})
    .finally(()=>{placesLoading=null;});
  }
  return placesLoading;
 }
 function choose(result){
  closeResults();
  if(result.type==='road'){void selectRoad(result.item);return;}
  clearRoadSelection();const place=result.item;
  ctx.searchLocation=place;ctx.streetRequest?.abort();ctx.roamGeneration++;ctx.roamKey='';ctx.roamingRegion=null;
  const target=fromGeo(place.center);target.y=groundY(target);
  pose(target,false,!matchMedia('(prefers-reduced-motion: reduce)').matches,'close');if(place.scenery&&ctx.animation)ctx.animation.end=place.view??75;if(place.marine){const marineView=place.view*Math.max(1,ctx.host.clientHeight/ctx.host.clientWidth);if(ctx.animation)ctx.animation.end=marineView;else setView(marineView);void getMarineControls().then(m=>m.setEnabled(true)).catch(()=>{});}marineSource(place);input.value=place.name;
  $('region-name').textContent=place.name;$('region-description').textContent=place.description??'Explore the surrounding streets and landscape with WASD or the mouse.';
  status.textContent='Exploring '+place.name;
 }
 async function update(){
  const token=++queryVersion,q=input.value.trim();
  matches=[];results.replaceChildren();results.hidden=true;
  if(q.length<2){matches=[];results.replaceChildren();results.hidden=true;status.textContent='Type at least two characters';return;}
  document.body.classList.add('search-active');
  let ready=false,marinePlaces=[],marineFailed=false,lastSignature=null;
  function paint(){
   if(!ready||token!==queryVersion)return;

  const searchable=[...new Map([...(placesOK?places:[]),...(marinePlaces??[])].map(p=>[p.id,p])).values()];
  const placeMatches=searchPlaces(searchable,q).slice(0,5).map(item=>({type:'place',item}));
  const roadMatches=roadsOK?ctx.roadModule.searchRoads(ctx.roadIndex.roads,q,6).map(item=>({type:'road',item})):[];
  const normalizeName=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const query=normalizeName(q),rank=result=>{const name=normalizeName(result.item.name);return name===query?0:name.startsWith(query)?1:name.includes(query)?2:3;};
  matches=[...placeMatches,...roadMatches].sort((a,b)=>rank(a)-rank(b)).slice(0,8);
  const unavailable=(!placesOK?'Place search unavailable. ':'')+(!roadsOK?'Road names unavailable. ':'')+(marineFailed?'Marine places unavailable. ':'');
  status.textContent=unavailable+(matches.length?matches.length+' matching roads and places':roadsOK?'No mapped match. Try a road name and nearby town.':'Try focusing or typing again to retry.');
  const signature=JSON.stringify(matches.map(r=>[r.type,r.item.id,r.item.kind,!!r.item.marine,r.item.name,r.item.locality]));
  if(signature===lastSignature)return;lastSignature=signature;
  const focused=results.contains(document.activeElement)?document.activeElement.dataset.resultKey:null;
  results.replaceChildren();results.hidden=!matches.length;
  for(const result of matches){
   const item=result.item,li=document.createElement('li'),button=document.createElement('button');
   button.type='button';button.className='search-result';button.dataset.resultType=result.type;button.dataset.resultKey=result.type+':'+item.id;
   if(result.type==='road')button.dataset.roadId=item.id;
   const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('fill','none');icon.setAttribute('aria-hidden','true');
   const shape=document.createElementNS('http://www.w3.org/2000/svg','path');shape.setAttribute('d',result.type==='road'?'m8 3-4 18m12-18 4 18M12 4v3m0 4v3m0 4v2':'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z');icon.append(shape);
   const copy=document.createElement('span'),name=document.createElement('strong'),location=document.createElement('small');name.textContent=item.name;
   let context=result.type==='road'?item.locality:item.kind+' · Place';
   if(item.marine)context=item.kind+' · '+Math.abs(item.center[1]).toFixed(3)+'°S '+item.center[0].toFixed(3)+'°E · OSM '+item.id;
   if(result.type==='road'&&matches.filter(r=>r.type==='road'&&r.item.name===item.name&&r.item.locality===item.locality).length>1)context+=' · '+Math.abs(item.center[1]).toFixed(3)+'°S '+item.center[0].toFixed(3)+'°E · OSM '+item.wayIds[0];
   location.textContent=context;copy.append(name,location);button.append(icon,copy);button.onclick=()=>choose(result);li.append(button);results.append(li);
  }
  if(focused)[...results.querySelectorAll('button')].find(b=>b.dataset.resultKey===focused)?.focus({preventScroll:true});
  }
  // Ordinary places/roads do not wait for an optional marine request. Late
  // marine results merge only into the current query, preserving keyboard focus.
  void getMarineControls().then(m=>m.loadPlaces()).then(value=>{marinePlaces=value;paint();})
   .catch(()=>{marineFailed=true;paint();});
  const [placesOK,roadsOK]=await Promise.all([loadPlaces(),loadRoadData(true)]);
  ready=true;paint();
 }
 input.addEventListener('input',update);
 input.addEventListener('focus',async()=>{
  if(places&&ctx.roadIndex)return;
  const token=++queryVersion;document.body.classList.add('search-active');
  const [placesOK]=await Promise.all([loadPlaces(),loadRoadData(true)]);
  if(placesOK&&token===queryVersion)void update();
 });
 input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&!results.hidden){e.preventDefault();results.querySelector('button')?.focus();}});
 results.addEventListener('keydown',e=>{if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const buttons=[...results.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);buttons[(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();});
 $('place-search-form').onsubmit=e=>{
  e.preventDefault();const query=input.value.trim().toLocaleLowerCase(),exact=matches.filter(result=>result.item.name.toLocaleLowerCase()===query);
  if(matches.length===1)choose(matches[0]);else if(exact.length===1)choose(exact[0]);else if(matches.length){status.textContent='Choose the road or place and its location below.';results.querySelector('button')?.focus();}
 };
 document.querySelector('.place-search').addEventListener('keydown',e=>{if(e.key==='Escape'){closeResults();input.focus();}});
 const slider=$('panel-transparency');
 function transparency(){document.documentElement.style.setProperty('--panel-alpha',panelAlpha(slider.value));$('transparency-value').value=slider.value+'%';}
 slider.oninput=transparency;transparency();
}

function setupInteraction(){
 ctx.drawWeather=mountWeather({toggle:$('weather-enabled'),status:$('weather-status'),canvas:$('weather-effects')});
 setupSearch();
 $('flow-enabled').disabled=!ctx.trafficToken;
 $('flow-enabled').onchange=updateTraffic;
 const tokenInput=$('traffic-token'),tokenStatus=$('traffic-token-status');
 tokenInput.value=ctx.trafficToken;
 if(ctx.trafficToken)tokenStatus.textContent='Build-time public token ready. Apply another to replace it for this page.';
 $('traffic-token-form').onsubmit=e=>{
  e.preventDefault();
  const value=tokenInput.value.trim(),token=normalizeTrafficToken(value);
  if(value&&!token){tokenInput.setAttribute('aria-invalid','true');tokenStatus.textContent='Not applied. Use a public pk. token, never a secret sk. token. The current token is unchanged.';return;}
  tokenInput.removeAttribute('aria-invalid');tokenInput.value=token;
  applyTrafficToken(token);
  tokenStatus.textContent=token?($('flow-enabled').checked?'Public token applied. Traffic refresh requested.':'Public token applied. Enable Mapbox traffic to test.'):'Token cleared for this page. Traffic is off.';
 };
 $('clear-traffic-token').onclick=()=>{
  tokenInput.value='';tokenInput.removeAttribute('aria-invalid');applyTrafficToken('');
  tokenStatus.textContent='Token cleared for this page. Traffic is off.';
 };
 $('clear-road').onclick=()=>{clearRoadSelection();$('search-status').textContent='Road selection cleared. Search another road or place.';};
 $('destinations').innerHTML=ctx.data.regions.map(r=>`<button class="destination" data-region="${r.id}"><span class="destination-icon">${r.icon}</span><span><strong>${r.name}</strong><small>${r.tag}</small></span></button>`).join('');document.querySelectorAll('.destination').forEach(b=>b.onclick=()=>goRegion(b.dataset.region));
 $('overview').onclick=()=>{clearRoadSelection();ctx.dismissSearch();ctx.searchLocation=null;marineSource(null);ctx.streetRequest?.abort();ctx.roamingRegion=null;ctx.roamGeneration++;ctx.roamKey='';ctx.demActive=false;buildWorld(ctx.current,true);$('region-name').innerHTML='Mauritius<span>.</span>';$('region-description').textContent='Point at any part of the island and scroll into its streets. This is the main island, shaped by OpenStreetMap.';$('world-status').textContent='The whole island';$('overview').classList.add('active');document.querySelectorAll('.destination').forEach(b=>b.classList.remove('active'));pose(fromGeo([57.565,-20.265]),true,true);void requestElevation();};
 $('reset').onclick=()=>ctx.roamingRegion?localFrame('close'):pose(ctx.overviewMode?fromGeo([57.565,-20.265]):ctx.cameraMode==='district'?fromGeo(ctx.current.center):closeFocus(ctx.current),ctx.overviewMode,true,ctx.overviewMode?'overview':ctx.cameraMode==='district'?'district':'close');
 $('close-view').onclick=()=>{if(ctx.overviewMode||ctx.roamingRegion){localFrame('close');return;}pose(closeFocus(ctx.current),false,true,'close');$('world-status').textContent='Building close-up · '+ctx.current.name;};
 $('district-view').onclick=()=>{if(ctx.overviewMode||ctx.roamingRegion){localFrame('district');return;}pose(fromGeo(ctx.current.center),false,true,'district');$('world-status').textContent='District view · '+ctx.current.name;};
 $('focus-building').onclick=()=>{if(!ctx.selectedBuilding)return;pose(vector(ctx.selectedBuilding.center.x,ctx.selectedBuilding.ground,ctx.selectedBuilding.center.z),false,true,'building');$('detail').hidden=true;$('world-status').textContent='Inspecting mapped building · '+ctx.current.name;};
 for(const [id,factor]of [['zoom-in',1.3],['zoom-out',1/1.3]])$(id).onclick=()=>{queueZoom(1/factor);};
 $('rotate').onclick=()=>{ctx.controls.autoRotate=!ctx.controls.autoRotate;$('rotate').classList.toggle('active',ctx.controls.autoRotate);$('rotate').setAttribute('aria-pressed',String(ctx.controls.autoRotate));ctx.markDirty();};
 $('top').onclick=()=>{ctx.topMode=!ctx.topMode;ctx.controls.autoRotate=false;$('rotate').classList.remove('active');$('rotate').setAttribute('aria-pressed','false');$('top').classList.toggle('active',ctx.topMode);$('top').setAttribute('aria-pressed',String(ctx.topMode));ctx.controls.enableRotate=!ctx.topMode;const target=ctx.controls.target.clone();ctx.camera.position.copy(target).add(ctx.topMode?vector(0,ctx.overviewMode?7000:230,.01):vector(ctx.overviewMode?1700:90,ctx.overviewMode?7000:170,ctx.overviewMode?3900:130));ctx.controls.update();ctx.markDirty();};
 const setLayers=open=>{
  $('layers-panel').hidden=!open;$('layers-button').setAttribute('aria-expanded',String(open));
  (open?$('close-layers'):$('layers-button')).focus();
 };
 $('layers-button').onclick=()=>setLayers($('layers-panel').hidden);
 $('marine-enabled').onchange=()=>{void getMarineControls().then(m=>m.setEnabled($('marine-enabled').checked)).catch(()=>{});};
 $('close-layers').onclick=()=>setLayers(false);
 document.querySelectorAll('[data-layer]').forEach(input=>input.onchange=()=>{ctx.groups[input.dataset.layer].visible=input.checked;ctx.markDirty();});$('labels-check').onchange=()=>ctx.markDirty();$('height').oninput=()=>{ctx.heightScale=+$('height').value;$('height-value').value=ctx.heightScale+'×';buildWorld(ctx.roamingRegion??ctx.current,ctx.overviewMode);ctx.markDirty();};
 $('theme').onchange=()=>{ctx.themeId=$('theme').value;Object.assign(ctx.colors,THEMES[ctx.themeId]);ctx.scene.background.set(ctx.colors.water);buildWorld(ctx.roamingRegion??ctx.current,ctx.overviewMode);ctx.markDirty();};
 $('terrain-enabled').onchange=()=>{void requestElevation();};
 $('help').onclick=$('credits-button').onclick=()=>$('about').showModal();$('close-about').onclick=()=>$('about').close();$('about').onclick=e=>{if(e.target===$('about'))$('about').close()};$('close-detail').onclick=()=>$('detail').hidden=true;
 let down;
 ctx.renderer.domElement.addEventListener('pointermove',e=>{if(e.pointerType==='touch'||ctx.roadDragging)return;const box=ctx.renderer.domElement.getBoundingClientRect();ctx.roadPointer={x:e.clientX-box.left,y:e.clientY-box.top};});
 ctx.renderer.domElement.addEventListener('pointerleave',()=>clearRoadHover());
 ctx.renderer.domElement.addEventListener('pointercancel',()=>{ctx.roadTapVersion++;down=null;ctx.roadDragging=false;clearRoadHover();});
 ctx.renderer.domElement.addEventListener('pointerdown',e=>{ctx.roadTapVersion++;down=[e.clientX,e.clientY];clearRoadHover();ctx.dismissSearch();});
 ctx.renderer.domElement.addEventListener('pointerup',async e=>{
  ctx.roadDragging=false;
  const click=down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<=5;down=null;
  if(!click||ctx.overviewMode)return;
  const box=ctx.renderer.domElement.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
  ctx.pointer.set(x/ctx.host.clientWidth*2-1,1-y/ctx.host.clientHeight*2);ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);ctx.root.updateMatrixWorld(true);
  const hits=ctx.groups.buildings.visible?ctx.raycaster.intersectObjects(ctx.groups.buildings.children,false):[];
  if(hits.length){const hit=hits[0].point,b=ctx.buildingHits.find(b=>inPolygon(hit,b.points));if(b)showBuilding(b);return;}
  const token=++ctx.roadTapVersion;
  if(await loadRoadData(true)){if(token!==ctx.roadTapVersion)return;const hit=pickVisibleRoad(x,y,e.pointerType==='touch'?20:8,true);if(hit)void selectRoad(hit.road);}
 });

 window.addEventListener('resize',resize);document.addEventListener('keydown',e=>{if(e.key==='Escape'){clearRoadSelection();$('detail').hidden=true;if(!$('layers-panel').hidden)setLayers(false);ctx.controls.autoRotate=false;}if(e.key.toLowerCase()==='r'&&!$('about').open&&!e.target.closest?.('input,textarea,select,[contenteditable=true]'))$('reset').click();});
}
function animateCars(time){
 if(!ctx.groups.traffic?.visible||ctx.overviewMode||!ctx.cars.length)return;
 // Preserve model size close up, but keep the cars legible in district views.
 const scale=Math.min(2.4,Math.max(1,7*view()/(ctx.host.clientHeight*.44)));
 if(time===ctx.lastCarTime&&ctx.cars[0].g.scale.x===scale)return;
 ctx.lastCarTime=time;
 for(const car of ctx.cars){
  car.g.scale.setScalar(scale);
  const t=(time*.001*car.speed+car.offset)%1;
  const p=ctx.carPoint,tangent=ctx.carTangent;
  if(car.sample){car.g.visible=car.sample(t,p,tangent);if(!car.g.visible)continue;}
  else {car.curve.getPoint(t,p);car.curve.getTangent(t,tangent);}
  car.g.position.set(p.x+tangent.z*car.lane,0,p.z-tangent.x*car.lane);
  car.g.position.y=groundY(car.g.position)+.056;car.g.rotation.y=Math.atan2(tangent.x,tangent.z);
 }
 ctx.markDirty();
}
function followSun(){
 if(!ctx.sun)return;
 const shadow=ctx.sun.shadow.camera;
 const far=Math.max(1700,ctx.sun.position.distanceTo(ctx.sun.target.position)+Math.max(Math.abs(shadow.left),Math.abs(shadow.right),Math.abs(shadow.top),Math.abs(shadow.bottom)));
 if(shadow.far!==far){shadow.far=far;shadow.updateProjectionMatrix();ctx.markDirty();}
 ctx.sunShift.copy(ctx.controls.target).sub(ctx.sun.target.position);
 if(ctx.sunShift.lengthSq()===0)return;
 ctx.sun.position.add(ctx.sunShift);ctx.sun.target.position.copy(ctx.controls.target);ctx.markDirty();
}
function tick(time){requestAnimationFrame(tick);if(document.hidden){ctx.previousFrame=null;return;}const delta=ctx.previousFrame===null?0:Math.min(Math.max((time-ctx.previousFrame)/1000,0),.08);ctx.previousFrame=time;if(!ctx.reducedMotion.matches)ctx.motionTime+=delta*1000;if(ctx.animation){const t=Math.min((time-ctx.animation.start)/750,1),ease=1-(1-t)**3;setView(ctx.animation.initial*(ctx.animation.end/ctx.animation.initial)**ease);ctx.camera.position.lerpVectors(ctx.animation.from,ctx.animation.to,ease);ctx.controls.target.lerpVectors(ctx.animation.fromTarget,ctx.animation.toTarget,ease);if(t===1)ctx.animation=null;ctx.markDirty();}
 if(ctx.desiredView!==null){
   const before=view(),next=ctx.desiredView*(before/ctx.desiredView)**Math.exp(-15*delta);
   const done=Math.abs(Math.log(next/ctx.desiredView))<.0003;setView(done?ctx.desiredView:next);
   if(ctx.anchor){const shift=ctx.anchor.clone().sub(ctx.controls.target).multiplyScalar(1-view()/before);ctx.camera.position.add(shift);ctx.controls.target.add(shift);}
   if(done){ctx.desiredView=null;ctx.anchor=null;}
 }
 if(ctx.held.size){const dx=Number(ctx.held.has('d'))-Number(ctx.held.has('a')), dz=Number(ctx.held.has('s'))-Number(ctx.held.has('w'));
   const a=ctx.controls.getAzimuthalAngle(), step=view()*delta*.85/(Math.hypot(dx,dz)||1);
   const shift=vector(dx*Math.cos(a)+dz*Math.sin(a),0,-dx*Math.sin(a)+dz*Math.cos(a)).multiplyScalar(step);
   ctx.camera.position.add(shift);ctx.controls.target.add(shift);ctx.anchor=null;ctx.markDirty();
 }
 if(!ctx.animation){
  const h=groundY(ctx.controls.target),dy=(h-ctx.controls.target.y)*(1-Math.exp(-8*delta));
  ctx.controls.target.y+=dy;ctx.camera.position.y+=dy;if(Math.abs(dy)>.0001)ctx.markDirty();
 }
 fitCameraDepth();ctx.controls.update(delta);
 followSun();
 // Screen-space consumers run before renderer.render refreshes camera matrices.
 ctx.camera.updateMatrixWorld();updateRoadHover(time);
 if(ctx.dirty||ctx.controls.autoRotate)updateRoadLocator();
 if(!ctx.animation&&time-ctx.lastCheck>160){ctx.lastCheck=time;trackDetail();updateScenery();updateTraffic();}
 if(ctx.groups.scenery)ctx.groups.scenery.visible=ctx.groups.nature?.visible??true;
 if(ctx.software&&time-ctx.lastRender<50)return;
 animateCars(ctx.motionTime);animateScenery(ctx.motionTime);if(ctx.marineControls?.tick(ctx.motionTime*.001,view()))ctx.markDirty();
 ctx.drawWeather?.({time,camera:ctx.camera,target:ctx.controls.target,wide:view()>450,ground:groundY,terrain:ctx.demActive?ctx.surface:null});
 if(ctx.dirty||ctx.controls.autoRotate){if(ctx.software)softwareRender();else ctx.renderer.render(ctx.scene,ctx.camera);updateLabels();ctx.dirty=false;}ctx.lastRender=time;
}
async function init(){try{
 const rendererReady=createWebGLRenderer({antialias:true}).then(webgl=>{
   ctx.renderer=webgl;ctx.renderer.setPixelRatio(Math.min(devicePixelRatio,2));ctx.renderer.outputColorSpace=THREE.SRGBColorSpace;ctx.renderer.toneMapping=THREE.ACESFilmicToneMapping;ctx.renderer.toneMappingExposure=1.08;ctx.renderer.shadowMap.enabled=true;ctx.renderer.shadowMap.type=THREE.PCFShadowMap;ctx.renderer.setClearColor(ctx.colors.water);
 }).catch(()=>{
   ctx.software=true;const canvas=document.createElement('canvas'),context2d=canvas.getContext('2d');if(!context2d)throw new Error('This browser cannot create a drawing canvas.');ctx.renderer={domElement:canvas,ctx:context2d,ratio:Math.min(devicePixelRatio,1.25),setSize(w,h){canvas.width=w*this.ratio;canvas.height=h*this.ratio;canvas.style.width=w+'px';canvas.style.height=h+'px';}};$('renderer-status').textContent='Three.js · software view';
 });
 // Start the map data request while Vite downloads the WebGL chunks.
 const mapReady=fetch(ctx.assets+'mauritius-osm.json').then(response=>{
   if(!response.ok)throw new Error('The OpenStreetMap dataset could not be loaded. Please reload.');
   return response.json();
 });
 [,ctx.data]=await Promise.all([rendererReady,mapReady]);
 ctx.renderer.domElement.setAttribute('aria-label','Explore Mauritius: WASD to move, drag to rotate, point and scroll to zoom');ctx.renderer.domElement.tabIndex=0;ctx.host.append(ctx.renderer.domElement);ctx.controls=new OrbitControls(ctx.camera,ctx.renderer.domElement);ctx.controls.enableDamping=false;ctx.controls.screenSpacePanning=false;ctx.controls.maxPolarAngle=Math.PI*.43;ctx.controls.minPolarAngle=.001;ctx.controls.minZoom=.35;ctx.controls.maxZoom=18;ctx.controls.autoRotateSpeed=.4;ctx.controls.addEventListener('change',()=>{ctx.roadTapVersion++;ctx.markDirty();});ctx.controls.addEventListener('start',()=>{ctx.roadTapVersion++;ctx.animation=null;ctx.desiredView=null;ctx.anchor=null;ctx.roadDragging=true;clearRoadHover();});ctx.controls.addEventListener('end',()=>{ctx.roadDragging=false;});
 ctx.renderer.domElement.addEventListener('wheel',e=>{
   e.preventDefault();e.stopImmediatePropagation();
   const box=ctx.renderer.domElement.getBoundingClientRect();
   ctx.pointer.set((e.clientX-box.left)/box.width*2-1,1-(e.clientY-box.top)/box.height*2);
   ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);
   const hit=ctx.raycaster.ray.intersectPlane(new THREE.Plane(vector(0,1,0),-ctx.controls.target.y),new THREE.Vector3());
   queueZoom(Math.exp(THREE.MathUtils.clamp(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?box.height:1)*.0025,-1,1)),hit);
 },{capture:true,passive:false});
 document.addEventListener('keydown',e=>{
   if(!/^[wasd]$/i.test(e.key)||e.ctrlKey||e.metaKey||e.altKey||e.target.closest?.('input,select,textarea,[contenteditable=true]')||$('about').open)return;
   e.preventDefault();ctx.animation=null;ctx.held.add(e.key.toLowerCase());
 });
 document.addEventListener('keyup',e=>ctx.held.delete(e.key.toLowerCase()));
 window.addEventListener('blur',()=>ctx.held.clear());
 document.addEventListener('visibilitychange',()=>{ctx.previousFrame=null;ctx.held.clear();clearRoadHover();updateTraffic();});
 ctx.scene.add(new THREE.HemisphereLight('#fffbe6','#7d8f6a',1.9));ctx.sun=new THREE.DirectionalLight('#fff7d7',2.0);ctx.sun.position.set(-100,250,140);ctx.sun.castShadow=true;ctx.sun.shadow.mapSize.set(2048,2048);ctx.sun.shadow.camera.left=-280;ctx.sun.shadow.camera.right=280;ctx.sun.shadow.camera.top=280;ctx.sun.shadow.camera.bottom=-280;ctx.sun.shadow.camera.near=1;ctx.sun.shadow.camera.far=1700;ctx.sun.shadow.bias=-.0003;ctx.scene.add(ctx.sun);ctx.scene.add(ctx.sun.target);
 try{const terrainResponse=await fetch(ctx.assets+'terrain-mesh.json');ctx.terrainMeshes=terrainResponse.ok?await terrainResponse.json():null;}catch(error){ctx.terrainMeshes=null;}
 ctx.tileIndex=new Set((await (await fetch(ctx.assets+'tiles/index.json')).json()).keys);setupInteraction();goRegion('port-louis',false);$('world-status').textContent='Building close-up · Port Louis';$('loading').hidden=true;requestAnimationFrame(tick);
 }catch(e){$('loading').hidden=true;$('error').hidden=false;$('error-message').textContent=e.message;console.error(e);}}
init();

// Hot-swap only the pure helper; scene-entry edits need Vite's safe full reload.
if(import.meta.hot){
 import.meta.hot.accept('./roads.js',module=>{
  if(!module){import.meta.hot.invalidate('Road helper update failed');return;}
  ctx.roadModule=module;
  if(ctx.roadIndex&&!$('place-results').hidden)$('place-query').dispatchEvent(new Event('input'));
  ctx.markDirty();
 });
}

// Supported smoke-test state, separate from geographic accuracy claims.
const visibleRouteCars=()=>ctx.cars.filter(c=>c.routeId&&c.g.visible&&ctx.groups.traffic?.visible);
window.__MU_TEST__=(includeRoadSamples=false)=>({roadIndexReady:!!ctx.roadIndex,roadCount:ctx.roadIndex?.roads.length??0,roadHover:ctx.roadHover?.id??null,roadSelection:ctx.selectedRoad?{id:ctx.selectedRoad.road.id,name:ctx.selectedRoad.road.name,ready:!!ctx.selectedRoad.paths,wayIds:ctx.selectedRoad.road.wayIds}:null,roadMeshes:ctx.groups.roadSelection?.children.length??0,roadGeometryBuckets:ctx.roadGeometryCache.size,roadSamples:includeRoadSamples&&ctx.roadIndex?screenRoads().flatMap(r=>r.points.slice(1).map((b,i)=>({wayId:r.wayId,id:ctx.roadsByWay.get(r.wayId)?.id,x:(r.points[i].x+b.x)/2,y:(r.points[i].y+b.y)/2}))).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>340&&p.x<ctx.host.clientWidth-90&&p.y>110&&p.y<ctx.host.clientHeight-170).slice(0,100):undefined,simulatedCars:{total:ctx.cars.length,routed:visibleRouteCars().map(c=>c.g.position.toArray()),routeIds:[...new Set(visibleRouteCars().map(c=>c.routeId))]},trafficKey:ctx.trafficKey,trafficLines:ctx.trafficLines.length,trafficMeshes:ctx.groups.flow?.children.length??0,trafficVertices:ctx.groups.flow?.children.reduce((n,m)=>n+m.geometry.attributes.position.count,0)??0,sceneryVisible:ctx.groups.scenery?.visible??false,scenery:ctx.groups.scenery?.userData.sites??[],sceneryMeshes:ctx.groups.scenery?.children.length??0,region:ctx.current?.id||null,overview:ctx.overviewMode,view:view(),target:ctx.controls?.target.toArray(),roamKey:ctx.roamKey,cachedTiles:ctx.tileStore.cache.size,dem:ctx.demActive,theme:ctx.themeId,cameraMode:ctx.cameraMode,span:ctx.span,zoom:ctx.camera.zoom,focus:ctx.current?ctx.focusCache.get(ctx.current.id):null,buildingHits:ctx.buildingHits.length,roads:ctx.overviewMode?ctx.data.mainRoads.length:(ctx.roamingRegion??ctx.current)?.roads.length||0,software:ctx.software,marine:ctx.marineControls?.stats()??null});
