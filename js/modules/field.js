/**
 * The field (FIELD-BRIEF.md): the statement scene's shared illustration
 *
 * Columns and rows of short flat dashes on one plane. Around a focus point the plane is
 * disrupted: it stretches apart (opening the middle), bulges out of its flat, and its dashes
 * turn (by default fanning out from the focus, as in the reference). The most disrupted row
 * can turn the accent red. The whole plane sits in 3D and can be turned, tilted and seen with
 * any amount of perspective.
 *
 * The dashes behave as marks on one connected sheet: each follows its target position and
 * angle on a spring, and dashes further from the focus respond later, so a change rolls
 * across the field rather than snapping. The pattern itself holds still; what moves on its
 * own is the sheet: slow waves roll through it (the dashes ride and tilt with the surface)
 * and it tilts gently forward and back (around X), all scaled by one idle intensity.
 *
 * This module takes a state (the control values) and draws; it knows nothing about scrolling
 * or keyframes.
 *
 *   const field = createField(container);
 *   field.set({ focusY: -0.2, strength: 0.8 });
 */

import * as THREE from 'three';
import { gsap, reducedMotion } from '../core/setup.js';
import { createNoise } from '../core/noise.js';
import { site } from '../core/site.js';

/* Every control, with defaults that reproduce the Magnetic reference. Units: one dash length. */
export const DEFAULTS = {
  // The dashes on or off everywhere (not keyframed); the layers behind them still draw. The
  // page can also hide them for a while with hideLines (the project menu does).
  linesOn: true,

  // The grid (counts can change between keyframes: dashes fade in and out at the edges)
  columns: 8,
  rows: 44,
  dashLength: 1,
  dashThickness: 0.04,
  gapX: 0.17,           // between columns
  rowPitch: 0.2,        // between rows
  dashAngle: 0,         // every dash turned by this many degrees
  dashRotateX: 0,       // every dash turned in 3D around its own length (thinner, like a blind's slat), degrees
  dashRotateY: 0,       // and around its middle (shorter), degrees

  // Shape (the panel's Shape choice sets these; between keyframes they glide, so shapes morph)
  shapeRect: 0,         // 0 lines, 1 rectangles: lines thicken to rectHeight of their length
  rectHeight: 0.3,      // a rectangle's height, as a share of its length
  dot: 0,               // 1 squares of dotSize
  dotSize: 0.18,

  // Patterns: how much of each is in effect, 0 to 1. A keyframe usually has one at 1 (the
  // panel's Pattern choice); between keyframes they blend, so one pattern morphs into another.
  // Named after Jesse's references in references/alide-one/line patterns/.
  patFan: 1,            // Magnetic: dashes turn around a focus, rows spread apart (magnetic.webp)
  patFlow: 0,           // Wave: every dash follows a smooth current (wave.png)
  patPack: 0,           // Separation: rows cluster at a different height in each column (random-localized-separation.png)
  patWeight: 0,         // DNA: dashes swell in thickness along waves (dna.png)
  patStatic: 0,         // Static: each column's rows start a little lower than the last (static-pattern.png)
  patFace: 0,           // Face: the Wave's current, with regions of checkered squares (face.png)
  patLand: 0,           // Terrain: the sheet raised into a natural landscape (terrain-map.png)
  patLength: 0,         // Gradient waves: dashes lengthen along waves until they join into lines (vertical gradient-waves.png)
  patImage: 0,          // Image contours: an image redrawn by the dashes (the project menu's backgrounds; setImage)

  // Wave (also turns the dashes in Face)
  flowAmount: 1,        // how far dashes turn, 1 = a quarter turn
  flowAngle: 35,        // direction the current runs, degrees
  flowWavelength: 34,   // in dash lengths
  flowCurl: 0.3,        // how much the waves bend into S-curves
  flowPhase: 0,         // slides the waves along (keyframe it to move them)

  // Separation
  packAmount: 0.45,     // how tightly rows cluster
  packWidth: 0.42,      // a cluster's height, as a share of the grid's
  packAngle: 25,        // the clusters' general slope across the columns, degrees
  packScatter: 0.35,    // each column's cluster moved up or down at random, as a share of the grid's height
  packJitter: 0.35,     // dashes in a cluster shortened at random
  packShift: 0,         // and slid along their row at random (off: Jesse wants the columns kept straight)

  // DNA
  weightAmount: 2.4,    // how much thicker at the crest of a wave (times)
  weightAngle: -50,     // direction of the waves, degrees
  weightWavelength: 9,  // in dash lengths
  weightSharpness: 1.5, // narrower crests above 1
  weightPhase: 0,

  // Static
  staticDrift: 0.3,     // each column's rows start this share of a row lower than the last
  staticSpread: 0.3,    // rows sparser on the left and denser on the right (negative: the other way)

  // Face
  faceAngle: 30,        // direction of the squares' regions, degrees
  faceWavelength: 16,   // size of the regions, in dash lengths
  faceCurl: 0.8,        // how much the regions swirl
  faceCoverage: 0.5,    // share of the field in squares
  faceSoftness: 0.15,   // how gradually dashes turn into squares at a region's edge
  faceSquare: 0.7,      // a square's size, as a share of its cell

  // Terrain
  landHeight: 2.5,      // height of the landscape, in dash lengths
  landScale: 7,         // size of its hills, in dash lengths
  landDetail: 0.5,      // smaller hills on the big ones: 0 smooth, 1 rugged
  landOffsetX: 0,       // slides the landscape (keyframe it to move across the land)
  landOffsetY: 0,

  // Gradient waves (a dash's length is the share of its cell it fills: at a crest it fills the
  // whole cell, so neighbours join into one line)
  lengthAngle: 30,      // direction of the waves, degrees
  lengthWavelength: 8,  // in dash lengths
  lengthCurl: 0.35,     // how much the bands bend into S-curves
  lengthMin: 0.2,       // the shortest dash, in a trough, as a share of its cell
  lengthSharpness: 1,   // above 1: narrower joined bands, more broken lines
  lengthPhase: 0,       // slides the waves along (keyframe it to move them)
  lengthJitter: 0.4,    // broken dashes shortened at random (none where they join)
  lengthStagger: 0.5,   // each line slid along at random, so the breaks don't line up across lines

  // Image contours (the image comes from setImage; with none, this pattern has no effect)
  imageLift: 1.5,       // each row lifted by the brightness under it, in rows: contour lines, face-on
  imageHeight: 0,       // the sheet raised by brightness, in dash lengths: a relief, seen when tilted
  imageWeight: 1.2,     // dashes thicker where it's bright (times)
  imageFill: 0.4,       // dashes shortened where it's dark, 1 gone in black: the lines break up
  imageAuto: true,      // each picture's own darkest and brightest parts become black and white first
  imageDetail: 0.6,     // 0 soft (only the big shapes), 1 every detail of the picture
  imageBlack: 0.05,     // levels: brightness at or under this counts as black
  imageWhite: 0.85,     // and at or over this as white
  imageGamma: 1,        // over 1 darker mid-tones, under 1 lighter
  imageLevels: 0,       // 0 smooth, else this many steps: terraces, like a contour map's bands
  imageInvert: false,   // dark lifts instead of bright
  imageZoom: 1,         // the image scaled within the field (it covers the field at 1)
  imageX: 0,            // and slid, -1 to 1
  imageY: 0,

  // Glyphs (a layer behind the dashes: the picture from setImage redrawn as characters, one per
  // cell, picked by brightness from glyphChars, darkest first; references/ascii/glyph-style.png)
  glyphAmount: 0,       // the layer's strength, 0 off to 1 (keyframe it to bring the glyphs in)
  glyphEffect: 1,       // 0 the original picture (or video) untouched, 1 the full glyph treatment;
                        // between, the glyphs fade in over the picture as it fades down
  glyphChars: '.=1/0',  // the ramp, darkest to brightest (a space is an empty cell)
  glyphSize: 14,        // a cell's height, in CSS pixels
  glyphAspect: 0.62,    // a cell's width, as a share of its height
  glyphBold: true,
  glyphAuto: true,      // the picture's own darkest and brightest parts become black and white first
  glyphBlack: 0.05,     // levels: at or under this counts as black
  glyphWhite: 0.85,     // and at or over this as white
  glyphGamma: 1,        // over 1 darker mid-tones
  glyphInvert: false,
  glyphCutoff: 0.15,    // cells darker than this stay empty: the background drops out
  glyphDim: 0.06,       // share of cells drawn dimmer at any moment (changing over time)
  glyphDimLevel: 0.35,  // how bright a dimmed cell is
  glyphFlicker: 0.03,   // share of cells switched to a neighbouring glyph at each change
  glyphRate: 6,         // changes a second (flicker and dimming)
  glyphSwap: 0.6,       // seconds a new picture takes to replace the last
  glyphFps: 0,          // a video picture: glyph updates a second (0 every video frame; 8 to 15 steps like a terminal)
  glyphZoom: 1,         // the picture within the screen (it covers the screen at 1)
  glyphX: 0,            // and slid, -1 to 1
  glyphY: 0,
  glyphColor: '#e8e8e8',
  // Dots mode (references/ascii/shape-1-shadows.png): each cell, square, is one dot, on or off
  // by a dither of the brightness, so brightness reads as how many dots are on.
  glyphMode: 'glyphs',  // glyphs (characters) | dots
  glyphDither: 'ordered', // ordered (a regular 8 by 8 pattern) | random (scattered)
  glyphDotSize: 0.6,    // a dot's size, as a share of its cell
  glyphDotRound: 0,     // 0 square, 1 round
  glyphDotScale: 0,     // 0 dots on or off (dither), 1 every dot sized by brightness (halftone)

  // Magnetic (the disruption around the focus)
  focusX: 0,            // -1 (left edge) to 1 (right edge)
  focusY: -0.12,        // -1 (bottom) to 1 (top)
  strength: 1,          // how far dashes turn: 1 points them along their line to the focus
  reachX: 2,            // share of the half-width affected (above 1 reaches every column)
  reachY: 0.62,         // share of the half-height affected: the slice
  falloff: 1.5,         // edge of the slice: under 1 a plateau with a sharp edge, over 1 a soft peak
  spreadY: 0.6,         // how far rows are pushed apart from the focus row (opens the middle)
  spreadX: 0,           // the same, sideways
  bulge: 0,             // how far the disrupted area lifts out of the plane
  behavior: 'fan',      // fan | mirror | swirl (how Magnetic turns dashes)

  // Height
  terrain: 0,           // tension becomes height (in dash lengths), so every pattern raises its
                        // heaviest parts into peaks, ridges and dunes
  drape: 1,             // dashes tilt to lie along the slope under them (0 stay level)

  // The red accent
  redOn: true,
  redThreshold: 0.6,    // how much tension (0 to 1, where the pattern is heaviest) before a dash turns red
  redExtent: 0,         // softness: how gradually red fades in at that edge
  redScatter: 0.15,     // random red, where the pattern itself is random (Separation's clusters, Static)
  redStrength: 1,       // how red, at most

  // The plane in space
  rotateX: 0,           // degrees
  rotateY: 0,
  rotateZ: 0,
  perspective: 0,       // 0 flat (like the reference) to 1 deep
  fieldHeight: 0.5,     // the field's height, as a share of the screen's
  fieldWidth: 0.4,      // its width, as a share of the screen's (used when proportions aren't constrained)
  constrain: true,      // keep the grid's own proportions: the width follows the height
  scale: 1,             // multiplies both
  positionX: 0,         // -1 to 1 of the view
  positionY: 0,

  // How it moves
  response: 2.2,        // how quickly dashes follow (spring frequency, per second)
  bounce: 0.25,         // overshoot: 0 none, towards 1 springy
  ripple: 1.2,          // how much later dashes far from the focus respond

  // The cursor: over the field, the focus trails it on a spring
  cursorOn: true,
  cursorFollow: 1.1,    // how quickly the focus catches up (spring frequency, per second)
  cursorMomentum: 0.35, // how much it carries on and overshoots: 0 none, towards 1 a lot
  cursorBoost: 0,       // extra strength while the cursor moves fast (0 off)

  // Idle: the sheet moves on its own; the pattern on it holds still
  idleIntensity: 0.5,   // master: 0 still, 1 full
  swayAmount: 6,        // degrees the plane tilts forward and back (around X), at full intensity
  undulation: 0.5,      // height of the waves rolling through the sheet, at full intensity
  waveSize: 6,          // wavelength, in dash lengths
  idleSpeed: 0.25,      // how fast the sheet moves

  // Colour (the site's background shows through)
  lineColor: '#a19fa0',
  redColor: '#bb3838',
  opacity: 1,           // the whole field: 0 hidden (an intro can fade it in)
  // The carousel's pace (statement-carousel.js PACE_DEFAULTS), kept with the field's settings so the
  // Field panel can tune and save it; the field itself doesn't read these. Not keyframed.
  carouselSlide: 3,     // screen heights of scrolling per slide
  carouselWipe: 1,      // seconds a slide change takes
  carouselWipeEase: 'power4.inOut',
  // The project menu's scrim (2026-11-30, Jesse): the gradient that darkens behind the titles while a
  // project is hovered (.project-menu__scrim), applied by field-scene.js. Kept with the field's
  // settings so the Field panel can tune and save it; the field doesn't read these. Not keyframed.
  // Three stops along scrimAngle (CSS degrees, 90 left to right): scrimAlpha1 at 0, scrimAlpha2 at
  // scrimMidAt %, clear (0) from scrimEndAt %; scrimFade seconds to fade in and out on hover.
  scrimOn: true,
  scrimColor: '#0b0b0b',
  scrimAngle: 90,
  scrimAlpha1: 0.85,
  scrimAlpha2: 0.6,
  scrimMidAt: 45,
  scrimEndAt: 75,
  scrimFade: 0.6,
  // The carousel's background (Jesse): the canvas, behind every slide, cleared to this colour at
  // this opacity (0: transparent, the statement section's black shows through). Keyframeable, so
  // it can change from slide to slide; not faded by `opacity`.
  bgColor: '#0b0b0b',
  bgOpacity: 0,
  // Background gradient (Jesse): its own layer over the background colour, under the glyphs and
  // dashes, every part keyframeable across the scroll. gradOpacity 0 leaves it out. Both types are
  // placed by gradX, gradY (0 to 1 across and up). Linear runs along gradAngle (degrees, 0 left to
  // right, 90 bottom to top) through that point, from gradStart to gradEnd (% of the way across
  // the screen at that angle). Radial runs from that point out to gradRadius (a share of the
  // screen's diagonal), stretched by gradStretch along gradAngle (an ellipse; 1 a circle),
  // gradStart and gradEnd its stops. Each end has its colour and opacity; gradDither breaks up
  // banding.
  gradOpacity: 0,
  gradType: 'linear',
  gradColor1: '#0b0b0b',
  gradAlpha1: 1,
  gradColor2: '#2a1414',
  gradAlpha2: 1,
  gradAngle: 90,
  gradStart: 0,
  gradEnd: 100,
  gradX: 0.5,
  gradY: 0.5,
  gradRadius: 0.6,
  gradStretch: 1,
  // Against banding (an 8-bit screen has 256 steps per channel, so a slow dark gradient shows
  // them as stripes): gradDither adds under a level of fine noise (in levels of 255), its pattern
  // gradDitherType ('interleaved', a gradient noise that spreads evenly with no clumps, the best
  // at hiding steps; 'random'; 'triangular', two randoms summed, even at every brightness),
  // changing every frame with gradDitherAnimate so the eye averages it. gradGrain is visible
  // grain on top (a share of full brightness), gradGrainSize its size in px, gradGrainAnimate
  // moving it. gradEase shapes the run between the stops ('smooth' leaves no hard line where it
  // meets its solid ends). gradSpace is where the colours mix: 'srgb' as CSS does, 'linear'
  // light, or 'oklab' (perceptually even steps, no muddy middle).
  gradDither: 1,
  gradDitherType: 'interleaved',
  gradDitherAnimate: true,
  gradGrain: 0,
  gradGrainSize: 1,
  gradGrainAnimate: true,
  gradEase: 'linear',
  gradSpace: 'srgb',
};

