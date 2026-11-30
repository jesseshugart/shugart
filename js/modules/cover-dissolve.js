/**
 * Cover dissolve (Jesse, 2026-11-28): as the black cover (the statement section) rises over the
 * hero while scrolling, its top edge is a ragged band of colored square cells, each holding a
 * random character: solid along the edge, scattering out above it (over the picture) and below it
 * (into the black), so the cover looks decoded onto the picture as it rises. It moves with the
 * cover, builds in as the cover starts to rise and clears as it reaches the top of the screen;
 * scrolling back up runs it backwards.
 *
 * The band's logic (the solid core, the scatter, the squared density against a fixed random
 * threshold per cell) is rebuilt from the Arc library's Character Dissolve Image Reveal
 * (kvs-studio-image-reveal; CodegridPRO, personal use only), its defaults kept. Changed for this
 * page: no pin and no clip-path wipe (the cover's own edge is the wipe); the band follows the
 * cover's top edge; drawn on one canvas instead of a DOM element per cell; it builds and clears.
 *
 * A fixed canvas over the whole window, above the cover and the hero (z-index 3), under the
 * scroll indicator and side lines (.hero-front) and the header. Lengths are shares of the hero's
 * height (the original's section height). Settings are `params`, tuned in the hero panel.
 */
import { gsap } from '../core/setup.js';
import { ASCII_SETS } from './ascii-layer.js';
import { createChase } from '../core/chase.js';
import { heroHold } from './hero-video.js';

/* The characters' blends against their cells: the CSS blend names (canvas takes the same), plus
   'cut out'. */
export const CHAR_BLENDS = ['normal', 'cut out', 'multiply', 'screen', 'overlay', 'darken', 'lighten',
  'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion',
  'hue', 'saturation', 'color', 'luminosity'];

/* Character sets for the panel's drop-down (characters: name): the original's, then the ASCII
   layers' glyph sets, then a few more. Any text works in the Characters box. */
export const DISSOLVE_SETS = {
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@$%&*+=?!<>{}[]': 'Original (letters, digits, symbols)',
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ': 'Letters',
  '0123456789ABCDEF': 'Hex',
  '#@$%&*+=?!<>{}[]': 'Symbols',
  ...ASCII_SETS,
  'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン': 'Katakana',
  '⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠧⠺⠭⠽⠵': 'Braille',
  '▖▗▘▙▚▛▜▝▞▟': 'Quadrants',
};

