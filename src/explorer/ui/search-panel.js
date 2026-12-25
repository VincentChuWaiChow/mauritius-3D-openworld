// Place and road search panel.
import {frameView,pose} from '../camera/view.js';
import {fromGeo} from '../core/geometry.js';
import {freeArea} from '../core/resize.js';
import {loadRoadData} from '../roads/road-data.js';
import {clearRoadSelection,selectRoad} from '../roads/road-selection.js';
import {$,reveal,showSettings} from './dom.js';
import {clearPlaceSelection,freeLabel,marineSource} from './labels.js';
import {panelAlpha,searchPlaces} from './search.js';
import {STREET_VIEW} from '../streaming/track-detail.js';
import {withLandmarks} from '../world/landmarks.js';
import {loadHotspots,renderHotspot,setupHotspotMedia,withHotspots} from './hotspot-media.js';
import {getMarineControls} from '../world/marine-layer.js';
import {groundY} from '../world/primitives.js';
export const placeKindLabel=kind=>String(kind??'Place').replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
export function setupSearch(ctx){
 let places=null,matches=[],placesLoading=null,queryVersion=0;
 const input=$('place-query'),results=$('place-results'),status=$('search-status');
 const dismiss=$('dismiss-search');
 setupHotspotMedia(ctx);
 function openResults(){
  document.body.classList.add('search-active');dismiss.hidden=false;
  if(!$('layers-panel').offsetHeight)showSettings(false); // On a phone the results lie in their place.
 }
 function closeResults(){
  const wasActive=!results.hidden||document.body.classList.contains('search-active');
  queryVersion++;results.hidden=true;dismiss.hidden=true;document.body.classList.remove('search-active');
  return wasActive;
 }
 ctx.dismissSearch=closeResults;
 dismiss.onclick=()=>{closeResults();ctx.renderer.domElement.focus();};
 ctx.clearPlaceSelection=()=>{
  if(!clearPlaceSelection(ctx))return false;
  input.value='';closeResults();freeLabel(ctx,ctx.overviewMode);status.textContent='Place selection cleared. Search another place or choose a town.';
  return true;
 };
 $('clear-place').onclick=()=>{ctx.clearPlaceSelection();ctx.renderer.domElement.focus();};
 function loadPlaces(){
  if(places)return Promise.resolve(true);
  if(!placesLoading){
   status.textContent='Loading place search…';
   // Hotspots are optional: if their register fails, search still works without them.
   placesLoading=Promise.all([fetch(ctx.assets+'places.json').then(r=>{if(!r.ok)throw Error();return r.json();}),loadHotspots(ctx.assets)])
    .then(([d,hotspots])=>{places=withHotspots(withLandmarks(d.places),hotspots);return true;})
    .catch(()=>{status.textContent='Place search unavailable. Focus or type to retry.';return false;})
    .finally(()=>{placesLoading=null;});
  }
  return placesLoading;
 }
 function choose(result){
  closeResults();if(matchMedia('(pointer:coarse)').matches)input.blur(); // The keyboard of a phone would cover the card.
  if(result.type==='road'){void selectRoad(ctx,result.item);return;}
  clearRoadSelection(ctx);const place={...result.item,description:result.item.description??placeKindLabel(result.item.kind)};
  ctx.searchLocation=place;ctx.streetRequest?.abort();ctx.roamGeneration++;ctx.roamKey='';ctx.roamingRegion=null;
  // The card first: on a phone the camera makes room for it.
  $('detail').hidden=true;$('region-name').textContent=place.name;$('region-description').textContent=place.description;
  renderHotspot(ctx);$('clear-place').hidden=false;reveal(document.querySelector('.region-card'));marineSource(place);input.value=place.name;status.textContent='Exploring '+place.name;
  const target=fromGeo(place.center),[x,z]=place.middle??[0,0];target.x+=x;target.z+=z;target.y=groundY(ctx,target);
  // A view is the height of the whole map. It has to fit into the free part; on land no more than still shows streets.
  const {w,h}=freeArea(ctx),tall=place.view*ctx.host.clientHeight/Math.min(w,h);
  pose(ctx,target,false,!ctx.reducedMotion.matches,'close');if(place.marine){frameView(ctx,tall);void getMarineControls(ctx).then(m=>m.setEnabled(true)).catch(()=>{});}else if(place.view)frameView(ctx,Math.min(STREET_VIEW,tall),place.from);
 }
 async function update(){
  const token=++queryVersion,q=input.value.trim();
  matches=[];results.replaceChildren();results.hidden=true;
  if(!q&&ctx.clearPlaceSelection())return; // An empty field lets go of the place. On a phone that also brings back the town shortcuts.
  if(q.length<2){closeResults();status.textContent=q?'Type at least two characters':'Search a road by name and nearby town';return;}
  openResults();
  let ready=false,marinePlaces=[],marineFailed=false,lastSignature=null;
  function paint(){
   if(!ready||token!==queryVersion)return;

  const searchable=[...new Map([...(placesOK?places:[]),...(marinePlaces??[])].map(p=>[p.id,p])).values()];
  const placeMatches=searchPlaces(searchable,q).slice(0,5).map(item=>({type:'place',item}));
  const roadMatches=roadsOK?ctx.roadModule.searchRoads(ctx.roadIndex.roads,q,6).map(item=>({type:'road',item})):[];
  const normalizeName=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const query=normalizeName(q),rank=result=>{const name=normalizeName(result.item.name);return name===query?0:name.startsWith(query)?1:name.includes(query)?2:3;};
  matches=[...placeMatches,...roadMatches].sort((a,b)=>rank(a)-rank(b)).slice(0,8);
  const unavailable=(!placesOK?'Place search unavailable. ':'')+(!roadsOK?'Road names unavailable. ':'')+(marineFailed?'Marine places unavailable. ':'');
  status.textContent=unavailable+(matches.length?matches.length+' matching roads and places':roadsOK?'No mapped match. Try a road name and nearby town.':'Try focusing or typing again to retry.');
  const signature=JSON.stringify(matches.map(r=>[r.type,r.item.id,r.item.kind,!!r.item.marine,r.item.name,r.item.locality]));
  if(signature===lastSignature)return;lastSignature=signature;
  const focused=results.contains(document.activeElement)?document.activeElement.dataset.resultKey:null;
  results.replaceChildren();results.hidden=!matches.length;
  for(const result of matches){
   const item=result.item,li=document.createElement('li'),button=document.createElement('button');
   button.type='button';button.className='search-result';button.dataset.resultType=result.type;button.dataset.resultKey=result.type+':'+item.id;
   if(result.type==='road')button.dataset.roadId=item.id;
   const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('fill','none');icon.setAttribute('aria-hidden','true');
   const shape=document.createElementNS('http://www.w3.org/2000/svg','path');shape.setAttribute('d',result.type==='road'?'m8 3-4 18m12-18 4 18M12 4v3m0 4v3m0 4v2':'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z');icon.append(shape);
   const copy=document.createElement('span'),name=document.createElement('strong'),location=document.createElement('small');name.textContent=item.name;
   let context=result.type==='road'?item.locality:placeKindLabel(item.kind);
   if(item.marine)context=placeKindLabel(item.kind)+' · '+Math.abs(item.center[1]).toFixed(3)+'°S '+item.center[0].toFixed(3)+'°E';
   if(result.type==='road'&&matches.filter(r=>r.type==='road'&&r.item.name===item.name&&r.item.locality===item.locality).length>1)context+=' · '+Math.abs(item.center[1]).toFixed(3)+'°S '+item.center[0].toFixed(3)+'°E';
   location.textContent=context;copy.append(name,location);button.append(icon,copy);button.onclick=()=>choose(result);li.append(button);results.append(li);
  }
  if(focused)[...results.querySelectorAll('button')].find(b=>b.dataset.resultKey===focused)?.focus({preventScroll:true});
  }
  // Ordinary places/roads do not wait for an optional marine request. Late
  // marine results merge only into the current query, preserving keyboard focus.
  void getMarineControls(ctx).then(m=>m.loadPlaces()).then(value=>{marinePlaces=value;paint();})
   .catch(()=>{marineFailed=true;paint();});
  const [placesOK,roadsOK]=await Promise.all([loadPlaces(),loadRoadData(ctx,true)]);
  ready=true;paint();
 }
 input.addEventListener('input',update);
 input.addEventListener('click',()=>results.hidden&&update()); // Back to the results that were left.
 input.addEventListener('focus',async()=>{
  if(places&&ctx.roadIndex)return;
  const token=++queryVersion;
  if(input.value.trim().length>=2)openResults();
  const [placesOK]=await Promise.all([loadPlaces(),loadRoadData(ctx,true)]);
  if(placesOK&&token===queryVersion)void update();
 });
 input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&!results.hidden){e.preventDefault();results.querySelector('button')?.focus();}});
 results.addEventListener('keydown',e=>{if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const buttons=[...results.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);buttons[(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();});
 $('place-search-form').onsubmit=e=>{
  e.preventDefault();const query=input.value.trim().toLocaleLowerCase(),exact=matches.filter(result=>result.item.name.toLocaleLowerCase()===query);
  if(matches.length===1)choose(matches[0]);else if(exact.length===1)choose(exact[0]);else if(matches.length){status.textContent='Choose the road or place and its location below.';results.querySelector('button')?.focus();}
 };
 document.querySelector('.place-search').addEventListener('keydown',e=>{
  // A higher overlay owns Escape even when keyboard focus is still in search.
  if(e.key!=='Escape'||!$('layers-panel').hidden||$('about').open)return;
  if(closeResults()){e.preventDefault();e.stopPropagation();input.focus();}
 });
 const slider=$('panel-transparency');
 function transparency(){document.documentElement.style.setProperty('--panel-alpha',panelAlpha(slider.value));$('transparency-value').value=slider.value+'%';}
 slider.oninput=transparency;transparency();
}
