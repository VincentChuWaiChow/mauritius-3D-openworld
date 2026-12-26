// The page's own start-up on the shipped data. Node has no WebGL, so it comes up in the 2D fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Matrix3,Vector2,Vector3} from 'three';
import {Picture,index,picturePen,serve} from '../world/island-files.js';

// Vite fills in `import.meta.env`; here the site lies at the root and no token is set.
registerHooks({load(url,context,next){
 const found=next(url,context);
 return url.endsWith('/explorer/core/context.js')?{...found,source:Buffer.from(found.source).toString().replaceAll('import.meta.env','({BASE_URL:""})')}:found;
}});

const host={clientWidth:390,clientHeight:844}; // A phone held upright.
function drawingPen(){
 const calls=[],saved=[];let at=new Matrix3();
 const matrix=(a,b,c,d,e,f)=>new Matrix3().set(a,c,e,b,d,f,0,0,1);
 return {calls,setTransform(...m){at=matrix(...m);},transform(...m){at=at.clone().multiply(matrix(...m));},save(){saved.push(at);},restore(){at=saved.pop();},
  drawImage(...args){calls.push({args,at});},clip(path){calls.push({clip:path});},fill(){},fillRect(){},beginPath(){},moveTo(){},lineTo(){},closePath(){}};
}
const screen=drawingPen();
function element(){
 const found=new Map(),pens={},el={style:{setProperty(){}},classList:{add(){},remove(){},toggle(){},contains:()=>false},dataset:{},on:{},children:[],value:'',textContent:'',hidden:true,checked:false,
  addEventListener(type,listener){el.on[type]=listener;},removeEventListener(){},setAttribute(){},getAttribute:()=>null,removeAttribute(){},focus(){},blur(){},after(){},remove(){},contains:()=>false,
  append(...added){el.children.push(...added);},replaceChildren(...added){el.children=added;},querySelectorAll:()=>[],
  querySelector:name=>found.get(name)??found.set(name,element()).get(name),getRootNode:()=>el,ownerDocument:{addEventListener(){},removeEventListener(){}},getBoundingClientRect:()=>({left:0,top:0,bottom:0,width:host.clientWidth,height:host.clientHeight}),
  // A canvas read back is one of the island's pictures; the other one is the screen.
  getContext:(type,options)=>type!=='2d'?null:options?pens.picture??=picturePen():screen};
 return el;
}
const page=element(),byId=new Map([['world',Object.assign(element(),host)]]),$=page.querySelector,queue=[],still={matches:true,addEventListener(){}},touch={matches:true};
for(const id of ['terrain-enabled','labels-check'])$(id).checked=true;
Object.assign(globalThis,{fetch:serve,Image:Picture,devicePixelRatio:1,matchMedia:query=>query==='(pointer:coarse)'?touch:still,window:page,requestAnimationFrame:run=>queue.push(run),getComputedStyle:()=>({position:'relative'}),
 Path2D:class{points=[];moveTo(x,z){this.points.push([x,z]);}lineTo(){}closePath(){}},
 document:Object.assign(page,{hidden:false,body:element(),documentElement:element(),createElement:element,createElementNS:element,
  getElementById:id=>byId.get(id)??$(id),querySelectorAll:()=>[]})});

const load=path=>import('../../../src/explorer/'+path);
const [{createContext},{init},{goRegion,groundAt,view},{THEMES},{fromGeo},roads,{viewportKeys},{updateTraffic},labels,{buildWorld},{animateScenery}]=await Promise.all(
 ['core/context.js','core/init.js','camera/view.js','world/style.js','core/geometry.js','roads/road-selection.js','streaming/track-detail.js','traffic/live-traffic.js','ui/labels.js','world/build-world.js','world/landmark-scenery.js'].map(load));
const {loadRoadData}=await load('roads/road-data.js'),{land}=await load('camera/focus.js');
const ctx=createContext();
await init(ctx,{...roads,...labels,viewportKeys,updateTraffic,buildWorld,animateScenery,loadRoadData});

