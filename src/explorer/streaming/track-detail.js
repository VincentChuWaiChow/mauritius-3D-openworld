// Streams street tiles for the visible area and manages shared elevation.
import {pose,view} from '../camera/view.js';
import {unproject} from '../core/geo.js';
import {vector} from '../core/geometry.js';
import {visibleTileKeys} from './tile-store.js';
import {retargetLocalTraffic} from '../traffic/cars.js';
import {$} from '../ui/dom.js';
import {buildWorld} from '../world/build-world.js';
import {TerrainSurface} from '../world/surface.js';
import * as THREE from 'three';
export function setTerrainStatus(text){$('terrain-status').textContent=text;}
export async function requestElevation(ctx){
 const token=++ctx.demToken;
 if(!$('terrain-enabled').checked){ctx.demActive=false;setTerrainStatus('Elevation off · flat map');buildWorld(ctx,ctx.roamingRegion??ctx.current,ctx.overviewMode);return;}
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
 buildWorld(ctx,ctx.roamingRegion??ctx.current,ctx.overviewMode);ctx.markDirty();
}
export function viewportKeys(ctx){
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
export function localFrame(ctx,mode){pose(ctx,ctx.controls.target.clone(),false,true,mode);}
// Rebuilds, the viewport query and the elevation/label updates come in as
// `systems` so tests can count rebuilds and fake the visible tiles.
export async function trackDetail(ctx,systems){
 const {buildWorld,viewportKeys,freeLabel,requestElevation}=systems;
 const v=view(ctx), p=ctx.controls.target;
 if(!ctx.tileIndex)return;
 const keys=v<=240?viewportKeys(ctx):null;
 if(v>(ctx.overviewMode?180:240)||keys===null){
   ctx.streetRequest?.abort();
   if(ctx.overviewMode&&ctx.roamKey){ctx.roamGeneration++;ctx.roamKey='';}
   if(!ctx.overviewMode){ctx.roamGeneration++;ctx.roamKey='';ctx.roamingRegion=null;ctx.demActive=false;ctx.demToken++;buildWorld(ctx,ctx.current,true);freeLabel(ctx,true);void requestElevation(ctx);}
   return;
 }
 const [lon,lat]=unproject(p);
 const lod=ctx.software||v>65?'simple':'detailed';
 const key=keys.join(',')+':'+lod;
 // Rotation often requests a subset of the current padded footprint. Keep its
 // meshes (and fresh terrain/style rebuilds) instead of rebuilding cached JSON.
 if(ctx.renderedStreet?.simple===(lod==='simple')&&ctx.renderedStreet.tileKeys&&keys.every(k=>ctx.renderedStreet.tileKeys.has(k))){
  if(ctx.streetRequest){ctx.streetRequest.abort();ctx.streetRequest=null;ctx.roamGeneration++;}
  retargetLocalTraffic(ctx,p,v);
  ctx.roamKey=key;return;
 }
 if(ctx.roamKey===key&&ctx.streetRequest&&!ctx.streetRequest.signal.aborted)return;
 ctx.streetRequest?.abort();ctx.streetRequest=new AbortController();
 const request=ctx.streetRequest,signal=request.signal;
 ctx.roamKey=key;const token=++ctx.roamGeneration;
 try{
  const parts=await ctx.tileStore.read(keys,signal);if(token!==ctx.roamGeneration||signal.aborted)return;

  ctx.roamingRegion={id:'free',center:[lon,lat],roads:parts.flatMap(t=>t.roads),
   buildings:parts.flatMap(t=>t.buildings.map(b=>t.schemaVersion===2?{...b,datasetSource:t.source}:b)),
   parks:parts.flatMap(t=>t.parks??[]),pilotTileCount:parts.filter(t=>t.schemaVersion===2).length,
   pilotFallbackCount:parts.filter(t=>t.pilotFallback).length,simple:lod==='simple',tileKeys:new Set(keys)};
  ctx.demActive=!!ctx.surface&&$('terrain-enabled').checked;setTerrainStatus(ctx.demActive?'Mapzen elevation · shared terrain':'Flat fallback · elevation off or unavailable');
  buildWorld(ctx,ctx.roamingRegion);freeLabel(ctx,false);
  if(ctx.roamingRegion.pilotFallbackCount)$('world-status').textContent+=' · pilot data fallback';
 }catch{if(token===ctx.roamGeneration&&!signal.aborted){ctx.roamKey='';$('world-status').textContent='Street data unavailable';ctx.lastCheck=performance.now()+3000;}}
 finally{if(ctx.streetRequest===request)ctx.streetRequest=null;}
}
