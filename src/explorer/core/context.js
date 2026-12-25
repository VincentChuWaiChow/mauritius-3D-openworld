import * as THREE from 'three';
import {normalizeTrafficToken} from '../traffic/traffic-tiles.js';
import {THEMES} from '../world/style.js';
import {TileStore} from '../streaming/tile-store.js';
import {loadStreetTile} from '../streaming/street-data.js';
import {$} from '../ui/dom.js';
import {failedTexture,groundY} from '../world/primitives.js';
import {surfaceTextures} from '../world/surface-textures.js';

export const BASE_CAMERA_FAR=22000;

// All state the explorer's modules share. Long-lived objects are created once;
// everything else is reassigned as the user moves around. Call markDirty()
// whenever the next frame must be drawn.
export function createContext(){
 const assets=import.meta.env.BASE_URL+'explorer/';
 const host=$('world');
 const scene=new THREE.Scene();scene.background=new THREE.Color(THEMES.little.water);
 const camera=new THREE.OrthographicCamera(-150,150,120,-120,.1,BASE_CAMERA_FAR),cameraOffset=new THREE.Vector3();
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const root=new THREE.Group();scene.add(root);
 const ctx={
  assets,host,scene,camera,cameraOffset,root,reducedMotion,
  // Renderer, controls and loaded data (set during init).
  renderer:undefined,software:false,controls:undefined,data:undefined,sun:undefined,
  // Scene and frame state.
  current:undefined,overviewMode:false,topMode:false,span:220,dirty:true,lastRender:0,heightScale:1,
  themeId:'little',colors:{...THEMES.little},cameraMode:'close',selectedBuilding:null,
  // The baked island, and its relief surface while that is shown (null on a flat map).
  island:undefined,surface:null,
  // Camera motion and the animation clock.
  held:new Set(),desiredView:null,anchor:null,animation:null,previousFrame:null,motionTime:0,lastCheck:0,
  focusCache:new Map(),
  // Built world. Plants outlive the streets around them.
  streetLayout:null,plants:undefined,groups:{},markers:[],buildingHits:[],cars:[],cpuFaces:[],renderedStreet:null,localTraffic:null,lastCarTime:-Infinity,
  carPoint:new THREE.Vector3(),carTangent:new THREE.Vector3(),
  raycaster:new THREE.Raycaster(),pointer:new THREE.Vector2(),
  // Lazily loaded layers.
  marineControls:null,marineLoading:null,
  sceneryModule:null,sceneryLoading:null,sceneryKey:'',
  // Roads: lazy name index, hover and selection.
  roadModule:null,roadIndex:null,roadLoad:null,roadRetryAfter:0,
  roadsByWay:new Map(),roadGeometryCache:new Map(),
  roadPickPaths:[],roadPointer:null,roadHover:null,lastRoadProbe:0,roadDragging:false,roadTapVersion:0,
  selectedRoad:null,roadSelectionVersion:0,roadSelectionRequest:null,roadOutlineWidth:0,
  // Live traffic.
  trafficToken:normalizeTrafficToken(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN),
  trafficRequest:undefined,trafficKey:'',nextTrafficRead:0,trafficLines:[],trafficStatus:'',
  // Street streaming.
  roamingRegion:null,tileIndex:undefined,streetTileOverrides:{},streetRequest:null,roamKey:'',roamGeneration:0,
  tileStore:new TileStore((key,signal)=>loadStreetTile(assets,key,ctx.streetTileOverrides,signal)),
  // UI.
  searchLocation:null,dismissSearch:()=>{},drawWeather:undefined,
  pointerDown:undefined, // where the current pointer press started
 };
 ctx.markDirty=()=>{ctx.dirty=true;};
 // One function for the frame loop: weather redraws only when `ground` changes.
 ctx.ground=point=>groundY(ctx,point);
 ctx.textures=surfaceTextures(assets,ctx.markDirty,texture=>failedTexture(ctx,texture));
 return ctx;
}