let time=0;
async function frames(){ // On the clock of camera flights, a fifth of a second apart, until flights and downloads are over.
 for(let i=0;i<5||ctx.animation||ctx.streetRequest;i++){time=Math.max(time,performance.now())+200;for(const run of queue.splice(0))run(time);await new Promise(setImmediate);}
}
async function search(name){
 $('place-query').value=name;await $('place-query').on.input();await new Promise(setImmediate);$('place-search-form').onsubmit({preventDefault(){}});
}
// Where on the page a spot is seen.
const seen=(spot=ctx.controls.target)=>{
 const {clientWidth,clientHeight}=byId.get('world');ctx.camera.updateMatrixWorld();const {x,y}=spot.clone().project(ctx.camera);
 return [(x+1)*clientWidth/2,(1-y)*clientHeight/2];
};
const near=(actual,expected,what)=>assert.ok(Math.abs(actual-expected)<.01,`${what}: ${actual}, not ${expected}`);
const painted=theme=>{ // The ninth cell of the stand-in land picture is bare forest floor.
 const {data}=ctx.island.group.children[1].material[0].map.image.getContext('2d',{});
 assert.equal('#'+Buffer.from(data.subarray(32,35)).toString('hex'),THEMES[theme].ground.forest[0]);
};
const roadColours=()=>ctx.groups.roads.children.map(mesh=>mesh.userData.color);

test('the page comes up with the island in the scene, painted, flat without WebGL, and with plants',async()=>{
 assert.ok($('error').hidden,$('error-message').textContent);
 assert.ok(ctx.software&&ctx.island.group.parent===ctx.scene,'The island is in the scene');
 assert.ok(!$('terrain-enabled').checked&&$('terrain-enabled').disabled&&ctx.island.group.children[1].scale.y<.01,'The relief is off');
 await frames();
 painted('little');
 assert.ok(ctx.groups.plants?.children.length,'Plants');
});

test('the 2D view lays sea and land where the camera sees them, the land inside the coast',async()=>{
 const [x0,z0,x1,z1]=index.bounds,m=index.seaMargin;
 for(const [view,go] of [['the start',()=>{}],['the whole island',()=>$('overview').onclick()]]){
  go();await frames();screen.calls.length=0;ctx.markDirty();await frames();
  const pictures=screen.calls.filter(c=>c.args);assert.equal(pictures.length%2,0);
  for(const [name,call,west,north,east,south] of [['sea',pictures[0],x0-m,z0-m,x1+m,z1+m],['land',pictures[1],x0,z0,x1,z1]]){
   const [{width,height},left,top,across,down,x,z,wide,deep]=call.args,what=`${name} from ${view}`;
   near(x,west+left/width*(east-west),what+', west edge');near(z,north+top/height*(south-north),what+', north edge');
   near(wide,across/width*(east-west),what+', width');near(deep,down/height*(south-north),what+', depth');
   for(const corner of [[x+wide,z],[x,z+deep]]){
    const pen=new Vector2(...corner).applyMatrix3(call.at),seen=new Vector3(corner[0],0,corner[1]).project(ctx.camera);
    near(pen.x,(seen.x+1)*host.clientWidth/2,what+' across');near(pen.y,(1-seen.y)*host.clientHeight/2,what+' down');
   }
   // Where the window ends, the drawn part goes on, or the whole picture ends there, too.
   const corners=[[0,0],[1,0],[0,1],[1,1]].map(([u,v])=>new Vector2(u*host.clientWidth,v*host.clientHeight).applyMatrix3(call.at.clone().invert()));
   assert.ok(corners.every(p=>(p.x>=x||!left)&&(p.x<=x+wide||left+across===width)&&(p.y>=z||!top)&&(p.y<=z+deep||top+down===height)),what+' fills the window');
   assert.ok(view!=='the start'||across*down<width*height/4,what+' is only the part in view');
  }
 }
 const [start]=screen.calls.find(c=>c.clip).clip.points,coast=fromGeo(ctx.data.land[0][0]);
 near(start[0],coast.x,'Coast x');near(start[1],coast.z,'Coast z');
});

