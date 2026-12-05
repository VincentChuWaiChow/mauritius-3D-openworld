// Decorative trees and palms.
import {fromGeo,seeded} from '../core/geometry.js';
import {roadStyle} from '../roads/street-layout.js';
import {inPolygon} from './build-world.js';
import {sceneryVegetationArea} from './landmarks.js';
import {box,cone,groundY,tri} from './primitives.js';
export function tree(ctx,g,x,z,size=1,seed=0){if(sceneryVegetationArea({x,z}))return;const floor=groundY(ctx,{x,z});box(g,'#887b51',x,floor+.1,z,.2*size,1.1*size,.2*size);cone(g,['#3f8356','#548e56','#609a5b','#408c65'][seed%4],x,floor+.75*size,z,.85*size,1.5*size,5);cone(g,'#76a966',x,floor+1.5*size,z,.6*size,1.1*size,5);}
export function palm(ctx,g,x,z,size=1){if(sceneryVegetationArea({x,z}))return;const floor=groundY(ctx,{x,z});box(g,'#a48a61',x,floor+.1,z,.15*size,1.7*size,.15*size);for(let i=0;i<6;i++){const a=i*Math.PI/3;const dx=Math.cos(a),dz=Math.sin(a);tri(g,i%2?'#4b9577':'#378367',[x,floor+1.9*size,z],[x+dx*1.2*size-dz*.22*size,floor+1.5*size,z+dz*1.2*size+dx*.22*size],[x+dx*1.5*size,floor+1.3*size,z+dz*1.5*size]);}}
// Ornamental roadside trees: deliberately not presented as mapped tree locations.
// Returns where to plant; buildWorld draws them in the same order.
export function roadsideTrees(region,polys,streetLayout){
 const trees=[];
 let n=0;for(const r of region.roads){
  if(r.points.length<2||seeded(r.id)>.55)continue;
  const pts=r.points.map(fromGeo),p=pts[Math.floor(pts.length/2)],a=pts[0],b=pts.at(-1);
  const palmTree=seeded(r.id+1)<.2,size=palmTree?.9:.7+seeded(r.id+2)*.6,radius=(palmTree?1.5:.85)*size;
  const setback=radius+roadStyle(r.kind).casing*.5+.2;
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1,x=p.x-dz/len*setback,z=p.z+dx/len*setback;
  if(polys.some(poly=>inPolygon({x,z},poly))&&streetLayout.canPlant({x,z},radius)){
   trees.push({palm:palmTree,x,z,size,seed:n});
   if(++n>=180)break;
  }
 }
 return trees;
}
