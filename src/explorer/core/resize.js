export function resize(ctx){ctx.roadTapVersion++;let aspect=ctx.host.clientWidth/ctx.host.clientHeight;ctx.camera.left=-ctx.span*aspect/2;ctx.camera.right=ctx.span*aspect/2;ctx.camera.top=ctx.span/2;ctx.camera.bottom=-ctx.span/2;
 // Keep the arrow on a road and the pin of a place below the mobile search rail, never fake their position.
 if((ctx.selectedRoad?.paths||ctx.searchLocation)&&ctx.host.clientWidth<=600){const h=ctx.host.clientHeight,y=Math.min(h-100,Math.max(h/2,document.querySelector('.explore-rail').getBoundingClientRect().bottom+100));ctx.camera.setViewOffset(ctx.host.clientWidth,h,0,h/2-y,ctx.host.clientWidth,h);}
 else ctx.camera.clearViewOffset();
 ctx.camera.updateProjectionMatrix();ctx.renderer.setSize(ctx.host.clientWidth,ctx.host.clientHeight);ctx.markDirty();}
