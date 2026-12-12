import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSearch,placeKindLabel} from '../../../src/explorer/ui/search-panel.js';
import {handleInteractionKeyDown} from '../../../src/explorer/ui/interaction.js';

function fixture(t){
 const nodes=new Map();
 const element=()=>({hidden:true,value:'',textContent:'',style:{},children:[],listeners:{},dataset:{},
  addEventListener(type,fn){this.listeners[type]=fn;},replaceChildren(){this.children=[];},
  append(...children){this.children.push(...children);},setAttribute(){},focus(){this.focused=true;},
  querySelectorAll(){return [];},contains(){return false;}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
 const classes=new Set(),doc={getElementById:get,body:{classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)}},
  documentElement:{style:{setProperty(){}}},querySelector:()=>get('search-section'),querySelectorAll:()=>[],createElement:element,createElementNS:element};
 const original=globalThis.document;globalThis.document=doc;t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
 t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({places:[{id:'p1',name:'Example Stay',kind:'guest_house',center:[57.5,-20.2]}]})}));
 get('panel-transparency').value='0';
 const canvas=element(),ctx={assets:'fixture/',roadIndex:{roads:[]},roadModule:{searchRoads:()=>[]},
  marineControls:{loadPlaces:async()=>[]},renderer:{domElement:canvas},markDirty(){this.dirty=true;}};
 setupSearch(ctx);
 return {get,ctx,classes,canvas,enter:async q=>{get('place-query').value=q;await get('place-query').listeners.input();await new Promise(r=>setImmediate(r));}};
}
test('clearing or shortening a query restores map context and cancels search mode',async t=>{
 const h=fixture(t);await h.enter('no matches');assert(h.classes.has('search-active'));assert.equal(h.get('dismiss-search').hidden,false);
 await h.enter('');assert.equal(h.classes.has('search-active'),false);assert.equal(h.get('place-results').hidden,true);assert.equal(h.get('dismiss-search').hidden,true);
 assert.match(h.get('search-status').textContent,/Search a road/);
 await h.enter('no matches');await h.enter('n');assert.equal(h.classes.has('search-active'),false);assert.match(h.get('search-status').textContent,/at least two/);
});
test('no-match search has an explicit map return that restores canvas focus',async t=>{
 const h=fixture(t);await h.enter('not-mapped');assert.match(h.get('search-status').textContent,/No mapped match/);
 h.get('dismiss-search').onclick();assert.equal(h.classes.has('search-active'),false);assert.equal(h.canvas.focused,true);assert.equal(h.ctx.dismissSearch(),false);
});
test('search dismissal reports its prior state and local Escape does not clear underlying selection',async t=>{
 const h=fixture(t);await h.enter('not-mapped');assert.equal(h.ctx.dismissSearch(),true);assert.equal(h.ctx.dismissSearch(),false);
 await h.enter('not-mapped');let prevented=false,stopped=false;
 h.get('search-section').listeners.keydown({key:'Escape',preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
 assert(prevented&&stopped);assert.equal(h.classes.has('search-active'),false);assert.equal(h.get('place-query').focused,true);
});
test('focusing an empty search does not hide map context while indexes load',async t=>{
 const h=fixture(t);await h.get('place-query').listeners.focus();assert.equal(h.classes.has('search-active'),false);assert.equal(h.get('dismiss-search').hidden,true);
});
test('search Escape bubbles to the topmost Layers panel without dismissing active search',async t=>{
 const h=fixture(t);await h.enter('not-mapped');
 h.get('layers-panel').hidden=false;h.get('about').open=false;
 let stopped=false,closed=0;
 const event={key:'Escape',preventDefault(){this.defaultPrevented=true;},stopPropagation(){stopped=true;}};
 h.get('search-section').listeners.keydown(event);
 if(!stopped)handleInteractionKeyDown(h.ctx,event,{setLayers:open=>{closed++;h.get('layers-panel').hidden=!open;},setRotation(){assert.fail('Underlying rotation must not change');}});
 assert.equal(closed,1);assert.equal(h.get('layers-panel').hidden,true);assert(h.classes.has('search-active'));
 assert.equal(stopped,false);
});
test('inactive search Escape is not swallowed and About retains native cancellation',t=>{
 const h=fixture(t);let prevented=false,stopped=false;
 const event={key:'Escape',preventDefault(){prevented=true;},stopPropagation(){stopped=true;}};
 h.get('search-section').listeners.keydown(event);assert.equal(prevented||stopped,false);
 h.get('about').open=true;
 h.get('search-section').listeners.keydown(event);assert.equal(prevented||stopped,false);
});
test('place result taxonomy is human readable without losing the source kind',async t=>{
 assert.equal(placeKindLabel('guest_house'),'Guest house');assert.equal(placeKindLabel('nature_reserve'),'Nature reserve');assert.equal(placeKindLabel(undefined),'Place');
 const h=fixture(t);await h.enter('Example');const result=h.get('place-results').children[0].children[0];
 assert.equal(result.children[1].children[1].textContent,'Guest house');
});
