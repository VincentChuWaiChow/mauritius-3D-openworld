// Fingers on the map, on three.js's own camera and controls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {OrthographicCamera,TOUCH,Vector3} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {setupTouch} from '../../../src/explorer/camera/touch.js';
import {land} from '../../../src/explorer/camera/focus.js';
import {fitCameraDepth,groundAt,view} from '../../../src/explorer/camera/view.js';

const degrees=Math.PI/180,W=384,H=725;
// A part of the page. What it hears goes on to the part around it.
const part=around=>{const on={};return {on,around,addEventListener:(type,run)=>(on[type]??=new Set()).add(run),removeEventListener(){},classList:{toggle(){}},setAttribute(){}};};
function phone({tilt=47,turn=30,ground=()=>2}={}){
 globalThis.window??={TouchEvent:class{}};
 const labels=part(),pin=part(labels),button=part(),cancelled=new Set(),canvas=Object.assign(part(),{style:{},clientHeight:H,setPointerCapture(){},
  ownerDocument:{addEventListener(){},removeEventListener(){}},getRootNode:()=>canvas,getBoundingClientRect:()=>({left:0,top:0,width:W,height:H})});
 const over={at:canvas,left:0}; // What is under the finger as it lifts, and how often the focus has left.
 globalThis.document={getElementById:()=>labels,elementFromPoint:()=>over.at,activeElement:{blur(){over.left++;}}};
 const camera=new OrthographicCamera(-45*W/H/2,45*W/H/2,22.5,-22.5,.1,4000);
 camera.position.setFromSphericalCoords(230,(90-tilt)*degrees,turn*degrees);camera.position.y+=ground({x:0,z:0});
 const controls=new OrbitControls(camera,canvas),ctx={camera,controls,renderer:{domElement:canvas},host:canvas,span:45,surface:{sceneHeight:ground},cameraOffset:new Vector3(),markDirty(){}};
 controls.target.y=ground({x:0,z:0});controls.maxPolarAngle=Math.PI*.43;controls.update();setupTouch(ctx);
 // As in a browser, each part of the page that a finger went down on hears of all of them, also of the last one that lifts.
 const fire=(type,fingers,on=fingers.map(()=>canvas),heard=on)=>{const touches=fingers.map(([clientX,clientY],i)=>({clientX,clientY,target:on[i]}));for(const target of new Set(heard))for(let at=target;at;at=at.around)at.on[type]?.forEach(run=>run({target,touches,changedTouches:[{}],preventDefault:()=>cancelled.add(target)}));land(ctx,controls.target);fitCameraDepth(ctx);controls.update();}; // As every frame does.
 // Each finger goes its way in ten steps. `lift` ends the gesture.
 const move=(from,to,lift=true,on=from.map(()=>canvas))=>{fire('touchstart',from,on);for(let i=1;i<=10;i++)fire('touchmove',from.map((f,k)=>f.map((v,j)=>v+(to[k][j]-v)*i/10)),on);if(lift)fire('touchend',[],[],on);};
 const pose=()=>({tilt:90-controls.getPolarAngle()/degrees,turn:controls.getAzimuthalAngle()/degrees,view:view(ctx),target:controls.target.toArray()});
 const page=spot=>{camera.updateMatrixWorld();const {x,y}=spot.clone().project(camera);return [(x+1)*W/2,(1-y)*H/2];};
 return {ctx,pin,button,canvas,cancelled,over,fire,move,pose,page,spot:([x,y])=>land(ctx,groundAt(ctx,x,y))};
}
const near=(actual,expected,what,by=1e-6)=>[actual].flat().forEach((v,i)=>assert.ok(Math.abs(v-[expected].flat()[i])<by,`${what}: ${actual}, not ${expected}`));