export const GRADIENT_TYPES = ['linear', 'radial'];
export const GRADIENT_DITHERS = ['interleaved', 'random', 'triangular'];
export const GRADIENT_EASES = ['linear', 'smooth', 'ease in', 'ease out'];
export const GRADIENT_SPACES = ['srgb', 'linear', 'oklab'];

/* Controls that stay the same for the whole scene and aren't part of keyframes: how dashes
   move, and the cursor. */
export const GLOBAL_KEYS = ['linesOn', 'response', 'bounce', 'ripple', 'cursorOn', 'cursorFollow', 'cursorMomentum', 'cursorBoost', 'carouselSlide', 'carouselWipe', 'carouselWipeEase',
  'scrimOn', 'scrimColor', 'scrimAngle', 'scrimAlpha1', 'scrimAlpha2', 'scrimMidAt', 'scrimEndAt', 'scrimFade'];

export const BEHAVIORS = ['fan', 'mirror', 'swirl'];

export const PATTERNS = ['fan', 'flow', 'pack', 'weight', 'static', 'face', 'land', 'length', 'image'];
export const PATTERN_KEYS = {
  fan: 'patFan', flow: 'patFlow', pack: 'patPack', weight: 'patWeight', static: 'patStatic', face: 'patFace', land: 'patLand',
  length: 'patLength', image: 'patImage',
};
export const PATTERN_NAMES = {
  fan: 'Magnetic', flow: 'Wave', pack: 'Separation', weight: 'DNA', static: 'Static', face: 'Face', land: 'Terrain',
  length: 'Gradient waves', image: 'Image contours',
};

// Character sets for Glyphs, darkest first (the panel's Glyph set choice; any text works).
export const GLYPH_MODES = { glyphs: 'Glyphs (characters)', dots: 'Dots (shape-1-shadows)' };
export const GLYPH_DITHERS = { ordered: 'Ordered (a regular pattern)', random: 'Random (scattered)' };

export const GLYPH_SETS = {
  '.=1/0': 'Shard (glyph-style)',
  '.:-=+*#%@': 'Classic ASCII',
  '.,:;irsXA253hMHGS#9B&@': 'Long ASCII ramp',
  '01': 'Binary',
  '.0123456789': 'Digits',
  '.-+x#': 'Plus and cross',
  '\u00b7\u2219\u2022\u25cf': 'Dots',
  '\u2591\u2592\u2593\u2588': 'Blocks',
  '.\u2500\u253c\u2588': 'Box lines',
  '.:/\\|_-=': 'Slashes',
};

// Shapes: the panel's Shape choice, as the amounts it sets.
export const SHAPES = { line: { shapeRect: 0, dot: 0 }, rectangle: { shapeRect: 1, dot: 0 }, square: { shapeRect: 0, dot: 1 } };

/* Each pattern alone, set up to look like its reference: the grid, the pattern's own controls,
   and anything else the image needs (DNA is the grid turned a quarter turn; Terrain is tilted
   back in perspective). A starting point. */
