// Canvas 2D fallback renderer used when WebGL is unavailable.
import {groundReach} from '../camera/focus.js';
import {vector} from '../core/geometry.js';
import {roadPass} from '../roads/road-ribbon.js';
import {TO_SUN} from './daylight.js';
import * as THREE from 'three';
// The triangles of a mesh, shaded once: its shape and colour never change, and the sun stands still.
function facesOf(ctx,mesh){
 const a=mesh.geometry.attributes.position.array,base=new THREE.Color(mesh.userData.color||'#cccccc'),faces=[];
 let layer=mesh;while(layer.parent&&layer.parent!==ctx.root&&layer.parent!==ctx.scene)layer=layer.parent;
 for(let i=0;i<a.length;i+=9){
  const p1=vector(a[i],a[i+1],a[i+2]),p2=vector(a[i+3],a[i+4],a[i+5]),p3=vector(a[i+6],a[i+7],a[i+8]);
  const normal=p2.clone().sub(p1).cross(p3.clone().sub(p1)).normalize(),light=.76+.24*Math.abs(normal.dot(TO_SUN));
  let order=6;
  if(layer.name==='marine')order=mesh.userData.marineOcean?-1:2;
  else if(layer.name==='land')order=2;
  else if(layer.name==='roads')order=roadPass(mesh.userData.color,ctx.colors);
  else if(layer.name==='roadSelection')order=5.5;
  else if(layer.name==='nature'&&(mesh.userData.color===ctx.colors.park||Math.max(p1.y,p2.y,p3.y)<.09))order=2;
  faces.push({mesh,a:p1,b:p2,c:p3,color:'#'+base.clone().multiplyScalar(light).getHexString(),order});
 }
 return faces;
}
export function collectFaces(ctx){
 ctx.cpuFaces=[];ctx.root.updateMatrixWorld(true);
 for(const parent of [ctx.root,ctx.marineControls?.group])parent?.traverse(mesh=>{if(mesh.isMesh)for(const face of mesh.userData.faces??=facesOf(ctx,mesh))ctx.cpuFaces.push(face);});
}
function visible(o){for(let p=o;p;p=p.parent)if(!p.visible)return false;return true;}
export function softwareRender(ctx){const g2d=ctx.renderer.ctx,w=ctx.host.clientWidth,h=ctx.host.clientHeight;g2d.setTransform(ctx.renderer.ratio,0,0,ctx.renderer.ratio,0,0);g2d.fillStyle=ctx.colors.water;g2d.fillRect(0,0,w,h);ctx.scene.updateMatrixWorld(true);ctx.camera.updateMatrixWorld();const vp=new THREE.Matrix4().multiplyMatrices(ctx.camera.projectionMatrix,ctx.camera.matrixWorldInverse),cache=new Map(),list=[];for(const f of ctx.cpuFaces){if(!visible(f.mesh))continue;let matrix=cache.get(f.mesh);if(!matrix){matrix=new THREE.Matrix4().multiplyMatrices(vp,f.mesh.matrixWorld);cache.set(f.mesh,matrix)}const a=f.a.clone().applyMatrix4(matrix),b=f.b.clone().applyMatrix4(matrix),c=f.c.clone().applyMatrix4(matrix);if(Math.min(a.x,b.x,c.x)>1||Math.max(a.x,b.x,c.x)<-1||Math.min(a.y,b.y,c.y)>1||Math.max(a.y,b.y,c.y)<-1)continue;list.push({a,b,c,color:f.color,order:f.order,depth:(a.z+b.z+c.z)/3});}list.sort((a,b)=>a.order-b.order||b.depth-a.depth);
 const fill=faces=>{for(const f of faces){g2d.beginPath();g2d.moveTo((f.a.x+1)*w/2,(1-f.a.y)*h/2);g2d.lineTo((f.b.x+1)*w/2,(1-f.b.y)*h/2);g2d.lineTo((f.c.x+1)*w/2,(1-f.c.y)*h/2);g2d.closePath();g2d.fillStyle=f.color;g2d.fill();}};
 // Sea, foam, land, then everything standing on it. Flat ground seen by an orthographic
 // camera is one affine transform, so the island draws itself in world x,z.
 const screen=(x,z)=>{const p=vector(x,0,z).applyMatrix4(vp);return [(p.x+1)*w/2,(1-p.y)*h/2];};
 const [ox,oy]=screen(0,0),[xx,xy]=screen(1,0),[zx,zy]=screen(0,1);
 const {x,z}=ctx.controls.target,reach=groundReach(ctx),seen=[x-reach,z-reach,x+reach,z+reach];
 const onGround=draw=>{g2d.save();g2d.transform(xx-ox,xy-oy,zx-ox,zy-oy,ox,oy);draw();g2d.restore();};
 onGround(()=>ctx.island.drawSea(g2d,seen));fill(list.filter(f=>f.order<0));
 onGround(()=>ctx.island.drawLand(g2d,ctx.data.land,seen));fill(list.filter(f=>f.order>=0));
}
