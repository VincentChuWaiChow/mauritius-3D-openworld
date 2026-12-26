// Local, provider-blocked regression checks for the Impeccable review findings.
// Start the production preview and a dedicated localhost Chrome CDP session first.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

const debug=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9240';
const app=process.env.APP_URL||'http://127.0.0.1:4183/mauritius-3D-openworld/';
const output=process.env.SCREENSHOT_DIR||'/tmp/mauritius-impeccable-fixed';
const tab=await(await fetch(debug+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;
const pending=new Map(),errors=[],checks=[];
ws.onmessage=({data})=>{
 const m=JSON.parse(data);
 if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);
};
const send=(method,params={})=>new Promise((resolve,reject)=>{
 const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout: '+method));},25000);
 pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));
});
const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const wait=async expression=>{for(let i=0;i<160;i++){if(await ev(expression))return;await sleep(150);}throw Error('Timed out: '+expression);};
const key=async(name,code=name)=>{const value={key:name,code,windowsVirtualKeyCode:{Enter:13,Escape:27,Tab:9,w:87,r:82}[name]};await send('Input.dispatchKeyEvent',{type:'keyDown',...value,...(name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',...value});};
const click=selector=>ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
const focus=selector=>ev(`document.querySelector(${JSON.stringify(selector)}).focus()`);
const query=async text=>{await ev(`(()=>{const e=document.querySelector('#place-query');e.value=${JSON.stringify(text)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);};
const shot=async name=>{await ev('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');const r=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${output}/${name}.png`,Buffer.from(r.data,'base64'));};
const moved=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
async function ready(){
 await wait('window.__MU_TEST__?.().buildingHits>0 && document.querySelector("#loading").hidden');
 // Tile completion can precede the end of a camera transition. Opening an
 // on-demand selector during that transition correctly invalidates its list.
 let previous='',stable=0;
 for(let i=0;i<120;i++){
  const state=await ev('(()=>{const s=window.__MU_TEST__();return {target:s.target,view:s.view,zoom:s.zoom,key:s.roamKey,tiles:s.cachedTiles,buildings:s.buildingHits,pending:s.streetPending}})()');
  const signature=JSON.stringify(state);stable=!state.pending&&signature===previous?stable+1:0;
  if(stable>=4)return;previous=signature;await sleep(200);
 }
 throw Error('Map did not settle before feature inspection');
}
try{
 await mkdir(output,{recursive:true});
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
 await send('Network.setBlockedURLs',{urls:['https://*']});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`const f=window.fetch.bind(window);window.fetch=(input,options)=>new URL(input instanceof Request?input.url:input,location.href).origin===location.origin?f(input,options):Promise.resolve(new Response(null,{status:503}));`});
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:app});await ready();

 await focus('#layers-button');
 const before=await ev('window.__MU_TEST__().target');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW',windowsVirtualKeyCode:87});await sleep(400);
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW',windowsVirtualKeyCode:87});
 assert.ok(moved(before,await ev('window.__MU_TEST__().target'))<.01,'W on a toolbar button must not pan the map');
 await key('Tab');await focus('#world canvas');
 assert.notEqual(await ev('getComputedStyle(document.querySelector("#world canvas")).outlineStyle'),'none','Focused map has a visible outline');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW',windowsVirtualKeyCode:87});await sleep(250);
 await focus('#layers-button');const afterBlur=await ev('window.__MU_TEST__().target');await sleep(250);
 assert.ok(moved(afterBlur,await ev('window.__MU_TEST__().target'))<.01,'Map focus loss clears held movement');
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW',windowsVirtualKeyCode:87});
 checks.push('map-only keyboard shortcuts, focus indicator and held-key cleanup');

 await click('#rotate');assert.equal(await ev('document.querySelector("#rotate").getAttribute("aria-pressed")'),'true');
 await key('Escape');assert.equal(await ev('document.querySelector("#rotate").getAttribute("aria-pressed")'),'false');
 assert.equal(await ev('document.querySelector("#rotate").classList.contains("active")'),false);
 checks.push('Escape synchronizes rotation state');

 await query('Royal Palm Street');await wait('[...document.querySelectorAll("#place-results button")].some(e=>e.dataset.resultType==="road")');
 await ev('[...document.querySelectorAll("#place-results button")].find(e=>e.dataset.resultType==="road").click()');
 await wait('window.__MU_TEST__().roadSelection?.ready');
 const selected=await ev('window.__MU_TEST__().roadSelection.id');
 await click('#layers-button');await focus('#place-query');await key('Escape');
 assert.equal(await ev('document.querySelector("#layers-panel").hidden'),true);
 assert.equal(await ev('window.__MU_TEST__().roadSelection.id'),selected,'Closing settings preserves selected road');
 await click('#help');await key('Escape');await wait('!document.querySelector("#about").open');
 assert.equal(await ev('window.__MU_TEST__().roadSelection.id'),selected,'Native About dismissal preserves selected road');
 checks.push('layered Escape preserves underlying selection');

 await click('#clear-road');await click('.destination[data-region="port-louis"]');await ready();
 await focus('#visible-buildings summary');await key('Enter');
 assert.equal(await ev('document.querySelector("#visible-buildings").open'),true,'Enter activates the native summary disclosure');
 await wait('document.querySelectorAll("#visible-buildings-list button").length>0');
 assert.ok(await ev('document.querySelectorAll("#visible-buildings-list button").length<=50'),'Building list is bounded');
 await focus('#visible-buildings-list button');await key('Enter');
 await wait('!document.querySelector("#detail").hidden');
 assert.match(await ev('document.querySelector("#building-description").textContent'),/Footprint mapped/);
 await shot('desktop-building-keyboard');
 checks.push('keyboard selection opens real mapped building details');
 await click('#close-detail');

 await query('Royal Flo Residence');await wait('[...document.querySelectorAll("#place-results button")].some(e=>e.dataset.resultType==="place")');
 await ev('[...document.querySelectorAll("#place-results button")].find(e=>e.dataset.resultType==="place").click()');
 await wait('document.querySelector("#place-locator") && !document.querySelector("#place-locator").hidden');
 assert.match(await ev('document.querySelector("#place-locator").textContent'),/Royal Flo Residence/);
 await shot('desktop-place-locator');
 checks.push('named place has a visible point locator');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:664,deviceScaleFactor:1,mobile:true});
 await wait('(()=>{const box=name=>document.querySelector(name).getBoundingClientRect(),pin=box("#place-locator");return pin.top>=box("header").bottom&&pin.bottom<=box(".region-card").top})()');
 assert.equal(await ev('getComputedStyle(document.querySelector("footer")).display'),'none','The town dock makes way for a selected place');
 await shot('390x664-place');
 checks.push('on a phone it stands between the search bar and its card');
 // One thing at a time lies there, and what was called for last: the settings, a building, results of a search, a place.
 // The card of the place keeps its room under all of them, so the view stays where it is free.
 const stands=()=>ev('[".region-card","#place-locator"].map(name=>{const {x,y,width,height}=document.querySelector(name).getBoundingClientRect();return [x,y,width,height].map(Math.round);})');
 const [card,pinned]=await stands();
 const only=async shown=>{
  assert.deepEqual(await ev('["#layers-panel","#detail","#place-results",".region-card"].filter(name=>{const lying=document.querySelector(name);return lying.offsetHeight&&getComputedStyle(lying).visibility==="visible";})'),[shown]);
  assert.deepEqual((await stands())[0],card,'Room for the card of the place under '+shown);
 };
 await click('#layers-button');await only('#layers-panel');await click('#reset');await ready();
 const [,back]=await stands();assert.ok(back.every((n,i)=>Math.abs(n-pinned[i])<=2),'Reset brings the place back to where it stood, also with the settings open: '+JSON.stringify({pinned,back}));
 await ev('new Promise(filled=>{const list=document.querySelector("#visible-buildings");list.addEventListener("toggle",filled,{once:true});list.open=true;})');
 await click('#visible-buildings-list button');await only('#detail');
 const search=async()=>{await query('Royal Flo Residence');await wait('document.querySelectorAll("#place-results button").length>0');await only('#place-results');};
 await click('#layers-button');await search();await click('#layers-button');await only('#layers-panel');
 await search();await click('#dismiss-search');await click('#place-query');await wait('document.querySelectorAll("#place-results button").length>0');await only('#place-results'); // A tap into the field brings them back.
 // A window with both open that shrinks to a phone's keeps the search. The settings would stay open out of sight.
 await click('#dismiss-search');await send('Emulation.setDeviceMetricsOverride',{width:1180,height:820,deviceScaleFactor:1,mobile:true});await click('#layers-button');await click('#place-query');
 await wait('document.querySelectorAll("#place-results button").length>0&&document.querySelector("#layers-panel").offsetHeight>0');await send('Emulation.setDeviceMetricsOverride',{width:390,height:664,deviceScaleFactor:1,mobile:true});
 await wait('document.querySelector("#layers-panel").hidden');await only('#place-results');
 await click('#place-results button');await only('.region-card');
 checks.push('settings, search, building and place take turns there');
 // One finger moves the map by as much as it moves itself; two zoom, and are no tap on what lies under them.
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
 const gesture=async(from,to)=>{
  const at=share=>from.map(([x,y],id)=>({x:x+(to[id][0]-x)*share,y:y+(to[id][1]-y)*share,id})),before=await ev('window.__MU_TEST__()');
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:at(0)});
  for(let i=1;i<=6;i++)await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:at(i/6)});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(300);
  const after=await ev('window.__MU_TEST__()');return {moved:moved(before.target,after.target)/before.view*664,zoom:before.view/after.view};
 };
 const drag=await gesture([[260,200]],[[140,200]]);
 assert.ok(Math.abs(drag.moved-120)<3&&Math.abs(drag.zoom-1)<.001,'One finger drags the map along: '+JSON.stringify(drag));
 const pinch=await gesture([[150,200],[200,200]],[[125,200],[225,200]]);
 assert.ok(Math.abs(pinch.zoom-2)<.02&&await ev('document.querySelector("#detail").hidden'),'Two fingers zoom: '+JSON.stringify(pinch));
 // With both of them on a menu the whole page would grow, and the map gives no way back. One still scrolls the menu.
 await click('#layers-button');const [left,middle]=await ev('(()=>{const {x,y,height}=document.querySelector("#layers-panel").getBoundingClientRect();return [x+6,y+height/2]})()');
 await gesture([[150,middle],[200,middle]],[[100,middle],[250,middle]]);assert.equal(await ev('visualViewport.scale'),1,'Two fingers on a menu leave the page as it is');
 await gesture([[left,middle+40]],[[left,middle-60]]);assert.ok(await ev('document.querySelector("#layers-panel").scrollTop')>20,'One finger scrolls the settings');
 await click('#close-layers');
 // The card of a building opens under the finger. A click of the same tap would press a button in it.
 await click('[data-region=port-louis]');await sleep(1500);await ev('window.clicks=0;addEventListener("click",()=>window.clicks++,true)');
 await gesture([[145,540]],[[145,540]]);assert.deepEqual(await ev('[!document.querySelector("#detail").hidden,window.clicks]'),[true,0],'A tap on a building opens its card and presses nothing in it');
 await click('#close-detail');
 await ev('document.querySelector("#overview").click()');await sleep(1200);
 const pin=await ev('(()=>{for(const pin of document.querySelectorAll(".pin")){const {left,top,width,height}=pin.getBoundingClientRect(),at=[left+width/2,top+height/2];if(pin.contains(document.elementFromPoint(...at)))return at;}})()');
 const carried=await gesture([pin],[[pin[0]+60,pin[1]]]);
 assert.ok(Math.abs(carried.moved-60)<3&&await ev('window.__MU_TEST__().overview'),'A drag may start on a pin, and is no tap on it: '+JSON.stringify(carried));
 pin[0]+=60;await gesture([pin],[pin]);assert.ok(!await ev('window.__MU_TEST__().overview'),'A tap on the pin goes to its town');
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 checks.push('one finger moves the map, from a pin, too; two zoom it, and never the page');

 for(const [width,height] of [[390,844],[320,568],[960,540]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  await query('zzzzzzzzz');await wait('document.querySelector("#search-status").textContent.includes("No mapped match")');
  await query('');
  assert.equal(await ev('document.body.classList.contains("search-active")'),false,'Cleared search restores exploration');
  assert.notEqual(await ev('getComputedStyle(document.querySelector("footer")).display'),'none');
  assert.ok(await ev('document.documentElement.scrollWidth<=innerWidth'),'No page overflow');
  assert.ok(await ev('document.querySelector(".explore-rail").getBoundingClientRect().bottom<=document.querySelector("footer").getBoundingClientRect().top'),'Search rail must not overlap the town dock');
  await shot(`${width}x${height}-map`);
  await click('#layers-button');
  const layout=await ev('(()=>{const r=document.querySelector("#layers-panel").getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,overflow:document.querySelector("#layers-panel").scrollWidth>document.querySelector("#layers-panel").clientWidth}})()');
  assert.equal(layout.overflow,false,'Settings has no horizontal overflow');
  assert.ok(layout.top>=0&&layout.bottom<=height+1,'Settings stays inside viewport');
  if(width<600)assert.ok(layout.height<=height*.56,'Mobile settings leaves an actual map preview');
  await shot(`${width}x${height}-settings`);
  await key('Escape');
 }
 checks.push('search-clear recovery, responsive preview sheet and overflow at three viewports');
 assert.deepEqual(errors,[],'No runtime exceptions');
 await writeFile(`${output}/report.json`,JSON.stringify({checks,errors,app,renderer:await ev('window.__MU_TEST__().software?"software canvas":"WebGL"'),limits:['headless Chromium','external services blocked','not a screen-reader or physical-device certification']},null,2));
 console.log('Impeccable browser PASS: '+checks.join('; '));
 console.log('Evidence: '+output);
}catch(error){
 await shot('failure').catch(()=>{});
 const state=await ev('({map:window.__MU_TEST__?.(),selector:document.querySelector("#visible-buildings")?.outerHTML,focus:document.activeElement?.outerHTML})').catch(()=>null);
 await writeFile(`${output}/failure.json`,JSON.stringify({checks,error:String(error),state,errors},null,2));
 throw error;
}finally{
 ws.close();await fetch(debug+'/json/close/'+tab.id);
}
