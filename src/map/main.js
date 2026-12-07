// Flat island map: the bundled OpenStreetMap coastline and main roads, redrawn
// with Three.js under an orthographic camera. Drag to move; scroll or pinch to zoom.
import './style.css';
import * as THREE from 'three';
import {createWebGLRenderer} from '../shared/webgl-renderer.js';
import {PAINTED,ROAD_KINDS,fitFrustum,fitView,landShapes,mapBounds,paintedAlpha,paintedPlane,placeLabels,roadPositions,seaTexture,townLabels,zoomAbout} from './build-map.js';

const base=import.meta.env.BASE_URL,assets=base+'explorer/';
const COLORS={ocean:'#86c4cf',land:'#d6e4ad',coast:'#4f8a68'};
// Road colours keep 2.6:1 (secondary) to 3.9:1 (trunk) contrast on the land. Widths are in
// CSS px, thinner on phones, where the whole island is about a third as wide.
const ROADS={secondary:{color:'#7d8f6a',width:1},primary:{color:'#b9770e',width:1.75},trunk:{color:'#b8471f',width:2.5}};
const narrow=matchMedia('(max-width:600px)'),compact=matchMedia('(max-width:600px),(max-height:500px)');
const host=document.getElementById('map'),labels=document.getElementById('labels'),status=document.getElementById('status'),card=document.querySelector('.card'),credit=document.querySelector('.credit');
// On a phone, upright or on its side, the card is folded, so it covers less of the island.
// It follows the screen as it turns or resizes until the reader opens or closes it.
const about=document.getElementById('about');let aboutChosen=false;
about.open=!compact.matches;about.querySelector('summary').addEventListener('click',()=>{aboutChosen=true;});

