import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStreetTile} from '../../../src/explorer/streaming/street-data.js';
const old={roads:[],buildings:[],parks:[]};
const modern={...old,schemaVersion:2,source:{timestamp:'2026-12-10T06:22:01Z'}};
const assets='/base/explorer/',overrides={'100_167':'pilot/port-louis/tiles/100_167.json'};
const reply=value=>({ok:true,json:async()=>value});
test('unmodified v1 tiles retain their original URL and identity',async()=>{
 const calls=[],result=await loadStreetTile(assets,'1_2',overrides,new AbortController().signal,async url=>{calls.push(url);return reply(old);});
 assert.equal(result,old);assert.deepEqual(calls,['/base/explorer/tiles/1_2.json']);
});
test('only declared pilot owner tiles use v2 paths; their source metadata survives',async()=>{
 const calls=[],result=await loadStreetTile(assets,'100_167',overrides,new AbortController().signal,async url=>{calls.push(url);return reply(modern);});
 assert.equal(result,modern);assert.deepEqual(calls,['/base/explorer/pilot/port-louis/tiles/100_167.json']);
});
test('bad/unavailable v2 data falls back explicitly without modifying cached source records',async()=>{
 for(const failure of [()=>({ok:false}),()=>reply({...modern,schemaVersion:99}),()=>reply({...modern,buildings:[{id:1,points:[[0,0]]}]})]){
  let calls=0;const result=await loadStreetTile(assets,'100_167',overrides,new AbortController().signal,async()=>++calls===1?failure():reply(old));
  assert.equal(calls,2);assert.equal(result.pilotFallback,true);assert.equal(old.pilotFallback,undefined);
 }
});
test('cancelled pilot reads never fetch fallback data; undeclared paths are rejected',async()=>{
 const abort=new AbortController();let calls=0;
 await assert.rejects(loadStreetTile(assets,'100_167',overrides,abort.signal,async()=>{calls++;abort.abort();throw new DOMException('Aborted','AbortError');}),/Aborted/);
 assert.equal(calls,1);
 await assert.rejects(loadStreetTile(assets,'100_167',{'100_167':'../../other.json'},new AbortController().signal,async()=>reply(old)),/Invalid pilot tile path/);
});
