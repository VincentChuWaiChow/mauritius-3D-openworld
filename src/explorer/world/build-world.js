// Builds (and clears) the scene for a region, an overview or streamed streets.
import {goRegion} from '../camera/view.js';
import {fromGeo,seeded,vector} from '../core/geometry.js';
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
import * as THREE from 'three';
export function clearWorld(ctx){ctx.renderedStreet=null;ctx.localTraffic=null;ctx.lastCarTime=-Infinity;ctx.sceneryKey='';ctx.markers.forEach(m=>m.el.remove());ctx.markers=[];ctx.cars=[];ctx.buildingHits=[];ctx.selectedBuilding=null;ctx.cpuFaces=[];ctx.root.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose()});ctx.root.clear();ctx.groups={};$('detail').hidden=true;}
export function inPolygon(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a.z>p.z)!==(b.z>p.z))&&(p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x))inside=!inside;}return inside;}
function heightMeters(value){
 if(value==null)return NaN;
 const text=String(value).trim().toLowerCase().replace(',','.');
 const m=text.match(/^([0-9]+(?:\.[0-9]+)?)\s*(m|metre|meter|metres|meters|ft|feet|')?$/);
 if(!m)return NaN;
 return Number(m[1])*(m[2]==='ft'||m[2]==='feet'||m[2]==="'"?.3048:1);
}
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
export function buildWorld(ctx,region,isOverview=false){clearWorld(ctx);if(region.id!=='free')ctx.current=region;ctx.overviewMode=isOverview;
 ctx.roadTapVersion++;clearRoadHover(ctx,true);ctx.roadPickPaths=isOverview?[]:region.roads.flatMap(road=>{
  const points=road.points.map(fromGeo);
  return ctx.demActive&&ctx.surface?ctx.surface.trace(points.map(p=>[p.x,p.z]),.06).map(line=>({wayId:road.id,points:line.map(p=>vector(...p))})):
   [{wayId:road.id,points:points.map(p=>p.setY(.06))}];
 });
 const land=group(ctx,'land'),road=group(ctx,'roads'),nature=group(ctx,'nature'),build=group(ctx,'buildings'),traffic=group(ctx,'traffic');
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
 const streetLayout=isOverview?null:createStreetLayout(region.buildings.map(b=>b.points.slice(0,-1).map(fromGeo)),projectedRoads);
 for(const r of streetLayout?.roads??projectedRoads){
  const {width,casing}=r.style??roadStyle(r.kind),pts=r.points;
  path(ctx,road,ctx.colors.sidewalk,pts,isOverview?Math.max(width,6):casing,.045,streetLayout);
  path(ctx,road,ctx.colors.roads,pts,isOverview?Math.max(width*.8,4):width,.055,streetLayout);
  if(!isOverview&&['motorway','trunk','primary','secondary'].includes(r.kind))path(ctx,road,'#d6d7bd',pts,.04,.065,streetLayout);
 }
 if(!isOverview){
 for(const p of region.parks)polygon(ctx,nature,ctx.colors.park,p.slice(0,-1).map(fromGeo),.075);
 for(const b of region.buildings){
  const p=b.points.slice(0,-1).map(fromGeo);if(p.length<3)continue;
  const bounds=new THREE.Box3().setFromPoints(p),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const rawHeight=heightMeters(b.height),levels=parseFloat(b.levels);
  const known=(Number.isFinite(rawHeight)&&rawHeight>0)||(Number.isFinite(levels)&&levels>0);
  const naturalHeight=Number.isFinite(rawHeight)&&rawHeight>0?rawHeight:Number.isFinite(levels)&&levels>0?levels*3:(5+seeded(b.id)*5);
  const h=THREE.MathUtils.clamp(naturalHeight,1.5,300)/10*ctx.heightScale;
  const ground=Math.max(...p.map(v=>groundY(ctx,v))),foundation=Math.min(...p.map(v=>groundY(ctx,v))),look=selectLook(b);
  const roof=ctx.colors.roofs[look.roof],wall=ctx.colors.walls[look.wall];
  // Appearance is art-directed. The polygon remains the mapped OSM footprint.
  if(!ctx.demActive)polygon(ctx,land,'#8ea779',p.map(v=>vector(v.x+.8,0,v.z+.5)),.02);
  if(region.simple)polygon(ctx,build,roof,p,ground+h);else buildRoof(ctx,build,p,roof,wall,ground,h,look);
  for(let i=0;i<p.length;i++){
    const a=p[i],d=p[(i+1)%p.length];
    quad(build,wall,[a.x,foundation-.02,a.z],[d.x,foundation-.02,d.z],[d.x,ground+h,d.z],[a.x,ground+h,a.z]);
    const dx=d.x-a.x,dz=d.z-a.z,len=Math.hypot(dx,dz);
    if(region.simple||len<.7||len>18)continue;
    const nx=dz/len*.016,nz=-dx/len*.016;
    for(const w of windowSlots(len,h,look.windowStyle)){
       const x=a.x+dx*w.t+nx,z=a.z+dz*w.t+nz;
       const u=dx/len*w.width/2,v=dz/len*w.width/2;
       const y0=ground+w.y,y1=y0+w.height;
       quad(build,'#456665',[x-u,y0,z-v],[x+u,y0,z+v],[x+u,y1,z+v],[x-u,y1,z-v]);
    }
  }
  if(!region.simple&&!look.pitched&&look.equipment&&size.x>.9&&size.z>.9){
    box(build,'#a7ad9b',center.x,ground+h,center.z,Math.min(size.x*.26,.85),.12,Math.min(size.z*.24,.8));
  }
  ctx.buildingHits.push({b,points:p,center:vector(center.x,ground+h,center.z),height:h,ground,known});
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
 document.querySelectorAll('[data-layer]').forEach(input=>ctx.groups[input.dataset.layer].visible=input.checked);
 if(ctx.trafficLines.length && !isOverview)drawTraffic(ctx);
 if(ctx.selectedRoad?.paths)drawSelectedRoad(ctx);
 ctx.marineControls?.refreshSurface(ctx.demActive+':'+ctx.themeId);
 if(ctx.software)collectFaces(ctx);ctx.markDirty();
 // Retain only the keys represented by this completed scene, never pending tiles.
 ctx.renderedStreet=!isOverview&&region.id==='free'?region:null;
}
