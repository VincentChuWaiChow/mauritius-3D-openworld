# Refactor notes: behaviour-preserving restructure

Branch: `refactor/structure`, cut from `2f97482` (5 Dec 2026), pushed to
`claude/eloquent-gauss-ywriql` after each phase (no PR). Nothing on this
branch changes what the user sees. Every phase is compared against the baseline
below.

## Phase 0: Baseline (checked: commands run on 2f97482)

### Tests and build

| Check | Result |
| --- | --- |
| `npm test` | 194 tests, 194 pass, 0 fail, 0 skipped |
| `npm run build` | clean, 434 modules, no warnings |

### Chunks (`dist/`, bytes on disk; *lazy* = dynamic entry)

| Bytes | Kind | Chunk |
| ---: | --- | --- |
| 426 | shared | search |
| 687 | shared | geo |
| 2,400 | lazy | roads (`src/explorer/roads.js`) |
| 4,211 | shared | ShaderMaterial |
| 4,238 | shared | UniformsLib |
| 5,852 | lazy | vector-tile |
| 6,494 | lazy | scenery (`src/explorer/scenery.js`) |
| 6,590 | shared | ShapeUtils |
| 8,200 | lazy | marine-controls (`src/explorer/marine-controls.js`) |
| 9,175 | lazy | pbf |
| 11,747 | shared | OrthographicCamera |
| 49,098 | shared | webgl-renderer |
| 70,027 | entry | classic |
| 71,796 | entry | explorer |
| 119,911 | shared | Mesh |
| 174,001 | shared | three-shaders |
| 222,687 | lazy | WebGLRenderer |

### Up-front JS per page (same walk as `tests/pages.test.js`)

| Page | Bytes | Chunks |
| --- | ---: | --- |
| `index.html` (explorer) | 260,255 | explorer, webgl-renderer, Mesh, OrthographicCamera, geo, ShapeUtils, search |
| `classic.html` | 265,822 | classic, webgl-renderer, Mesh, OrthographicCamera, UniformsLib, ShapeUtils, ShaderMaterial |

Budgets in `tests/pages.test.js`: 275,000 B per chunk, 625,000 B up front per page.

### Browser checks (checked)

Run against `vite preview` of `dist/` with headless Chromium 1243
(`--headless=new --use-angle=swiftshader --window-size=1440,900`), a fresh
profile per script, `CHROME_DEBUG_URL=http://127.0.0.1:9238`,
`APP_URL=http://127.0.0.1:4173/mauritius-3D-openworld/`.

| Script | Result |
| --- | --- |
| check-car-visibility-browser | **flaky at baseline**: 1 pass in 3 runs. Failures differ per run (`>=24` pixels; "Subset-view panning must retain the loaded street tiles" 202 !== 198) |
| check-explorer-browser | pass |
| check-hmr-browser | pass |
| check-layer-layout-browser | pass |
| check-lazy-assets-browser | pass |
| check-marine-browser | pass |
| check-road-browser | pass |
| check-scenery-browser | pass |
| check-traffic-browser | pass with `EXPECT_TRAFFIC_TOKEN=0` (this build has no Mapbox token; without the flag it fails its first assertion by design) |

Running the scripts back to back in one Chrome is order-dependent:
`check-explorer` hung on its first CDP call after `check-car-visibility` had
run in the same browser. A fresh Chrome per script avoids this.

### Differences from the brief (checked)

- `scripts/` also holds `build-scene-data.py`, which the brief doesn't list.
- "About 42 MB in git" is the working-tree size (tiles 36 MB, `.agents` 6.2 MB,
  `.codex` 64 KB). The packed repository is 11.09 MiB (`git count-objects -vH`),
  which is roughly what a clone downloads today.
- `vite.config.js` puts `input` at the top level. In Vite 8 that is valid
  (`environment.config.input ?? build.rolldownOptions.input`), so it's not a bug.
- **29 tests read `src/explorer/app.js` as source text** rather than importing
  it (see "Source-text tests" below). This affects how Phases 1 and 2 can be done.

### Source-text tests

