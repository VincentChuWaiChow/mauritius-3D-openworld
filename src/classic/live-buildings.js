// Live Overpass buildings for places without a bundled snapshot.
import { createBuildingBatches } from './buildings.js';
import { fetchJSON, parseOSM } from './data-source.js';
import { reportState } from './page-ui.js';
import { setPlaceMarkers } from './place-markers.js';
import { sampleGround } from './terrain-tiles.js';
import { disposeGroup as clearGroup } from './vector-scene.js';
export function installBuildings(ctx, elements, place) {
  clearGroup(ctx.buildingGroup);
  const { meshes, count } = createBuildingBatches(elements.filter(el => el.tags?.building), place, ctx.palette, ctx.buildingMaterial,
    (lat, lon) => sampleGround(ctx, lat, lon), ctx.terrainRelief, ctx.heightScale);
  ctx.buildingGroup.add(...meshes);
  setPlaceMarkers(ctx, elements.filter(el => el.tags?.building), place);
  ctx.buildingGroup.visible = ctx.buildingsEnabled;
  ctx.buildingsLoaded = true;
  ctx.renderer.domElement.dataset.buildings = String(count);
  return count;
}
export async function loadBuildings(ctx, place, loadSerial) {
  const request = ++ctx.buildingRequest;
  ctx.abortBuildings?.abort();
  if (ctx.vectorMode) return;
  if (!ctx.buildingsEnabled || place.zoom < 14) {
    ctx.viewState.buildings = place.zoom < 14 ? 'Choose a town for 3D detail' : 'Buildings hidden';
    reportState(ctx);
    return;
  }
  const span = .022;
  const query = `[out:json][timeout:10];way[building](${place.lat-span},${place.lon-span},${place.lat+span},${place.lon+span});out tags geom;`;
  ctx.viewState.buildings = 'Loading live buildings…'; reportState(ctx);
  ctx.abortBuildings = new AbortController();
  try {
    const result = parseOSM(await fetchJSON('https://overpass-api.de/api/interpreter', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`, signal: ctx.abortBuildings.signal,
    }));
    if (loadSerial !== ctx.serial || request !== ctx.buildingRequest) return;
    ctx.liveElements = result.elements;
    const count = installBuildings(ctx, ctx.liveElements, place);
    ctx.viewState.buildings = count ? `${count.toLocaleString()} real footprints` : 'No buildings found here';
    reportState(ctx);
  } catch (error) {
    if (error.name === 'AbortError' || loadSerial !== ctx.serial || request !== ctx.buildingRequest) return;
    ctx.viewState.buildings = 'Live buildings unavailable. Retry or choose a featured town';
    ctx.retryButton.hidden = false; reportState(ctx);
  }
}
