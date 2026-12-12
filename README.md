<p align="center">
  <img src="./.github/assets/mauritius-life-logo.webp" alt="Mauritius Life — Explore, Discover, Preserve" width="720">
</p>

# Mauritius Life — a little world to explore

Explore Mauritius in 3D, from a whole-island overview to individual mapped buildings. Point and scroll for smooth zoom, use WASD to travel, and drag to orbit. The four towns are shortcuts rather than travel boundaries.

Nearby roads and buildings load from bundled OpenStreetMap tiles, not a live Overpass query. Coverage varies; buildings are illustrated, and this is not panoramic street photography.

**Website:** [Explore Mauritius in 3D](https://VincentChuWaiChow.github.io/mauritius-3D-openworld/)
Local source changes are not live until separately deployed.

## Run locally

Requires Node.js 20.19+ or 22.12+, npm and a WebGL2-capable browser.

```bash
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Open the Vite URL, normally `http://localhost:5173/mauritius-3D-openworld/`.

For fixed Port Louis camera/settings captures before visual changes, see the
[Phase A visual-baseline guide](docs/port-louis-pilot.md). This development-only
fixture is not an upgraded renderer or a day/night lighting system.

### Hot reload during development

Keep `npm run dev` running and save files; no extra HMR package is needed.
CSS updates apply immediately without resetting the map. Edits to
`src/explorer/roads.js` hot-swap the search/picking helper and refresh open search
results while preserving the camera, renderer and selected road. Other scene
JavaScript and HTML changes trigger Vite's automatic full-page reload so old
WebGL render loops and event handlers cannot accumulate. Use the dev URL, not
`npm run preview` or the deployed website; neither provides HMR. Vite configuration
changes can restart the dev server.

To verify HMR, start a dedicated Chrome debugger on port 9239 and run
`node scripts/browser-checks/check-hmr-browser.mjs`. The check starts its own loopback Vite server
on port 5175, edits only a temporary source copy, blocks provider requests and
cleans up its server/tab/files. `CHROME_DEBUG_URL` and `HMR_TEST_PORT` override
those test defaults; the normal development server is not modified.

## Project structure

```text
index.html            explorer page (default)  -> src/explorer/main.js
classic.html          classic map              -> src/classic/main.js
map.html              flat island map          -> src/map/main.js
src/
  explorer/           the free-roam explorer
    main.js           entry: builds the context and the `systems` table, starts the app
    core/             context, start-up (init), frame loop, geometry and projection helpers
    camera/           zoom, depth fitting, framing poses, region changes, building focus
    world/            scene building, primitives, terrain, vegetation, landmarks, marine
    roads/            street layout, road ribbons, road data, hover and selection
    traffic/          simulated cars and the optional Mapbox traffic overlay
    streaming/        street-tile streaming and the tile store
    render/           Canvas 2D fallback renderer
    ui/               DOM helpers, labels, search, weather, building panel, input
    data/routes/      bundled simulated-car routes
    roads.js, scenery.js, marine-controls.js   lazily loaded chunks
  classic/            the classic map (flat: context, navigation, terrain-tiles, …)
  map/                the flat island map
    main.js           entry: page, controls, labels, painted-layer loading
    build-map.js      pure geometry: bounds, framing, zoom, town labels and their placement
    projection.js     toMap: the explorer's projection, north up
    painted-textures.js   painted-layer alpha map and tileable sea (no three.js)
    painted-worker.js     Web Worker that makes those textures off the main thread
  shared/             code all three pages use (the WebGL renderer loader)
tests/                mirrors src/: tests/explorer/<area>/, tests/classic/, tests/map/,
                      tests/scripts/data/ (data builders and helpers);
                      pages.test.js checks the build
scripts/
  data/               data builders (Python: street tiles, road/place indexes, marine,
                      scene snapshots, textures) and verify-live-osm.mjs, which checks the
                      bundled data against live OpenStreetMap
  browser-checks/     CDP browser checks (check-*-browser.mjs) and the classic golden record
public/               runtime data and textures
  explorer/           island land and places (also read by map.html), terrain mesh,
                      street tiles, road index, marine layer, textures
  data/               town snapshots and coastline, with provenance (README.md)
  textures/           classic-view texture atlases and the material reference sheet
  map/                the painted island illustration
docs/                 repository notes: repo-size.md, map/ (how the painted map was made)
.github/              Pages deploy workflow and README assets
.claude/skills/       the verify skill: how to build, serve and drive the pages
.agents/skills/       third-party agent skills (Three.js); see docs/repo-size.md
.codex/evals/         records of earlier agent tasks
REFACTOR_NOTES.md     baseline and per-phase checks for the structure refactor
PHOTO_REFERENCES.md   the material study behind the procedural textures
```

Both apps keep their shared state on one `ctx` object, built by
`createContext()` (`src/explorer/core/context.js`, `src/classic/context.js`),
and every module function takes `ctx` first. In the explorer, the frame loop,
street streaming and map taps receive their collaborators in a `systems` table
built in `main.js`, so tests can observe or replace them.

| Command | What it does |
| --- | --- |
| `npm test` | all unit tests (`tests/**/*.test.js`) |
| `npm run check:<name>` | one browser check, e.g. `check:explorer`, `check:classic`; most need a Chrome debugger and a running preview (see each script's header) |
| `npm run data:<name> -- <args>` | a Python data builder: `streets`, `roads`, `places`, `marine`, `scene`, `textures` |
| `npm run data:hotspots` | rebuilds `public/explorer/hotspots/index.json` from `scripts/data/hotspots-source.json` (see [docs/hotspots.md](./docs/hotspots.md)) |
| `npm run data:verify-live -- [Overpass URL]` | checks the bundled map data against live OpenStreetMap (default endpoint: overpass-api.de); needs the network (see [docs/map/README.md](./docs/map/README.md)) |

`check:classic` compares 53 steps of the classic page with
`scripts/browser-checks/classic.golden.json`; after an intended change to that
page, rerun it with `-- --update` and review the diff.

## Elevation

With **Real DEM terrain (online)** enabled, the overview and street views share a
coarse OSM-clipped terrain mesh. Road ribbons are split at terrain triangle
boundaries and lifted above that same surface; building foundations use its
heights. A bounded z10 Mapzen DEM request loads on demand and is reused while
navigating. Where an isolated coastal peak sits beside a deep pit in otherwise
low terrain, nearby samples replace the suspect height before interpolation.
Failed requests fall back to flat terrain and can be retried by
toggling the checkbox. Terrain detail is currently fixed, not a high-resolution
streaming terrain system; buildings and streets stream independently.

## Free-roam explorer

The default entry uses `src/explorer/` and `public/explorer/`. To regenerate the street tiles from a Mauritius OSM extract with pyosmium installed, run `python scripts/data/build_street_tiles.py mauritius.osm.pbf public/explorer/tiles` into an empty output directory. The index records attribution and the input checksum. For a browser interaction check against the production preview, run `node scripts/browser-checks/check-explorer-browser.mjs` with a dedicated headless Chrome debugger on port 9238.

Street geometry reuses the currently rendered tile footprint while the viewport
stays inside it at the same detail level; it does not accumulate visited meshes.
New coverage replaces that footprint, with at most four tile reads per request and
48 decoded tiles cached. Terrain, style and height changes still rebuild the scene.
Camera matrices refresh before screen-space overlays. Weather follows view changes
on the next rendered frame while stationary animation retains its 80 ms cadence;
reduced motion freezes the particles, not their map alignment.

Decorative cars and waterfall highlights use a capped foreground clock, so hidden
tabs do not make them jump ahead. Live reduced-motion changes pause their movement.
The directional shadow rig follows the exploration focus and fits its depth range
without enlarging its shadow texture. Failed surface textures fall back to the
existing material colors and retry on the next scene rebuild; successful textures
remain shared.

Decorative trees require clearance for their entire canopy from loaded building
footprints and road casings, not just their trunks. Streets keep their nominal
illustrated width: only the actual building-footprint overlap is cut from their
surface, rather than pinching both edges toward a nearby wall. Source roads and
buildings are not moved. Paths and cycleways use narrower illustrated widths. The
OSM coordinates are unchanged. Bundled roads lack bridge/tunnel/layer metadata, so
this ground-surface layout does not establish which real crossings are elevated.

## Island map

[map.html](./map.html) redraws the bundled OpenStreetMap data with Three.js under
an orthographic camera: the land rings from `mauritius-osm.json`, its trunk,
primary and secondary roads, and the cities and towns from `places.json`. Drag to
pan; scroll zooms about the cursor. It uses the explorer's projection, north up.

**Painted style** swaps the vector layers for a watercolour illustration made with
Higgsfield (Seedream 5.5) from a render of this same frame. Its coastline matches
the OSM land closely (IoU 0.995 at 1152×1536); its hills, colours and reef halo are
**invented**, not elevation or bathymetry. How it was made, how it was checked and
how to redo it: [docs/map/README.md](./docs/map/README.md).

## Classic explorer

The previous map remains available at [classic.html](./classic.html). The controls and implementation notes below describe that version.

Featured scenes need access to this app’s own assets, not third-party APIs. They are **not** an installed offline/PWA experience. Other locations require the public map, elevation and building services.

## Explore

- **Drag / one-finger swipe:** move across the town. Arrow keys move the focused map.
- **Right-drag / two-finger rotate:** orbit. Scroll / pinch or +/−: zoom.
- **Whole island:** north-up overview with four labelled town pins. Pick a pin or use the destination dock to travel.
- **Zoom out button:** returns a close-up to the island when the local zoom limit is reached.
- **Reset:** restores the location’s framing and clears drag inertia.
- **Layers:** additional destinations, colour palettes, building height, textures, shadows, places and PNG capture. Mountain relief applies only to live-terrain views.

Town panning is bounded to the available scene; this is not a continuously streamed full-island game world. Public-service failures have a visible retry action. Featured scenes remain independent of those services.

## Data and accuracy

The bundled extracts were built from the **2026-11-15T21:22:28Z** Geofabrik Mauritius snapshot:
[dataset provenance and ODbL licence](public/data/README.md).

- Building footprints, road centre lines and shoreline are real OSM data, not random substitute buildings. Multipolygon building relations are not represented.
- Featured scenes deliberately use **flat illustrated terrain**. Building heights without explicit tags, widths of roads, colours, windows and decorative trees inside mapped parks are illustrative. Data can be outdated; not for navigation or surveying.
- Live views use up to 25 visible OSM raster tiles and public Mapzen Terrarium DEM data (z10 overview/z12 detail). Raster classification includes embedded labels and is approximate. No raster tiles are bundled or bulk-prefetched.
- Live buildings use a deadline-bounded Overpass request. Missing, rate-limited or stalled services are reported without claiming the scene is complete.
- Procedural texture PNGs are not photographs. See [the material study](PHOTO_REFERENCES.md).
- Tourist hotspots: 19 places named by the tourism ministry, UNESCO or other sources show a credited Wikimedia Commons photo or an AI 3D CGI render of it (**Layers & Style › Tourist hotspot pictures**). Each has its location checked against Wikidata: 15 verified, 2 need review, 2 single-source. The renders are labelled illustrations and do not change the 3D map. See [docs/hotspots.md](docs/hotspots.md).

## Implementation

| File | Responsibility |
|---|---|
| `src/classic/main.js` | Entry: builds the context, wires the controls, opens the first place |
| `src/classic/context.js` | Shared state, renderer, camera, lights, scene groups, tile and building materials |
| `src/classic/navigation.js`, `src/classic/tile-math.js` | Opening places (bundled or live), camera framing and limits; tile maths |
| `src/classic/terrain-tiles.js`, `src/classic/live-buildings.js` | Live raster tiles on DEM terrain; live Overpass buildings |
| `src/classic/appearance.js`, `src/classic/place-markers.js` | Palettes, shadows, texture atlases; town and building pins |
| `src/classic/ui-controls.js`, `src/classic/page-ui.js`, `src/classic/loop.js` | Control listeners; status and panels; animation loop |
| `src/classic/vector-scene.js` | Label-free coastline, roads, parks, instanced trees, coverage bounds and disposal |
| `src/classic/data-source.js` | Deadline/cancellation-safe JSON requests and OSM validation |
| `src/classic/experience.js`, `src/classic/style.css` | Mauritius Life UI and responsive layouts |
| `src/classic/buildings.js`, `src/classic/materials.js` | Footprint extrusion, batched geometry and illustrated facades |
| `src/classic/terrain.js`, `src/classic/map-shaders.js` | Live DEM sampling and raster/sea shaders |
| `src/classic/palettes.js` | Semantic colour and lighting presets |
| `public/data/` | Four bounded town snapshots and main-island coastline, with provenance |
| `scripts/data/build-scene-data.py` | Build-only snapshot extraction from a supplied PBF; requires pyosmium |

The snapshot script makes no network requests. It joins coastline segments by OSM node ID and fails rather than bridging an incomplete coast. It does not install tools or publish data. The web app has no new runtime dependency.

## Verification

`npm test` covers data timeouts, cancellation and validation, concurrent DEM loading, snapshot integrity, geometry/disposal, palette contracts and GitHub Pages asset paths. `npm run build` creates `dist/`.

### Build chunks and on-demand assets

The lockfile uses Vite 8.3.8; CI runs Node 24. Both HTML entries share separate
Three.js core, renderer and controls chunks. Rendering still needs these chunks
at startup. Scenery loads on approach, while traffic decoding loads only after
an enabled overlay receives non-empty data. Without a token, the production
build removes the unused traffic feature.

Place search fetches its index on focus or typing, with cached results and retry
after failure. Explorer PNGs are cached by material demand (the initial Port Louis
view currently uses all ten). Classic-view texture atlases load only when
**Surface texture** rises above 0%. Public map data and PNGs retain their names;
they are fetched on demand, not converted into JavaScript chunks.

Production tests inspect the emitted manifest: optional code must stay outside
the eager dependency graph, each JS chunk is limited to 275 kB, and combined eager
JS per entry is guarded at 625 kB so splitting cannot conceal bundle growth.
With a local production preview and Chrome debugger running, use
`APP_URL=<preview URL> CHROME_DEBUG_URL=<debugger URL> node scripts/browser-checks/check-lazy-assets-browser.mjs`
to check network demand, search retry/Escape behavior and classic atlas loading.
It blocks external fetches and does not measure native-device performance.

Browser evidence for this recovery is under `.workflow/ultracode/world-recovery/` (local workflow artifacts, not application assets). It exercises real bundled data with external services blocked. Software WebGL checks do not prove native-GPU frame rate or mobile-device performance; visual approval remains a human check.

## Publication

`vite.config.js` keeps the `/mauritius-3D-openworld/` base for application, texture and snapshot URLs. The existing GitHub Actions workflow tests/builds/publishes `dist/` on pushes to `master` or manual dispatch. No server or API keys are required. Commit, push and deployment are separate actions, not part of local verification.

## Attribution

- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright); bundled data is [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), extracted via [Geofabrik](https://download.geofabrik.de/africa/mauritius.html).
- Live standard tiles follow the [OSMF tile policy](https://operations.osmfoundation.org/policies/tiles/).
- Live elevation: [Mapzen terrain via AWS Open Data](https://registry.opendata.aws/terrain-tiles/).
- Application code: MIT. Material PNGs are original procedural textures.
- Hotspot photos: Wikimedia Commons, each under its own licence (CC0, public domain, CC BY, CC BY-SA or FAL), credited in the app and in `public/explorer/hotspots/index.json`. The AI CGI renders made from them carry the same licence as their photo.

### Chamarel scenery (illustrative)

Search **7 colors**, **Seven Coloured Earth**, or **Chamarel Waterfall** for
original procedural 3D scenery. Searching **Chamarel** still selects the village;
choose the named attraction from the results instead. Dunes, cliffs, basin and
broadleaf forest are artistic reconstructions, not photogrammetry or surveyed
geology. The waterfall is raised illustrative relief above the shared terrain,
not a DEM excavation. Locations use OSM way 133131985 and node 248643391 from the
local extract. Reference: https://chamarel7colouredearth.com/experiences/geopark/.
No Google imagery is embedded or used as textures.

The scenery generator is a separate lazy-loaded bundle. Only nearby detail views
construct meshes (about 4,000–5,300 triangles per site); leaving the area or returning
to island view disposes their GPU geometry/materials. **Trees & parks** also hides
scenery. WebGL animates small waterfall highlights; software rendering and reduced
motion retain static water. Native-device frame rate and long-session memory have
not been benchmarked.

### More landmark scenery

| Search | Scenery | Verified OSM anchor | Reference |
|---|---|---|---|
| **Le Morne Brabant** | Asymmetric basalt massif and wooded shoulders | Peak `n828423453`, 57.3213024, -20.4540752 | [UNESCO](https://whc.unesco.org/en/list/1259/) |
| **Trou aux Cerfs** / **Curepipe volcano** | Forested bowl and low central floor; no lava | Volcano `n1891384067`, 57.5114969, -20.3179077 | [Curepipe Municipality](https://www.municipal-curepipe.org/management-of-parks-gardens-and-green-spaces/) |
| **Ganga Talao** / **Grand Bassin** | Level lake, wooded banks and decorative steps/pavilion | Outer-polygon centroid of lake `r1789151`, 57.4921158, -20.4181020 | [Mauritius Telecom tourism](https://www.myt.mu/tourist-tour/explore-info/grand-bassin-ganga-talao) |

Anchors come from the local OSM extract, not from the model shapes. These are
original illustrative scenes, not survey-accurate footprints, geology, temples or
statues. Mountain relief starts at the surrounding foothill datum and takes the
higher of model relief and existing ground, avoiding double-added summit height.
The crater and lake sit on level raised foundations with ground-connected skirts;
they do **not** excavate or replace the DEM. Existing mapped buildings/roads remain.

Each new model has fewer than 6,000 triangles. Nearby scenery can remain visible
when street tiles fall back to the overview terrain; whole-island zoom unloads it.
Search **Le Morne Brabant**, not just **Le Morne** (which retains the village result).

Checks: `npm test`, `npm run build`, and `scripts/browser-checks/check-scenery-browser.mjs` against
a local preview with `APP_URL` and `CHROME_DEBUG_URL`. The browser check covers all
five landmarks, search aliases, distant-scene removal, bounded tile cache, the
Trees & parks toggle, flat fallback, and whole-island cleanup. It writes inspection
screenshots to `/tmp/mu-<osm-id>.png`. This is not a native-GPU performance benchmark.

## Reefs, lagoons and illustrative waves

Enable **Layers & Style → Reefs & lagoons** for the mapped marine layer. It contains
29 reef features (11 tagged as coral in OSM) and 10 lagoons from a dated, attributed
OSM snapshot. Coverage is partial; untyped reefs are not presented as verified
coral habitat. Search **coral reef**, **reef**, **Blue Bay Riff**, **Paquet Bay** or
**lagoon** to frame a mapped feature and open its original OSM source link.

Marine code/data load only on layer or search intent. Wave animation is stylised,
not live ocean conditions, navigation advice or a surf forecast. **Pause waves**
freezes the crests; reduced-motion and software-renderer views stay static. The
existing foreground frame loop is reused, with stable buffers and no new textures
or reflection passes. Turning the layer off disposes its scene resources.

See [marine provenance and offline rebuild](public/explorer/marine/README.md) for
the source query, license, known geometry warning and exact retained boundaries.

## Road discovery in the main explorer

Search a road name and nearby town, for example **Royal Road Pointe aux Piments**.
Results show approximate locality; choose a result when names repeat. Same-name
components within the same locality also show coordinates and an OSM way ID.
Selection frames the mapped component with a steady two-tone outline, one on-road
arrow and a source link. Clear it with **Clear selected road**, Escape, a new
place search or **Whole island**. Theme, terrain and streamed-tile rebuilds retain
the selected identity. Mobile framing keeps the arrow below the search rail.

In street view, hover an unobscured named road for one transient name/locality
label. Dragging or leaving the map dismisses it. Touch users can tap a road or
select search results; keyboard users can use Arrow Down/Up and Enter in results.
Buildings retain picking priority. Reduced motion uses static selection without
camera animation. This adds no permanent road-name labels or bloom dependency.

The attributed [road index](public/explorer/roads/README.md) contains **6,504
component records from 9,334 matched named ways**. Names come from OSM tags dated
2026-11-23, joined by way ID to the existing geometry snapshot. Original street,
building and terrain files are unchanged. “Near” is an approximate nearest mapped
city/town/village, not an official address. The 33,219 ways absent from the tag
join are omitted, not proven unnamed; coverage is incomplete. Shared-coordinate
components are not proof of network connectivity. Bridge-deck heights are not
reconstructed.

The helper chunk and 1.74 MB name index load only on search/map interaction.
Selected geometry loads from one of 32 buckets (largest about 91 kB); at most four
buckets are retained. The existing decoded street-tile cache remains capped at
48. Run `npm test`, `npm run build`, then
`node scripts/browser-checks/check-road-browser.mjs` against a production preview on port 4173
and dedicated Chrome debugger on port 9238. `APP_URL`, `CHROME_DEBUG_URL` and
`ROAD_SCREENSHOT_PREFIX` override those defaults. The browser check blocks
external provider fetches; native-device performance and live DEM/traffic
accuracy are not established by it.

## Simulated cars

**Layers & Style → Simulated cars** runs locally. With street detail loaded,
some cars follow bundled OpenStreetMap driving routes calculated by
[FOSSGIS OSRM](https://routing.openstreetmap.de/about.html):

| Area | Route snapshot |
| --- | ---: |
| Port Louis | [3.06 km](src/explorer/data/routes/port-louis-route.json) |
| Grand Baie | [643 m](src/explorer/data/routes/grand-baie-route.json) |
| Mahébourg | [413 m](src/explorer/data/routes/mahebourg-route.json) |
| Tamarin | [751 m](src/explorer/data/routes/tamarin-route.json) |

Routed cars appear only on loaded street tiles. Areas without a bundled route
retain the original local simulation. The routes and estimated travel times
are illustrative, not live speeds or congestion. No API key or visitor request
to the routing service is needed. Each snapshot records its source, date and
checksum. Data © OpenStreetMap contributors, ODbL.
[Fix the map](https://www.openstreetmap.org/fixthemap).

## Optional live traffic overlay in the main explorer

Open **Layers & Style → Mapbox public token**, paste your public `pk.` token and
select **Apply & refresh**. Then enable **Mapbox traffic · centre tile**. Replacing
or reapplying a token refreshes an already-enabled traffic layer in place: no page
reload, rebuild or Vite restart. Typing alone does not send requests. **Clear**
removes the token for this page and turns traffic off, including pending requests.
Secret `sk.` tokens are rejected; format screening does not prove provider access.

The entered token is masked and held only in page memory, not application storage,
page URLs or server configuration. A full page reload discards the override.
Optional `VITE_MAPBOX_PUBLIC_TOKEN=pk.…` in ignored `.env.local` (or the GitHub
Actions repository variable before building Pages) remains the build-time default;
changing that environment value still requires a restart/rebuild. Never use a
secret token in a `VITE_` variable, which is bundled for the browser.

Use a [URL-restricted public token](https://docs.mapbox.com/accounts/guides/tokens/#url-restrictions)
and allow the exact testing origin, including localhost when testing locally.
Tokens go directly from the browser to Mapbox. Traffic availability, account
entitlement and usage limits remain account-specific; check the account before
enabling the overlay publicly. No token or real traffic sample is bundled.

Open **Layers & Style → Mapbox traffic · centre tile** in street view. The overlay requests the zoom-14 vector tile beneath the camera target and refreshes it every eight minutes while stationary. Panning across a tile boundary makes an additional request. The timestamp records retrieval. Empty tiles and access errors are shown separately. After an error, the next automatic attempt follows the same interval; toggle off and on to retry sooner. Colour describes provider-reported congestion; simulated cars remain illustrative and independent. No provider credential or Mauritius traffic sample is bundled.

Validate coverage with a real token in Port Louis, at Phoenix and on a quieter road. Record non-empty directional features, tile coordinates and fetch times in peak and off-peak periods before advertising local coverage. Inspect opposing carriageways and grade-separated junctions; the overlay uses ground-level ribbons, omits tunnels and does not reconstruct bridge-deck heights.

Offline browser regression: run Vite or a production preview, then run
`APP_URL=<local URL> CHROME_DEBUG_URL=<local Chrome debugger URL> EXPECT_TRAFFIC_TOKEN=0 node scripts/browser-checks/check-traffic-browser.mjs`
for a build without a default token. Omit `EXPECT_TRAFFIC_TOKEN=0` for a
`VITE_MAPBOX_PUBLIC_TOKEN=pk.fixture` build. Both modes exercise runtime token
application, replacement, clearing and the traffic lifecycle with fixture tokens.
The checker mocks provider responses and blocks external requests. It does not
verify live coverage, account entitlement or native GPU performance.

### Regional weather simulation

Open **Layers & Style → Regional weather simulation**. The explorer fetches seven
main-island locations from the [Open-Meteo Forecast API](https://open-meteo.com/en/docs)
on demand, then refreshes every 15 minutes while enabled and visible. Overview
effects are projected onto the map at each sample. Street views use the nearest
available sample. Clouds and wind-driven rain are artistic. The status gives the
model time in Mauritius and the precipitation accumulation interval. Samples older
than one hour expire. The software renderer also supports the overlay.

No API key is required for the public non-commercial endpoint. Review
[usage limits and commercial licensing](https://open-meteo.com/en/pricing) before
deployment. Weather data © Open-Meteo, CC BY 4.0, visualized with simulated effects.
