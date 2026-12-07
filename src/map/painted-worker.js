// Makes the painted layer's textures off the main thread: the alpha map and the sea.
import {paintedAlpha,seaTexture} from './painted-textures.js';

onmessage=({data:{land,plane,alpha:[width,height],sea:size}})=>{
  const alpha=paintedAlpha(land,plane,width,height),sea=seaTexture(size);
  postMessage({alpha,sea},[alpha.buffer,sea.buffer]);
};
