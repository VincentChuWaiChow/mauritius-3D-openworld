// Textures for the painted layer, free of Three.js so a worker can make them.
import {toMap} from './projection.js';

// The painting (see paintedPlane in build-map.js) and its border sea, measured from the
// image: `ocean` is the mean colour and `sea` the 5th, 50th
// and 95th percentile by brightness. Past the frame, a watercolour sea in those colours, one
// tile per `seaTile` map units, continues it; the frame's edges fade into it over `fade` of
// the plane, except within `keep` (opaque, then clear, as shares of the plane's width) of
// the OSM land, which reaches within 3% of the frame at the west and east tips.
export const PAINTED={file:'map/mauritius-painted.jpg',aspect:1152/1536,ocean:'#5884a4',
  sea:[[50,93,129],[84,131,163],[117,159,185]],seaTile:8000,fade:.12,keep:[.01,.022]};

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
