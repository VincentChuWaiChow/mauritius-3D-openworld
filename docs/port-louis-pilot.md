# Port Louis visual baseline — Phase A

Phase A established a repeatable baseline. Phase B now retains richer geometry
and mapped public spaces in six pilot tiles, while keeping the same renderer and
the original v1 tiles as fallback. There is no new night-lighting system or
island-wide renderer/data migration.

## Phase B pilot data and geometry

The [pilot source register](../public/explorer/pilot/port-louis/README.md) records
the immutable bounded OSM response, actual timestamp, checksum, query, licence
and offline rebuild command. Six owner tiles activate **1,043 building records,
9 mapped public-space polygons and 470 road fragments**. All original 5,549 tile
files remain available. The mixed manifest records 63,728 unique building IDs and
no duplicate IDs; outlines and their resolved parts remain separately traceable.

The renderer handles Polygon/MultiPolygon courtyards, concave footprints, inner
walls, minimum-height offsets, simple tagged gables and explicit flat
approximations for unsupported roofs. Roads and tree clearance respect courtyard
voids. Park surfaces are draped to the shared terrain below road/casing surfaces;
their small drawing offsets are illustrative, not surveyed pavement elevations.
Selection handles exterior and courtyard walls consistently. The building panel
separates mapped heights, levels-derived estimates, representative defaults,
source dates and uncertain parent relationships.

One source conflict is retained and disclosed: Rainbow Bridge's total level
count is lower than its minimum level. The minimum offset is not applied;
vertical placement remains explicitly representative. No source value is edited
to invent a bridge clearance. Three source parts have unresolved parents, and
resolved links do not establish complete outline coverage. This milestone does
not independently verify heights, facade colours, complex roof planes or road
bridge/tunnel elevations. Unknown heights still use labelled fallback values.

Pilot reads validate v2 geometry before caching. An unavailable/invalid pilot
tile falls back explicitly to its unchanged v1 file; aborts do not start fallback
reads. Acceptance captures require **zero** pilot fallback and retain geometry
warnings rather than treating a degraded scene as a successful updated pilot.

## Fixed inputs

[`port-louis.json`](../tests/fixtures/visual-quality/port-louis.json) records the
source revision, WGS84 pilot bounds, four explicit camera poses and fixed scene
settings. The pilot targets the harbour/central-market district, roughly 1 km
across. Bounds constrain camera targets, **not a geometry clipping rectangle**;
the viewport and padded street tiles can contain buildings outside those bounds.
Actual loaded tile IDs and data hashes are recorded for every capture run.

| Pose | Purpose |
|---|---|
| `district` | Building massing, roads and harbour context |
| `postal-museum` | Fixed close-up near OSM way 306395387 |
| `waterfront` | Fixed frontage/public-space view near way 42441518 |
| `top-down` | Supplementary alignment view |

Heights stay at 1×. Terrain is explicitly flat, not surveyed elevation. Weather,
live traffic, marine layers, simulated cars and labels are disabled; reduced
motion freezes the scene clock at zero. The usual building/road/nature layers
remain enabled. `little` and `dusk` use the **existing daylight lights** with
different palettes. Dusk is not a coordinated dusk/night-lighting implementation;
`night` is deliberately rejected rather than producing misleading evidence.

The original Phase A inventory at the pinned source revision contains 63,724 building
records, 3,665 with usable positive height or level values, 60,059 using fallback
height, and zero streamed park polygons. Those are the preserved v1 assets, not
the new mixed active inventory described above. Mapped levels converted to height are
estimates; neither those nor mapped heights automatically mean surveyed values.

## Run the capture check

Use Node 24 and existing dependencies. Start the development server in this
repository:

```bash
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

In another terminal start a **dedicated** Chromium-compatible browser/profile
with loopback debugging. Substitute your installed executable if needed:

```bash
google-chrome --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9238 \
  --user-data-dir=/tmp/mauritius-visual-baseline about:blank