These 29 tests (of 194) read `src/explorer/app.js` with `readFileSync`, cut out function
bodies between string markers, and run them in a `node:vm` sandbox that supplies
the module-level variables as bare globals:

| Test file | Tests coupled | What it extracts |
| --- | ---: | --- |
| `explorer-render-lifecycle.test.js` | 12 | `animateCars` → `followSun` → `tick` → `init` (by order), `fitCameraDepth`→`queueZoom`, `clearWorld`→`inPolygon`, `compile`→`textureFor`, `updateScenery`→`collectFaces`, `failedTexture`, the `visibilitychange` listener body; injects `dirty`, `cars`, `lastCarTime`, `groups`, … |
| `explorer-frame-streaming.test.js` | 10 | `clearWorld`, `buildWorld`→`// Geometry is imported`, `trackDetail`→`let searchLocation=` |
| `explorer-road-integration.test.js` | 3 | `pointerup` listener body, `controls.addEventListener('change',…)` body |
| `explorer-trees.test.js` | 1 | ` // Ornamental roadside trees:` → ` for(const b of buildingHits.filter` |
| `explorer-spatial-data.test.js` | 1 | same tree block |
| `explorer-closeup.test.js` | 1 | `$('close-view').onclick` etc. and `pose(closeFocus(r),false,animate,'close')` present in `app.js` |
| `shaders.test.js` | 1 | `renderer.shadowMap.type = THREE.PCFShadowMap` present in `src/main.js` and `src/explorer/app.js` |

`tests/pages.test.js` names `src/explorer/roads.js`, `src/explorer/scenery.js`
and `src/explorer/marine-controls.js` by path.

## Owner decisions taken during the refactor (5 Dec 2026)

1. The 29 source-text tests are converted to import the new modules; every
   assertion keeps its inputs and expected values. Production code gains the
   seams those tests need (see Phase 2).
2. `src/explorer/roads.js`, `scenery.js` and `marine-controls.js` stay where they
   are, so `tests/pages.test.js` is untouched.
3. `.agents/` and `.codex/` stay tracked; the options are written up for later.
4. Work is pushed to `claude/eloquent-gauss-ywriql` at the end (no PR).
5. The closeup test's regex is updated to the `ctx` call form, with the same meaning.

## Phase 1: shared state on `ctx`

- New `src/explorer/core/context.js`: `createContext()` builds every value
  `app.js` used to keep in module-level `let`/`const` (scene, camera, root,
  renderer, groups, cars, markers, buildingHits, road/traffic/streaming state, …)
  with the same initial values, plus `markDirty()`.
