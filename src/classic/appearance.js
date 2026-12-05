// Palette changes, sun shadows and the on-demand texture atlases.
import { recolorBuildingBatches } from './buildings.js';
import { loadAtlases } from './materials.js';
import { PALETTES } from './palettes.js';
import { recolorVectorScene } from './vector-scene.js';
import * as THREE from 'three';
export function ensureAtlases(ctx) {
  if (ctx.atlases) return;
  ctx.atlases = loadAtlases();
  ctx.tileUniforms.uSurfaceAtlas.value = ctx.atlases.surface;
  ctx.buildingMaterial.map = ctx.atlases.buildings;
  ctx.buildingMaterial.needsUpdate = true;
  ctx.blankAtlas.dispose();
}
export function recolor(ctx, name) {
  ctx.paletteName = name;
  ctx.palette = PALETTES[name];
  if (!ctx.palette) return;
  const p = ctx.palette;
  document.body.classList.toggle('night', name === 'midnight');
  document.documentElement.style.setProperty('--accent', p.accent);
  ctx.scene.background.set(p.sky);
  ctx.scene.fog.color.set(p.fog);
  ctx.tileUniforms.uLand.value.set(p.land);
  ctx.tileUniforms.uWater.value.set(p.lagoon);
  ctx.tileUniforms.uDeepWater.value.set(p.ocean);
  ctx.tileUniforms.uPark.value.set(p.vegetation);
  ctx.tileUniforms.uRoad.value.set(p.roads);
  ctx.tileUniforms.uOriginal.value = p.originalTiles ? 1 : 0;
  ctx.tileUniforms.uIllustrated.value = p.illustrated ? 1 : 0;
  ctx.buildingMaterial.userData.illustrated.value = p.illustrated ? 1 : 0;
  ctx.tileUniforms.uTextureStrength.value = ctx.textureStrength * (name === 'midnight' ? .30 : 1);
  ctx.hemisphere.color.set(p.hemisphereSky);
  ctx.hemisphere.groundColor.set(p.hemisphereGround);
  ctx.hemisphere.intensity = p.ambientIntensity;
  ctx.sun.color.set(p.sun);
  ctx.sun.intensity = p.sunIntensity;
  ctx.renderer.toneMapping = p.illustrated ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  ctx.renderer.toneMappingExposure = p.exposure;
  ctx.buildingMaterial.emissive.set(p.buildingEmissive);
  ctx.buildingMaterial.userData.textureStrength.value = ctx.textureStrength * (name === 'midnight' ? .4 : 1);
  recolorBuildingBatches(ctx.buildingGroup, p);
  recolorVectorScene(ctx.vectorGroup, p, ctx.shadowEnabled);
  document.querySelector('#legendWater').style.background = p.lagoon;
  document.querySelector('#legendPark').style.background = p.vegetation;
  document.querySelector('#legendRoad').style.background = p.roads;
  for (const button of document.querySelectorAll('[data-palette]')) {
    const selected = button.dataset.palette === name;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}
export function configureShadows(ctx, zoom) {
  // Limit sun shadow coverage to a small local area. Shadowing an entire
  // 70-km island using a 2k texture produces blurry and expensive results.
  ctx.sun.castShadow = ctx.shadowEnabled && zoom >= 14;
  for (const tile of ctx.mapGroup.children) {
    if (tile.children[0]) tile.children[0].visible = ctx.sun.castShadow;
  }
  recolorVectorScene(ctx.vectorGroup, ctx.palette, ctx.sun.castShadow);
  const span = zoom >= 14 ? 2200 : 35000;
  const s = ctx.sun.shadow.camera;
  s.left = -span; s.right = span;
  s.top = span; s.bottom = -span;
  s.updateProjectionMatrix();
  ctx.renderer.shadowMap.needsUpdate = true;
}
