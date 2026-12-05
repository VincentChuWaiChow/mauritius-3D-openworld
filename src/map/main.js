// Flat island map: the bundled OpenStreetMap coastline and main roads, redrawn
// with Three.js under an orthographic camera. Drag to pan, scroll to zoom.
import './style.css';
import * as THREE from 'three';
import {createWebGLRenderer} from '../shared/webgl-renderer.js';
import {PAINTED,ROAD_KINDS,edgeFade,fitFrustum,landShapes,mapBounds,paintedPlane,roadPositions,townLabels} from './build-map.js';

const base=import.meta.env.BASE_URL,assets=base+'explorer/';
const COLORS={ocean:'#86c4cf',land:'#d6e4ad',coast:'#4f8a68',secondary:'#fffaf0',primary:'#f3bd55',trunk:'#de6c3a'};
const host=document.getElementById('map'),labels=document.getElementById('labels'),status=document.getElementById('status');

async function start(){
  const [renderer,osm,index]=await Promise.all([
    createWebGLRenderer({antialias:true}),
    fetch(assets+'mauritius-osm.json').then(r=>{if(!r.ok)throw new Error('The OpenStreetMap dataset could not be loaded.');return r.json();}),
    fetch(assets+'places.json').then(r=>r.ok?r.json():{places:[]}),
  ]);
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(COLORS.ocean);
  renderer.domElement.setAttribute('aria-label','Map of Mauritius: drag to pan, scroll to zoom');host.prepend(renderer.domElement);

  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,-10,10),vector=new THREE.Group();
  scene.add(vector);
  const shapes=landShapes(osm.land);
  vector.add(new THREE.Mesh(new THREE.ShapeGeometry(shapes),new THREE.MeshBasicMaterial({color:COLORS.land})));
  for(const shape of shapes){
    const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(shape.getPoints()),new THREE.LineBasicMaterial({color:COLORS.coast}));
    line.position.z=.1;vector.add(line);
  }
  ROAD_KINDS.forEach((kind,i)=>{
    const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(roadPositions(osm.mainRoads,kind),3));
    const roads=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:COLORS[kind]}));
    roads.position.z=.2+i*.1;vector.add(roads);
  });
  const towns=townLabels(index.places).map(town=>{
    const el=document.createElement('span');el.className='town '+town.kind;el.textContent=town.name;labels.append(el);return {...town,el};
  });

  const home=mapBounds(osm.land),view={x:0,y:0,half:1};
  function reset(){
    const f=fitFrustum(home,host.clientWidth/host.clientHeight);
    Object.assign(view,{x:(f.left+f.right)/2,y:(f.top+f.bottom)/2,half:(f.top-f.bottom)/2});
  }
  function draw(){
    const w=host.clientWidth,h=host.clientHeight,aspect=w/h;
    renderer.setSize(w,h,false);
    Object.assign(camera,{left:view.x-view.half*aspect,right:view.x+view.half*aspect,top:view.y+view.half,bottom:view.y-view.half});
    camera.updateProjectionMatrix();renderer.render(scene,camera);
    const scale=h/(2*view.half);
    for(const town of towns){
      const sx=(town.at[0]-camera.left)*scale,sy=(camera.top-town.at[1])*scale;
      town.el.hidden=sx<0||sy<0||sx>w||sy>h;town.el.style.transform=`translate(${sx}px,${sy}px)`;
    }
  }
  let queued=false;
  const redraw=()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;draw();});}};

  const canvas=renderer.domElement;let drag=null;
  canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{
    if(!drag)return;
    const units=2*view.half/host.clientHeight;
    view.x-=(e.clientX-drag.x)*units;view.y+=(e.clientY-drag.y)*units;drag={x:e.clientX,y:e.clientY};redraw();
  });
  for(const type of ['pointerup','pointercancel'])canvas.addEventListener(type,()=>{drag=null;});
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const box=canvas.getBoundingClientRect(),units=2*view.half/box.height;
    // Keep the point under the cursor fixed while zooming.
    const px=view.x+(e.clientX-box.left-box.width/2)*units,py=view.y-(e.clientY-box.top-box.height/2)*units;
    const factor=Math.exp(THREE.MathUtils.clamp(e.deltaY*.0025,-1,1)),whole=fitFrustum(home,box.width/box.height);
    // Zoom in to about 400 m tall; zoom out to twice the whole island.
    const half=THREE.MathUtils.clamp(view.half*factor,20,whole.top-whole.bottom);
    view.x=px+(view.x-px)*half/view.half;view.y=py+(view.y-py)*half/view.half;view.half=half;redraw();
  },{passive:false});
  document.getElementById('reset').onclick=()=>{reset();redraw();};
  // The painted layer is fetched once, the first time it is switched on.
  let painted=null;
  const loadPainted=()=>painted??=new THREE.TextureLoader().loadAsync(base+PAINTED.file).then(texture=>{
    texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const fade=new THREE.DataTexture(edgeFade(64),64,64);fade.magFilter=THREE.LinearFilter;fade.needsUpdate=true;
    const plane=paintedPlane(home),mesh=new THREE.Mesh(new THREE.PlaneGeometry(plane.width,plane.height),new THREE.MeshBasicMaterial({map:texture,alphaMap:fade,transparent:true}));
    mesh.position.set(plane.x,plane.y,-1);mesh.visible=false;scene.add(mesh);return mesh;
  });
  const toggle=document.getElementById('painted'),legend=document.querySelector('.legend');
  toggle.onchange=async()=>{
    try{
      const mesh=await loadPainted(),on=toggle.checked;
      mesh.visible=on;vector.visible=!on;legend.hidden=on;renderer.setClearColor(on?PAINTED.ocean:COLORS.ocean);document.documentElement.dataset.painted=on?'on':'off';redraw();
    }catch{
      painted=null;toggle.checked=false;status.textContent='The painted layer could not be loaded.';status.hidden=false;
    }
  };
  addEventListener('resize',redraw);

  reset();draw();status.hidden=true;
  document.documentElement.dataset.ready='true';
}

start().catch(error=>{status.textContent=error.message||'The map could not start in this browser.';status.classList.add('error');});
