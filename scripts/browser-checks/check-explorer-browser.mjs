import assert from 'node:assert/strict';
const debuggerURL=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238';
// Own tab: the first listed page may be one an earlier check is still closing.
const tab=await (await fetch(debuggerURL+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0,pending=new Map(),errs=[],routingRequests=[];
ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){pending.get(m.id)?.(m.result);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description);
 if(m.method==='Network.requestWillBeSent'&&/^(routing\.openstreetmap\.de|router\.project-osrm\.org)$/.test(new URL(m.params.request.url).hostname))routingRequests.push(m.params.request.url);
};
const send=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}));});
const ev=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const state=()=>ev('window.__MU_TEST__?.()');
// A tab that dies mid-run would otherwise leave calls pending and exit 13 silently.
ws.onclose=()=>{if(pending.size){console.error('CDP socket closed with '+pending.size+' call(s) pending');process.exit(1);}};
try{
 await send('Runtime.enable');await send('Network.enable');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await send('Page.navigate',{url:process.env.APP_URL||'http://127.0.0.1:4173/mauritius-3D-openworld/'});
 let s;for(let i=0;i<120;i++){await sleep(250);s=await state();if(s?.region)break;}
 assert.ok(s?.buildingHits);
 for(let i=0;i<100;i++){await sleep(200);s=await state();if(s.roamKey&&s.buildingHits>360)break;}
 assert(s.buildingHits>360,'Town centre must load beyond the sparse 360-building preset');
 assert(s.cachedTiles<=48,'Decoded tile cache must remain bounded');
 console.log('streamed initial',s.view,s.buildingHits,s.cachedTiles);
 for(let i=0;i<40&&!s.simulatedCars?.routed.length;i++){await sleep(200);s=await state();}
 assert.ok(s.simulatedCars.routed.length>0,'Port Louis loads visible routed cars with its streets');
 assert.deepEqual(s.simulatedCars.routeIds,['port-louis-osrm']);
 assert.ok(s.simulatedCars.total<=14,'Route cars share the existing vehicle budget');
 const positions=s.simulatedCars.routed;
 await sleep(350);
 assert.notDeepEqual((await state()).simulatedCars.routed,positions,'Routed cars advance along the route');
 await ev("document.querySelector('[data-layer=traffic]').click()");
 assert.deepEqual((await state()).simulatedCars.routed,[],'The existing toggle hides routed cars');
 await ev("document.querySelector('[data-layer=traffic]').click()");
 await sleep(150);assert.ok((await state()).simulatedCars.routed.length>0);
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await sleep(200);const frozen=(await state()).simulatedCars.routed;
 await sleep(350);assert.deepEqual((await state()).simulatedCars.routed,frozen,'Reduced motion freezes routed cars');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await ev("document.getElementById('overview').click()");await sleep(1400);
 s=await state();assert(s.overview&&s.view>=7500);assert.equal(s.simulatedCars.total,0);console.log('overview',s.view);
 const samples=await ev(`(async()=>{const c=document.querySelector('#world canvas');const samples=[];c.dispatchEvent(new WheelEvent('wheel',{deltaY:-400,clientX:innerWidth/2,clientY:innerHeight/2,cancelable:true}));for(let i=0;i<10;i++){await new Promise(requestAnimationFrame);samples.push(__MU_TEST__().view)}return samples})()`);console.log('wheel samples',samples);assert(new Set(samples).size>=3);
 await ev(`for(let i=0;i<9;i++)document.querySelector('#world canvas').dispatchEvent(new WheelEvent('wheel',{deltaY:-400,clientX:innerWidth/2,clientY:innerHeight/2,cancelable:true}))`);
 for(let i=0;i<40;i++){await sleep(250);s=await state();if(s.view<3.05&&s.roamKey&&!s.overview)break;}
 console.log('interior',s);assert(s.view<3.05&&!s.overview&&s.roamKey&&s.buildingHits>0);
 assert.ok(s.simulatedCars.total>0&&s.simulatedCars.total<=14,'Uncovered interior retains local cars');
 assert.deepEqual(s.simulatedCars.routeIds,[],'No preset routes appear in the interior');
 await ev("document.querySelector('#world canvas').focus()"); // Keys move the map while it has the focus.
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW'});await sleep(650);await send('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW'});const m=await state();
 assert(Math.hypot(m.target[0]-s.target[0],m.target[2]-s.target[2])>.2);console.log('WASD passed');
 for(const town of ['grand-baie','mahebourg','tamarin']){
  await ev(`document.querySelector('[data-region=${town}]').click()`);
  for(let i=0;i<60;i++){
   await sleep(200);s=await state();
   if(s.region===town&&s.simulatedCars.routeIds.includes(town+'-osrm'))break;
  }
  assert.equal(s.region,town);
  assert.deepEqual(s.simulatedCars.routeIds,[town+'-osrm'],'The correct routed cars stream in for '+town);
  assert.ok(s.simulatedCars.routed.length>0&&s.simulatedCars.routed.length<=8);
  assert.ok(s.simulatedCars.total<=14,'Route cars share the existing vehicle budget');
  await sleep(400);
  assert.notDeepEqual((await state()).simulatedCars.routed,s.simulatedCars.routed,'Cars advance in '+town);
 }
 assert.deepEqual(routingRequests,[],'Visitors do not query the routing API');
 assert.deepEqual(errs,[]);console.log('Routed simulation PASS in all four towns: no external routing calls, toggle, reduced motion, and local fallback');
}finally{
 ws.close();await fetch(debuggerURL+'/json/close/'+tab.id).catch(()=>{});
}