```

Then run:

```bash
APP_URL=http://127.0.0.1:5173/mauritius-3D-openworld/ \
CHROME_DEBUG_URL=http://127.0.0.1:9238 \
node scripts/browser-checks/check-visual-fixture-browser.mjs
```

The check owns/closes its tab, emulates a desktop 1440×900 viewport at DPR 1,
blocks HTTP(S) requests outside the app origin, and captures each pose in both
palettes. It confirms the normal dev page has no fixture API, then opens the
opt-in `?visual-fixture=1` page. Camera targets are not selected automatically
from whichever building happens to load first.

The run ends by restoring the first pose and requiring the same camera/light
state, tile coverage, building count and **identical PNG bytes** on that browser.
Unit/build tests additionally reject malformed input and verify the fixture API
and module do not ship in production assets. Production preview is therefore not
a capture endpoint; use it for the existing functional checks instead.

## Evidence and failure behavior

Outputs go to a unique ignored directory under
`.workflow/ultracode/port-louis-pilot/captures/`. `SCREENSHOT_DIR` can select a
different new directory; an existing directory is refused, so baselines cannot
be silently overwritten. Each run writes screenshots and `report.json` with:

- Source commit, relevant worktree status, explorer/shared-renderer source hashes,
  and verification that the dev server's raw source matches this checkout.
- Fixture hash, hashes of actual browser-received local asset responses (including
  textures), and verification of bundled visual-asset bytes against this checkout.
- Browser, actual WebGL renderer string (or Canvas2D), viewport and DPR.
- Exact camera/projection/light state, ready coverage, visible building count,
  cache size and available draw/resource counters for each capture.
- Blocked provider requests, runtime errors and local HTTP failures.

Chrome's automatic `/favicon.ico` 404 is retained as an explicit warning. Other
local scene asset HTTP or network failures remain fatal. Intentional cancelled
tile reads are retained separately; every captured tile still needs a verified
successful response. There are no automatic retries. Each
readiness wait is limited to 90 seconds, the whole capture loop to ten minutes,
and CDP commands to ten seconds. Failure exits nonzero and retains its partial
report. Close the dedicated browser/server with Ctrl+C; after resolving the
cause, rerun to a **new** evidence directory.
An interrupted process can leave a partial directory/report or tab; close the
dedicated browser and use a new output directory rather than treating a stale
`running` report as evidence that a process is still alive.

Inspect the pictures; a passing check proves controlled capture/replay, not that
the scene is attractive, accurate or improved. A headless browser/SwiftShader
run is not native-GPU or physical-mobile performance evidence. Resource counts
are not byte-accurate GPU memory measurements. This static fixture does not
certify FPS targets or long-route memory stability.

## Engine decision and next gates

Provisionally keep the current app. The pinned Living Boston reference expects
different packed mesh attributes, binary tile families, city-centred metre units
and perspective-dependent effects. It is not a drop-in material/renderer.
Source inspection alone does not establish a visual or performance winner.

Before migration or visual acceptance, render equivalent geometry and matched
camera/settings through both candidates; separately evaluate data enrichment.
Preserve footprint identity, holes/parts, source provenance, streaming bounds,
cancellation, disposal, terrain/road alignment and fallback/reduced-motion behavior.
The same district still needs real day/dusk/night illumination, public-space
data, geographic review and measured performance on named devices.

Copied upstream code must retain its MIT notices; dataset/provider terms are
separate. No upstream code, baked city, imagery or live-feed credentials are
imported by this phase.

## Impeccable interaction refinement (11 December 2026)

The existing renderer, pastel identity and map assets are retained. The refinement
adds a labelled selected-place point, search dismissal/recovery, a bounded
**Buildings in view** keyboard selector, map-focus-only shortcuts, topmost-first
Escape handling, appearance-first settings, a compact phone sheet, task-first
help and mixed-vintage source disclosure. Exact mesh-triangle ownership fixes
decorative-surface picking without expanding footprints into courtyards. Empty
polygon components fail before tile caching or completed-scene disposal.

### Verification

| Check | Result |
|---|---|
| `npm test` | PASS: 283 tests, no failures/skips |
| `npm run build` | PASS; production fixture/chunk guards remain enforced |
| `node scripts/browser-checks/check-impeccable-browser.mjs` | PASS: real keyboard selection, focus/held-key cleanup, layered Escape including search focus, place locator and query-clear recovery; 1440x900,390x844,320x568,960x540 |
| `node scripts/browser-checks/check-layer-layout-browser.mjs` | PASS: nine viewports, all nine layer bindings, native disclosures, targets, focus, scrolling, provider controls and status wrapping |
| Native Impeccable `shot` | Desktop/phone captures inspected; source identity preserved |
| `graphify update .` | PASS: local AST navigation refreshed; not correctness evidence |

Both browser scripts expect a dedicated local Chrome DevTools endpoint and a
production preview. Set `CHROME_DEBUG_URL`, `APP_URL` and `SCREENSHOT_DIR`; the
checks block external providers. The Impeccable grader defaults to ports9240/4183.
The layer-layout grader also exercises the software-canvas fallback. An initial
grader failure was an incomplete CDP Enter event, not a product failure; the
grader now sends text-bearing Enter and checks native disclosure activation.

**Visual acceptance remains open:** headless WebGL captures consistently show a
blue canvas patch above the mobile settings sheet. The software-canvas capture
is correct; neither DOM layering changes nor continuous redraw resolved the
headless patch. A normal-window comparison could not run because Chrome crashed
on missing GNOME antialiasing settings. No speculative renderer workaround or
system configuration change was made. Verify this view on a normal GPU browser
before approving mobile visual acceptance. Physical-device, screen-reader and
native-GPU performance certification are also unverified. The baseline critique
score is not an after-fix score, and its backlog remains open.

Source ownership: geometry/streaming tests; core keyboard and UI interaction;
visible-building selector; search/labels, HTML/CSS and help/provenance; browser
and production-page regression guards. Three disjoint workers implemented the
changes; a separate configured `gpt-6.1-sol`/high code reviewer identified the
local-search Escape integration gap, which received a combined propagation
regression. Effective worker/reviewer model isolation was not runtime-attested.