const ONLY = (name) => Object.fromEntries(PATTERNS.map((p) => [PATTERN_KEYS[p], p === name ? 1 : 0]));
const FLAT = {
  dashAngle: 0, dashRotateX: 0, dashRotateY: 0, shapeRect: 0, dot: 0,
  rotateX: 0, rotateY: 0, rotateZ: 0, perspective: 0, bulge: 0, terrain: 0, spreadX: 0, spreadY: 0,
};
export const REFERENCE_LOOKS = {
  fan: {
    ...FLAT, ...ONLY('fan'),
    columns: 8, rows: 44, dashLength: 1, dashThickness: 0.04, gapX: 0.17, rowPitch: 0.2,
    focusX: 0, focusY: -0.12, strength: 1, reachX: 2, reachY: 0.62, falloff: 1.5, spreadY: 0.6, behavior: 'fan',
  },
  flow: {
    ...FLAT, ...ONLY('flow'),
    columns: 20, rows: 21, dashLength: 0.75, dashThickness: 0.06, gapX: 0.5, rowPitch: 1.2,
    focusX: 0, focusY: 0, flowAmount: 1, flowAngle: 35, flowWavelength: 34, flowCurl: 0.3, flowPhase: 0,
  },
  pack: {
    ...FLAT, ...ONLY('pack'),
    columns: 9, rows: 64, dashLength: 1, dashThickness: 0.05, gapX: 0.15, rowPitch: 0.16,
    focusX: 0, focusY: 0, packAmount: 0.45, packWidth: 0.42, packAngle: 25, packScatter: 0.35, packJitter: 0.35, packShift: 0,
  },
  weight: {
    ...FLAT, ...ONLY('weight'),
    rotateZ: 90,
    columns: 6, rows: 26, dashLength: 1.4, dashThickness: 0.07, gapX: 0.3, rowPitch: 0.3,
    focusX: 0, focusY: 0, weightAmount: 2.4, weightAngle: -50, weightWavelength: 9, weightSharpness: 1.5, weightPhase: 0,
  },
  static: {
    ...FLAT, ...ONLY('static'), shapeRect: 1, rectHeight: 0.3,
    columns: 20, rows: 20, dashLength: 0.95, dashThickness: 0.05, gapX: 0.12, rowPitch: 0.75,
    focusX: 0, focusY: 0, staticDrift: 0.3, staticSpread: 0.3,
  },
  face: {
    ...FLAT, ...ONLY('face'),
    columns: 30, rows: 40, dashLength: 0.3, dashThickness: 0.06, gapX: 0.2, rowPitch: 0.5,
    focusX: 0, focusY: 0, flowAmount: 0.8, flowAngle: 20, flowWavelength: 22, flowCurl: 0.7, flowPhase: 0,
    faceAngle: 30, faceWavelength: 16, faceCurl: 0.8, faceCoverage: 0.5, faceSoftness: 0.15, faceSquare: 0.7,
  },
  land: {
    ...FLAT, ...ONLY('land'),
    rotateX: -62, perspective: 0.5, drape: 1, fieldHeight: 0.4, constrain: true, scale: 1,
    columns: 64, rows: 36, dashLength: 0.3, dashThickness: 0.02, gapX: 0, rowPitch: 0.3,
    focusX: 0, focusY: 0, landHeight: 2.5, landScale: 7, landDetail: 0.5, landOffsetX: 0, landOffsetY: 0,
  },
  // Turned a quarter turn: each grid row is one vertical line on screen, its dashes end to end.
  length: {
    ...FLAT, ...ONLY('length'),
    rotateZ: 90, fieldHeight: 0.78, constrain: true, scale: 1,
    columns: 24, rows: 48, dashLength: 0.6, dashThickness: 0.11, gapX: 0, rowPitch: 0.3,
    focusX: 0, focusY: 0, lengthAngle: 30, lengthWavelength: 8, lengthCurl: 0.35, lengthMin: 0.2, lengthSharpness: 1,
    lengthPhase: 0, lengthJitter: 0.4, lengthStagger: 0.5,
  },
  // Many thin rows of joined dashes across the screen, each lifted by the picture: contour lines.
  image: {
    ...FLAT, ...ONLY('image'),
    fieldHeight: 0.8, fieldWidth: 0.9, constrain: false, scale: 1, positionX: 0, positionY: 0,
    columns: 120, rows: 64, dashLength: 0.25, dashThickness: 0.025, gapX: 0, rowPitch: 0.25,
    focusX: 0, focusY: 0, drape: 1,
    imageLift: 1.5, imageHeight: 0, imageWeight: 1.2, imageFill: 0.4, imageAuto: true, imageDetail: 0.6,
    imageBlack: 0.05, imageWhite: 0.85,
    imageGamma: 1, imageLevels: 0, imageInvert: false, imageZoom: 1, imageX: 0, imageY: 0,
  },
};

