/**
 * The Portfolio transition: from a case study back to the menu (Jesse, 2026-11-29).
 *
 * Clicking the header's Portfolio in a case study opened over the index covers the screen in the
 * case study's own background colour, rising from the bottom, until every element is hidden;
 * then the covered screen fades to the menu's black (menu-to-page.js then hides the layer and the
 * titles unfold). Two looks (`mode`):
 *   wipe      the cover dissolve's band (cover-dissolve.js drawBand) travelling straight up the
 *             screen, solid colour below it
 *   dissolve  no edge: the screen breaks into character cells switching on at random, more and
 *             more, leaning bottom to top (`lean`); each shows its character for a moment
 *             (`decode`) and then goes solid. Two motions (Jesse: so it isn't static):
 *             turbulence, a drifting noise field deciding the order cells come on, so the covered
 *             area billows upward like smoke, tendrils and gaps shifting as it climbs; and
 *             flicker, cells at the front blinking on and off before they settle. Both are worked
 *             out from the transition's own clock, so scrubbing the timeline shows them exactly.
 *
 * On the effects timeline it is the Portfolio tab (sequence 'portfolio', hero-video.js): its
 * clock runs while the transition plays, every setting here can be keyed there (the stopwatches;
 * source 'pageExit' in param-timeline.js), and scrubbing the tab draws the transition at that
 * moment over whatever is on screen (a case study opened from the menu, ideally). `progress`
 * (0 nothing covered, 1 all covered) and `black` (0 the page's colour, 1 the end colour) are the
 * two drivers: unless keyed they follow the timing below; keyed, the keys shape them.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { drawBand, DISSOLVE_SETS } from './cover-dissolve.js';
import { sequence, registerSequence } from './hero-video.js';
import { timeline } from './hero-glitch.js';
import { isAnimated, baseValue } from './param-timeline.js';
import { createNoise } from '../core/noise.js';

export const EXIT_MODES = ['wipe', 'dissolve'];
export { DISSOLVE_SETS };

export const params = {
  mode: 'dissolve',
  // Timing (seconds from the click), used for progress and black unless they are keyed.
  riseTime: 2, // nothing covered to all covered
  riseEase: 'sine.inOut',
  blackDelay: 0, // after the rise, before the colour starts turning
  blackTime: 1, // the page's colour to the end colour
  blackEase: 'power2.inOut',
  // The drivers (0 to 1): key them on the Portfolio tab to shape the transition by hand.
  progress: 0,
  black: 0,
  endColor: '#0d0d0d', // the menu's black
  // Cells (both looks)
  cellSize: 16,
  textColor: '#696969',
  characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@$%&*+=?!<>{}[]',
  bold: false,
  fontScale: 0.5,
  shuffle: 9, // characters picked again this many times a second
  charBlend: 'normal',
  // The cells over the case study (CSS mix-blend-mode on the canvas). Anything but normal lets the
  // page show through, so the screen no longer ends plain until it has turned black.
  cellBlend: 'normal',
  // Wipe: the band (shares of the screen's height), as the cover dissolve's
  spreadAbove: 0.29,
  spreadBelow: 0.08,
  scatterIntensity: 0.1,
  solidCoreRadius: 0.025,
  minScatterAtCenter: 0.15,
  visibilityThreshold: 0.55,
  grid: 'cover',
  // Dissolve
  lean: 0.7, // 0 evenly random over the screen, 1 strictly row by row from the bottom
  decode: 0.15, // how long each cell shows its character before going solid (share of the run)
  // Dissolve: turbulence, a drifting noise field deciding the order cells come on
  turbulenceOn: true,
  turbulence: 0.45, // how much the clouds bend the order (0 none, 1 the clouds alone)
  turbulenceSize: 260, // the clouds' size (px)
  turbulenceDetail: 0.5, // a second, finer layer of cloud (0 none)
  turbulenceRise: 0.25, // how fast the clouds drift up (screen heights a second)
  turbulenceChange: 0.4, // how fast they change shape (per second)
  // Dissolve: flicker, cells at the front blinking before they settle
  flickerOn: true,
  flicker: 0.4, // share of the front's cells blinking at any moment
  flickerRate: 14, // blinks a second
  flickerReach: 0.06, // how far ahead of the covered area cells blink on (share of the run)
};

export function update() {
  // Read every frame; nothing to rebuild.
}

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const hash = (row, col, seed) => {
  const raw = Math.sin(row * seed + col * (seed * 2.45)) * 43758.5453;
  return raw - Math.floor(raw);
};
const noise3 = createNoise(17);
const easeOf = (name) => {
  const e = gsap.parseEase(name || 'none');
  return typeof e === 'function' ? e : (x) => x;
};

/* The length (s): when the last thing stops changing. A driver that is keyed ends with its keys,
   so its timing settings don't count (2026-11-30, Jesse: with To black keyed at 1, the black time
   kept the screen waiting 1.45 s after it was covered). A timing setting that is itself keyed
   counts at its last key's value. */
