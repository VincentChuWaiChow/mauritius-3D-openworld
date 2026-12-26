// Requires a dedicated loopback CDP browser and the Vite development server.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const fixturePath=join(root,'tests/fixtures/visual-quality/port-louis.json');
const fixture=JSON.parse(await readFile(fixturePath,'utf8'));
const app=new URL(process.env.APP_URL||'http://127.0.0.1:5173/mauritius-3D-openworld/');
const debug=new URL(process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238');
for(const url of [app,debug])assert(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&!url.username&&!url.password,'Use credential-free loopback URLs only');
assert(app.pathname.endsWith('/'),'APP_URL must end with the application base-path slash');
const output=resolve(process.env.SCREENSHOT_DIR||join(root,'.workflow/ultracode/port-louis-pilot/captures',new Date().toISOString().replace(/[:.]/g,'-')));
await mkdir(dirname(output),{recursive:true});
await mkdir(output); // Never overwrite an accepted or partial baseline.
const report={version:1,status:'running',fixture:fixture.id,captures:[],servedAssets:[],blockedRequests:[],warnings:[],errors:[],failedRequests:[]};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const deadline=Date.now()+10*60_000;
let tab,ws,id=0;
const pending=new Map(),requests=new Map(),assetJobs=new Set();
const send=(method,params={})=>new Promise((resolve,reject)=>{
  const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout: '+method));},10_000);
  pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));
});
const ev=async expression=>{
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.text+': '+result.exceptionDetails.exception?.description);
  return result.result?.value;
};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(read,predicate){
  const until=Math.min(deadline,Date.now()+90_000);
  while(Date.now()<until){const value=await read();if(predicate(value))return value;await sleep(200);}
  throw Error('Visual fixture readiness timed out');
}
async function hashes(directory){
  const files=[];
  for(const entry of await readdir(join(root,directory),{withFileTypes:true})){
    const path=join(directory,entry.name);
    if(entry.isDirectory())files.push(...await hashes(path));
    else if(entry.isFile())files.push({path,sha256:hash(await readFile(join(root,path)))});
  }
  return files.sort((a,b)=>a.path.localeCompare(b.path));
}
const read=()=>ev('window.__MU_VISUAL__?.read()');
async function pose(poseId,theme){
  await ev(`window.__MU_VISUAL__.apply(${JSON.stringify(fixture)},${JSON.stringify(poseId)},${JSON.stringify(theme)})`);
  const state=await waitFor(read,s=>s?.ready);
  assert(state.buildingCount>0&&state.tileKeys.length>0,'Capture must contain completed street geometry');
  assert(state.cachedTiles<=48,'Existing decoded tile cache remains bounded');
  assert.equal(state.heightScale,1);assert.equal(state.motionTime,0);
  assert(Object.values(state.onlineLayers).every(value=>value===false));
  assert.equal(state.layers.traffic,false);
  assert.equal(state.pilotFallbackTiles??0,0,'Updated pilot data must not silently fall back in acceptance captures');
  await sleep(300);
  const settled=await read();assert(settled.ready,'Scene must remain ready');
  assert.deepEqual(settled.camera,state.camera,'Camera must settle before capture');
  const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  return {state:settled,png:Buffer.from(image.data,'base64')};
}
function sameCamera(a,b){
  for(const key of Object.keys(a)){
    const aa=Array.isArray(a[key])?a[key]:[a[key]],bb=Array.isArray(b[key])?b[key]:[b[key]];
    assert.equal(aa.length,bb.length);
    aa.forEach((n,i)=>assert(Math.abs(n-bb[i])<1e-8,'Restored camera differs: '+key));
  }
}

