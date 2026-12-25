// The island itself: relief, land cover, lagoon and lakes, baked from open data by
// scripts/data/build-island.py. Loaded once and kept while streets come and go.
import {fromGeo,inPolygon,triangulateRings} from '../core/geometry.js';
import {$} from '../ui/dom.js';
import {TerrainSurface} from './surface.js';
import * as THREE from 'three';
const FLAT=1e-4; // Never 0: normals need the inverse of the scale.
async function request(url){
 const response=await fetch(url);
 if(!response.ok)throw new Error(url+': '+response.status);
 return response;
}
// Small numbers, so the file compresses well: x, height and z of a vertex as the step from the one before it, in
// units of 1 m, 10 cm and 1 m, then every triangle corner as its distance back from the next new vertex.
export function unpackRelief({vertices,triangles},file){
 const steps=new Int16Array(file,0,vertices*3),faces=new Uint16Array(file,vertices*6,triangles*3);
 for(let i=3;i<steps.length;i++)steps[i]+=steps[i-3];
 for(let i=0,fresh=0;i<faces.length;i++){const back=faces[i];faces[i]=fresh-back;if(!back)fresh++;}
 return {position:Float32Array.from(steps,(v,i)=>i%3===1?v/100:v/10),faces};
}
// An image holding one code per pixel, painted through a table of 256 colours. `code` makes it from red and green.
async function raster(url,code=red=>red){
 const image=new Image();image.src=url;await image.decode();
 const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 const pen=canvas.getContext('2d',{willReadFrequently:true});pen.drawImage(image,0,0);
 const pixels=pen.getImageData(0,0,canvas.width,canvas.height),rgba=new Uint32Array(pixels.data.buffer);
 const codes=new Uint8Array(rgba.length);for(let i=0;i<codes.length;i++)codes[i]=code(pixels.data[i*4],pixels.data[i*4+1]);
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
 return {canvas,pen,codes,texture,paint(colorOf){
  const table=Uint32Array.from({length:256},(_,code)=>{const c=colorOf(code).getHex();return (255<<24|(c&255)<<16|c&0xff00|c>>16)>>>0;});
  for(let i=0;i<codes.length;i++)rgba[i]=table[codes[i]];
  pen.putImageData(pixels,0,0);texture.needsUpdate=true;
 }};
}
const outline=rings=>{
 const path=new Path2D();
 for(const ring of rings){ring.forEach((p,i)=>i?path.lineTo(p.x,p.z):path.moveTo(p.x,p.z));path.closePath();}
 return path;
};
// Draw as much of a picture as can be seen; it covers the ground from x0,z0 to x1,z1. WebKitGTK 2.52 leaves holes when
// the whole picture is stretched over a few streets.
function drawPart(pen,canvas,[x0,z0,x1,z1],[west,north,east,south]){
 const width=(x1-x0)/canvas.width,height=(z1-z0)/canvas.height; // Of a cell.
 const left=Math.max(0,Math.floor((west-x0)/width)),right=Math.min(canvas.width,Math.ceil((east-x0)/width));
 const top=Math.max(0,Math.floor((north-z0)/height)),bottom=Math.min(canvas.height,Math.ceil((south-z0)/height)),across=right-left,down=bottom-top;
 if(across>0&&down>0)pen.drawImage(canvas,left,top,across,down,x0+left*width,z0+top*height,across*width,down*height);
}
// Missing, cut off or unreadable: the visitor can do the same about each, the console names the cause.
export const loadIsland=assets=>readIsland(assets).catch(cause=>{throw new Error('The island could not be loaded. Please reload.',{cause});});
async function readIsland(assets){
 const url=assets+'island/';
 // Against fingerprinting, browsers change what a page reads back from a canvas: Safari's private windows by up to 3 per
 // value. So the land picture keeps kind and tone in a channel each, 32 apart.
 const [index,relief,land,sea]=await Promise.all([request(url+'index.json').then(r=>r.json()),
  request(url+'relief.bin').then(r=>r.arrayBuffer()),raster(url+'land.webp',(kind,tone)=>(kind>>5)*8+(tone>>5)),raster(url+'sea.webp')]);
 const {kinds,levels,vertices,triangles,cliffs,seaMargin}=index,[x0,z0,x1,z1]=index.bounds;
 // Others return nothing but noise. Both pictures start with open sea; if that is not what came back, use one plain green and blue.
 if(land.codes.subarray(0,8).some(Boolean)){land.codes.fill((kinds.indexOf('grass')+.5)*levels);sea.codes.fill(0);}
 const {position,faces}=unpackRelief(index,relief),uv=new Float32Array(vertices*2);
 for(let i=0;i<vertices;i++){uv[i*2]=(position[i*3]-x0)/(x1-x0);uv[i*2+1]=(z1-position[i*3+2])/(z1-z0);}

 const ground=new THREE.BufferGeometry();
 ground.setAttribute('position',new THREE.BufferAttribute(position,3));ground.setAttribute('uv',new THREE.BufferAttribute(uv,2));
 ground.setIndex(new THREE.BufferAttribute(faces,1));
 ground.computeVertexNormals(); // Shading is flat; only the shadow bias reads these.
 // Bare cliffs come last in the file and get their own material, so rock ends at a crest, not in a blur.
 ground.addGroup(0,(triangles-cliffs)*3,0);ground.addGroup((triangles-cliffs)*3,cliffs*3,1);
 const rock=new THREE.MeshLambertMaterial({flatShading:true});
 const terrain=new THREE.Mesh(ground,[new THREE.MeshLambertMaterial({map:land.texture,flatShading:true}),rock]);terrain.receiveShadow=terrain.castShadow=true;

 const shores=index.lakes.map(({level,rings})=>({level,rings:rings.map(ring=>ring.flatMap((x,i)=>i%2?[]:[{x,z:ring[i+1]}]))}));
 const reach=shores.map(({rings:[shore]})=>new THREE.Box2().setFromPoints(shore.map(p=>({x:p.x,y:p.z}))));
 const water=new THREE.BufferGeometry();
 water.setAttribute('position',new THREE.Float32BufferAttribute(shores.flatMap(({level,rings})=>triangulateRings(rings).flat().flatMap(p=>[p.x,level+.03,p.z])),3));
 const lakes=new THREE.Mesh(water,new THREE.MeshBasicMaterial({side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));

 // Drawn first and below everything, so it needs no depth. With depth it would cut through the waves just above it.
 const ocean=new THREE.Mesh(new THREE.PlaneGeometry(x1-x0+seaMargin*2,z1-z0+seaMargin*2).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:sea.texture,depthWrite:false}));
 ocean.position.set((x0+x1)/2,-.1,(z0+z1)/2);ocean.renderOrder=-3;
 const group=new THREE.Group();group.name='island';group.add(ocean,terrain,lakes);
 return {group,surface:new TerrainSurface(position,faces),
  // The kind of ground and its tone: 0 to 1, bare to green for plants and towns, dark to light for the rest.
  // Lakes and islets by outline, the rest by pixel.
  coverAt({x,z}){
   if(shores.some(({rings:[shore,...islets]},i)=>reach[i].containsPoint({x,y:z})&&inPolygon({x,z},shore)&&!islets.some(islet=>inPolygon({x,z},islet))))return {kind:'lake',tone:1};
   const {width,height}=land.canvas,column=Math.floor((x-x0)/(x1-x0)*width),row=Math.floor((z-z0)/(z1-z0)*height);
   const code=column<0||row<0||column>=width||row>=height?0:land.codes[row*width+column];
   return {kind:kinds[Math.floor(code/levels)],tone:code%levels/(levels-1)};
  },
  paint({ground:tones,sea:depths}){
   const color=new THREE.Color(),end=new THREE.Color();
   const mix=(a,b,t)=>color.set(a).lerp(end.set(b),t);
   land.paint(code=>{const tone=tones[kinds[Math.floor(code/levels)]];return tone?mix(...tone,code%levels/(levels-1)):color.set('#000');});
   sea.paint(code=>{const t=code/255,i=Math.max(1,depths.findIndex(([stop])=>stop>=t)),[low,from]=depths[i-1],[high,to]=depths[i];return mix(from,to,(t-low)/(high-low));});
   lakes.material.color.set(tones.lake[1]);rock.color.set(tones.rock[1]);
  },
  flatten(flat){terrain.scale.y=lakes.scale.y=flat?FLAT:1;lakes.position.y=flat?.03:0;},
  // The same flat map for the Canvas 2D renderer, whose pen is already in world x,z.
  drawSea(pen,seen){drawPart(pen,sea.canvas,[x0-seaMargin,z0-seaMargin,x1+seaMargin,z1+seaMargin],seen);},
  drawLand(pen,coast,seen){
   pen.save();pen.clip(this.coast??=outline(coast.map(ring=>ring.map(fromGeo))));drawPart(pen,land.canvas,index.bounds,seen);pen.restore();
   pen.fillStyle='#'+lakes.material.color.getHexString();pen.fill(this.shores??=outline(shores.flatMap(({rings})=>rings)),'evenodd');
  },
 };
}
// The one switch between relief and a flat map. Callers rebuild the streets on it.
export function applyRelief(ctx){
 const toggle=$('terrain-enabled');
 if(ctx.software){toggle.checked=false;toggle.disabled=true;}
 ctx.surface=toggle.checked?ctx.island.surface:null;
 ctx.island.flatten(!ctx.surface);
 $('terrain-status').textContent=ctx.surface?'Copernicus elevation':'Flat map';
}
