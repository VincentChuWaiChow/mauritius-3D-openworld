// Everything the classic map shares: state, renderer, camera, lights, scene
// groups, tile and building materials, and the page elements it updates.
import { DEFAULT_DESTINATION, DEFAULT_PALETTE, DESTINATIONS, renderExperience } from './experience.js';
import { seaFragmentShader, seaVertexShader } from './map-shaders.js';
import { createTexturedBuildingMaterial } from './materials.js';
import { setStatus } from './page-ui.js';
import { PALETTES } from './palettes.js';
import { TerrainCache } from './terrain.js';
import { createWebGLRenderer } from '../shared/webgl-renderer.js';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
export async function createContext() {
  const ctx = {};
  // Island overview uses z11: 5x5 visible raster tiles cover the main island.
  // Detailed town views use z15: tiles and buildings are requested only on demand.
  ctx.paletteName = DEFAULT_PALETTE;
  ctx.palette = PALETTES[ctx.paletteName];
  ctx.current = DESTINATIONS[DEFAULT_DESTINATION];
  ctx.serial = 0;
  ctx.abortBuildings = null;
  ctx.buildingsEnabled = true;
  ctx.buildingsLoaded = false;
  ctx.shadowEnabled = true;
  ctx.heightScale = 2.5; // Visual exaggeration of the OSM or estimated building heights.
  ctx.terrainRelief = 1; // Visual DEM exaggeration; each height still comes from the DEM.
  ctx.textureStrength = 0;
  ctx.terrainCache = new TerrainCache();
  ctx.mapCenter = { lat: ctx.current.lat, lon: ctx.current.lon };
  ctx.app = document.querySelector('#app');
  ctx.app.innerHTML = renderExperience(PALETTES);
  ctx.statusEl = document.querySelector('#status');
  ctx.destinationEl = document.querySelector('#destination');
  ctx.heightOutput = document.querySelector('#heightText');
  ctx.reliefOutput = document.querySelector('#reliefText');
  ctx.surfaceOutput = document.querySelector('#surfaceText');
  ctx.vectorMode = true;
  ctx.coverage = null;
  ctx.coastlineData = null;
  ctx.sceneAbort = null;
  ctx.viewState = { map: '', buildings: '' };
  ctx.retryButton = document.querySelector('#retry');
  ctx.buildingRequest = 0;
  ctx.scene = new THREE.Scene();
  ctx.scene.background = new THREE.Color(ctx.palette.sky);
  ctx.scene.fog = new THREE.FogExp2(ctx.palette.fog, 0.000014);
  ctx.renderer = undefined;
  try {
    ctx.renderer = await createWebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    console.error('WebGL renderer unavailable', error);
    setStatus(ctx, 'WebGL2 is required. Enable hardware acceleration in your browser.');
    throw error;
  }
  ctx.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  ctx.renderer.setSize(window.innerWidth, window.innerHeight);
  ctx.renderer.outputColorSpace = THREE.SRGBColorSpace;
  ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
  ctx.renderer.toneMappingExposure = ctx.palette.exposure;
  ctx.renderer.shadowMap.enabled = true;
  ctx.renderer.shadowMap.type = THREE.PCFShadowMap;
  ctx.app.appendChild(ctx.renderer.domElement);
  ctx.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 600000);
  ctx.frameHeight = 1100;
  ctx.controls = new MapControls(ctx.camera, ctx.renderer.domElement);
  ctx.controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  ctx.controls.dampingFactor = 0.075;
  ctx.controls.screenSpacePanning = false;
  ctx.renderer.domElement.tabIndex = 0;
  ctx.renderer.domElement.setAttribute('aria-label', 'Explore Mauritius map. Drag or use arrow keys to move; scroll to zoom.');
  ctx.renderer.domElement.addEventListener('pointerdown', () => ctx.renderer.domElement.focus({ preventScroll: true }));
  ctx.controls.listenToKeyEvents(ctx.renderer.domElement);
  ctx.controls.minZoom = 0.55;
  ctx.controls.maxZoom = 8;
  ctx.controls.maxPolarAngle = Math.PI * 0.49;
  ctx.hemisphere = new THREE.HemisphereLight(ctx.palette.hemisphereSky, ctx.palette.hemisphereGround, ctx.palette.ambientIntensity);
  ctx.scene.add(ctx.hemisphere);
  ctx.sun = new THREE.DirectionalLight(ctx.palette.sun, ctx.palette.sunIntensity);
  ctx.sun.position.set(-7000, 12000, 4500);
  ctx.sun.target.position.set(0, 0, 0);
  ctx.sun.castShadow = true;
  ctx.sun.shadow.mapSize.set(2048, 2048);
  ctx.sun.shadow.camera.near = 100;
  ctx.sun.shadow.camera.far = 45000;
  ctx.sun.shadow.normalBias = 0.02;
  ctx.sun.shadow.bias = -0.00008;
  ctx.sun.shadow.radius = 2.5;
  ctx.scene.add(ctx.sun, ctx.sun.target);
  ctx.mapGroup = new THREE.Group();
  ctx.buildingGroup = new THREE.Group();
  ctx.vectorGroup = new THREE.Group();
  ctx.scene.add(ctx.mapGroup, ctx.buildingGroup, ctx.vectorGroup);
  // Every terrain tile has a transparent receiver with the exact same relief.
  // Unlike a flat shadow plane, building shadows adhere to the ground surface.
  ctx.groundShadowMaterial = new THREE.ShadowMaterial({
    color: '#132d29', opacity: .28, depthWrite: false,
  });
  // Keep the shader's map path active without downloading atlases at 0% detail.
  ctx.blankAtlas = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  ctx.blankAtlas.needsUpdate = true;
  ctx.atlases = null;
  // Uniform references are shared across all tile shaders. Recoloring a map
  // only updates these colors; it never requires another tile download.
  ctx.tileUniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uLand: { value: new THREE.Color(ctx.palette.land) },
    uWater: { value: new THREE.Color(ctx.palette.lagoon) },
    uDeepWater: { value: new THREE.Color(ctx.palette.ocean) },
    uPark: { value: new THREE.Color(ctx.palette.vegetation) },
    uRoad: { value: new THREE.Color(ctx.palette.roads) },
    uOriginal: { value: ctx.palette.originalTiles ? 1 : 0 },
    uIllustrated: { value: ctx.palette.illustrated ? 1 : 0 },
    uSurfaceAtlas: { value: ctx.blankAtlas },
    uTextureStrength: { value: ctx.textureStrength },
    uChamarel: { value: new THREE.Vector2() },
  };
  ctx.oceanTime = { value: 0 };
  ctx.ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(900000, 900000),
    new THREE.ShaderMaterial({
      depthWrite: false,
      vertexShader: seaVertexShader,
      fragmentShader: seaFragmentShader,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uWater: ctx.tileUniforms.uDeepWater, uTime: ctx.oceanTime, uIllustrated: ctx.tileUniforms.uIllustrated,
      },
      fog: true,
    }),
  );
  // The ocean is a backdrop, never an occluder of the nearly coplanar island.
  // This avoids depth precision cracks on large, flat overview triangles.
  ctx.ocean.renderOrder = -10;
  ctx.ocean.rotation.x = -Math.PI / 2;
  ctx.ocean.position.y = -2;
  ctx.scene.add(ctx.ocean);
  ctx.buildingMaterial = createTexturedBuildingMaterial(ctx.blankAtlas, ctx.palette);
  ctx.tileLoader = new THREE.TextureLoader();
  ctx.tileLoader.setCrossOrigin('anonymous');
  ctx.liveElements = null;
  ctx.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  ctx.raycaster = new THREE.Raycaster();
  ctx.markerLayer = document.querySelector('#markersLayer');
  ctx.popover = document.querySelector('#placePopover');
  ctx.placeMarkers = [];
  ctx.projectedMarker = new THREE.Vector3();
  ctx.clock = new THREE.Clock();
  return ctx;
}
