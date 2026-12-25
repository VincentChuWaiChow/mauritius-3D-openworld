// HTML map pins and the region card text.
import {setCameraMode,view} from '../camera/view.js';
import {fromGeo} from '../core/geometry.js';
import {groundY} from '../world/primitives.js';
import {$} from './dom.js';
import {renderHotspot} from './hotspot-media.js';
export function marineSource(place){$('marine-source').hidden=!place?.marine;if(place?.marine)$('marine-source').href=place.sourceUrl;}
export function marker(ctx,name,icon,position,action){const el=document.createElement('button');el.className='pin';el.setAttribute('aria-label',name);el.innerHTML=icon+'<span></span>';el.querySelector('span').textContent=name;el.onclick=action;$('labels').append(el);ctx.markers.push({el,position});}
export function updatePlaceLocator(ctx){
 const locator=$('place-locator'),place=ctx.searchLocation;
 $('clear-place').hidden=!place;
 if(!place){locator.hidden=true;return;}
 // This marks the search coordinate, never an inferred building footprint. It stands on top of what is modelled there.
 const point=fromGeo(place.center);point.y=groundY(ctx,point)+(place.height??0)+.11;point.project(ctx.camera);
 locator.hidden=point.z<-1||point.z>1||Math.abs(point.x)>1||Math.abs(point.y)>1;
 locator.style.left=(point.x+1)*ctx.host.clientWidth/2+'px';locator.style.top=(1-point.y)*ctx.host.clientHeight/2+'px';
 if(locator.querySelector('strong').textContent!==place.name){
  locator.querySelector('strong').textContent=place.name;
  locator.setAttribute('aria-label',place.name+' · Selected map point, not a building outline');
 }
}
export function clearPlaceSelection(ctx){
 if(!ctx.searchLocation)return false;
 ctx.searchLocation=null;marineSource(null);renderHotspot(ctx);$('place-locator').hidden=true;$('clear-place').hidden=true;ctx.camera.clearViewOffset();ctx.markDirty();
 return true;
}
export function updateLabels(ctx){ctx.camera.updateMatrixWorld();updatePlaceLocator(ctx);for(const m of ctx.markers){let p=m.position.clone();p.y=p.y+.9;p.project(ctx.camera);m.el.style.left=((p.x+1)*ctx.host.clientWidth/2)+'px';m.el.style.top=((1-p.y)*ctx.host.clientHeight/2)+'px';m.el.hidden=!$('labels-check').checked||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;}}
export function freeLabel(ctx,wide){
 marineSource(ctx.searchLocation);
 const island=wide&&view(ctx)>450;
 $('region-name').textContent=ctx.searchLocation?.name??'Mauritius.';
 $('region-description').textContent=ctx.searchLocation?.description??'WASD to travel. Point and scroll to explore anywhere on the island.';
 $('world-status').textContent=island?'Island map':ctx.searchLocation?.scenery?'Illustrative landmark':'Mapped streets';$('overview').classList.toggle('active',island);
 document.querySelectorAll('.destination.active').forEach(b=>b.classList.remove('active'));
 setCameraMode(ctx,island?'overview':'free');
}
