// Small geometry helpers shared by every area.
import {project} from './geo.js';
import * as THREE from 'three';
export const fromGeo=point=>{const p=project(point);return new THREE.Vector3(p.x,0,p.z)};
export const vector=(x,y,z)=>new THREE.Vector3(x,y,z);
export function seeded(n){let x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
export function inPolygon(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a.z>p.z)!==(b.z>p.z))&&(p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x))inside=!inside;}return inside;}
