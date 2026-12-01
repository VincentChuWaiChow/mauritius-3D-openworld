export async function createWebGLRenderer({ antialias, powerPreference = 'default' }) {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  // Reuse this canvas and its context. Match Three's context attributes so
  // the hardware check doesn't change rendering or open a second context.
  if (!canvas.getContext('webgl2', { alpha: true, antialias, powerPreference })) {
    throw new Error('WebGL2 is unavailable');
  }
  const { WebGLRenderer } = await import('three/src/renderers/WebGLRenderer.js');
  return new WebGLRenderer({ canvas, antialias, powerPreference });
}