export function length(timeline = null) {
  const tracks = timeline?.portfolio || {};
  const keyed = (key) => tracks[`prop:pageExit.${key}`]?.length > 0;
  const setting = (key, fallback) => {
    const keys = tracks[`prop:pageExit.${key}`];
    return num(keys?.length ? keys[keys.length - 1].v : baseValue('pageExit', key), fallback);
  };
  let last = 0;
  Object.values(tracks).forEach((keys) => keys?.forEach((k) => { last = Math.max(last, k.t); }));
  const rise = setting('riseTime', 2);
  const riseEnd = keyed('progress') ? 0 : rise;
  const blackEnd = keyed('black') ? 0 : rise + Math.max(0, setting('blackDelay', 0)) + setting('blackTime', 1);
  return Math.max(last, riseEnd, blackEnd);
}

// The drivers at time t (s): keyed (param-timeline sets params) or from the timing.
function drivers(t) {
  const rise = Math.max(0.01, num(params.riseTime, 2));
  const progress = isAnimated('pageExit', 'progress')
    ? num(params.progress)
    : easeOf(params.riseEase)(clamp(t / rise, 0, 1));
  const from = rise + Math.max(0, num(params.blackDelay));
  const black = isAnimated('pageExit', 'black')
    ? num(params.black)
    : easeOf(params.blackEase)(clamp((t - from) / Math.max(0.01, num(params.blackTime, 1)), 0, 1));
  return { progress: clamp(progress, 0, 1), black: clamp(black, 0, 1) };
}

