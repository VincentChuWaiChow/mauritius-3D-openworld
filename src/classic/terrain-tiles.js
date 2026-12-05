// Live OSM raster tiles draped over DEM terrain, and relief changes.
import { configureShadows } from './appearance.js';
import { projectLocal, rescaleBuildingBatches } from './buildings.js';
import { installBuildings } from './live-buildings.js';
import { mapFragmentShader, mapVertexShader } from './map-shaders.js';
import { tileToLat, tileToLon } from './terrain.js';
import { lat2tile, lon2tile } from './tile-math.js';
import * as THREE from 'three';
export function sampleGround(ctx, lat, lon) { return ctx.vectorMode ? 0 : ctx.terrainCache.sample(lat, lon); }
export function clearTiles(ctx) {
  for (const tile of [...ctx.mapGroup.children]) {
    const tex = tile.material.uniforms.uMap.value;
    tile.geometry.dispose();
    tile.material.dispose();
    tex.dispose();
    ctx.mapGroup.remove(tile);
  }
}
function buildTerrainGeometry(ctx, x, y, z, place) {
  const segments = z >= 14 ? 26 : 52;
  const positions = [], uvs = [], elevations = [], faces = [];
  for (let row = 0; row <= segments; row++) {
    const lat = tileToLat(y + row / segments, z);
    for (let col = 0; col <= segments; col++) {
      const lon = tileToLon(x + col / segments, z);
      const point = projectLocal(lat, lon, place.lat, place.lon);
      const meters = ctx.terrainCache.sample(lat, lon);
      positions.push(point.x, meters * ctx.terrainRelief, point.z);
      uvs.push(col / segments, 1 - row / segments);
      elevations.push(meters);
    }
  }
  const stride = segments + 1;
  for (let row = 0; row < segments; row++) {
    for (let col = 0; col < segments; col++) {
      const a = row * stride + col;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      faces.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(faces);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('elevation', new THREE.Float32BufferAttribute(elevations, 1));
  geo.computeVertexNormals();
  return geo;
}
function rebuildTerrainTiles(ctx, place) {
  for (const tile of ctx.mapGroup.children) {
    const { x, y, zoom } = tile.userData;
    const old = tile.geometry;
    tile.geometry = buildTerrainGeometry(ctx, x, y, zoom, place);
    if (tile.children[0]) tile.children[0].geometry = tile.geometry;
    old.dispose();
  }
}
export function updateRelief(ctx) {
  for (const tile of ctx.mapGroup.children) {
    const geo = tile.geometry;
    const positions = geo.getAttribute('position');
    const elevation = geo.getAttribute('elevation');
    for (let i = 0; i < positions.count; i++) positions.setY(i, elevation.getX(i) * ctx.terrainRelief);
    positions.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  rescaleBuildingBatches(ctx.buildingGroup, ctx.terrainRelief, ctx.heightScale);
  ctx.controls.target.y = sampleGround(ctx, ctx.current.lat, ctx.current.lon) * ctx.terrainRelief;
  ctx.controls.update();
}
export async function loadMapTiles(ctx, place, loadSerial) {
  clearTiles(ctx);
  ctx.mapCenter = { lat: place.lat, lon: place.lon };
  const chamarel = projectLocal(-20.44065, 57.3739, place.lat, place.lon);
  ctx.tileUniforms.uChamarel.value.set(chamarel.x, chamarel.z);
  const { lat, lon, zoom } = place;
  const cx = lon2tile(lon, zoom), cy = lat2tile(lat, zoom);
  // 25 tiles maximum. No background prefetch or offline tile downloading.
  const radius = 2;
  const positions = [];
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      positions.push({ x: cx + dx, y: cy + dy, distance: dx * dx + dy * dy });
    }
  }
  positions.sort((a, b) => a.distance - b.distance);
  let cursor = 0;
  let completed = 0;
  let failed = 0;
  // Load elevation and the visible OSM raster tiles concurrently, to avoid
  // blocking the map while a terrain service is slow or unavailable.
  const terrainTask = ctx.terrainCache.prime(positions, zoom);
  const deadline = Date.now() + 10000;
  const workers = Array.from({ length: 5 }, async () => {
    while (cursor < positions.length && loadSerial === ctx.serial) {
      const { x, y } = positions[cursor++];
      if (Date.now() >= deadline) { failed++; completed++; continue; }
      await new Promise(resolve => {
        let settled = false;
        const finish = (error = false) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) failed++;
          completed++;
          resolve();
        };
        const timer = setTimeout(() => finish(true), Math.min(6000, deadline - Date.now()));
        ctx.tileLoader.load(
          `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`,
          texture => {
            if (settled) { texture.dispose(); return; }
            if (loadSerial === ctx.serial) {
              texture.colorSpace = THREE.SRGBColorSpace;
              texture.anisotropy = Math.min(ctx.renderer.capabilities.getMaxAnisotropy(), 8);
              const geometry = buildTerrainGeometry(ctx, x, y, zoom, place);
              const material = new THREE.ShaderMaterial({
                vertexShader: mapVertexShader,
                fragmentShader: mapFragmentShader,
                uniforms: { ...ctx.tileUniforms, uMap: { value: texture } },
                fog: true,
              });
              const tile = new THREE.Mesh(geometry, material);
              tile.userData = { x, y, zoom };
              tile.renderOrder = 1;
              // Share geometry between the terrain and its transparent receiver.
              const receiver = new THREE.Mesh(geometry, ctx.groundShadowMaterial);
              receiver.receiveShadow = true;
              receiver.visible = ctx.shadowEnabled && zoom >= 14;
              receiver.position.y = .09;
              receiver.renderOrder = 2;
              tile.add(receiver);
              ctx.mapGroup.add(tile);
            } else {
              texture.dispose();
            }
            finish();
          },
          undefined,
          () => finish(true),
        );
      });
    }
  });
  await Promise.all(workers);
  const terrain = await terrainTask;
  if (loadSerial === ctx.serial) {
    rebuildTerrainTiles(ctx, place);
    // Buildings may be ready before DEM; update their ground attributes once elevation settles.
    if (ctx.buildingsLoaded && ctx.liveElements) installBuildings(ctx, ctx.liveElements, place);
    configureShadows(ctx, zoom);
  }
  return { completed, failed, terrain };
}
