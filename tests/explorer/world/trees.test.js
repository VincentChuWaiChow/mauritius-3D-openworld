import test from 'node:test';
import assert from 'node:assert/strict';
import {unproject} from '../../../src/explorer/core/geo.js';
import {roadsideTrees} from '../../../src/explorer/world/vegetation.js';
test('production decorative tree placement consults full-canopy street clearance',()=>{
 const checked=[];
 // Road 16 is one the real seeded() picks for a palm (the old sandbox forced seeded() to 0).
 const geo=([x,z])=>unproject({x,z});
 const planted=roadsideTrees({roads:[{id:16,points:[geo([0,0]),geo([10,0])]}]},
  [[{x:-100,z:-100},{x:100,z:-100},{x:100,z:100},{x:-100,z:100}]],
  {canPlant:(point,radius)=>{checked.push({point,radius});return false;}});
 assert.equal(planted.length,0,'The old centre-only check plants a palm inside this large building');
 assert.equal(checked.length,1);assert.equal(checked[0].radius,1.35);
});
