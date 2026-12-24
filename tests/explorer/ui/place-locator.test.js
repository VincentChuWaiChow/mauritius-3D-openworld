import test from 'node:test';
import assert from 'node:assert/strict';
import {OrthographicCamera,Vector3} from 'three';
import {fromGeo} from '../../../src/explorer/core/geometry.js';
import {updatePlaceLocator,clearPlaceSelection} from '../../../src/explorer/ui/labels.js';
function fixture(t){
 const name={textContent:''},locator={hidden:true,style:{},attributes:{},querySelector:()=>name,setAttribute(k,v){this.attributes[k]=v;}};
 const nodes={'place-locator':locator,'clear-place':{hidden:true},'marine-source':{hidden:true}};
 const original=globalThis.document;globalThis.document={getElementById:id=>nodes[id]};t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
 const target=fromGeo([57.5,-20.2]),camera=new OrthographicCamera(-50,50,50,-50,.1,1000);
 camera.position.copy(target).add(new Vector3(0,100,.01));camera.lookAt(target);camera.updateMatrixWorld();
 const ctx={camera,host:{clientWidth:390,clientHeight:844},searchLocation:{name:'Named <place>',center:[57.5,-20.2]},surface:{sceneHeight:()=>4},markDirty(){this.dirty=true;}};
 return {ctx,locator,name,nodes};
}
test('selected place projects its coordinate and exposes its name without a footprint claim',t=>{
 const h=fixture(t);updatePlaceLocator(h.ctx);assert.equal(h.locator.hidden,false);assert.equal(h.name.textContent,'Named <place>');
 assert.match(h.locator.attributes['aria-label'],/Selected map point, not a building outline/);assert.equal(h.nodes['clear-place'].hidden,false);
 assert.ok(Math.abs(parseFloat(h.locator.style.left)-195)<.01);assert.ok(Math.abs(parseFloat(h.locator.style.top)-422)<.1);
});
test('the pin of a landmark stands on top of its model',t=>{
 const tops=[0,10].map(height=>{const h=fixture(t);h.ctx.camera.lookAt(h.ctx.camera.position.clone().add(new Vector3(0,-1,-1)));h.ctx.camera.updateMatrixWorld();h.ctx.searchLocation.height=height;updatePlaceLocator(h.ctx);return parseFloat(h.locator.style.top);});
 assert.ok(tops[1]<tops[0]-50,`${tops}`);
});
test('offscreen and cleared selections hide the locator; clearing preserves camera position',t=>{
 const h=fixture(t),before=h.ctx.camera.position.toArray();h.ctx.searchLocation.center=[58,-20.2];updatePlaceLocator(h.ctx);assert.equal(h.locator.hidden,true);
 assert.equal(clearPlaceSelection(h.ctx),true);assert.equal(h.ctx.searchLocation,null);assert.equal(h.nodes['clear-place'].hidden,true);assert.equal(h.locator.hidden,true);assert.equal(h.ctx.dirty,true);
 assert.deepEqual(h.ctx.camera.position.toArray(),before);assert.equal(clearPlaceSelection(h.ctx),false);updatePlaceLocator(h.ctx);assert.equal(h.locator.hidden,true);
});
