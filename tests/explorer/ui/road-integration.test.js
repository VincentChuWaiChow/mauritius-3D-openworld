import test from 'node:test';
import assert from 'node:assert/strict';
import {handleMapTap} from '../../../src/explorer/ui/interaction.js';
import {watchControls} from '../../../src/explorer/camera/view.js';

// Exercise the production listener, not a second implementation of the race.
function taps(){
 let resolve;
 const ready=new Promise(r=>{resolve=r;}),selected=[];
 const ctx={roadTapVersion:0,roadSelectionVersion:0,pointerDown:null,overviewMode:false,
  renderer:{domElement:{getBoundingClientRect:()=>({left:0,top:0})}},host:{clientWidth:100,clientHeight:100},
  pointer:{set(){}},raycaster:{setFromCamera(){}},camera:{},root:{updateMatrixWorld(){}},groups:{buildings:{visible:false}},
  markDirty(){ctx.dirty=true;}};
 const systems={loadRoadData:()=>ready,pickVisibleRoad:(_ctx,x)=>({road:x}),
  selectRoad:(_ctx,x)=>{ctx.roadTapVersion++;ctx.roadSelectionVersion++;selected.push(x);}};
 return {ctx,systems,selected,resolve:()=>resolve(true),tap:x=>{ctx.pointerDown=[x,0];return handleMapTap(ctx,systems,{clientX:x,clientY:0,pointerType:'touch'});}};
}
test('latest map tap wins while the lazy road index is pending',async()=>{
 const h=taps(),first=h.tap(10),latest=h.tap(20);h.resolve();await Promise.all([first,latest]);
 assert.deepEqual(h.selected,[20]);
});
test('camera change invalidates pending screen-coordinate road intent',async()=>{
 const h=taps(),pending=h.tap(10),listeners={};
 h.ctx.controls={addEventListener:(type,fn)=>{listeners[type]=fn;}};watchControls(h.ctx);
 assert(listeners.change,'Production camera change listener found');listeners.change();
 h.resolve();await pending;assert.deepEqual(h.selected,[]);
});
test('newer selection intent invalidates an older pending map tap',async()=>{
 const h=taps(),pending=h.tap(10);h.systems.selectRoad(h.ctx,30);h.resolve();await pending;
 assert.deepEqual(h.selected,[30]);
});
