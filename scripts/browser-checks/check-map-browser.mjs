// The flat map page draws the OSM island, its roads and town labels, zooms about
// the cursor and pinch-zooms about two fingers; the painted layer lines up with it.
// Town labels never overlap; on a phone the card folds and no label ends up under it
// or off the screen, also after turning it on its side; labels hidden for space appear
// when zoomed in. Turning keeps the zoom limits. On an ultrawide screen the sea goes on past
// the painting's frame with no seam.
// With SCREENSHOT_DIR set it also saves the whole-island frames.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {PAINTED,fitView,mapBounds,paintedPlane,townLabels,wrappedLines} from '../../src/map/build-map.js';
const debug=process.env.CHROME_DEBUG_URL||'http://127.0.0.1:9238';
const app=(process.env.APP_URL||'http://127.0.0.1:4173/mauritius-3D-openworld/')+'map.html';
const output=process.env.SCREENSHOT_DIR;
const tab=await(await fetch(debug+'/json/new?about:blank',{method:'PUT'})).json();
const ws=new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let id=0,workers=0;const pending=new Map(),errors=[];
ws.onmessage=({data})=>{
 const m=JSON.parse(data);
 if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
 if(m.method==='Target.attachedToTarget'&&m.params.targetInfo.type==='worker')workers++;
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
 // Wrapped heights are worked out, not laid out (wrappedLines, measured as the page does): for
 // every name and every width it could be wrapped to, never fewer lines than the browser's.
 const wrap=await ev(`(()=>{
  const wrappedLines=${wrappedLines},el=document.createElement('span');document.getElementById('labels').append(el);
  const out={widths:0,short:[],over:0};
  for(const town of document.querySelectorAll('.town')){
   if(town===el)continue;
   el.className='town '+(town.classList.contains('city')?'city':'town');el.style.maxWidth='';
   const fit=text=>{el.textContent=text;return el.getBoundingClientRect();},words=town.textContent.split(' ').map(w=>fit(w).width-9),{width,height}=fit(town.textContent);
   const space=words.length>1?(width-9-words.reduce((a,b)=>a+b))/(words.length-1):0;
   for(let max=Math.ceil(Math.max(...words)+9);max<width;max++){
    el.style.maxWidth=max+'px';const lines=Math.round(el.getBoundingClientRect().height/height),guess=wrappedLines(words,space,max-9);
    out.widths++;if(guess<lines)out.short.push(town.textContent+' at '+max+' px');else if(guess>lines)out.over++;
   }
  }
  el.remove();return out;
 })()`);
 console.log('wrapped heights',JSON.stringify(wrap));
 assert.ok(wrap.widths>500,'wrapping is tried at many widths');
 assert.deepEqual(wrap.short,[],'a worked-out wrapped height is never short');
 assert.ok(wrap.over<wrap.widths*.05,'and rarely a line over');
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
 // First with the painting's download blocked: the page says so, and a second try works
 // without making the textures again (one worker in all) and clears the message.
 const paint="(()=>{const e=document.getElementById('painted');e.checked=true;e.dispatchEvent(new Event('change'))})()";
 await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true});
 await send('Network.enable');await send('Network.setBlockedURLs',{urls:['*mauritius-painted.jpg']});
 await ev(paint);await wait("!document.getElementById('painted').checked&&!document.getElementById('status').hidden");
 assert.equal(await ev("document.getElementById('status').textContent"),'The painted layer could not be loaded.');
 await send('Network.setBlockedURLs',{urls:[]});
 await ev(paint);await wait("document.documentElement.dataset.painted==='on'");await sleep(300);
 assert.equal(await ev("document.getElementById('status').hidden"),true,'a working second try clears the message');
 assert.equal(workers,1,'the textures are made once, in a worker');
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
 // Ultrawide: past the painting's frame the sea goes on in its colours and texture, with no
 // seam at the frame. The frame's screen x comes from the same view the page fits, checked
 // against Port Louis's dot.
 await send('Emulation.setDeviceMetricsOverride',{width:2560,height:1080,deviceScaleFactor:1,mobile:false});await sleep(400);
 const data=async file=>JSON.parse(await readFile(new URL('../../public/explorer/'+file,import.meta.url)));
 const [{land},{places}]=await Promise.all([data('mauritius-osm.json'),data('places.json')]);
 const home=mapBounds(land),wide=fitView(home,2560,1080,{left:0,top:0,width:2560,height:1080}),units=2*wide.half/1080,plane=paintedPlane(home);
 const screenX=x=>1280+(x-wide.x)/units,frame={left:screenX(plane.x-plane.width/2),right:screenX(plane.x+plane.width/2)};
 const portLouis=townLabels(places).find(t=>t.name==='Port Louis').at,seen=await labelAt('Port Louis');
 assert.ok(Math.abs(seen.x-screenX(portLouis[0]))<1&&Math.abs(seen.y-(540-(portLouis[1]-wide.y)/units))<1,'the 2560×1080 view is the centred whole-island view');
 const wideShot=(await send('Page.captureScreenshot',{format:'png'})).data;
 const beyond=await ev(`(async()=>{
  const image=new Image();image.src='data:image/png;base64,${wideShot}';await image.decode();
  const c=new OffscreenCanvas(image.width,image.height),g=c.getContext('2d');g.drawImage(image,0,0);const d=g.getImageData(0,0,c.width,c.height).data;
  const frame=${JSON.stringify(frame)},lum=(x,y)=>{const i=(y*c.width+x)*4;return .2126*d[i]+.7152*d[i+1]+.0722*d[i+2];};
  const area=(x0,x1,y0,y1)=>{let n=0,s=0,s2=0;for(let y=y0;y<y1;y++)for(let x=Math.round(x0);x<Math.round(x1);x++){const l=lum(x,y);n++;s+=l;s2+=l*l;}return {n,mean:s/n,sd:Math.sqrt(Math.max(0,s2/n-(s/n)**2))};};
  // Far strips, clear of the card and the credit: a flat colour has sd 0; the seeded sea gives 7-11.
  const strip=(x0,x1)=>{const a=area(x0,x1,350,1000);return {mean:+a.mean.toFixed(1),sd:+a.sd.toFixed(1)};};
  // All the sea outside the frame, rows 320-1000: its mean brightness.
  const out=[area(0,frame.left-20,320,1000),area(frame.right+20,c.width,320,1000)],mean=(out[0].mean*out[0].n+out[1].mean*out[1].n)/(out[0].n+out[1].n);
  // Across each frame edge, 150 px either side in 10 px columns, on rows where the land keeps
  // clear of the edge: the largest step in mean brightness between neighbouring columns.
  const step=(edge,y0,y1)=>{const m=[];for(let x=Math.round(edge)-150;x<Math.round(edge)+150;x+=10)m.push(area(x,x+10,y0,y1).mean);return +Math.max(...m.slice(1).map((v,i)=>Math.abs(v-m[i]))).toFixed(1);};
  return {left:strip(350,650),right:strip(2200,2500),mean:+mean.toFixed(1),step:{left:step(frame.left,120,420),right:step(frame.right,750,1000)}};
 })()`);
 console.log('beyond the painting',JSON.stringify({frame,...beyond}));
 if(output)await writeFile(output+'/map-2560-painted.png',Buffer.from(wideShot,'base64'));
 // The painting's border median brightness, from PAINTED.sea.
 const [r,gr,b]=PAINTED.sea[1],median=.2126*r+.7152*gr+.0722*b;
 for(const side of ['left','right']){
  assert.ok(beyond[side].sd>4,`the sea ${side} of the painting is textured, not flat`);
  // A hard edge steps 8-9 here; the fade, about 4-5.
  assert.ok(beyond.step[side]<6.5,`no seam at the ${side} edge of the painting: ${beyond.step[side]}`);
 }
 assert.ok(Math.abs(beyond.mean-median)<12,`the sea past the frame is as bright as the painting's border: ${beyond.mean} vs ${median.toFixed(1)}`);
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
 // Names that would overlap wait for a zoom: 3 of the 21 upright, 4 sideways, with this data.
 assert.ok(phone.visible>=18,'18 of the towns are labelled on the phone: '+phone.visible);
 assert.deepEqual(await overlaps(),[],'no two town labels overlap on the phone');
 assert.deepEqual(phone.covered,[],'no town label is under the card or the credit');
 assert.deepEqual(phone.offscreen,[],'no town label runs off the screen');
 // Turned on its side, the whole-island view is fitted again beside the folded card.
 await send('Emulation.setDeviceMetricsOverride',{width:812,height:375,deviceScaleFactor:2,mobile:true});await sleep(300);
 const sideways=await ev(layout),turned=await dots();
 console.log('phone sideways',JSON.stringify(sideways));
 assert.ok(sideways.folded&&sideways.visible>=17,'the card stays folded and 17 of the towns are labelled: '+sideways.visible);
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
 // Turned while zoomed fully out, the view keeps to the zoom-out limit of its new shape: the
 // island is as small as on a fresh upright page zoomed fully out, no smaller.
 const apart=async()=>{const [a,b]=await Promise.all([labelAt('Port Louis'),labelAt('Curepipe')]);return Math.hypot(a.x-b.x,a.y-b.y);};
 const zoomOut=async(w,h)=>{for(let i=0;i<12;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:w>>1,y:h*3>>2,deltaX:0,deltaY:400});await sleep(40);}await sleep(200);};
 await send('Emulation.setDeviceMetricsOverride',{width:812,height:375,deviceScaleFactor:2,mobile:true});await sleep(300);await zoomOut(812,375);
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:2,mobile:true});await sleep(300);
 const turnedOut=await apart();
 await send('Page.navigate',{url:app});await wait("document.documentElement?.dataset.ready==='true'");await sleep(300);await zoomOut(375,812);
 const freshOut=await apart();
 console.log('fully zoomed out, Port Louis to Curepipe',JSON.stringify({turnedOut,freshOut}));
 assert.ok(Math.abs(turnedOut/freshOut-1)<.01,'turning keeps the view within the zoom-out limit');
 assert.deepEqual(errors,[],'no page errors');
 console.log('map check passed',JSON.stringify({visible,zoomed}));
}finally{
 ws.close();await fetch(debug+'/json/close/'+tab.id).catch(()=>{});
}
