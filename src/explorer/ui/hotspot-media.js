// Tourist hotspots: sourced photos and AI CGI renders shown in the place card.
// The register (public/explorer/hotspots/index.json) is built by
// scripts/data/build-hotspots.py; see docs/hotspots.md for the method.
import {$} from './dom.js';

export const MEDIA_MODES=['off','photo','cgi'];
const OSM_PREFIX={node:'n',way:'w',relation:'r'};
export const hotspotPlaceId=h=>OSM_PREFIX[h.osm.type]+h.osm.id;

// Attach each hotspot to the search place with the same OSM id (keeping a
// landmark's scenery and view), or add it as a new searchable place.
export function withHotspots(places,hotspots){
 const byId=new Map(places.map(p=>[p.id,p]));
 for(const h of hotspots??[]){
  const id=hotspotPlaceId(h),existing=byId.get(id);
  const aliases=[existing?.aliases,existing&&existing.name!==h.name?h.name:'','tourist hotspot',h.category].filter(Boolean).join(' ');
  byId.set(id,existing?{...existing,aliases,description:existing.description??h.summary,hotspot:h}:{id,name:h.name,kind:'tourist hotspot',center:h.osm.center,aliases,description:h.summary,hotspot:h});
 }
 return [...byId.values()];
}

export function verificationText(h){
 if(h.status==='verified'&&h.areaFeature)return `Location checked for a large area: the OpenStreetMap and Wikidata points are ${h.agreementMeters} m apart, inside the 1,500 m allowed for one.`;
 if(h.status==='verified')return `Location checked: OpenStreetMap and Wikidata agree within ${h.agreementMeters} m.`;
 if(h.status==='review')return `Location needs review: OpenStreetMap and Wikidata are ${h.agreementMeters} m apart.`;
 return 'Location from OpenStreetMap only: no second coordinate source was found.';
}

// What the card shows for a hotspot in a media mode. Pure, for tests.
export function mediaFor(h,mode){
 if(mode==='off'||!h)return null;
 const photo=h.photo,cgi=mode==='cgi'?h.cgi:null;
 if(!photo||(mode==='cgi'&&!cgi))return {missing:mode==='cgi'?'No 3D CGI render: there is no usable reference photo to ground it.':'No freely licensed photo was found for this place.'};
 const credit=`${photo.author} · ${photo.license}`;
 if(cgi)return {src:cgi.src,ai:true,alt:`AI-generated 3D CGI illustration of ${h.name}, made from a photograph`,
  caption:`${cgi.label} ${cgi.qa}`,credit:`Reference photo: ${credit}`,page:photo.page};
 return {src:photo.src,ai:false,alt:photo.description?`${h.name}: ${photo.description}`:`Photograph of ${h.name}`,
  caption:photo.date?`Photo dated ${photo.date}.`:'Photo date unknown.',credit:`Photo: ${credit}`,page:photo.page};
}

const link=(href,text)=>{const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener';a.textContent=text;return a;};

export function renderHotspot(ctx){
 const figure=$('hotspot-media'),h=ctx.searchLocation?.hotspot;
 if(!figure)return;
 figure.hidden=!h;if(!h)return;
 const mode=ctx.hotspotMedia??'photo',media=mediaFor(h,mode);
 for(const button of figure.querySelectorAll('[data-media-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mediaMode===mode));
 const image=$('hotspot-image'),caption=$('hotspot-caption');
 image.hidden=!media?.src;
 if(media?.src){if(image.getAttribute('src')!==ctx.assets+media.src)image.src=ctx.assets+media.src;image.alt=media.alt;}
 caption.replaceChildren();
 if(media?.missing)caption.append(media.missing);
 else if(media){
  const tag=document.createElement('b');tag.textContent=media.ai?'AI illustration':'Photograph';
  caption.append(tag,' ',media.caption,' ',link(media.page,media.credit+' (Wikimedia Commons)'));
 }
 figure.classList.toggle('ai',!!media?.ai);
 $('hotspot-verification').textContent=verificationText(h)+(h.notes?' '+h.notes:'');
 const sources=$('hotspot-sources');sources.replaceChildren('Sources: ');
 h.sources.forEach((s,i)=>{if(i)sources.append(' · ');sources.append(link(s.url,s.label));});
}

export function setMediaMode(ctx,mode){
 if(!MEDIA_MODES.includes(mode))return;
 ctx.hotspotMedia=mode;$('hotspot-mode').value=mode;renderHotspot(ctx);
}

export function setupHotspotMedia(ctx){
 ctx.hotspotMedia=$('hotspot-mode').value||'photo';
 $('hotspot-mode').onchange=e=>setMediaMode(ctx,e.target.value);
 for(const button of $('hotspot-media').querySelectorAll('[data-media-mode]'))button.onclick=()=>setMediaMode(ctx,button.dataset.mediaMode);
}

export function loadHotspots(assets){
 return fetch(assets+'hotspots/index.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json();}).then(d=>d.hotspots).catch(()=>[]);
}