const hash = (c, r, s = 0) => {
  const v = Math.sin(c * 127.1 + r * 311.7 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// A dash looks the same turned half a turn: keep angles within a quarter turn of flat.
const fold = (a) => {
  let r = a % Math.PI;
  if (r > Math.PI / 2) r -= Math.PI;
  if (r < -Math.PI / 2) r += Math.PI;
  return r;
};

export function createField(container, initial = {}) {
  const state = { ...DEFAULTS, ...initial };

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(1, 1, 0.1, 1000);
  const plane = new THREE.Group(); // the field's sheet: turned and placed as a whole
  scene.add(plane);

  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true });
  const quad = new THREE.PlaneGeometry(1, 1);
  let mesh = null;
  /* Red dashes are drawn again in a layer of their own, after everything else and ignoring
     depth, so red always sits on top: never under a grey dash where dashes overlap (Pack's
     band) or where the plane is tilted. Dashes that aren't red are scaled to nothing in it. */
  const redMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false,
  });
  let redMesh = null;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  let dashes = []; // per dash: grid place and spring state

  const lineColor = new THREE.Color();
  const bgColor = new THREE.Color();
  const redColor = new THREE.Color();
  const mixed = new THREE.Color();
  const dummy = new THREE.Object3D();
  const ownTurn = new THREE.Quaternion();
  const ownEuler = new THREE.Euler();

  /* The dashes are built for the largest grid seen so far (it only grows); dashes past the
     current counts fade to nothing, so the counts can glide between keyframes. Growing keeps
     every existing dash where it is; new ones start at rest. */
  let capacity = { columns: 0, rows: 0 };
  function build(columns, rows) {
    const old = new Map(dashes.map((d) => [`${d.c},${d.r}`, d]));
    for (const m of [mesh, redMesh]) {
      if (!m) continue;
      plane.remove(m);
      m.dispose();
    }
    capacity = { columns, rows };
    const count = columns * rows;
    const makeMesh = (mat) => {
      const m = new THREE.InstancedMesh(quad, mat, count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      // The dashes move every frame, so the bounds three.js would cull by (measured once) go
      // stale; the field is always on screen when drawn anyway (drawing stops when it isn't).
      m.frustumCulled = false;
      plane.add(m);
      return m;
    };
    mesh = makeMesh(material);
    redMesh = makeMesh(redMaterial);
    redMesh.renderOrder = 1; // after the grey layer
    dashes = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        dashes.push(old.get(`${c},${r}`) || {
          c, r, x: 0, y: 0, z: 0, a: 0, vx: 0, vy: 0, vz: 0, va: 0, len: 0, th: 0, vis: 0, red: 0, settled: false,
          h1: hash(c, r, 1), h2: hash(c, r, 2), h3: hash(c, r, 3), hc: hash(c, 0, 9), hr: hash(0, r, 8),
        });
      }
    }
  }

  let time = 0;
  let onScreen = true;

  /* The glyph layer, drawn before the dashes in the same renderer: one full-screen quad whose
     shader splits the screen into cells, reads the picture's brightness at each cell (from a
     mip level about a cell in size, so a cell averages its patch), and draws the glyph that
     brightness picks from an atlas of the character set. A new picture crossfades in over
     glyphSwap seconds (the brightness blends, so glyphs step through the ramp). */
  /* Per picture: glyph settings for one picture only, over the keyframes' (pictureValues,
     keyed by the picture's URL; only what's changed for it). g(key) is a glyph setting as
     drawn: the picture's own value, else the keyframes'; while one picture crossfades into the
     next, numbers and colours blend between the two pictures' values on the same clock as the
     picture, and choices (the character set) switch halfway. */
  const pictureValues = {};
  const blendFrom = new THREE.Color();
  const blendTo = new THREE.Color();
  function g(key) {
    const own = (map) => {
      const v = map ? pictureValues[map.url]?.[key] : undefined;
      return v === undefined ? state[key] : v;
    };
    const to = own(glyphSwap.to);
    if (!glyphSwap.from || glyphSwap.from === glyphSwap.to || glyphSwap.t >= 1) return to;
    const from = own(glyphSwap.from);
    const t = glyphSwap.t * glyphSwap.t * (3 - 2 * glyphSwap.t);
    if (typeof to === 'number' && typeof from === 'number') return from + (to - from) * t;
    if (typeof to === 'string' && typeof from === 'string' && to.startsWith('#') && from.startsWith('#')) {
      return `#${blendFrom.set(from).lerp(blendTo.set(to), t).getHexString()}`;
    }
    return t < 0.5 ? from : to;
  }

  const glyphScene = new THREE.Scene();
  const glyphCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const glyphUniforms = {
    uPrev: { value: null }, uNext: { value: null }, uSwap: { value: 1 },
    uPrevFit: { value: new THREE.Vector2(1, 1) }, uNextFit: { value: new THREE.Vector2(1, 1) },
    uPrevRange: { value: new THREE.Vector2(0, 1) }, uNextRange: { value: new THREE.Vector2(0, 1) },
    uPrevLod: { value: 0 }, uNextLod: { value: 0 },
    uAtlas: { value: null }, uCount: { value: 1 },
    uCell: { value: new THREE.Vector2(9, 14) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uAuto: { value: 1 }, uBlack: { value: 0 }, uWhite: { value: 1 }, uGamma: { value: 1 }, uInvert: { value: 0 },
    uCutoff: { value: 0 }, uDim: { value: 0 }, uDimLevel: { value: 0.35 }, uFlicker: { value: 0 },
    uRate: { value: 6 }, uTime: { value: 0 }, uZoom: { value: 1 }, uShift: { value: new THREE.Vector2() },
    uInk: { value: new THREE.Color() }, uOpacity: { value: 0 }, uEffect: { value: 1 },
    uMode: { value: 0 }, uDither: { value: 0 }, uDotSize: { value: 0.6 }, uDotRound: { value: 0 }, uDotScale: { value: 0 },
  };
  const glyphMaterial = new THREE.ShaderMaterial({
    uniforms: glyphUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPrev, uNext, uAtlas;
      uniform float uSwap, uPrevLod, uNextLod, uCount, uAuto, uBlack, uWhite, uGamma, uInvert;
      uniform float uCutoff, uDim, uDimLevel, uFlicker, uRate, uTime, uZoom, uOpacity, uEffect;
      uniform float uMode, uDither, uDotSize, uDotRound, uDotScale;
      uniform vec2 uPrevFit, uNextFit, uPrevRange, uNextRange, uCell, uRes, uShift;
      uniform vec3 uInk;

      float hash(vec2 p, float s) { return fract(sin(dot(p, vec2(127.1, 311.7)) + s * 74.7) * 43758.5453); }

      // An 8 by 8 ordered (Bayer) dither threshold for a cell, 0 to 1.
      float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
      float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
      float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

      // A picture's brightness at screen point p (0 to 1), covering the screen; black outside it.
      float bright(sampler2D tex, vec2 fit, vec2 range, float lod, vec2 p) {
        vec2 uv = 0.5 + (p - 0.5) * fit / uZoom - uShift;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
        float l = dot(textureLod(tex, uv, lod).rgb, vec3(0.2126, 0.7152, 0.0722));
        return uAuto > 0.5 ? clamp((l - range.x) / (range.y - range.x), 0.0, 1.0) : l;
      }

      // The picture itself at screen point p, in colour; alpha 0 outside it.
      vec4 source(sampler2D tex, vec2 fit, vec2 p) {
        vec2 uv = 0.5 + (p - 0.5) * fit / uZoom - uShift;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
        return vec4(textureLod(tex, uv, 0.0).rgb, 1.0);
      }

      void main() {
        // The original, as much as the effect leaves of it (its own pixel, not the cell's).
        vec4 orig = vec4(0.0);
        if (uEffect < 1.0) {
          vec2 q = gl_FragCoord.xy / uRes;
          orig = source(uNext, uNextFit, q);
          if (uSwap < 1.0) orig = mix(source(uPrev, uPrevFit, q), orig, uSwap);
          orig.a *= 1.0 - uEffect;
        }

        vec2 cell = floor(gl_FragCoord.xy / uCell);
        vec2 local = fract(gl_FragCoord.xy / uCell);
        vec2 p = (cell + 0.5) * uCell / uRes;
        float raw = bright(uNext, uNextFit, uNextRange, uNextLod, p);
        if (uSwap < 1.0) raw = mix(bright(uPrev, uPrevFit, uPrevRange, uPrevLod, p), raw, uSwap);
        float l = pow(clamp((raw - uBlack) / max(1e-3, uWhite - uBlack), 0.0, 1.0), uGamma);
        if (uInvert > 0.5) l = 1.0 - l;
        float glyph = 0.0; // the glyph's coverage here
        float shade = 1.0;
        if (l >= uCutoff && uEffect > 0.0) {
          float t = (l - uCutoff) / max(1e-3, 1.0 - uCutoff);
          float tick = floor(uTime * uRate + hash(cell, 3.0) * 7.0);
          bool flick = hash(cell, tick) < uFlicker;
          float slow = floor(uTime * uRate * 0.25 + hash(cell, 5.0) * 7.0);
          shade = hash(cell, slow + 20.0) < uDim ? uDimLevel : 1.0;
          if (uMode < 0.5) {
            // Glyphs: brightness through the ramp, sometimes a neighbour (the flicker).
            float index = min(uCount - 1.0, floor(t * uCount));
            if (flick) index = clamp(index + (hash(cell, tick + 0.5) < 0.5 ? -1.0 : 1.0), 0.0, uCount - 1.0);
            glyph = texture2D(uAtlas, vec2((index + local.x) / uCount, local.y)).a * uEffect;
          } else {
            // Dots: on where the brightness passes the cell's dither threshold (all on as the
            // halftone takes over, each then sized by brightness); the flicker toggles a few.
            float threshold = uDither < 0.5 ? (bayer8(cell) + 0.5 / 64.0) : hash(cell, 11.0);
            bool on = t > threshold * (1.0 - uDotScale);
            if (flick) on = !on;
            if (on) {
              float r = 0.5 * uDotSize * mix(1.0, sqrt(t), uDotScale);
              vec2 d = abs(local - 0.5);
              float dist = mix(max(d.x, d.y), length(d), uDotRound);
              float aa = 0.75 / uCell.y; // about a pixel, in cell units
              glyph = (1.0 - smoothstep(r - aa, r + aa, dist)) * uEffect;
            }
          }
        }

        // The glyph over the original (both may be partly there), then the layer's strength.
        float a = glyph + orig.a * (1.0 - glyph);
        if (a < 0.004) discard;
        vec3 color = (uInk * shade * glyph + orig.rgb * orig.a * (1.0 - glyph)) / a;
        gl_FragColor = vec4(color, a * uOpacity);
      }
    `,
  });
  // The background gradient (gradOpacity), drawn after the clear, before the glyphs.
  const gradScene = new THREE.Scene();
  const gradUniforms = {
    uRes: { value: new THREE.Vector2(1, 1) },
    uColor1: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() },
    uAlpha: { value: new THREE.Vector3(1, 1, 0) }, // ends' opacities, overall opacity
    uLine: { value: new THREE.Vector4(0, 0, 0, 1) }, // type (0 linear, 1 radial), angle (rad), start, end
    uCentre: { value: new THREE.Vector4(0.5, 0.5, 0.6, 1) }, // centre, radius, stretch (radial)
    uDither: { value: 1 },
    uNoise: { value: new THREE.Vector4(0, 0, 0, 1) }, // dither type, dither animated, grain amount, grain size (device px)
    uGrainMove: { value: 1 },
    uShape: { value: new THREE.Vector2(0, 0) }, // ease (GRADIENT_EASES index), colour space (GRADIENT_SPACES index)
    uTime: { value: 0 },
  };
  const gradMaterial = new THREE.ShaderMaterial({
    uniforms: gradUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform vec2 uRes;
      uniform vec3 uColor1;
      uniform vec3 uColor2;
      uniform vec3 uAlpha;
      uniform vec4 uLine;
      uniform vec4 uCentre;
      uniform float uDither;
      uniform vec4 uNoise;
      uniform float uGrainMove;
      uniform vec2 uShape;
      uniform float uTime;
      float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      // Interleaved gradient noise (Jimenez): evenly spread, so steps vanish with the least grain.
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
      vec3 toSrgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      vec3 toOklab(vec3 c) {
        vec3 l = vec3(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b,
                      0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b,
                      0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b);
        l = pow(max(l, 0.0), vec3(1.0 / 3.0));
        return vec3(0.2104542553 * l.x + 0.7936177850 * l.y - 0.0040720468 * l.z,
                    1.9779984951 * l.x - 2.4285922050 * l.y + 0.4505937099 * l.z,
                    0.0259040371 * l.x + 0.7827717662 * l.y - 0.8086757660 * l.z);
      }
      vec3 fromOklab(vec3 c) {
        vec3 l = vec3(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z,
                      c.x - 0.1055613458 * c.y - 0.0638541728 * c.z,
                      c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
        l = l * l * l;
        return vec3(4.0767416621 * l.x - 3.3077115913 * l.y + 0.2309699292 * l.z,
                   -1.2684380046 * l.x + 2.6097574011 * l.y - 0.3413193965 * l.z,
                   -0.0041960863 * l.x - 0.7034186147 * l.y + 1.7076147010 * l.z);
      }
      void main() {
        vec2 p = gl_FragCoord.xy / uRes; // 0 to 1, y up
        float t;
        vec2 dir = vec2(cos(uLine.y), sin(uLine.y));
        vec2 q = (p - uCentre.xy) * uRes; // px from the placed point
        if (uLine.x < 0.5) {
          // Along the angle through the point, across the whole screen whatever the angle.
          float reach = 0.5 * (abs(dir.x) * uRes.x + abs(dir.y) * uRes.y);
          t = dot(q, dir) / max(reach, 1.0) * 0.5 + 0.5;
        } else {
          // Out from the point; stretched along the angle into an ellipse.
          vec2 e = vec2(dot(q, dir) / max(uCentre.w, 0.05), dot(q, vec2(-dir.y, dir.x)));
          t = length(e) / max(uCentre.z * length(uRes), 1.0);
        }
        t = clamp((t - uLine.z) / max(uLine.w - uLine.z, 1e-4), 0.0, 1.0);
        if (uShape.x > 2.5) t = 1.0 - (1.0 - t) * (1.0 - t);      // ease out
        else if (uShape.x > 1.5) t = t * t;                       // ease in
        else if (uShape.x > 0.5) t = t * t * (3.0 - 2.0 * t);     // smooth
        vec3 c;
        if (uShape.y > 1.5) c = toSrgb(fromOklab(mix(toOklab(toLinear(uColor1)), toOklab(toLinear(uColor2)), t)));
        else if (uShape.y > 0.5) c = toSrgb(mix(toLinear(uColor1), toLinear(uColor2), t));
        else c = mix(uColor1, uColor2, t);
        float a = mix(uAlpha.x, uAlpha.y, t) * uAlpha.z;
        // Dither: under a level of fine noise, so the 256 steps don't show as stripes.
        vec2 fc = gl_FragCoord.xy + (uNoise.y > 0.5 ? vec2(5.588238, 3.217) * floor(uTime * 60.0) : vec2(0.0));
        float n;
        if (uNoise.x > 1.5) n = rand(fc) + rand(fc + 17.13) - 1.0;   // triangular
        else if (uNoise.x > 0.5) n = rand(fc) - 0.5;                 // random
        else n = ign(fc) - 0.5;                                      // interleaved
        c += n * uDither / 255.0;
        // Grain: visible, in cells of the grain size, the same on every channel.
        if (uNoise.z > 0.0) {
          vec2 cell = floor(gl_FragCoord.xy / max(uNoise.w, 1.0));
          float seed = uGrainMove > 0.5 ? floor(uTime * 24.0) : 0.0;
          c += (rand(cell + seed * 1.618) - 0.5) * uNoise.z;
        }
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), a);
      }
    `,
  });
  const gradQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gradMaterial);
  gradQuad.frustumCulled = false;
  gradScene.add(gradQuad);
  function drawGradient() {
    const opacity = clamp(Number(state.gradOpacity) || 0, 0, 1);
    if (opacity <= 0) return;
    const u = gradUniforms;
    renderer.getDrawingBufferSize(u.uRes.value);
    u.uColor1.value.set(state.gradColor1);
    u.uColor2.value.set(state.gradColor2);
    u.uAlpha.value.set(clamp(Number(state.gradAlpha1) || 0, 0, 1), clamp(Number(state.gradAlpha2) || 0, 0, 1), opacity);
    u.uLine.value.set(state.gradType === 'radial' ? 1 : 0, ((Number(state.gradAngle) || 0) * Math.PI) / 180,
      (Number(state.gradStart) || 0) / 100, (Number(state.gradEnd ?? 100)) / 100);
    u.uCentre.value.set(Number(state.gradX ?? 0.5), Number(state.gradY ?? 0.5), Math.max(0.01, Number(state.gradRadius) || 0.01), Math.max(0.05, Number(state.gradStretch) || 1));
    u.uDither.value = Math.max(0, Number(state.gradDither) || 0);
    u.uNoise.value.set(Math.max(0, GRADIENT_DITHERS.indexOf(state.gradDitherType)), state.gradDitherAnimate === false ? 0 : 1,
      Math.max(0, Number(state.gradGrain) || 0), Math.max(1, (Number(state.gradGrainSize) || 1) * renderer.getPixelRatio()));
    u.uGrainMove.value = state.gradGrainAnimate === false ? 0 : 1;
    u.uShape.value.set(Math.max(0, GRADIENT_EASES.indexOf(state.gradEase)), Math.max(0, GRADIENT_SPACES.indexOf(state.gradSpace)));
    u.uTime.value = time;
    renderer.render(gradScene, glyphCamera);
  }
  const glyphQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glyphMaterial);
  glyphQuad.frustumCulled = false;
  glyphScene.add(glyphQuad);
  renderer.autoClear = false;

  // The atlas: every character of the set in a row, white, one cell each (cells as tall as
  // ATLAS_CELL pixels, as wide as glyphAspect of that). Rebuilt when the set, shape or weight changes.
  const ATLAS_CELL = 64;
  let atlasKey = '';
  function updateAtlas() {
    const chars = Array.from(String(g('glyphChars') || ' '));
    const key = `${chars.join('')}|${g('glyphAspect')}|${g('glyphBold')}`;
    if (key === atlasKey) return;
    atlasKey = key;
    const cw = Math.max(8, Math.round(ATLAS_CELL * clamp(g('glyphAspect'), 0.2, 2)));
    const canvas = document.createElement('canvas');
    canvas.width = cw * chars.length;
    canvas.height = ATLAS_CELL;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${g('glyphBold') ? 700 : 400} ${Math.round(ATLAS_CELL * 0.78)}px ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace`;
    chars.forEach((ch, i) => ctx.fillText(ch, cw * (i + 0.5), ATLAS_CELL * 0.54));
    glyphUniforms.uAtlas.value?.dispose();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    glyphUniforms.uAtlas.value = texture;
    glyphUniforms.uCount.value = chars.length;
  }

  // Each picture's texture, made with its brightness maps (picture.map.texture).
  const glyphSwap = { from: null, to: null, t: 1 };
  function glyphPicture(map) {
    if (!map || glyphSwap.to === map) return;
    glyphSwap.from = glyphSwap.to && picture.mix > 0.01 ? glyphSwap.to : map;
    glyphSwap.to = map;
    glyphSwap.t = glyphSwap.from === map ? 1 : 0;
  }
  // Cover-fit and mip level for one picture on a screen of this aspect and cell size (device px).
  function fitFor(map, viewW, viewH, cellH, fit, lodKey) {
    const viewAspect = viewW / viewH;
    if (map.aspect > viewAspect) fit.set(viewAspect / map.aspect, 1);
    else fit.set(1, map.aspect / viewAspect);
    const texelsPerCell = (cellH * textureHeight(map) * fit.y) / viewH / Math.max(0.05, g('glyphZoom'));
    glyphUniforms[lodKey].value = Math.max(0, Math.log2(Math.max(1, texelsPerCell)));
  }
  const noVideos = new Set();
  function drawGlyphs(dt) {
    const strength = clamp(g('glyphAmount'), 0, 1) * picture.mix * clamp(state.opacity, 0, 1);
    if (strength < 0.001 || !glyphSwap.to) {
      if (videoMaps.size) runVideos(noVideos, dt);
      return;
    }
    if (videoMaps.size) runVideos(new Set(glyphSwap.t < 1 ? [glyphSwap.from, glyphSwap.to] : [glyphSwap.to]), dt);
    updateAtlas();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const ratio = renderer.getPixelRatio();
    const cellH = Math.max(3, g('glyphSize')) * ratio;
    const u = glyphUniforms;
    glyphSwap.t = reducedMotion ? 1 : Math.min(1, glyphSwap.t + dt / Math.max(0.01, g('glyphSwap')));
    u.uPrev.value = glyphTexture(glyphSwap.from);
    u.uNext.value = glyphTexture(glyphSwap.to);
    u.uSwap.value = glyphSwap.t * glyphSwap.t * (3 - 2 * glyphSwap.t);
    fitFor(glyphSwap.from, size.x, size.y, cellH, u.uPrevFit.value, 'uPrevLod');
    fitFor(glyphSwap.to, size.x, size.y, cellH, u.uNextFit.value, 'uNextLod');
    u.uPrevRange.value.set(glyphSwap.from.low, glyphSwap.from.high);
    u.uNextRange.value.set(glyphSwap.to.low, glyphSwap.to.high);
    const dots = g('glyphMode') === 'dots';
    u.uCell.value.set(dots ? cellH : cellH * clamp(g('glyphAspect'), 0.2, 2), cellH); // dots sit in square cells
    u.uRes.value.copy(size);
    u.uAuto.value = g('glyphAuto') ? 1 : 0;
    u.uBlack.value = g('glyphBlack');
    u.uWhite.value = g('glyphWhite');
    u.uGamma.value = Math.max(0.05, g('glyphGamma'));
    u.uInvert.value = g('glyphInvert') ? 1 : 0;
    u.uCutoff.value = clamp(g('glyphCutoff'), 0, 0.99);
    u.uDim.value = reducedMotion ? 0 : clamp(g('glyphDim'), 0, 1);
    u.uDimLevel.value = clamp(g('glyphDimLevel'), 0, 1);
    u.uFlicker.value = reducedMotion ? 0 : clamp(g('glyphFlicker'), 0, 1);
    u.uRate.value = Math.max(0, g('glyphRate'));
    u.uTime.value = time;
    u.uZoom.value = Math.max(0.05, g('glyphZoom'));
    u.uShift.value.set(g('glyphX') * 0.5, g('glyphY') * 0.5);
    u.uInk.value.set(g('glyphColor'));
    u.uOpacity.value = strength;
    u.uEffect.value = clamp(g('glyphEffect'), 0, 1);
    u.uMode.value = dots ? 1 : 0;
    u.uDither.value = g('glyphDither') === 'random' ? 1 : 0;
    u.uDotSize.value = clamp(g('glyphDotSize'), 0.05, 1.5);
    u.uDotRound.value = clamp(g('glyphDotRound'), 0, 1);
    u.uDotScale.value = clamp(g('glyphDotScale'), 0, 1);
    renderer.render(glyphScene, glyphCamera);
  }

  /* The picture for Image contours: an image's brightness, read once into small maps (their
     long sides PICTURE_SIZES samples, finest first; Detail blends between them) and sampled
     smoothly under each dash. Its own darkest and brightest (2nd and 98th percentiles) are
     kept for Auto levels. setImage swaps it, so
     the dashes spring from one picture's shape to the next; `mix` eases the picture in when
     there was none and out when it's cleared (the old map is kept until it's gone). Maps are
     cached by URL. */
  const PICTURE_SIZES = [256, 96, 36];
  const pictures = new Map();
  const picture = { map: null, mix: 0, target: 0, url: null };
  function readPicture(url) {
    if (pictures.has(url)) return pictures.get(url);
    const job = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        const levels = PICTURE_SIZES.map((size) => {
          const k = size / Math.max(img.naturalWidth, img.naturalHeight);
          const w = Math.max(1, Math.round(img.naturalWidth * k));
          const h = Math.max(1, Math.round(img.naturalHeight * k));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          const rgba = ctx.getImageData(0, 0, w, h).data;
          const data = new Float32Array(w * h);
          for (let i = 0; i < data.length; i++) {
            data[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
          }
          return { data, w, h };
        });
        const sorted = Float32Array.from(levels[0].data).sort();
        const low = sorted[Math.floor(sorted.length * 0.02)];
        const high = sorted[Math.floor(sorted.length * 0.98)];
        // The image itself as a texture, for the glyph layer (mipmapped: a cell reads a patch's average).
        const texture = new THREE.Texture(img);
        texture.colorSpace = THREE.NoColorSpace;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.needsUpdate = true;
        const map = { url, levels, texture, aspect: img.naturalWidth / img.naturalHeight, low, high: Math.max(high, low + 0.02) };
        if (VIDEO_OK && videoUrls.has(url)) attachVideo(map, videoUrls.get(url));
        resolve(map);
      };
      img.onerror = reject;
      img.src = url;
    });
    pictures.set(url, job);
    job.catch(() => pictures.delete(url));
    return job;
  }
  /* Videos. A picture can have a video (setVideo(pictureUrl, videoUrl), before it's shown):
     the glyph layer then reads the video's frames, while the still stays the poster (shown
     until the first frame arrives, and used by Image contours). Only on fine pointers and
     without reduced motion; phones keep the still. A video plays only while its picture is on
     screen (or crossfading); each new frame is uploaded at most glyphFps times a second; Auto
     levels follows the footage, re-measured once a second and eased. */
  const VIDEO_OK = !reducedMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const videoUrls = new Map();
  const videoMaps = new Set();
  const levelCanvas = document.createElement('canvas');
  levelCanvas.width = 64;
  levelCanvas.height = 36;
  const levelCtx = levelCanvas.getContext('2d', { willReadFrequently: true });
  function attachVideo(map, src) {
    const el = document.createElement('video');
    Object.assign(el, { src, muted: true, loop: true, playsInline: true, preload: 'auto' });
    el.setAttribute('muted', '');
    const texture = new THREE.Texture(el);
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const video = { el, texture, ready: false, fresh: false, lastUpload: -1, measuredAt: -1, low: map.low, high: map.high };
    // three.js sizes a texture from the element's width and height, which are 0 on a video
    // that isn't in the page: give it the footage's size before the first upload.
    const sized = () => {
      el.width = el.videoWidth;
      el.height = el.videoHeight;
      return el.videoWidth > 0;
    };
    const onFrame = () => {
      if (sized()) {
        video.ready = true;
        video.fresh = true;
      }
      el.requestVideoFrameCallback(onFrame);
    };
    if (el.requestVideoFrameCallback) el.requestVideoFrameCallback(onFrame);
    else el.addEventListener('loadeddata', () => { video.ready = sized(); });
    map.video = video;
    videoMaps.add(map);
  }
  // The texture the glyph layer reads for a picture: its video once a frame is in, else the still.
  const glyphTexture = (map) => (map.video?.ready ? map.video.texture : map.texture);
  const textureHeight = (map) => (map.video?.ready ? map.video.el.videoHeight : map.texture.image.height) || 1;
  // Play the videos of the pictures on screen, pause the rest; upload new frames; follow levels.
  function runVideos(active, dt) {
    for (const map of videoMaps) {
      const { el } = map.video;
      if (active.has(map)) {
        if (el.paused) el.play().catch(() => {});
      } else if (!el.paused) el.pause();
    }
    for (const map of active) {
      const v = map.video;
      if (!v?.ready) continue;
      if (!v.el.requestVideoFrameCallback && !v.el.paused) v.fresh = true;
      const fps = g('glyphFps');
      if (v.fresh && (fps <= 0 || time - v.lastUpload >= 1 / fps)) {
        v.texture.needsUpdate = true;
        v.fresh = false;
        v.lastUpload = time;
      }
      if (time - v.measuredAt >= 1) {
        v.measuredAt = time;
        try {
          levelCtx.drawImage(v.el, 0, 0, levelCanvas.width, levelCanvas.height);
          const rgba = levelCtx.getImageData(0, 0, levelCanvas.width, levelCanvas.height).data;
          const lum = new Float32Array(rgba.length / 4);
          for (let i = 0; i < lum.length; i++) lum[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
          lum.sort();
          v.low = lum[Math.floor(lum.length * 0.02)];
          v.high = Math.max(lum[Math.floor(lum.length * 0.98)], v.low + 0.02);
        } catch {}
      }
      const ease = 1 - Math.exp(-dt * 2);
      map.low += (v.low - map.low) * ease;
      map.high += (v.high - map.high) * ease;
    }
  }

  // A pinned picture stays while the hover changes (the panel pins one to tune it).
  let pinned = false;
  function setImage(url, force = false) {
    if (pinned && !force) return Promise.resolve();
    picture.url = url || null;
    if (!url) {
      picture.target = 0;
      return Promise.resolve();
    }
    return readPicture(url).then((map) => {
      if (picture.url !== url) return; // another was asked for meanwhile
      glyphPicture(map);
      picture.map = map;
      picture.target = 1;
    }, () => {});
  }
  // Brightness at (u, v), 0 to 1 across the image (v down), bilinear in one of its maps.
  function sample(level, u, v) {
    const { data, w, h } = level;
    const fx = u * (w - 1);
    const fy = v * (h - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const top = data[y0 * w + x0] * (1 - tx) + data[y0 * w + x1] * tx;
    const bottom = data[y1 * w + x0] * (1 - tx) + data[y1 * w + x1] * tx;
    return top * (1 - ty) + bottom * ty;
  }
  // At a detail (0 softest to 1 finest), blended between the maps; black outside the picture.
  function brightness(u, v, detail) {
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const { levels } = picture.map;
    const t = (1 - clamp(detail, 0, 1)) * (levels.length - 1);
    const i = Math.min(levels.length - 2, Math.floor(t));
    const f = t - i;
    return sample(levels[i], u, v) * (1 - f) + sample(levels[i + 1], u, v) * f;
  }

  /* The field's box on screen. The camera always shows the grid's natural height as the full
     view, so the box is a scale on the plane: Height (times Scale) of the screen's height, and
     either the grid's own proportions (Constrain) or Width (times Scale) of the screen's width.
     A box wider or narrower than the grid spreads the dashes' positions (kx), not the dashes,
     so turned dashes don't skew. */
  function fit(grid) {
    const { width: viewW, height: viewH } = container.getBoundingClientRect();
    const viewAspect = viewW && viewH ? viewW / viewH : 1;
    const s = Math.max(0.01, state.fieldHeight * state.scale);
    const naturalWidth = grid.width / Math.max(1e-3, grid.height); // in view heights, at s = 1
    const kx = state.constrain
      ? 1
      : Math.max(0.01, (state.fieldWidth * state.scale * viewAspect) / (naturalWidth * s));
    return { s, kx, viewAspect, naturalWidth };
  }
  let box = { s: 1, kx: 1, viewAspect: 1, naturalWidth: 1 };

  // The grid's flat layout, centred on the plane's origin. Counts may be fractional mid-glide.
  function layout() {
    const columns = Math.max(1, state.columns);
    const rows = Math.max(2, state.rows);
    const pitchX = state.dashLength + state.gapX;
    const width = columns * pitchX - state.gapX;
    const height = (rows - 1) * state.rowPitch;
    return { columns, rows, pitchX, width, height };
  }

  /* The cursor. The pointer's last place is kept and turned into a spot on the plane every
     frame (the page can scroll, or the plane turn, under a still pointer). The focus used for
     drawing is a spring: towards that spot while the pointer is over the field, back to the
     panel's focus otherwise. */
  const pointer = { x: 0, y: 0, inside: false };
  const focus = { x: state.focusX, y: state.focusY, vx: 0, vy: 0, speed: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const sheet = new THREE.Plane();
  const hit = new THREE.Vector3();

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = !event.target.closest?.('[data-hero-ignore]'); // not over the panels
  };
  const onPointerLeave = () => { pointer.inside = false; };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave);

  // Where the pointer is on the plane, in focus units (-1 to 1 across the grid), or null.
  const sheetNormal = new THREE.Vector3();
  const sheetPoint = new THREE.Vector3();
  function pointerOnPlane(width, height) {
    if (!state.cursorOn || !pointer.inside) return null;
    // (rect, not box: box is the field's fit on screen, used below.)
    const rect = container.getBoundingClientRect();
    if (pointer.x < rect.left || pointer.x > rect.right || pointer.y < rect.top || pointer.y > rect.bottom) return null;
    ndc.set(((pointer.x - rect.left) / rect.width) * 2 - 1, -((pointer.y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    plane.updateMatrixWorld();
    sheet.setFromNormalAndCoplanarPoint(
      sheetNormal.set(0, 0, 1).transformDirection(plane.matrixWorld),
      sheetPoint.setFromMatrixPosition(plane.matrixWorld),
    );
    if (!raycaster.ray.intersectPlane(sheet, hit)) return null;
    plane.worldToLocal(hit);
    const x = hit.x / box.kx / (width / 2);
    const y = hit.y / (height / 2);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: clamp(x, -1.5, 1.5), y: clamp(y, -1.5, 1.5) };
  }

  function followFocus(dt, width, height) {
    const target = pointerOnPlane(width, height) || { x: state.focusX, y: state.focusY };
    // Safeguard: a value that isn't a number would spread to every dash and never recover.
    if (![focus.x, focus.y, focus.vx, focus.vy].every(Number.isFinite)) {
      Object.assign(focus, { x: state.focusX, y: state.focusY, vx: 0, vy: 0, speed: 0 });
    }
    if (reducedMotion) {
      Object.assign(focus, { x: target.x, y: target.y, vx: 0, vy: 0, speed: 0 });
      return;
    }
    const k = (Math.PI * 2 * state.cursorFollow) ** 2;
    const c = 2 * clamp(1 - state.cursorMomentum, 0.05, 1) * Math.sqrt(k);
    focus.vx += (k * (target.x - focus.x) - c * focus.vx) * dt; focus.x += focus.vx * dt;
    focus.vy += (k * (target.y - focus.y) - c * focus.vy) * dt; focus.y += focus.vy * dt;
    // How fast the focus is moving, eased, in grid half-widths per second.
    focus.speed += (Math.hypot(focus.vx, focus.vy) - focus.speed) * Math.min(1, dt * 6);
  }

  /* Targets for every dash: each pattern's effect, weighted by how much of it is in, added up.
     Magnetic and Separation move dashes, Static shifts its columns' rows, Magnetic, Wave and Face
     turn them, Separation shortens them, DNA thickens them, Face turns cells into squares and
     hides the cells between, Terrain lifts them into a landscape. Also each dash's red. */
  const stretch = (u, amount) => (Math.abs(u) >= 1 ? u : Math.sign(u) * Math.abs(u) ** (1 / (1 + amount)));
  const deg = Math.PI / 180;
  const landNoise = createNoise(11);
  const fract = (v) => v - Math.floor(v);

  function targets(grid) {
    const { columns, rows, pitchX, width, height } = grid;
    const strength = state.strength * (1 + state.cursorBoost * Math.min(1, focus.speed / 2));
    const fx = focus.x * width / 2;
    const fy = focus.y * height / 2;
    const rx = Math.max(1e-3, state.reachX * width / 2);
    const ry = Math.max(1e-3, state.reachY * height / 2);
    const amount = (key) => clamp(state[key], 0, 1);
    const pF = amount('patFan');
    const pFl = amount('patFlow');
    const pP = amount('patPack');
    const pW = amount('patWeight');
    const pS = amount('patStatic');
    const pFa = amount('patFace');
    const pL = amount('patLand');
    const pLe = amount('patLength');

    // Wave (and Face's turning) and DNA: waves across the grid, measured along their direction from the focus.
    const flowDir = state.flowAngle * deg;
    const flowK = (Math.PI * 2) / Math.max(0.5, state.flowWavelength);
    const weightDir = state.weightAngle * deg;
    const weightK = (Math.PI * 2) / Math.max(0.5, state.weightWavelength);
    // Separation: a cluster in each column, along a slope through the focus, each moved at random.
    const packSlope = Math.tan(clamp(state.packAngle, -80, 80) * deg);
    const packHalf = Math.max(1e-3, state.packWidth * height / 2);
    const packPower = 1 + 3 * clamp(state.packAmount, 0, 1);
    // Face: swirling regions where cells become squares.
    const faceDir = state.faceAngle * deg;
    const faceK = (Math.PI * 2) / Math.max(0.5, state.faceWavelength);
    const faceEdge = 1 - clamp(state.faceCoverage, 0, 1);
    const faceSoft = Math.max(0.005, state.faceSoftness);
    const faceSize = state.faceSquare * Math.min(pitchX, state.rowPitch);
    // Terrain: layered noise, normalised to about 0 (valleys) to 1 (peaks).
    const landScale = Math.max(0.5, state.landScale);
    const detail = clamp(state.landDetail, 0, 1);
    const landNorm = 1 + 0.5 * detail + 0.25 * detail * detail;
    // Gradient waves.
    const lengthDir = state.lengthAngle * deg;
    const lengthK = (Math.PI * 2) / Math.max(0.5, state.lengthWavelength);
    const lengthMin = clamp(state.lengthMin, 0, 1);
    // Image contours: the picture covers the field (as CSS's object-fit: cover), then levels.
    const pI = picture.map ? amount('patImage') * picture.mix : 0;
    let tone = null;
    let imageAt = null;
    if (pI > 0) {
      const gridAspect = (width * box.kx) / Math.max(1e-3, height);
      const wide = picture.map.aspect > gridAspect;
      const cu = wide ? gridAspect / picture.map.aspect : 1; // share of the image across the field
      const cv = wide ? 1 : picture.map.aspect / gridAspect;
      const zoom = Math.max(0.05, state.imageZoom);
      const black = state.imageBlack;
      const span = Math.max(1e-3, state.imageWhite - black);
      const gamma = Math.max(0.05, state.imageGamma);
      const levels = Math.round(state.imageLevels);
      const { low, high } = picture.map;
      imageAt = (x, y) => brightness(
        0.5 + ((x / width) * cu) / zoom + state.imageX * 0.5,
        0.5 - ((y / Math.max(1e-3, height)) * cv) / zoom - state.imageY * 0.5,
        state.imageDetail,
      );
      tone = (raw) => {
        const v = state.imageAuto ? clamp((raw - low) / (high - low), 0, 1) : raw;
        let l = clamp((v - black) / span, 0, 1) ** gamma;
        if (state.imageInvert) l = 1 - l;
        if (levels >= 2) l = Math.round(l * (levels - 1)) / (levels - 1);
        return l;
      };
    }

    // Shape: lines, thickened into rectangles, or squares.
    const rectTh = THREE.MathUtils.lerp(state.dashThickness, state.dashLength * state.rectHeight, clamp(state.shapeRect, 0, 1));
    const baseLen = THREE.MathUtils.lerp(state.dashLength, state.dotSize, clamp(state.dot, 0, 1));
    const baseTh = THREE.MathUtils.lerp(rectTh, state.dotSize, clamp(state.dot, 0, 1));
    const baseAngle = state.dashAngle * deg;

    // Red marks tension: where the pattern is heaviest. Each dash's tension (0 to 1, more than 1
    // where Magnetic's strength is above 1) turns it red past the threshold, over a softness.
    const redSoft = 0.02 + 0.05 * Math.max(0, state.redExtent);
    const redFrom = state.redThreshold - redSoft;
    const redTo = state.redThreshold + redSoft;

    const out = dashes.map((d) => {
      // Place on the flat grid, and whether it's within the current counts (fading at the edge).
      const x = (d.c - (columns - 1) / 2) * pitchX;
      const y = ((rows - 1) / 2 - d.r) * state.rowPitch;
      const present = clamp(columns - d.c, 0, 1) * clamp(rows - d.r, 0, 1);
      let tx = x;
      let ty = y;
      let tz = 0;
      let ta = baseAngle;
      let len = baseLen;
      let th = baseTh;
      let vis = present;
      let disruption = 0; // the tension here, by pattern
      let randomness = 0; // how random the pattern is here (for scattered red)

      // Magnetic: the sheet stretches apart from the focus without folding, bulges, and its
      // dashes turn by the chosen rule, as far as the place is disrupted.
      const nx = (x - fx) / rx;
      const ny = (y - fy) / ry;
      const w = Math.pow(clamp(1 - (nx * nx + ny * ny), 0, 1), state.falloff); // 1 at the focus, 0 outside the reach
      if (pF > 0) {
        const wx = Math.pow(clamp(1 - nx * nx, 0, 1), state.falloff);
        const wy = Math.pow(clamp(1 - ny * ny, 0, 1), state.falloff);
        const sx = fx + stretch(nx, state.spreadX * wy) * rx;
        const sy = fy + stretch(ny, state.spreadY * wx) * ry;
        tx += pF * (sx - x);
        ty += pF * (sy - y);
        tz += pF * state.bulge * w * strength;
        const radial = Math.atan2(sy - fy, sx - fx);
        let turn;
        if (state.behavior === 'mirror') turn = -fold(radial);
        else if (state.behavior === 'swirl') turn = fold(radial + Math.PI / 2);
        else turn = fold(radial);
        ta += pF * turn * clamp(strength * w, 0, 1);
        disruption += pF * w * strength; // around the focus, where dashes turn most
      }

      // Wave (and Face): every dash turns with a smooth current that bends into S-curves.
      if (pFl > 0 || pFa > 0) {
        const along = (x - fx) * Math.cos(flowDir) + (y - fy) * Math.sin(flowDir);
        const across = -(x - fx) * Math.sin(flowDir) + (y - fy) * Math.cos(flowDir);
        const wave = Math.sin(flowK * along + state.flowCurl * Math.PI * Math.sin(flowK * 0.6 * across) + state.flowPhase * deg);
        ta += (pFl + pFa) * wave * state.flowAmount * (Math.PI / 2);
        disruption += pFl * Math.abs(wave); // where the current turns hardest, on its crests
      }

      // Separation: in each column, rows cluster around a point on a slope through the focus,
      // moved up or down at random per column; inside a cluster, dashes are shortened at random.
      if (pP > 0) {
        const centre = fy + packSlope * (x - fx) + (d.hc - 0.5) * state.packScatter * height;
        const u = (y - centre) / packHalf;
        if (Math.abs(u) < 1) {
          const inside = 1 - Math.abs(u);
          ty += pP * (Math.sign(u) * Math.abs(u) ** packPower - u) * packHalf;
          len *= 1 - pP * state.packJitter * d.h1 * inside;
          tx += pP * state.packShift * (d.h2 - 0.5) * pitchX * inside;
          disruption += pP * inside; // the densest part, a cluster's centre
          randomness += pP * inside * clamp(state.packJitter + state.packShift, 0, 1);
        }
      }

      // DNA: dashes swell along waves.
      if (pW > 0) {
        const along = (x - fx) * Math.cos(weightDir) + (y - fy) * Math.sin(weightDir);
        const crest = (0.5 + 0.5 * Math.cos(weightK * along + state.weightPhase * deg)) ** Math.max(0.2, state.weightSharpness);
        th *= 1 + pW * state.weightAmount * crest;
        disruption += pW * crest; // the thickest bars, on the crests
      }

      // Static: each column's rows start a little lower than the last (wrapping round), and
      // rows are sparser on one side than the other. Every column runs the grid's full height:
      // the densest column has the grid's rows, and sparser ones run past the foot, hidden there.
      if (pS > 0) {
        const u = columns > 1 ? d.c / (columns - 1) : 0.5;
        const side = state.staticSpread >= 0 ? 1 - u : u; // the sparse side
        const spacing = 1 + Math.abs(state.staticSpread) * 2 * side;
        const top = ((rows - 1) / 2) * state.rowPitch;
        const sy = top - (d.r + fract(d.c * state.staticDrift)) * state.rowPitch * spacing;
        ty += pS * (sy - y);
        vis *= 1 - pS + pS * (sy >= -top - state.rowPitch * 0.5 ? 1 : 0); // none past the grid's foot
        randomness += pS * 0.6; // a texture like static: its red is scattered at random
      }

      // Face: in swirling regions, alternate cells become squares and the cells between them go.
      if (pFa > 0) {
        const along = (x - fx) * Math.cos(faceDir) + (y - fy) * Math.sin(faceDir);
        const across = -(x - fx) * Math.sin(faceDir) + (y - fy) * Math.cos(faceDir);
        const region = 0.5 + 0.5 * Math.sin(faceK * along + state.faceCurl * Math.PI * Math.sin(faceK * 0.7 * across));
        const inside = pFa * smoothstep(faceEdge - faceSoft, faceEdge + faceSoft, region);
        if ((d.c + d.r) % 2 === 0) {
          len = THREE.MathUtils.lerp(len, faceSize, inside);
          th = THREE.MathUtils.lerp(th, faceSize, inside);
        } else {
          vis *= 1 - inside;
        }
        disruption += inside; // the squares carry the weight
      }

      // Terrain: the sheet raised into a natural landscape; the peaks carry the tension.
      if (pL > 0) {
        const px = (x + state.landOffsetX) / landScale;
        const py = (y + state.landOffsetY) / landScale;
        const n = landNoise(px, py, 0)
          + detail * 0.5 * landNoise(px * 2.1, py * 2.1, 3.7)
          + detail * detail * 0.25 * landNoise(px * 4.3, py * 4.3, 7.9);
        const h = clamp(0.5 + 0.7 * (n / landNorm), 0, 1);
        tz += pL * state.landHeight * h;
        disruption += pL * h; // the peaks
      }

      // Gradient waves: each dash fills a share of its cell along its row, longest on a wave's
      // crest, where neighbours touch and join into one line, and shortest in its trough.
      // Each row is slid along at random, so its breaks don't line up with its neighbours'.
      if (pLe > 0) {
        const along = (x - fx) * Math.cos(lengthDir) + (y - fy) * Math.sin(lengthDir);
        const across = -(x - fx) * Math.sin(lengthDir) + (y - fy) * Math.cos(lengthDir);
        const bend = state.lengthCurl * Math.PI * Math.sin(lengthK * 0.6 * across);
        const crest = (0.5 + 0.5 * Math.cos(lengthK * along + bend + state.lengthPhase * deg)) ** Math.max(0.2, state.lengthSharpness);
        // The top of each wave is fully joined (the dashes touch), so the bands read as solid lines.
        const joined = smoothstep(0.05, 0.8, crest);
        const fill = (lengthMin + (1 - lengthMin) * joined) * (1 - clamp(state.lengthJitter, 0, 1) * d.h1 * (1 - joined));
        len = THREE.MathUtils.lerp(len, pitchX * fill, pLe);
        tx += pLe * (d.hr - 0.5) * state.lengthStagger * pitchX;
        disruption += pLe * crest ** 3; // the cores of the joined bands
        randomness += pLe * (1 - joined) * clamp(state.lengthJitter, 0, 1);
      }

      // Image contours: each row is lifted by the brightness under it, so rows of joined dashes
      // trace the picture like contour lines; each dash turns to follow its row's rise. The sheet
      // can also rise in relief, dashes thicken where it's bright and break up where it's dark.
      if (pI > 0) {
        const l = tone(imageAt(x, y));
        const lift = state.imageLift * state.rowPitch;
        const half = pitchX / 2;
        const rise = (tone(imageAt(x + half, y)) - tone(imageAt(x - half, y))) * lift;
        const run = pitchX * box.kx;
        ty += pI * l * lift;
        ta += pI * Math.atan2(rise, run);
        // The turned dash spans its cell's slope, so joined rows stay joined.
        len *= 1 + pI * (Math.hypot(run, rise) / run - 1);
        tz += pI * state.imageHeight * l;
        th *= 1 + pI * state.imageWeight * l;
        len *= 1 - pI * clamp(state.imageFill, 0, 1) * (1 - l);
        disruption += pI * l; // the brightest parts
      }

      // Height: tension raises the sheet. The peaks are where red gathers.
      tz += state.terrain * disruption;

      // Red: tension past the threshold, plus scattered red on random dashes where the pattern
      // is random (each dash's draw is fixed, so it fades in and out rather than flickering).
      const tensionRed = smoothstep(redFrom, redTo, disruption);
      const scatterRed = d.h3 < state.redScatter * clamp(randomness, 0, 1) ? 1 : 0;
      const red = state.redOn ? state.redStrength * Math.max(tensionRed, scatterRed) : 0;
      // Further from the focus, slower to respond: the change rolls outward.
      return { x: tx, y: ty, z: tz, a: ta, len, th, vis, red, lag: 1 + state.ripple * Math.hypot(nx, ny) };
    });
    return { out };
  }

  // The idle sheet: the height of its slow waves at a point. Two overlapping wave trains at
  // different angles and speeds, so the motion never visibly repeats or marches in one line.
  function surface(x, y) {
    const amp = (reducedMotion ? 0 : state.idleIntensity) * state.undulation;
    if (!amp) return 0;
    const k = (Math.PI * 2) / Math.max(0.5, state.waveSize);
    const t = time * state.idleSpeed * Math.PI * 2;
    return amp * (
      0.6 * Math.sin(k * 0.8 * x + t * 0.9) * Math.cos(k * y + t * 0.6)
      + 0.4 * Math.sin(k * 1.3 * (0.6 * x - 0.8 * y) + t * 1.3)
    );
  }

  // Damped springs towards the targets (semi-implicit Euler, stable at frame rates down to 30).
  function step(dt) {
    const grid = layout();
    const needColumns = Math.ceil(grid.columns);
    const needRows = Math.ceil(grid.rows);
    if (needColumns > capacity.columns || needRows > capacity.rows) {
      build(Math.max(needColumns, capacity.columns), Math.max(needRows, capacity.rows));
    }
    const { width, height } = grid;
    box = fit(grid);
    followFocus(dt, width, height);
    const { out } = targets(grid);
    const k0 = (Math.PI * 2 * state.response) ** 2;
    const zeta = clamp(1 - state.bounce, 0.05, 1);
    const e = 0.05; // for the surface's slope
    // Every dash's own 3D turn, applied after its angle on the sheet (so around its own axes).
    ownTurn.setFromEuler(ownEuler.set(state.dashRotateX * deg, state.dashRotateY * deg, 0));

    dashes.forEach((d, i) => {
      const t = out[i];
      // Safeguard: a dash holding a value that isn't a number starts again on its target.
      if (!Number.isFinite(d.x + d.y + d.z + d.a + d.vx + d.vy + d.vz + d.va + d.len + d.th + d.vis)) d.settled = false;
      if (reducedMotion || !d.settled) {
        // Start (or, under reduced motion, stay) exactly on target.
        Object.assign(d, { x: t.x, y: t.y, z: t.z, a: t.a, len: t.len, th: t.th, vis: t.vis, vx: 0, vy: 0, vz: 0, va: 0, settled: true });
      } else {
        const k = k0 / (t.lag * t.lag);
        const c = 2 * zeta * Math.sqrt(k);
        d.vx += (k * (t.x - d.x) - c * d.vx) * dt; d.x += d.vx * dt;
        d.vy += (k * (t.y - d.y) - c * d.vy) * dt; d.y += d.vy * dt;
        d.vz += (k * (t.z - d.z) - c * d.vz) * dt; d.z += d.vz * dt;
        d.va += (k * (t.a - d.a) - c * d.va) * dt; d.a += d.va * dt;
        // Size and presence ease (no overshoot), on the same clock.
        const ease = 1 - Math.exp(-dt * Math.PI * 2 * state.response / t.lag);
        d.len += (t.len - d.len) * ease;
        d.th += (t.th - d.th) * ease;
        d.vis += (t.vis - d.vis) * ease;
      }
      const { red } = t;
      d.red += (red - d.red) * Math.min(1, dt * state.response * 3);
    });

    // Second pass, now every dash has moved: place each one, draped along the slopes.
    const capC = capacity.columns;
    const capR = capacity.rows;
    const drape = clamp(state.drape, 0, 1);
    const slope = (a, b, da) => (Math.abs(da) > 1e-6 ? (b - a) / da : 0);
    dashes.forEach((d, i) => {
      // The slope of the land (height from patterns) under the dash, from its neighbours.
      const left = d.c > 0 ? dashes[i - 1] : d;
      const right = d.c < capC - 1 ? dashes[i + 1] : d;
      const above = d.r > 0 ? dashes[i - capC] : d;
      const below = d.r < capR - 1 ? dashes[i + capC] : d;
      const landX = drape * slope(left.z, right.z, (right.x - left.x) * box.kx);
      const landY = drape * slope(below.z, above.z, above.y - below.y);

      // The dash rides the idle sheet too: lifted by its waves and tilted with its surface.
      const h = surface(d.x, d.y);
      const slopeX = (surface(d.x + e, d.y) - h) / e + landX;
      const slopeY = (surface(d.x, d.y + e) - h) / e + landY;
      dummy.position.set(d.x * box.kx, d.y, d.z + h);
      dummy.rotation.set(Math.atan(slopeY), -Math.atan(slopeX), d.a);
      dummy.quaternion.multiply(ownTurn);
      // A dash switched off (Face's gaps, Static's foot) or past the grid's counts shrinks away rather than vanishing.
      const vis = clamp(d.vis, 0, 1);
      dummy.scale.set(Math.max(1e-4, d.len * vis), Math.max(1e-4, d.th * vis), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mixed.copy(lineColor).lerp(redColor, d.red);
      mesh.setColorAt(i, mixed);
      // In the red layer on top: the same dash if it's (fading) red, else nothing.
      redMesh.setMatrixAt(i, d.red > 0.01 ? dummy.matrix : hidden);
      redMesh.setColorAt(i, mixed);
    });
    for (const m of [mesh, redMesh]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    return height;
  }

  // The plane's turn, size and place, with the idle sway on top. The camera shows the grid's
  // natural height as the full view; the plane's scale sets the field's size within it.
  function frame(height) {
    const { width: viewW, height: viewH } = container.getBoundingClientRect();
    if (!viewW || !viewH) return;
    const sway = (reducedMotion ? 0 : state.idleIntensity) * state.swayAmount;
    const s = time * state.idleSpeed * Math.PI * 2 * 0.6; // the sway is slower than the waves
    const deg = THREE.MathUtils.degToRad;
    // The sway only tilts the plane forward and back (around X); turning it around Y or Z read
    // as rocking. Two slow waves mixed, so the tilt doesn't swing like a pendulum.
    const tilt = sway * (0.7 * Math.sin(s * 0.71) + 0.3 * Math.sin(s * 0.43 + 0.8));
    plane.rotation.set(deg(state.rotateX + tilt), deg(state.rotateY), deg(state.rotateZ));

    const aspect = viewW / viewH;
    const viewHeight = Math.max(1e-3, height); // world height the view shows at the plane
    plane.scale.setScalar(box.s);
    const fov = THREE.MathUtils.lerp(1, 60, clamp(state.perspective, 0, 1));
    const distance = viewHeight / 2 / Math.tan(deg(fov) / 2);
    camera.fov = fov;
    camera.aspect = aspect;
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.position.set(0, 0, distance);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    plane.position.set(state.positionX * viewHeight * aspect / 2, state.positionY * viewHeight / 2, 0);
  }

  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (width && height) renderer.setSize(width, height, false);
  }

  // hideLines: the dashes fade out (LINES_FADE seconds, eased) and stop being worked out
  // once gone; showing them fades them back in from where they are.
  const LINES_FADE = 0.6;
  const lines = { shown: 1, target: 1 };

  const tick = (_, deltaMs) => {
    if (!onScreen || site.paused) return; // off screen, or a case study is open over the index
    const dt = Math.min(deltaMs / 1000, 1 / 30);
    time += dt;
    lineColor.set(state.lineColor);
    redColor.set(state.redColor);
    lines.shown = reducedMotion
      ? lines.target
      : lines.shown + Math.sign(lines.target - lines.shown) * Math.min(Math.abs(lines.target - lines.shown), dt / LINES_FADE);
    const linesAlpha = lines.shown * lines.shown * (3 - 2 * lines.shown);
    material.opacity = clamp(state.opacity, 0, 1) * linesAlpha;
    redMaterial.opacity = material.opacity;
    picture.mix += (picture.target - picture.mix) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 4));
    if (picture.target === 0 && picture.mix < 0.001) {
      picture.mix = 0;
      picture.map = null;
    }
    bgColor.set(state.bgColor);
    renderer.setClearColor(bgColor, clamp(Number(state.bgOpacity) || 0, 0, 1));
    renderer.clear();
    drawGradient();
    if (state.linesOn && lines.shown > 0) {
      const height = step(dt);
      frame(height);
      drawGlyphs(dt);
      renderer.render(scene, camera);
    } else drawGlyphs(dt);
  };
  gsap.ticker.add(tick);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const visibility = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; });
  visibility.observe(container);
  resize();

  return {
    state,
    // Change any controls; the dashes glide to the new shape. Numbers that aren't finite are
    // ignored, so a bad value can't blank the field.
    set(values) {
      for (const [key, value] of Object.entries(values)) {
        if (typeof value === 'number' && !Number.isFinite(value)) continue;
        state[key] = value;
      }
    },
    // Fade the dashes out (true) or back in (false), whatever the keyframes say.
    hideLines(hide) {
      lines.target = hide ? 0 : 1;
    },
    // The picture Image contours redraws (a URL), or null for none; resolves once it's in.
    setImage,
    // Glyph settings for one picture only (by URL): set one (undefined removes it), clear the
    // picture, read one (undefined where it has none), or all of them (for saving), or load them.
    setPictureValue(url, key, value) {
      if (!url) return;
      const own = { ...(pictureValues[url] || {}) };
      if (value === undefined) delete own[key];
      else own[key] = value;
      if (Object.keys(own).length) pictureValues[url] = own;
      else delete pictureValues[url];
    },
    // A video for a picture (by the picture's URL; call before it's first shown). The picture
    // stays its poster and the key for its settings.
    setVideo(url, videoUrl) {
      if (url && videoUrl) videoUrls.set(url, videoUrl);
    },
    // Keep this picture whatever else asks (null lets go).
    pinImage(url) {
      pinned = Boolean(url);
      if (url) setImage(url, true);
    },
    clearPicture(url) {
      delete pictureValues[url];
    },
    pictureValue(url, key) {
      return pictureValues[url]?.[key];
    },
    get pictureValues() {
      return JSON.parse(JSON.stringify(pictureValues));
    },
    loadPictures(values = {}) {
      Object.keys(pictureValues).forEach((url) => delete pictureValues[url]);
      Object.entries(values || {}).forEach(([url, own]) => {
        if (own && typeof own === 'object' && Object.keys(own).length) pictureValues[url] = { ...own };
      });
    },
    get image() { return picture.url; },
    // Build room for a grid this size ahead of time (the keyframes' largest), so a glide never
    // has to rebuild partway through.
    reserve(columns, rows) {
      const c = Math.ceil(Math.max(columns, capacity.columns));
      const r = Math.ceil(Math.max(rows, capacity.rows));
      if (c > capacity.columns || r > capacity.rows) build(c, r);
    },
    // The width the field has with its own proportions, as a share of the screen's width (for
    // the panel's linked Width and Height).
    naturalWidth() {
      return (state.fieldHeight * state.scale * box.naturalWidth) / box.viewAspect;
    },
    destroy() {
      gsap.ticker.remove(tick);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      resizeObserver.disconnect();
      visibility.disconnect();
      mesh?.dispose();
      redMesh?.dispose();
      redMaterial.dispose();
      quad.dispose();
      material.dispose();
      glyphMaterial.dispose();
      glyphQuad.geometry.dispose();
      glyphUniforms.uAtlas.value?.dispose();
      pictures.forEach((job) => job.then((map) => map.texture.dispose(), () => {}));
      videoMaps.forEach((map) => {
        map.video.el.pause();
        map.video.el.removeAttribute('src');
        map.video.texture.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
