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

/** Place labels without overlaps. `labels`, in priority order, are {x,y,width,lineHeight,word}
 * in screen px: the dot's centre, the one-line width including the 5 px dot and 4 px gap,
 * and the width of the longest word with the dot. Each takes the first free spot (right of
 * its dot, left, above, below), clear of earlier labels and `obstacles` ({left,top,right,bottom})
 * and inside the width×height screen. Failing those, it wraps beside the dot, with
 * `wrapHeight(label,maxWidth)` giving the wrapped height. Returns {side,box,maxWidth} per
 * label, or null to hide it. */
export function placeLabels(labels,obstacles,width,height,wrapHeight){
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
    if(wrapHeight&&word<=room&&room<w)wrapped.push(()=>({side:'right',maxWidth:room,box:{left:x-2.5,right:x-2.5+room,top:row.top,bottom:row.top+wrapHeight(label,room)}}));
    if(wrapHeight&&half<w)wrapped.push(()=>({side:'left',maxWidth:half,box:{left:x+2.5-half,right:x+2.5,top:row.top,bottom:row.top+wrapHeight(label,half)}}));
    const pick=tries.find(t=>free(t.box))||wrapped.map(f=>f()).find(t=>free(t.box))||null;
    if(pick)taken.push(pick.box);
    return pick;
  });
}

/** Scale the view's half-height by `factor` about map point (px,py), clamped to
 * [min,max]; (px,py) keeps its place on screen. */
export function zoomAbout(view,px,py,factor,min,max){
  const half=Math.min(max,Math.max(min,view.half*factor)),k=half/view.half;
  return {x:px+(view.x-px)*k,y:py+(view.y-py)*k,half};
}

/** The painted layer was generated from a 1152×1536 render of the whole-island
 * frame, so it covers exactly fitFrustum(mapBounds(land),1152/1536). */
// Its border sea, measured from the image: `ocean` is the mean colour and `sea` the 5th, 50th
// and 95th percentile by brightness. Past the frame, a watercolour sea in those colours, one
// tile per `seaTile` map units, continues it; the frame's edges fade into it over `fade` of
// the plane, except within `keep` (opaque, then clear, as shares of the plane's width) of
// the OSM land, which reaches within 3% of the frame at the west and east tips.
export const PAINTED={file:'map/mauritius-painted.jpg',aspect:1152/1536,ocean:'#5884a4',
  sea:[[50,93,129],[84,131,163],[117,159,185]],seaTile:8000,fade:.12,keep:[.01,.022]};
export function paintedPlane(box){
  const f=fitFrustum(box,PAINTED.aspect);
  return {x:(f.left+f.right)/2,y:(f.top+f.bottom)/2,width:f.right-f.left,height:f.top-f.bottom};
}

/** width×height RGBA alpha (alphaMap reads green; row 0 at the bottom) for the painted plane
 * {x,y,width,height}: 0 at the border, 255 from `fade` inwards, and opaque near the land. */
