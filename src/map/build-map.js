// Pure geometry for the flat island map. OSM [lon,lat] in; map units out:
// x east, y north, 10 m per unit, the explorer's projection with z flipped.
import * as THREE from 'three';
import {toMap} from './projection.js';
import {PAINTED} from './painted-textures.js';
export {toMap};
export {PAINTED,paintedAlpha,seaTexture} from './painted-textures.js';

// Drawn bottom to top, so trunk roads cross over the smaller ones.
export const ROAD_KINDS=['secondary','primary','trunk'];
export const LABEL_KINDS=new Set(['city','town']);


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

/** Place labels without overlaps. `labels`, in priority order, are {x,y,width,lineHeight,word,
 * words,space} in screen px: the dot's centre, the one-line width including the 5 px dot and
 * 4 px gap, the width of the longest word with the dot, and each word's and the space's text
 * width. Each takes the first free spot (right of its dot, left, above, below), clear of
 * earlier labels and `obstacles` ({left,top,right,bottom}) and inside the width×height screen.
 * Failing those, a label with `words` wraps beside the dot, its height worked out by
 * wrappedLines. Returns {side,box,maxWidth} per label, or null to hide it. */
export function placeLabels(labels,obstacles,width,height){
  const wrapHeight=(label,maxWidth)=>wrappedLines(label.words,label.space,maxWidth-9)*label.lineHeight;
  const taken=[...obstacles];
  // Boxes may touch, as lines of a paragraph do, but not overlap.
  const free=b=>b.left>=0&&b.top>=0&&b.right<=width&&b.bottom<=height&&!taken.some(o=>b.left<o.right&&o.left<b.right&&b.top<o.bottom&&o.top<b.bottom);
  return labels.map(label=>{
    const {x,y,width:w,lineHeight:lh,word}=label,text=w-9,stack=lh+9,row={top:y-lh/2,bottom:y+lh/2};
    const tries=[
      {side:'right',box:{left:x-2.5,right:x-2.5+w,...row}},
      {side:'left',box:{left:x+2.5-w,right:x+2.5,...row}},
      {side:'above',box:{left:x-text/2,right:x+text/2,top:y+2.5-stack,bottom:y+2.5}},
      {side:'below',box:{left:x-text/2,right:x+text/2,top:y-2.5,bottom:y-2.5+stack}},
    ];
    // Wrapped, measured only when needed: to the screen edge on the right, or to about half
    // the name on the left.
    const room=Math.floor(width-x+2.5),half=Math.ceil(Math.max(word,w/2)),wrapped=[];
    if(label.words&&word<=room&&room<w)wrapped.push(()=>({side:'right',maxWidth:room,box:{left:x-2.5,right:x-2.5+room,top:row.top,bottom:row.top+wrapHeight(label,room)}}));
    if(label.words&&half<w)wrapped.push(()=>({side:'left',maxWidth:half,box:{left:x+2.5-half,right:x+2.5,top:row.top,bottom:row.top+wrapHeight(label,half)}}));
    const pick=tries.find(t=>free(t.box))||wrapped.map(f=>f()).find(t=>free(t.box))||null;
    if(pick)taken.push(pick.box);
    return pick;
  });
}

/** Lines a name takes when wrapped to `width` px of text, given each word's text width and
 * the space's: words fill a line greedily, as the browser does. It counts a line as full
 * 1 px early, so a rounding difference can only add a line, never lose one. */
export function wrappedLines(words,space,width){
  let lines=1,used=-space;
  for(const word of words){
    if(used>-space&&used+space+word>width-1){lines++;used=-space;}
    used+=space+word;
  }
  return lines;
}

/** Scale the view's half-height by `factor` about map point (px,py), clamped to
 * [min,max]; (px,py) keeps its place on screen. */
export function zoomAbout(view,px,py,factor,min,max){
  const half=Math.min(max,Math.max(min,view.half*factor)),k=half/view.half;
  return {x:px+(view.x-px)*k,y:py+(view.y-py)*k,half};
}

/** The painted layer was generated from a 1152×1536 render of the whole-island
 * frame, so it covers exactly fitFrustum(mapBounds(land),1152/1536). */
export function paintedPlane(box){
  const f=fitFrustum(box,PAINTED.aspect);
  return {x:(f.left+f.right)/2,y:(f.top+f.bottom)/2,width:f.right-f.left,height:f.top-f.bottom};
}
