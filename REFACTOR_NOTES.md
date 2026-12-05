# Refactor notes: behaviour-preserving restructure

Branch: `refactor/structure`, cut from `2f97482` (5 Dec 2026). Nothing on this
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
