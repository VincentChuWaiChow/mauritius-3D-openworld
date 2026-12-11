// Builds (and clears) the scene for a region, an overview or streamed streets.
import {goRegion} from '../camera/view.js';
import {fromGeo,inPolygon,seeded,vector} from '../core/geometry.js';
import {collectFaces} from '../render/software-renderer.js';
import {clearRoadHover,drawSelectedRoad} from '../roads/road-selection.js';
import {createStreetLayout,roadStyle} from '../roads/street-layout.js';
import {localCarPlan} from '../traffic/cars.js';
import {drawTraffic} from '../traffic/live-traffic.js';
import {nearbyCarRoads,routedFleet} from '../traffic/simulated-traffic.js';
import {showBuilding} from '../ui/building-detail.js';
import {$} from '../ui/dom.js';
import {marker} from '../ui/labels.js';
import {box,compile,groundY,group,path,polygon,quad,tri} from './primitives.js';
import {selectLook,windowSlots} from './style.js';
import {buildTerrainGeometry} from './terrain.js';
import {palm,roadsideTrees,tree} from './vegetation.js';
import {buildingDimensions,buildingRoof,featurePolygons,renderableBuildings} from './building-geometry.js';
import * as THREE from 'three';
export function clearWorld(ctx){ctx.renderedStreet=null;ctx.localTraffic=null;ctx.lastCarTime=-Infinity;ctx.sceneryKey='';ctx.markers.forEach(m=>m.el.remove());ctx.markers=[];ctx.cars=[];ctx.buildingHits=[];ctx.selectedBuilding=null;ctx.cpuFaces=[];ctx.root.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose()});ctx.root.clear();ctx.groups={};$('detail').hidden=true;}
function buildRoof(ctx,g,points,roof,wall,y,height,look){
 polygon(ctx,g,roof,points,y+height);
 if(points.length!==4||height>1.9||!look.pitched)return;
 const edge=points.map((p,i)=>Math.hypot(p.x-points[(i+1)%4].x,p.z-points[(i+1)%4].z));
 if(Math.min(...edge)<.65||Math.max(...edge)>9)return;
 const mids=(i,j)=>[(points[i].x+points[j].x)/2,(points[i].z+points[j].z)/2];
 const first=edge[0]>=edge[1]?[0,3,1,2]:[0,1,3,2];
 const [a,b,c,d]=first, ridgeA=mids(a,b),ridgeB=mids(c,d),rise=Math.min(.44,Math.min(...edge)*.29);
 const v=(i,yy)=>[points[i].x,yy,points[i].z],r=(mid)=>[mid[0],y+height+rise,mid[1]];
 quad(g,roof,v(a,y+height),v(c,y+height),r(ridgeB),r(ridgeA));
 quad(g,roof,v(b,y+height),v(d,y+height),r(ridgeB),r(ridgeA));
 tri(g,wall,v(a,y+height),v(b,y+height),r(ridgeA));
 tri(g,wall,v(c,y+height),v(d,y+height),r(ridgeB));
}
export function buildWorld(ctx,region,isOverview=false){
 // Validate/prepare before disposing the completed scene. Invalid new input must
 // not clear working geometry or silently replace a courtyard with an exterior.
 const buildings=isOverview?[]:renderableBuildings(region.buildings).map(b=>({b,polygons:featurePolygons(b),dimensions:buildingDimensions(b,ctx.heightScale),look:selectLook(b)}));
 const parks=isOverview?[]:region.parks.map(p=>featurePolygons(p));
 clearWorld(ctx);if(region.id!=='free')ctx.current=region;ctx.overviewMode=isOverview;
 ctx.roadTapVersion++;clearRoadHover(ctx,true);ctx.roadPickPaths=isOverview?[]:region.roads.flatMap(road=>{
  const points=road.points.map(fromGeo);
  return ctx.demActive&&ctx.surface?ctx.surface.trace(points.map(p=>[p.x,p.z]),.06).map(line=>({wayId:road.id,points:line.map(p=>vector(...p))})):
   [{wayId:road.id,points:points.map(p=>p.setY(.06))}];
 });
 const land=group(ctx,'land'),road=group(ctx,'roads'),nature=group(ctx,'nature'),build=group(ctx,'buildings'),traffic=group(ctx,'traffic');
 const buildingRanges=new Map();
 group(ctx,'flow');
 const polys=ctx.data.land.map(r=>r.slice(0,-1).map(fromGeo));
 const currentMesh=ctx.terrainMeshes?.overview;
 if(ctx.demActive&&currentMesh){
   // An opaque THREE namespace argument prevents pruning its unused exports.
   const g=buildTerrainGeometry({BufferGeometry:THREE.BufferGeometry,Float32BufferAttribute:THREE.Float32BufferAttribute,Color:THREE.Color},currentMesh,ctx.surface,ctx.colors);
   const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:1,side:THREE.DoubleSide}));
   mesh.receiveShadow=true;mesh.userData.color=ctx.colors.land;land.add(mesh);
 }else for(const p of polys)polygon(ctx,land,ctx.colors.land,p,0);
 for(const p of polys)path(ctx,land,ctx.colors.shore,[...p,p[0]],isOverview?7:1.2,.035);
 const projectedRoads=(isOverview?ctx.data.mainRoads:region.roads).map(r=>({...r,points:r.points.map(fromGeo)}));
 const streetLayout=isOverview?null:createStreetLayout(buildings.flatMap(b=>b.polygons.map(([outer,...holes])=>({outer,holes}))),projectedRoads);
 for(const r of streetLayout?.roads??projectedRoads){
  const {width,casing}=r.style??roadStyle(r.kind),pts=r.points;
  path(ctx,road,ctx.colors.sidewalk,pts,isOverview?Math.max(width,6):casing,.045,streetLayout);
  path(ctx,road,ctx.colors.roads,pts,isOverview?Math.max(width*.8,4):width,.055,streetLayout);
  if(!isOverview&&['motorway','trunk','primary','secondary'].includes(r.kind))path(ctx,road,'#d6d7bd',pts,.04,.065,streetLayout);
 }
 if(!isOverview){
 for(const park of parks)for(const [outer,...holes] of park)polygon(ctx,nature,ctx.colors.park,outer,.025,holes);
 for(const plan of buildings)for(const rings of plan.polygons){
  const starts=new Map([...(build.userData.buckets??[])].map(([color,positions])=>[color,positions.length/9]));
  const {b,dimensions,look}=plan,[p,...holes]=rings;
  const bounds=new THREE.Box3().setFromPoints(p),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const h=dimensions.height,known=dimensions.known;
  const ground=Math.max(...rings.flat().map(v=>groundY(ctx,v))),foundation=Math.min(...rings.flat().map(v=>groundY(ctx,v)));
  const roof=ctx.colors.roofs[look.roof],wall=ctx.colors.walls[look.wall];
  const roofInfo=b.geometry?buildingRoof(rings,dimensions,look,region.simple,b.tags):null;
  const eave=roofInfo?.eave??h,bottom=dimensions.minimum>0?ground+dimensions.minimum:foundation-.02;
  // Appearance is art-directed. The polygon remains the mapped OSM footprint.
  if(!ctx.demActive)polygon(ctx,land,'#8ea779',p.map(v=>vector(v.x+.8,0,v.z+.5)),.02,holes.map(r=>r.map(v=>vector(v.x+.8,0,v.z+.5))));
  if(roofInfo){
   const raised=triangle=>triangle.map(([x,y,z])=>[x,ground+y,z]);
   for(const face of roofInfo.roof)tri(build,roof,...raised(face));
   for(const face of roofInfo.gables)tri(build,wall,...raised(face));
  }else if(region.simple)polygon(ctx,build,roof,p,ground+h);else buildRoof(ctx,build,p,roof,wall,ground,h,look);
  if(dimensions.minimum>0)polygon(ctx,build,wall,p,bottom,holes);
  for(const ring of rings)for(let i=0;i<ring.length;i++){
    const a=ring[i],d=ring[(i+1)%ring.length];
    quad(build,wall,[a.x,bottom,a.z],[d.x,bottom,d.z],[d.x,ground+eave,d.z],[a.x,ground+eave,a.z]);
    const dx=d.x-a.x,dz=d.z-a.z,len=Math.hypot(dx,dz);
    if(region.simple||len<.7||len>18)continue;
    const direction=b.geometry?-1:1;
    const nx=direction*dz/len*.016,nz=-direction*dx/len*.016;
    for(const w of windowSlots(len,eave-dimensions.minimum,look.windowStyle)){
       const x=a.x+dx*w.t+nx,z=a.z+dz*w.t+nz;
       const u=dx/len*w.width/2,v=dz/len*w.width/2;
       const y0=ground+dimensions.minimum+w.y,y1=y0+w.height;
       quad(build,'#456665',[x-u,y0,z-v],[x+u,y0,z+v],[x+u,y1,z+v],[x-u,y1,z-v]);
    }
  }
  if(!region.simple&&!(roofInfo?roofInfo.gables.length:look.pitched)&&look.equipment&&size.x>.9&&size.z>.9&&!holes.length){
    box(build,'#a7ad9b',center.x,ground+h,center.z,Math.min(size.x*.26,.85),.12,Math.min(size.z*.24,.8));
  }
  const entry={b,points:p,polygons:[rings],center:vector(center.x,ground+h,center.z),height:h,ground,known,
   bottomY:bottom,topY:ground+h+(b.geometry?0:.44),heightInfo:dimensions,roofInfo};
  ctx.buildingHits.push(entry);
  // tri/quad append nine position values per triangle to each color bucket.
  // compile preserves this order in a non-indexed BufferGeometry, so its
  // raycast faceIndex addresses these exact half-open triangle ranges.
  for(const [color,positions] of build.userData.buckets??[]){
   const start=starts.get(color)??0,end=positions.length/9;if(end===start)continue;
   if(!buildingRanges.has(color))buildingRanges.set(color,[]);
   buildingRanges.get(color).push({start,end,entry});
  }
 }
 for(const t of roadsideTrees(region,polys,streetLayout)){if(t.palm)palm(ctx,nature,t.x,t.z,t.size);else tree(ctx,nature,t.x,t.z,t.size,t.seed);}
 for(const b of ctx.buildingHits.filter(b=>b.b.name).slice(0,8)){const icon=/bank/i.test(b.b.name)?'🏦':/mosq|church|temple/i.test(b.b.name)?'🏛':/market|shop|store/i.test(b.b.name)?'🛍':'📍';marker(ctx,b.b.name,icon,b.center,()=>showBuilding(ctx,b));}
 const routed=routedFleet(region.tileKeys);
 const focus=region.id==='free'?ctx.controls.target.clone():region.center?fromGeo(region.center):ctx.controls.target;
 const local=nearbyCarRoads(projectedRoads,focus,14-routed.length).map(road=>localCarPlan(ctx,road));
 if(region.id==='free'&&local.length)ctx.localTraffic={roads:projectedRoads,focus};
 for(const [i,plan]of [...routed,...local].entries()){const g=new THREE.Group();traffic.add(g);const paint=['#efce67','#b95747','#e8e7dc','#367586','#94acb7'][i%5];
 box(g,paint,0,.045,0,.18,.075,.44);
 box(g,'#394f5b',0,.12,-.015,.155,.06,.22);
 box(g,paint,0,.18,-.015,.14,.016,.14);
 for(const x of [-.09,.09])for(const z of [-.135,.135])box(g,'#293133',x,.005,z,.025,.07,.075);
 for(const x of [-.061,.061]){box(g,'#fff0c5',x,.08,.22,.037,.025,.006);box(g,'#b83c37',x,.08,-.22,.037,.025,.006);}
 compile(ctx,g);g.visible=!plan.sample;ctx.cars.push({g,...plan});}
 }else{
 for(const r of ctx.data.regions)marker(ctx,r.name,r.icon,fromGeo(r.center),()=>goRegion(ctx,r.id));
 // Overview uses DEM only. Named illustrative scenery loads in nearby detail views.
 }
 for(const g of [land,road,nature,build])compile(ctx,g);
 for(const mesh of build.children)mesh.userData.buildingRanges=buildingRanges.get(mesh.userData.color);
 document.querySelectorAll('[data-layer]').forEach(input=>ctx.groups[input.dataset.layer].visible=input.checked);
 if(ctx.trafficLines.length && !isOverview)drawTraffic(ctx);
 if(ctx.selectedRoad?.paths)drawSelectedRoad(ctx);
 ctx.marineControls?.refreshSurface(ctx.demActive+':'+ctx.themeId);
 if(ctx.software)collectFaces(ctx);ctx.markDirty();
 // Retain only the keys represented by this completed scene, never pending tiles.
 ctx.renderedStreet=!isOverview&&region.id==='free'?region:null;
}