try{
  report.source={commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
    status:execFileSync('git',['status','--short','--','src','tests/fixtures/visual-quality','scripts/browser-checks/check-visual-fixture-browser.mjs'],{cwd:root,encoding:'utf8'}).trim(),
    files:await hashes('src/explorer'),fixtureSha256:hash(await readFile(fixturePath)),mode:'development'};
  for(const path of ['src/shared/webgl-renderer.js','index.html','vite.config.js','package-lock.json','scripts/browser-checks/check-visual-fixture-browser.mjs'])
    report.source.files.push({path,sha256:hash(await readFile(join(root,path)))});
  report.browser=await(await fetch(new URL('/json/version',debug),{signal:AbortSignal.timeout(10_000)})).json();
  delete report.browser.webSocketDebuggerUrl;
  tab=await(await fetch(new URL('/json/new?about:blank',debug),{method:'PUT',signal:AbortSignal.timeout(10_000)})).json();
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;setTimeout(()=>reject(Error('CDP connect timeout')),10_000).unref();});
  ws.onmessage=({data})=>{
    const m=JSON.parse(data),call=pending.get(m.id);
    if(call){clearTimeout(call.timer);pending.delete(m.id);m.error?call.reject(Error(JSON.stringify(m.error))):call.resolve(m.result);}
    if(m.method==='Runtime.exceptionThrown')report.errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')
      report.errors.push(m.params.args.map(arg=>arg.description??String(arg.value)).join(' '));
    if(m.method==='Network.requestWillBeSent'){
      // The page before the fixture may still load files while it is left. Their bodies are gone by then.
      const url=new URL(m.params.request.url),fixturePage=m.params.documentURL.includes('visual-fixture=');
      requests.set(m.params.requestId,{url,fixturePage,local:url.origin===app.origin});
    }
    if(m.method==='Network.responseReceived'){
      const request=requests.get(m.params.requestId);
      if(request)request.status=m.params.response.status;
    }
    if(m.method==='Network.responseReceived'&&m.params.response.status>=400&&requests.get(m.params.requestId)?.fixturePage){
      const failure={url:new URL(m.params.response.url).pathname,status:m.params.response.status};
      // Chrome requests this even though the app declares no favicon. Retain it
      // explicitly; it is not a missing scene asset or evidence of renderer failure.
      (failure.url==='/favicon.ico'&&failure.status===404?report.warnings:report.failedRequests).push(failure);
    }
    if(m.method==='Network.loadingFailed'){
      const request=requests.get(m.params.requestId);
      if(request?.local&&request.fixturePage){
        const failure={url:request.url.pathname,error:m.params.errorText};
        // The streamer deliberately cancels superseded tile reads. Final
        // capture coverage must still have verified successful responses below.
        (m.params.canceled&&/\/explorer\/(?:tiles|pilot\/port-louis\/tiles)\/[-\d]+_[-\d]+\.json$/.test(failure.url)?report.warnings:report.failedRequests).push(failure);
      }
    }
    if(m.method==='Network.loadingFinished'){
      const request=requests.get(m.params.requestId);
      if(request?.local&&request.fixturePage&&request.status===200){
        const job=(async()=>{
          const body=await send('Network.getResponseBody',{requestId:m.params.requestId});
          const bytes=Buffer.from(body.body,body.base64Encoded?'base64':'utf8');
          const asset={path:request.url.pathname,sha256:hash(bytes),bytes:bytes.length};
          const relative=request.url.pathname.slice(app.pathname.length);
          if(relative.startsWith('explorer/')){
            const local=await readFile(join(root,'public',relative));
            assert.equal(hash(local),asset.sha256,'Served visual data differs from checkout: '+relative);
            asset.checkoutVerified=true;
          }
          report.servedAssets.push(asset);
        })().catch(error=>report.errors.push(error.message));
        assetJobs.add(job);job.finally(()=>assetJobs.delete(job));
      }
    }
    if(m.method==='Fetch.requestPaused'){
      const url=new URL(m.params.request.url),local=url.origin===app.origin;
      if(!local)report.blockedRequests.push(url.origin+url.pathname);
      send(local?'Fetch.continueRequest':'Fetch.failRequest',{requestId:m.params.requestId,...(local?{}:{errorReason:'BlockedByClient'})}).catch(error=>report.errors.push(error.message));
    }
  };
  ws.onclose=()=>{for(const call of pending.values()){clearTimeout(call.timer);call.reject(Error('CDP socket closed'));}pending.clear();};
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
  await send('Network.setCacheDisabled',{cacheDisabled:true});
  await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await send('Page.navigate',{url:app.href});
  await waitFor(()=>ev('window.__MU_TEST__?.()?.region'),Boolean);
  assert.equal(await ev('typeof window.__MU_VISUAL__'),'undefined','Normal development page must not expose capture controls');
  app.searchParams.set('visual-fixture','1');
  await send('Page.navigate',{url:app.href});
  await waitFor(()=>ev('typeof window.__MU_VISUAL__'),value=>value==='object');
  report.environment=await ev(`(()=>{
    const canvas=document.querySelector('#world canvas'),gl=canvas.getContext('webgl2'),ext=gl?.getExtension('WEBGL_debug_renderer_info');
    return {userAgent:navigator.userAgent,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
      hardwareConcurrency:navigator.hardwareConcurrency,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
      webglRenderer:gl?(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)):null,
      webglVersion:gl?.getParameter(gl.VERSION)??null};
  })()`);
  let first;
  for(const theme of fixture.themes)for(const p of fixture.poses){
    const capture=await pose(p.id,theme),name=theme+'-'+p.id+'.png';
    await writeFile(join(output,name),capture.png);
    report.captures.push({file:name,sha256:hash(capture.png),state:capture.state});
    first??=capture;console.log('Captured',name,capture.state.buildingCount,'buildings',capture.state.tileKeys.length,'tiles');
  }
  const restored=await pose(fixture.poses[0].id,fixture.themes[0]);
  await writeFile(join(output,'replay.png'),restored.png);
  sameCamera(first.state.camera,restored.state.camera);
  assert.deepEqual(restored.state.lighting,first.state.lighting);
  assert.deepEqual(restored.state.tileKeys,first.state.tileKeys);
  assert.equal(restored.state.buildingCount,first.state.buildingCount);
  assert.equal(hash(restored.png),hash(first.png),'A→B→A must restore identical captured pixels on this browser');
  report.replay={camera:true,lighting:true,coverage:true,pixels:true};
  // Vite transforms executable modules. Compare its ?raw source views to this
  // checkout, and separately retain hashes of the actual browser response bodies.
  const sourceFiles=report.source.files.filter(file=>file.path.startsWith('src/'));
  const servedSources=await ev(`Promise.all(${JSON.stringify(sourceFiles.map(file=>file.path))}.map(async path=>({path,source:(await import(${JSON.stringify(app.pathname)}+path+'?raw')).default})))`);
  for(const file of servedSources)assert.equal(hash(Buffer.from(file.source)),sourceFiles.find(source=>source.path===file.path).sha256,'Dev server source differs from checkout: '+file.path);
  report.source.serverRootVerified=true;
  await sleep(100);
  while(assetJobs.size)await Promise.all([...assetJobs]);
  assert.deepEqual(report.errors,[],'No browser runtime errors');
  assert.deepEqual(report.failedRequests,[],'No local scene asset failures');
  for(const capture of report.captures)for(const key of capture.state.tileKeys)
    assert(report.servedAssets.some(asset=>asset.path===(capture.state.tilePaths?.[key]??app.pathname+'explorer/tiles/'+key+'.json')&&asset.checkoutVerified),'Missing verified response for captured tile '+key);
  report.servedAssets.sort((a,b)=>a.path.localeCompare(b.path));
  report.performance={status:'UNVERIFIED',note:'Static frozen views and draw/resource counters, not a continuous rendered-frame GPU or mobile benchmark. No FPS target is certified.'};
  report.status='passed';console.log('Visual fixture PASS; evidence:',output);
}catch(error){report.status='failed';report.error=error.message;throw error;}
finally{
  await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
  ws?.close();
  if(tab)await fetch(new URL('/json/close/'+tab.id,debug),{signal:AbortSignal.timeout(3000)}).catch(()=>{});
}
