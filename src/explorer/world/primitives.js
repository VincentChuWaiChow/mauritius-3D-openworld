// Triangle buckets, simple solids, draped paths and their compiled meshes.
import {ribbon} from '../roads/road-ribbon.js';
import {triangulateRings} from '../core/geometry.js';
import * as THREE from 'three';
function bucket(group,color){group.userData.buckets??=new Map();if(!group.userData.buckets.has(color))group.userData.buckets.set(color,[]);return group.userData.buckets.get(color)}
export function tri(group,color,a,b,c){bucket(group,color).push(...a,...b,...c)}
export function quad(g,c,a,b,d,e){tri(g,c,a,b,d);tri(g,c,a,d,e)}
export function box(g,c,x,y,z,w,h,d){let x0=x-w/2,x1=x+w/2,z0=z-d/2,z1=z+d/2,y1=y+h;quad(g,c,[x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0]);quad(g,c,[x0,y,z0],[x0,y1,z0],[x1,y1,z0],[x1,y,z0]);quad(g,c,[x1,y,z0],[x1,y1,z0],[x1,y1,z1],[x1,y,z1]);quad(g,c,[x1,y,z1],[x1,y1,z1],[x0,y1,z1],[x0,y,z1]);quad(g,c,[x0,y,z1],[x0,y1,z1],[x0,y1,z0],[x0,y,z0]);}
export function cone(g,c,x,y,z,r,h,sides=6){for(let i=0;i<sides;i++){let a=i/sides*Math.PI*2,b=(i+1)/sides*Math.PI*2;tri(g,c,[x+Math.cos(a)*r,y,z+Math.sin(a)*r],[x,y+h,z],[x+Math.cos(b)*r,y,z+Math.sin(b)*r]);}}
export function polygon(ctx,g,c,pts,y,holes=[]){if(pts.length<3)return;const offset=v=>g.name==='buildings'?0:groundY(ctx,v);for(const [a,b,d] of triangulateRings([pts,...holes])){
 if(g.name==='nature'&&ctx.demActive&&ctx.surface?.drape)ctx.surface.drape([[a.x,a.z],[d.x,d.z],[b.x,b.z]],y,(p,q,r)=>tri(g,c,p,q,r));
 else tri(g,c,[a.x,offset(a)+y,a.z],[d.x,offset(d)+y,d.z],[b.x,offset(b)+y,b.z]);
}}
export function groundY(ctx,point){return ctx.demActive&&ctx.surface?ctx.surface.sceneHeight(point):0;}
export function path(ctx,g,c,pts,width,y,layout=null){
 const samples=[];
 for(let i=0;i<pts.length;i++){
   const b=pts[i],a=pts[i-1]??b, dx=b.x-a.x,dz=b.z-a.z;
   const n=ctx.demActive?Math.min(60,Math.max(1,Math.ceil(Math.hypot(dx,dz)/6))):1;
   for(let j=1;j<=n;j++){
     const x=a.x+dx*j/n,z=a.z+dz*j/n;
     samples.push({x,z,y:groundY(ctx,{x,z})+y});
   }
 }
 ribbon(samples,width,(a,b,d,e)=>{
  for(const patch of layout?layout.clipRoad([a,b,d,e]):[[a,b,d,e]]){
   if(ctx.demActive&&ctx.surface)ctx.surface.drape(patch.map(p=>[p[0],p[2]]),y,(v1,v2,v3)=>tri(g,c,v1,v2,v3));
   else for(let i=1;i<patch.length-1;i++)tri(g,c,patch[0],patch[i],patch[i+1]);
  }
 });
}
function materialFor(ctx,group,color){
 const name=group.name;
 if(name==='roadSelection')return new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,toneMapped:false,depthWrite:false});
 let pattern;
 if(name==='roads')pattern=color===ctx.colors.roads?'asphalt':null;
 if(name==='land')pattern=color===ctx.colors.shore?'coral-sand':color===ctx.colors.land?'grassland':null;
 if(name==='nature'&&color===ctx.colors.park)pattern='grassland';
 if(name==='buildings'){
   const wall=ctx.colors.walls.indexOf(color),roof=ctx.colors.roofs.indexOf(color);
   pattern=wall>=0?['stucco','window-grid','masonry','stucco'][wall]:roof>=0?['roof-terracotta','roof-pale','roof-metal','roof-concrete','roof-pale','roof-terracotta'][roof]:null;
 }
 const options={color,side:THREE.DoubleSide,roughness:.94,metalness:.0,flatShading:true};
 if(pattern&&!ctx.software)options.map=textureFor(ctx,pattern);
 return new THREE.MeshStandardMaterial(options);
}
export function compile(ctx,g){for(const [color,positions]of g.userData.buckets||[]){
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 const uv=[];for(let i=0;i<positions.length;i+=9){
   const ax=positions[i],ay=positions[i+1],az=positions[i+2];
   const bx=positions[i+3],by=positions[i+4],bz=positions[i+5];
   const cx=positions[i+6],cy=positions[i+7],cz=positions[i+8];
   const nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay), ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az), nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
   const roof=Math.abs(ny)>Math.abs(nx)*.7&&Math.abs(ny)>Math.abs(nz)*.7;
   for(let j=i;j<i+9;j+=3){const x=positions[j],y=positions[j+1],z=positions[j+2];
     const u=roof?x*.43:(Math.abs(nx)>Math.abs(nz)?z*.6:x*.6);
     const v=roof?z*.43:y*.9;uv.push(u,v);
   }
 }
 geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
 const mesh=new THREE.Mesh(geo,materialFor(ctx,g,color));mesh.userData.color=color;
 mesh.castShadow=g.name==='buildings';mesh.receiveShadow=g.name==='buildings'||g.name==='land';g.add(mesh);
 }delete g.userData.buckets;}
export function failedTexture(ctx,texture){
 ctx.root.traverse(({material})=>{if(material?.map===texture){material.map=null;material.needsUpdate=true;}});
}
function textureFor(ctx,name){return ctx.textures(name);}
export function group(ctx,name){const g=new THREE.Group();g.name=name;ctx.root.add(g);ctx.groups[name]=g;return g;}
