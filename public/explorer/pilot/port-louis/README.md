# Port Louis pilot: street schema v2

Source: OpenStreetMap contributors, retrieved from
https://overpass-api.de/api/interpreter using the exact `query.overpass`.
Provider data timestamp: **2026-12-10T06:22:01Z**.
Immutable response: `source-overpass.json`, SHA-256
`b920f6b4252b37149718a603446a690e6c3bf017d6faf714034aef41ab8381e8`.

OSM data and these derived tiles are **ODbL-1.0**, not covered by the application's
MIT code licence. Attribution: © OpenStreetMap contributors.
See https://www.openstreetmap.org/copyright for the data licence and attribution.

## Scope

The acquisition bbox is 57.49–57.515 longitude, -20.17–-20.15 latitude. The
snapshot includes full returned way/member geometries, including their extensions
outside the query rectangle. This is a bounded source snapshot, not a whole-island
rebuild or a survey.

Only owner tiles `99_167`, `99_168`, `100_167`, `100_168`, `101_167`, `101_168`
are activated through `../../tiles/index.json` overrides. They contain **1,043
building records, 9 mapped park/garden/public-space polygons and 470 road
fragments**. The original 5,549 v1 tile files remain unchanged and provide fallback.
The global manifest's original `counts` describe the original extract;
`effectiveCounts` describes the mixed active dataset. Runtime deduplicates source
identities and omits outlines when resolved parts are loaded.

The complete normalized acquisition contains 3,506 building records, 17 park
polygons and 1,021 road ways across 36 owner tiles. Snapshot diagnostics include
two unsupported point features, three suppressed duplicate outer ways and three
parts with unresolved parents. No invalid polygon was repaired or quarantined.
Part linkage (mapped or inferred containment) **does not prove complete outline
coverage**. Nested polygon relations remain unsupported and fail validation.

Known vertical-tag conflict: Rainbow Bridge, way 1010471009, has one total level
but minimum level three. OSM's definition requires the total level count to
include skipped levels. The observations remain unchanged. The viewer retains
the levels-derived total-height estimate but does not apply the contradictory
minimum; its ground-relative placement is explicitly representative, surfaced in
the building panel and capture report. This is not a corrected or surveyed bridge
clearance, and it does not disable the other features in the tile.
Reference: https://wiki.openstreetmap.org/wiki/Key:building:min_level.

## Reproduce offline

From the repository root, choose a new output directory:

```bash
python3 scripts/data/build_street_tiles.py \
  public/explorer/pilot/port-louis/source-overpass.json \
  /tmp/mauritius-pilot-regenerated \
  --query-file public/explorer/pilot/port-louis/query.overpass \
  --source-url https://overpass-api.de/api/interpreter
```

This JSON path needs only Python's standard library. It refuses existing output
and validates all selected polygons before writing. Compare the six selected
tile files byte-for-byte with `tiles/`; the generated manifest covers all 36
source owner tiles rather than only the six activated cells. The legacy PBF path
still requires `pyosmium` and emits its original v1 contract; real PBF execution
was not verified in this environment.

## Data meaning

Footprints, tags and parks are mapped inputs, not independently verified
measurements. Height tags remain mapped; levels × 3 m is an estimate; missing
heights use an explicitly representative fallback. Raw roof/material/colour tags
are retained, but complex/directional roof forms and exact facade reconstruction
are not claimed. Roads retain width/grade/bridge/tunnel tags; surveyed vertical
bridge/tunnel geometry is not supplied by this snapshot. Terrain, roads and
foundations still use the existing shared surface.
