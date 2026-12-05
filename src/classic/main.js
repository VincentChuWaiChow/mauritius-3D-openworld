// Classic map entry: build the context, wire the controls, open the first place.
import { recolor } from './appearance.js';
import { createContext } from './context.js';
import { DEFAULT_PALETTE } from './experience.js';
import { animate, exposeDevState } from './loop.js';
import { goTo } from './navigation.js';
import { setupControls } from './ui-controls.js';
import './style.css';
const ctx = await createContext();
setupControls(ctx);
exposeDevState(ctx);
recolor(ctx, DEFAULT_PALETTE);
animate(ctx);
goTo(ctx, ctx.current);
