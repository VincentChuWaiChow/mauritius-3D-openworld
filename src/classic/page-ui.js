// Status line, place panel and the layers/help panels.
import { DESTINATIONS } from './experience.js';
export function setStatus(ctx, message) { ctx.statusEl.textContent = message; }
export function reportState(ctx) { setStatus(ctx, [ctx.viewState.map, ctx.viewState.buildings].filter(Boolean).join(' · ')); }
export function updateLocationUI(ctx, place) {
  const key = Object.keys(DESTINATIONS).find(key => DESTINATIONS[key] === place);
  // Custom focus positions have no matching preset: don't leave a stale town selected.
  ctx.destinationEl.value = key || '';
  document.querySelector('#go').disabled = !key;
  document.querySelector('#locationChip').textContent = `Exploring ${place.name}`;
  document.querySelector('#placeName').textContent = place.name.startsWith('Custom ') ? 'Somewhere new' : place.name;
  document.querySelector('#exploreNearest').hidden = place !== DESTINATIONS.mauritius;
  document.querySelector('#placeDescription').textContent = place.description || 'Take the scenic route. Explore the streets, landscape and little details of this corner of the island.';
  for (const button of document.querySelectorAll('[data-destination]')) {
    const selected = button.dataset.destination === key;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}
export function setPanel(name, open, restoreFocus = false) {
  document.querySelector(`#${name}Panel`).hidden = !open;
  document.querySelector(`#${name}Toggle`).setAttribute('aria-expanded', String(open));
  if (open && name === 'layers') document.querySelector('#layersClose').focus();
  if (!open && restoreFocus) document.querySelector(`#${name}Toggle`).focus();
}