test('a searched landmark fills an upright phone and still shows its streets and plants',async()=>{
 const {x,z}=fromGeo([57.3213024,-20.4540752]),wholeIsland=()=>$('overview').onclick();
 for(const [from,go] of [['a town',()=>{}],
  // Tamarin leaves a camera span from which 180 works out a hair above it.
  ['the whole island, after Tamarin',async()=>{goRegion(ctx,'tamarin',false);wholeIsland();await frames();}],
  ['the flight to the whole island',wholeIsland]]){
  await go();await search('Le Morne Brabant');await frames();
  near(view(ctx),180,'View from '+from);
  near(Math.hypot(ctx.controls.target.x-x,ctx.controls.target.z-z),0,'Distance to Le Morne from '+from);
  assert.ok(ctx.roamingRegion?.roads.length&&ctx.groups.plants?.children.length,'Streets and plants from '+from);
 }
 await search('Chamarel Waterfall');const falls=ctx.searchLocation,rim=fromGeo(falls.center);
 near(ctx.controls.target.x-rim.x,falls.middle[0],'The pool in the middle, east');near(ctx.controls.target.z-rim.z,falls.middle[1],'and south');
 await search('Ganga Talao');near(view(ctx),75*844/390,'As much width as asked for');
 Object.assign(byId.get('world'),{clientWidth:844,clientHeight:390});
 await search('Ganga Talao');near(view(ctx),75,'A wide window needs no more height');
 Object.assign(byId.get('world'),host);
});

test('on a phone a searched place or road stands clear of its card, and leaving the place takes the card along',async()=>{
 // The card is the taller the more it holds, so it has to be filled before the camera makes room for it.
 const photo=()=>!$('hotspot-media').hidden,tops={'Trou aux Cerfs':470,Souillac:720,'Reef near Petit Sable':700},cards=[$('road-selection'),$('.region-card')],world=byId.get('world');
 const [road,place]=cards;Object.defineProperty(road,'offsetHeight',{get:()=>road.hidden?0:150});Object.defineProperty(place,'offsetHeight',{get:()=>$('clear-place').hidden?0:200});
 road.getBoundingClientRect=()=>({top:690,right:348});place.getBoundingClientRect=()=>({top:tops[$('region-name').textContent],right:348});
 $('.right-tools').getBoundingClientRect=()=>({left:world.clientWidth-60});document.querySelectorAll=names=>names==='#road-selection,.region-card'?cards:[];let position='fixed';globalThis.getComputedStyle=()=>({position});
 const at=([x,y],what)=>{near(seen()[0],x,what+', across');near(seen()[1],y,what+', down');};
 $('overview').onclick();
 await search('Souillac');assert.ok(!photo());at([165,432],'Above a card without a photo');
 assert.equal($('region-description').textContent,'Town','A place without a description says what it is');
 for(const [way,leave,then] of [['clearing it',()=>ctx.clearPlaceSelection(),[195,422]],['emptying the search field',()=>search(''),[195,422]],['the whole island',()=>$('overview').onclick(),[195,422]],
  ['a town',()=>goRegion(ctx,'tamarin',false),[195,422]],['a road',()=>search('La Valette Road').then(frames),[165,414]]]){
  $('detail').hidden=false;place.scrollTop=229;await search('Trou aux Cerfs');assert.ok(photo()&&$('detail').hidden&&!place.scrollTop);at([165,282],'Above the card with a photo');
  near(view(ctx),65*844/330,'All of it left of the buttons');assert.match($('region-description').textContent,/crater/);
  await leave();assert.ok(!photo()&&$('clear-place').hidden&&!ctx.searchLocation,'No card after '+way);at(then,'After '+way);
 }
 $('clear-road').onclick();at([195,422],'In the middle again without the road');
 await search('Trou aux Cerfs');await search('Tamarin Road');assert.ok(ctx.selectedRoad&&!ctx.selectedRoad.paths&&ctx.searchLocation);
 $('clear-road').onclick();at([165,282],'Above the card of the place again, after giving up a road that was still loading');
 for(let i=0;i<2;i++){await search('Reef near Petit Sable');await frames();} // The first search only loads the reefs.
 near(view(ctx),ctx.searchLocation.view*844/330,'All of a reef, which has no streets to keep in view');
 for(const [clientWidth,clientHeight,middle,size] of [[844,390,[566,195],65*390/312],[568,320,[428,160],65*320/160]]){
  Object.assign(world,{clientWidth,clientHeight});await search('Trou aux Cerfs');at(middle,'Beside the card on a phone held sideways');near(view(ctx),size,'All of it between card and buttons');
 }
 Object.assign(world,{clientWidth:384,clientHeight:330});tops['Trou aux Cerfs']=164;await search('Trou aux Cerfs');at([162,98.4],'Above the card in a split screen, wider than tall');near(view(ctx),65*330/131.2,'All of it there');
 Object.assign(world,host);position='relative';await search('Souillac');at([195,422],'In the middle where the card is not on the map');
 for(const [shape,left,top,right,bottom] of [[{clientWidth:1440,clientHeight:900},0,0,1440,900],[{clientWidth:844,clientHeight:390},348,0,784,390],[host,0,64,330,690]]){
  Object.assign(world,shape);
  for(const name of ['Tamarin Road','Avenue du Bounty']){ // One runs from west to east, the other from north to south.
   await search(name);await frames();
   for(const point of ctx.selectedRoad.paths.flat()){const [x,y]=seen(fromGeo(point));assert.ok(x>left&&x<right&&y>top&&y<bottom,`All of ${name} is in the free part of ${world.clientWidth} x ${world.clientHeight}, not at ${x}, ${y}`);}
  }
  position='fixed';
 }
 $('overview').onclick();document.querySelectorAll=()=>[];
});

