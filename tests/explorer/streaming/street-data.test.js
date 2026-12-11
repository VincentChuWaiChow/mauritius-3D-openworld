import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStreetTile} from '../../../src/explorer/streaming/street-data.js';
import {readFile} from 'node:fs/promises';
import {buildingDimensions} from '../../../src/explorer/world/building-geometry.js';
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
test('empty pilot Polygon/MultiPolygon components and rings fall back before caching',async()=>{
 const ring=[[0,0],[1,0],[1,1],[0,0]];
 for(const geometry of [
  {type:'Polygon',coordinates:[]},{type:'Polygon',coordinates:[[]]},
  {type:'MultiPolygon',coordinates:[]},{type:'MultiPolygon',coordinates:[[]]},
  {type:'MultiPolygon',coordinates:[[ring],[]]},{type:'MultiPolygon',coordinates:[[ring,[]]]}
 ])for(const collection of ['buildings','parks']){
  const tile={...modern,[collection]:[{id:1,geometry}]},before=JSON.stringify(tile),calls=[];
  const result=await loadStreetTile(assets,'100_167',overrides,new AbortController().signal,async url=>{calls.push(url);return reply(calls.length===1?tile:old);});
  assert.deepEqual(calls,[assets+overrides['100_167'],assets+'tiles/100_167.json']);
  assert.equal(result.pilotFallback,true);assert.deepEqual(result.buildings,old.buildings);assert.deepEqual(result.parks,old.parks);
  assert.equal(JSON.stringify(tile),before,'Validation does not modify source observations');
 }
});
test('abort after receiving malformed pilot geometry still never starts fallback',async()=>{
 const abort=new AbortController();let calls=0;
 await assert.rejects(loadStreetTile(assets,'100_167',overrides,abort.signal,async()=>{
  calls++;abort.abort();return reply({...modern,buildings:[{id:1,geometry:{type:'Polygon',coordinates:[]}}]});
 }),/footprint/);
 assert.equal(calls,1);
});
test('every activated pilot tile passes the actual runtime validator with no fallback',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../../../public/explorer/tiles/index.json',import.meta.url),'utf8'));
 const issues=[];let parks=0;
 for(const [key,path] of Object.entries(manifest.overrides)){
  let calls=0;
  const tile=await loadStreetTile(assets,key,manifest.overrides,new AbortController().signal,async url=>{
   calls++;return reply(JSON.parse(await readFile(new URL('../../../public/explorer/'+url.slice(assets.length),import.meta.url),'utf8')));
  });
  assert.equal(calls,1,path);assert.equal(tile.schemaVersion,2);assert.equal(tile.pilotFallback,undefined);parks+=tile.parks.length;
  for(const b of tile.buildings)if(buildingDimensions(b).issue)issues.push(b.id);
 }
 assert.equal(parks,9);assert.deepEqual(issues,[1010471009],'Known source contradiction is explicit, not a whole-tile fallback');
});
