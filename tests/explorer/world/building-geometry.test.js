import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Raycaster} from 'three';
import {readFileSync} from 'node:fs';
import {featurePolygons,buildingDimensions,buildingRoof,containsFootprint,pickBuilding,renderableBuildings,featureKey} from '../../../src/explorer/world/building-geometry.js';
import {selectLook} from '../../../src/explorer/world/style.js';
import {createStreetLayout} from '../../../src/explorer/roads/street-layout.js';
import {buildWorld} from '../../../src/explorer/world/build-world.js';
import {unproject} from '../../../src/explorer/core/geo.js';
import {THEMES} from '../../../src/explorer/world/style.js';
import {BoxGeometry,Group,Mesh} from 'three';
import {showBuilding} from '../../../src/explorer/ui/building-detail.js';
import {collectFaces} from '../../../src/explorer/render/software-renderer.js';
import {TerrainSurface} from '../../../src/explorer/world/surface.js';
const ring=(x,z,w,h)=>[[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]];
const outer=ring(0,0,10,10),hole=ring(3,3,4,4);
const cartesian=([x,z])=>new Vector3(x,0,z);
const courtyard={id:'r12',geometry:{type:'Polygon',coordinates:[outer,hole]},tags:{height:'12','roof:shape':'flat'}};
const area=triangles=>triangles.reduce((sum,[a,b,c])=>sum+Math.abs((b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2]))/2,0);
test('courtyard caps preserve independent outer-minus-hole area and reject hole picking',()=>{
 const polygons=featurePolygons(courtyard,cartesian),roof=buildingRoof(polygons[0],buildingDimensions(courtyard),selectLook(courtyard));
 assert.equal(area(roof.roof),84);
 for(const triangle of roof.roof){const point={x:triangle.reduce((s,p)=>s+p[0],0)/3,z:triangle.reduce((s,p)=>s+p[2],0)/3};assert(containsFootprint(point,polygons));}
 assert.equal(containsFootprint({x:5,z:5},polygons),false);
 assert.equal(pickBuilding([{b:courtyard,polygons}],{x:5,z:5,y:1}),undefined);
 assert.equal(pickBuilding([{b:courtyard,polygons}],{x:1,z:1,y:1}).b.id,'r12');
});
test('multipolygon components and concavity remain separate without source mutation',()=>{
 const concave=[[0,0],[4,0],[4,1],[1,1],[1,4],[0,4],[0,0]];
 const feature={id:7,geometry:{type:'MultiPolygon',coordinates:[[concave],[ring(10,0,2,2)]]}};
 const before=JSON.stringify(feature),polygons=featurePolygons(feature,cartesian);
 const total=polygons.reduce((sum,rings)=>sum+area(buildingRoof(rings,{height:1,roofHeight:null},selectLook(feature),false,{'roof:shape':'flat'}).roof),0);
 assert.equal(total,11);assert.equal(polygons.length,2);assert.equal(JSON.stringify(feature),before);
});
test('height provenance distinguishes mapped, levels conversion and representative fallback',()=>{
 assert.equal(buildingDimensions({id:1,height:'30 ft'}).heightStatus,'mapped');
 assert.ok(Math.abs(buildingDimensions({id:1,height:'30 ft'}).metres-9.144)<1e-10);
 const levels=buildingDimensions({id:1,height:'bad',levels:'3'});assert.equal(levels.metres,9);assert.equal(levels.heightStatus,'estimated');
 const fallback=buildingDimensions({id:'r99',height:'Infinity',levels:'-2'});assert.equal(fallback.heightStatus,'representative');assert(fallback.metres>=5&&fallback.metres<=10);
 assert.equal(buildingDimensions({id:1,height:'120'}).metres,120);
 // No building is 6500 m high: the typing error gives way to the mapped levels.
 const typo=buildingDimensions({id:1,height:'6500',levels:'2'});assert.equal(typo.metres,6);assert.equal(typo.heightStatus,'estimated');
 const low=buildingDimensions({id:1,height:'1'});assert.equal(low.metres,1.5);assert.equal(low.clamped,true);
});
test('minimum height stays explicit; contradictory tags retain observations and disclose illustrative placement',()=>{
 const d=buildingDimensions({id:1,tags:{height:'12',min_height:'6'}},2);assert.equal(d.height,2.4);assert.equal(d.minimum,1.2);
 const conflicting=buildingDimensions({id:1,tags:{height:'4',min_height:'6'}});
 assert.equal(conflicting.minimum,0);assert.equal(conflicting.sourceMinimumMetres,6);assert.equal(conflicting.verticalStatus,'representative');assert.match(conflicting.issue,/conflict/);
 assert.equal(buildingDimensions({id:1,tags:{height:'12','building:min_level':'2'}}).minimumMetres,6);
});
test('every exterior and courtyard wall is selectable, but the interior void stays empty',()=>{
 const polygons=featurePolygons(courtyard,cartesian),entry={b:courtyard,polygons,bottomY:0,topY:2};
 for(const point of [[0,5],[10,5],[5,0],[5,10],[3,5],[7,5],[5,3],[5,7]])assert.equal(pickBuilding([entry],{x:point[0],z:point[1],y:1}),entry);
 assert.equal(pickBuilding([entry],{x:5,z:5,y:1}),undefined);
});
test('parts replace the outline once, preserving stable relation and way identities',()=>{
 const parent={id:12},part={id:13,parentId:12},relation={id:'r12',source:{type:'relation',id:12},geometry:{type:'Polygon',coordinates:[outer]}};
 const result=renderableBuildings([parent,part,relation,{...part}]);assert.deepEqual(result.map(b=>b.id),[13,'r12']);
 assert.notEqual(featureKey(parent),featureKey(relation));
 const newer={...parent,geometry:{type:'Polygon',coordinates:[outer]}};assert.equal(renderableBuildings([parent,newer])[0],newer);
});
test('simple mapped gable stays within total height and unsupported shapes remain explicit approximations',()=>{
 const b={id:1,geometry:{type:'Polygon',coordinates:[ring(0,0,4,2)]},tags:{height:'10','roof:shape':'gabled','roof:height':'2'}};
 const rings=featurePolygons(b,cartesian)[0],d=buildingDimensions(b),roof=buildingRoof(rings,d,selectLook(b),false,b.tags);
 assert.equal(roof.eave,.8);assert.equal(Math.max(...roof.roof.flat().map(v=>v[1])),1);assert.equal(roof.gables.length,2);
 const unsupported=buildingRoof(rings,d,selectLook(b),false,{'roof:shape':'hipped'});assert.match(unsupported.approximation,/Flat approximation/);
});
test('only a rectangle carries the gable of an iron roof',()=>{
 const look={...selectLook({id:1}),pitched:true},gables=(...rings)=>buildingRoof(rings.map(shape=>shape.map(([x,z])=>cartesian([x,z]))),{height:1,roofHeight:null},look,false,{}).gables.length;
 assert.equal(gables([[0,0],[4,0],[4,2],[0,2]]),2);assert.equal(gables([[0,0],[4,0],[4,4],[0,4]],[[1,1],[1,3],[3,3],[3,1]]),0,'courtyard');
 for(const shape of [[[0,0],[4,0],[3,2],[1,2]],[[0,0],[4,0],[4,1],[2,1],[2,3],[0,3]]])assert.equal(gables(shape),0);
});
test('courtyard roads remain open and canopy clearance uses the inner wall',()=>{
 const [outer,...holes]=featurePolygons(courtyard,cartesian)[0],layout=createStreetLayout([{outer,holes}],[]);
 const holeRoad=layout.clipRoad([[4,0,4],[6,0,4],[6,0,6],[4,0,6]]);
 assert.equal(area(holeRoad.flatMap(p=>p.slice(1,-1).map((_,i)=>[p[0],p[i+1],p[i+2]]))),4);
 assert.deepEqual(layout.clipRoad([[1,0,1],[2,0,1],[2,0,2],[1,0,2]]),[]);
 assert.equal(layout.canPlant({x:5,z:5},.2),true);
 assert.equal(layout.canPlant({x:3.05,z:5},.4),false);
});
function scene(){
 const nodes=new Map();globalThis.document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,{append(){}});return nodes.get(id);},querySelectorAll:()=>[],createElement:()=>({setAttribute(){},querySelector:()=>({}),remove(){}})};globalThis.getComputedStyle=()=>({});
 const ctx={root:new Group(),markers:[],buildingHits:[],cars:[],cpuFaces:[],groups:{},selectedBuilding:null,roadTapVersion:0,
  data:{land:[],mainRoads:[],regions:[]},colors:{...THEMES.little},heightScale:1,software:false,
  controls:{target:new Vector3()},textures:()=>null,trafficLines:[],selectedRoad:null,marineControls:null,markDirty(){}};
 return {ctx,nodes};
}
const geographic=coordinates=>coordinates.map(ring=>ring.map(([x,z])=>unproject({x,z})));
function meshTriangles(group,color){
 return group.children.filter(mesh=>!color||mesh.userData.color===color).flatMap(mesh=>{
  const a=mesh.geometry.attributes.position.array,out=[];for(let i=0;i<a.length;i+=9)out.push([Array.from(a.slice(i,i+3)),Array.from(a.slice(i+3,i+6)),Array.from(a.slice(i+6,i+9))]);return out;
 });
}
test('production world meshes preserve courtyard caps and raised foundations on sloped terrain',()=>{
 const {ctx}=scene();ctx.surface={sceneHeight:p=>p.x*.1};
 const b={...courtyard,tags:{height:'10',min_height:'2','roof:shape':'flat'},geometry:{type:'Polygon',coordinates:geographic([outer,hole])}};
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[b],simple:false});
 assert.equal(ctx.buildingHits.length,1);const hit=ctx.buildingHits[0];
 assert.ok(Math.abs(hit.ground-1)<1e-8);assert.ok(Math.abs(hit.bottomY-1.2)<1e-8);assert.ok(Math.abs(hit.topY-2)<1e-8);
 const roof=meshTriangles(ctx.groups.buildings,ctx.colors.roofs[selectLook(b).roof]);
 assert.ok(Math.abs(area(roof)-84)<1e-5);
 assert(roof.flat().every(p=>Math.abs(p[1]-2)<1e-6));
 const windows=meshTriangles(ctx.groups.buildings,'#456665');assert(windows.length>0);
 for(const face of windows){
  const center={x:face.reduce((sum,p)=>sum+p[0],0)/3,z:face.reduce((sum,p)=>sum+p[2],0)/3};
  assert.equal(containsFootprint(center,hit.polygons),false,'Windows sit outside exterior walls or toward the courtyard, never behind the solid wall');
 }
 assert.equal(pickBuilding(ctx.buildingHits,{x:5,z:5,y:2}),undefined);
});
test('a house on a slope stands on its highest ground, and its walls reach down to the lowest',()=>{
 const {ctx}=scene();ctx.surface={sceneHeight:p=>p.x*.1};
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[{id:1,tags:{height:'10'},geometry:{type:'Polygon',coordinates:geographic([ring(0,0,10,10)])}}],simple:true});
 const [{ground,bottomY}]=ctx.buildingHits;
 assert.ok(Math.abs(ground-1)<1e-8&&bottomY<0&&bottomY>-.1,`from ${bottomY} to ${ground}`);
});
test('production inferred gable never creates geometry below its minimum height',()=>{
 const {ctx}=scene(),b={id:7,tags:{height:'10',min_height:'9','roof:shape':'gabled'},geometry:{type:'Polygon',coordinates:geographic([ring(0,0,4,2)])}};
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[b],simple:false});
 const vertices=meshTriangles(ctx.groups.buildings).flat();
 assert(vertices.every(v=>v[1]>=.9-1e-6&&v[1]<=1+1e-6));
});
test('roof equipment belongs to its building',()=>{
 const tanked=[];for(let id=1;tanked.length<2;id++){const look=selectLook({id});if(look.tank&&!look.pitched)tanked.push(id);}
 const {ctx}=scene(),buildings=tanked.map((id,i)=>({id,tags:{height:'10'},geometry:{type:'Polygon',coordinates:geographic([ring(i*20,0,10,10)])}}));
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings,simple:false});ctx.root.updateMatrixWorld(true);
 const meshes=ctx.groups.buildings.children,tank=meshes.find(mesh=>mesh.userData.color===ctx.colors.tank);assert(tank);
 const a=tank.geometry.attributes.position.array;
 for(const entry of ctx.buildingHits){
  // Straight down onto the middle of this building's tank.
  const xs=[],zs=[];for(let i=0;i<a.length;i+=3)if(Math.abs(a[i]-entry.center.x)<5){xs.push(a[i]);zs.push(a[i+2]);}
  const middle=v=>(Math.min(...v)+Math.max(...v))/2;
  const [hit]=new Raycaster(new Vector3(middle(xs),10,middle(zs)),new Vector3(0,-1,0)).intersectObjects(meshes,false);
  assert.equal(hit.object,tank);assert(hit.point.y>entry.topY);
  assert.equal(pickBuilding(ctx.buildingHits,hit.point,hit),entry);
 }
});
test('actual Bank of Mauritius compiled roof and every first-hit window retain their owner',()=>{
 const tile=JSON.parse(readFileSync(new URL('../../../public/explorer/pilot/port-louis/tiles/100_167.json',import.meta.url),'utf8'));
 const b=tile.buildings.find(b=>b.id===495749401),{ctx}=scene();assert(b);
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[b],simple:false});ctx.root.updateMatrixWorld(true);
 const entry=ctx.buildingHits[0],meshes=ctx.groups.buildings.children;
 const [roof]=new Raycaster(entry.center.clone().add(new Vector3(0,10,0)),new Vector3(0,-1,0)).intersectObjects(meshes,false);
 assert.equal(roof.object.userData.color,'#bdb9ae');
 assert.equal(pickBuilding(ctx.buildingHits,roof.point,roof),entry);
 const windows=meshes.find(mesh=>mesh.userData.color==='#456665'),positions=windows.geometry.attributes.position.array;
 let tested=0;
 for(let i=0;i<positions.length;i+=9){
  const a=new Vector3(...positions.slice(i,i+3)),b=new Vector3(...positions.slice(i+3,i+6)),c=new Vector3(...positions.slice(i+6,i+9));
  const center=a.clone().add(b).add(c).multiplyScalar(1/3),normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  const [hit]=new Raycaster(center.clone().addScaledVector(normal,1),normal.clone().negate()).intersectObjects(meshes,false);
  if(!hit||hit.object!==windows||hit.point.distanceTo(center)>.001)continue;
  tested++;assert.equal(pickBuilding(ctx.buildingHits,hit.point,hit),entry);
 }
 assert.equal(tested,676,'Actual exterior-window first-hit regression coverage');
});
test('merged face ranges distinguish adjacent parts and multipolygon components without filling courtyards',()=>{
 const {ctx}=scene(),make=(id,coordinates,parentId)=>({id,parentId,tags:{height:'10','roof:shape':'flat'},geometry:{type:'MultiPolygon',coordinates:coordinates.map(geographic)}});
 const parent=make(12,[[ring(0,0,20,10)]]),part=make(24,[[ring(0,0,4,4)],[ring(10,0,4,4),ring(11,1,2,2)]],12);
 const neighbor=make(36,[[ring(4.01,0,4,4)]],12);
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[parent,part,neighbor],simple:false});ctx.root.updateMatrixWorld(true);
 assert.deepEqual(ctx.buildingHits.map(e=>e.b.id),[24,24,36]);
 const entries=[...ctx.buildingHits].reverse(),meshes=ctx.groups.buildings.children;
 // All three entries share each palette bucket: compilation must retain each
 // component's exact nonzero range offsets, not just its color or parent ID.
 for(const mesh of meshes){
  const ranges=mesh.userData.buildingRanges;assert(ranges?.length);
  assert.equal(ranges[0].start,0);
  for(let i=1;i<ranges.length;i++)assert.equal(ranges[i-1].end,ranges[i].start);
  assert.equal(ranges.at(-1).end,mesh.geometry.attributes.position.count/3);
 }
 for(const [x,z,id] of [[2,2,24],[10.5,2,24],[6,2,36]]){
  const [hit]=new Raycaster(new Vector3(x,5,z),new Vector3(0,-1,0)).intersectObjects(meshes,false);
  assert.equal(pickBuilding(entries,hit.point,hit).b.id,id);
 }
 const windows=meshes.find(mesh=>mesh.userData.color==='#456665'),a=windows.geometry.attributes.position.array;
 let sharedEdgeHit=false;
 for(let i=0;i<a.length;i+=9){
  if(Math.abs(a[i]-4.016)>.00001||Math.abs(a[i+3]-4.016)>.00001||Math.abs(a[i+6]-4.016)>.00001)continue;
  const center=new Vector3((a[i]+a[i+3]+a[i+6])/3,(a[i+1]+a[i+4]+a[i+7])/3,(a[i+2]+a[i+5]+a[i+8])/3);
  const [hit]=new Raycaster(center.clone().add(new Vector3(.005,0,0)),new Vector3(-1,0,0)).intersectObjects(meshes,false);
  assert.equal(hit.object,windows);assert.equal(pickBuilding(entries,hit.point).b.id,36,'Point-only attribution is ambiguous inside the neighbor');
  assert.equal(pickBuilding(entries,hit.point,hit).b.id,24,'Exact rendered face belongs to the first part');sharedEdgeHit=true;break;
 }
 assert(sharedEdgeHit);
 assert.deepEqual(new Raycaster(new Vector3(12,5,2),new Vector3(0,-1,0)).intersectObjects(meshes,false),[]);
 assert.equal(pickBuilding(entries,{x:12,y:1,z:2}),undefined);
});
test('empty footprint components fail preflight without disposing a completed world',()=>{
 for(const geometry of [
  {type:'Polygon',coordinates:[]},{type:'Polygon',coordinates:[[]]},
  {type:'MultiPolygon',coordinates:[]},{type:'MultiPolygon',coordinates:[[]]},
  {type:'MultiPolygon',coordinates:[[outer],[]]},{type:'MultiPolygon',coordinates:[[outer,[]]]}
 ]){
  const {ctx}=scene();buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[{...courtyard,geometry:{type:'Polygon',coordinates:geographic([outer,hole])}}],simple:true});
  const children=[...ctx.root.children],hits=ctx.buildingHits,mesh=ctx.groups.buildings.children[0];let disposed=false;
  mesh.geometry.addEventListener('dispose',()=>{disposed=true;});
  for(const collection of ['buildings','parks']){
   assert.throws(()=>buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[],[collection]:[{id:99,geometry}],simple:true}),/footprint/);
   assert.deepEqual(ctx.root.children,children);assert.equal(ctx.buildingHits,hits);assert.equal(disposed,false);
  }
 }
});
test('production part volumes omit their outline; public-space holes survive scene assembly',()=>{
 const {ctx}=scene();
 const make=(id,shape,height,parentId)=>({id,parentId,tags:{height, 'roof:shape':'flat'},geometry:{type:'Polygon',coordinates:geographic([shape])}});
 buildWorld(ctx,{id:'free',roads:[],simple:true,buildings:[make(1,outer,'8'),make(2,ring(0,0,5,10),'8',1),make(3,ring(5,0,5,10),'12',1)],parks:[{...courtyard,geometry:{type:'Polygon',coordinates:geographic([outer,hole])}}]});
 assert.deepEqual(ctx.buildingHits.map(h=>h.b.id),[2,3]);
 assert.ok(Math.abs(area(meshTriangles(ctx.groups.buildings))-100)<1e-5,'No duplicate parent roof or volume');
 assert.ok(Math.abs(area(meshTriangles(ctx.groups.nature))-84)<1e-5,'Park hole is not filled');
});
test('park surfaces remain below road crossings and before elevated roads in software ordering',()=>{
 const {ctx}=scene();
 const park={id:19,geometry:{type:'Polygon',coordinates:geographic([ring(-3,-3,6,6)])}};
 buildWorld(ctx,{id:'free',roads:[{id:1,kind:'residential',points:[unproject({x:-5,z:0}),unproject({x:5,z:0})]}],buildings:[],parks:[park],simple:true});
 const grass=meshTriangles(ctx.groups.nature,ctx.colors.park).flat(),road=meshTriangles(ctx.groups.roads).flat();
 assert(grass.length&&road.length);assert(Math.max(...grass.map(p=>p[1]))<Math.min(...road.map(p=>p[1])));
 for(const mesh of ctx.groups.nature.children)if(mesh.userData.color===ctx.colors.park){const a=mesh.geometry.attributes.position.array;for(let i=1;i<a.length;i+=3)a[i]+=20;}
 collectFaces(ctx);
 assert(ctx.cpuFaces.filter(face=>face.mesh.userData.color===ctx.colors.park).every(face=>face.order===2));
});
test('building panel identifies relation sources and levels-derived height without invented survey claims',()=>{
 const {ctx,nodes}=scene();
 showBuilding(ctx,{b:{id:'r12',source:{type:'relation',id:12},levels:'3',datasetSource:{timestamp:'2026-12-10T06:22:01Z'}},known:true});
 assert.equal(nodes.get('building-link').href,'https://www.openstreetmap.org/relation/12');
 assert.match(nodes.get('building-description').textContent,/estimated from mapped levels/);
 assert.match(nodes.get('building-description').textContent,/2026-12-10T06:22:01Z/);
});
test('roads, their picking line and a selected road\'s outline lie on the relief, one above the other, near and from afar',()=>{
 // A ridge across the road, tilted sideways too: a ribbon that is not draped cuts into it.
 const positions=[[-30,0],[1,6],[30,0]].flatMap(([x,y])=>[-20,20].flatMap(z=>[x,y+z*.2+5,z]));
 const surface=new TerrainSurface(positions,[0,1,3,0,3,2,2,3,5,2,5,4]);
 const points=[[-10,0],[11,0]].map(([x,z])=>unproject({x,z})),road={id:1,kind:'residential',points};
 const above=vertices=>{
  const heights=vertices.map(([x,y,z])=>y-surface.sceneHeight({x,z}));
  assert(heights.length&&Math.max(...heights)-Math.min(...heights)<1e-4,'follows the relief');return heights[0];
 };
 const casings=[false,true].map(overview=>{
  const {ctx}=scene();Object.assign(ctx,{surface,span:100,camera:{zoom:1},host:{clientHeight:900},selectedRoad:{paths:[points]}});
  ctx.data.mainRoads=[road];
  buildWorld(ctx,{id:'free',roads:[road],parks:[],buildings:[],simple:true},overview);
  const {roads,roadSelection}=ctx.groups,layers=[[roads,ctx.colors.sidewalk],[roads,ctx.colors.roads],[roadSelection,'#fffef8'],[roadSelection,'#175b45']]
   .map(([group,color])=>above(meshTriangles(group,color).flat()));
  assert(layers[0]>0&&layers.every((height,i)=>!i||height>layers[i-1]),'casing, road, white, green: '+layers);
  if(!overview)assert(above(ctx.roadPickPaths.flatMap(line=>line.points.map(p=>p.toArray())))>0);
  return layers[0];
 });
 assert(casings[1]>casings[0]*10,'seen from afar, roads need far more height to stay above the ground');
});
test('the fallback renderer shades a mesh once and still picks up new ones',()=>{
 const {ctx}=scene(),add=()=>{const mesh=new Mesh(new BoxGeometry().toNonIndexed());ctx.root.add(mesh);return mesh;};
 add();collectFaces(ctx);const first=ctx.cpuFaces,added=add();collectFaces(ctx);
 assert(first.length&&first.every((face,i)=>ctx.cpuFaces[i]===face),'kept, not shaded again');
 assert.equal(ctx.cpuFaces.filter(face=>face.mesh===added).length,first.length);
});
