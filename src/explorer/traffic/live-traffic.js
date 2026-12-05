// Optional Mapbox live-traffic overlay.
import {unproject} from '../core/geo.js';
import {fromGeo} from '../core/geometry.js';
import {collectFaces} from '../render/software-renderer.js';
import {congestionColors,readTraffic,refreshMs,trafficTile} from './traffic-tiles.js';
import {$} from '../ui/dom.js';
import {compile,path} from '../world/primitives.js';
export function applyTrafficToken(ctx,token) {
 ctx.trafficRequest?.abort(); ctx.trafficRequest = null;
 ctx.trafficToken = token; ctx.trafficKey = ''; ctx.nextTrafficRead = 0;
 ctx.trafficLines = []; ctx.trafficStatus = '';
 $('flow-enabled').disabled = !token;
 if (!token) $('flow-enabled').checked = false;
 drawTraffic(ctx); updateTraffic(ctx);
}
export function drawTraffic(ctx) {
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
   path(ctx,layer,congestionColors[level],shifted,.16,.085);
 }
 compile(ctx,layer);
 if (ctx.software) collectFaces(ctx);
 ctx.markDirty();
}
export function updateTraffic(ctx) {
 const enabled = $('flow-enabled').checked && !ctx.overviewMode && !document.hidden;
 $('flow-credit').hidden = !enabled;
 const tile = enabled ? trafficTile(unproject(ctx.controls.target)) : null;
 const key = tile?.key || '';
 if (key !== ctx.trafficKey) {
   ctx.trafficRequest?.abort(); ctx.trafficRequest = null;
   ctx.trafficKey = key; ctx.trafficLines = []; drawTraffic(ctx);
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
   drawTraffic(ctx);
 }).catch(error => {
   if (ctx.trafficRequest !== request) return;
   ctx.trafficLines = []; drawTraffic(ctx);
   ctx.trafficStatus = error.name === 'AbortError' ? 'Traffic request timed out.' : error.message;
 }).finally(() => {
   clearTimeout(timeout);
   if (ctx.trafficRequest === request) ctx.trafficRequest = null;
 });
}
