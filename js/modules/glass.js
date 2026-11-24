/**
 * Glass
 * The shape lens blur (from references/lens-blur, first built as the hero's Lens blur effect) as a
 * material for any element: mark it `data-glass` (named by `data-glass-name`, else its first
 * class) and the element's own box and corner rounding become a lens over whatever is behind it.
 * Inside, the backdrop is blurred, thinning out across a falloff band toward the edge (or the
 * other way round), with frost, grain and an edge highlight on top.
 *
 * Two versions, picked each frame by `context`:
 * - WebGL, over the hero: while the element sits inside the hero's canvas, hero-glitch.js draws
 *   it as one more lens in its own passes (heroLenses), so it bends the actual picture: a true
 *   per-pixel falloff and magnification.
 * - CSS, anywhere else: stacked backdrop-filter layers inside the element, each masked to a
 *   rounded rectangle further in (an SVG mask, feathered), blurring a little more each step, so
 *   the blur grows across the falloff band in STEPS steps; frost, grain (a noise tile of light and
 *   dark specks) and the edge highlight (an inset line) on top. It works over anything on the page,
 *   text included, but has no magnification, and the shapes other than the element's own box
 *   fall back to it (the circle becomes a rounded box).
 * 'auto' uses WebGL when the element is entirely over the hero canvas and CSS otherwise; 'webgl'
 * and 'css' force one. The element's own background should be transparent for the glass to show.
 * Like any backdrop-filter, the CSS version only sees what is behind it inside the nearest
 * ancestor with opacity, a filter, a mask or a transform-style isolation.
 *
 * Lengths are css px. Settings are saved in js/modules/glass-targets.json as { name: settings }
 * (entries for elements on other pages kept). The tuning panel edits `target.settings` and calls
 * update(). Under reduced motion the grain holds still.
 */

import { gsap } from '../core/setup.js';
import { heroLenses, glassCanvas, requestDraw, LENS_SHAPES, LENS_DIRECTIONS } from './hero-glitch.js';

export const SETTINGS_FILE = 'glass-targets.json';
export const GLASS_CONTEXTS = ['auto', 'webgl', 'css'];
export const GLASS_SHAPES = ['element', 'circle', 'hexagon', 'star'];
export { LENS_DIRECTIONS as GLASS_DIRECTIONS };

export const GLASS_DEFAULTS = {
  on: true,
  context: 'auto', // one of GLASS_CONTEXTS
  strength: 1, // 0 to 1: scales the blur, magnification, frost, grain and edge highlight together
  shape: 'element', // one of GLASS_SHAPES: 'element' is its own box and corner rounding
  round: -1, // corner rounding; -1 takes the element's own border-radius
  blur: 16, // largest blur (Gaussian sigma)
  falloff: 40, // width of the band where the blur thins out toward the edge
  curve: 1, // falloff exponent: under 1 blurs sooner, over 1 keeps the edge sharp longer
  direction: 'blur inside', // or 'blur at the edge' (sharp in the middle)
  magnify: 0, // 0 to 0.5: enlarges what is behind (WebGL only)
  frost: 0.06, // 0 to 0.5: white veil
  grain: 0.12, // grain amount
  grainSize: 1.5, // grain cell
  grainAnimate: true, // grain changes 24 times a second
  rim: 0.3, // 0 to 1: highlight along the edge
};

const STEPS = 5; // CSS version: backdrop blur layers across the falloff
const GRAIN_TILE = 128; // CSS version: px of the noise tile

export const targets = [];
let markReady;
export const ready = new Promise((resolve) => { markReady = resolve; });
let saved = {};
let refresh = () => {};

/* Re-applies every target's settings. */
export function update() {
  refresh();
}

/* What Save writes to glass-targets.json: every element on this page by name, keeping entries
   for elements on other pages. */
export function settingsJSON() {
  const out = { ...saved };
  targets.forEach(({ name, settings }) => { out[name] = { ...settings }; });
  return `${JSON.stringify(out, null, 2)}\n`;
}

const nameOf = (element, index) => element.dataset.glassName || element.classList[0] || `glass-${index + 1}`;

// The noise tile for the CSS grain, as a data URL: each pixel white or black by the sign of a
// triangular noise (-1 to 1, as the shader's) and as opaque as its size, so laid over the glass
// at the grain amount's opacity it lightens and darkens by about that much, as the shader adds it.
let grainURL = null;
const grainTile = () => {
  if (grainURL) return grainURL;
  const tile = document.createElement('canvas');
  tile.width = GRAIN_TILE;
  tile.height = GRAIN_TILE;
  const ctx = tile.getContext('2d');
  const image = ctx.createImageData(GRAIN_TILE, GRAIN_TILE);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = Math.random() + Math.random() - 1; // triangular, -1 to 1
    const tone = n > 0 ? 255 : 0;
    image.data[i] = tone;
    image.data[i + 1] = tone;
    image.data[i + 2] = tone;
    image.data[i + 3] = Math.round(Math.abs(n) * 255);
  }
  ctx.putImageData(image, 0, 0);
  grainURL = tile.toDataURL();
  return grainURL;
};

