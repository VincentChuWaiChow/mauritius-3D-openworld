// Road hover, picking, selection outline and the on-road locator.
import {frameView,MAX_VIEW,pose,view} from '../camera/view.js';
import {fromGeo} from '../core/geometry.js';
import {freeArea} from '../core/resize.js';
import {collectFaces} from '../render/software-renderer.js';
import {loadRoadData} from './road-data.js';
import {$,reveal} from '../ui/dom.js';
import {clearPlaceSelection} from '../ui/labels.js';
import {compile,groundY,group,path,roadLift} from '../world/primitives.js';
export function clearRoadHover(ctx,keepPointer=false){if(!keepPointer)ctx.roadPointer=null;ctx.roadHover=null;$('road-tooltip').hidden=true;}
export function drawSelectedRoad(ctx){
 const old=ctx.groups.roadSelection;
 if(old){old.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});ctx.root.remove(old);delete ctx.groups.roadSelection;}
 if(ctx.selectedRoad?.paths){
  const g=group(ctx,'roadSelection'),lift=roadLift(ctx);ctx.roadOutlineWidth=Math.max(.18,view(ctx)/ctx.host.clientHeight*3.5);
  for(const points of ctx.selectedRoad.paths){const line=points.map(fromGeo);path(ctx,g,'#fffef8',line,ctx.roadOutlineWidth*2,.095*lift);path(ctx,g,'#175b45',line,ctx.roadOutlineWidth,.105*lift);}
  compile(ctx,g);
 }
 if(ctx.software)collectFaces(ctx);ctx.markDirty();
}
export function clearRoadSelection(ctx){
 const hadSelection=!!ctx.selectedRoad;
 ctx.roadTapVersion++;ctx.roadSelectionVersion++;ctx.roadSelectionRequest?.abort();ctx.roadSelectionRequest=null;
 ctx.selectedRoad=null;clearRoadHover(ctx);$('road-selection').hidden=true;$('road-locator').hidden=true;
 document.body.classList.remove('has-road-selection');ctx.camera.clearViewOffset();drawSelectedRoad(ctx);
 if(hadSelection)$('search-status').textContent='Road selection cleared.';
}
export function screenRoads(ctx){
 ctx.camera.updateMatrixWorld();
 return ctx.roadPickPaths.filter(r=>ctx.roadsByWay.has(r.wayId)).map(r=>({wayId:r.wayId,points:r.points.map(point=>{
  const p=point.clone().project(ctx.camera);
  return p.z>=-1&&p.z<=1?{x:(p.x+1)*ctx.host.clientWidth/2,y:(1-p.y)*ctx.host.clientHeight/2}:{x:NaN,y:NaN};
 })}));
}
export function pickVisibleRoad(ctx,x,y,tolerance=8,ignoreBuildings=false){
 if(!ctx.roadModule||!ctx.groups.roads?.visible||ctx.overviewMode||ctx.roadDragging)return null;
 const picked=ctx.roadModule.pickRoad(screenRoads(ctx),{x,y},tolerance);
 if(!picked)return null;
 if(!ignoreBuildings&&ctx.groups.buildings?.visible){
  ctx.pointer.set(x/ctx.host.clientWidth*2-1,1-y/ctx.host.clientHeight*2);ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);ctx.root.updateMatrixWorld(true);
  if(ctx.raycaster.intersectObjects(ctx.groups.buildings.children,false).length)return null;
 }
 return {...picked,road:ctx.roadsByWay.get(picked.wayId)};
}
export function updateRoadHover(ctx,time){
 if(!ctx.roadPointer||ctx.roadDragging||ctx.animation||ctx.overviewMode||document.hidden||$('about').open){if(ctx.roadHover){ctx.roadHover=null;$('road-tooltip').hidden=true;}return;}
 if(time-ctx.lastRoadProbe<100)return;ctx.lastRoadProbe=time;
 if(!ctx.roadIndex){void loadRoadData(ctx);return;}
 const hit=pickVisibleRoad(ctx,ctx.roadPointer.x,ctx.roadPointer.y);
 ctx.roadHover=hit?.road??null;
 const tip=$('road-tooltip');tip.hidden=!ctx.roadHover;
 if(!ctx.roadHover)return;
 tip.querySelector('strong').textContent=ctx.roadHover.name;tip.querySelector('span').textContent=ctx.roadHover.locality;
 tip.style.left=Math.max(12,Math.min(ctx.host.clientWidth-260,ctx.roadPointer.x+14))+'px';
 tip.style.top=Math.max(90,Math.min(ctx.host.clientHeight-100,ctx.roadPointer.y+18))+'px';
}
export function updateRoadLocator(ctx){
 const marker=$('road-locator');
 if(!ctx.selectedRoad?.paths){marker.hidden=true;return;}
 const point=fromGeo(ctx.selectedRoad.anchor);point.y=groundY(ctx,point)+.11;point.project(ctx.camera);
 marker.hidden=point.z<-1||point.z>1||Math.abs(point.x)>1||Math.abs(point.y)>1;
 marker.style.left=(point.x+1)*ctx.host.clientWidth/2+'px';marker.style.top=(1-point.y)*ctx.host.clientHeight/2+'px';
 const width=Math.max(.18,view(ctx)/ctx.host.clientHeight*3.5);
 if(width/ctx.roadOutlineWidth>1.45||width/ctx.roadOutlineWidth<.69)drawSelectedRoad(ctx);
}
export async function selectRoad(ctx,road){
 ctx.roadTapVersion++;const token=++ctx.roadSelectionVersion;ctx.roadSelectionRequest?.abort();ctx.roadSelectionRequest=new AbortController();
 const request=ctx.roadSelectionRequest;clearRoadHover(ctx);ctx.selectedRoad={road,paths:null};drawSelectedRoad(ctx);
 $('detail').hidden=true;$('place-results').hidden=true;
 document.body.classList.remove('search-active');document.body.classList.add('has-road-selection');
 reveal($('road-selection'));$('road-selection-name').textContent=road.name;$('road-selection-location').textContent=road.locality;
 $('road-selection-status').textContent='Loading mapped road…';$('road-source').href='https://www.openstreetmap.org/way/'+road.wayIds[0];
 $('place-query').value=road.name;
 try{
  let bucket=ctx.roadGeometryCache.get(road.bucket);
  if(!bucket){const response=await fetch(ctx.assets+'roads/'+road.bucket,{signal:request.signal});if(!response.ok)throw Error();bucket=await response.json();
   ctx.roadGeometryCache.set(road.bucket,bucket);while(ctx.roadGeometryCache.size>4)ctx.roadGeometryCache.delete(ctx.roadGeometryCache.keys().next().value);}
  if(token!==ctx.roadSelectionVersion||request.signal.aborted)return;
  const paths=bucket.roads?.[road.id]?.paths,anchorPoint=ctx.roadModule.pathAnchor(paths);
  if(!anchorPoint)throw Error();ctx.selectedRoad={road,paths,anchor:anchorPoint};
  clearPlaceSelection(ctx);ctx.streetRequest?.abort();ctx.roamGeneration++;ctx.roamKey='';
  const target=fromGeo(anchorPoint);target.y=groundY(ctx,target);
  const a=fromGeo(road.bounds.slice(0,2)),b=fromGeo(road.bounds.slice(2));
  const halfWidth=Math.max(Math.abs(a.x-target.x),Math.abs(b.x-target.x)),halfHeight=Math.max(Math.abs(a.z-target.z),Math.abs(b.z-target.z));
  const animate=!ctx.reducedMotion.matches;
  $('road-selection-status').textContent='Selected on the map · '+road.wayIds.length+' mapped '+(road.wayIds.length===1?'segment':'segments');
  $('search-status').textContent='Road selected · '+road.locality;
  const free=freeArea(ctx),desired=Math.min(MAX_VIEW,Math.max(18,Math.max(halfHeight/free.h,halfWidth/free.w)*ctx.host.clientHeight*2.7));
  pose(ctx,target,false,animate,'close');frameView(ctx,desired);
  drawSelectedRoad(ctx);
  $('world-status').textContent='Selected road · '+road.name;ctx.markDirty();
 }catch(error){if(token===ctx.roadSelectionVersion&&!request.signal.aborted){$('road-selection-status').textContent='Road geometry unavailable. Select the result again to retry.';}}
 finally{if(ctx.roadSelectionRequest===request)ctx.roadSelectionRequest=null;}
}