test('the settings and a search take turns where they lie in the same place, as on a phone, and stay side by side elsewhere',async()=>{
 const index=ctx.roadIndex;
 const body=new Set(),settings=$('layers-panel'),searching=()=>body.has('search-active');
 document.body.classList={add:name=>body.add(name),remove:name=>body.delete(name),toggle(){},contains:name=>body.has(name)};
 const type=async()=>{$('place-query').value='Sou';await $('place-query').on.input();};
 let phone;Object.defineProperty(settings,'offsetHeight',{configurable:true,get:()=>settings.hidden||phone&&searching()?0:300});
 for(phone of [true,false]){
  await type();$('layers-button').onclick();assert.ok(!settings.hidden&&searching()!==phone,'Settings opened during a search');
  $('close-layers').onclick();assert.equal(searching(),!phone,'and closed again');$('layers-button').onclick();
  await type();assert.ok(searching()&&settings.hidden===phone,'A search begun with the settings open');
  $('dismiss-search').onclick();settings.hidden=false;ctx.roadIndex=null;
  void $('place-query').on.focus();assert.ok(searching()&&settings.hidden===phone,'and one that still loads its places and roads');
  ctx.roadIndex=index;settings.hidden=true;$('dismiss-search').onclick();
 }
 await type();$('layers-button').onclick();page.on.resize();assert.ok(searching()&&!settings.hidden,'Both open in a window that stays large');
 phone=true;ctx.camera.clearViewOffset();page.on.resize();assert.ok(searching()&&settings.hidden,'and then folded to the size of a phone');
 assert.ok(ctx.camera.view.enabled,'The view takes the new size too');$('dismiss-search').onclick();
});

test('a tap into the search field brings back the results that were left, and leaves alone what is there',async()=>{
 const results=$('place-results'),tap=()=>$('place-query').on.click();
 $('place-query').value='Sou';await $('place-query').on.input();const found=results.children.length;assert.ok(found>1&&!results.hidden);
 $('dismiss-search').onclick();assert.ok(results.hidden);await tap();assert.ok(!results.hidden&&!$('dismiss-search').hidden&&results.children.length===found);
 const [first]=results.children;await tap();assert.equal(results.children[0],first,'Not built anew');$('dismiss-search').onclick();
});

test('choosing a place puts the keyboard of a touch screen away, and leaves the search field focused elsewhere',async()=>{
 let away=0;$('place-query').blur=()=>away++;
 await search('Souillac');assert.equal(away,1);touch.matches=false;await search('Souillac');assert.equal(away,1);
});

