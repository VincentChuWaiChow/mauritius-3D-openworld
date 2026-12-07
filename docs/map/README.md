# Island map: Three.js render and painted layer

![The Three.js render of the OSM data](mauritius-threejs-render.png)

## What is real and what is not

| Layer | Source | Accuracy |
| --- | --- | --- |
| Land, coastline, islets | `public/explorer/mauritius-osm.json` (`land`, 7 rings) | OpenStreetMap, ODbL. Drawn as is. |
| Trunk, primary, secondary roads | same file (`mainRoads`, 3,528 ways) | OpenStreetMap. Lines 2.5, 1.75 and 1 px wide (70% of that on phones): the width shows the class, not the real road width. |
| Town labels | `public/explorer/places.json`, kinds `city` and `town` (21) | OpenStreetMap place nodes. |
| Painted style (`public/map/mauritius-painted.jpg`) | AI image made from the render below | Coastline checked (below). Hills, shading, colours and the turquoise halo are **invented** by the model. They are not elevation, land cover or reef data. |
| Sea past the painting's frame | `seaTexture()` in `src/map/painted-textures.js`, generated in the page | Decoration: seeded noise in the painting's border colours. Not bathymetry. |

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
   Its edges fade, over 12% of the frame, into a watercolour sea that fills the rest
   of the screen, so the frame doesn't show as a column on wide screens:
   - `seaTexture()`: 512×512 domain-warped value noise that tiles seamlessly, shaded
     so its 5th, 50th and 95th percentiles are those of the painting's border
     (`PAINTED.sea`, measured from the image), plus a ±4-level paper grain. It is laid
     twice, the second copy turned and 1.618× larger at half opacity, so its 8 km
     tiles don't line up into a grid when zoomed out.
   - `paintedAlpha()`: the fade's alpha map, 192×256. Within 1% of the frame's width
     of the OSM land it stays opaque, because the land reaches within 2.7% (west) and
     3.1% (east) of the frame and a plain fade would wash out the tips.
   Both take about 0.25 s on a desktop (Node: 54 ms for the mask, 160 ms for the sea),
   so a worker (`src/map/painted-worker.js`, 3 kB) makes them while the JPEG
   downloads; if the worker can't start, the page makes them itself. They are kept if
   the download fails, so a retry only downloads again. In headless Chromium with
   software WebGL, switching the layer on still has one main-thread task of about
   0.3 s, for decoding and uploading the textures; the version before the worker had
   two (0.32 s and 0.38 s). Not measured on a phone.

## Checks

- `tests/map/build-map.test.js`: projection direction and scale, ring handling,
  main-island area (about 1,865 km²), road segment counts, labels, the frustum,
  the plane, the JPEG's aspect ratio, the alpha map (every OSM land point opaque, the
  open-sea corners clear) and the sea (seamless across the wrap, deterministic, in the
  painting's brightness range).
- `npm run check:map` (`scripts/browser-checks/check-map-browser.mjs`) at 1440×900,
  so not the 3:4 frame the painting came from:
  - colour shares for land, ocean and trunk roads; 21 town labels;
  - zooming about the cursor, and a two-finger pinch;
  - reset;
  - with the painted layer on, 99.998% of the OSM land pixels are painted land, and
    0.06% of the OSM sea pixels are painted land, and the card keeps its height;
  - with the painting's download blocked, the page says so; switched on again, it
    loads, clears the message, and the textures were made once, by one worker;
  - at 2560×1080 (the frame's screen x worked out from the view, checked against Port
    Louis's dot): strips of sea far past the frame are textured (luminance sd 7–11; a
    flat colour gives 0); across each frame edge no 10 px column steps more than 6.5
    levels from the next (4–5 here, 8–9 for a hard edge); and the sea past the frame is
    within 12 levels of the painting's border median (115 against 123);
  - no two town labels overlap; each takes a free side of its dot, wraps at the screen
    edge, or is hidden until zoomed in (`placeLabels()`). A wrapped name's height is
    worked out from its word widths (`wrappedLines()`), not laid out on every frame;
    for all 21 names at every width they could wrap to (539 cases), it is never short
    of the browser's and 25 times a line over;
  - at 375×812 (phone): the card starts folded, no town label is under the card or the
    credit or off the screen, 18 of 21 towns are labelled, and a hidden label shows once
    zoomed in;
  - turned to 812×375, every town dot is where a fresh load at that size puts it, and
    17 towns are labelled;
  - zoomed fully out on its side and turned upright, the island is as small as on a fresh
    upright page zoomed fully out: turning keeps the zoom limits.

  Deliberate breakages, each caught: zooming about the centre instead of the cursor;
  the plane placed with a 12% margin instead of 6%; the old resize handler; the old
  label code; the sea plane left out (flat colour past the frame); a hard frame edge;
  a sea 25 levels too bright; the resize without zoom limits; the textures made again
  after a failed download; and the word widths not passed to `placeLabels()`.

## Checked against live OpenStreetMap

`npm run data:verify-live -- <Overpass interpreter URL>` (`scripts/data/verify-live-osm.mjs`)
compares the bundled data with live OSM. It was run on 6 Dec 2026 against
the `maps.mail.ru` Overpass mirror, whose data was current to 02:20 UTC that day.
`overpass-api.de` reset the connection from this environment. The bundled extract
is dated 12 Nov 2026.
The mirror often answers 504; the script retries network errors, 429 and 5xx
responses up to 3 times (`scripts/data/fetch-retry.mjs`).

| What | Result |
| --- | --- |
| 21 town labels, matched by OSM id | All present, same name and kind, within 0.1 m. Live OSM has no other city or town in the area. |
| Coastline, bundled → live | All 7,213 bundled vertices lie on today's coastline (max 0.0 m). The rings are unchanged OSM geometry. |
| Coastline, live → bundled | 33 small islets are not in the bundle. All are closed rings of at most 6.8 ha; every kept ring is at least 10.4 ha. Examples: Île de la Passe and Île aux Fouquets off Mahébourg, Île Marianne, Îlot Bernaches. The repo has no builder for `mauritius-osm.json`, so the reason is unrecorded; a size cut fits the numbers, but that is an inference. |
| Main roads, matched by way id | 3,490 of 3,528 unchanged. 38 were reclassified from primary to trunk since the extract, mostly the A14 Ebène–Trianon link and Rose Hill–Trianon Road. 22 ways are new. One way changed length by 3.1 km (B103, Plaine Champagne Road). None were deleted. |
| Road length by class | Trunk 202.6 km bundled vs 208.7 km live; primary 317.6 vs 312.4 km; secondary 832.3 vs 832.7 km. |
| Main-island area | 1,860.7 km² from the bundled ring. Wikidata's Mauritius Island (Q2656389) gives 1,874 km² from one cited reference; other published figures, such as 1,865 km², differ too. The gap is 0.7%. |

So the map and the painted layer show OSM as of 12 Nov 2026. Towns and coastline are
current. The road classes are about 3 weeks out of date, and islets under about
7 ha are not drawn.

## Redoing it

Changing `fitFrustum`'s default margin, the land data or the map colours changes the
frame. The painting then no longer lines up, and the browser check fails on
alignment. Render the bare frame again, generate a new image with the same prompt,
measure it as above, and replace `public/map/mauritius-painted.jpg`. If the new
image's aspect ratio differs, update `PAINTED` too, and measure its border colours
again for `PAINTED.sea` and `PAINTED.ocean`.

A generated image is not reproducible from the prompt. A rerun gives a different
painting, so check each new one.
