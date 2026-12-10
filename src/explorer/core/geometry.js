// Small geometry helpers shared by every area.
import {project} from './geo.js';
import * as THREE from 'three';
export const fromGeo=point=>{const p=project(point);return new THREE.Vector3(p.x,0,p.z)};
export const vector=(x,y,z)=>new THREE.Vector3(x,y,z);
export function seeded(n){let x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
export function inPolygon(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a.z>p.z)!==(b.z>p.z))&&(p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x))inside=!inside;}return inside;}
export function stableId(value){
 const number=Number(value);if(Number.isFinite(number))return number;
 let hash=2166136261;for(const c of String(value))hash=Math.imul(hash^c.charCodeAt(0),16777619);
 return hash>>>0;
}
// Indices must address the same flattened, unclosed rings passed to Earcut.
export function triangulateRings(rings){
 const open=rings.map(r=>r.length>1&&r[0].x===r.at(-1).x&&r[0].z===r.at(-1).z?r.slice(0,-1):r);
 const vertices=open.flat(),contours=open.map(r=>r.map(p=>new THREE.Vector2(p.x,p.z)));
 return THREE.ShapeUtils.triangulateShape(contours[0],contours.slice(1)).map(face=>face.map(i=>vertices[i]));
}
