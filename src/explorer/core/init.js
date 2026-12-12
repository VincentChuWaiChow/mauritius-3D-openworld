// Start-up: renderer (WebGL or 2D fallback), controls, input listeners, lights
// and the map, terrain and tile-index downloads; then the first region and frame.
import {goRegion,queueZoom,watchControls} from '../camera/view.js';
import {vector} from './geometry.js';
import {onVisibilityChange,tick} from './loop.js';
import {$} from '../ui/dom.js';
import {setupInteraction} from '../ui/interaction.js';
import {createWebGLRenderer} from '../../shared/webgl-renderer.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
export async function init(ctx,systems){try{
 const rendererReady=createWebGLRenderer({antialias:true}).then(webgl=>{
   ctx.renderer=webgl;ctx.renderer.setPixelRatio(Math.min(devicePixelRatio,2));ctx.renderer.outputColorSpace=THREE.SRGBColorSpace;ctx.renderer.toneMapping=THREE.ACESFilmicToneMapping;ctx.renderer.toneMappingExposure=1.08;ctx.renderer.shadowMap.enabled=true;ctx.renderer.shadowMap.type=THREE.PCFShadowMap;ctx.renderer.setClearColor(ctx.colors.water);
 }).catch(()=>{
   ctx.software=true;const canvas=document.createElement('canvas'),context2d=canvas.getContext('2d');if(!context2d)throw new Error('This browser cannot create a drawing canvas.');ctx.renderer={domElement:canvas,ctx:context2d,ratio:Math.min(devicePixelRatio,1.25),setSize(w,h){canvas.width=w*this.ratio;canvas.height=h*this.ratio;canvas.style.width=w+'px';canvas.style.height=h+'px';}};$('renderer-status').textContent='Three.js · software view';
 });
 // Start the map data request while Vite downloads the WebGL chunks.
 const mapReady=fetch(ctx.assets+'mauritius-osm.json').then(response=>{
   if(!response.ok)throw new Error('The OpenStreetMap dataset could not be loaded. Please reload.');
   return response.json();
 });
 [,ctx.data]=await Promise.all([rendererReady,mapReady]);
 ctx.renderer.domElement.setAttribute('aria-label','Explore Mauritius: WASD to move, drag to rotate, point and scroll to zoom');ctx.renderer.domElement.tabIndex=0;ctx.host.append(ctx.renderer.domElement);ctx.controls=new OrbitControls(ctx.camera,ctx.renderer.domElement);ctx.controls.enableDamping=false;ctx.controls.screenSpacePanning=false;ctx.controls.maxPolarAngle=Math.PI*.43;ctx.controls.minPolarAngle=.001;ctx.controls.minZoom=.35;ctx.controls.maxZoom=18;ctx.controls.autoRotateSpeed=.4;watchControls(ctx);
 ctx.renderer.domElement.addEventListener('wheel',e=>{
   e.preventDefault();e.stopImmediatePropagation();
   const box=ctx.renderer.domElement.getBoundingClientRect();
   ctx.pointer.set((e.clientX-box.left)/box.width*2-1,1-(e.clientY-box.top)/box.height*2);
   ctx.raycaster.setFromCamera(ctx.pointer,ctx.camera);
   const hit=ctx.raycaster.ray.intersectPlane(new THREE.Plane(vector(0,1,0),-ctx.controls.target.y),new THREE.Vector3());
   queueZoom(ctx,Math.exp(THREE.MathUtils.clamp(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?box.height:1)*.0025,-1,1)),hit);
 },{capture:true,passive:false});
 setupMapMovement(ctx);
 document.addEventListener('visibilitychange',()=>onVisibilityChange(ctx,systems));
 ctx.scene.add(new THREE.HemisphereLight('#fffbe6','#7d8f6a',1.9));ctx.sun=new THREE.DirectionalLight('#fff7d7',2.0);ctx.sun.position.set(-100,250,140);ctx.sun.castShadow=true;ctx.sun.shadow.mapSize.set(2048,2048);ctx.sun.shadow.camera.left=-280;ctx.sun.shadow.camera.right=280;ctx.sun.shadow.camera.top=280;ctx.sun.shadow.camera.bottom=-280;ctx.sun.shadow.camera.near=1;ctx.sun.shadow.camera.far=1700;ctx.sun.shadow.bias=-.0003;ctx.scene.add(ctx.sun);ctx.scene.add(ctx.sun.target);
 try{const terrainResponse=await fetch(ctx.assets+'terrain-mesh.json');ctx.terrainMeshes=terrainResponse.ok?await terrainResponse.json():null;}catch(error){ctx.terrainMeshes=null;}
 const streetIndex=await (await fetch(ctx.assets+'tiles/index.json')).json();
 ctx.tileIndex=new Set(streetIndex.keys);ctx.streetTileOverrides=streetIndex.overrides??{};
 setupInteraction(ctx,systems);goRegion(ctx,'port-louis',false);$('world-status').textContent='Building close-up · Port Louis';$('loading').hidden=true;requestAnimationFrame(time=>tick(ctx,systems,time));
 }catch(e){$('loading').hidden=true;$('error').hidden=false;$('error-message').textContent=e.message;console.error(e);}}

// Character shortcuts belong to the focused map, never document-wide controls.
export function setupMapMovement(ctx,doc=document,win=window){
 const canvas=ctx.renderer.domElement;
 canvas.addEventListener('keydown',e=>{
  if(e.target!==canvas||doc.activeElement!==canvas||!/^[wasd]$/i.test(e.key)||e.ctrlKey||e.metaKey||e.altKey||doc.getElementById('about').open)return;
  e.preventDefault();ctx.animation=null;ctx.held.add(e.key.toLowerCase());
 });
 // Keyup must clear a held key even if focus moved or a dialog opened meanwhile.
 doc.addEventListener('keyup',e=>ctx.held.delete(e.key.toLowerCase()));
 canvas.addEventListener('blur',()=>ctx.held.clear());
 win.addEventListener('blur',()=>ctx.held.clear());
}