test('the ground stays under one finger, however the map is tilted and turned',()=>{
 for(const tilt of [90,47,15])for(const turn of [0,30,-160]){
  const p=phone({tilt,turn}),spot=p.spot([160,450]),{target,...before}=p.pose();
  p.move([[160,450]],[[70,390]]);
  near(p.page(spot),[70,390],`At ${tilt}° and ${turn}°`);
  const {target:now,...after}=p.pose();near(Object.values(after),Object.values(before),'Neither zoomed nor turned');assert.notDeepEqual(now,target);near([spot.y,now[1]],[2,2],'The map stays level');
 }
});
test('the ground stays under the fingers on every slope, and the view turns around the ground in its middle',()=>{
 // From the sea up to a summit, as on the island.
 const grounds={slope:({x,z})=>20+.6*x-.5*z,steep:({x,z})=>20+1.4*z-x,ridge:({x,z})=>30-1.5*Math.abs(x+z),cliff:({x})=>1+24*(x-3)},middle=([a,b=a])=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
 for(const [name,height] of Object.entries(grounds))for(const tilt of [90,47,15]){
  const ground=spot=>Math.min(name==='cliff'?25:83,Math.max(0,height(spot))),p=phone({tilt,ground}),{target}=p.ctx.controls;
  for(const [from,to] of [[[[160,450]],[[160,330]]],[[[160,450]],[[40,450]]],[[[110,460],[210,440]],[[90,360],[250,470]]],[[[160,450]],[[160,570]]],[[[160,450]],[[280,450]]]]){
   const what=`${name} at ${tilt}°, to ${to}`,spot=p.spot(middle(from));p.move(from,to);near(p.page(spot),middle(to),what);
   near(p.page(target),[W/2,H/2],what+': the target in the middle');assert.ok(name==='cliff'||Math.abs(target.y-ground(target))<.01,`${what}: ${target.y} on ground at ${ground(target)}`);
  }
 }
});
test('a tap may tremble without moving the map, and a drag takes the map along from where it began',()=>{
 const p=phone(),spot=p.spot([160,450]),before=p.pose();p.ctx.pointerDown=[160,450]; // As the page notes it for a tap.
 p.fire('touchstart',[[160,450]]);p.fire('touchmove',[[166,458]]);assert.deepEqual(p.pose(),before);assert.ok(p.ctx.pointerDown,'Still a tap');
 for(const at of [[167,458],[161,451]]){p.fire('touchmove',[at]);near(p.page(spot),at,'A drag, also back near its start');assert.equal(p.ctx.pointerDown,null);}
});
test('the click of a tap does not press a button of the card that has opened under the finger',()=>{
 const p=phone(),tap=(on,under)=>{p.over.at=under;p.cancelled.clear();p.fire('touchstart',[[160,450]],[on]);p.fire('touchend',[],[],[on]);return [p.cancelled.size,p.over.left];};
 assert.deepEqual(tap(p.canvas,p.canvas),[0,0],'Still the map there: the browser does as ever');
 assert.deepEqual(tap(p.canvas,p.button),[1,1],'A card: no click, and the keyboard goes as it would by the click');
 assert.deepEqual(tap(p.pin,p.pin),[0,1],'A pin needs its click');
});
test('a browser without Touch Events keeps the touch modes of OrbitControls',()=>{
 globalThis.window={};
 try{const {ctx,canvas}=phone();assert.equal(ctx.controls.touches.ONE,TOUCH.ROTATE);assert.ok(!canvas.on.touchstart);}finally{delete globalThis.window;}
});
test('two fingers zoom and turn the map between them, and seen from above each keeps its spot',()=>{
 const from=[[110,450],[210,400]],to=[[150,300],[190,520]],p=phone({tilt:89.99}),spots=from.map(p.spot);
 p.move(from,to);
 spots.forEach((spot,i)=>near(p.page(spot),to[i],'Finger '+i,.1));
 const gap=([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1]);near(p.pose().view,45*gap(from)/gap(to),'As much closer as the fingers are apart');
 const tilted=phone(),middle=tilted.spot([160,425]);tilted.move(from,to);near(tilted.page(middle),[170,410],'On a tilted map the spot between them stays there');
 const even=phone();even.move([[150,400],[200,380]],[[100,420],[250,360]]);near(even.pose().turn,30,'An even pinch does not turn');near(even.pose().tilt,47,'nor tilt');
});
test('at the closest view a pinch still moves the map with the fingers',()=>{
 const p=phone();p.move([[190,400],[194,400]],[[20,300],[360,300]]);near(p.pose().view,3,'Closest view');
 const spot=p.spot([190,400]);p.move([[180,400],[200,400]],[[100,300],[300,300]]);near(p.page(spot),[200,300],'The middle');near(p.pose().view,3,'No closer');
 p.move([[190,400],[190,400]],[[190,300],[190,300]]);assert.ok(p.pose().view>0,'Two fingers on one spot leave a view');
});
test('two fingers sliding up together tilt the map down to its limit and leave it in place',()=>{
 const p=phone(),slide=by=>p.move([[150,400],[230,405]],[[152,400+by],[231,405+by]]);
 slide(-70);const {tilt,turn,view:size,target}=p.pose();assert.ok(tilt>17&&tilt<22,`${tilt}`);near([turn,size],[30,45],'Neither turned nor zoomed',.5);
 assert.ok(Math.hypot(target[0],target[2])<1.5,'Only the first few pixels move it');
 slide(-300);near(p.pose().tilt,90-.43*180,'The limit');
 slide(150);assert.ok(p.pose().tilt>70,'Down tilts it back up');
 p.move([[150,550],[200,550]],[[125,550],[225,550]]);near(p.pose().view,size/2,'A pinch elsewhere zooms again',.5);
 const late=phone();late.fire('touchstart',[[150,400],[230,400]]);for(let y=8;y<=80;y+=8)late.fire('touchmove',[[150,400-y],[230,Math.min(400,416-y)]]);assert.ok(late.pose().tilt<30,'Also when one sets off a little later');
});
test('only a slide up or down tilts, not one to the side nor a pinch with one finger still',()=>{
 for(const [what,from,to] of [['To the side',[[250,400],[310,405]],[[150,380],[210,385]]],['One finger still',[[200,500],[205,440]],[[200,500],[205,300]]]]){
  const p=phone(),middle=p.spot([(from[0][0]+from[1][0])/2,(from[0][1]+from[1][1])/2]);p.move(from.map(([x,y])=>[x,y+3]),from,false);p.move(from,to);
  near(p.pose().tilt,47,what);assert.ok(Math.abs(p.page(middle)[0]-(to[0][0]+to[1][0])/2)<3,what+': it goes along');
 }
});
test('a finger that lifts or lands makes no jump, and the top view neither turns nor tilts',()=>{
 const p=phone(),hold=[[150,300],[210,420]];p.move([[100,350],[260,380]],hold,false);
 const before=p.pose();p.fire('touchend',[hold[1]]);p.fire('touchmove',[hold[1]]);near(p.pose().target,before.target,'One lifts');
 p.fire('touchstart',hold);p.fire('touchmove',hold);near(p.pose().target,before.target,'One lands');p.fire('touchend',[hold[1]]);
 const spot=p.spot(hold[1]);p.fire('touchmove',[[120,390]]);near(p.page(spot),[120,390],'The other goes on');
 const top=phone({tilt:89.99});top.ctx.controls.enableRotate=false;const {tilt,turn}=top.pose();
 top.move([[110,400],[210,400]],[[160,350],[165,480]]);top.move([[150,400],[230,400]],[[150,300],[230,300]]);
 near([top.pose().tilt,top.pose().turn],[tilt,turn],'Top view');assert.notEqual(top.pose().view,45);
});
test('a finger on the map ends flights and queued zooms, and OrbitControls takes neither it nor a pen',()=>{
 const {canvas,move,ctx:{controls}}=phone();let starts=0;controls.addEventListener('start',()=>starts++);
 move([[160,450]],[[70,390]]);assert.equal(starts,1);
 const down=pointerType=>canvas.on.pointerdown.forEach(run=>run({pointerId:pointerType,pointerType,button:0,clientX:160,clientY:450,pageX:160,pageY:450}));
 down('touch');assert.equal(controls.state,-1);
 down('pen');assert.notEqual(controls.state,-1,'It takes a pen for a mouse');move([[160,450]],[[70,390]]);assert.equal(controls.state,-1);
});
test('a drag or a pinch may start on a pin, even on one that goes meanwhile, and a finger on a button takes no part',()=>{
 const p=phone(),{pin,button,canvas,ctx:{controls}}=p;let ends=0,spot=p.spot([160,450]);controls.addEventListener('end',()=>ends++);
 p.move([[160,450]],[[70,390]],true,[pin]);near(p.page(spot),[70,390],'From a pin');assert.equal(ends,1,'OrbitControls hears nothing of a pin');
 p.move([[160,450]],[[70,390]],false,[pin]);p.fire('touchcancel',[],[],[pin]);assert.equal(ends,2,'Nor when the browser breaks off');
 spot=p.spot([160,425]);p.move([[110,450],[210,400]],[[150,300],[190,520]],true,[canvas,pin]);near(p.page(spot),[170,410],'A pinch from map and pin');assert.notEqual(p.pose().view,45);
 spot=p.spot([70,390]);p.move([[340,100],[70,390]],[[340,100],[160,450]],true,[button,canvas]);near(p.page(spot),[160,450],'A thumb rests on a button');
 spot=p.spot([160,450]);p.fire('touchstart',[[160,450]],[pin]);pin.around=null; // The streets are built anew.
 p.fire('touchmove',[[70,390]],[pin]);near(p.page(spot),[70,390],'From a pin that is gone');ends=0;p.fire('touchend',[],[],[pin]);assert.equal(ends,1);
});
test('one finger ends the automatic turning, and a second one makes it no tap',()=>{
 const {ctx,canvas,pin,fire}=phone();Object.assign(ctx,{pointerDown:[160,450]});ctx.controls.autoRotate=true;
 fire('touchstart',[[160,450]]);assert.equal(ctx.controls.autoRotate,false);assert.deepEqual(ctx.pointerDown,[160,450]);
 fire('touchstart',[[160,450],[210,400]],[canvas,pin]);assert.equal(ctx.pointerDown,null);
});