async function start(){
  // The wide-line add-on needs the shader library, which loads with the renderer, never up front.
  const [[renderer,{LineMaterial},{LineSegments2},{LineSegmentsGeometry}],osm,index]=await Promise.all([
    createWebGLRenderer({antialias:true}).then(renderer=>Promise.all([renderer,import('three/addons/lines/LineMaterial.js'),import('three/addons/lines/LineSegments2.js'),import('three/addons/lines/LineSegmentsGeometry.js')])),
    fetch(assets+'mauritius-osm.json').then(r=>{if(!r.ok)throw new Error('The OpenStreetMap dataset could not be loaded.');return r.json();}),
    fetch(assets+'places.json').then(r=>r.ok?r.json():{places:[]}),
  ]);
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(COLORS.ocean);
  renderer.domElement.setAttribute('aria-label','Map of Mauritius: drag to move, scroll or pinch to zoom');host.prepend(renderer.domElement);

  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,-10,10),vector=new THREE.Group();
  scene.add(vector);
  const shapes=landShapes(osm.land);
  vector.add(new THREE.Mesh(new THREE.ShapeGeometry(shapes),new THREE.MeshBasicMaterial({color:COLORS.land})));
  for(const shape of shapes){
    const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getPoints()),new THREE.LineBasicMaterial({color:COLORS.coast}));
    line.position.z=.1;vector.add(line);
  }
  const roadWidth=()=>narrow.matches?.7:1,roadMaterials=ROAD_KINDS.map(kind=>new LineMaterial({color:ROADS[kind].color,linewidth:ROADS[kind].width*roadWidth()}));
  ROAD_KINDS.forEach((kind,i)=>{
    // WebGL draws plain lines 1 px wide, so the roads are screen-space quads instead.
    const geometry=new LineSegmentsGeometry().setPositions(roadPositions(osm.mainRoads,kind));
    const roads=new LineSegments2(geometry,roadMaterials[i]);
    roads.position.z=.2+i*.1;vector.add(roads);
  });
  // Cities claim label space first, then towns.
  const towns=townLabels(index.places).sort((a,b)=>(b.kind==='city')-(a.kind==='city')).map(town=>{
    const el=document.createElement('span');el.className='town '+town.kind;labels.append(el);
    // Sizes with the 5 px dot and 4 px gap: the whole name on one line, and its longest word.
    // Names may sit as close as lines of a paragraph: their line boxes can touch but not overlap.
    // Word widths and the space let placeLabels work out a wrapped height without a layout.
    const fit=text=>{el.textContent=text;return el.getBoundingClientRect();},words=town.name.split(' ').map(w=>fit(w).width-9),{width,height}=fit(town.name);
    const space=words.length>1?(width-9-words.reduce((a,b)=>a+b))/(words.length-1):0;
    return {...town,el,words,space,word:Math.max(...words)+9,width,lineHeight:height};
  });

  const home=mapBounds(osm.land),view={x:0,y:0,half:1};
  // atHome: the view is still the one reset() chose, so a resize may choose again.
  let atHome=true,lastHeight=host.clientHeight;
  // Centre the island on the screen. If the card would cover it, fit it beside or below
  // the card and above the credit instead, whichever shows it larger.
  function reset(){
    atHome=true;
    const w=host.clientWidth,h=host.clientHeight,c=card.getBoundingClientRect(),gap=8,bottom=h-credit.getBoundingClientRect().top;
    const whole=fitView(home,w,h,{left:0,top:0,width:w,height:h}),k=h/(2*whole.half);
    if((home.minX-whole.x)*k+w/2>c.right+gap||(whole.y-home.maxY)*k+h/2>c.bottom+gap){Object.assign(view,whole);return;}
    const areas=[{left:c.right+gap,top:0,width:w-c.right-gap,height:h-bottom},{left:0,top:c.bottom+gap,width:w,height:h-c.bottom-gap-bottom}].filter(a=>a.width>=120&&a.height>=120);
    const views=(areas.length?areas:[{left:0,top:0,width:w,height:h}]).map(a=>fitView(home,w,h,a));
    Object.assign(view,views.reduce((a,b)=>b.half<a.half?b:a));
  }
  function draw(){
    const w=host.clientWidth,h=host.clientHeight,aspect=w/h;
    renderer.setSize(w,h,false);
    Object.assign(camera,{left:view.x-view.half*aspect,right:view.x+view.half*aspect,top:view.y+view.half,bottom:view.y-view.half});
    camera.updateProjectionMatrix();renderer.render(scene,camera);
    const scale=h/(2*view.half);
    // Each name goes right, left, above or below its dot, or wraps, wherever it overlaps
    // no higher-priority name, the card or the credit; otherwise it is hidden until zoomed in.
    const spots=towns.map(town=>({town,x:(town.at[0]-camera.left)*scale,y:(camera.top-town.at[1])*scale,width:town.width,lineHeight:town.lineHeight,word:town.word,words:town.words,space:town.space}));
    const placed=placeLabels(spots,[card,credit].map(e=>e.getBoundingClientRect()),w,h);
    spots.forEach(({town,x,y},i)=>{
      const spot=placed[i],el=town.el;
      el.hidden=!spot;el.className='town '+town.kind+(spot&&spot.side!=='right'?' '+spot.side:'');
      el.style.maxWidth=spot?.maxWidth?spot.maxWidth+'px':'';el.style.transform=`translate(${x}px,${y}px)`;
    });
  }
  let queued=false;
  const redraw=()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;draw();});}};

  const canvas=renderer.domElement;
  function pan(dx,dy){const units=2*view.half/host.clientHeight;view.x-=dx*units;view.y+=dy*units;if(dx||dy)atHome=false;}
  // Zoom in to about 400 m tall; zoom out to twice the whole island at this screen's shape.
  const zoomLimits=()=>{const whole=fitFrustum(home,host.clientWidth/host.clientHeight);return [20,whole.top-whole.bottom];};
  function zoom(clientX,clientY,factor){
    const box=canvas.getBoundingClientRect(),units=2*view.half/box.height;
    const px=view.x+(clientX-box.left-box.width/2)*units,py=view.y-(clientY-box.top-box.height/2)*units;
    Object.assign(view,zoomAbout(view,px,py,factor,...zoomLimits()));atHome=false;
  }
  // Each pointer is tracked by id: one pans; two pinch-zoom about their midpoint
  // and pan with it. Lifting a finger leaves the other one panning from where it is.
  const pointers=new Map();
  canvas.addEventListener('pointerdown',e=>{pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{
    const last=pointers.get(e.pointerId);if(!last)return;
    const before=[...pointers.values()].slice(0,2).map(p=>({...p}));
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1)pan(e.clientX-last.x,e.clientY-last.y);
    else{
      const after=[...pointers.values()].slice(0,2),mid=([a,b])=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),gap=([a,b])=>Math.hypot(a.x-b.x,a.y-b.y)||1;
      const m0=mid(before),m1=mid(after);
      zoom(m0.x,m0.y,gap(before)/gap(after));pan(m1.x-m0.x,m1.y-m0.y);
    }
    redraw();
  });
  for(const type of ['pointerup','pointercancel'])canvas.addEventListener(type,e=>pointers.delete(e.pointerId));
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    // Keep the point under the cursor fixed while zooming.
    zoom(e.clientX,e.clientY,Math.exp(THREE.MathUtils.clamp(e.deltaY*.0025,-1,1)));redraw();
  },{passive:false});
  document.getElementById('reset').onclick=()=>{reset();redraw();};
  // The painted layer is fetched once, the first time it is switched on. Its edges fade into
  // a tiled watercolour sea, which reaches past the farthest zoom on any screen.
  const data=(array,width,height)=>{const t=new THREE.DataTexture(array,width,height);t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;};
  const plane=paintedPlane(home),ALPHA=[192,256],SEA=512;
  // The alpha map and the sea take about a quarter of a second, so a worker makes them while
  // the painting downloads; without one, the page does. They are kept if the download fails.
  let textures=null,painted=null;
  const makeTextures=()=>textures??=new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./painted-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{worker.terminate();resolve(data);};
    worker.onerror=error=>{worker.terminate();reject(error);};
    worker.postMessage({land:osm.land,plane,alpha:ALPHA,sea:SEA});
  }).catch(()=>({alpha:paintedAlpha(osm.land,plane,...ALPHA),sea:seaTexture(SEA)})).catch(error=>{textures=null;throw error;});
  const loadPainted=()=>painted??=Promise.all([makeTextures(),new THREE.TextureLoader().loadAsync(base+PAINTED.file)]).then(([made,texture])=>{
    texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const span=40*plane.height,fade=data(made.alpha,...ALPHA),sea=data(made.sea,SEA,SEA);
    sea.colorSpace=THREE.SRGBColorSpace;sea.wrapS=sea.wrapT=THREE.RepeatWrapping;sea.minFilter=THREE.LinearMipmapLinearFilter;sea.generateMipmaps=true;sea.repeat.setScalar(span/PAINTED.seaTile);
    const art=new THREE.Mesh(new THREE.PlaneGeometry(plane.width,plane.height),new THREE.MeshBasicMaterial({map:texture,alphaMap:fade,transparent:true}));
    // The sea is laid twice, the second copy turned and 1.618 times larger at half opacity,
    // so its tiles never line up into a visible grid.
    const turned=sea.clone();turned.repeat.divideScalar(1.618);turned.center.set(.5,.5);turned.rotation=1;
    const layer=new THREE.Group(),water=[sea,turned].map((map,i)=>{
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(span,span),new THREE.MeshBasicMaterial({map,transparent:i>0,opacity:i?.5:1}));
      mesh.position.set(plane.x,plane.y,-2+i*.5);mesh.renderOrder=i;return mesh;
    });
    art.position.set(plane.x,plane.y,-1);art.renderOrder=2;
    layer.add(...water,art);layer.visible=false;scene.add(layer);return layer;
  });
  const toggle=document.getElementById('painted'),legend=document.querySelector('.legend'),paintedKey=document.querySelector('.painted-key');
  toggle.onchange=async()=>{
    try{
      const mesh=await loadPainted(),on=toggle.checked;
      mesh.visible=on;vector.visible=!on;legend.hidden=on;paintedKey.hidden=!on;renderer.setClearColor(on?PAINTED.ocean:COLORS.ocean);document.documentElement.dataset.painted=on?'on':'off';redraw();
      status.hidden=true; // clears a failed earlier try
    }catch{
      painted=null;toggle.checked=false;status.textContent='The painted layer could not be loaded.';status.hidden=false;
    }
  };
  // Turning or resizing the screen: the card folds to suit it unless the reader chose, road
  // widths follow, and the whole-island view is fitted again. A view the reader moved keeps
  // its centre and scale, within the zoom limits for the new shape.
  addEventListener('resize',()=>{
    if(!aboutChosen)about.open=!compact.matches;
    ROAD_KINDS.forEach((kind,i)=>{roadMaterials[i].linewidth=ROADS[kind].width*roadWidth();});
    if(atHome)reset();
    else{const [min,max]=zoomLimits();view.half=Math.min(max,Math.max(min,view.half*host.clientHeight/lastHeight));}
    lastHeight=host.clientHeight;redraw();
  });

  reset();draw();status.hidden=true;
  document.documentElement.dataset.ready='true';
}

start().catch(error=>{status.textContent=error.message||'The map could not start in this browser.';status.classList.add('error');});