export const params = {
  on: true,
  // The band (shares of the hero's height).
  spreadAbove: 0.29, // how far it reaches above the edge, over the picture
  spreadBelow: 0.08, // and below it, into the cover
  scatterIntensity: 0.1, // how ragged its edges are
  solidCoreRadius: 0.025, // half the height of its solid middle
  minScatterAtCenter: 0.15, // how ragged it still is there
  visibilityThreshold: 0.55, // lower: fewer cells light up
  offset: 0, // the band's centre against the cover's edge (negative: up)
  // Build and clear (shares of the hero's height risen by the cover's edge).
  // When it shows (Jesse: like the sweeps' markers). The band grows out of the edge from Starts at
  // to Built by, and shrinks back into it from Clears from to Gone by. 'edge height' measures by
  // how far the cover's edge has risen over the hero (0 at rest below the picture, 1 at the top of
  // the screen); 'scroll distance' by screen heights of scroll after the hold (the parallax's
  // start; negative: during the hold).
  timing: 'edge height',
  startAt: 0.125,
  buildBy: 1.58,
  clearFrom: 1.35, // past 1 the edge has gone above the screen (see pastTop)
  goneBy: 1.37,
  scrollStart: 0.04,
  scrollBuilt: 0.15,
  scrollClear: 1.15,
  scrollGone: 1.22,
  // Past the top (Jesse: the band should carry on up the page and play out, not cut off): the
  // black section pins once its edge reaches the top of the screen, so its edge stops there.
  // 'ride on' keeps the band going up with the scroll as if the edge carried on (it leaves the
  // screen whole); 'stop at the top' holds it on the pinned edge.
  pastTop: 'ride on',
  // Expand (Jesse: the band grows over the course of the effect): its reach above and below is
  // multiplied from 1 at Starts at up to `expand` at Gone by (on the chosen measure), along
  // expandEase; expandAbove / expandBelow choose which side grows. 1: no change.
  expand: 3.75,
  expandEase: 'power2.out',
  expandAbove: true,
  expandBelow: true,
  // Crop (Jesse: a hard top edge synced to the cover line, so the band can sit right against it
  // and trail behind as it rides up): nothing is drawn above a line at cropOffset from the cover's
  // edge (shares of the hero's height; negative: up). 'cut through cells' is an exact line;
  // 'whole cells' drops every cell that reaches above it. Push the band down with Offset to put it
  // under the line.
  cropOn: false,
  cropOffset: 0.004,
  // How hard the crop is (Jesse: refining the effect more and more until it is a solid line):
  // 0 lets cells scatter above the line as far as the band reaches (no crop), 1 a solid line;
  // between, the scatter above it tightens toward the line, each cell its own random share.
  cropHard: 1,
  cropCells: 'cut through cells',
  buildEase: 'power2.out', // how it grows
  clearEase: 'power2.out', // how it shrinks
  // Settle (as the sweeps' travel): the band's size eases onto where the scroll puts it over
  // settle seconds, changing speed over settleAccel seconds. Both 0: it follows the scroll exactly.
  settle: 0,
  settleAccel: 0,
  // The cells.
  cellSize: 16, // px
  color: '#0b0b0b',
  textColor: '#707070',
  characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@$%&*+=?!<>{}[]',
  fontScale: 0.5, // the character's size, share of the cell
  bold: false,
  shuffle: 9, // characters picked again this many times a second (0: fixed, as in the original)
  grid: 'cover', // 'screen': the band passes over cells fixed to the window; 'cover': they ride with the edge
  opacity: 1,
  // Blend modes (Jesse): `blend` the whole band against the page beneath it (CSS mix-blend-mode),
  // `charBlend` the characters against their own cells (one of CHAR_BLENDS; 'cut out' punches
  // them out of the cells, so what is beneath shows through).
  blend: 'normal',
  charBlend: 'normal',
};

export function update() {
  // Read every tick; nothing to rebuild.
}

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
// The original's per-cell hash: a fixed value 0 to 1 for a row, column and seed.
const hash = (row, col, seed) => {
  const raw = Math.sin(row * seed + col * (seed * 2.45)) * 43758.5453;
  return raw - Math.floor(raw);
};

