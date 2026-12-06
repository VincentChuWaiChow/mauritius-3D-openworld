// Pure geometry for the flat island map. OSM [lon,lat] in; map units out:
// x east, y north, 10 m per unit, the explorer's projection with z flipped.
import * as THREE from 'three';
import {project} from '../explorer/core/geo.js';

// Drawn bottom to top, so trunk roads cross over the smaller ones.
export const ROAD_KINDS=['secondary','primary','trunk'];
export const LABEL_KINDS=new Set(['city','town']);

export function toMap(point){const {x,z}=project(point);return [x,-z];}

/** One shape per closed OSM land ring; the repeated closing point is dropped. */
export function landShapes(land){
  return land.map(ring=>{
    const open=ring.length>1&&ring[0][0]===ring.at(-1)[0]&&ring[0][1]===ring.at(-1)[1]?ring.slice(0,-1):ring;
    return new THREE.Shape(open.map(point=>new THREE.Vector2(...toMap(point))));
  });
}

/** Line-segment pairs (x,y,0 per vertex) for every road of one kind. */
export function roadPositions(roads,kind){
  const out=[];
  for(const road of roads){
    if(road.kind!==kind)continue;
    for(let i=1;i<road.points.length;i++)out.push(...toMap(road.points[i-1]),0,...toMap(road.points[i]),0);
  }
  return new Float32Array(out);
}

export function mapBounds(land){
  const box={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};
  for(const ring of land)for(const point of ring){
    const [x,y]=toMap(point);
    box.minX=Math.min(box.minX,x);box.maxX=Math.max(box.maxX,x);box.minY=Math.min(box.minY,y);box.maxY=Math.max(box.maxY,y);
  }
  return box;
}

/** Cities and towns only; the full place index would bury the map in names. */
export function townLabels(places){
  return places.filter(place=>LABEL_KINDS.has(place.kind)).map(({name,kind,center})=>({name,kind,at:toMap(center)}));
}

/** Orthographic frustum that shows `box` plus a margin at this aspect ratio. */
export function fitFrustum(box,aspect,margin=.06){
  const cx=(box.minX+box.maxX)/2,cy=(box.minY+box.maxY)/2;
  let halfW=(box.maxX-box.minX)/2*(1+margin),halfH=(box.maxY-box.minY)/2*(1+margin);
  if(halfW/halfH<aspect)halfW=halfH*aspect;else halfH=halfW/aspect;
  return {left:cx-halfW,right:cx+halfW,top:cy+halfH,bottom:cy-halfH};
}

/** View {x,y,half} of a width×height screen that fits `box` into the screen rectangle
 * `area` ({left,top,width,height}, in px), e.g. the part a card leaves free. */
export function fitView(box,width,height,area){
  const f=fitFrustum(box,area.width/area.height),units=(f.top-f.bottom)/area.height;
  return {x:(f.left+f.right)/2-(area.left+area.width/2-width/2)*units,y:(f.top+f.bottom)/2+(area.top+area.height/2-height/2)*units,half:height/2*units};
}

/** Scale the view's half-height by `factor` about map point (px,py), clamped to
 * [min,max]; (px,py) keeps its place on screen. */
export function zoomAbout(view,px,py,factor,min,max){
  const half=Math.min(max,Math.max(min,view.half*factor)),k=half/view.half;
  return {x:px+(view.x-px)*k,y:py+(view.y-py)*k,half};
}

/** The painted layer was generated from a 1152×1536 render of the whole-island
 * frame, so it covers exactly fitFrustum(mapBounds(land),1152/1536). */
// `ocean` is the mean colour of the painting's border, measured from the image;
// the edges fade into it so the frame doesn't show on wider screens.
export const PAINTED={file:'map/mauritius-painted.jpg',aspect:1152/1536,ocean:'#5884a4',fade:.08};
export function paintedPlane(box){
  const f=fitFrustum(box,PAINTED.aspect);
  return {x:(f.left+f.right)/2,y:(f.top+f.bottom)/2,width:f.right-f.left,height:f.top-f.bottom};
}

/** size×size RGBA alpha ramp (alphaMap reads green): 0 at the border, 255 from `fade` inwards. */
export function edgeFade(size,fade=PAINTED.fade){
  const out=new Uint8Array(size*size*4),ramp=i=>Math.min(1,Math.min(i+.5,size-i-.5)/(size*fade));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)out.fill(Math.round(255*ramp(x)*ramp(y)),(y*size+x)*4,(y*size+x)*4+4);
  return out;
}
