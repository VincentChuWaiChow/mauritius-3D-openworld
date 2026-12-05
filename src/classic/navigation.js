// Opening places, camera framing and the camera's coverage limits.
import { configureShadows } from './appearance.js';
import { fetchJSON, parseOSM } from './data-source.js';
import { DESTINATIONS, setCameraFrame } from './experience.js';
import { installBuildings, loadBuildings } from './live-buildings.js';
import { reportState, setPanel, setStatus, updateLocationUI } from './page-ui.js';
import { clearPlaceMarkers, setDestinationMarkers } from './place-markers.js';
import { clearTiles, loadMapTiles, sampleGround } from './terrain-tiles.js';
import { clamp, inverseProject, metersPerTile } from './tile-math.js';
import { bundledKey, createVectorScene, disposeGroup as clearGroup, localBounds } from './vector-scene.js';
import * as THREE from 'three';
export async function goTo(ctx, place) {
  const loadSerial = ++ctx.serial;
  ctx.buildingRequest++;
  ctx.abortBuildings?.abort();
  ctx.sceneAbort?.abort();
  ctx.sceneAbort = new AbortController();
  ctx.current = place;
  ctx.liveElements = null;
  const key = bundledKey(place);
  ctx.vectorMode = Boolean(key);
  ctx.coverage = ctx.vectorMode ? null : { minX: -1600, maxX: 1600, minZ: -1600, maxZ: 1600 };
  if (!ctx.vectorMode && place.zoom < 14) ctx.coverage = { minX: -15000, maxX: 15000, minZ: -15000, maxZ: 15000 };
  ctx.mapCenter = { lat: place.lat, lon: place.lon };
  ctx.buildingsLoaded = false;
  ctx.renderer.domElement.dataset.buildings = '0';
  ctx.renderer.domElement.dataset.scene = ctx.vectorMode ? key : 'live';
  clearTiles(ctx); clearGroup(ctx.vectorGroup, true); clearGroup(ctx.buildingGroup); clearPlaceMarkers(ctx);
  ctx.retryButton.hidden = true;
  document.querySelector('#relief').disabled = ctx.vectorMode;
  document.querySelector('#reliefText').textContent = ctx.vectorMode ? 'Flat scene' : `${ctx.terrainRelief.toFixed(1)}×`;
  ctx.scene.fog.density = ctx.vectorMode ? 0 : place.zoom >= 14 ? 0.000045 : 0.000013;
  updateLocationUI(ctx, place);
  for (const panel of ['layers', 'help']) setPanel(panel, false);
  ctx.viewState = { map: `Opening ${place.name}…`, buildings: '' }; reportState(ctx);
  resetCamera(ctx, place);
  if (key) {
    try {
      const base = `${import.meta.env.BASE_URL}data/`;
      const [coast, data] = await Promise.all([
        ctx.coastlineData || fetchJSON(`${base}coastline.json`, { signal: ctx.sceneAbort.signal }),
        key === 'coastline' ? Promise.resolve(null) : fetchJSON(`${base}${key}.json`, { signal: ctx.sceneAbort.signal }).then(parseOSM),
      ]);
      if (loadSerial !== ctx.serial) return;
      if (!Array.isArray(coast.rings) || !coast.rings.length) throw new Error('Missing coastline');
      ctx.coastlineData = coast;
      const world = createVectorScene(coast, data?.elements || [], place, ctx.palette);
      ctx.vectorGroup.add(...world.children);
      ctx.coverage = data ? localBounds(data.bounds, place) : { minX: -26000, maxX: 26000, minZ: -30000, maxZ: 30000 };
      const count = data ? installBuildings(ctx, data.elements, place) : 0;
      if (!data) setDestinationMarkers(ctx, place);
      ctx.viewState = { map: data ? `${count.toLocaleString()} real footprints · Flat illustrated terrain` : 'Choose a town pin to explore its streets', buildings: '' };
      reportState(ctx); configureShadows(ctx, place.zoom);
    } catch (error) {
      if (error.name === 'AbortError' || loadSerial !== ctx.serial) return;
      setStatus(ctx, 'Scene could not load. Check your connection and retry.');
      ctx.retryButton.hidden = false;
    }
    return;
  }
  // Live scenery is optional; buildings never wait for raster/DEM requests.
  const buildingTask = loadBuildings(ctx, place, loadSerial);
  const { failed, completed, terrain } = await loadMapTiles(ctx, place, loadSerial);
  if (loadSerial !== ctx.serial) return;
  ctx.viewState.map = failed === completed ? 'Map tiles unavailable' : failed ? 'Some map tiles unavailable' : 'Live map ready';
  if (!terrain.succeeded) ctx.viewState.map += ' · Elevation unavailable';
  if (failed) ctx.retryButton.hidden = false;
  ctx.controls.target.y = sampleGround(ctx, place.lat, place.lon) * ctx.terrainRelief;
  reportState(ctx);
  await buildingTask;
}
export function focusOnWorldPoint(ctx, point) {
  const coords = inverseProject(ctx, point.x, point.z);
  if (ctx.vectorMode && ctx.current.zoom < 14) { exploreNearest(ctx, coords); return; }
  goTo(ctx, {
    name: `Custom ${coords.lat.toFixed(4)}°, ${coords.lon.toFixed(4)}°`,
    lat: clamp(coords.lat, -85, 85),
    lon: clamp(coords.lon, -180, 180),
    zoom: 15,
  });
}
export function groundAt(ctx, clientX, clientY) {
  const canvasRect = ctx.renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((clientX - canvasRect.left) / canvasRect.width) * 2 - 1,
    -((clientY - canvasRect.top) / canvasRect.height) * 2 + 1,
  );
  ctx.raycaster.setFromCamera(pointer, ctx.camera);
  const land = ctx.raycaster.intersectObjects(ctx.mapGroup.children, false);
  return land.length ? land[0].point : ctx.raycaster.ray.intersectPlane(ctx.groundPlane, new THREE.Vector3());
}
export function resetCamera(ctx, place, size = metersPerTile(place.lat, place.zoom)) {
  // Consume pending drag inertia before assigning the new frame. Otherwise
  // OrbitControls continues rotating/panning after a reset or location change.
  const damping = ctx.controls.enableDamping;
  ctx.controls.enableDamping = false;
  ctx.controls.update();
  ctx.controls.enableDamping = damping;
  ctx.frameHeight = place === DESTINATIONS.mauritius
    ? Math.max(110000, 60000 / (window.innerWidth / window.innerHeight))
    : size * (place.zoom >= 14 ? .60 : 4.7);
  ctx.camera.zoom = 1;
  setCameraFrame(ctx.camera, ctx.frameHeight, window.innerWidth / window.innerHeight);
  ctx.controls.target.set(0, sampleGround(ctx, place.lat, place.lon) * ctx.terrainRelief, 0);
  ctx.camera.position.copy(ctx.controls.target).add(place === DESTINATIONS.mauritius
    ? new THREE.Vector3(0, size * 4, size * .6)
    : new THREE.Vector3(-size * .85, size * 1.3, -size * 1.5));
  ctx.controls.autoRotate = false;
  ctx.camera.lookAt(ctx.controls.target);
  ctx.controls.update();
  document.querySelector('#tilt').setAttribute('aria-pressed', 'false');
}
export function exploreNearest(ctx, coords = inverseProject(ctx, ctx.controls.target.x, ctx.controls.target.z)) {
  const town = ['portLouis', 'grandBaie', 'mahebourg', 'tamarin'].map(key => DESTINATIONS[key])
    .sort((a, b) => Math.hypot(a.lat-coords.lat, a.lon-coords.lon) - Math.hypot(b.lat-coords.lat, b.lon-coords.lon))[0];
  goTo(ctx, town);
}
// Keep the camera target on loaded geography, preserving its heading and altitude.
export function constrainCamera(ctx) {
  if (!ctx.coverage) return;
  const x = clamp(ctx.controls.target.x, ctx.coverage.minX, ctx.coverage.maxX);
  const z = clamp(ctx.controls.target.z, ctx.coverage.minZ, ctx.coverage.maxZ);
  ctx.camera.position.x += x - ctx.controls.target.x; ctx.camera.position.z += z - ctx.controls.target.z;
  ctx.controls.target.x = x; ctx.controls.target.z = z;
}
