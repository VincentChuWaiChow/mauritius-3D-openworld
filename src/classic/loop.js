// The animation loop and the dev-only window.__world state.
import { constrainCamera } from './navigation.js';
import { updatePlaceMarkers } from './place-markers.js';
export function animate(ctx) {
  requestAnimationFrame(() => animate(ctx));
  const delta = Math.min(ctx.timer.update().getDelta(), 0.05);
  if (document.hidden) return;
  if (ctx.controls.enableDamping) ctx.oceanTime.value += delta;
  ctx.controls.update();
  constrainCamera(ctx);
  updatePlaceMarkers(ctx);
  ctx.renderer.render(ctx.scene, ctx.camera);
}
export function exposeDevState(ctx) {
  if (import.meta.env.DEV) window.__world = { get state() { return {
    target: ctx.controls.target.toArray(), camera: ctx.camera.position.toArray(), zoom: ctx.camera.zoom,
    heading: ctx.controls.getAzimuthalAngle(), coverage: ctx.coverage, vectorMode: ctx.vectorMode, current: ctx.current.name,
    buildings: Number(ctx.renderer.domElement.dataset.buildings), drawCalls: ctx.renderer.info.render.calls,
  }; } };
}
