// Characterisation check for the classic page (classic.html). It drives every
// control and records what the page shows after each step: the dev-only
// window.__world state (camera, target, zoom, coverage, mode, buildings, draw
// calls), the DOM (status, panels, pins, palette and ARIA state) and the
// computed style of a few page elements. The record
// is compared with classic.golden.json; run with --update to rewrite it.
// External requests are intercepted: first every one fails (the offline path),
// then OSM raster tiles, Terrarium DEM tiles and Overpass are answered with
// fixtures generated here (the live path), so both run the same way every time. Reduced motion is emulated so camera damping adds no inertia.
// Starts its own Vite dev server; needs a Chrome with a debugging port
// (CHROME_DEBUG_URL, default http://127.0.0.1:9239). SCREENSHOT_DIR, if set,
// receives one PNG per step.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {deflateSync,crc32} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const here=dirname(fileURLToPath(import.meta.url)),repo=dirname(dirname(here));
const golden=join(here,'classic.golden.json'),update=process.argv.includes('--update');
const debug=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9239';
const port=Number(process.env.CLASSIC_TEST_PORT||5176),shots=process.env.SCREENSHOT_DIR;
let server,tab,ws,id=0,network='fail';
// Minimal RGBA PNG encoder for the fixture tiles.
function png(size,pixel){
 const chunk=(type,data)=>{const b=Buffer.alloc(12+data.length),t=Buffer.from(type);b.writeUInt32BE(data.length,0);
  t.copy(b,4);data.copy(b,8);b.writeUInt32BE(crc32(Buffer.concat([t,data])),8+data.length);return b;};
 const raw=Buffer.alloc(size*(size*4+1));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)Buffer.from(pixel(x,y)).copy(raw,y*(size*4+1)+1+x*4);
 const head=Buffer.alloc(13);head.writeUInt32BE(size,0);head.writeUInt32BE(size,4);head.set([8,6,0,0,0],8);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const rasterTile=png(256,(x,y)=>((x>>5)+(y>>5))%2?[214,206,180,255]:[170,200,150,255]).toString('base64');
// Terrarium encoding: metres = r*256 + g + b/256 - 32768; a 40-250 m slope.
const demTile=png(256,(x,y)=>{const v=32768+40+x*.5+y*.32;return [Math.floor(v/256),Math.floor(v)%256,Math.round(v%1*255),255];}).toString('base64');
// Overpass answer: the bundled Grand Baie buildings moved onto Le Morne.
const grandBaie=JSON.parse(await readFile(join(repo,'public/data/grandBaie.json'),'utf8'));
const [south,west,north,east]=grandBaie.bounds,shift={lat:-20.4516-(south+north)/2,lon:57.3221-(west+east)/2};
const moved=p=>({...p,lat:p.lat+shift.lat,lon:p.lon+shift.lon});
const overpass=Buffer.from(JSON.stringify({elements:grandBaie.elements.filter(e=>e.tags?.building)
 .map(e=>e.geometry?{...e,geometry:e.geometry.map(moved)}:moved(e))})).toString('base64');
const answer=url=>network==='fail'?null:url.startsWith('https://tile.openstreetmap.org/')?['image/png',rasterTile]:
 url.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/')?['image/png',demTile]:
 url.startsWith('https://overpass-api.de/')?['application/json',overpass]:null;
const pending=new Map(),errors=[],record=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const send=(method,params={})=>new Promise((resolve,reject)=>{
 const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout: '+method));},30000);
 pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));
});
const ev=async expression=>{
 const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
 if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value;
};
const wait=async(expression,label,tries=300)=>{
 for(let i=0;i<tries;i++){if(await ev(expression))return;await sleep(100);}
 throw Error('Timed out: '+label);
};
// Rendering settles a few frames after the last change.
const frames=n=>ev(`new Promise(r=>{let i=${n};const f=()=>--i?requestAnimationFrame(f):r(true);requestAnimationFrame(f);})`);
const settled=async label=>{
 await wait("!document.querySelector('#status').textContent.includes('…')",label);
 await frames(6);
};
const round=v=>typeof v==='number'?Number(v.toPrecision(9)):Array.isArray(v)?v.map(round):
 v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,round(x)])):v;
