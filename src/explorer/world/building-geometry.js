// Geometry/data interpretation shared by meshes, picking and provenance UI.
import {fromGeo,inPolygon,seeded,stableId,triangulateRings} from '../core/geometry.js';
import {METERS_PER_WORLD_UNIT} from '../core/geo.js';

export function heightMeters(value){
 if(value==null)return NaN;
 const m=String(value).trim().toLowerCase().replace(',','.').match(/^([0-9]+(?:\.[0-9]+)?)\s*(m|metre|meter|metres|meters|ft|feet|')?$/);
 return m?Number(m[1])*(['ft','feet',"'"].includes(m[2])?.3048:1):NaN;
}
export function featureKey(feature){
 const type=feature.source?.type??(String(feature.id).startsWith('r')?'relation':'way');
 const id=feature.source?.id??String(feature.id).replace(/^r/,'');
 return type+'/'+id;
}
export function renderableBuildings(features){
 const unique=new Map();
 for(const feature of features){
  const key=featureKey(feature),previous=unique.get(key);
  if(!previous||(!previous.geometry&&feature.geometry))unique.set(key,feature);
 }
 const parents=new Set([...unique.values()].filter(b=>b.parentId!=null).map(b=>featureKey({id:b.parentId})));
 return [...unique.values()].filter(b=>!parents.has(featureKey(b)));
}
export function featurePolygons(feature,convert=fromGeo){
 const geometry=feature.geometry;
 const polygons=!geometry?[[Array.isArray(feature)?feature:feature.points]]:
  geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:null;
 if(!Array.isArray(polygons)||!polygons.length)throw Error('Unsupported footprint geometry');
 return polygons.map(polygon=>{
  if(!Array.isArray(polygon)||!polygon.length)throw Error('Invalid footprint polygon');
  return polygon.map((ring,index)=>{
  if(!Array.isArray(ring)||ring.length<4||ring.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid footprint ring');
  if(ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error('Open footprint ring');
  const points=ring.slice(0,-1).map(convert);
  // Reverse only rendering order, never source coordinates. Exterior wall
  // normals face out; hole walls face the courtyard.
  const area=points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+(p.x-points[0].x)*(q.z-points[0].z)-(q.x-points[0].x)*(p.z-points[0].z);},0);
  if((index===0&&area>0)||(index>0&&area<0))points.reverse();
  return points;
  });
 });
}
export function containsFootprint(point,polygons){
 // Ray hits use float32 mesh vertices while source projection uses doubles.
 // One millimetre in this scene is enough to attribute all visible wall edges
 // consistently, without filling the courtyard interior.
 const onRing=ring=>ring.some((a,i)=>{
  const b=ring[(i+1)%ring.length],dx=b.x-a.x,dz=b.z-a.z,length=dx*dx+dz*dz;
  const t=length?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.z-a.z)*dz)/length)):0;
  return Math.hypot(point.x-a.x-t*dx,point.z-a.z-t*dz)<=.0001;
 });
 return polygons.some(([outer,...holes])=>onRing(outer)||holes.some(onRing)||(inPolygon(point,outer)&&!holes.some(hole=>inPolygon(point,hole))));
}
export function pickBuilding(entries,point,intersection){
 // Decorations extend beyond the structural footprint/height. Resolve the
 // actual rendered triangle instead of inflating footprints into courtyards
 // or nearby buildings. Two-argument callers keep structural point picking.
 const ranges=intersection?.object?.userData.buildingRanges;
 if(ranges){
  const owner=Number.isInteger(intersection.faceIndex)?ranges.find(range=>intersection.faceIndex>=range.start&&intersection.faceIndex<range.end)?.entry:undefined;
  return entries.includes(owner)?owner:undefined;
 }
 return entries.find(entry=>containsFootprint(point,entry.polygons??[[entry.points]])&&
  (entry.bottomY==null||(point.y>=entry.bottomY-.001&&point.y<=entry.topY+.001)));
}
export function buildingDimensions(building,heightScale=1){
 const tags=building.tags??{},rawHeight=heightMeters(tags.height??building.height),levels=parseFloat(tags['building:levels']??building.levels);
 // A height no building has is a typing error: two houses are tagged 6500 m.
 const mapped=rawHeight>0&&rawHeight<=300,converted=!mapped&&Number.isFinite(levels)&&levels>0;
 const roofHeight=heightMeters(tags['roof:height']);
 const natural=mapped?rawHeight:converted?levels*3+(building.geometry&&Number.isFinite(roofHeight)?roofHeight:0):5+seeded(stableId(building.id))*5;
 const metres=Math.min(300,Math.max(1.5,natural));
 const minHeight=heightMeters(tags.min_height),minLevels=parseFloat(tags['building:min_level']);
 const sourceMinimum=Number.isFinite(minHeight)&&minHeight>=0?minHeight:Number.isFinite(minLevels)&&minLevels>=0?minLevels*3:0;
 // Keep contradictory observations intact. Do not reinterpret levels or inflate
 // the top to invent clearance: retain the total-height estimate but display its
 // vertical placement at ground illustratively, with an explicit quality issue.
 const issue=sourceMinimum>=metres?'Minimum-height tags conflict with total height; minimum offset not applied and vertical placement is representative.':null;
 const minimum=issue?0:sourceMinimum;
 const units=value=>value/METERS_PER_WORLD_UNIT*heightScale;
 return {height:units(metres),minimum:units(minimum),roofHeight:Number.isFinite(roofHeight)&&roofHeight>=0?units(Math.min(roofHeight,metres-minimum)):null,
  metres,minimumMetres:minimum,sourceMinimumMetres:sourceMinimum,verticalStatus:issue?'representative':minimum?'estimated':'representative',issue,
  known:mapped||converted,heightStatus:mapped?'mapped':converted?'estimated':'representative',
  heightMethod:mapped?'height tag':converted?'mapped levels × 3 m':'deterministic 5–10 m fallback',clamped:metres!==natural};
}
export function buildingRoof(rings,dimensions,look,simple=false,tags={}){
 const points=rings[0],shape=tags['roof:shape']??(look.pitched?'gabled':'flat');
 const edges=points.map((p,i)=>Math.hypot(p.x-points[(i+1)%points.length].x,p.z-points[(i+1)%points.length].z));
 const rectangular=points.length===4&&rings.length===1&&points.every((p,i)=>{
  const a=points[(i+1)%4],b=points[(i+2)%4];
  return Math.abs((a.x-p.x)*(b.x-a.x)+(a.z-p.z)*(b.z-a.z))<=edges[i]*edges[(i+1)%4]*.02;
 });
 const pitched=!simple&&shape==='gabled'&&rectangular&&!tags['roof:direction'];
 const rise=pitched?Math.max(0,Math.min(dimensions.height-(dimensions.minimum??0),dimensions.roofHeight??Math.min(.44,Math.min(...edges)*.29,dimensions.height*.25))):0;
 const top=dimensions.height,eave=top-rise,roof=[],gables=[];
 if(!pitched){
  for(const triangle of triangulateRings(rings))roof.push(triangle.map(p=>[p.x,top,p.z]));
 }else{
  let along=edges[0]>=edges[1];if(tags['roof:orientation']==='across')along=!along;
  const [a,b,c,d]=along?[0,3,1,2]:[0,1,3,2];
  const v=i=>[points[i].x,eave,points[i].z],mid=(i,j)=>[(points[i].x+points[j].x)/2,top,(points[i].z+points[j].z)/2];
  const ra=mid(a,b),rb=mid(c,d);
  roof.push([v(a),v(c),rb],[v(a),rb,ra],[v(b),v(d),rb],[v(b),rb,ra]);
  gables.push([v(a),v(b),ra],[v(c),v(d),rb]);
 }
 for(const face of roof){
  const [a,b,c]=face,normalY=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
  if(normalY<0)face.reverse();
 }
 return {roof,gables,eave,shape,status:tags['roof:shape']?'mapped':'representative',
  approximation:shape!=='flat'&&!pitched?'Flat approximation; roof shape/direction or detail level not supported here':null};
}
