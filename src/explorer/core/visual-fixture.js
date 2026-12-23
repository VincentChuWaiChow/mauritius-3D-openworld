// Opt-in DEV-only capture controls. No new lighting or geographic data is implied.
import {fitCameraDepth,goRegion,MAX_VIEW,setCameraMode,setView,view} from '../camera/view.js';
import {project} from './geo.js';
import {vector} from './geometry.js';
import {followSun} from '../render/daylight.js';
import {resize} from './resize.js';
import {trackDetail,viewportKeys} from '../streaming/track-detail.js';
import {$} from '../ui/dom.js';
import {THEMES} from '../world/style.js';

const fail = () => { throw new TypeError('Invalid Phase A visual fixture'); };
const finite = (values, size) => Array.isArray(values) && values.length === size && [...values].every(Number.isFinite);
const onlineLayers = ['terrain-enabled', 'weather-enabled', 'flow-enabled', 'marine-enabled'];

export function fixturePose(fixture, poseId, theme) {
  const bounds = fixture?.district?.bounds, scene = fixture?.scene;
  if (fixture?.version !== 1 || !finite(bounds, 4)) fail();
  const [west, south, east, north] = bounds;
  if (west < 57.49 || east > 57.51 || south < -20.17 || north > -20.15 || west >= east || south >= north) fail();
  if (scene?.heightScale !== 1 || scene.animationTimeMs !== 0) fail();
  for (const key of ['terrain', 'weather', 'liveTraffic', 'marine', 'cars', 'labels']) {
    if (scene[key] !== false) fail();
  }
  if (!['little', 'dusk'].includes(theme) || !Array.isArray(fixture.themes) || !fixture.themes.includes(theme)) fail();
  if (!Array.isArray(fixture.poses) || !fixture.poses.length) fail();
  const ids = new Set();
  for (const pose of fixture.poses) {
    if (typeof pose?.id !== 'string' || !pose.id || ids.has(pose.id)) fail();
    ids.add(pose.id);
    if (!finite(pose.target, 2) || !finite(pose.offset, 3)) fail();
    if (pose.target[0] < west || pose.target[0] > east || pose.target[1] < south || pose.target[1] > north) fail();
    if (!Number.isFinite(pose.view) || pose.view < 3 || pose.view > 120 || pose.offset[1] <= 0 || Math.hypot(...pose.offset) > 1000) fail();
  }
  const pose = fixture.poses.find(p => p.id === poseId);
  if (!pose) fail();
  return {id: pose.id, target: [...pose.target], offset: [...pose.offset], view: pose.view, theme};
}

export function readVisualState(ctx) {
  let pendingTextures = 0;
  ctx.root.traverse(o => { if (o.material?.map && !o.material.map.image?.complete) pendingTextures++; });
  const keys = viewportKeys(ctx);
  const coverage = !!keys?.length && !!ctx.renderedStreet?.tileKeys && keys.every(key => ctx.renderedStreet.tileKeys.has(key));
  const camera = ctx.camera;
  return {
    ready: coverage && !ctx.streetRequest && !ctx.animation && ctx.desiredView === null && !pendingTextures && !ctx.dirty,
    streetPending: !!ctx.streetRequest, pendingTextures,
    tileKeys: ctx.renderedStreet ? [...ctx.renderedStreet.tileKeys].sort() : [],
    tilePaths: Object.fromEntries([...(ctx.renderedStreet?.tileKeys??[])].map(key=>[key,ctx.assets+(ctx.streetTileOverrides?.[key]??'tiles/'+key+'.json')])),
    pilotTiles: ctx.renderedStreet?.pilotTileCount??0, pilotFallbackTiles: ctx.renderedStreet?.pilotFallbackCount??0,
    parkCount: ctx.renderedStreet?.parks.length??0,
    geometryWarnings: ctx.buildingHits.filter(hit=>hit.heightInfo?.issue).map(hit=>({id:hit.b.id,issue:hit.heightInfo.issue})),
    cachedTiles: ctx.tileStore.cache.size, buildingCount: ctx.buildingHits.length,
    software: ctx.software, theme: ctx.themeId, heightScale: ctx.heightScale, motionTime: ctx.motionTime,
    camera: {position: camera.position.toArray(), target: ctx.controls.target.toArray(), view: view(ctx), span: ctx.span,
      zoom: camera.zoom, left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom, near: camera.near, far: camera.far},
    lighting: {background: ctx.scene.background.getHexString(), sunColor: ctx.sun.color.getHexString(),
      sunPosition: ctx.sun.position.toArray(), sunTarget: ctx.sun.target.position.toArray(), sunIntensity: ctx.sun.intensity,
      shadow: {mapSize: ctx.sun.shadow.mapSize.toArray(), bias: ctx.sun.shadow.bias,
        camera: Object.fromEntries(['left','right','top','bottom','near','far'].map(key => [key, ctx.sun.shadow.camera[key]]))},
      ambient: ctx.scene.children.filter(o => o.isHemisphereLight).map(o => ({color: o.color.getHexString(), ground: o.groundColor.getHexString(), intensity: o.intensity})),
      exposure: ctx.renderer.toneMappingExposure ?? null, toneMapping: ctx.renderer.toneMapping ?? null, outputColorSpace: ctx.renderer.outputColorSpace ?? null},
    rasterSize: [ctx.renderer.domElement.width, ctx.renderer.domElement.height],
    layers: Object.fromEntries([...document.querySelectorAll('[data-layer]')].map(input => [input.dataset.layer, input.checked])),
    onlineLayers: Object.fromEntries(onlineLayers.map(id => [id, $(id).checked])),
    renderer: ctx.software ? null : {calls: ctx.renderer.info.render.calls, triangles: ctx.renderer.info.render.triangles, memory: {...ctx.renderer.info.memory}},
  };
}

export function installVisualFixture(ctx, systems, host = window) {
  host.__MU_VISUAL__ = Object.freeze({
    apply(fixture, poseId, theme = 'little') {
      const preset = fixturePose(fixture, poseId, theme);
      if (!ctx.reducedMotion.matches) throw Error('Visual fixtures require prefers-reduced-motion: reduce');
      for (const id of onlineLayers) {
        const input = $(id);
        if (input.checked) { input.checked = false; input.dispatchEvent(new Event('change')); }
      }
      for (const input of document.querySelectorAll('[data-layer]')) input.checked = input.dataset.layer !== 'traffic';
      $('labels-check').checked = false;
      $('height').value = '1'; $('height-value').value = '1×'; ctx.heightScale = 1;
      $('theme').value = preset.theme; ctx.themeId = preset.theme; Object.assign(ctx.colors, THEMES[preset.theme]);
      ctx.scene.background.set(ctx.colors.water);
      goRegion(ctx, 'port-louis', false);
      ctx.animation = null; ctx.desiredView = null; ctx.anchor = null; ctx.held.clear();
      ctx.motionTime = 0; ctx.previousFrame = null; ctx.lastCarTime = -Infinity;
      ctx.span = preset.view; resize(ctx); ctx.controls.minZoom = ctx.span / MAX_VIEW; ctx.controls.maxZoom = ctx.span / 3; setView(ctx, ctx.span);
      const point = project(preset.target), target = vector(point.x, 0, point.z);
      ctx.controls.target.copy(target); ctx.camera.position.copy(target).add(vector(...preset.offset));
      ctx.controls.update(); fitCameraDepth(ctx); followSun(ctx); setCameraMode(ctx, 'free');
      ctx.lastCheck = 0; ctx.markDirty(); void trackDetail(ctx, systems);
    },
    read: () => readVisualState(ctx),
  });
}
