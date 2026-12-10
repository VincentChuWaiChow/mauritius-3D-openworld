import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {featurePolygons,buildingDimensions,buildingRoof,containsFootprint,pickBuilding,renderableBuildings,featureKey} from '../../../src/explorer/world/building-geometry.js';
import {selectLook} from '../../../src/explorer/world/style.js';
import {createStreetLayout} from '../../../src/explorer/roads/street-layout.js';
import {buildWorld} from '../../../src/explorer/world/build-world.js';
import {unproject} from '../../../src/explorer/core/geo.js';
import {THEMES} from '../../../src/explorer/world/style.js';
import {Group} from 'three';
import {showBuilding} from '../../../src/explorer/ui/building-detail.js';
import {collectFaces} from '../../../src/explorer/render/software-renderer.js';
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
 assert.equal(buildingDimensions({id:1,height:'500'}).clamped,true);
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
test('courtyard roads remain open and canopy clearance uses the inner wall',()=>{
 const [outer,...holes]=featurePolygons(courtyard,cartesian)[0],layout=createStreetLayout([{outer,holes}],[]);
 const holeRoad=layout.clipRoad([[4,0,4],[6,0,4],[6,0,6],[4,0,6]]);
 assert.equal(area(holeRoad.flatMap(p=>p.slice(1,-1).map((_,i)=>[p[0],p[i+1],p[i+2]]))),4);
 assert.deepEqual(layout.clipRoad([[1,0,1],[2,0,1],[2,0,2],[1,0,2]]),[]);
 assert.equal(layout.canPlant({x:5,z:5},.2),true);
 assert.equal(layout.canPlant({x:3.05,z:5},.4),false);
});
function scene(){
 const nodes=new Map();globalThis.document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);},querySelectorAll:()=>[]};
 const ctx={root:new Group(),markers:[],buildingHits:[],cars:[],cpuFaces:[],groups:{},selectedBuilding:null,roadTapVersion:0,
  data:{land:[],mainRoads:[],regions:[]},colors:{...THEMES.little},heightScale:1,demActive:false,terrainMeshes:null,software:false,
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
 const {ctx}=scene();ctx.demActive=true;ctx.surface={sceneHeight:p=>p.x*.1};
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
test('production inferred gable never creates geometry below its minimum height',()=>{
 const {ctx}=scene(),b={id:7,tags:{height:'10',min_height:'9','roof:shape':'gabled'},geometry:{type:'Polygon',coordinates:geographic([ring(0,0,4,2)])}};
 buildWorld(ctx,{id:'free',roads:[],parks:[],buildings:[b],simple:false});
 const vertices=meshTriangles(ctx.groups.buildings).flat();
 assert(vertices.every(v=>v[1]>=.9-1e-6&&v[1]<=1+1e-6));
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