const snapshot=`(()=>{const q=s=>document.querySelector(s),pressed=s=>[...document.querySelectorAll(s)]
 .filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.palette||b.dataset.destination);
 const canvas=q('#app canvas');return {world:window.__world.state,
 status:q('#status').textContent,place:q('#placeName').textContent,chip:q('#locationChip').textContent,
 description:q('#placeDescription').textContent,destination:q('#destination').value,go:q('#go').disabled,
 relief:{disabled:q('#relief').disabled,text:q('#reliefText').textContent},height:q('#heightText').textContent,
 surface:q('#surfaceText').textContent,retry:q('#retry').hidden,nearest:q('#exploreNearest').hidden,
 scene:canvas.dataset.scene,buildingsData:canvas.dataset.buildings,palettes:pressed('[data-palette]'),
 destinations:pressed('[data-destination]'),accent:document.documentElement.style.getPropertyValue('--accent'),
 night:document.body.classList.contains('night'),
 legend:['#legendWater','#legendPark','#legendRoad'].map(s=>q(s).style.background),
 panels:['layers','help'].map(n=>[q('#'+n+'Panel').hidden,q('#'+n+'Toggle').getAttribute('aria-expanded')]),
 focus:document.activeElement?.id||document.activeElement?.tagName,tilt:q('#tilt').getAttribute('aria-pressed'),
 markersHidden:q('#markersLayer').hidden,popover:[q('#placePopover').hidden,q('#placePopover').textContent],
 style:['#status','#layersPanel','#placeName','#zoomIn','#markersLayer'].map(sel=>{const c=getComputedStyle(q(sel));
  return [c.position,c.display,c.fontSize,c.fontFamily,c.color,c.backgroundColor,c.borderRadius,c.top,c.left,c.zIndex];}),
 pins:[...q('#markersLayer').children].map(b=>[b.className,b.getAttribute('aria-label'),b.hidden,b.hidden?'':b.style.transform])};})()`;
async function step(name){
 record.push({step:name,...round(await ev(snapshot))});
 if(shots){const {data}=await send('Page.captureScreenshot',{format:'png'});
  await writeFile(join(shots,`classic-${String(record.length).padStart(2,'0')}-${name}.png`),Buffer.from(data,'base64'));}
}
const click=async selector=>{if(!await ev(`!!document.querySelector(${JSON.stringify(selector)})`))throw Error('Missing '+selector);
 await ev(`document.querySelector(${JSON.stringify(selector)}).click()`);};
