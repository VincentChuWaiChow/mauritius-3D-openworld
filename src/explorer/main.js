// Explorer entry: create the shared context, wire the systems, start the app.
import {createContext} from './core/context.js';
import {init} from './core/init.js';
import {exposeTestState} from './core/test-state.js';
import {hotSwapRoadHelper,loadRoadData} from './roads/road-data.js';
import {clearRoadHover,pickVisibleRoad,selectRoad,updateRoadHover,updateRoadLocator} from './roads/road-selection.js';
import {requestElevation,viewportKeys} from './streaming/track-detail.js';
import {updateTraffic} from './traffic/live-traffic.js';
import {freeLabel,updateLabels} from './ui/labels.js';
import {buildWorld} from './world/build-world.js';
import {animateScenery} from './world/landmark-scenery.js';
document.documentElement.dataset.started='true';
const ctx=createContext();
// Collaborators of the frame loop, street streaming and map taps. Passing them
// in, rather than importing them there, lets tests observe and replace them.
const systems={updateRoadHover,updateRoadLocator,updateTraffic,animateScenery,updateLabels,
 clearRoadHover,buildWorld,viewportKeys,freeLabel,requestElevation,loadRoadData,pickVisibleRoad,selectRoad};
const ready=init(ctx,systems);
if(import.meta.env.DEV&&new URLSearchParams(location.search).has('visual-fixture')){
 ready.then(async()=>{
  if(!ctx.controls||!ctx.tileIndex)return;
  const {installVisualFixture}=await import('./core/visual-fixture.js');
  installVisualFixture(ctx,systems);
 }).catch(error=>console.error('Visual fixture unavailable',error));
}
hotSwapRoadHelper(ctx);
exposeTestState(ctx);
