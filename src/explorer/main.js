// Explorer entry: create the shared context, wire the systems, start the app.
import {createContext} from './core/context.js';
import {init} from './core/init.js';
import {exposeTestState} from './core/test-state.js';
import {softwareRender} from './render/software-renderer.js';
import {hotSwapRoadHelper,loadRoadData} from './roads/road-data.js';
import {clearRoadHover,pickVisibleRoad,selectRoad,updateRoadHover,updateRoadLocator} from './roads/road-selection.js';
import {requestElevation,setTerrainStatus,trackDetail,viewportKeys} from './streaming/track-detail.js';
import {updateTraffic} from './traffic/live-traffic.js';
import {showBuilding} from './ui/building-detail.js';
import {freeLabel,updateLabels} from './ui/labels.js';
import {buildWorld} from './world/build-world.js';
import {animateScenery,updateScenery} from './world/landmark-scenery.js';
import {failedTexture} from './world/primitives.js';
import {surfaceTextures} from './world/surface-textures.js';
document.documentElement.dataset.started='true';
const ctx=createContext();
ctx.textures=surfaceTextures(ctx.assets,()=>{ctx.markDirty();},texture=>failedTexture(ctx,texture));
// Collaborators of the frame loop, street streaming and map taps. Passing them
// in, rather than importing them there, lets tests observe and replace them.
const systems={updateRoadHover,updateRoadLocator,trackDetail,updateScenery,updateTraffic,animateScenery,softwareRender,updateLabels,
 clearRoadHover,buildWorld,viewportKeys,freeLabel,requestElevation,setTerrainStatus,loadRoadData,pickVisibleRoad,selectRoad,showBuilding};
init(ctx,systems);
hotSwapRoadHelper(ctx);
exposeTestState(ctx);