export function init() {
  const hero = document.querySelector('.landing-container');
  const cover = document.querySelector('.statement');
  if (!hero || !cover) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'cover-dissolve';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed', top: '0', left: '0', width: '100%', height: '100%',
    pointerEvents: 'none', zIndex: '3',
  });
  const front = document.querySelector('.hero-front');
  if (front) front.before(canvas);
  else document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let drawnKey = '';
  let cleared = true;
  let time = 0;
  const grow = createChase(0); // the band's size, settling (see settle)

  const clear = () => {
    if (cleared) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    cleared = true;
    drawnKey = '';
  };

  gsap.ticker.add((tickTime, deltaMs) => {
    time += Math.min(0.1, (deltaMs || 0) / 1000);
    if (params.on !== true) { clear(); return; }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const H = hero.getBoundingClientRect().height;
    if (!H) { clear(); return; }
    // The cover's edge; riding on (pastTop), the pin's spacer, which keeps scrolling once the
    // section is pinned (during the hold the section is lifted above it, so the higher of the two).
    let edgeTop = cover.getBoundingClientRect().top;
    const spacer = cover.parentElement?.classList.contains('pin-spacer') ? cover.parentElement : null;
    const rideOn = params.pastTop !== 'stop at the top';
    if (rideOn && spacer) edgeTop = Math.min(edgeTop, spacer.getBoundingClientRect().top);

    // How far the edge has risen over the hero: 0 where it rests below the picture (the hero's
    // height down the window, at the page's top), 1 at the top of the screen, past 1 above it.
    const risen = clamp((H - edgeTop) / H, 0, rideOn ? 4 : 1);
    // Where the page is on the chosen measure, and the four marks on it.
    const byScroll = params.timing === 'scroll distance';
    const at = byScroll ? (window.scrollY - (heroHold.start + heroHold.length)) / vh : risen;
    const marks = byScroll
      ? [params.scrollStart, params.scrollBuilt, params.scrollClear, params.scrollGone]
      : [params.startAt, params.buildBy, params.clearFrom, params.goneBy];
    const [start, builtAt, clearAt, goneAt] = marks.map((m) => num(m));
    const easeOf = (name) => {
      const e = gsap.parseEase(name || 'none');
      return typeof e === 'function' ? e : (x) => x;
    };
    const share = (from, to) => (to > from ? clamp((at - from) / (to - from), 0, 1) : (at >= to ? 1 : 0));
    const target = Math.min(easeOf(params.buildEase)(share(start, builtAt)), 1 - easeOf(params.clearEase)(share(clearAt, goneAt)));
    const dt = Math.min(0.1, Math.max(0, (deltaMs || 0) / 1000));
    const built = grow.step(target, dt, {
      catchUp: Math.max(0, num(params.settle)),
      accel: Math.max(0, num(params.settleAccel)),
    });
    if (built <= 0.001) { clear(); return; }

    // The band grows out of the edge as it builds.
    // Expanding over the effect's run (Starts at to Gone by).
    const run = goneAt > start ? clamp((at - start) / (goneAt - start), 0, 1) : 0;
    const widen = 1 + (Math.max(0, num(params.expand, 1)) - 1) * easeOf(params.expandEase)(run);
    const above = Math.max(0.001, num(params.spreadAbove, 0.25)) * built * (params.expandAbove === false ? 1 : widen);
    const below = Math.max(0.001, num(params.spreadBelow, 0.25)) * built * (params.expandBelow === false ? 1 : widen);
    const scatter = num(params.scatterIntensity, 0.15);
    const core = Math.max(0.001, num(params.solidCoreRadius, 0.025)) * built;
    const centre = edgeTop + num(params.offset) * H;
    const cropY = params.cropOn === true ? edgeTop + num(params.cropOffset) * H : -Infinity;
    // How far above the line a cell may still reach (px): none at hardness 1.
    const looseness = 1 - clamp(num(params.cropHard, 1), 0, 1);
    const slack = looseness * (above + Math.abs(scatter)) * H;
    const shuffle = reducedMotion.matches ? 0 : Math.max(0, num(params.shuffle));
    const shuffleTick = shuffle > 0 ? Math.floor(time * shuffle) : 0;

    // Redrawn only when something it shows has changed.
    const key = [vw, vh, Math.round(centre * 2), built.toFixed(3), shuffleTick, JSON.stringify(params)].join('|');
    if (key === drawnKey) return;
    drawnKey = key;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(vw * ratio);
    const h = Math.round(vh * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    cleared = false;
    canvas.style.opacity = String(clamp(num(params.opacity, 1), 0, 1));
    canvas.style.mixBlendMode = params.blend || 'normal';

    drawBand(ctx, { vw, vh, H, centre, above, below, core, shuffleTick, cropY, slack });
  });
}

/* Draws the band of cells around a horizontal line at `centre` (px from the window's top), with
   the cell settings in `params`: `above` / `below` / `core` are shares of `H` (px), as in the
   panel. Exported so other effects draw the same band (page-exit.js): `p` is the settings
   object to read (this module's params by default); `color` and `textColor` override the cells'
   colours. `cropY` and
   `slack` are the crop (see params; none by default). */
