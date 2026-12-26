// Buttons, layer toggles, keyboard shortcuts and map pointer input.
import {closeFocus,goRegion,pose,queueZoom} from '../camera/view.js';
import {fromGeo,inPolygon,vector} from '../core/geometry.js';
import {resize} from '../core/resize.js';
import {clearRoadHover,clearRoadSelection} from '../roads/road-selection.js';
import {localFrame} from '../streaming/track-detail.js';
import {applyTrafficToken,updateTraffic} from '../traffic/live-traffic.js';
import {normalizeTrafficToken} from '../traffic/traffic-tiles.js';
import {showBuilding} from './building-detail.js';
import {mountVisibleBuildings} from './visible-buildings.js';
import {pickBuilding} from '../world/building-geometry.js';
import {$,closeCoveredSettings,showSettings} from './dom.js';
import {clearPlaceSelection} from './labels.js';
import {setupSearch} from './search-panel.js';
import {mountWeather} from './weather.js';
import {buildWorld} from '../world/build-world.js';
import {getMarineControls} from '../world/marine-layer.js';
import {applyRelief} from '../world/island.js';
import {applyTheme} from '../world/style.js';
export function setupInteraction(ctx,systems){
 ctx.drawWeather=mountWeather({toggle:$('weather-enabled'),status:$('weather-status'),canvas:$('weather-effects')});
 setupSearch(ctx);
 mountVisibleBuildings(ctx);
 $('flow-enabled').disabled=!ctx.trafficToken;
 $('flow-enabled').onchange=()=>updateTraffic(ctx);
 const tokenInput=$('traffic-token'),tokenStatus=$('traffic-token-status');
 tokenInput.value=ctx.trafficToken;
 if(ctx.trafficToken)tokenStatus.textContent='Build-time public token ready. Apply another to replace it for this page.';
 $('traffic-token-form').onsubmit=e=>{
  e.preventDefault();
  const value=tokenInput.value.trim(),token=normalizeTrafficToken(value);
  if(value&&!token){tokenInput.setAttribute('aria-invalid','true');tokenStatus.textContent='Not applied. Use a public pk. token, never a secret sk. token. The current token is unchanged.';return;}
  tokenInput.removeAttribute('aria-invalid');tokenInput.value=token;
  applyTrafficToken(ctx,token);
  tokenStatus.textContent=token?($('flow-enabled').checked?'Public token applied. Traffic refresh requested.':'Public token applied. Enable Mapbox traffic to test.'):'Token cleared for this page. Traffic is off.';
 };
 $('clear-traffic-token').onclick=()=>{
  tokenInput.value='';tokenInput.removeAttribute('aria-invalid');applyTrafficToken(ctx,'');
  tokenStatus.textContent='Token cleared for this page. Traffic is off.';
 };
 $('clear-road').onclick=()=>{clearRoadSelection(ctx);$('search-status').textContent='Road selection cleared. Search another road or place.';};
 $('destinations').innerHTML=ctx.data.regions.map(r=>`<button class="destination" data-region="${r.id}"><span class="destination-icon">${r.icon}</span><span><strong>${r.name}</strong><small>${r.tag}</small></span></button>`).join('');document.querySelectorAll('.destination').forEach(b=>b.onclick=()=>goRegion(ctx,b.dataset.region));
 $('overview').onclick=()=>{clearRoadSelection(ctx);ctx.dismissSearch();clearPlaceSelection(ctx);ctx.streetRequest?.abort();ctx.roamingRegion=null;ctx.roamGeneration++;ctx.roamKey='';buildWorld(ctx,ctx.current,true);$('region-name').innerHTML='Mauritius<span>.</span>';$('region-description').textContent='Point at any part of the island and scroll into its streets. This is the main island, shaped by OpenStreetMap.';$('world-status').textContent='The whole island';$('overview').classList.add('active');document.querySelectorAll('.destination').forEach(b=>b.classList.remove('active'));pose(ctx,fromGeo([57.565,-20.265]),true,true);};
 $('reset').onclick=()=>ctx.roamingRegion?localFrame(ctx,'close'):pose(ctx,ctx.overviewMode?fromGeo([57.565,-20.265]):ctx.cameraMode==='district'?fromGeo(ctx.current.center):closeFocus(ctx,ctx.current),ctx.overviewMode,true,ctx.overviewMode?'overview':ctx.cameraMode==='district'?'district':'close');
 $('close-view').onclick=()=>{if(ctx.overviewMode||ctx.roamingRegion){localFrame(ctx,'close');return;}pose(ctx,closeFocus(ctx,ctx.current),false,true,'close');$('world-status').textContent='Building close-up · '+ctx.current.name;};
 $('district-view').onclick=()=>{if(ctx.overviewMode||ctx.roamingRegion){localFrame(ctx,'district');return;}pose(ctx,fromGeo(ctx.current.center),false,true,'district');$('world-status').textContent='District view · '+ctx.current.name;};
 $('focus-building').onclick=()=>{if(!ctx.selectedBuilding)return;pose(ctx,vector(ctx.selectedBuilding.center.x,ctx.selectedBuilding.ground,ctx.selectedBuilding.center.z),false,true,'building');$('detail').hidden=true;$('world-status').textContent='Inspecting mapped building · '+ctx.current.name;};
 for(const [id,factor]of [['zoom-in',1.3],['zoom-out',1/1.3]])$(id).onclick=()=>{queueZoom(ctx,1/factor);};
 const setRotation=active=>setAutoRotation(ctx,active);
 $('rotate').onclick=()=>setRotation(!ctx.controls.autoRotate);
 $('top').onclick=()=>{ctx.topMode=!ctx.topMode;setRotation(false);$('top').classList.toggle('active',ctx.topMode);$('top').setAttribute('aria-pressed',String(ctx.topMode));ctx.controls.enableRotate=!ctx.topMode;const target=ctx.controls.target.clone();ctx.camera.position.copy(target).add(ctx.topMode?vector(0,ctx.overviewMode?7000:230,.01):vector(ctx.overviewMode?1700:90,ctx.overviewMode?7000:170,ctx.overviewMode?3900:130));ctx.controls.update();ctx.markDirty();};
 const setLayers=open=>{
  showSettings(open);
  if(open&&!$('layers-panel').offsetHeight)ctx.dismissSearch(); // On a phone the results lie in their place.
  (open?$('close-layers'):$('layers-button')).focus();
 };
 $('layers-button').onclick=()=>setLayers($('layers-panel').hidden);
 $('marine-enabled').onchange=()=>{void getMarineControls(ctx).then(m=>m.setEnabled($('marine-enabled').checked)).catch(()=>{});};
 $('close-layers').onclick=()=>setLayers(false);
 document.querySelectorAll('[data-layer]').forEach(input=>input.onchange=()=>{ctx.groups[input.dataset.layer].visible=input.checked;ctx.markDirty();});$('labels-check').onchange=()=>ctx.markDirty();$('height').oninput=()=>{ctx.heightScale=+$('height').value;$('height-value').value=ctx.heightScale+'×';rebuild();};
 const rebuild=()=>buildWorld(ctx,ctx.roamingRegion??ctx.current,ctx.overviewMode);
 $('theme').onchange=()=>{applyTheme(ctx,$('theme').value);rebuild();};
 $('terrain-enabled').onchange=()=>{
  applyRelief(ctx);
  // The same spot stays in the middle, and a flight still ends at its own.
  for(const [spot,eye] of [[ctx.controls.target,ctx.camera.position],[ctx.animation?.toTarget,ctx.animation?.to]])if(spot){const {y}=spot;spot.y=ctx.ground(spot);eye.y+=spot.y-y;}
  rebuild();
 };
 $('help').onclick=$('credits-button').onclick=()=>$('about').showModal();$('close-about').onclick=()=>$('about').close();$('about').onclick=e=>{if(e.target===$('about'))$('about').close()};$('close-detail').onclick=()=>closeBuildingDetail(ctx);
 ctx.renderer.domElement.addEventListener('pointermove',e=>{if(e.pointerType==='touch'||ctx.roadDragging)return;const box=ctx.renderer.domElement.getBoundingClientRect();ctx.roadPointer={x:e.clientX-box.left,y:e.clientY-box.top};});
 ctx.renderer.domElement.addEventListener('pointerleave',()=>clearRoadHover(ctx));
 ctx.renderer.domElement.addEventListener('pointercancel',()=>{ctx.roadTapVersion++;ctx.pointerDown=null;ctx.roadDragging=false;clearRoadHover(ctx);});
 ctx.renderer.domElement.addEventListener('pointerdown',e=>{ctx.roadTapVersion++;ctx.pointerDown=[e.clientX,e.clientY];clearRoadHover(ctx);ctx.dismissSearch();});
 ctx.renderer.domElement.addEventListener('pointerup',e=>handleMapTap(ctx,systems,e));

 window.addEventListener('resize',()=>{closeCoveredSettings();resize(ctx);}); // Also a phone that is folded.
 document.addEventListener('keydown',e=>handleInteractionKeyDown(ctx,e,{setLayers,setRotation}));
}
export const TAP=10; // Pixels that a finger may roll in a tap. Chrome on Android reports no move below 8.
// A short tap opens a building, otherwise selects the nearest visible road.
// Road lookups come in as `systems` so tests can hold the lazy index pending.
export async function handleMapTap(ctx,systems,e){
 const {loadRoadData,pickVisibleRoad,selectRoad}=systems,down=ctx.pointerDown;
  ctx.roadDragging=false;ctx.pointerDown=null;
  if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>(e.pointerType==='mouse'?5:TAP)||ctx.overviewMode)return;
  const box=ctx.renderer.domElement.getBoundingClientRect(),x=down[0]-box.left,y=down[1]-box.top;
  ctx.pointer.set(x/ctx.host.clientWidth*2-1,1-y/ctx.host.clientHeight*2);ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);ctx.root.updateMatrixWorld(true);
  const hits=ctx.groups.buildings.visible?ctx.raycaster.intersectObjects(ctx.groups.buildings.children,false):[];
  if(hits.length){const hit=hits[0],b=pickBuilding(ctx.buildingHits,hit.point,hit);if(b){ctx.buildingDetailReturnFocus=null;showBuilding(ctx,b);}return;}
  const token=++ctx.roadTapVersion;
  if(await loadRoadData(ctx,true)){if(token!==ctx.roadTapVersion)return;const hit=pickVisibleRoad(ctx,x,y,e.pointerType==='touch'?20:8,true);if(hit)void selectRoad(ctx,hit.road);}
}

