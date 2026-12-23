// Terrain and overlays use the same piecewise-planar surface, not independent
// DEM samples. Clipping at triangle edges prevents roads tunnelling through hills.
const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
const range=(p,axis,cell)=>{const v=p.map(q=>Math.floor(q[axis]/cell));return [Math.min(...v),Math.max(...v)];};
export class TerrainSurface {
 // positions: x,y,z per vertex. index: three vertices per triangle. Faces are unpacked
 // on first use, so a street visit never pays for the rest of the island.
 constructor(positions,index,cell=50){
  this.positions=positions;this.index=index;this.cell=cell;this.cells=new Map();this.faces=[];
  for(let i=0;i<index.length;i+=3)for(const key of this.keys(this.corners(i))){
   const cell=this.cells.get(key);if(cell)cell.push(i);else this.cells.set(key,[i]);
  }
 }
 corners(i){return [0,1,2].map(n=>{const v=this.index[i+n]*3;return [this.positions[v],this.positions[v+2]];});}
 // The face in counter-clockwise x,z order, or null when it covers no ground.
 face(i){
  if(this.faces[i]!==undefined)return this.faces[i];
  const p=this.corners(i),h=[0,1,2].map(n=>this.positions[this.index[i+n]*3+1]),area=cross(...p);
  if(area<0){p.reverse();h.reverse();}
  return this.faces[i]=Math.abs(area)>1e-9?{p,h}:null;
 }
 near(points){
  const found=new Set();
  for(const key of this.keys(points))for(const i of this.cells.get(key)??[])if(this.face(i))found.add(this.face(i));
  return found;
 }
 *keys(p){
  const [x0,x1]=range(p,0,this.cell),[z0,z1]=range(p,1,this.cell);
  for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)yield x*65536+z;
 }
 heightOn(f,p){
  const [a,b,c]=f.p,area=cross(a,b,c);
  return (cross(b,c,p)*f.h[0]+cross(c,a,p)*f.h[1]+cross(a,b,p)*f.h[2])/area;
 }
 // The face below a point, or undefined out at sea.
 under({x,z}){
  const p=[x,z];
  for(const i of this.cells.get(Math.floor(x/this.cell)*65536+Math.floor(z/this.cell))??[]){
   const f=this.face(i);
   if(f&&cross(f.p[0],f.p[1],p)>=-1e-7&&cross(f.p[1],f.p[2],p)>=-1e-7&&cross(f.p[2],f.p[0],p)>=-1e-7)return f;
  }
 }
 sceneHeight(p){const f=this.under(p);return f?this.heightOn(f,[p.x,p.z]):0;}
 // Rise over run toward the east and toward the south.
 gradient({x,z}){
  const f=this.under({x,z});if(!f)return [0,0];
  const y=this.heightOn(f,[x,z]);return [this.heightOn(f,[x+1,z])-y,this.heightOn(f,[x,z+1])-y];
 }
 // Clip centreline segments to the very same planes used by drape(). Keep
 // separate pieces so missing terrain never creates an invisible pick bridge.
 trace(points,lift=0){
  const segments=[];
  for(let i=1;i<points.length;i++){
   const p=points[i-1],q=points[i];
   if(Math.hypot(q[0]-p[0],q[1]-p[1])<1e-9)continue;
   for(const f of this.near([p,q])){
    let enter=0,exit=1;
    for(let edge=0;edge<3;edge++){
     const a=f.p[edge],b=f.p[(edge+1)%3],dp=cross(a,b,p),delta=cross(a,b,q)-dp;
     if(Math.abs(delta)<1e-12){if(dp<-1e-9){exit=-1;break;}}
     else if(delta>0)enter=Math.max(enter,-dp/delta);
     else exit=Math.min(exit,-dp/delta);
    }
    if(exit-enter<=1e-9)continue;
    segments.push([enter,exit].map(t=>{
     const v=[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
     return [v[0],this.heightOn(f,v)+lift,v[1]];
    }));
   }
  }
  return segments;
 }
 drape(points,lift,emit){
  for(const f of this.near(points)){
   let poly=points;
   for(let i=0;i<3&&poly.length;i++){
    const a=f.p[i],b=f.p[(i+1)%3],out=[];
    for(let j=0;j<poly.length;j++){
     const p=poly[j],q=poly[(j+1)%poly.length],dp=cross(a,b,p),dq=cross(a,b,q);
     if(dp>=-1e-9)out.push(p);
     if((dp>=0)!==(dq>=0)){const t=dp/(dp-dq);out.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);}
    }
    poly=out;
   }
   for(let i=1;i<poly.length-1;i++){
    const tri=[poly[0],poly[i],poly[i+1]];
    if(Math.abs(cross(...tri))<1e-10)continue;
    emit(...tri.map(p=>[p[0],this.heightOn(f,p)+lift,p[1]]));
   }
  }
 }
}
