// Touch as on other phone maps: the ground stays under the fingers. One finger moves it, two also zoom and turn it,
// and two that slide up or down together tilt the view. In OrbitControls' own touch modes a tilted map lags behind the
// finger, and every pinch turns it.
import {land} from './focus.js';
import {groundAt,setView,view} from './view.js';
import {$} from '../ui/dom.js';
import {setAutoRotation,TAP} from '../ui/interaction.js';
// The middle between two fingers, and the way from one to the other; none for a single finger.
const hand=([a,b=a])=>({x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,dx:b.clientX-a.clientX,dy:b.clientY-a.clientY});
export function setupTouch(ctx){
 if(!window.TouchEvent)return; // OrbitControls reads the pointers instead.
 const {camera,controls}=ctx,held=new WeakSet(); // The map and the pins that fingers went down on, not buttons and cards.
 const fingers=e=>[...e.touches].filter(touch=>held.has(touch.target));
 // `level` is how high the ground lies between the fingers. `tilting` stays open until they have moved enough to tell.
 let start,last,level,tilting;
 const grip=e=>{
  const on=fingers(e);tilting=undefined;if(!on.length){controls.dispatchEvent({type:'end'});return;}
  start=last=hand(on);level=land(ctx,groundAt(ctx,last.x,last.y)).y;
 };
 const move=e=>{
  const on=fingers(e),from=last,to=hand(on),two=on.length>1,turnable=two&&controls.enableRotate;
  if(ctx.pointerDown&&Math.hypot(to.x-start.x,to.y-start.y)<=TAP)return; // Still a tap.
  ctx.pointerDown=null;last=to;
  if(turnable&&tilting===undefined){
   const x=Math.abs(to.x-start.x),y=Math.abs(to.y-start.y),apart=Math.hypot(to.dx-start.dx,to.dy-start.dy);
   if(x+y>20)tilting=y>x+apart; // One finger may set off a little later than the other.
  }
  if(tilting){controls.rotateUp((to.y-from.y)/ctx.host.clientHeight*2*Math.PI);return;}
  const ground=groundAt(ctx,from.x,from.y,level);
  if(two)setView(ctx,view(ctx)*Math.hypot(from.dx,from.dy)/(Math.hypot(to.dx,to.dy)||1));
  if(turnable)controls.rotateLeft(Math.atan2(from.dy,from.dx)-Math.atan2(to.dy,to.dx));
  ground.sub(groundAt(ctx,to.x,to.y,level));camera.position.add(ground);controls.target.add(ground);
 };
 const press=e=>{
  // Whatever a finger went down on hears of it to the end, even a pin that goes when the streets are built anew.
  held.add(e.target);for(const [type,run] of Object.entries({touchmove:move,touchend:grip,touchcancel:grip}))e.target.addEventListener(type,run,{passive:true});
  grip(e);if(fingers(e).length>1)ctx.pointerDown=null; // No tap.
  if(controls.autoRotate)setAutoRotation(ctx,false);
  // A pen arrives as a mouse first, which would turn the map meanwhile: state -1 lets go of it.
  controls.state=-1;controls.dispatchEvent({type:'start'});
 };
 controls.touches={};
 for(const surface of [ctx.renderer.domElement,$('labels')])surface.addEventListener('touchstart',press,{passive:true}); // A drag may start on a pin.
 // A tap on the map acts as the finger lifts. Where a card has opened under it by then, the click that follows would
 // press a button in it. Without that click a phone would leave its keyboard over the card.
 ctx.renderer.domElement.addEventListener('touchend',e=>{
  const {clientX,clientY}=e.changedTouches[0];
  if(document.elementFromPoint(clientX,clientY)!==ctx.renderer.domElement){e.preventDefault();document.activeElement.blur();}
 });
}