/* A canvas over `parent` that draws the transition at any moment: draw(t) for time t (s). */
function createVeil(parent, colour) {
  const canvas = document.createElement('canvas');
  canvas.className = 'page-exit';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: parent === document.body ? '45' : '5',
    pointerEvents: 'auto',
  });
  parent.append(canvas);
  const ctx = canvas.getContext('2d');
  const mix = (b) => gsap.utils.interpolate(colour, params.endColor || '#0b0b0b')(b);

  function draw(t) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(vw * ratio);
    const h = Math.round(vh * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const { progress, black } = drivers(t);
    canvas.style.mixBlendMode = params.cellBlend || 'normal';
    const fill = mix(black);
    const shuffle = reducedMotion ? 0 : Math.max(0, num(params.shuffle));
    const shuffleTick = shuffle ? Math.floor(t * shuffle) : 0;
    const size = Math.max(4, Math.round(num(params.cellSize, 16)));
    const chars = Array.from(String(params.characters || '#'));

    if (params.mode === 'dissolve') {
      if (progress <= 0) return;
      const decode = Math.max(0.001, num(params.decode, 0.15));
      const lean = clamp(num(params.lean, 0.7), 0, 1);
      // Flicker reaches ahead of the covered area, so the run is stretched to end with every
      // cell solid at progress 1.
      const flickering = params.flickerOn !== false && num(params.flicker) > 0 && !reducedMotion;
      const reach = flickering ? Math.max(0, num(params.flickerReach, 0.06)) : 0;
      const p = progress * (1 + decode) - reach * (1 - progress);
      const blink = Math.floor(t * Math.max(0, num(params.flickerRate, 14)));
      const flicker = clamp(num(params.flicker, 0.4), 0, 1);
      // Turbulence: the clouds, drifting up and changing shape with time.
      const turbulent = params.turbulenceOn !== false && num(params.turbulence) > 0;
      const turb = clamp(num(params.turbulence, 0.45), 0, 1);
      const cloud = Math.max(20, num(params.turbulenceSize, 260));
      const detail = Math.max(0, num(params.turbulenceDetail, 0.5));
      const rise = num(params.turbulenceRise, 0.25) * vh * t;
      const change = num(params.turbulenceChange, 0.4) * t;
      const solid = [];
      const lit = [];
      const columns = Math.ceil(vw / size);
      const rows = Math.ceil(vh / size);
      for (let row = 0; row < rows; row++) {
        const y = row * size + size / 2;
        const fromBottom = 1 - y / vh; // 0 at the bottom, 1 at the top
        for (let col = 0; col < columns; col++) {
          let value = lean * fromBottom + (1 - lean) * hash(row, col, 127.1);
          if (turbulent) {
            const x = col * size + size / 2;
            let n = noise3(x / cloud, (y + rise) / cloud, change);
            if (detail) n = (n + detail * noise3(x * 2.3 / cloud, (y + rise) * 2.3 / cloud, change * 1.7 + 9)) / (1 + detail);
            value += turb * (clamp(n * 0.5 + 0.5, 0, 1) - value); // toward the clouds' own order
          }
          const age = (p - value) / decode;
          if (age <= 0) {
            // Just ahead of the covered area: some cells blink on.
            if (reach && age > -reach / decode && hash(row + blink * 7.3, col, 53.9) < flicker * (1 + age * decode / reach)) {
              lit.push(col * size, row * size, row, col);
            }
            continue;
          }
          if (age >= 1) solid.push(col * size, row * size);
          // Coming on: some blink off for a moment, fewer as they settle.
          else if (flickering && hash(row + blink * 7.3, col, 91.7) < flicker * (1 - age)) continue;
          else lit.push(col * size, row * size, row, col);
        }
      }
      ctx.fillStyle = fill;
      for (let i = 0; i < solid.length; i += 2) ctx.fillRect(solid[i], solid[i + 1], size, size);
      for (let i = 0; i < lit.length; i += 4) ctx.fillRect(lit[i], lit[i + 1], size, size);
      if (!lit.length) return;
      const fontSize = Math.max(4, Math.round(size * clamp(num(params.fontScale, 0.5), 0.2, 1.2)));
      ctx.font = `${params.bold === true ? 700 : 500} ${fontSize}px "DM Mono", ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = params.textColor || '#707070';
      ctx.globalCompositeOperation = params.charBlend === 'cut out' ? 'destination-out'
        : !params.charBlend || params.charBlend === 'normal' ? 'source-over' : params.charBlend;
      for (let i = 0; i < lit.length; i += 4) {
        const pick = Math.floor(hash(lit[i + 2] + shuffleTick * 31.7, lit[i + 3], 311.7) * chars.length);
        ctx.fillText(chars[Math.min(chars.length - 1, pick)], lit[i] + size / 2, lit[i + 1] + size / 2 + size * 0.04);
      }
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    // Wipe: the band from below the screen to past its top, solid below it.
    const H = vh;
    const above = Math.max(0.001, num(params.spreadAbove, 0.25));
    const below = Math.max(0.001, num(params.spreadBelow, 0.25));
    const core = Math.max(0.001, num(params.solidCoreRadius, 0.025));
    const scatter = Math.abs(num(params.scatterIntensity, 0.1));
    const startY = vh + (below + scatter) * H;
    const endY = -(above + scatter) * H;
    const y = startY + (endY - startY) * progress;
    ctx.fillStyle = fill;
    const top = Math.max(0, y);
    if (top < vh) ctx.fillRect(0, top, vw, vh - top);
    if (progress > 0 && progress < 1) {
      drawBand(ctx, { vw, vh, H, centre: y, above, below, core, shuffleTick, color: fill, textColor: params.textColor, p: params });
    }
  }

  return { canvas, draw, remove: () => canvas.remove() };
}

// The sequence the effects timeline was on before (restored after the transition).
let saved = null;
const enterSequence = (duration, preview) => {
  saved ??= { name: sequence.name, start: sequence.start, duration: sequence.duration };
  sequence.name = 'portfolio';
  sequence.start = gsap.ticker.time;
  sequence.duration = duration;
  sequence.preview = preview;
};
const leaveSequence = () => {
  if (!saved) return;
  sequence.name = saved.name;
  sequence.start = saved.start;
  sequence.duration = saved.duration;
  sequence.preview = null;
  saved = null;
};

/* Plays the transition over `parent` (the case study's layer), starting from `colour` (the case
   study's background). Resolves once it has finished: the screen is all the end colour. */
export function play(parent, colour) {
  const veil = createVeil(parent, colour);
  const total = reducedMotion ? 0.6 : length(timeline);
  enterSequence(total, null);
  return new Promise((resolve) => {
    const start = gsap.ticker.time;
    const tick = () => {
      const t = reducedMotion
        ? (gsap.ticker.time - start) * (length(timeline) / 0.6)
        : gsap.ticker.time - start;
      veil.draw(t);
      if (gsap.ticker.time - start >= total) {
        gsap.ticker.remove(tick);
        veil.draw(length(timeline));
        leaveSequence();
        resolve(veil);
      }
    };
    gsap.ticker.add(tick);
  });
}

/* Preview for the effects timeline's Portfolio tab: drawn over the case study open over the index,
   else over the page, redrawn every frame (after param-timeline has set the keyed settings), and
   removed when the preview ends. */
let preview = null;
const previewTick = () => preview?.draw(sequence.preview ?? 0);
registerSequence('portfolio', {
  start() {
    const layer = document.querySelector('.page-layer');
    const main = layer?.querySelector('main');
    const colour = main ? getComputedStyle(main).backgroundColor : '#fafafa';
    preview?.remove();
    preview = createVeil(layer || document.body, colour);
    preview.canvas.style.pointerEvents = 'none'; // the panels and the page stay usable
    enterSequence(length(timeline), 0);
    gsap.ticker.add(previewTick);
    return { duration: length(timeline) };
  },
  seek(time) {
    sequence.preview = Math.max(0, time);
  },
  end() {
    gsap.ticker.remove(previewTick);
    preview?.remove();
    preview = null;
    leaveSequence();
  },
});
