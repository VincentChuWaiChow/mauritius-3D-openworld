// Compare rendered browser frames, not just the scene graph. Run once per renderer.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {project} from '../../src/explorer/core/geo.js';
const debug=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238';
const app=process.env.APP_URL||'http://127.0.0.1:4173/mauritius-3D-openworld/';
const output=process.env.SCREENSHOT_DIR;
const sw=process.env.CAR_RENDERER==='software';
const tab=await(await fetch(debug+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let id=0;
const inflight=new Map(),tileRequests=[];
ws.onmessage=({data})=>{
 const m=JSON.parse(data),call=inflight.get(m.id);
 if(m.method==='Network.requestWillBeSent'&&/\/explorer\/tiles\/[-\d]+_[-\d]+\.json$/.test(new URL(m.params.request.url).pathname))tileRequests.push(m.params.request.url);
 if(call){inflight.delete(m.id);clearTimeout(call.timer);m.error?call.reject(Error(JSON.stringify(m.error))):call.resolve(m.result);}
};
const send=(method,params={})=>new Promise((resolve,reject)=>{
 const key=++id,timer=setTimeout(()=>{inflight.delete(key);reject(Error('CDP timeout: '+method));},30000);
 inflight.set(key,{timer,resolve,reject});ws.send(JSON.stringify({id:key,method,params}));
});
const ev=async expression=>{
 const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));
 return r.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expr=>{
 for(let i=0;i<80;i++){if(await ev(expr))return; await sleep(150);}
 throw Error('Timed out: '+expr);
};
async function capture(){
 return (await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data;
}
const setCars=enabled=>ev(`(()=>{const e=document.querySelector('[data-layer=traffic]');if(e.checked!==${enabled})e.click()})()`);
const towns=['port-louis','grand-baie','mahebourg','tamarin'];
// Exact geographic regression poses, injected only into the local search response.
const localPoses=[
 {id:'car-test-start',name:'Local car pan start',kind:'village',center:[57.3725,-20.2775]},
 {id:'car-test-end',name:'Local car pan end',kind:'village',center:[57.36799814224466,-20.279758197090725]},
];
async function checkRenderedCars(name,width,height){
 await setCars(false);await sleep(350);
 const off=await capture();await sleep(160);const still=await capture();
 await setCars(true);await sleep(220);const first=await capture();
 await sleep(680);const second=await capture();
 const result=await ev(`(async()=>{
  const screens=${JSON.stringify([off,still,first,second])};
  const pixels=await Promise.all(screens.map(async encoded=>{
   const image=new Image();image.src='data:image/png;base64,'+encoded;await image.decode();
   const c=new OffscreenCanvas(image.width,image.height),g=c.getContext('2d');g.drawImage(image,0,0);
   return g.getImageData(0,0,c.width,c.height).data;
  }));
  function mask(a,b){const result=new Set();for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>24)result.add(i>>2);return result;}
  const [base,unchanged,a,b]=pixels,ma=mask(base,a),mb=mask(base,b);
  let moved=0;for(const p of ma)if(!mb.has(p))moved++;for(const p of mb)if(!ma.has(p))moved++;
  return {noise:mask(base,unchanged).size,first:ma.size,second:mb.size,moved,view:__MU_TEST__().view,target:__MU_TEST__().target,total:__MU_TEST__().simulatedCars.total};
 })()`);
 console.log(sw?'canvas2d':'webgl',width,name,JSON.stringify(result));
 const scene=(sw?'Canvas2D':'WebGL')+' '+width+'x'+height+' '+name;
 assert.equal(result.noise,0,scene+': the view must be stationary with cars disabled');
 assert.ok(Math.min(result.first,result.second)>=24,scene+': cars must contribute visible pixels in both frames');
 assert.ok(result.moved>=36,scene+': moving cars must change the pixels they occupy');
 if(output)for(const [frame,shot] of [['off',off],['first',first],['second',second]])
  await writeFile(output+'/'+(sw?'canvas2d':'webgl')+'-'+width+'-'+name+'-'+frame+'.png',Buffer.from(shot,'base64'));
}
async function chooseLocalPose(pose){
 await ev(`(()=>{const q=document.querySelector('#place-query');q.value=${JSON.stringify(pose.name)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
 const match=`[...document.querySelectorAll('#place-results button')].find(e=>e.querySelector('strong')?.textContent===${JSON.stringify(pose.name)})`;
 await wait(`!!(${match})`);await ev(`(${match}).click()`);
 const point=project(pose.center);
 // Choosing a place clears roamKey; trackDetail sets it together with the street
 // request, so roamKey without streetPending means this pose's tiles are loaded
 // (a failed load clears roamKey again). SwiftShader can take over a second.
 await wait(`(()=>{const s=__MU_TEST__();return s.roamKey&&!s.streetPending&&!s.dem&&Math.hypot(s.target[0]-(${point.x}),s.target[2]-(${point.z}))<.001})()`);
 await sleep(1100); // settle time from before streetPending existed
}

try{
 if(output)await mkdir(output,{recursive:true});
 await send('Page.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 await send('Network.setBlockedURLs',{urls:['https://*']});
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`
  const fetchLocal=fetch;
  window.fetch=async(input,options)=>{
   const url=new URL(input instanceof Request?input.url:input,location.href);
   if(url.origin!==location.origin)return new Response(null,{status:503});
   const response=await fetchLocal(input,options);
   if(response.ok&&url.pathname.endsWith('/explorer/places.json')){
    const data=await response.json();data.places.push(...${JSON.stringify(localPoses)});
    return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
   }
   return response;
  };
  ${sw?`const getContext=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,...rest){return /webgl/i.test(type)?null:getContext.call(this,type,...rest)};`:''}
 `});
 for(const [width,height] of [[1440,900],[375,812]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:app});
  await wait("!!window.__MU_TEST__?.().region && document.querySelector('#loading').hidden");
  const cases=towns.map(town=>({town,district:false}));
  if(width<600)cases.push({town:'port-louis',district:true});
  for(const {town,district} of cases){
   if(town!=='port-louis'||district)await ev(`document.querySelector('[data-region=${town}]').click()`);
   await wait(`__MU_TEST__().simulatedCars.routeIds.includes('${town}-osrm')`);
   await sleep(1150);
   if(district){await ev("document.querySelector('#district-view').click()");await sleep(1150);}
   assert.equal(await ev('__MU_TEST__().software'),sw,'Selected renderer must actually be active');
   await checkRenderedCars(town+(district?'-district':''),width,height);
  }
 }
 // A fresh desktop scene makes this independent of earlier shortcuts and zooms.
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:app});
 await wait("!!window.__MU_TEST__?.().region && document.querySelector('#loading').hidden");
 await ev("(()=>{const e=document.querySelector('#terrain-enabled');if(e.checked)e.click()})()");
 await chooseLocalPose(localPoses[0]);
 const beforePan=await ev('__MU_TEST__()'),requestsBeforePan=tileRequests.length;
 assert.equal(beforePan.software,sw,'The local-pan case must use the selected renderer');
 assert.deepEqual(beforePan.simulatedCars.routeIds,[],'The local-pan fixture must not use a preset route');
 await chooseLocalPose(localPoses[1]);
 const afterPan=await ev('__MU_TEST__()');
 assert.equal(tileRequests.length,requestsBeforePan,'Subset-view panning must retain the loaded street tiles');
 assert.equal(afterPan.cachedTiles,beforePan.cachedTiles,'Subset-view panning must not refill the tile cache');
 assert.notDeepEqual(afterPan.target,beforePan.target,'The local-car selection must follow the changed camera target');
 assert.ok(afterPan.simulatedCars.total>0&&afterPan.simulatedCars.total<=14,'Subset-view panning retains the local-car budget');
 assert.deepEqual(afterPan.simulatedCars.routeIds,[],'The panned view must still exercise local rather than routed cars');
 console.log('local-pan streaming',JSON.stringify({before:beforePan.target,after:afterPan.target,view:afterPan.view,cachedTiles:afterPan.cachedTiles,tileRequests:requestsBeforePan}));
 await checkRenderedCars('flic-en-flac-local-pan',1440,900);

}finally{
 ws.close();await fetch(debug+'/json/close/'+tab.id).catch(()=>{});
}