// The falloff as in the shader: share of the largest blur at a depth (0 at the edge, 1 at the
// band's inner side), and its inverse by bisection.
const falloffAt = (t, curve) => {
  const s = t * t * (3 - 2 * t);
  return s ** curve;
};
const depthFor = (share, curve) => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (falloffAt(mid, curve) < share) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

// An SVG mask, as a CSS url(): the element's rounded box shrunk by `inset`, feathered by
// `feather`; with `ring`, the box minus that (the band near the edge).
const maskURL = (width, height, radius, inset, feather, ring) => {
  const w = Math.max(width - inset * 2, 0);
  const h = Math.max(height - inset * 2, 0);
  const r = Math.max(radius - inset, 0);
  const pad = feather * 3 + 2;
  const inner = `<rect x='${inset}' y='${inset}' width='${w}' height='${h}' rx='${r}' fill='${ring ? 'black' : 'white'}' filter='url(%23f)'/>`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>`
    + `<defs><filter id='f' x='-${pad}' y='-${pad}' width='${width + pad * 2}' height='${height + pad * 2}' filterUnits='userSpaceOnUse'>`
    + `<feGaussianBlur stdDeviation='${feather}'/></filter>`
    + `<mask id='m' maskUnits='userSpaceOnUse' x='0' y='0' width='${width}' height='${height}'>`
    + (ring ? `<rect width='${width}' height='${height}' fill='white'/>` : '')
    + `${inner}</mask></defs>`
    + `<rect width='${width}' height='${height}' fill='white' mask='url(%23m)'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, "'")}")`;
};

