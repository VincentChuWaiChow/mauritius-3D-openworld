// Web Mercator tile maths and the local projection around the map centre.
import { latToTile, lonToTile } from './terrain.js';
const RAD = Math.PI / 180;
const EARTH_RADIUS = 6378137;
export function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
export function lon2tile(lon, z) { return Math.floor(lonToTile(lon, z)); }
export function lat2tile(lat, z) { return Math.floor(latToTile(lat, z)); }
export function metersPerTile(lat, z) { return 40075016.686 * Math.cos(lat * RAD) / 2 ** z; }
export function inverseProject(ctx, x, z) {
  return {
    lat: ctx.mapCenter.lat - (z / EARTH_RADIUS) / RAD,
    lon: ctx.mapCenter.lon + (x / (EARTH_RADIUS * Math.cos(ctx.mapCenter.lat * RAD))) / RAD,
  };
}
