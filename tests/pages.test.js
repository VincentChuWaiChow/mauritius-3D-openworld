import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

test('production assets and textures work under the GitHub Pages project path', async () => {
  const base = '/mauritius-3D-openworld/';
  const outDir = await mkdtemp(join(tmpdir(), 'mauritius-pages-'));
  try {
    await build({ logLevel: 'silent', define: { 'import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN': JSON.stringify('pk.fixture') },
      build: { outDir, emptyOutDir: true, manifest: true } });
    const manifest = JSON.parse(await readFile(join(outDir, '.vite/manifest.json'), 'utf8'));
    assert.ok(!Object.keys(manifest).some(key => key.includes('visual-fixture')), 'DEV fixture must not emit a production chunk');
    for (const chunk of Object.values(manifest)) {
      if (chunk.file.endsWith('.js'))
        assert.doesNotMatch(await readFile(join(outDir, chunk.file), 'utf8'), /__MU_VISUAL__|Invalid Phase A visual fixture/, 'DEV fixture API must not ship');
    }
    const eager = key => {
      const seen = new Set();
      function visit(id) {
        if (seen.has(id)) return;
        seen.add(id);
        for (const dependency of manifest[id].imports || []) visit(dependency);
      }
      visit(key);
      return seen;
    };
    const deferred = Object.entries(manifest).filter(([, chunk]) => chunk.isDynamicEntry);
    for (const module of ['src/explorer/roads.js', 'src/explorer/scenery.js', 'src/explorer/marine-controls.js', 'node_modules/@mapbox/vector-tile/index.js', 'node_modules/pbf/index.js']) {
      const entry = deferred.find(([key, chunk]) => key === module || chunk.src === module);
      assert.ok(entry, `${module} must be a real dynamic chunk`);
      for (const page of ['index.html', 'classic.html', 'map.html'])
        assert.ok(!eager(page).has(entry[0]), `${module} must not be imported eagerly by ${page}`);
    }
    const renderer = deferred.find(([key]) => key.endsWith('/renderers/WebGLRenderer.js'));
    const shaderChunk = Object.keys(manifest).find(key => manifest[key].name === 'three-shaders');
    assert.ok(renderer, 'WebGL renderer must be a real dynamic chunk');
    assert.ok(shaderChunk && eager(renderer[0]).has(shaderChunk), 'WebGL shader library must be a separate renderer dependency');
    for (const chunk of Object.values(manifest)) {
      if (chunk.file.endsWith('.js'))
        assert.ok((await stat(join(outDir, chunk.file))).size <= 275_000, `${chunk.file} exceeds the 275 kB chunk budget`);
    }
    for (const page of ['index.html', 'classic.html', 'map.html']) {
      const imports = eager(page);
      assert.ok([...imports].some(key => manifest[key].dynamicImports?.includes(renderer[0])), `${page} must be able to load the renderer`);
      assert.ok(!imports.has(renderer[0]) && !imports.has(shaderChunk), `${page} must not preload the renderer or its shader library`);
      let bytes = 0;
      for (const key of imports) bytes += (await stat(join(outDir, manifest[key].file))).size;
      assert.ok(bytes <= 625_000, `${page} eager JS grew beyond the 625 kB baseline guard: ${bytes}`);
    }
    const explorer = await readFile(join(outDir, 'index.html'), 'utf8');
    for (const id of ['place-locator','clear-place','dismiss-search','explore-help-title','hotspot-mode','hotspot-media','hotspot-image'])
      assert.ok(explorer.includes(`id="${id}"`), `${id} remains available in production`);
    assert.match(explorer, /Selected map point/);
    assert.match(explorer, /baseline extract dated 12 November 2026/);
    assert.match(explorer, /six Port Louis pilot cells[\s\S]*?10 December 2026/);
    const entry = explorer.match(/<script[^>]+src="([^"]+)"/)?.[1];
    assert.ok(entry?.startsWith(base) && explorer.includes('id="world"'));
    const bundle = await readFile(join(outDir, entry.slice(base.length)), 'utf8');
    assert.ok(bundle.includes(base + 'explorer/'));
    assert.doesNotMatch(bundle, /Road helper update failed|__vite__createHotContext/, 'development HMR hooks must not ship in production');
    for (const asset of ['tiles/index.json','mauritius-osm.json',...['index.json','relief.bin','land.webp','sea.webp'].map(name=>'island/'+name),'textures/asphalt.png'])
      assert.ok((await stat(join(outDir,'explorer',asset))).isFile());
    const html = await readFile(join(outDir, 'classic.html'), 'utf8');
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]);
    assert.ok(assets.some(asset => asset.endsWith('.js')), 'JavaScript entry exists');
    assert.ok(assets.some(asset => asset.endsWith('.css')), 'stylesheet exists');
    for (const asset of assets) {
      assert.ok(asset.startsWith(base), `${asset} must stay under the project path`);
      assert.ok((await stat(join(outDir, asset.slice(base.length)))).isFile());
    }
    const script = assets.find(asset => asset.endsWith('.js'));
    const javascript = await readFile(join(outDir, script.slice(base.length)), 'utf8');
    assert.doesNotMatch(javascript, /href=["']\/textures\//,
      'the texture-sheet link must not escape to the domain root');
    for (const scene of ['coastline', 'portLouis', 'grandBaie', 'mahebourg', 'tamarin']) {
      const snapshot = JSON.parse(await readFile(join(outDir, 'data', `${scene}.json`), 'utf8'));
      assert.ok(snapshot.license.includes('odbl'), `${scene} is published with its data licence`);
    }
    assert.ok(javascript.includes(`${base}data/`), 'scene URLs retain the Pages project base');
    for (const texture of ['surface-atlas.png', 'building-atlas.png', 'material-reference-sheet.png']) {
      assert.ok((await stat(join(outDir, 'textures', texture))).isFile(), `${texture} is published`);
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
