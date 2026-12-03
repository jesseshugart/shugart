/**
 * The hero's render scale (2026-12-02, Jesse: performance): the most device pixels per css pixel
 * any hero canvas draws at. A high-density screen (2x) otherwise draws four times the pixels of
 * the same window at 1x, for detail the 1600 x 720 footage doesn't have. Each layer keeps its own
 * cap too (some stop at 1.5); the lowest wins.
 *
 * The value lives in hero-glitch.js's params (`renderScale`, panel: Layers > Hero video > Size),
 * which pushes it here each tick; layers that size their canvas only on a resize listen for
 * `render-scale:change`.
 */

export const renderScale = { max: 1 };

// Device px per css px for a layer whose own cap is `layerMax`.
export function heroPixelRatio(layerMax = 2) {
  return Math.max(0.25, Math.min(window.devicePixelRatio || 1, layerMax, renderScale.max));
}

export function setRenderScale(max) {
  const value = Math.max(0.25, Number(max) || 1);
  if (value === renderScale.max) return;
  renderScale.max = value;
  document.dispatchEvent(new CustomEvent('render-scale:change', { detail: { max: value } }));
}

// Calls `onChange()` whenever the scale changes.
export function onRenderScale(onChange) {
  document.addEventListener('render-scale:change', () => onChange());
}
