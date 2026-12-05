// Lazy road-name index and road-helper module.
import {$} from '../ui/dom.js';
export async function loadRoadData(ctx,retry=false){
 if(ctx.roadIndex)return true;
 if(!retry&&Date.now()<ctx.roadRetryAfter)return false;
 if(!ctx.roadLoad)ctx.roadLoad=Promise.all([import('../roads.js'),fetch(ctx.assets+'roads/index.json').then(r=>{if(!r.ok)throw Error('Road names unavailable');return r.json();})])
  .then(([module,index])=>{
   if(index.version!==1||!Array.isArray(index.roads))throw Error('Road names unavailable');
   ctx.roadModule=module;ctx.roadIndex=index;
   for(const road of index.roads)for(const id of road.wayIds)ctx.roadsByWay.set(id,road);
   ctx.markDirty();return true;
  }).catch(()=>{ctx.roadRetryAfter=Date.now()+30000;return false;}).finally(()=>{ctx.roadLoad=null;});
 return ctx.roadLoad;
}
// Hot-swap only the pure helper; scene-entry edits need Vite's safe full reload.
export function hotSwapRoadHelper(ctx){
 if(import.meta.hot){
  import.meta.hot.accept('../roads.js',module=>{
   if(!module){import.meta.hot.invalidate('Road helper update failed');return;}
   ctx.roadModule=module;
   if(ctx.roadIndex&&!$('place-results').hidden)$('place-query').dispatchEvent(new Event('input'));
   ctx.markDirty();
  });
 }
}
