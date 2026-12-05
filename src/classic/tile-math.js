// Web Mercator tile maths and the local projection around the map centre.
const RAD = Math.PI / 180;
const EARTH_RADIUS = 6378137;
export function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
export function lon2tile(lon, z) { return Math.floor((lon + 180) / 360 * 2 ** z); }
export function lat2tile(lat, z) { return Math.floor((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 2 ** z); }
function tile2lon(x, z) { return x / 2 ** z * 360 - 180; }
function tile2lat(y, z) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / RAD; }
export function metersPerTile(lat, z) { return 40075016.686 * Math.cos(lat * RAD) / 2 ** z; }
export function inverseProject(ctx, x, z) {
  return {
    lat: ctx.mapCenter.lat - (z / EARTH_RADIUS) / RAD,
    lon: ctx.mapCenter.lon + (x / (EARTH_RADIUS * Math.cos(ctx.mapCenter.lat * RAD))) / RAD,
  };
}