export function drawBand(ctx, { vw, vh, H, centre, above, below, core, shuffleTick = 0, cropY = -Infinity, slack = 0, p = params, color = p.color, textColor = p.textColor }) {
  const scatter = num(p.scatterIntensity, 0.15);
  const minScatter = clamp(num(p.minScatterAtCenter, 0.3), 0, 1);
  const threshold = num(p.visibilityThreshold, 0.65);
  const size = Math.max(4, Math.round(num(p.cellSize, 16)));
  const wholeCells = p.cropCells === 'whole cells';
  const outer = cropY - slack; // nothing at all above this
  const chars = Array.from(String(p.characters || '#'));
  // Rows the band can reach (with its scatter), on screen only. The grid is fixed to the window,
  // or rides with the edge ('cover': rows counted from the edge, so each cell keeps its character).
  const reach = (Math.max(above, below) + Math.abs(scatter)) * H;
  const shift = p.grid === 'cover' ? ((centre % size) + size) % size : 0;
  const rowBase = p.grid === 'cover' ? Math.floor(centre / size) : 0;
  const firstRow = Math.max(Math.floor((centre - reach - shift) / size), Math.floor(-shift / size) - 1,
    Number.isFinite(cropY) ? Math.floor((outer - shift) / size) - 1 : -Infinity);
  const lastRow = Math.min(Math.ceil((centre + reach - shift) / size), Math.ceil((vh - shift) / size));
  const columns = Math.ceil(vw / size);
  const cells = [];
  for (let row = firstRow; row <= lastRow; row++) {
    const y = row * size + shift;
    if (y + size <= outer || (wholeCells && y < outer)) continue; // above the crop at its loosest
    const id = row - rowBase; // the cell's row for its hash (fixed to the window, or to the edge)
    const d = (y + size / 2 - centre) / H; // below the centre positive
    const raw = Math.abs(d);
    const strength = clamp(raw / core, minScatter, 1);
    for (let col = 0; col < columns; col++) {
      const scattered = d + (hash(id, col, 269.3) - 0.5) * scatter * strength;
      const n = scattered >= 0 ? scattered / below : -scattered / above;
      if (n >= 1) continue;
      const density = (1 - n) * (1 - n);
      if (density <= hash(id, col, 127.1) * threshold) continue;
      // Above the crop line: each cell may reach its own random share of the slack.
      if (y < cropY) {
        const over = cropY - (wholeCells ? y : y + size); // how far it reaches above the line
        if (over > slack * hash(id, col, 51.7)) continue;
      }
      cells.push(col * size, y, id, col);
    }
  }
  if (!cells.length) return;

  // The crop's hard edge, cutting through the cells it crosses.
  ctx.save();
  if (Number.isFinite(cropY) && !wholeCells) {
    ctx.beginPath();
    ctx.rect(0, outer, vw, Math.max(0, vh - outer));
    ctx.clip();
  }
  ctx.fillStyle = color || '#ff6426';
  for (let i = 0; i < cells.length; i += 4) ctx.fillRect(cells[i], cells[i + 1], size, size);
  const fontSize = Math.max(4, Math.round(size * clamp(num(p.fontScale, 0.7), 0.2, 1.2)));
  ctx.font = `${p.bold === true ? 700 : 500} ${fontSize}px "DM Mono", ui-monospace, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor || '#000';
  ctx.globalCompositeOperation = p.charBlend === 'cut out' ? 'destination-out'
    : !p.charBlend || p.charBlend === 'normal' ? 'source-over' : p.charBlend;
  for (let i = 0; i < cells.length; i += 4) {
    const pick = Math.floor(hash(cells[i + 2] + shuffleTick * 31.7, cells[i + 3], 311.7) * chars.length);
    ctx.fillText(chars[Math.min(chars.length - 1, pick)], cells[i] + size / 2, cells[i + 1] + size / 2 + size * 0.04);
  }
  ctx.restore();
}
