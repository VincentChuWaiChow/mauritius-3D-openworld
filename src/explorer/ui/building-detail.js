import {$,reveal} from './dom.js';
import {buildingDimensions,featureKey} from '../world/building-geometry.js';
export function showBuilding(ctx,entry){
 ctx.selectedBuilding=entry;reveal($('detail'));$('building-name').textContent=entry.b.name||'Island rooftop';
 const height=entry.heightInfo??buildingDimensions(entry.b,ctx.heightScale);
 const description=height.heightStatus==='mapped'?'Height from a mapped tag; not independently surveyed.':height.heightStatus==='estimated'?'Height estimated from mapped levels at 3 m per level.':'Height is representative; no usable height or level count was recorded.';
 const minimum=height.minimumMetres?` Minimum height: ${height.minimumMetres} m (${entry.b.tags?.min_height?'mapped tag':'estimated from levels'}).`:'';
 const roof=entry.roofInfo?` Roof shape: ${entry.roofInfo.shape} (${entry.roofInfo.status}). ${entry.roofInfo.approximation??''}`:'';
 const timestamp=entry.b.datasetSource?.timestamp;
 const part=entry.b.tags?.['building:part']?` Building part; parent link ${entry.b.parentLink?.status??'unresolved'}. Part coverage is not independently verified.`:'';
 $('building-description').textContent=`Footprint mapped in OpenStreetMap. ${description}${minimum}${height.issue?' '+height.issue:''}${roof}${part} Shown at ${ctx.heightScale}× height.${height.clamped?' Rendered height is clamped to the supported range.':''} Colours and facade details remain representative.${timestamp?' Data snapshot: '+timestamp+'.':''}`;
 $('building-link').href='https://www.openstreetmap.org/'+featureKey(entry.b);
}
