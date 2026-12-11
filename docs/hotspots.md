# Tourist hotspots: photos and 3D CGI renders

Search a tourist hotspot in the explorer, for example **Aapravasi Ghat**,
**Fort Adelaide** or **Trou aux Cerfs**. The place card then shows a freely
licensed photo or an AI-generated 3D CGI render of that photo. Choose between them
with **Photo / 3D CGI** in the card, or turn pictures off with **Layers & Style ›
Tourist hotspot pictures**. The card also says how the location was checked and
lists the sources.

**What this is not.** The pictures do not change the 3D map. Buildings, roads and
terrain still come from OpenStreetMap (OSM) and the elevation data. An AI render
cannot make the 3D model more accurate. It redraws one photo from the
photographer's viewpoint, and it fills in what the photo hides. More accurate
buildings need better OSM data: footprints, `height` and `building:levels`.

## Files

| Path | What it is |
| --- | --- |
| `scripts/data/hotspots-source.json` | The curated research record: identity, sources, OSM and Wikidata coordinates, photo credits, CGI prompts and review notes. Edit this file. |
| `scripts/data/build-hotspots.py` | Works out the distance and status and writes the register. With `--media DIR` it also writes the WebP images. |
| `public/explorer/hotspots/index.json` | The register the explorer loads, lazily, with place search. |
| `public/explorer/hotspots/photos/`, `cgi/` | 720 px WebP images, 2.7 MB in all. |
| `src/explorer/ui/hotspot-media.js` | Search merge, picture mode and the card. |
| `tests/explorer/ui/hotspot-media.test.js` | Checks of the register, the coordinates, the licences and the UI helpers. |

Rebuild the register: `python3 scripts/data/build-hotspots.py`. The images are
only rewritten if you pass `--media DIR`, where `DIR/photos/<id>.<ext>` and
`DIR/cgi/<id>.png` hold the full-size originals. The originals are not committed.

## How each place was chosen and checked (retrieved 11 Dec 2026)

1. **Is it a tourist hotspot?** Each place is named by at least one authority.
   Most come from the Ministry of Tourism's
   [Tourist Sites](https://tourism.govmu.org/Pages/Services/Tourist-Sites.aspx)
   page. Aapravasi Ghat and Le Morne come from the UNESCO World Heritage list
   ([1227](https://whc.unesco.org/en/list/1227), [1259](https://whc.unesco.org/en/list/1259)).
   Others come from the Blue Penny Museum's own site, Lonely Planet for the
   Chamarel waterfall, and Wikipedia for Mangal Mahadev. The Postal Museum and
   Champ de Mars rest on Wikidata only; their notes say so. The summaries
   paraphrase those sources.
2. **Where is it?** The OSM coordinate comes from the bundled data: places.json,
   the landmark list, the Port Louis pilot snapshot or a street tile. The test
   re-reads it from there. An independent coordinate came from Wikidata (SPARQL,
   11 Dec 2026). The status follows from the distance between the two:
   - **verified**: within 75 m, or within 1,500 m for a large area such as a park,
     mountain or island marked by a single point;
   - **review**: farther apart than that;
   - **single-source**: no Wikidata coordinate was found.
3. **Photo.** Only Wikimedia Commons files under CC0, public domain, CC BY,
   CC BY-SA or Free Art License. The credit, licence, date and Commons page are
   shown with the picture. The licence status is what Commons states; it was not
   checked independently.
4. **CGI render.** GPT Image 2.6 on Higgsfield, generated on 11 Dec 2026 with the
   photo as the only image reference. The prompt says to keep the massing, storeys,
   openings and colours the photo shows and to add nothing. Each render was then
   compared with its photo by eye, and what differs is written in its `qa` note and
   shown in the card. A render derived from a CC BY-SA photo is shared under the
   photo's licence.

## Result: 19 places (15 verified, 2 review, 2 single-source)

| Place | Status | OSM–Wikidata gap | Known problems |
| --- | --- | ---: | --- |
| Aapravasi Ghat | verified | 9 m | CGI raises the viewpoint and infers the sea and the far-side rooms. OSM also has a separate "Aapravasi Ghat" museum node about 12 m away; both appear in search. |
| Le Caudan Waterfront | verified | 54 m | |
| Port Louis Central Market | single-source | — | No usable free photo, so there is no picture and no CGI. |
| Place d'Armes | single-source | — | Two OSM features with this name, 196 m apart. CGI infers the edge buildings. |
| Fort Adelaide | verified | 5 m | |
| Jummah Mosque | verified | 5 m | CGI infers the neighbouring buildings. |
| Natural History Museum | verified | 14 m | CGI infers the arcade hidden by a palm, and a flag. |
| Mauritius Postal Museum | verified | 7 m | No tourism-authority source. CGI infers the roof colour and the right-hand end. |
| Blue Penny Museum | verified | 1 m | |
| Champ de Mars Racecourse | **review** | 121 m | The OSM point is the quarter, not the racetrack. |
| SSR Botanical Garden | verified (area) | 238 m | |
| Maison Eureka | verified | 1 m | The only photo is from 1890, so every colour in the CGI is inferred. |
| Seven Coloured Earths | verified | 11 m | |
| Chamarel Waterfall | verified | 13 m | Wikidata also holds a second coordinate about 840 m away. The CGI widens the narrow photo. |
| Le Morne Brabant | verified (area) | 1,078 m | Summit point vs. a point elsewhere on the massif. The CGI leaves out the shore resorts. |
| Black River Gorges National Park | **review** | 3,700 m | The OSM point is an entrance; the Wikidata point is a rounded coordinate. |
| Trou aux Cerfs | verified | 24 m | |
| Ganga Talao (Grand Bassin) | verified | 19 m | The only photo is 450 px wide. |
| Île aux Cerfs | verified (area) | 803 m | The OSM point is the craft market; the bundled extract has no island outline. |

Two places were left out: Government House (not found in the OSM snapshot) and
Notre-Dame Auxiliatrice (no authority source was found).

## Limits

- "Verified" means two independent databases agree on where the place is. It does
  not mean anyone checked the place on the ground.
- Three photos are public domain only as Commons states it (Place d'Armes, Black
  River Gorges, Eureka 1890). The Black River Gorges photo has no date.
- Most photos are years old, and the places may have changed since.
- The renders are generated images. They are not photogrammetry and not to scale,
  and they cannot be used to measure anything.
