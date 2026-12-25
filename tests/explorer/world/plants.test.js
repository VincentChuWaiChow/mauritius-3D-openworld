import test from 'node:test';
import assert from 'node:assert/strict';
import {BARK,BASALT,CANE,FILAO,FLAMBOYANT,LEAVES,PALM,boulders,broadleaf,cane,filao,flamboyant,palm} from '../../../src/explorer/world/plants.js';

function mesh(plant,...args){const out=[];plant((color,a,b,c)=>out.push({color,a,b,c}),...args);return out;}
const plants=[  // plant, leaf palette, triangle limit, reach from the stem, height
 [broadleaf,LEAVES,40,.75,1.15],[palm,PALM,40,1,1.45],[filao,FILAO,40,.7,2.2],[cane,CANE,24,.95,.32],
 [flamboyant,FLAMBOYANT,40,.75,1.15],[boulders,BASALT,16,.68,.47]];

test('plants are deterministic, small, above ground, bounded and drawn from their palettes',()=>{
 for(const [plant,leaves,limit,reach,height] of plants)for(let seed=0;seed<60;seed++){
  const triangles=mesh(plant,10,3,-20,1,seed);
  assert.ok(triangles.length>0&&triangles.length<=limit,`${plant.name}: ${triangles.length}`);
  assert.deepEqual(triangles,mesh(plant,10,3,-20,1,seed));
  for(const {color,a,b,c} of triangles){
   assert.ok(leaves.includes(color)||BARK.includes(color));
   for(const [x,y,z] of [a,b,c]){
    assert.ok([x,y,z].every(Number.isFinite));
    assert.ok(y>=3&&y<=3+height,`${plant.name} height ${y-3}`);
    assert.ok(Math.hypot(x-10,z+20)<=reach,`${plant.name} reach ${Math.hypot(x-10,z+20)}`);
   }
  }
 }
});
test('seeds vary plants, size scales them and broadleaf takes another palette',()=>{
 for(const [plant] of plants)assert.notDeepEqual(mesh(plant,0,0,0,1,1),mesh(plant,0,0,0,1,2));
 const top=t=>Math.max(...t.flatMap(f=>[f.a[1],f.b[1],f.c[1]]));
 assert.ok(Math.abs(top(mesh(broadleaf,0,0,0,2,5))-2*top(mesh(broadleaf,0,0,0,1,5)))<1e-9);
 const blossom=['red','orange','gold'];
 assert.ok(mesh(broadleaf,0,0,0,1,4,blossom).every(t=>blossom.includes(t.color)||BARK.includes(t.color)));
});
test('a crown is closed at the top and seen from above',()=>{
 for(const plant of [broadleaf,flamboyant])for(let seed=0;seed<12;seed++){
  const faces=mesh(plant,0,0,0,1,seed),top=Math.max(...faces.flatMap(f=>[f.a[1],f.b[1],f.c[1]])),cap=faces.filter(({a,b,c})=>[a,b,c].some(p=>p[1]===top));
  assert.ok(cap.length>=5);
  for(const {a,b,c} of cap)assert.ok((b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])>0,`${plant.name} ${seed}`);
 }
 assert.ok(new Set([0,1,2].map(seed=>[...new Set(mesh(broadleaf,0,0,0,1,seed).map(f=>f.color))].sort().join())).size>1,'Trees differ in tone');
});
test('rows of cane run on from one piece into whichever comes next',()=>{
 const end=(seed,side)=>new Set(mesh(cane,0,0,0,1,seed).flatMap(f=>[f.a,f.b,f.c]).filter(([x])=>Math.abs(x-side*.65)<1e-9).map(([,y,z])=>y.toFixed(6)+','+z.toFixed(6)));
 assert.equal(end(0,1).size,5,'Two crests and three feet, as neighbouring rows share one');
 for(const [before,after] of [[0,0],[0,1],[1,2],[2,0]])assert.deepEqual(end(before,1),end(after,-1));
});