const input=(selector,value,type='input')=>ev(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});
 if(e.type==='checkbox')e.checked=${JSON.stringify(value)};else e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('${type}'));})()`);
const key=k=>ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)}}))`);
const mouse=async(type,x,y,clickCount=1)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount});
try{
 if(shots)await mkdir(shots,{recursive:true});
 server=await createServer({configFile:join(repo,'vite.config.js'),root:repo,logLevel:'warn',
  server:{host:'127.0.0.1',port,strictPort:true}});
 await server.listen();
 const url=`http://127.0.0.1:${port}${server.config.base}classic.html`;
 tab=await(await fetch(debug+'/json/new?about:blank',{method:'PUT'})).json();
 ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 ws.onmessage=({data})=>{
  const m=JSON.parse(data);
  if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}
  if(m.method==='Fetch.requestPaused'){
   const reply=answer(m.params.request.url),requestId=m.params.requestId;
   void(reply?send('Fetch.fulfillRequest',{requestId,responseCode:200,body:reply[1],responseHeaders:[
    {name:'Content-Type',value:reply[0]},{name:'Access-Control-Allow-Origin',value:'*'}]}):
    send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'})).catch(()=>{});
  }
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
 };
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
 await send('Fetch.enable',{patterns:[{urlPattern:'https://*'}]});
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url});
 await wait("window.__world&&document.querySelector('#app canvas')",'classic start');await settled('start');
 await step('start');
 for(const palette of await ev("[...document.querySelectorAll('[data-palette]')].map(b=>b.dataset.palette)")){
  await click(`[data-palette="${palette}"]`);await frames(3);await step('palette-'+palette);
 }
 await click('[data-palette="island"]');
 await click('#wholeIsland');await settled('island');await step('island');
 // Town pins on the island overview open the town.
 await click('#markersLayer .townPin');await settled('town pin');await step('town-pin');
 await click('[data-destination="portLouis"]');await settled('Port Louis');await step('port-louis');
 const pins=await ev("document.querySelectorAll('#markersLayer .placePin:not([hidden])').length");
 if(pins){await click('#markersLayer .placePin:not([hidden])');await step('place-popover');await key('Escape');}
 await input('#height','4');await frames(3);await step('height');
 await input('#relief','2');await frames(3);await step('relief-flat');
 await input('#surfaceDetail','60');await frames(3);await step('surface');
 await input('#buildings',false,'change');await frames(3);await step('buildings-off');
 await input('#buildings',true,'change');await frames(3);await step('buildings-on');
 await input('#shadows',false,'change');await frames(3);await step('shadows-off');
 await input('#shadows',true,'change');await frames(3);
 await input('#markers',false,'change');await frames(3);await step('markers-off');
 await input('#markers',true,'change');await frames(3);
 for(const control of ['zoomIn','zoomOut','rotate','tilt','tilt','reset']){await click('#'+control);await frames(3);await step(control);}
 await click('#layersToggle');await step('layers-open');
 await click('#helpToggle');await step('help-open');
 await key('Escape');await step('escape');
 await click('#layersToggle');await click('#layersClose');await step('layers-close');
 await click('[data-palette="midnight"]');await input('#surfaceDetail','30');await frames(3);await step('midnight-surface');
 await click('[data-palette="island"]');
 for(const town of ['grandBaie','mahebourg','tamarin']){await click(`[data-destination="${town}"]`);await settled(town);await step(town);}
 // Zooming out past the minimum from a town returns to the island.
 for(let i=0;i<8&&await ev("window.__world.state.current")!=='Mauritius';i++){await click('#zoomOut');await frames(2);}
 await settled('zoom out to island');await step('zoom-out-island');
 for(let i=0;i<8&&await ev("window.__world.state.current")==='Mauritius';i++){await click('#zoomIn');await frames(2);}
 await settled('zoom in to town');await step('zoom-in-town');
 await click('#wholeIsland');await settled('whole island');
 await click('#exploreNearest');await settled('explore nearest');await step('explore-nearest');
 await click('#brandHome');await settled('brand home');await step('brand-home');
 // Live (non-bundled) places: tiles, DEM and Overpass are blocked.
 await input('#destination','flicEnFlac','change');await settled('Flic en Flac');
 await wait("document.querySelector('#status').textContent.includes('Live buildings unavailable')||!document.querySelector('#retry').hidden",'live failure');
 await frames(6);await step('live-town');
 await click('#retry');await settled('retry');await frames(6);await step('retry');
 await input('#relief','1.5');await frames(3);await step('relief-live');
 await input('#destination','rodrigues','change');await settled('Rodrigues');await frames(6);await step('live-overview');
 await click('#go');await settled('go');await step('go');
 // The live path with answered tiles, elevation and buildings.
 network='serve';
 await input('#destination','leMorne','change');await settled('Le Morne');
 await wait("document.querySelector('#status').textContent.includes('real footprints')",'live buildings');
 await frames(6);await step('live-served');
 await input('#relief','2.5');await frames(3);await step('live-relief');
 await input('#height','1.5');await frames(3);await step('live-height');
 await input('#shadows',false,'change');await frames(3);await step('live-shadows-off');
 await input('#shadows',true,'change');await frames(3);await step('live-shadows-on');
 await input('#buildings',false,'change');await frames(3);await step('live-buildings-off');
 await input('#buildings',true,'change');await frames(3);await step('live-buildings-on');
 await input('#surfaceDetail','80');await click('[data-palette="sunset"]');await frames(3);await step('live-palette');
 await click('[data-palette="island"]');
 await click('#center');await settled('live centre');await wait("document.querySelector('#status').textContent.includes('real footprints')",'live centre buildings');
 await frames(6);await step('live-centre');
 await input('#destination','rodrigues','change');await settled('Rodrigues served');await frames(6);await step('live-overview-served');
 await input('#relief','1');await input('#height','2.5');network='fail';
 await click('[data-destination="tamarin"]');await settled('Tamarin again');
 await click('#center');await settled('centre');await frames(6);await step('centre');
 await click('[data-destination="tamarin"]');await settled('Tamarin');
 await mouse('mouseMoved',700,500);await mouse('mousePressed',700,500,1);await mouse('mouseReleased',700,500,1);
 await mouse('mousePressed',700,500,2);await mouse('mouseReleased',700,500,2);
 await settled('double-click');await frames(6);await step('double-click');
 await click('#wholeIsland');await settled('island again');
 await send('Emulation.setDeviceMetricsOverride',{width:420,height:860,deviceScaleFactor:1,mobile:false});
 await ev("window.dispatchEvent(new Event('resize'))");await frames(6);await step('resize');
 assert.deepEqual(errors,[],'No uncaught page errors');
 if(update){await writeFile(golden,JSON.stringify(record,null,1)+'\n');console.log(`Classic golden written: ${record.length} steps`);}
 else{
  const expected=JSON.parse(await readFile(golden,'utf8'));
  assert.equal(record.length,expected.length,'Same number of steps');
  for(const [i,actual] of record.entries())assert.deepEqual(actual,expected[i],`Step ${i+1} (${actual.step}) matches the recorded classic page`);
  console.log(`Classic browser PASS: ${record.length} steps match the recorded page state`);
 }
}finally{
 ws?.close();if(tab)await fetch(`${debug}/json/close/${tab.id}`).catch(()=>{});await server?.close();
}
