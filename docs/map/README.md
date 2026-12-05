# Island map: Three.js render and painted layer

![The Three.js render of the OSM data](mauritius-threejs-render.png)

## What is real and what is not

| Layer | Source | Accuracy |
| --- | --- | --- |
| Land, coastline, islets | `public/explorer/mauritius-osm.json` (`land`, 7 rings) | OpenStreetMap, ODbL. Drawn as is. |
| Trunk, primary, secondary roads | same file (`mainRoads`, 3,528 ways) | OpenStreetMap. 1 px lines, so widths mean nothing. |
| Town labels | `public/explorer/places.json`, kinds `city` and `town` (21) | OpenStreetMap place nodes. |
| Painted style (`public/map/mauritius-painted.jpg`) | AI image made from the render below | Coastline checked (below). Hills, shading, colours and the turquoise halo are **invented** by the model. They are not elevation, land cover or reef data. |

## How the painted layer was made

1. **Render.** `map.html` in a 1152×1536 viewport, with `.card`, `.credit` and
   `#labels` hidden, so the frame is
   `fitFrustum(mapBounds(land), 1152/1536)` with no text. Headless Chromium with
   SwiftShader.
2. **Generate.** Higgsfield, model Seedream 5.5 (its listed purpose: edits that must keep
   everything else unchanged), 2k, aspect 3:4, the render as the only reference
   image. Two variants cost 3 credits. Prompt:

   > Restyle this map of Mauritius as a hand-painted illustrated travel map. Keep the island
   > outline, every bay and islet, and every road line exactly where they are; do not move,
   > add or remove land or roads. Paint the land in soft watercolour greens with gentle hill
   > shading, the lagoon as turquoise shallows hugging the coast fading to deep blue ocean,
   > the main roads as fine warm lines. No text, no labels, no compass, no border, no people.

3. **Choose.** Both variants were compared with the render's land mask, after
   resizing each to 1152×1536. "Land" in the painting means green or cream paint, not
   blue or teal.

   | Variant | IoU | Render land missing (±3 px / ±6 px) | Painted land on render sea (±6 px) |
   | --- | ---: | ---: | ---: |
   | **v0 (used)** | **0.995** | 28 / 0 px | 232 px |
   | v1 | 0.992 | 82 / 2 px | 272 px |

   At this size one pixel is about 48 m, so the coastline sits within about
   150–300 m. Roads were compared by eye only: the trunk and primary routes follow
   the render, but small roads were not measured and may have drifted or been
   added.
4. **Ship.** The 1760×2352 PNG was saved as a progressive JPEG at quality 78
   (648 kB). The page loads it only when **Painted style** is switched on. It
   sits on a plane over the same frame (`paintedPlane()` in `src/map/build-map.js`).
   Its edges fade into `#5884a4`, the painting's mean border colour, so the frame
   doesn't show on wider screens.

## Checks

- `tests/map/build-map.test.js`: projection direction and scale, ring handling,
  main-island area (about 1,865 km²), road segment counts, labels, the frustum,
  the plane, the JPEG's aspect ratio and the edge fade.
- `npm run check:map` (`scripts/browser-checks/check-map-browser.mjs`) at 1440×900,
  so not the 3:4 frame the painting came from:
  - colour shares for land, ocean and trunk roads; 21 town labels;
  - zooming about the cursor;
  - reset;
  - with the painted layer on, 99.97% of the OSM land pixels are painted land, and
    0.07% of the OSM sea pixels are painted land.

  Two deliberate breakages were each caught: zooming about the centre instead of the
  cursor, and the plane placed with a 12% margin instead of 6%.

## Redoing it

Changing `fitFrustum`'s default margin, the land data or the map colours changes the
frame. The painting then no longer lines up, and the browser check fails on
alignment. Render the bare frame again, generate a new image with the same prompt,
measure it as above, and replace `public/map/mauritius-painted.jpg`. If the new
image's aspect ratio differs, update `PAINTED` too.

A generated image is not reproducible from the prompt. A rerun gives a different
painting, so check each new one.
