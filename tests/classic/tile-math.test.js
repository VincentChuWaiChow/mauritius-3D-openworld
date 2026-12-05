import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp, inverseProject, lat2tile, lon2tile, metersPerTile } from '../../src/classic/tile-math.js';
import { latToTile, lonToTile } from '../../src/classic/terrain.js';
import { projectLocal } from '../../src/classic/buildings.js';
import { DESTINATIONS } from '../../src/classic/experience.js';

test('raster tile indices agree with the terrain sampler for every destination', () => {
  for (const place of Object.values(DESTINATIONS)) {
    for (const zoom of [11, 12, 15]) {
      assert.equal(lon2tile(place.lon, zoom), Math.floor(lonToTile(place.lon, zoom)), `${place.name} x at z${zoom}`);
      assert.equal(lat2tile(place.lat, zoom), Math.floor(latToTile(place.lat, zoom)), `${place.name} y at z${zoom}`);
    }
  }
});

test('tile size follows the equator circumference and shrinks with latitude', () => {
  assert.equal(metersPerTile(0, 0), 40075016.686);
  assert.equal(metersPerTile(0, 15), 40075016.686 / 2 ** 15);
  const portLouis = DESTINATIONS.portLouis;
  assert.ok(Math.abs(metersPerTile(portLouis.lat, 15) - 40075016.686 * Math.cos(portLouis.lat * Math.PI / 180) / 2 ** 15) < 1e-9);
});

test('focus points map back to the latitude and longitude the scene projected', () => {
  const center = DESTINATIONS.tamarin, ctx = { mapCenter: { lat: center.lat, lon: center.lon } };
  for (const [lat, lon] of [[center.lat, center.lon], [-20.3201, 57.3712], [-20.3302, 57.3655]]) {
    const point = projectLocal(lat, lon, center.lat, center.lon), back = inverseProject(ctx, point.x, point.z);
    assert.ok(Math.abs(back.lat - lat) < 1e-12 && Math.abs(back.lon - lon) < 1e-12, `${lat}, ${lon}`);
  }
});

test('clamp keeps values inside the custom-focus limits', () => {
  assert.equal(clamp(91, -85, 85), 85);
  assert.equal(clamp(-200, -180, 180), -180);
  assert.equal(clamp(57.3, -180, 180), 57.3);
});
