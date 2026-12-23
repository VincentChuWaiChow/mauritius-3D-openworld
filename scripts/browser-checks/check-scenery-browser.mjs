import assert from 'node:assert/strict';
const debuggerURL=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238';
// Own tab: the first listed page may be one an earlier check is still closing.
const tab=await (await fetch(debuggerURL+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let id=0,pending=new Map(),errs=[];
ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){pending.get(m.id)?.(m.result);pending.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description)};
const send=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}));});
const ev=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result?.value;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const state=()=>ev('window.__MU_TEST__?.()');
// A tab that dies mid-run would otherwise leave calls pending and exit 13 silently.
ws.onclose=()=>{if(pending.size){console.error('CDP socket closed with '+pending.size+' call(s) pending');process.exit(1);}};
try{
 await send('Runtime.enable');await send('Page.navigate',{url:process.env.APP_URL||'http://127.0.0.1:4173/mauritius-3D-openworld/'});
 for(let i=0;i<100;i++){await sleep(250);if((await state())?.region)break;}
 await sleep(1500);

 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 const until=async(done,what)=>{let s;for(let i=0;i<80;i++){s=await state();if(done(s))return s;await sleep(200);}assert.fail(what+' '+JSON.stringify(s));};
 const search=async query=>{
  await ev(`document.getElementById('place-query').value=${JSON.stringify(query)};document.getElementById('place-query').dispatchEvent(new Event('input'))`);
  for(let i=0;i<100&&!(await ev("document.querySelectorAll('#place-results button').length"));i++)await sleep(50);
  assert((await ev("document.querySelectorAll('#place-results button').length"))>0);
  await ev("document.querySelector('#place-results button').click()");
 };
 const relief=async on=>{await ev(`document.getElementById('terrain-enabled').checked=${on};document.getElementById('terrain-enabled').dispatchEvent(new Event('change'))`);await until(s=>s.dem===on,'Terrain switch');};
 const shoot=async id=>{const fs=await import('node:fs'),shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync((process.env.SCREENSHOT_PREFIX||'/tmp/mu-')+id+'.png',Buffer.from(shot.data,'base64'));};
 // Sites with a model of their own. The falls and the summit boulder only fit the relief.
 for(const [query,id,needsRelief] of [['7 colors','w133131985',false],['Chamarel Waterfall','n248643391',true],['Pieter Both','n1012761263',true]]){
  await search(query);
  await until(s=>s.scenery.includes(id)&&s.sceneryMeshes>0,query);await sleep(1500);console.log(query,await state());assert((await state()).cachedTiles<=48);
  await shoot(id);
  await relief(false);await until(s=>s.scenery.includes(id)!==needsRelief,query+' on the flat map');
  await relief(true);await until(s=>s.scenery.includes(id),query+' back on the relief');
 }
 assert.deepEqual((await state()).scenery,['n1012761263'],'Previous distant landmarks must unload');
 // Sites that are the baked relief itself: framed whole, with no model.
 for(const [query,id,view] of [['Le Morne Brabant','n828423453',150],['Trou aux Cerfs','n1891384067',65],['Ganga Talao','r1789151',75]]){
  await search(query);
  await until(s=>Math.abs(s.view-view)<.5&&!s.scenery.length&&s.roamKey&&!s.streetPending,query);await sleep(1500);console.log(query,await state());assert((await state()).cachedTiles<=48);
  await shoot(id);
 }
 // Reduced motion skips the camera flight, not the framing: the mountain must fit.
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await search('Le Morne Brabant');assert.equal(Math.round((await state()).view),150);
 await send('Emulation.setEmulatedMedia',{features:[]});
 await search('7 colors');await until(s=>s.scenery.includes('w133131985'),'Return to the dunes');
 await ev("document.querySelector('[data-layer=nature]').click()");await sleep(250);
 assert.equal((await state()).sceneryVisible,false);
 await ev("document.querySelector('[data-layer=nature]').click()");await sleep(250);
 assert.equal((await state()).sceneryVisible,true);
 await ev("document.getElementById('overview').click()");await sleep(1500);assert.equal((await state()).scenery.length,0);
 assert.deepEqual(errs,[]);console.log('Scenery search, load, overview disposal, no JS exceptions PASS');
}finally{
 ws.close();await fetch(debuggerURL+'/json/close/'+tab.id).catch(()=>{});
}