- `app.js` was rewritten mechanically with a scope-aware AST pass (not
  committed: it lived in the session scratchpad and used Vite's bundled parser).
  It rewrote 808 references to `ctx.<name>` and turned the 28 `dirty=true`
  writes into `ctx.markDirty()`. A follow-up pass confirmed that every
  remaining unresolved identifier is a browser global.
- Two locals named `ctx` were renamed so they don't shadow the context:
  `softwareRender`'s 2D context is now `g2d`; `init`'s fallback canvas context is
  `context2d` (the renderer still exposes it as `renderer.ctx`).
- `$('labels-check').onchange=()=>dirty=true` returned `true`; its replacement
  `()=>ctx.markDirty()` returns `undefined`. For an `onchange` property only a
  `false` return changes anything, so the behaviour is the same.
- Tests: the vm sandboxes in 5 files now also act as `ctx` (`asContext`), and two
  boundary markers follow moved text. No assertion changed.
- **Cost:** the explorer entry chunk grew from 71,796 B to 80,075 B (up-front 260,255 → 268,534 B)
  (gzip +1 kB), because a minifier can shorten local names but not property names
  such as `ctx.buildingHits`. Up-front JS is still far below the 625 kB budget.
- Checked: `npm test` 194/194; build clean; browser checks as baseline
  (8 pass; `check-car-visibility` failed on the same `>=24` pixel assertion
  as its first baseline run).

## Phase 2: `app.js` split by responsibility

### 2a. Existing modules moved (`git mv`, commit `4f6ae74`)

| From `src/explorer/` | To |
| --- | --- |
| `geo.js` | `core/geo.js` |
| `focus.js` | `camera/focus.js` |
| `landmarks.js`, `marine.js`, `scenery-placement.js`, `style.js`, `surface.js`, `surface-textures.js`, `terrain.js` | `world/` |
| `road-ribbon.js`, `street-layout.js` | `roads/` |
| `search.js`, `weather.js` | `ui/` |
| `simulated-traffic.js` | `traffic/` |
| `traffic.js` | `traffic/traffic-tiles.js` |
| `streaming.js` | `streaming/tile-store.js` |
| `*-route.json` (4) | `data/routes/` |

`roads.js`, `scenery.js` and `marine-controls.js` stay in `src/explorer/`
(owner decision 2). All chunks were byte-identical to Phase 1.

### 2b. `app.js` (820 lines, 68 kB) replaced by modules taking `ctx`

| Module | Holds |
| --- | --- |
| `main.js` | entry: `createContext()`, the `systems` table, start-up wiring (25 lines; `init` moved to `core/init.js` after Phase 3) |
| `core/init.js` | `init()`: renderer or 2D fallback, controls, input listeners, lights, map/terrain/tile-index fetches, first region and frame |
| `core/geometry.js` | `fromGeo`, `vector`, `seeded` |
| `core/loop.js` | `tick`, `followSun`, `onVisibilityChange` |
| `core/resize.js`, `core/test-state.js` | `resize`; the `window.__MU_TEST__` state the browser checks read |
| `camera/view.js` | zoom (`view`, `setView`, `queueZoom`), `fitCameraDepth`, `watchControls`, `closeFocus`, `pose`, `setCameraMode`, `goRegion` |
| `world/primitives.js` | triangle buckets, `box`/`cone`/`polygon`/`path`, `compile`, materials and textures, `group`, `groundY` |
| `world/build-world.js` | `buildWorld`, `clearWorld`, `inPolygon`, roofs |
| `world/vegetation.js` | `tree`, `palm`, `roadsideTrees` |
| `world/landmark-scenery.js` | `updateScenery`, `animateScenery` (lazy `scenery.js`) |
| `world/marine-layer.js` | `getMarineControls` (lazy `marine-controls.js`) |
| `roads/road-data.js` | `loadRoadData` (lazy `roads.js`), the HMR accept for `roads.js` |
| `roads/road-selection.js` | road hover, picking, selection outline, locator |
| `traffic/cars.js` | simulated cars: plans, retargeting, per-frame motion |
| `traffic/live-traffic.js` | Mapbox overlay: token, requests, drawing |
| `streaming/track-detail.js` | `trackDetail`, `viewportKeys`, `localFrame`, elevation requests |
| `render/software-renderer.js` | Canvas 2D fallback |
| `ui/dom.js`, `ui/labels.js`, `ui/building-detail.js`, `ui/search-panel.js`, `ui/interaction.js` | `$`; pins and region card; building panel; search panel; buttons, toggles, keys and pointer input |

The functions were moved verbatim by an AST tool (scratchpad only, not
committed) from a written plan; imports were generated from each module's free
identifiers. Dynamic `import()` paths and `import.meta.hot.accept('../roads.js')`
were fixed by hand, and the HMR accept stays in the module that imports
`roads.js`. `index.html` and `scripts/check-hmr-browser.mjs` now point at
`src/explorer/main.js`. Largest explorer file: `world/marine.js` (165 lines,
unchanged); largest new module: `world/build-world.js` (123 lines).

**Seams added for the converted tests (owner decision 1).** None changes what runs:

- `tick(ctx,systems,time)`, `trackDetail(ctx,systems)`, `onVisibilityChange(ctx,systems)`
  and `handleMapTap(ctx,systems,e)` take their collaborators from a `systems`
  table that `main.js` builds from the real functions, so tests can count
  `buildWorld` calls or stub `viewportKeys`, as the old sandboxes did.
- `roadsideTrees(region,polys,streetLayout)` returns the tree placements;
  `buildWorld` draws them in the same order with the same arguments.
- The `pointerup` listener body is `handleMapTap`; the camera `change`/`start`/`end`
  listeners are registered by `watchControls(ctx)`; the `visibilitychange` body is
  `onVisibilityChange`. The pointer-down position moved from a closure variable
  to `ctx.pointerDown`.

**Why one commit, not one per area.** Until the 29 source-text tests were
converted, any partial extraction broke them, and the converted tests import the
final module paths. Intermediate commits would each have needed throwaway test
edits, so 2b is one commit.

### Test conversion (29 tests in 7 files)

Every test still runs production code; every `assert` line is unchanged except
the approved closeup regex and the asserts that checked the old text slicing
(`'Production function boundaries found'` ×3, `assert(start>=0&&end>start)`,
`'Production … listener found'` ×3 — the camera one now checks that
`watchControls` registered a `change` listener). Inputs that changed, and why:

| File | Change |
| --- | --- |
| `explorer-render-lifecycle` | `view()` stubs became `ctx.span` (camera zoom 1, so the same value). `groundY`, `followSun`/`animateCars` are the real ones (they gave 0 / ran for real before too). Waterfall fixture: the real Chamarel Waterfall position and the real `nearbyLandmarks`, `fromGeo`, `sceneryPlacement`, `materialFor`, instead of a fake site at the origin; at view 50 the 7 Coloured Earth dunes (133 units away) load too. |
| `explorer-frame-streaming` | `path`, `box`, `compile`, `groundY`, `seeded`, `clearRoadHover` are the real functions instead of no-ops (needs real theme colours and a `textures` stub). The tick test sets `span` after its zoom change so `view` stays 40, as the stub returned. |
| `explorer-road-integration` | Same scope; the tap uses `ctx.pointerDown`. |
| `explorer-trees` | Road id 1 → 16: the sandbox forced `seeded()` to 0 (a palm); road 16 is a palm with the real `seeded`. Points are lon/lat via `unproject`. |
| `explorer-spatial-data` | Uses `roadsideTrees`' result; same 63 crowns as Phase 2a. |
| `explorer-closeup`, `shaders` | Read `ui/interaction.js` + `camera/view.js`, and `src/explorer/main.js`. |

Mutation check (not committed): making the subset-reuse test in `trackDetail`
use `some` instead of `every` fails 2 frame-streaming tests; deleting the
tap-token check fails all 3 road-integration tests.

### Phase 2 numbers (checked)

| | Phase 1 | Phase 2 |
| --- | ---: | ---: |
| `npm test` | 194/194 | 194/194 |
| Build | clean, 434 modules | clean, 456 modules |
| Explorer entry chunk | 80,075 B | 81,456 B |
| Up-front JS, `index.html` | 268,534 B | 269,919 B |
| Up-front JS, `classic.html` | 265,822 B | 265,825 B |

Lazy chunks (`roads`, `scenery`, `marine-controls`, `WebGLRenderer`,
`vector-tile`, `pbf`) are byte-identical. The shared chunk that held
`src/webgl-renderer.js` is now named `OrbitControls` (49,098 → 49,102 B): it
holds the same modules in a different order, so rolldown names it after a
different first module and minifies a few names differently. The explorer entry grew
1.4 kB from import bindings and `ctx` arguments across module boundaries.

### Browser checks (checked)

8 of 9 pass as at baseline. `check-car-visibility` failed 4 of 4 runs, on the
same two assertions as at baseline ("Subset-view panning must retain the loaded
street tiles" 202 !== 198 ×4). Re-running the **baseline** build (`2f97482`,
fresh worktree) 3 more times now also failed 3 of 3 (28 !== 24 once,
202 !== 198 twice), so the baseline is 1 pass in 6. No evidence that the
refactor changed it; equally, a flaky check can't prove it didn't.

## Phase 3: classic app and shared code

- `src/{buildings,data-source,experience,main,map-shaders,materials,palettes,terrain,vector-scene}.js`
  and `src/style.css` → `src/classic/` (`git mv`). `classic.html` loads
  `/src/classic/main.js`.
- `src/webgl-renderer.js` → `src/shared/webgl-renderer.js`. It is the only module
  both apps import.
- Test imports, README's implementation table and `PHOTO_REFERENCES.md` follow
  the new paths.

**The two `terrain.js` files are not merged.** They are not identical and don't
do the same job: `src/classic/terrain.js` samples Web Mercator Terrarium tiles
for the live classic map (`lonToTile`, `tileToLat`, a `TerrainCache` keyed by
tile); `src/explorer/world/terrain.js` fetches a bounded set of tiles into a
`TerrainCache` with a different API and builds the explorer's terrain mesh
(`tileXY`, `buildTerrainGeometry`). Overlap: `decodeTerrarium` is the same
one-line formula in both, and both name a class `TerrainCache`. Sharing that one
function isn't worth a cross-app import.

**Is the classic app worth keeping? (facts, not a decision)**

- It is reached only through the README link; `index.html` doesn't link to it.
- Last code change: `478f552`, 1 Dec 2026. Explorer work continued to 5 Dec.
- It owns `public/data/` (5.4 MB) and `public/textures/` (948 KB). The explorer
  uses neither (its textures come from `public/explorer/textures/`).
- It costs 5 test files, a second Vite input, one browser check section
  (`check-lazy-assets`) and the `classic.html` budget in `pages.test.js`.
- `src/classic/main.js` is 768 lines, over the ~300-line target (see open decisions).
- It is the only part that queries Overpass live (`overpass-api.de`).

Removing it would be a product decision for the owner; nothing was deleted.

Checked: `npm test` 194/194; build clean; every chunk the same size as Phase 2
(explorer 269,919 B, classic 265,825 B up front); `check-lazy-assets`,
`check-hmr`, `check-explorer`, `check-layer-layout` pass.

### Follow-up: `main.js` only wires

`init()` moved verbatim from `src/explorer/main.js` to `src/explorer/core/init.js`,
so `main.js` (25 lines) only creates the context, builds `systems` and starts.
The shaders test's PCF check now reads `core/init.js`, where the renderer is
configured. Checked: 194/194; build clean; explorer up front 269,919 → 269,920 B;
`check-explorer`, `check-hmr`, `check-lazy-assets`, `check-road` pass.

## Phase 4: scripts and tests

- `scripts/*.py` (6) → `scripts/data/`; `scripts/check-*-browser.mjs` (9) →
  `scripts/browser-checks/` (`git mv`, names unchanged).
- Paths that depended on the scripts' depth: `build-marine-data.py`
  `DEFAULT_PLACES` (`parents[1]` → `parents[2]`), `generate_textures.py` `OUT`
  (one more `.parent`), `check-hmr` repo root (one more `dirname`), the
  `../src`/`../public` URLs in `check-car-visibility` and `check-road`.
- Tests mirror `src/`: `tests/classic/` (6 files), `tests/explorer/<area>/`
  (24 files; `explorer-` prefix dropped, file placed by the module it mainly
  covers), `tests/scripts/data/` (the two tests that run the Python builders),
  `tests/pages.test.js` at the root. Every root-relative `'../'` literal got one
  `../` per extra level; two `path.dirname` chains got one more `dirname` per level.
- `npm test` is `node --test "tests/**/*.test.js"` (Node expands the glob, so it
  works the same under `sh` and Windows `cmd`; Node ≥ 21, CI uses 24).
- New `package.json` scripts: `check:<name>` for each browser check and
  `data:streets|roads|places|marine|scene|textures` for the builders (pass the
  builder's own arguments after `--`).
- Docs that give run commands follow the paths: README, `public/data/README.md`,
  `public/explorer/marine/README.md`, the usage line in `build-scene-data.py`.

Left unchanged on purpose (generated output): `build-road-index.py` writes
"Rerun scripts/build-road-index.py --help" into the road index README, and the
committed `public/explorer/roads/README.md` says the same. Changing the string
would change the builder's output, so both still name the old path.
(Since fixed at the owner's request; see "Bugs and oddities noticed, then fixed".)

Checked: `npm test` 194/194 (same count with the recursive glob; 0 skipped, so
the two Python-builder tests ran); build clean and byte-identical bundle sizes;
all browser checks run from `scripts/browser-checks/`: 8 pass,
`check-car-visibility` fails on its baseline assertion (202 !== 198), which
also shows its moved `../../src` import resolves. `build-road-index.py
--help` and `build-marine-data.py --help` run, and `DEFAULT_PLACES` and
`generate_textures.py`'s `OUT` resolve to existing folders. **Not checked:**
`build_street_tiles.py`, `build-place-index.py` and `build-scene-data.py` need
`pyosmium`, which isn't installed here; at baseline they fail the same way
(`No module named 'osmium'`). `generate_textures.py` needs Pillow/numpy and
was not run, so that it doesn't overwrite the committed textures.

## Phase 5: repository size

Written up in [`docs/repo-size.md`](docs/repo-size.md): largest paths (raw and
packed history), clone and checkout cost, options for the tiles (keep / generate
in CI / Release asset) and for `.agents/`+`.codex/` (keep / untrack / separate
repo), and whether a history rewrite is needed (not recommended at 11 MiB;
it would only shrink full clones). Nothing was untracked, moved or rewritten;
the tiles are untouched.

## Classic `main.js` split (owner decision: "split, add tests first")

`src/classic/main.js` was 768 lines, the only `src/` file over ~300. The owner
chose to split it after adding tests.

**Tests first.** The module couldn't be imported in Node (top-level `await`,
DOM work at load), so its helpers had no unit tests. The first commit
(`f9f8759`, strengthened in `105301a`) adds a characterisation check,
`scripts/browser-checks/check-classic-browser.mjs` (`npm run check:classic`).
It drives the unchanged page through 53 steps and compares each step's
observable state with `classic.golden.json`:

- `window.__world.state`: camera, target, zoom, heading, coverage, mode,
  buildings, draw calls
- DOM state: status, place text, panels and focus, pins with screen positions,
  popover, palette, legend, ARIA
- computed styles of five elements

External requests are intercepted. First they all fail (the offline live
path). Then OSM raster tiles, Terrarium DEM tiles and Overpass are answered
with fixtures the script generates, so the live tile, terrain, relief,
shadow-receiver and building code also runs. The golden was recorded from the
original code, and the check is deterministic (3 identical runs). Mutation
checks that it failed on:

- town frame factor `.60` → `.61`
- a dropped legend update
- dropped `mapCenter` updates
- a missing stylesheet import

**Split.** Same method as the explorer (scratchpad tools, not committed):

1. Three arrow helpers became function declarations (`setStatus`,
   `reportState`, `sampleGround`). `createBuildingBatches` now receives
   `(lat, lon) => sampleGround(ctx, lat, lon)`.
2. 378 references to 52 module-level bindings became `ctx.<name>`, and 26
   functions gained a leading `ctx` parameter.
3. The top-level setup statements became `createContext()`, with the same
   statements in the same order (`let x = v` → `ctx.x = v`). The listener
   block became `setupControls(ctx)`, the DEV hook `exposeDevState(ctx)`.
   `requestAnimationFrame(animate)` is now `requestAnimationFrame(() => animate(ctx))`.
   `new THREE.Clock()` now runs in `createContext` rather than after listener
   setup; the constructor has no side effects other than its deprecation warning.
4. Split by plan into `context.js` (148 lines), `navigation.js`,
   `terrain-tiles.js`, `ui-controls.js`, `appearance.js`, `place-markers.js`,
   `live-buildings.js`, `page-ui.js`, `loop.js` and `tile-math.js`.
   `main.js` is 14 lines and only wires.

The splitter dropped the side-effect `import './style.css'`, and the check at
that point didn't look at styles. It was found by reading the output, restored
as `main.js`'s last import (where it was), and the check now probes styles.
The explorer was not affected: `app.js` had no side-effect imports, and
`index.html` links its stylesheet.

Verified at each stage:

- The single-file ctx version passed all 53 steps before the split.
- The split version passes all 53 steps.
- All 53 per-step screenshots are byte-identical to the original's
  (headless Chromium, SwiftShader).
- `check-lazy-assets` and `check-hmr` pass.

New unit tests in `tests/classic/tile-math.test.js` (4) compare `lon2tile`/`lat2tile`
with `terrain.js`'s fractional tile functions for every destination, and
`inverseProject` with `projectLocal`. The other new modules can't be imported
in Node because `materials.js` reads `import.meta.env` at load. The PCF
regex in `tests/classic/shaders.test.js` now reads `context.js`, where the
renderer is configured.

Noticed, not changed: `tile2lon` and `tile2lat` were never called in the
original `main.js`; they remain, unexported, in `tile-math.js`.

Cost: classic up front 265,825 → 270,163 B (property names aren't minified).
`npm test` 198/198; build clean.

## Phase 6: README and final state

The README has a new "Project structure" section (layout, the `ctx`/`systems`
convention, the `npm` scripts and how to update the classic golden record).

### Baseline vs final (checked, 5 Dec 2026)

| | Baseline `2f97482` | Final |
| --- | ---: | ---: |
| `npm test` | 194/194 | 198/198 (4 new classic tile-math tests) |
| Build | clean, 434 modules | clean, 467 modules |
| Up-front JS, explorer | 260,255 B | 269,920 B (+9.7 kB) |
| Up-front JS, classic | 265,822 B | 270,163 B (+4.3 kB) |
| Explorer entry chunk | 71,796 B | 81,457 B |
| Classic entry chunk | 70,027 B | 74,364 B |
| Lazy chunks (`roads`, `scenery`, `marine-controls`, `WebGLRenderer`, `vector-tile`, `pbf`) | — | byte-identical sizes; still lazy (`pages.test.js` passes) |
| Largest `src/` file | `src/main.js` 768, `src/explorer/app.js` 820 lines | `src/explorer/scenery.js` 230 lines (unchanged) |
| Entry files | — | `src/explorer/main.js` 25 lines, `src/classic/main.js` 14 lines, wiring only |
| Browser checks | 8 of 9 pass; `check-car-visibility` 1 pass in 6 | 9 of 10 pass (incl. new `check-classic`); `check-car-visibility` 0 of 3, same assertion |
| Git history | — | `2f97482` is an ancestor of `HEAD`; no rewrite, no force-push |

After the bug fixes below (same day): all 10 browser checks pass, run together
in one shared Chrome; `check-car-visibility` 3 of 3.

Budgets untouched: 275,000 B per chunk, 625,000 B up front per page. The
growth is property names on `ctx` that a minifier can't shorten (gzip cost
about +1 kB per page, checked in Phase 1 for the explorer).

### Bugs and oddities noticed, then fixed (owner: "fix these bugs")

1. `check-car-visibility` failed most runs, at baseline too (1 pass in 6),
   with "Subset-view panning must retain the loaded street tiles" (202 !== 198)
   or "must not refill the tile cache" (28 !== 24). **Cause: the check, not the
   app.** It took its "before pan" snapshot 1.1 s after the camera arrived,
   while the 20 footprint tiles were still loading under SwiftShader (cache 24,
   then 28 four seconds later, with no new requests). After the pan the tile
   keys were a strict subset and no request was made, which is the behaviour
   the check wants. **Fix:** `__MU_TEST__()` exposes `streetPending` (a street
   request is in flight) and the check waits for it to clear before each
   snapshot. Assertions unchanged. Checked: passed 3 of 3 runs.
2. Browser checks run one after another in one Chrome were order-dependent.
   **Cause:** `check-explorer` and `check-scenery` attached to the first page in
   `/json/list`. `/json/close` only starts closing a tab, so straight after
   `check-car-visibility` the first page was its dying app tab; the WebSocket
   never opened and Node exited with code 13 (unsettled top-level await) and no
   message. Reproduced, then fixed: both checks now open their own tab like the
   other eight, close it at the end, and reject if the socket errors. Checked
   by running all ten checks in one shared Chrome.
3. `scripts/data/build_street_tiles.py`'s docstring said `python build_tiles.py`;
   it now names `scripts/data/build_street_tiles.py`.
4. `build-road-index.py` wrote "Rerun scripts/build-road-index.py" into the
   road README; the generator and `public/explorer/roads/README.md` now say
   `scripts/data/build-road-index.py` (nothing hashes the README).
5. Removed the never-called `tile2lon`/`tile2lat` from `src/classic/tile-math.js`.
6. `.codex/evals/*.md` name `src/explorer/app.js` and other pre-restructure
   paths. These are dated records of what was run and changed, so they are
   **not** rewritten; `.codex/evals/README.md` now says paths are as of the time
   and points here for the map.
7. The classic page used the deprecated `THREE.Clock`; it now uses
   `THREE.Timer` (`ctx.timer.update().getDelta()`). One difference: `Timer`'s
   first delta is the time since construction where `Clock`'s was 0; the loop
   already clamps to 0.05 s and the only consumer is the ocean animation.

### `/simplify` review (owner request, after the bug fixes)

Four reviewers (reuse, simplification, efficiency, altitude) went over
`2f97482...HEAD`. Applied:

- **Regression fixed:** the split made `tick` pass `ground:p=>groundY(ctx,p)`,
  a new function every frame, so weather's 80 ms redraw throttle (`ground !==
  lastGround`) never held in the wide view. `ctx.ground` is now created once.
  New test: the loop hands weather the same function each frame (fails on the
  old loop). Not measured in a browser.
- `systems` keeps only what tests replace; `trackDetail`, `updateScenery`,
  `softwareRender`, `showBuilding` and `setTerrainStatus` are imported directly.
- `inPolygon` moved to `core/geometry.js` (removes a vegetation/build-world
  import cycle); `textures` and `$('world')` set up inside `createContext`;
  `ctx.reducedMotion` used instead of two fresh media queries; `MIN_VIEW` and
  `materialFor` no longer exported.
- Classic: `FEATURED` instead of two copied town lists; `lon2tile`/`lat2tile`
  built on `terrain.js`; `app`/`ocean` are locals; dead `renderer = undefined`
  dropped.
- Tests use the real `fromGeo` and call `updateScenery`/`animateScenery`
  directly.
- Checks: `check-car-visibility` waits on one predicate (`roamKey` without
  `streetPending`); `check-explorer`/`check-scenery` close their tab in
  `finally` and fail loudly if the socket drops mid-run.

Skipped: `clamp` → `THREE.MathUtils.clamp` (would delete tests); converting the
closeup source-text test (owner chose to keep it in ctx form); deriving the
road README's path from `__file__` (changes generated output); the per-frame
`requestAnimationFrame` closure (negligible); a shared CDP module for the
checks (they are standalone by design).

Checked: `npm test` 199/199; build clean; up-front JS explorer 269,700 B,
classic 270,539 B; all ten browser checks pass in one shared Chrome.

### Not checked

- `build_street_tiles.py`, `build-place-index.py`, `build-scene-data.py`
  (need `pyosmium`, not installed; they fail the same way at baseline) and
  `generate_textures.py` (not run, to avoid overwriting committed textures).
- The test glob under Windows `cmd` (reasoned from how Node expands globs, not
  run) and on Node 24 as in CI (run on Node 22.23).
- The GitHub Pages deploy workflow.
- The classic live map against the real OSM, Terrarium and Overpass services
  (only blocked and fixture-served requests), real GPUs (SwiftShader only),
  and a real Mapbox token.

### Open decisions for the owner

1. Keep or retire the classic page (facts in Phase 3). Retiring it would also
   free `public/data/` and `public/textures/`.
2. Street tiles: keep, generate in CI, or ship as a Release asset
   (`docs/repo-size.md`).
3. `.agents/` and `.codex/`: keep tracked, untrack, or move to their own repository.
4. History rewrite: not recommended at 11 MiB (`docs/repo-size.md`).
5. Whether to open a pull request from `claude/eloquent-gauss-ywriql`.
