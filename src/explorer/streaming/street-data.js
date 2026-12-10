import {buildingDimensions,featurePolygons} from '../world/building-geometry.js';

// A pilot tile is an optional replacement, never a reason to lose the bundled
// base map. Cancellation is not a failure and must not start a fallback read.
export async function loadStreetTile(assets,key,overrides,signal,read=fetch){
 const legacy='tiles/'+key+'.json',candidate=overrides?.[key];
 async function load(path,pilot){
  const response=await read(assets+path,{signal});
  if(!response.ok)throw Error('Tile unavailable');
  const tile=await response.json();
  if(!Array.isArray(tile.roads)||!Array.isArray(tile.buildings)||!Array.isArray(tile.parks))throw Error('Invalid street tile');
  if(pilot){
   if(tile.schemaVersion!==2||!tile.source?.timestamp)throw Error('Invalid pilot schema/provenance');
   for(const b of tile.buildings){featurePolygons(b);buildingDimensions(b);}
   for(const park of tile.parks)featurePolygons(park);
  }
  return tile;
 }
 if(!candidate)return load(legacy,false);
 if(!/^pilot\/port-louis\/tiles\/\d+_\d+\.json$/.test(candidate))throw Error('Invalid pilot tile path');
 try{return await load(candidate,true);}catch(error){
  if(signal.aborted)throw error;
  return {...await load(legacy,false),pilotFallback:true};
 }
}
