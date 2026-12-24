# The baked island

Relief, land cover, lagoon and lakes of Mauritius for the explorer page, made by
`scripts/data/build-island.py` from open satellite data. Not for navigation or
surveying.

| File | Holds |
| --- | --- |
| `relief.bin` | Triangle mesh of the ground, stored as small differences so that it compresses to a third when served. Per vertex x, height and z as Int16 steps from the vertex before (units of 1 m, 10 cm, 1 m); then three corners per triangle, each a Uint16 distance back from the next new vertex. Bare cliffs come last. |
| `land.webp` | Kind of ground and tone per 32 m cell: kind × 32 + 16 in red, tone × 32 + 16 in green. They stand 32 apart because Safari's private windows add noise to what a page reads back from a canvas. For plants and towns the tone runs from 0 bare to 7 green, for sand, lakes and rock from 0 dark to 7 light. Colours are applied in the app. |
| `sea.webp` | Brightness of the sea and lagoon per 48 m cell. |
| `index.json` | Bounds, counts, lakes with their level and shoreline, SHA-256 of the three files. |

Coordinates are the app's world units (`src/explorer/core/geo.js`): x east, z south,
1 unit = 10 m.

## Sources and licences

- **Relief:** Copernicus DEM GLO-30. Produced using Copernicus WorldDEM-30 © DLR e.V.
  2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by
  the European Union and ESA; all rights reserved. The organisations in charge of the
  Copernicus programme by law or by delegation do not incur any liability for any use
  of the Copernicus WorldDEM-30.
  [Licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)
- **Kind of ground:** © ESA WorldCover project 2021 / Contains modified Copernicus
  Sentinel data (2021) processed by ESA WorldCover consortium.
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Greenness, beaches, lagoon and lake shores:** Contains modified Copernicus Sentinel data
  2020–2023 (median of five Sentinel-2 L2A scenes, listed in the builder).
  [Terms](https://sentinel.esa.int/documents/247904/690755/Sentinel_Data_Legal_Notice)
- **Coastline:** © OpenStreetMap contributors, ODbL 1.0 (`mauritius-osm.json`).

## What was changed

- The mesh is simpler than the elevation model. Half of the ground is within 3 m of it
  and 99% within 12 m; on Le Morne and in the crater of Trou aux Cerfs 95% is within 3 m.
  Points on steep walls are further off, up to about 30 m. Heights are not exaggerated.
  Only the two edits below change the ground by more, up to about 90 m.
- **Three summits are raised by hand.** The 30 m grid cuts off thin rock spires: it has
  814 m for Piton de la Petite Rivière Noire, 734 m for Pieter Both and 768 m for Le
  Pouce. They get their published 828, 820 and 812 m
  ([heights](https://mountainfieldguide.com/mountains-in-mauritius-highest-peaks-ranges-and-hiking-guide/));
  the shape of the raised part is illustrative. Other summits keep the data: Trois
  Mamelles, for example, is lower here than any of its published heights (629 to 680 m).
- **The wall of the Chamarel falls is cut by hand**, 90 m high. Published drops range
  from 83 m to 127 m and no survey was found.
- Bright, low shore is beach and dark shore is basalt rock. In Port Louis harbour such
  cells are quays and count as town; bare soil far from the shore counts as grass.

## Known limits

- The mapped coastline has seven pieces of land. Smaller islets are missing, among them
  Coin de Mire and Île de la Passe, so 68 of 63,724 mapped buildings stand in the sea.
- All WorldCover cropland is drawn as sugar cane: 389 km² here, against 374 km² of cane
  in the [2024 statistics](https://mauritius-chamber-of-agriculture.org/wp-content/uploads/2025/12/SIS-2024.pdf).
- WorldCover counts tall shrubs and dense gardens as trees, so forest is probably
  overstated.
- The elevation model includes treetops and roofs.
- Lagoon tones show how bright the water looks from above. They are not depths.

## Rebuild

```bash
pip install numpy scipy rasterio pillow shapely
npm run data:island -- ../island-cache
```

This downloads about 75 MB. The folder keeps the inputs, 240 MB on disk, for the next run.
A second run writes the same bytes. These files were made with numpy 2.5.5, scipy 1.18.1,
rasterio 1.5.2, pillow 13.0.0 and shapely 2.2.0; other versions may differ slightly.