export function setAutoRotation(ctx,active){
 ctx.controls.autoRotate=active;
 $('rotate').classList.toggle('active',active);
 $('rotate').setAttribute('aria-pressed',String(active));
 ctx.markDirty();
}
export function closeBuildingDetail(ctx){
 $('detail').hidden=true;
 const trigger=ctx.buildingDetailReturnFocus;
 ctx.buildingDetailReturnFocus=null;
 if(trigger?.isConnected)trigger.focus();
}
// Each Escape dismisses only the topmost layer; native dialog cancellation owns itself.
export function handleInteractionKeyDown(ctx,e,{setLayers,setRotation}){
 if(e.defaultPrevented||$('about').open)return;
 if(e.key==='Escape'){
  if(!$('layers-panel').hidden){e.preventDefault();setLayers(false);return;}
  if(ctx.dismissSearch?.()){e.preventDefault();$('place-query').focus();return;}
  const buildings=$('visible-buildings');
  if(buildings?.open){e.preventDefault();buildings.open=false;buildings.querySelector('summary').focus();return;}
  if(!$('detail').hidden){e.preventDefault();closeBuildingDetail(ctx);return;}
  if(ctx.selectedRoad){e.preventDefault();clearRoadSelection(ctx);return;}
  if(ctx.clearPlaceSelection?.()){e.preventDefault();return;}
  setRotation(false);return;
 }
 if(e.key.toLowerCase()==='r'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target===ctx.renderer.domElement&&document.activeElement===ctx.renderer.domElement){
  e.preventDefault();$('reset').click();
 }
}
