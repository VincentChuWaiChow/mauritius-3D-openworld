# Repository size

Measured on 5 Dec 2026 at the end of the structure refactor (29 commits, one
pack). Nothing described here has been changed: the tiles and `.agents/` /
`.codex/` are still tracked. This page lists the options for the owner.

## What a clone costs today (checked)

| Measure | Size | How |
| --- | ---: | --- |
| Packed repository (what `git clone` downloads) | 11.09 MiB | `git count-objects -vH` |
| Tracked files, raw bytes | 42.5 MB | sum of `git ls-files` |
| Checkout on disk | 56 MiB | `du` of tracked files; the 5,550 small tile files take 36 MiB of 4 KiB blocks for 22 MB of data |

## Largest paths (checked)

Raw = bytes in the working tree; packed = compressed bytes in the pack, for
every version in history.

| Path | Files | Raw | Packed (history) | Share of pack |
| --- | ---: | ---: | ---: | ---: |
| `public/explorer/tiles/` | 5,550 | 22.3 MB | 5.11 MB | ~44% |
| `public/explorer/` (other: roads index, OSM, terrain mesh, places, marine, textures) | 57 | 7.6 MB | 2.16 MB | ~19% |
| `.agents/` | 394 | 5.3 MB | 1.71 MB | ~15% |
| `public/data/` (classic snapshots) | 6 | 5.6 MB | 0.98 MB | ~8% |
| `public/textures/` (classic atlases) | 3 | 0.96 MB | 0.96 MB | ~8% |
| `src/`, `tests/`, `scripts/`, other | — | 0.70 MB | 0.69 MB | ~6% |
| `.codex/` | 6 | 43 kB | 19 kB | <1% |

Largest single files: `public/data/portLouis.json` (2.8 MB),
`public/explorer/roads/index.json` (1.7 MB), `public/explorer/mauritius-osm.json`
(1.7 MB), `public/explorer/terrain-mesh.json` (1.1 MB).

Since this measurement `terrain-mesh.json` gave way to `public/explorer/island/`
(1.3 MB raw).

The tile blobs have never changed since they were added (5,550 blobs for 5,550
files), so history holds one copy of each.

## Street tiles (`public/explorer/tiles/`)

The explorer fetches them at run time (`tiles/<x>_<y>.json`). Four test files read
them directly (`tests/explorer/streaming/roam`, `streaming/frame-streaming`,
`world/spatial-data`, `traffic/simulated-traffic`), and the browser checks
need them served.

| Option | Effect on clone | Costs and risks |
| --- | --- | --- |
| **Keep (today)** | None | ~5 MB of every clone and 5,550 files per checkout. Simple; tests and deploys work offline. |
| **Generate in CI** from an OSM extract with `scripts/data/build_street_tiles.py` | Future trees drop ~22 MB raw. A full clone still downloads the 5.1 MB already in history unless history is rewritten. | CI needs network access to download a Mauritius `.osm.pbf` and needs `pyosmium`. Output follows whatever the extract holds that day unless the extract is pinned (by URL and checksum), so tiles, the road index and the 4 tests that use real tiles could change between builds. Tests would need the generated tiles first. I don't know the extract's size or how long the build takes; neither was measured. |
| **GitHub Release asset** (one archive, downloaded by CI and by a setup script) | Same as above for clones | Tiles get versioned outside git. Tests and local dev need a download step. Updating tiles becomes a release step. |

## `.agents/` and `.codex/`

`.agents/skills/` holds 17 agent skill folders (`img2threejs`, `threejs-*`) added in
`52f67db` (25 Nov 2026). `.codex/evals/` holds 6 evaluation prompts; four of
them name `src/explorer/app.js`, which no longer exists. The app, tests and
build use neither.

| Option | Effect on clone | Costs and risks |
| --- | --- | --- |
| **Keep tracked (today; owner decision)** | None | 1.7 MB packed; 400 files in every checkout. |
| **Untrack**: add to `.gitignore`, `git rm -r --cached` | Future checkouts drop 400 files. Clone download unchanged (1.7 MB stays in history). | Agents that expect the skills in a fresh clone lose them; each person keeps their own copy. |
| **Separate repository** (optionally a submodule) | Same as untracking, plus a home for the skills | Another repository to maintain; submodules add a clone step. |

## Is a history rewrite needed?

Only to shrink what a **full** clone downloads. Removing the tiles or
`.agents/` from the tree without a rewrite makes checkouts smaller, but
history keeps ~6.8 MB of the 11.09 MiB pack. A rewrite
(`git filter-repo --path public/explorer/tiles --invert-paths`) would bring the
pack to roughly 6.2 MiB, or roughly 4.6 MiB if `.agents/` goes too (estimates:
today's pack minus those paths' packed bytes; repacking can shift this). It changes every commit ID, needs a force-push, and breaks open
branches and forks. Today's 11 MiB is not large, so this refactor recommends
**no rewrite**. Shallow clones (`git clone --depth 1`) already avoid old
history if download size matters, for example in CI.

## Added after this survey

- `public/map/mauritius-painted.jpg` (648 kB): the optional painted layer for
  `map.html`, deployed with the site and fetched only when switched on.
- `docs/map/mauritius-threejs-render.png` (64 kB): the README screenshot.
