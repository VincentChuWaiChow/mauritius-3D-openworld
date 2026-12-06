// The flat map page draws the OSM island, its roads and town labels, zooms about
// the cursor and pinch-zooms about two fingers; the painted layer lines up with it.
// Town labels never overlap; on a phone the card folds and no label ends up under it
// or off the screen, also after turning it on its side; labels hidden for space appear
// when zoomed in.
// With SCREENSHOT_DIR set it also saves the whole-island frames.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const debug=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238';
const app=(process.env.APP_URL||'http://127.0.0.1:4173/mauritius-3D-openworld/')+'map.html';
const output=process.env.SCREENSHOT_DIR;
const tab=await(await fetch(debug+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let id=0;const pending=new Map(),errors=[];
ws.onmessage=({data})=>{
 const m=JSON.parse(data);
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
 if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value??a.description).join(' '));
 const call=pending.get(m.id);if(call){pending.delete(m.id);m.error?call.reject(Error(JSON.stringify(m.error))):call.resolve(m.result);}
};
ws.onclose=()=>{if(pending.size){console.error('CDP socket closed with '+pending.size+' call(s) pending');process.exit(1);}};
const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expr=>{for(let i=0;i<100;i++){if(await ev(expr))return;await sleep(150);}throw Error('Timed out: '+expr);};
// A label's map point is its translate() (set even while hidden); CSS margins offset the text.
// Every town dot's screen position, rounded to 0.1 px.
const dots=()=>ev("[...document.querySelectorAll('.town')].map(e=>e.style.transform.match(/[-\\d.]+/g).map(n=>Math.round(n*10)/10))");
const labelAt=name=>ev(`(()=>{const e=[...document.querySelectorAll('.town')].find(e=>e.textContent===${JSON.stringify(name)});const m=e&&e.style.transform.match(/translate\\(([-\\d.]+)px, *([-\\d.]+)px\\)/);return m?{x:+m[1],y:+m[2]}:null})()`);
// Names of visible labels whose boxes overlap another's (boxes may touch).
const overlaps=()=>ev(`(()=>{
 const t=[...document.querySelectorAll('.town')].filter(e=>!e.hidden).map(e=>[e.textContent,e.getBoundingClientRect()]),out=[];
 for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){const [a,b]=[t[i][1],t[j][1]];if(a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)out.push(t[i][0]+' / '+t[j][0]);}
 return out;
})()`);
// Share of pixels near each map colour, from a PNG screenshot decoded in the page.
const colours=shot=>ev(`(async()=>{
 const image=new Image();image.src='data:image/png;base64,${shot}';await image.decode();
 const c=new OffscreenCanvas(image.width,image.height),g=c.getContext('2d');g.drawImage(image,0,0);
 const d=g.getImageData(0,0,c.width,c.height).data,want={land:[214,228,173],ocean:[134,196,207],trunk:[184,71,31]},n={land:0,ocean:0,trunk:0};
 for(let i=0;i<d.length;i+=4)for(const k in want)if(Math.abs(d[i]-want[k][0])+Math.abs(d[i+1]-want[k][1])+Math.abs(d[i+2]-want[k][2])<30)n[k]++;
 for(const k in n)n[k]/=d.length/4;return n;
})()`);

