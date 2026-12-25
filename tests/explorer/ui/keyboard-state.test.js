import test from 'node:test';
import assert from 'node:assert/strict';
import {setupMapMovement} from '../../../src/explorer/core/init.js';
import {reveal} from '../../../src/explorer/ui/dom.js';
import {handleInteractionKeyDown,setAutoRotation} from '../../../src/explorer/ui/interaction.js';

function node(values={}){
 const listeners={},attrs={},classes=new Set();
 return Object.assign({listeners,attrs,isConnected:true,addEventListener:(type,fn)=>listeners[type]=fn,
  focus(){this.focused=true;},setAttribute:(key,value)=>attrs[key]=value,
  classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name),contains:name=>classes.has(name)}},values);
}
function fixture(){
 const elements={about:node({open:false}),'layers-panel':node({hidden:true}),detail:node({hidden:true}),
  'place-query':node(),'visible-buildings':node({open:false}),rotate:node(),reset:node({click(){this.clicked=true;}})};
 const canvas=node(),doc=node({activeElement:canvas,getElementById:id=>elements[id]}),win=node();
 const ctx={renderer:{domElement:canvas},held:new Set(),animation:{},controls:{autoRotate:true},markDirty(){this.dirty=true;}};
 const event=(key,target=canvas,extra={})=>({key,target,preventDefault(){this.defaultPrevented=true;},...extra});
 return {elements,canvas,doc,win,ctx,event};
}
test('WASD only starts on focused canvas; modifier/dialog guards and unconditional release',()=>{
 const f=fixture();setupMapMovement(f.ctx,f.doc,f.win);const down=f.canvas.listeners.keydown;
 const w=f.event('w');down(w);assert(w.defaultPrevented);assert(f.ctx.held.has('w'));assert.equal(f.ctx.animation,null);
 f.canvas.listeners.blur();assert.equal(f.ctx.held.size,0,'map focus loss cannot leave movement held');
 f.doc.activeElement=f.elements['place-query'];down(f.event('a'));assert.equal(f.ctx.held.size,0);
 f.doc.activeElement=f.canvas;for(const extra of [{ctrlKey:true},{metaKey:true},{altKey:true}])down(f.event('s',f.canvas,extra));assert.equal(f.ctx.held.size,0);
 f.elements.about.open=true;down(f.event('d'));assert.equal(f.ctx.held.size,0);
 f.ctx.held.add('w');f.doc.listeners.keyup(f.event('W',f.elements['place-query']));assert.equal(f.ctx.held.size,0,'release is not filtered when focus or modal changes');
 f.ctx.held.add('a');f.win.listeners.blur();assert.equal(f.ctx.held.size,0);
});
test('Escape leaves native About underlying selection and rotation untouched',()=>{
 const f=fixture(),old=globalThis.document;globalThis.document=f.doc;
 try{f.elements.about.open=true;f.elements.detail.hidden=false;f.elements['layers-panel'].hidden=false;
  handleInteractionKeyDown(f.ctx,f.event('Escape'),{setLayers(){assert.fail('native dialog must own Escape');},setRotation(){assert.fail('rotation must remain unchanged');}});
  assert.equal(f.elements.detail.hidden,false);assert.equal(f.elements['layers-panel'].hidden,false);
 }finally{globalThis.document=old;}
});
test('Escape dismisses one topmost overlay and respects already handled search events',()=>{
 const f=fixture(),old=globalThis.document;globalThis.document=f.doc;
 try{
  f.elements.detail.hidden=false;f.elements['layers-panel'].hidden=false;let layers=0,rotation=0,search=0;
  const effects={setLayers:()=>{layers++;f.elements['layers-panel'].hidden=true;},setRotation:()=>rotation++};
  f.ctx.dismissSearch=()=>{search++;return true;};
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(layers,1);assert.equal(search,0);assert.equal(f.elements.detail.hidden,false);assert.equal(rotation,0);
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(search,1);assert(f.elements['place-query'].focused);assert.equal(f.elements.detail.hidden,false);
  handleInteractionKeyDown(f.ctx,f.event('Escape',f.canvas,{defaultPrevented:true}),effects);assert.equal(search,1);
  f.ctx.dismissSearch=()=>false;const returnFocus=node();f.ctx.buildingDetailReturnFocus=returnFocus;
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(f.elements.detail.hidden,true);assert(returnFocus.focused);assert.equal(rotation,0);
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(rotation,1);
 }finally{globalThis.document=old;}
});
test('a card puts the settings away where they lie in its place, as on a phone, and not beside it',()=>{
 const f=fixture(),old=globalThis.document,settings=f.elements['layers-panel'],button=f.elements['layers-button']=node();globalThis.document=f.doc;
 try{for(const [position,away] of [['fixed',true],['relative',false]]){
  globalThis.getComputedStyle=()=>({position});const card=node({hidden:true,scrollTop:229});settings.hidden=false;button.attrs['aria-expanded']='true';reveal(card);
  assert.equal(card.hidden,false);assert.equal(card.scrollTop,0,'It opens at its start, not where the last one was left');assert.equal(settings.hidden,away);assert.equal(button.attrs['aria-expanded'],String(!away));
 }}finally{globalThis.document=old;}
});
test('R resets only focused map without modifiers; rotation setter synchronizes all representations',()=>{
 const f=fixture(),old=globalThis.document;globalThis.document=f.doc;
 try{const effects={setLayers(){},setRotation(){}};
  handleInteractionKeyDown(f.ctx,f.event('r',f.elements.rotate),effects);assert.equal(f.elements.reset.clicked,undefined);
  handleInteractionKeyDown(f.ctx,f.event('r',f.canvas,{ctrlKey:true}),effects);assert.equal(f.elements.reset.clicked,undefined);
  handleInteractionKeyDown(f.ctx,f.event('r'),effects);assert.equal(f.elements.reset.clicked,true);
  for(const active of [true,false]){setAutoRotation(f.ctx,active);assert.equal(f.ctx.controls.autoRotate,active);assert.equal(f.elements.rotate.classList.contains('active'),active);assert.equal(f.elements.rotate.attrs['aria-pressed'],String(active));}
 }finally{globalThis.document=old;}
});
test('selector Escape restores summary and place Escape is below building detail',()=>{
 const f=fixture(),old=globalThis.document;globalThis.document=f.doc;
 try{
  const summary=node();f.elements['visible-buildings'].querySelector=()=>summary;
  f.elements['visible-buildings'].open=true;f.elements.detail.hidden=false;
  let places=0;f.ctx.clearPlaceSelection=()=>{places++;return true;};
  const effects={setLayers(){assert.fail();},setRotation(){assert.fail('selection dismissal must not change rotation');}};
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);
  assert.equal(f.elements['visible-buildings'].open,false);assert(summary.focused);assert.equal(f.elements.detail.hidden,false);
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(f.elements.detail.hidden,true);assert.equal(places,0);
  handleInteractionKeyDown(f.ctx,f.event('Escape'),effects);assert.equal(places,1);
 }finally{globalThis.document=old;}
});