export function paintedAlpha(land,plane,width,height,{fade=PAINTED.fade,keep=PAINTED.keep}={}){
  const left=plane.x-plane.width/2,bottom=plane.y-plane.height/2,tw=plane.width/width,th=plane.height/height;
  // Land texels, by their centres: even-odd fill of every ring along each row.
  const rings=land.map(ring=>ring.map(toMap)),far=1e9,dist=new Float64Array(width*height).fill(far);
  for(let j=0;j<height;j++){
    const y=bottom+(j+.5)*th,xs=[];
    for(const ring of rings)for(let i=0,k=ring.length-1;i<ring.length;k=i++){
      const [ax,ay]=ring[k],[bx,by]=ring[i];
      if((ay<=y)!==(by<=y))xs.push(ax+(y-ay)/(by-ay)*(bx-ax));
    }
    xs.sort((a,b)=>a-b);
    for(let n=0;n+1<xs.length;n+=2)for(let i=Math.max(0,Math.ceil((xs[n]-left)/tw-.5));i<width&&left+(i+.5)*tw<xs[n+1];i++)dist[j*width+i]=0;
  }
  // And every texel a coastline point falls in, for spits and jetties thinner than a texel.
  for(const ring of rings)for(const [x,y] of ring){
    const i=Math.floor((x-left)/tw),j=Math.floor((y-bottom)/th);
    if(i>=0&&i<width&&j>=0&&j<height)dist[j*width+i]=0;
  }
  // Distance to the land in texels: a two-pass chamfer, within a few per cent of exact.
  const d=Math.SQRT2,step=(i,j,di,dj,w)=>{const a=i+di,b=j+dj;if(a>=0&&a<width&&b>=0&&b<height)dist[j*width+i]=Math.min(dist[j*width+i],dist[b*width+a]+w);};
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){step(i,j,-1,0,1);step(i,j,0,-1,1);step(i,j,-1,-1,d);step(i,j,1,-1,d);}
  for(let j=height-1;j>=0;j--)for(let i=width-1;i>=0;i--){step(i,j,1,0,1);step(i,j,0,1,1);step(i,j,1,1,d);step(i,j,-1,1,d);}
  const out=new Uint8Array(width*height*4),ramp=(i,size)=>Math.min(1,Math.min(i+.5,size-i-.5)/(size*fade));
  const [solid,clear]=keep.map(k=>k*width);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const near=Math.min(1,Math.max(0,(clear-dist[j*width+i])/(clear-solid)));
    out.fill(Math.round(255*Math.max(near,ramp(i,width)*ramp(j,height))),(j*width+i)*4,(j*width+i)*4+4);
  }
  return out;
}

/** size×size RGBA watercolour sea that tiles seamlessly: domain-warped value noise, shaded
 * so its `spread[0]`, 50th and `spread[1]` percentiles take the three `colors`. */
export function seaTexture(size=512,colors=PAINTED.sea,{spread=[.05,.95],grain=4,seed=7}={}){
  // Value noise on a lattice of `period` cells that wraps at the texture's edge.
  const hash=(x,y,o)=>{let h=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(o+seed,2246822519);h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296;};
  const lattices=new Map(),lattice=(period,o)=>{
    if(!lattices.has(o))lattices.set(o,Float64Array.from({length:period*period},(_,n)=>hash(n%period,Math.floor(n/period),o)));
    return lattices.get(o);
  };
  const noise=(u,v,period,o)=>{
    const x=u*period,y=v*period,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,s=t=>t*t*t*(t*(t*6-15)+10);
    const grid=lattice(period,o),at=(a,b)=>grid[((iy+b)%period+period)%period*period+((ix+a)%period+period)%period],sx=s(fx),sy=s(fy);
    return (at(0,0)*(1-sx)+at(1,0)*sx)*(1-sy)+(at(0,1)*(1-sx)+at(1,1)*sx)*sy;
  };
  const fbm=(u,v,o)=>{let sum=0,amp=.5;for(let k=0;k<5;k++,amp/=2)sum+=amp*noise(u,v,8<<k,o*8+k);return sum;};
  const values=new Float64Array(size*size);
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,v=j/size;
    values[j*size+i]=fbm(u+.15*(fbm(u,v,1)-.5),v+.15*(fbm(u,v,2)-.5),0);
  }
  const sorted=Float64Array.from(values).sort(),q=f=>sorted[Math.floor(f*(size*size-1))],[v05,v50,v95]=[q(spread[0]),q(.5),q(spread[1])];
  const out=new Uint8Array(size*size*4);
  values.forEach((value,n)=>{
    const [from,to,t]=value<v50?[colors[0],colors[1],(value-v05)/(v50-v05)]:[colors[1],colors[2],(value-v50)/(v95-v50)];
    // Plus a grain of ±`grain` levels per texel, as paper gives the painting.
    const g=(hash(n,n>>>9,99)-.5)*2*grain;
    for(let c=0;c<3;c++)out[n*4+c]=Math.max(0,Math.min(255,Math.round(from[c]+(to[c]-from[c])*t+g)));
    out[n*4+3]=255;
  });
  return out;
}
