// Lazily mounts the optional marine layer and its controls.
import {collectFaces} from '../render/software-renderer.js';
import {$} from '../ui/dom.js';
import {groundY} from './primitives.js';
export async function getMarineControls(ctx){
 if(ctx.marineControls)return ctx.marineControls;
 ctx.marineLoading??=import('../marine-controls.js').then(({mountMarine})=>ctx.marineControls=mountMarine({
  scene:ctx.scene,software:ctx.software,ground:point=>groundY(ctx,point),coastline:ctx.data.land,toggle:$('marine-enabled'),details:$('marine-details'),status:$('marine-status'),waveButton:$('marine-waves'),
  reducedMotion:ctx.reducedMotion,url:ctx.assets+'marine/index.json',onChange(){if(ctx.software)collectFaces(ctx);ctx.markDirty();},
 }));
 try{return await ctx.marineLoading;}catch(error){
  ctx.marineLoading=null;$('marine-details').hidden=!$('marine-enabled').checked;$('marine-status').textContent='Marine layer unavailable. Toggle off and on to retry.';throw error;
 }
}
