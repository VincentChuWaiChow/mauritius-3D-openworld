// An on-demand keyboard equivalent to picking a mapped building on the canvas.
import {featureKey} from '../world/building-geometry.js';
import {showBuilding} from './building-detail.js';

// Projection is supplied so clipping, deduplication and the bound stay testable.
export function selectVisibleBuildings(entries,project,{width=2,height=2,limit=30}={}){
 const unique=new Map();
 for(const entry of entries){
  const point=project(entry);
  if(!point||![point.x,point.y,point.z].every(Number.isFinite)||Math.abs(point.x)>1||Math.abs(point.y)>1||Math.abs(point.z)>1)continue;
  const key=featureKey(entry.b),distance=(point.x*width/2)**2+(point.y*height/2)**2;
  if(!unique.has(key)||distance<unique.get(key).distance)unique.set(key,{key,entry,distance});
 }
 return [...unique.values()].sort((a,b)=>a.distance-b.distance||a.key.localeCompare(b.key)).slice(0,Math.max(0,Math.min(50,Math.floor(limit))));
}

export function mountVisibleBuildings(ctx){
 const rail=document.querySelector('.explore-rail'),panel=document.createElement('details');
 panel.id='visible-buildings';panel.className='visible-buildings';
 const summary=document.createElement('summary');summary.textContent='Buildings in view';
 const status=document.createElement('p');status.id='visible-buildings-status';status.setAttribute('role','status');
 const refresh=document.createElement('button');refresh.type='button';refresh.id='refresh-visible-buildings';refresh.textContent='Refresh view';
 const list=document.createElement('ul');list.id='visible-buildings-list';
 panel.append(summary,status,refresh,list);rail.querySelector('.place-search').after(panel);
 function candidates(){
  if(ctx.overviewMode||!ctx.groups.buildings?.visible)return [];
  ctx.camera.updateMatrixWorld();
  return selectVisibleBuildings(ctx.buildingHits,entry=>entry.center.clone().project(ctx.camera),{width:ctx.host.clientWidth,height:ctx.host.clientHeight});
 }
 let watcher=null,snapshot=null;
 function invalidate(message){
  if(!panel.open||!list.children.length)return;
  status.textContent=message;list.replaceChildren();
 }
 function render(){
  const visible=candidates();
  snapshot={entries:ctx.buildingHits,count:ctx.buildingHits.length,visible:ctx.groups.buildings?.visible,overview:ctx.overviewMode};list.replaceChildren();
  status.textContent=visible.length?`${visible.length} mapped buildings nearest the centre of this view. Refresh after moving the map.`:'No mapped buildings in this view. Zoom into streets, enable Buildings in Layers, then refresh.';
  for(const {key,entry} of visible){
   const li=document.createElement('li'),button=document.createElement('button');button.type='button';button.dataset.buildingKey=key;
   button.textContent=`${String(entry.b.name??'').trim()||'Unnamed building'} · ${key}`;
   button.onclick=()=>{
    // Never open an obsolete scene entry after a camera move or tile rebuild.
    const current=candidates().find(candidate=>candidate.key===key);
    if(!current){render();status.textContent='The view changed. Choose a building from the refreshed list.';refresh.focus();return;}
    panel.open=false;ctx.buildingDetailReturnFocus=summary;
    showBuilding(ctx,current.entry);document.getElementById('close-detail').focus();
   };
   li.append(button);list.append(li);
  }
 }
 panel.addEventListener('toggle',()=>{
  clearInterval(watcher);watcher=null;
  if(!panel.open)return;
  render();
  // Tile rebuilds may finish without a camera event. Compare only O(1) scene
  // identity/count/visibility while open; do not project or render in this poll.
  watcher=setInterval(()=>{
   if(ctx.buildingHits!==snapshot.entries||ctx.buildingHits.length!==snapshot.count||ctx.groups.buildings?.visible!==snapshot.visible||ctx.overviewMode!==snapshot.overview)invalidate('Map data changed. Refresh view to list its current buildings.');
  },500);
 });refresh.onclick=render;
 // Camera changes only invalidate an open snapshot; do not project thousands of
 // entries or rebuild DOM from the frame loop. Refresh is an explicit action.
 ctx.controls.addEventListener('change',()=>{
  invalidate('The map moved. Refresh view to list its current buildings.');
 });
 return panel;
}
