// Town pins and named-building pins, projected each frame.
import { projectLocal } from './buildings.js';
import { DESTINATIONS } from './experience.js';
import { goTo } from './navigation.js';
import { sampleGround } from './terrain-tiles.js';
export function clearPlaceMarkers(ctx) {
  ctx.placeMarkers = [];
  ctx.markerLayer.replaceChildren();
  ctx.popover.hidden = true;
}
export function setDestinationMarkers(ctx, place) {
  clearPlaceMarkers(ctx);
  for (const key of ['portLouis', 'grandBaie', 'mahebourg', 'tamarin']) {
    const town = DESTINATIONS[key];
    const point = projectLocal(town.lat, town.lon, place.lat, place.lon);
    const button = document.createElement('button');
    button.className = 'placePin townPin'; button.textContent = town.name;
    button.setAttribute('aria-label', `Explore ${town.name}`);
    button.addEventListener('click', () => goTo(ctx, town));
    ctx.markerLayer.appendChild(button);
    ctx.placeMarkers.push({ ...point, lat: town.lat, lon: town.lon, button });
  }
}
export function setPlaceMarkers(ctx, elements, place) {
  clearPlaceMarkers(ctx);
  // Only name actual downloaded buildings; no invented landmarks or random pins.
  const named = (elements || []).filter(el => el.type === 'way' && el.tags?.name && el.geometry?.length);
  for (const el of named) {
    const lat = el.geometry.reduce((sum, p) => sum + p.lat, 0) / el.geometry.length;
    const lon = el.geometry.reduce((sum, p) => sum + p.lon, 0) / el.geometry.length;
    const point = projectLocal(lat, lon, place.lat, place.lon);
    if (Math.hypot(point.x, point.z) > 900 || ctx.placeMarkers.some(p => Math.hypot(p.x - point.x, p.z - point.z) < 100)) continue;
    const button = document.createElement('button');
    button.className = 'placePin';
    button.setAttribute('aria-label', el.tags.name);
    button.title = el.tags.name;
    button.innerHTML = '<span aria-hidden="true"></span>';
    button.addEventListener('click', () => {
      ctx.popover.textContent = `${el.tags.name} · OpenStreetMap place`;
      ctx.popover.hidden = false;
    });
    ctx.markerLayer.appendChild(button);
    ctx.placeMarkers.push({ ...point, lat, lon, button });
    if (ctx.placeMarkers.length === 8) break;
  }
}
export function updatePlaceMarkers(ctx) {
  const occupied = [];
  for (const marker of ctx.placeMarkers) {
    ctx.projectedMarker.set(marker.x, sampleGround(ctx, marker.lat, marker.lon) * ctx.terrainRelief + 40, marker.z).project(ctx.camera);
    const x = (ctx.projectedMarker.x * .5 + .5) * window.innerWidth;
    const y = (-ctx.projectedMarker.y * .5 + .5) * window.innerHeight;
    const visible = ctx.projectedMarker.z > -1 && ctx.projectedMarker.z < 1 && x > 30 && x < window.innerWidth - 70 && y > 120 && y < window.innerHeight - 180 && !occupied.some(p => Math.hypot(p.x - x, p.y - y) < 48);
    marker.button.hidden = !visible;
    if (visible) {
      marker.button.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
      occupied.push({ x, y });
    }
  }
}
