import {project} from '../core/geo.js';

// Locations from the bundled OSM extract. Geometry is an artistic reconstruction,
// not an OSM boundary, measured cliff profile, or photogrammetric model. Pieter Both is
// where the relief has its summit, 55 m from the OSM point.
export const LANDMARKS = [
 {id:'w133131985',name:'7 Coloured Earth - Chamarel',kind:'3D landmark',center:[57.373552,-20.440316],scenery:'dunes',view:20,radius:7,
  aliases:'seven coloured earth seven colored earth 7 colors 7 colours terres des sept couleurs terres des 7 couleurs',
  description:'Seven Coloured Earth · A small clearing of rain-furrowed clay dunes in woodland. The dunes are illustrative, modelled from photographs; the land around is Copernicus 30 m elevation.'},
 {id:'n248643391',name:'Chamarel Waterfall',kind:'3D landmark',center:[57.3859833,-20.4430526],scenery:'waterfall',relief:true,view:50,from:[-120,110,90],radius:5,middle:[-5.5,1],
  aliases:'chamarel falls chamarel waterfalls cascade de chamarel cascades',
  description:'Chamarel Waterfall · Illustrative water from photographs, on Copernicus 30 m elevation with the blurred gorge wall cut in by hand. Published heights disagree, from 83 to 127 m; this one is 90 m.'},
 {id:'n1012761263',name:'Pieter Both',kind:'3D landmark',center:[57.55472,-20.1925],scenery:'boulder',relief:true,view:70,from:[-110,80,-90],radius:3,height:.8,
  aliases:'peter botte pieter both mountain moka range',
  description:'Pieter Both · The second-highest summit, 820 m, with a boulder about 9 m across on its tip. The Copernicus 30 m elevation cuts the thin spire off, so it is raised to the published height; its shape is illustrative.'},
 {id:'n828423453',name:'Le Morne Brabant',kind:'3D landmark',center:[57.3213024,-20.4540752],view:150,from:[-110,90,-110],
  aliases:'morne brabant le morne mountain cultural landscape',
  description:'Le Morne Brabant · A cultural landscape associated with resistance to slavery. The mountain is the Copernicus 30 m elevation model; surface colours are illustrative.'},
 {id:'n1891384067',name:'Trou aux Cerfs',kind:'3D landmark',center:[57.5114969,-20.3179077],view:65,
  aliases:'trou-aux-cerfs curepipe volcano crater volcan cratere',
  description:'Trou aux Cerfs · A wooded volcanic crater at Curepipe. Its shape is the Copernicus 30 m elevation model; the trees are illustrative.'},
 {id:'r1789151',name:'Ganga Talao',kind:'3D landmark',center:[57.4921158,-20.4181020],view:75,
  aliases:'grand bassin ganga talao sacred lake lac sacre',
  description:'Ganga Talao (Grand Bassin) · A sacred Hindu lake. The lake and its hills come from the Copernicus 30 m elevation model; surface colours are illustrative.'},
];
export function withLandmarks(places){
 const ids=new Set(LANDMARKS.map(p=>p.id));
 // A mountain does not fit into the street view that other places open with.
 return [...places.filter(p=>!ids.has(p.id)).map(p=>p.kind==='peak'?{...p,view:120}:p),...LANDMARKS];
}
export function nearbyLandmarks(target,view,overview=false){
 if(overview||view>450)return [];
 return LANDMARKS.filter(site=>site.scenery).filter(site=>{const p=project(site.center);return Math.hypot(p.x-target.x,p.z-target.z)<Math.min(450,view*1.5+60);});
}
// Nothing is planted where a landmark model stands. The middle of the falls is their pool, off the mapped point; the
// camera looks there too.
export function sceneryVegetationArea(point){
 return LANDMARKS.filter(site=>site.scenery).some(({center,radius,middle:[x,z]=[0,0]})=>{const p=project(center);return Math.hypot(p.x+x-point.x,p.z+z-point.z)<radius;});
}
