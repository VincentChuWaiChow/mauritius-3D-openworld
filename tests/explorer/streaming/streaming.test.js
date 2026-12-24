import test from 'node:test';
import assert from 'node:assert/strict';
import {TileStore,visibleTileKeys} from '../../../src/explorer/streaming/tile-store.js';
test('decoded cache and simultaneous requests stay bounded while navigating',async()=>{
 let active=0,peak=0;
 const store=new TileStore(async key=>{peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,1));active--;return key;},8);
 const signal=new AbortController().signal;
 assert.equal((await store.read(Array.from({length:30},(_,i)=>''+i),signal)).length,30);
 assert.ok(peak<=4);assert.equal(store.cache.size,8);
 assert.ok(!store.cache.has('0'));
});
test('canceled requests never populate cache',async()=>{
 const ctl=new AbortController();
 const store=new TileStore(async()=>{ctl.abort();return {};});
 await assert.rejects(store.get('x',ctl.signal),{name:'AbortError'});
 assert.equal(store.cache.size,0);
});
test('viewport selects padded tiles, and only more than 100 existing tiles fall back to the overview',()=>{
 const index=new Set(['100_100','101_100','99_99']);
 assert.deepEqual(visibleTileKeys({minLon:57.5,maxLon:57.501,minLat:-20.5,maxLat:-20.499},index),['99_99','100_100','101_100']);
 // A wide view over a coast: mostly sea, which has no tiles.
 const wide={minLon:57,maxLon:58,minLat:-21,maxLat:-20},tiles=n=>new Set(Array.from({length:n},(_,i)=>(100+i%10)+'_'+(100+Math.floor(i/10))));
 assert.equal(visibleTileKeys(wide,index).length,3);
 assert.equal(visibleTileKeys(wide,tiles(100)).length,100);
 assert.equal(visibleTileKeys(wide,tiles(101)),null);
});
