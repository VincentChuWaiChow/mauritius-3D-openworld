import {seeded,stableId} from '../core/geometry.js';
import {Color} from 'three';
/** Deterministic styling inspired by the user's reference screenshots.
 * This module NEVER claims roof/façade details are surveyed facts.
 */
// Ground: dry to lush for plants, dark to light for the rest. Sea: from the open ocean
// to breaking surf, by how shallow the satellite signal says the water is. Plants and sea
// have the median hue that Sentinel-2 sees there, made brighter and more saturated.
const NATURAL={
 roads:'#6f7573',sidewalk:'#c8c4b4',park:'#94b46e',water:'#27609a',
 plants:'#ffffff', // Tints every plant and landmark model, so a theme grades them with the ground.
 walls:['#f4f0e6','#f2dfae','#dcd8cd','#f0c6a4','#bfd9e2','#cfe0bd'],roofs:['#e6e2d8','#d3cfc4','#bdb9ae'],iron:['#93a0a2','#9b6551'],tank:'#3f5f73',
 ground:{forest:['#8f9a68','#47794c'],grass:['#cdbd86','#8abc69'],cane:['#c2bd80','#6ba651'],town:['#cbc3b4','#8ea463'],
  sand:['#dcc795','#f7ecd0'],lake:['#3f7386','#4c8b9d'],rock:['#6f6a62','#8f8578']},
 sea:[[0,'#27609a'],[.12,'#2d7fab'],[.34,'#45b3bd'],[.62,'#86d6cd'],[.85,'#cfeee0'],[1,'#f6fbf4']],
};
// Every theme is the same island under one colour grade.
const graded=grade=>JSON.parse(JSON.stringify(NATURAL),(_,value)=>typeof value==='string'?'#'+grade(new Color(value)).getHexString():value);
export const THEMES={
 little:NATURAL,
 tropical:graded(c=>c.offsetHSL(0,.14,-.01)),
 dusk:graded(c=>c.lerp(new Color('#8f5a5c'),.3)),
};
// Colours only. Callers rebuild the streets, which are drawn in these colours.
export function applyTheme(ctx,id){
 ctx.themeId=id;Object.assign(ctx.colors,THEMES[id]);ctx.scene.background.set(ctx.colors.water);ctx.island.paint(ctx.colors);
}
// The 2022 census counts 96 of 100 residential buildings as all concrete and 4 as roofed with
// iron sheets, and a water tank in two of three homes. Which house gets which is invented.
export function selectLook({id}){
 const draw=n=>seeded(stableId(id)%1e6+n/7);
 return {wall:Math.floor(draw(1)*6),roof:Math.floor(draw(2)*3),iron:Math.floor(draw(3)*2),pitched:draw(4)<.04,tank:draw(5)<.67};
}
export function windowSlots(edgeLength,height){if(!Number.isFinite(edgeLength)||edgeLength<.8||height<.7)return [];
 const count=Math.max(1,Math.min(9,Math.floor(edgeLength/.42)));
 const levels=Math.max(1,Math.min(13,Math.floor(height/.31)));
 const slots=[];for(let row=0;row<levels;row++)for(let col=0;col<count;col++){
   const t=(col+.5)/count;const y=(row+.38)/levels*height;
   slots.push({t,y,height:Math.min(.21,height/levels*.5),width:Math.min(.17,edgeLength/count*.43)});
 }
 return slots;
}
