// The shipped relief, unpacked by the app's own reader.
import {readFileSync} from 'node:fs';
import {unpackRelief} from '../../../src/explorer/world/island.js';
import {TerrainSurface} from '../../../src/explorer/world/surface.js';
export const read=name=>readFileSync(new URL('../../../public/explorer/island/'+name,import.meta.url));
export const index=JSON.parse(read('index.json'));
export const {position,faces}=unpackRelief(index,Uint8Array.from(read('relief.bin')).buffer);
export const surface=new TerrainSurface(position,faces);
