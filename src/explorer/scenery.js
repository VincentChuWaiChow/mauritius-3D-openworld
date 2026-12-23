/** Original illustrative landmark meshes, not surveyed geology or photogrammetry.
 * x and z are local to the mapped landmark, in 10-metre world units; y is absolute, taken
 * from ground(x,z), the terrain height at a local point. The caller releases the geometry
 * when it leaves view. Plain triangles work with both the WebGL and software renderers.
 */
import {BASALT,boulders,broadleaf,LEAVES} from './world/plants.js';
// Sunlit clay in band order: terracotta, ochre, violet-grey, brown, yellow, rose, plum.
export const EARTH_COLORS=['#a9533a','#bb8144','#86707f','#85543f','#c9a25a','#b57569','#935a60'];
const TAU=Math.PI*2;
const random=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x);};
function triangle(out,color,a,b,c){out.push({color,a,b,c});}
function quad(out,color,a,b,c,d){triangle(out,color,a,b,c);triangle(out,color,a,c,d);}
const painter=out=>(color,a,b,c)=>triangle(out,color,a,b,c);
// Two rounds of corner cutting turn the surveyed polygon into an organic edge.
function soften(points){
 return points.flatMap((a,i)=>{const b=points[(i+1)%points.length];return [.25,.75].map(t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);});
}
/** Edge of the Seven Coloured Earths' bare ground, from satellite land cover, local [x,z]. */
export const EARTH_OUTLINE=soften(soften([[-1.4,-2.6],[-2.3,-.7],[-4,-1.7],[-4,.2],[-1.4,3],[3.8,2],[2.9,-2.6]]));
// Distance from p to the edge along the unit direction d.
function toEdge([px,pz],[dx,dz]){
 let near=Infinity;
 EARTH_OUTLINE.forEach((a,i)=>{
  const b=EARTH_OUTLINE[(i+1)%EARTH_OUTLINE.length],ex=b[0]-a[0],ez=b[1]-a[1],det=ex*dz-ez*dx;
  const t=(ex*(a[1]-pz)-ez*(a[0]-px))/det,u=(dx*(a[1]-pz)-dz*(a[0]-px))/det;
  if(t>=0&&u>=0&&u<=1&&t<near)near=t;
 });
 return near;
}
// Bands sweep across the whole site and lift over each dune's shoulders.
function band(points){
 const [x,y,z]=[0,1,2].map(k=>points.reduce((sum,p)=>sum+p[k],0)/points.length);
 return EARTH_COLORS[(Math.floor(x*.85-z*.55+y*3+.8*Math.sin(x*.9+z*1.3))%7+7)%7];
}
// One soft ridge: spokes run downhill from its crest line, every other one cut into a rill,
// fanning round the two ends.
function dune(out,[x1,z1,x2,z2,width,height],phase){
 const feet=[0,.15,.3,.45,.6,.74,.87,1],length=Math.hypot(x2-x1,z2-z1),heading=Math.atan2(z2-z1,x2-x1);
 const cap=Math.PI*width,around=2*(length+cap),n=2*Math.round(around/.4);
 const spokes=Array.from({length:n},(_,i)=>{
  // t: place along the crest, a: downhill bearing. Rills sit off-centre, giving one steep wall.
  let s=(i+(i%2?.45:0))*around/n,t,a;
  if(s<length){t=s/length;a=heading-Math.PI/2;}
  else if((s-=length)<cap){t=1;a=heading+(s/cap-.5)*Math.PI;}
  else if((s-=cap)<length){t=1-s/length;a=heading+Math.PI/2;}
  else{t=0;a=heading+Math.PI*(.5+(s-length)/cap);}
  const x=x1+(x2-x1)*t,z=z1+(z2-z1)*t,crest=height*(1+.12*Math.sin(t*7+phase));
  return feet.map(f=>{
   const bend=a+.3*Math.sin(f*3+t*4+phase)*f*(1-f),d=[Math.cos(bend),Math.sin(bend)],r=f*Math.min(width,toEdge([x,z],d));
   const rill=i%2?.06*Math.max(0,Math.min(1,f*3.5-.5)):0;
   return [x+d[0]*r,Math.max(0,.025+crest*(1-f*f)**1.1-rill),z+d[1]*r];
  });
 });
 for(let i=0;i<n;i++){
  const a=spokes[i],b=spokes[(i+1)%n];
  for(let j=0;j<feet.length-1;j++){
   const corners=[a[j],b[j],b[j+1],a[j+1]],color=band(corners);
   // The crest of an end fan is a single point, so its first cell is one triangle.
   if(Math.hypot(a[0][0]-b[0][0],a[0][2]-b[0][2])<1e-9&&!j)triangle(out,color,a[0],b[1],a[1]);
   else quad(out,color,...corners);
  }
 }
}
// Signed distance outside the edge: negative on the coloured ground.
function clearance(x,z){
 let near=Infinity,inside=false;
 EARTH_OUTLINE.forEach((a,i)=>{
  const b=EARTH_OUTLINE[(i+1)%EARTH_OUTLINE.length],ex=b[0]-a[0],ez=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((x-a[0])*ex+(z-a[1])*ez)/(ex*ex+ez*ez)));
  near=Math.min(near,Math.hypot(x-a[0]-ex*t,z-a[1]-ez*t));
  if(a[1]>z!==b[1]>z&&x<a[0]+(z-a[1])/ez*ex)inside=!inside;
 });
 return inside?-near:near;
}
function dunes(out){
 // Low flat floor of the clearing, showing in the gullies between the dunes.
 EARTH_OUTLINE.forEach((a,i)=>{
  const b=EARTH_OUTLINE[(i+1)%EARTH_OUTLINE.length],rim=[[a[0],.015,a[1]],[b[0],.015,b[1]]],centre=[0,.015,0];
  const mid=rim.map(p=>[p[0]/2,.015,p[2]/2]);
  quad(out,band([...mid,...rim]),mid[0],rim[0],rim[1],mid[1]);triangle(out,band([centre,...mid]),centre,...mid);
 });
 [[-.3,.4,2.4,-.2,1.55,.9],[-3.1,0,-1.6,1.3,1.1,.62],[1.4,-1.8,2.3,-1.4,1,.7],[-1.4,-1.7,0,-.9,.95,.55],[-1,2,1.7,1.7,.85,.45],[-3.4,-.9,-2.6,-.4,.75,.35],[2.2,.9,3.1,.4,.8,.4]]
  .forEach((d,i)=>dune(out,d,i*1.7));
 // Broad umbrella crowns frame the clearing. The south-east, facing the default camera,
 // gets only a low fringe so the dunes stay in view.
 const placed=[],emit=painter(out);
 for(const [gap,shift] of [[.6,0],[1.65,.5]]){
  EARTH_OUTLINE.forEach((a,i)=>{
   const b=EARTH_OUTLINE[(i+1)%EARTH_OUTLINE.length],ex=b[0]-a[0],ez=b[1]-a[1],length=Math.hypot(ex,ez),nx=-ez/length,nz=ex/length;
   const seed=i+gap*100,open=nx*.57+nz*.82>.55,size=open?.7:1.3+random(seed+2)*.35;
   if(open&&gap>1)return;
   // Stand off along the edge normal until no part of the crown hangs over the clay.
   let x,z,crown,off=gap+random(seed)*.2;
   do{
    x=a[0]+ex*shift+nx*off;z=a[1]+ez*shift+nz*off;off+=.1;crown=[];
    // Widened and flattened into the umbrella shape of the trees around the site.
    broadleaf((color,...points)=>crown.push([color,...points.map(p=>[x+(p[0]-x)*1.25,.02+(p[1]-.02)*.85,z+(p[2]-z)*1.25])]),x,.02,z,size,seed,LEAVES.slice(0,4));
   }while(crown.some(([,...points])=>points.some(p=>clearance(p[0],p[2])<0)));
   if(placed.some(p=>Math.hypot(p[0]-x,p[1]-z)<(open?.6:1.05)))return;
   placed.push([x,z]);
   for(const t of crown)emit(...t);
  });
 }
}
// Chamarel falls in the gorge that the terrain already holds. Plan positions follow the rim
// and river that scripts/data/build-island.py cuts; every height comes from ground().
const RIM=[[-2,8],[-1.4,1],[-3,-3.5],[-7,-6.8]];
const RIVER_ABOVE=[[6,-8],[3.6,-6],[1.6,-4.6],[.2,-2.6],[-1.2,-1.4]];
const RIVER_BELOW=[[-6.2,1.8],[-7,14],[-9,28],[-14,42]];
const POOL=[-5.8,.5],FLOOR=[-7,1],THROW=3.2,WHITE='#eef6f2',SPRAY='#cfe4e2';
/** White water, which the caller lets glow a little: its falling faces are turned from the sun. */
export const FOAM=[WHITE,SPRAY,'#ffffff'];
export const POOL_WATER=['#2f6664','#417e78','#62998a'],RIVER_WATER='#4f8a84';
const HOLLOW=['#7b3f30','#92503a','#68392f'],MOSS=['#4f6f2c','#668534'];
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const rimPoint=(i,t)=>mix(RIM[i],RIM[i+1],t);
const EDGES=[rimPoint(1,.34),rimPoint(1,.55)],middle=mix(...EDGES,.5),reach=Math.hypot(POOL[0]-middle[0],POOL[1]-middle[1]);
const OUT=[(POOL[0]-middle[0])/reach,(POOL[1]-middle[1])/reach],SIDE=[-OUT[1],OUT[0]];
// The water leaves from just behind the edge, so it starts on the ground and not in the air.
const LIPS=EDGES.map(([x,z])=>[x-OUT[0]*.3,z-OUT[1]*.3]),head=mix(...LIPS,.5);
const poolLevel=ground=>ground(...POOL)+.14;
// A point of one stream: thrown clear of the ledge, falling as a parabola from the lip to the pool.
function fall(ground,lip,t,side,out){
 const top=ground(...lip)+.1,width=.3+.2*t;
 const x=lip[0]+OUT[0]*(THROW*t+out)+SIDE[0]*side*width,z=lip[1]+OUT[1]*(THROW*t+out)+SIDE[1]*side*width;
 return [x,Math.max(ground(x,z)+.06,top-(top-poolLevel(ground))*t*t),z];
}
// A ribbon of water lying on the ground along a line, widening downstream.
function stream(out,ground,line,from,to,step){
 const points=line.slice(1).flatMap((b,i)=>{
  const a=line[i],n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/step);
  return Array.from({length:n},(_,k)=>mix(a,b,k/n));
 }).concat([line.at(-1)]);
 const banks=points.map((p,i)=>{
  const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const half=(from+(to-from)*i/(points.length-1))/2,nx=(a[1]-b[1])/length*half,nz=(b[0]-a[0])/length*half;
  return [-1,0,1].map(s=>[p[0]+nx*s,ground(p[0]+nx*s,p[1]+nz*s)+.18,p[1]+nz*s]);
 });
 for(let i=1;i<banks.length;i++)for(let j=0;j<2;j++)quad(out,RIVER_WATER,banks[i-1][j],banks[i-1][j+1],banks[i][j+1],banks[i][j]);
}
// Where the wall behind the lips stands at a given height: s runs along the rim, 1 per
// segment, seen from a point on the gorge floor. stand holds the result off the rock.
function onWall(ground,s,height,stand){
 const i=Math.min(RIM.length-2,Math.floor(s)),[x,z]=rimPoint(i,s-i),length=Math.hypot(x-FLOOR[0],z-FLOOR[1]);
 let near=0,far=1;
 for(let k=0;k<16;k++){const mid=(near+far)/2;if(ground(...mix(FLOOR,[x,z],mid))<height)near=mid;else far=mid;}
 const [px,pz]=mix(FLOOR,[x,z],near-stand/length);
 return [px,height,pz];
}
function waterfall(out,ground){
 const level=poolLevel(ground),drop=ground(...head)-level;
 // The gorge build cuts the wall in two straight faces with a ledge between, at 0.46 to 0.5 of
 // the height. Each skin below stays on one face, so it lies on the rock without cutting it.
 const skin=(s0,s1,low,high,color,stand=.12)=>{
  const at=(s,v)=>onWall(ground,s,level+drop*v,stand);
  quad(out,color,at(s0,low[0]),at(s1,low[1]),at(s1,high[1]),at(s0,high[0]));
 };
 const ragged=(k,size)=>(random(k)-.5)*size;
 for(let i=0;i<14;i++){
  const s=.3+i*.17,next=s+.17,edge=Math.max(0,1-((s-1.45)/1.3)**2);
  // Dark columns of basalt above the ledge, a red-brown hollow weathered in below it.
  const brow=k=>.64+.2*Math.min(1,Math.min(k,14-k)/3)+ragged(k,.14);
  skin(s,next,[.53,.53],[brow(i),brow(i+1)],BASALT[i%2]);
  const roof=k=>.1+.33*Math.max(0,1-((.3+k*.17-1.45)/1.2)**2)+ragged(k+30,.07);
  if(edge>.3)skin(s,next,[.02,.02],[roof(i),roof(i+1)],HOLLOW[i%3]);
  // Wet moss along the ledge, hanging over its lip and over the rim.
  skin(s,next,[.465,.465],[.497,.497],MOSS[i%2],.04);
  skin(s,next,[.455-random(i+50)*.09,.455-random(i+51)*.09],[.462,.462],MOSS[(i+1)%2],.2);
  // Ragged teeth of green from the rim, parting where the water leaves it.
  if(Math.abs(s+.08-1.45)>.3){
   const tip=.93-random(i+70)*.13,mid=s+.085,at=(u,v)=>onWall(ground,u,level+drop*v,.14);
   triangle(out,MOSS[i%2],at(s,.975),at(mid,tip),at(next,.975));triangle(out,MOSS[(i+1)%2],at(mid,.975),at(next,.9+ragged(i+90,.08)),at(next+.08,.975));
  }
 }
 stream(out,ground,[...RIVER_ABOVE,head],.6,1.2,.5);
 stream(out,ground,RIVER_BELOW,1.1,1.8,1);
 // Two free-falling streams, each creased down the middle so it shows from the side too.
 for(const lip of LIPS)for(let i=0;i<16;i++){
  const at=(t,side)=>fall(ground,lip,t,side,side?0:.14),t=i/16,u=(i+1)/16;
  quad(out,WHITE,at(t,-.5),at(t,0),at(u,0),at(u,-.5));quad(out,SPRAY,at(t,0),at(t,.5),at(u,.5),at(u,0));
 }
 // The pool, held back from any rock that stands above its surface.
 const bank=(r,i)=>{
  const a=i*TAU/24,edge=r*(1+.09*Math.sin(a*3)+.06*Math.cos(a*5));
  let k=1,x,z;
  do{x=POOL[0]+Math.cos(a)*2.3*edge*k;z=POOL[1]+Math.sin(a)*1.8*edge*k;k-=.08;}while(k>.1&&ground(x,z)>level-.03);
  return [x,level,z];
 };
 for(let i=0;i<24;i++){
  triangle(out,POOL_WATER[0],[POOL[0],level,POOL[1]],bank(.45,i+1),bank(.45,i));
  quad(out,POOL_WATER[1],bank(.45,i),bank(.45,i+1),bank(.75,i+1),bank(.75,i));
  quad(out,POOL_WATER[2],bank(.75,i),bank(.75,i+1),bank(1,i+1),bank(1,i));
 }
 // Foam and spray where each stream lands.
 LIPS.forEach((lip,n)=>{
  const [x,,z]=fall(ground,lip,1,0,0);
  for(let i=0;i<9;i++){
   const rim=(k,y)=>{const a=k*TAU/9,r=.55+random(n*20+k%9)*.35;return [x+Math.cos(a)*r,level+y,z+Math.sin(a)*r];};
   triangle(out,SPRAY,[x,level+.05,z],rim(i+1,.02),rim(i,.02));
   triangle(out,WHITE,[x,level+.45+random(n*9+i)*.3,z],mix([x,level+.05,z],rim(i+1,.05),.5),mix([x,level+.05,z],rim(i,.05),.5));
  }
 });
 [[-4,2.3],[-5.2,2.7],[-7.9,1.9],[-8.3,.2],[-7.4,-1.4],[-5.6,-1.8],[-4.1,-1.9],[-4.1,1.6],[-7.9,3.6],[-5.6,4.4]].forEach(([x,z],i)=>
  boulders(painter(out),x,ground(x,z)-.06,z,.6+random(i+7)*.6,i));
}
// The head of Pieter Both: a boulder about 9 m across, on the tip of the spire that the relief holds.
export const SPIRE_TIP=[-5,2.2];
function boulder(out,ground){
 const [x,z]=SPIRE_TIP,foot=ground(x,z)-.12,sides=7;
 const at=([r,y],i)=>{const a=i*TAU/sides+r*3,w=r*(.85+random(i%sides+r*10)*.3);return [x+Math.cos(a)*w,foot+y,z+Math.sin(a)*w];};
 const rings=[[.24,0],[.45,.3],[.42,.62],[.2,.9]];
 for(let i=0;i<sides;i++){
  for(let j=1;j<rings.length;j++)quad(out,BASALT[(i+j)%2],at(rings[j-1],i),at(rings[j],i),at(rings[j],i+1),at(rings[j-1],i+1));
  triangle(out,BASALT[1],at(rings[3],i),[x,foot+.93,z],at(rings[3],i+1));
 }
}
export function sceneryTriangles(kind,ground){
 const out=[];
 if(kind==='waterfall')waterfall(out,ground);
 else if(kind==='boulder')boulder(out,ground);
 else if(kind==='dunes'){
  // The dunes are modelled as relief above the ground they lie on.
  dunes(out);
  const lift=([x,y,z])=>[x,ground(x,z)+.12+y,z];
  return out.map(f=>({color:f.color,a:lift(f.a),b:lift(f.b),c:lift(f.c)}));
 }else throw new RangeError('Unknown scenery kind: '+kind);
 return out;
}
/** Small moving highlights down both streams. Time is in seconds.
 * Reuse a fixed-size position buffer rather than allocate meshes every frame.
 */
export function waterTriangles(time,ground){
 const out=[];if(!Number.isFinite(time))time=0;
 for(let i=0;i<20;i++){
  const t=((time*.55+Math.floor(i/2)/10+(i%2)*.05)%1+1)%1,u=Math.min(1,t+.05),start=Math.min(t,.95);
  const p=(v,s)=>fall(ground,LIPS[i%2],v,(random(i+50)-.5)*.4+s*.08,.18);
  quad(out,'#ffffff',p(start,-1),p(start,1),p(u,1),p(u,-1));
 }
 return out;
}