try{
 await send('Runtime.enable');await send('Page.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:app});
 await wait("document.documentElement?.dataset.ready==='true'");await sleep(300);
 assert.equal(await ev("document.querySelector('canvas')?.width>0"),true,'the WebGL canvas is in the page');
 const shot=(await send('Page.captureScreenshot',{format:'png'})).data;
 const share=await colours(shot);
 console.log('whole island',JSON.stringify(share));
 assert.ok(share.land>.15&&share.land<.6,'the island fills a fair share of the frame');
 assert.ok(share.ocean>.2,'the ocean surrounds it');
 // Trunk roads are 2.5 px wide but short: about .1% of the frame.
 assert.ok(share.trunk>.0004,'trunk roads are drawn');
 const visible=await ev("[...document.querySelectorAll('.town')].filter(e=>!e.hidden).length");
 assert.ok(visible>=15,'city and town labels are on screen: '+visible);
 assert.deepEqual(await overlaps(),[],'no two town labels overlap');
 const before=await labelAt('Port Louis'),moka=await labelAt('Moka');
 assert.ok(await ev("!![...document.querySelectorAll('.town')].find(e=>e.textContent==='Port Louis'&&!e.hidden)"),'Port Louis is labelled');
 if(output){await mkdir(output,{recursive:true});await writeFile(output+'/map-1440.png',Buffer.from(shot,'base64'));}
 // Zoom in at Port Louis. CDP rounds the cursor to whole pixels, so check that the
 // label's offset from the cursor scales with the zoom, i.e. the cursor's map point holds.
 const x=Math.round(before.x),y=Math.round(before.y);
 for(let i=0;i<4;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:-300});await sleep(60);}
 await sleep(200);
 const after=await labelAt('Port Louis'),mokaAfter=await labelAt('Moka');
 const scale=Math.hypot(mokaAfter.x-after.x,mokaAfter.y-after.y)/Math.hypot(moka.x-before.x,moka.y-before.y);
 console.log('zoom',JSON.stringify({before,after,scale}));
 assert.ok(scale>10,'four wheel steps zoom in more than tenfold');
 assert.ok(Math.hypot(after.x-x-(before.x-x)*scale,after.y-y-(before.y-y)*scale)<1,'zoom keeps the point under the cursor fixed');
 const zoomed=await ev("[...document.querySelectorAll('.town')].filter(e=>!e.hidden).length");
 assert.ok(zoomed<visible,'zooming in pushes distant towns off screen');
 await ev("document.getElementById('reset').click()");await sleep(200);
 assert.equal(await ev("[...document.querySelectorAll('.town')].filter(e=>!e.hidden).length"),visible,'reset shows the whole island again');
 // Two-finger pinch: every map point should follow the fingers, s' = m1 + (s - m0) * spread.
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 const a0=await labelAt('Curepipe'),b0=await labelAt('Vacoas-Phoenix'),cx=Math.round(a0.x),cy=Math.round(a0.y);
 const fingers=(gap,dy)=>[{x:cx-gap,y:cy+dy,id:1},{x:cx+gap,y:cy+dy,id:2}];
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(20,0)});
 for(let i=1;i<=8;i++){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(20+i*12,i*4)});await sleep(20);}
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(200);
 const spread=(20+8*12)/20,a1=await labelAt('Curepipe'),b1=await labelAt('Vacoas-Phoenix');
 const miss=(p0,p1)=>Math.hypot(p1.x-(cx+(p0.x-cx)*spread),p1.y-(cy+32+(p0.y-cy)*spread));
 console.log('pinch',JSON.stringify({spread,curepipe:miss(a0,a1),vacoas:miss(b0,b1)}));
 assert.ok(miss(a0,a1)<1.5&&miss(b0,b1)<1.5,'a pinch zooms about the fingers and pans with them');
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await ev("document.getElementById('reset').click()");await sleep(200);
 // Painted layer: drawn on the same plane, so its land must sit where the OSM land was.
 const vectorShot=(await send('Page.captureScreenshot',{format:'png'})).data;
 const cardHeight="document.querySelector('.card').getBoundingClientRect().height",cardBefore=await ev(cardHeight);
 await ev("(()=>{const e=document.getElementById('painted');e.checked=true;e.dispatchEvent(new Event('change'))})()");
 await wait("document.documentElement.dataset.painted==='on'");await sleep(300);
 const paintedShot=(await send('Page.captureScreenshot',{format:'png'})).data;
 const fit=await ev(`(async()=>{
  const read=async encoded=>{const image=new Image();image.src='data:image/png;base64,'+encoded;await image.decode();
   const c=new OffscreenCanvas(image.width,image.height),g=c.getContext('2d');g.drawImage(image,0,0);return g.getImageData(0,0,c.width,c.height).data;};
  const [v,p]=await Promise.all([read('${vectorShot}'),read('${paintedShot}')]);
  let land=0,landHit=0,sea=0,seaHit=0,flat=0;
  for(let i=0;i<v.length;i+=4){
   const isLand=Math.abs(v[i]-214)+Math.abs(v[i+1]-228)+Math.abs(v[i+2]-173)<30,isSea=Math.abs(v[i]-134)+Math.abs(v[i+1]-196)+Math.abs(v[i+2]-207)<30;
   const paintedLand=p[i+1]>p[i+2]+8&&!(p[i+2]>p[i]+25&&p[i+1]>p[i]);
   if(isLand){land++;if(paintedLand)landHit++;}if(isSea){sea++;if(paintedLand)seaHit++;}
   if(Math.abs(p[i]-214)+Math.abs(p[i+1]-228)+Math.abs(p[i+2]-173)<30)flat++;
  }
  return {landKept:landHit/land,seaTurnedLand:seaHit/sea,flatLand:flat/(v.length/4)};
 })()`);
 console.log('painted layer',JSON.stringify(fit));
 if(output)await writeFile(output+'/map-1440-painted.png',Buffer.from(paintedShot,'base64'));
 assert.ok(fit.flatLand<.02,'the flat vector land is hidden under the painted layer');
 assert.ok(fit.landKept>.97,'painted land covers the OSM land');
 assert.ok(fit.seaTurnedLand<.01,'painted land stays off the OSM sea');
 assert.equal(await ev("[...document.querySelectorAll('.town')].filter(e=>!e.hidden).length"),visible,'town labels stay over the painted layer');
 assert.equal(await ev("getComputedStyle(document.querySelector('.legend')).display"),'none','the road legend hides with the vector roads');
 assert.equal(await ev(cardHeight),cardBefore,'the card keeps its height when the painted layer is switched on');
 // Ultrawide: past the painting's frame the sea goes on in its colours and texture, not flat.
 await send('Emulation.setDeviceMetricsOverride',{width:2560,height:1080,deviceScaleFactor:1,mobile:false});await sleep(400);
 const wideShot=(await send('Page.captureScreenshot',{format:'png'})).data;
 const beyond=await ev(`(async()=>{
  const image=new Image();image.src='data:image/png;base64,${wideShot}';await image.decode();
  const c=new OffscreenCanvas(image.width,image.height),g=c.getContext('2d');g.drawImage(image,0,0);const d=g.getImageData(0,0,c.width,c.height).data;
  // Luminance of the outer strips, far past the frame (x 810-1750 at this size), clear of the card and
  // credit. A flat colour has sd 0; the seeded sea gives 7-11 here.
  const strip=(x0,x1)=>{let n=0,s=0,s2=0;for(let y=350;y<1000;y++)for(let x=x0;x<x1;x++){const i=(y*c.width+x)*4,l=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];n++;s+=l;s2+=l*l;}return {mean:+(s/n).toFixed(1),sd:+Math.sqrt(Math.max(0,s2/n-(s/n)**2)).toFixed(1)};};
  return {left:strip(350,650),right:strip(2200,2500)};
 })()`);
 console.log('beyond the painting',JSON.stringify(beyond));
 if(output)await writeFile(output+'/map-2560-painted.png',Buffer.from(wideShot,'base64'));
 for(const side of ['left','right']){
  assert.ok(beyond[side].sd>4,`the sea ${side} of the painting is textured, not flat`);
  assert.ok(beyond[side].mean>100&&beyond[side].mean<150,`the sea ${side} of the painting keeps its brightness`);
 }
 // Phone: the card starts folded, and every label is clear of the card and the credit and on screen.
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:2,mobile:true});
 await send('Page.navigate',{url:app});
 await wait("document.documentElement?.dataset.ready==='true'");await sleep(300);
 const layout=`(()=>{
  const boxes=[...document.querySelectorAll('.town')].filter(e=>!e.hidden).map(e=>[e.textContent,e.getBoundingClientRect()]);
  const card=document.querySelector('.card').getBoundingClientRect(),credit=document.querySelector('.credit').getBoundingClientRect();
  const hit=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
  return {folded:!document.getElementById('about').open,visible:boxes.length,cardShare:card.width*card.height/(innerWidth*innerHeight),
   covered:boxes.filter(([,b])=>hit(b,card)||hit(b,credit)).map(([n])=>n),offscreen:boxes.filter(([,b])=>b.left<0||b.top<0||b.right>innerWidth||b.bottom>innerHeight).map(([n])=>n),
   // Every town's dot, shown or not, from its translate(): all on screen and clear of the card
   // means the whole island is in view.
   dotsOut:[...document.querySelectorAll('.town')].filter(e=>{const [x,y]=e.style.transform.match(/[-\d.]+/g).map(Number);return x<0||y<0||x>innerWidth||y>innerHeight||(x>=card.left&&x<=card.right&&y>=card.top&&y<=card.bottom);}).map(e=>e.textContent)};
 })()`,phone=await ev(layout);
 console.log('phone',JSON.stringify(phone));
 assert.ok(phone.folded&&phone.cardShare<.2,'on a phone the card starts folded');
 assert.deepEqual(phone.dotsOut,[],'on a phone the whole island is in view, clear of the card');
 assert.ok(phone.visible>=15,'most towns are labelled on the phone: '+phone.visible);
 assert.deepEqual(await overlaps(),[],'no two town labels overlap on the phone');
 assert.deepEqual(phone.covered,[],'no town label is under the card or the credit');
 assert.deepEqual(phone.offscreen,[],'no town label runs off the screen');
 // Turned on its side, the whole-island view is fitted again beside the folded card.
 await send('Emulation.setDeviceMetricsOverride',{width:812,height:375,deviceScaleFactor:2,mobile:true});await sleep(300);
 const sideways=await ev(layout),turned=await dots();
 console.log('phone sideways',JSON.stringify(sideways));
 assert.ok(sideways.folded&&sideways.visible>=15,'the card stays folded and most towns are labelled');
 assert.deepEqual(sideways.dotsOut,[],'sideways, the whole island is fitted on screen again');
 assert.deepEqual([sideways.covered,sideways.offscreen,await overlaps()],[[],[],[]],'sideways, labels are clear of the card and the credit, on screen and apart');
 // The same as loading the page sideways.
 await send('Page.navigate',{url:app});await wait("document.documentElement?.dataset.ready==='true'");await sleep(300);
 assert.deepEqual(turned,await dots(),'turning the phone fits the island as a fresh load at that size does');
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:2,mobile:true});await sleep(300);
 assert.deepEqual(await ev(layout),phone,'turned upright, the layout is as on the upright load');
 // A label hidden for lack of room appears once zoomed in on its dot.
 const hidden=await ev("[...document.querySelectorAll('.town')].find(e=>e.hidden)?.textContent??null");
 if(hidden){
  const at=await labelAt(hidden);
  for(let i=0;i<3;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:Math.round(at.x),y:Math.round(at.y),deltaX:0,deltaY:-300});await sleep(60);}
  await sleep(200);
  assert.ok(await ev(`!![...document.querySelectorAll('.town')].find(e=>e.textContent===${JSON.stringify(hidden)}&&!e.hidden)`),hidden+' is labelled once zoomed in');
  assert.deepEqual(await overlaps(),[],'no labels overlap when zoomed in');
 }
 console.log('phone hidden then shown',hidden);
 assert.deepEqual(errors,[],'no page errors');
 console.log('map check passed',JSON.stringify({visible,zoomed}));
}finally{
 ws.close();await fetch(debug+'/json/close/'+tab.id).catch(()=>{});
}
