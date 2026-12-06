import { defineConfig } from 'vite';

export default defineConfig({
  input: { explorer: 'index.html', classic: 'classic.html', map: 'map.html' },
  // Resolve the app and addons to the same Three.js source modules so the
  // scene can share core classes with a separately loaded WebGL renderer.
  resolve: {
    alias: [{ find: /^three$/, replacement: 'three/src/Three.js' }],
  },
  build: {
    manifest: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // ShaderMaterial imports the small default pair; don't pull all
            // built-in WebGL shaders into either page through those defaults.
            { name: 'three-shaders', test: /node_modules[\\/]three[\\/]src[\\/]renderers[\\/]shaders[\\/](?:ShaderChunk|ShaderLib)[\\/](?!default_)/ },
          ],
        },
      },
    },
  },
  base: '/mauritius-3D-openworld/',
});