test('the whole-island view shows all of the island on every shape of screen',async()=>{
 const world=byId.get('world');
 for(const [clientWidth,clientHeight] of [[320,533],[384,725],[820,1180],[844,390],[1440,900]]){
  Object.assign(world,{clientWidth,clientHeight});$('overview').onclick();await frames();ctx.camera.updateMatrixWorld();
  for(const point of ctx.data.land.flat()){const {x,y}=fromGeo(point).project(ctx.camera);assert.ok(Math.abs(x)<1&&Math.abs(y)<1,`${point} is on a screen of ${clientWidth} x ${clientHeight}`);}
 }
 Object.assign(world,host);
});

test('the wheel zooms to the spot under the pointer',async()=>{
 const at=[300,200],spot=groundAt(ctx,...at),size=view(ctx);
 ctx.renderer.domElement.on.wheel({preventDefault(){},stopImmediatePropagation(){},deltaY:-10,deltaMode:1,clientX:at[0],clientY:at[1]});await frames();await frames();
 near(view(ctx),size*Math.exp(-.4),'The view');
 seen(spot).forEach((v,i)=>near(v,at[i],'It stays'));
});

test('the theme and the relief switch repaint the island and rebuild the streets',async()=>{
 $('theme').value='dusk';$('theme').onchange();
 assert.ok(roadColours().includes(THEMES.dusk.roads),'Streets rebuilt in the new colours'); // Before a frame streams them anew.
 painted('dusk');
 const before=ctx.groups.roads;
 ctx.software=false;$('terrain-enabled').checked=true;$('terrain-enabled').onchange();ctx.software=true; // As with WebGL.
 assert.ok(ctx.surface===ctx.island.surface&&ctx.groups.roads!==before,'Streets rebuilt on the relief');
});

test('on a mountain the picture moves as asked and no more, and the view stays on the ground',async()=>{
 const {target}=ctx.controls,landed=what=>near(target.y,ctx.ground(target),what+': the height of the view'),frame=()=>{time+=200;for(const run of queue.splice(0))run(time);};
 goRegion(ctx,'tamarin');await frames();landed('A town');
 await search('Pieter Both');await frames();landed('A summit');assert.ok(target.y>81);
 const at=[300,300],spot=land(ctx,groundAt(ctx,...at)),summit=target.clone(),steps=[];assert.ok(target.y-spot.y>10,'A slope under the pointer');
 ctx.renderer.domElement.on.wheel({preventDefault(){},stopImmediatePropagation(){},deltaY:-40,deltaMode:1,clientX:at[0],clientY:at[1]});await frames();await frames();
 seen(spot).forEach((v,i)=>near(v,at[i],'The wheel zooms to the spot under the pointer'));landed('After the wheel');
 await search('Pieter Both');await frames();ctx.held.add('w');
 for(let i=0,last=seen(summit)[1];i<9;i++){frame();const now=seen(summit)[1];steps.push(now-last);last=now;landed('On the way');}
 ctx.held.clear();assert.ok(target.y<60,'Down from the summit');steps.forEach(step=>near(step,steps[0],'Each frame goes as far'));
 goRegion(ctx,'tamarin');ctx.animation.start=time;frame();assert.ok(ctx.animation&&Math.abs(target.y-ctx.ground(target))>5,'High above the ground');ctx.controls.dispatchEvent({type:'start'});
 const still=seen(spot);frame();frame();seen(spot).forEach((v,i)=>near(v,still[i],'A flight that is broken off stands still at once'));landed('Broken off');
 await search('Le Pouce');await frames();const {x,z}=target,tilt=ctx.controls.getPolarAngle();$('terrain-enabled').checked=false;$('terrain-enabled').onchange();await frames();
 near(target.x,x,'Without the relief the same spot is in the middle, east');near(target.z,z,'and south');near(target.y,0,'and down');near(ctx.controls.getPolarAngle(),tilt,'The view is tilted as before');
 goRegion(ctx,'port-louis');ctx.animation.start=time;frame();const goal=ctx.animation.toTarget.clone();ctx.software=false;$('terrain-enabled').checked=true;$('terrain-enabled').onchange();ctx.software=true;await frames();
 near(target.x,goal.x,'The relief comes back during a flight, which ends where it was going, east');near(target.z,goal.z,'and south');landed('Port Louis');assert.ok(target.y>1,'Not at the height of the sea');
});
