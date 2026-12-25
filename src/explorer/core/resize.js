// The part of the map that a phone's card and buttons leave free for a chosen road or place, as its middle and its size:
// beside the card where it leaves room, else above it. On larger screens all of the map.
export function freeArea(ctx){
 const {clientWidth:w,clientHeight:h}=ctx.host;
 const card=(ctx.selectedRoad?.paths||ctx.searchLocation)&&[...document.querySelectorAll('#road-selection,.region-card')].find(e=>e.offsetHeight&&getComputedStyle(e).position==='fixed');
 if(!card)return {x:w/2,y:h/2,w,h};
 const {top,right}=card.getBoundingClientRect(),buttons=document.querySelector('.right-tools').getBoundingClientRect().left;
 return right<buttons?{x:(right+buttons)/2,y:h/2,w:buttons-right,h:h*.8}:{x:buttons/2,y:top*.6,w:buttons,h:top*.8};
}
export function resize(ctx){ctx.roadTapVersion++;const {clientWidth:w,clientHeight:h}=ctx.host,{x,y}=freeArea(ctx),aspect=w/h;ctx.camera.left=-ctx.span*aspect/2;ctx.camera.right=ctx.span*aspect/2;ctx.camera.top=ctx.span/2;ctx.camera.bottom=-ctx.span/2;
 ctx.camera.setViewOffset(w,h,w/2-x,h/2-y,w,h);ctx.renderer.setSize(w,h);ctx.markDirty();}
