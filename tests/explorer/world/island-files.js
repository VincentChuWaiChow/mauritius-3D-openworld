// The shipped relief, unpacked by the app's own reader.
import {readFileSync} from 'node:fs';
import {unpackRelief} from '../../../src/explorer/world/island.js';
import {TerrainSurface} from '../../../src/explorer/world/surface.js';
export const read=name=>readFileSync(new URL('../../../public/explorer/island/'+name,import.meta.url));
export const index=JSON.parse(read('index.json'));
export const {position,faces}=unpackRelief(index,Uint8Array.from(read('relief.bin')).buffer);
export const surface=new TerrainSurface(position,faces);
// Node cannot decode the pictures, so these stand-ins of 16 by 8 cells take their place, row by row from the
// north-west: a little open sea, then every kind of ground in every tone. Land comes back up to 3 off, as in a
// private window of Safari.
export const COLUMNS=16,ROWS=8;
const code=n=>n<8?0:n%64;
export const PICTURES={land:(n,channel)=>[code(n)>>3,code(n)&7,0][channel]*32+16+(n+channel)%7-3,sea:n=>Math.round(n/127*255)};
export const Picture=class{naturalWidth=COLUMNS;naturalHeight=ROWS;async decode(){}};
export const picturePen=(pictures=PICTURES)=>{
 const pen={drawImage({src}){pen.data=Uint8ClampedArray.from({length:COLUMNS*ROWS*4},(_,i)=>i%4===3?255:pictures[src.match(/(\w+)\.webp/)[1]](i>>2,i%4));},
  getImageData:()=>({data:pen.data.slice()}),putImageData({data}){pen.data=data.slice();}};
 return pen;
};
// `fetch` for the files the site serves; nothing from other hosts.
export const serve=async url=>{
 if(/^\w+:/.test(url))throw new Error('Not from here: '+url);
 return new Response(readFileSync(new URL('../../../public/'+url,import.meta.url)));
};
