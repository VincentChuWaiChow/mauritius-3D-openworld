// Buttons, sliders, toggles, keyboard and window listeners.
import { configureShadows, ensureAtlases, recolor } from './appearance.js';
import { rescaleBuildingBatches } from './buildings.js';
import { DESTINATIONS, setCameraFrame } from './experience.js';
import { loadBuildings } from './live-buildings.js';
import { exploreNearest, focusOnWorldPoint, goTo, groundAt, resetCamera } from './navigation.js';
import { setPanel, setStatus } from './page-ui.js';
import { updateRelief } from './terrain-tiles.js';
import { clamp } from './tile-math.js';
import * as THREE from 'three';
export function setupControls(ctx) {
  for (const name of ['layers', 'help']) {
    document.querySelector(`#${name}Toggle`).addEventListener('click', () => {
      const open = document.querySelector(`#${name}Panel`).hidden;
      setPanel(name === 'layers' ? 'help' : 'layers', false);
      setPanel(name, open);
    });
  }
  document.querySelector('#layersClose').addEventListener('click', () => setPanel('layers', false, true));
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      for (const name of ['layers', 'help']) {
        if (!document.querySelector(`#${name}Panel`).hidden) setPanel(name, false, true);
      }
      ctx.popover.hidden = true;
    }
  });
  ctx.retryButton.addEventListener('click', () => goTo(ctx, ctx.current));
  document.querySelector('#exploreNearest').addEventListener('click', () => exploreNearest(ctx));
  document.querySelector('#wholeIsland').addEventListener('click', () => goTo(ctx, DESTINATIONS.mauritius));
  document.querySelector('#brandHome').addEventListener('click', event => {
    event.preventDefault();
    goTo(ctx, DESTINATIONS.mauritius);
  });
  for (const button of document.querySelectorAll('[data-destination]')) {
    button.addEventListener('click', () => goTo(ctx, DESTINATIONS[button.dataset.destination]));
  }
  for (const [id, factor] of [['zoomIn', 1.3], ['zoomOut', 1 / 1.3]]) {
    document.querySelector(`#${id}`).addEventListener('click', () => {
      if (factor < 1 && ctx.camera.zoom * factor <= ctx.controls.minZoom && ctx.current.zoom >= 14) { goTo(ctx, DESTINATIONS.mauritius); return; }
      if (factor > 1 && ctx.current === DESTINATIONS.mauritius && ctx.camera.zoom >= 1.5) { exploreNearest(ctx); return; }
      ctx.camera.zoom = clamp(ctx.camera.zoom * factor, ctx.controls.minZoom, ctx.controls.maxZoom);
      ctx.camera.updateProjectionMatrix();
    });
  }
  document.querySelector('#rotate').addEventListener('click', () => {
    ctx.camera.position.sub(ctx.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4).add(ctx.controls.target);
    ctx.controls.update();
  });
  document.querySelector('#tilt').addEventListener('click', event => {
    const top = event.currentTarget.getAttribute('aria-pressed') !== 'true';
    const distance = ctx.camera.position.distanceTo(ctx.controls.target);
    const offset = top ? new THREE.Vector3(0, 1, .001) : new THREE.Vector3(-.85, 1.3, -1.5).normalize();
    ctx.camera.position.copy(ctx.controls.target).addScaledVector(offset, distance);
    ctx.controls.update();
    event.currentTarget.setAttribute('aria-pressed', String(top));
  });
  document.querySelector('#markers').addEventListener('change', event => {
    ctx.markerLayer.hidden = !event.target.checked;
    ctx.popover.hidden = true;
  });
  document.querySelector('#go').addEventListener('click', () => {
    if (DESTINATIONS[ctx.destinationEl.value]) goTo(ctx, DESTINATIONS[ctx.destinationEl.value]);
  });
  ctx.destinationEl.addEventListener('change', () => goTo(ctx, DESTINATIONS[ctx.destinationEl.value]));
  document.querySelector('#reset').addEventListener('click', () => resetCamera(ctx, ctx.current));
  document.querySelector('#center').addEventListener('click', () => {
    const point = groundAt(ctx, window.innerWidth / 2, window.innerHeight / 2);
    if (point) focusOnWorldPoint(ctx, point);
  });
  ctx.renderer.domElement.addEventListener('dblclick', event => {
    const point = groundAt(ctx, event.clientX, event.clientY);
    if (point) focusOnWorldPoint(ctx, point);
  });
  for (const button of document.querySelectorAll('[data-palette]')) {
    button.addEventListener('click', () => recolor(ctx, button.dataset.palette));
  }
  document.querySelector('#height').addEventListener('input', event => {
    ctx.heightScale = Number(event.target.value);
    ctx.heightOutput.textContent = `${ctx.heightScale.toFixed(1)}×`;
    rescaleBuildingBatches(ctx.buildingGroup, ctx.terrainRelief, ctx.heightScale);
  });
  document.querySelector('#relief').addEventListener('input', event => {
    ctx.terrainRelief = Number(event.target.value);
    ctx.reliefOutput.textContent = `${ctx.terrainRelief.toFixed(1)}×`;
    updateRelief(ctx);
  });
  document.querySelector('#surfaceDetail').addEventListener('input', event => {
    ctx.textureStrength = Number(event.target.value) / 100;
    if (ctx.textureStrength > 0) ensureAtlases(ctx);
    ctx.surfaceOutput.textContent = `${Math.round(ctx.textureStrength * 100)}%`;
    ctx.tileUniforms.uTextureStrength.value = ctx.textureStrength * (ctx.paletteName === 'midnight' ? .30 : 1);
    ctx.buildingMaterial.userData.textureStrength.value = ctx.textureStrength * (ctx.paletteName === 'midnight' ? .4 : 1);
  });
  document.querySelector('#buildings').addEventListener('change', event => {
    ctx.buildingsEnabled = event.target.checked;
    ctx.buildingGroup.visible = ctx.buildingsEnabled;
    if (ctx.buildingsEnabled && !ctx.buildingsLoaded && ctx.current.zoom >= 14) loadBuildings(ctx, ctx.current, ctx.serial);
  });
  document.querySelector('#shadows').addEventListener('change', event => {
    ctx.shadowEnabled = event.target.checked;
    configureShadows(ctx, ctx.current.zoom);
  });
  document.querySelector('#snapshot').addEventListener('click', () => {
    // Synchronously render before reading the framebuffer; don't need to retain
    // the drawing buffer during the normal animation loop.
    try {
      ctx.renderer.render(ctx.scene, ctx.camera);
      const anchor = document.createElement('a');
      anchor.download = `mauritius-${ctx.paletteName}-${Date.now()}.png`;
      anchor.href = ctx.renderer.domElement.toDataURL('image/png');
      anchor.click();
    } catch (error) {
      console.error(error);
      setStatus(ctx, 'Cannot export screenshot in this browser. Check WebGL and cross-origin tile permissions.');
    }
  });
  window.addEventListener('resize', () => {
    if (ctx.current === DESTINATIONS.mauritius) ctx.frameHeight = Math.max(110000, 60000 / (window.innerWidth / window.innerHeight));
    setCameraFrame(ctx.camera, ctx.frameHeight, window.innerWidth / window.innerHeight);
    ctx.renderer.setSize(window.innerWidth, window.innerHeight);
    ctx.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  });
}