export async function init() {
  const elements = [...document.querySelectorAll('[data-glass]')];
  if (!elements.length) {
    markReady();
    return;
  }

  try {
    const response = await fetch(new URL(`./${SETTINGS_FILE}`, import.meta.url), { cache: 'no-store' });
    if (response.ok) saved = await response.json();
  } catch {
    saved = {};
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  elements.forEach((element, index) => {
    const name = nameOf(element, index);
    const settings = { ...GLASS_DEFAULTS, ...(saved[name] || {}) };

    // The CSS version: a layer under the element's content (as the section effects do).
    if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
    element.style.isolation = 'isolate';
    const css = document.createElement('div');
    css.className = 'glass-css';
    css.setAttribute('aria-hidden', 'true');
    Object.assign(css.style, {
      position: 'absolute', inset: '0', zIndex: '-1', pointerEvents: 'none',
      borderRadius: 'inherit', overflow: 'hidden',
    });
    const layer = () => {
      const div = document.createElement('div');
      Object.assign(div.style, { position: 'absolute', inset: '0', borderRadius: 'inherit' });
      css.appendChild(div);
      return div;
    };
    const blurs = Array.from({ length: STEPS }, layer);
    const frost = layer();
    const grain = layer();
    const rim = layer();
    grain.style.imageRendering = 'pixelated';
    element.prepend(css);

    targets.push({ name, element, settings, css, blurs, frost, grain, rim, mode: null, cssKey: '', lens: null });
  });

  // The element's corner rounding, in px (the top left corner's; percentages of its width).
  const radiusOf = (target, box) => {
    if (Number(target.settings.round) >= 0) return Number(target.settings.round);
    const value = getComputedStyle(target.element).borderTopLeftRadius;
    const px = parseFloat(value) || 0;
    return value.includes('%') ? (px / 100) * box.width : px;
  };

  // Builds the CSS version's layers for the element's size and settings (only when they change).
  const layoutCSS = (target, box) => {
    const s = target.settings;
    const k = Math.min(Math.max(Number(s.strength) || 0, 0), 1);
    const shape = s.shape === 'circle' ? 'circle' : 'element';
    const radius = shape === 'circle' ? Math.min(box.width, box.height) / 2 : radiusOf(target, box);
    const key = JSON.stringify([Math.round(box.width), Math.round(box.height), radius, s, k]);
    if (key === target.cssKey) return;
    target.cssKey = key;

    const sigma = Math.max(Number(s.blur) || 0, 0) * k;
    const band = Math.max(Number(s.falloff) || 0, 0.5);
    const curve = Math.max(Number(s.curve) || 1, 0.05);
    const ring = s.direction === 'blur at the edge';
    const feather = band / STEPS / 2;
    target.css.style.borderRadius = `${radius}px`;
    // Step i adds the blur that brings the total (they compound: sigmas add in quadrature) to i
    // steps' share of the largest, over the region where the falloff reaches that share.
    // Blur inside: the share at a depth is the falloff, so a step covers from where it reaches its
    // share inward. At the edge: the share is one minus it, so a step covers the band from the
    // edge in to where that drops below its share (a ring).
    const reach = (share) => (ring ? depthFor(1 - share, curve) : depthFor(share, curve)) * band;
    target.blurs.forEach((div, i) => {
      const share = (i + 0.5) / STEPS;
      const depth = reach(share);
      const total = sigma * ((i + 1) / STEPS);
      const before = sigma * (i / STEPS);
      const step = Math.sqrt(Math.max(total * total - before * before, 0));
      div.style.backdropFilter = step > 0.05 ? `blur(${step.toFixed(2)}px)` : '';
      div.style.webkitBackdropFilter = div.style.backdropFilter;
      const mask = maskURL(Math.round(box.width), Math.round(box.height), radius, depth, feather, ring);
      div.style.maskImage = mask;
      div.style.webkitMaskImage = mask;
      div.style.maskSize = '100% 100%';
      div.style.webkitMaskSize = '100% 100%';
    });
    // Frost and grain sit where the blur is about half on.
    const middle = maskURL(Math.round(box.width), Math.round(box.height), radius, reach(0.5), band / 2, ring);
    [target.frost, target.grain].forEach((div) => {
      div.style.maskImage = middle;
      div.style.webkitMaskImage = middle;
      div.style.maskSize = '100% 100%';
      div.style.webkitMaskSize = '100% 100%';
    });
    target.frost.style.background = `rgba(255, 255, 255, ${Math.max(Number(s.frost) || 0, 0) * k})`;
    target.grain.style.backgroundImage = `url(${grainTile()})`;
    target.grain.style.backgroundSize = `${GRAIN_TILE * Math.max(Number(s.grainSize) || 1, 0.5)}px`;
    target.grain.style.opacity = String(Math.min(Math.max(Number(s.grain) || 0, 0) * k, 1));
    target.rim.style.boxShadow = `inset 0 0 0 1px rgba(255, 255, 255, ${(Math.max(Number(s.rim) || 0, 0) * k * 0.6).toFixed(3)})`;
  };

  // Each frame: where every glass is, which version it uses, and the hero's lenses.
  let grainTick = -1;
  let lastLenses = '';
  gsap.ticker.add(() => {
    const surface = glassCanvas();
    const canvasBox = surface ? surface.getBoundingClientRect() : null;
    heroLenses.length = 0;
    const tick = Math.floor(gsap.ticker.time * 24);

    targets.forEach((target) => {
      const s = target.settings;
      const box = target.element.getBoundingClientRect();
      const visible = s.on !== false && box.width > 0 && box.height > 0
        && box.bottom > 0 && box.top < window.innerHeight;
      let mode = null;
      if (visible) {
        const inside = canvasBox && box.left >= canvasBox.left - 1 && box.right <= canvasBox.right + 1
          && box.top >= canvasBox.top - 1 && box.bottom <= canvasBox.bottom + 1;
        const overlaps = canvasBox && box.right > canvasBox.left && box.left < canvasBox.right
          && box.bottom > canvasBox.top && box.top < canvasBox.bottom;
        if (s.context === 'css') mode = 'css';
        else if (s.context === 'webgl') mode = overlaps ? 'webgl' : 'css';
        else mode = inside ? 'webgl' : 'css';
      }
      target.mode = mode;
      target.css.style.display = mode === 'css' ? '' : 'none';

      if (mode === 'css') {
        layoutCSS(target, box);
        if (s.grainAnimate === true && !reducedMotion.matches && tick !== grainTick) {
          target.grain.style.backgroundPosition = `${Math.floor(Math.random() * GRAIN_TILE)}px ${Math.floor(Math.random() * GRAIN_TILE)}px`;
        }
      } else if (mode === 'webgl') {
        const k = Math.min(Math.max(Number(s.strength) || 0, 0), 1);
        const shape = Math.max(0, LENS_SHAPES.indexOf(s.shape === 'element' ? 'rounded rectangle' : s.shape));
        const half = shape === 1 ? box.height / 2 : Math.min(box.width, box.height) / 2;
        heroLenses.push({
          x: box.left + box.width / 2 - canvasBox.left,
          y: box.top + box.height / 2 - canvasBox.top,
          halfHeight: half,
          aspect: box.width / Math.max(box.height, 1),
          round: shape === 1 ? radiusOf(target, box) : Math.max(Number(s.round) || 0, 0),
          shape,
          blur: Math.max(Number(s.blur) || 0, 0) * k,
          falloff: Math.max(Number(s.falloff) || 0, 0),
          curve: Math.max(Number(s.curve) || 1, 0.05),
          dir: s.direction === 'blur at the edge' ? 1 : 0,
          magnify: Math.max(Number(s.magnify) || 0, 0) * k,
          grain: Math.max(Number(s.grain) || 0, 0) * k,
          grainSize: Math.max(Number(s.grainSize) || 1, 0.5),
          grainAnimate: s.grainAnimate === true && !reducedMotion.matches,
          frost: Math.max(Number(s.frost) || 0, 0) * k,
          rim: Math.max(Number(s.rim) || 0, 0) * k,
        });
      }
    });
    grainTick = tick;

    // The hero canvas only redraws by itself while something moves: ask whenever its glass
    // changed, and every frame while a grain animates.
    const lenses = JSON.stringify(heroLenses);
    if (lenses !== lastLenses || heroLenses.some((lens) => lens.grainAnimate && lens.grain > 0)) {
      lastLenses = lenses;
      requestDraw();
    }
  }, false, true);

  refresh = () => {
    targets.forEach((target) => { target.cssKey = ''; });
    requestDraw();
  };
  markReady();
}
