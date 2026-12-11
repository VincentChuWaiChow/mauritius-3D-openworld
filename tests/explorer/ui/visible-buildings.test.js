import test from 'node:test';
import assert from 'node:assert/strict';
import {selectVisibleBuildings} from '../../../src/explorer/ui/visible-buildings.js';
const entry=(id,x=0,y=0,z=0,name='')=>({b:{id,name},point:{x,y,z}});
const project=e=>e.point;
test('visible building selection clips all viewport/depth edges and nonfinite points',()=>{
 const items=[entry(1),entry(2,-1,1,-1),entry(3,1.01),entry(4,0,-1.01),entry(5,0,0,1.01),entry(6,0,0,-1.01),entry(7,NaN)];
 assert.deepEqual(selectVisibleBuildings(items,project).map(x=>x.key),['way/1','way/2']);
});
test('deduplicates feature keys and keeps the visible polygon nearest screen centre',()=>{
 const far=entry(1,.9),near=entry(1,.1),relation=entry('r1',.2);
 const result=selectVisibleBuildings([far,relation,near],project);
 assert.deepEqual(result.map(x=>x.key),['way/1','relation/1']);assert.equal(result[0].entry,near);
});
test('orders by pixel distance rather than NDC on a non-square viewport',()=>{
 const result=selectVisibleBuildings([entry(1,.2,0),entry(2,0,.3)],project,{width:1440,height:900});
 assert.deepEqual(result.map(x=>x.key),['way/2','way/1']);
});
test('default list is bounded at30 and caller cannot exceed50; empty andzero safe',()=>{
 const items=Array.from({length:100},(_,i)=>entry(i));
 assert.equal(selectVisibleBuildings(items,project).length,30);
 assert.equal(selectVisibleBuildings(items,project,{limit:1000}).length,50);
 assert.deepEqual(selectVisibleBuildings(items,project,{limit:0}),[]);
 assert.deepEqual(selectVisibleBuildings([],project),[]);
});
