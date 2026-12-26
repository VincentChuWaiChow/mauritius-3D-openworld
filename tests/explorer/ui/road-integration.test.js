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
 const systems={loadRoadData:()=>ready,pickVisibleRoad:(_ctx,x,y)=>({road:x+y}),
  selectRoad:(_ctx,x)=>{ctx.roadTapVersion++;ctx.roadSelectionVersion++;selected.push(x);}};
 return {ctx,systems,selected,resolve:()=>resolve(true),tap:(x,[across,down]=[0,0],pointerType='touch')=>{ctx.pointerDown=[x,0];return handleMapTap(ctx,systems,{clientX:x+across,clientY:down,pointerType});}};
}
test('a finger or a pen may roll in a tap, which counts where it came down, and the mouse hardly',async()=>{
 const h=taps();h.resolve();
 await h.tap(10,[6,8]);await h.tap(20,[0,11]);await h.tap(30,[3,4],'mouse');await h.tap(40,[4,5],'mouse');await h.tap(50,[8,6],'pen');
 assert.deepEqual(h.selected,[10,30,50]);assert.equal(h.ctx.pointerDown,null);
 h.ctx.overviewMode=true;await h.tap(60);assert.deepEqual(h.selected,[10,30,50],'No streets to choose on the whole island');
});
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
