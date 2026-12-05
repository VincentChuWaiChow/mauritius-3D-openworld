import {project} from '../core/geo.js';
import portLouis from '../data/routes/port-louis-route.json' with {type:'json'};
import grandBaie from '../data/routes/grand-baie-route.json' with {type:'json'};
import mahebourg from '../data/routes/mahebourg-route.json' with {type:'json'};
import tamarin from '../data/routes/tamarin-route.json' with {type:'json'};

// Use the same geographic grid as the streamed streets.
const grid=([lon,lat])=>[(lon-57)*200,(lat+21)*200];
const tile=(x,y)=>Math.floor(x)+'_'+Math.floor(y);
const routeTile=([x,y],[u,v],t)=>tile(x+(u-x)*t,y+(v-y)*t);
function includeTiles(tiles,a,b){
 const boundaries=[0,1];
 for(let axis=0;axis<2;axis++){
  const from=a[axis],to=b[axis];
  for(let edge=Math.floor(Math.min(from,to))+1;edge<Math.max(from,to);edge++){
   const t=(edge-from)/(to-from);
   if(t>0&&t<1)boundaries.push(t);
  }
 }
 boundaries.sort((a,b)=>a-b);
 tiles.add(tile(...a));tiles.add(tile(...b));
 for(let i=1;i<boundaries.length;i++)tiles.add(routeTile(a,b,(boundaries[i-1]+boundaries[i])*.5));
}
function compileRoute(route){
 const tiles=new Set(),segments=[];
 let length=0;
 for(let i=1;i<route.points.length;i++){
  const a=route.points[i-1],b=route.points[i],from=project(a),to=project(b);
  const dx=to.x-from.x,dz=to.z-from.z,span=Math.hypot(dx,dz);
  if(!span)continue;
  const gridFrom=grid(a),gridTo=grid(b);
  includeTiles(tiles,gridFrom,gridTo);
  segments.push({gridFrom,gridTo,from,dx,dz,span,start:length,end:length+span});
  length+=span;
 }
 const speed=1/(route.durationS+10),active=route.durationS*speed;
 function sample(loadedTiles,phase,point,tangent){
  // An open driving route isn't a loop: cars leave at the destination and
  // stay out of sight before spawning again in the recorded direction.
  if(phase<0||phase>=active)return false;
  const distance=phase/active*length;
  let low=0,high=segments.length-1;
  while(low<high){
   const mid=(low+high)>>1;
   if(distance<segments[mid].end)high=mid;else low=mid+1;
  }
  const {gridFrom,gridTo,from,dx,dz,span,start}=segments[low],t=(distance-start)/span;
  if(!loadedTiles.has(routeTile(gridFrom,gridTo,t)))return false;
  point.set(from.x+dx*t,0,from.z+dz*t);
  tangent.set(dx/span,0,dz/span);
  return true;
 }
 return {id:route.id,tiles,speed,sample};
}
const routes=[portLouis,grandBaie,mahebourg,tamarin].map(compileRoute),fleetSize=8;

export function routedFleet(loadedTiles){
 if(!loadedTiles?.size)return [];
 const covered=routes.filter(route=>[...route.tiles].some(key=>loadedTiles.has(key)));
 // All covered routes share the same budget, not eight cars per route.
 return covered.flatMap((route,i)=>{
  const count=Math.floor(fleetSize/covered.length)+(i<fleetSize%covered.length?1:0);
  const sample=(phase,point,tangent)=>route.sample(loadedTiles,phase,point,tangent);
  return Array.from({length:count},(_,j)=>({routeId:route.id,sample,speed:route.speed,offset:j/count,lane:.14}));
 });
}

const localRoadKinds=new Set(['primary','secondary','tertiary','residential']);

// Streamed tiles extend past the viewport. Spend the remaining car budget on
// streets near the view, favoring paths that stay nearby over long through roads.
export function nearbyCarRoads(roads,focus,limit){
 const candidates=[];
 for(const road of roads){
  if(!localRoadKinds.has(road.kind)||road.points.length<2)continue;
  let nearest=Infinity,farthest=0,length=0;
  for(let i=1;i<road.points.length;i++){
   const a=road.points[i-1],b=road.points[i],dx=b.x-a.x,dz=b.z-a.z;
   const span=dx*dx+dz*dz;
   if(!span)continue;
   const x=focus.x-a.x,z=focus.z-a.z,t=Math.max(0,Math.min(1,(x*dx+z*dz)/span));
   nearest=Math.min(nearest,(x-t*dx)**2+(z-t*dz)**2);
   farthest=Math.max(farthest,x*x+z*z,(focus.x-b.x)**2+(focus.z-b.z)**2);
   length+=Math.sqrt(span);
  }
  if(length>=2)candidates.push({road,score:nearest+.2*farthest});
 }
 candidates.sort((a,b)=>a.score-b.score);
 const picked=[],ids=new Set();
 for(const {road} of candidates){
  if(picked.length>=limit)break;
  if(ids.has(road.id))continue;
  ids.add(road.id);picked.push(road);
 }
 return picked;
}
