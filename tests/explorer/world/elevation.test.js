import test from 'node:test';
import assert from 'node:assert/strict';
import {TerrainCache} from '../../../src/explorer/world/terrain.js';

const tileX=676,tileY=570,size=256;
function fixture(base,zoom=10){
 const rgba=new Uint8ClampedArray(size*size*4),cache=new TerrainCache();
 function set(x,y,height){
  const packed=(height+32768)*256;
  rgba.set([packed>>>16,(packed>>>8)&255,packed&255,255],(y*size+x)*4);
 }
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)set(x,y,base);
 cache.data.set(cache.key(zoom,tileX,tileY),{w:size,h:size,rgba});
 function sample(x,y){
  const n=2**zoom,lon=(tileX+(x+.5)/size)/n*360-180;
  const lat=Math.atan(Math.sinh(Math.PI*(1-2*(tileY+(y+.5)/size)/n)))*180/Math.PI;
  return cache.sample(lon,lat,zoom);
 }
 return {set,sample};
}

test('Île aux Cerfs coastal DEM spikes do not enter bilinear interpolation',()=>{
 const {set,sample}=fixture(0);
 // Decoded Mapzen 10/676/570 pixels x103..112, y222..232.
 // Source PNG SHA-256: 8991b76ed8e7f3f3246d35146585bdc40c980c126337fb31f8ab7d6d872f1ffd
 const coast=[
  [4,6,7,6,6,-46,26,72,-20.75390625,-23.3515625],
  [3,4,5,7,7,-42,74,212,-20.83203125,-23.47265625],
  [4,4,7,-5,11,75,-12,-154,-20.84765625,-23.51953125],
  [5,5,18,-86,-11,362,-713,-2229,-20.77734375,-23.48046875],
  [.20703125,-2.05859375,2,4,6,450,-1098,-17.80859375,-20.60546875,-23.3359375],
  [.62109375,-1.65625,5,5,-38,122,-406,-17.50390625,-20.32421875,-23.0703125],
  [.86328125,-1.3671875,8,7,-29,-527,522,-17.08203125,-19.90625,-22.6640625],
  [1,4,-18,223,-19,-1009,820,-16.546875,-19.36328125,-22.12109375],
  [3,4,-12,154,-2,-660,421,-15.9375,-18.734375,-21.48828125],
  [5,7,10,-2,14,74,-160,-15.30859375,-18.07421875,-20.81640625],
  [7,10,12,-22,18,176,-191,-738,-17.4375,-20.16015625],
 ];
 coast.forEach((row,j)=>row.forEach((height,i)=>set(103+i,222+j,height)));
 for(const [x,y] of [[108,226],[109,229],[108,225],[108.25,225.75]]){
  const height=sample(x,y);
  assert.ok(height>=0&&height<30,`Coastal outlier at ${x},${y} survived as ${height} m`);
 }
 assert.ok(Math.abs(sample(107,226)-6)<1e-7,'ordinary coastal samples retain their value');
});

test('coastal spike cleanup preserves genuine relief supported by neighbors',()=>{
 const {set,sample}=fixture(125);
 set(120,120,450);set(121,120,-405);
 assert.ok(Math.abs(sample(120,120)-450)<1e-7,'high neighborhood supports the peak despite a deep sample');
 const hill=fixture(10);
 hill.set(120,120,450);
 assert.ok(Math.abs(hill.sample(120,120)-450)<1e-7,'a peak without the paired coastal pit is left alone');
});

test('conservative check leaves tile edges and other terrain zooms unchanged',()=>{
 const tile=fixture(3);
 tile.set(1,60,450);tile.set(2,60,-450);
 assert.ok(Math.abs(tile.sample(1,60)-450)<1e-7,'do not infer a missing half-neighborhood');
 const detail=fixture(3,11);
 detail.set(120,120,450);detail.set(121,120,-450);
 assert.ok(Math.abs(detail.sample(120,120)-450)<1e-7,'the z10 rule does not apply to a different sampling scale');
});
