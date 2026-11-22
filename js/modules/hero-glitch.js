/**
 * Hero glitch
 * Draws the hero video through WebGL, so effects can bend the picture itself. Unlike the
 * grain in hero-noise.js, which sits on top and never sees the picture, this canvas takes the
 * video's place: the <video> stays as the frame source (hero-video.js still drives its
 * playhead) but turns invisible once the canvas has drawn its first frame. Each new frame is
 * uploaded as a texture and drawn the way `object-fit: cover` would. If WebGL is unavailable
 * or its context is lost, the plain video shows instead. `webglOn` switches between the two,
 * for comparing them.
 *
 * Effects are built one at a time. RENDERING NOW: RGB time split, interlace, tearing and tracking,
 * RGB displacement, shape lens blur. The rest are controls only, laid out in the tuning panel so
 * they can be designed first.
 * Each frame passes through the stages in this order, and the panel lists them the same way:
 *  1. Frames: which video frames are read (time split, interlace).
 *  2. Shape: where each pixel is read from (tearing and tracking, noise displacement,
 *     RGB displacement).
 *  3. Feedback: blending with the previous output (datamosh).
 *  4. Color: what the result looks like (color bleed, line screen, tint).
 *     Lens: a shape that blurs everything above it (WebGL 2 only; adds two passes while it shows).
 *  5. Overlay: the existing grain, scanlines and interference from hero-noise.js, on top.
 *
 * Every effect is off by default and has a `<group>Drive` setting: what sets its strength.
 * 'always' runs it at the values given; the others scale it from 0 by an event: how fast
 * the head is turning, the cursor, the menu rewind, the awaken, or scrolling the hero away.
 * Each driver eases toward its reading, so effects fade in and out rather than switching.
 * Under reduced motion every effect is off and the canvas shows the plain still frame.
 * Each pose's "No glitch" list in the panel (`<id>Clean` in hero-gaze.js, comma-separated effect
 * names from EFFECTS) fades those effects out as the playhead nears its timecode, fully off on
 * its frame, over `cleanFrames` frames. `awakenClean` does the same for the whole awaken scene
 * (from the preloader or a menu close until following starts), easing in and out with the drives;
 * `awakenCleanAt` can narrow that to the scene's first and/or last frames, fading like a pose.
 *
 * Settings listed in RANDOM_GROUPS can each be randomized (`<key>Rand`): they pick new values in
 * their own Lo to Hi range (or from `<key>Choices`) on timing the group shares. Read them through
 * `value()`, never `params` directly.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { move, FPS, parseTimecode } from './hero-video.js';
import { POSES, params as gaze } from './hero-gaze.js';

/* What can set an effect's strength. 'start frame' and 'end frame' follow the playhead's
   current move (see `move` in hero-video.js): start is full as the head sets off and fades over
   the first `edgeFrames` frames of travel; end fades in over the last `edgeFrames` and peaks on
   arrival. Both fade away once the head comes to rest.
   A `<group>Drive` setting can name several, comma-separated ('head speed, end frame'); the
   effect then runs at the strongest of them, so any one can bring it in. None leaves it off. */
export const DRIVES =['always', 'head speed', 'cursor', 'menu rewind', 'awaken', 'scroll', 'start frame', 'end frame'];

/* Every effect, by its settings prefix (`<value>On`, `<value>Drive`) and panel name, in stacking
   order. A pose's "No glitch" list in hero-gaze.js names the ones to fade out near it. */
export const EFFECTS = [
  { value: 'timeSplit', label: 'RGB time split' },
  { value: 'interlace', label: 'Interlace' },
  { value: 'tear', label: 'Tearing and tracking' },
  { value: 'displace', label: 'Noise displacement' },
  { value: 'rgb', label: 'RGB displacement' },
  { value: 'mosh', label: 'Datamosh' },
  { value: 'bleed', label: 'Color bleed' },
  { value: 'line', label: 'Line screen' },
  { value: 'tint', label: 'Tint' },
  { value: 'lens', label: 'Shape lens blur' }, // last WebGL stage: blurs everything above it
  { value: 'field', label: 'Glitch field' }, // the layer in glitch-field.js, over the picture
  { value: 'bitmap', label: 'Bitmap layer' }, // the layer in bitmap-layer.js, over the field
];

/* The RGB displacement patterns. */
export const RGB_MODES = ['lens', 'directional', 'banded', 'noise'];

/* Shape lens blur choices. */
export const LENS_SHAPES = ['circle', 'rounded rectangle', 'hexagon', 'star'];
export const LENS_DIRECTIONS = ['blur inside', 'blur at the edge'];
export const LENS_VIEWS = ['composite', 'falloff mask', 'blur only', 'grain only'];

/* The visor's stacked scrub file (VISOR-BRIEF.md, Assets delivered): 1600 x 1440, the color
   master in the top pane, the mattes in the bottom (red subject, green visor, blue spare).
   It is only ever shown through this canvas, which grades it; without WebGL, or with the
   canvas off, the live black and white file plays instead. */
export const STACK_FILE = 'gaze-stack-1600.mp4';
const STACK_SRC = `./assets/video/gaze-final/${STACK_FILE}`;

/* Visor stage tuning views: the finished picture, or one of the stacked file's layers. */
export const VISOR_VIEWS = ['composite', 'color master', 'subject matte', 'visor matte', 'mattes over picture'];

/* How the glass gets its color. layer: the footage's own color as a layer of its own, cut out by
   the visor matte and laid over the black and white picture with its own exposure, contrast,
   saturation, blend mode and opacity, untouched by the grade. natural: the footage's hue and
   saturation laid onto the graded black and white brightness, so the glass stays exactly as
   bright as the grade made it. levels: the grade's Levels run on each channel (the first
   version; its gamma multiplies the differences between channels, so colors come out
   overdriven). */
export const REVEAL_MODES = ['layer', 'natural', 'levels'];

/* Blend modes for the glass layer against the black and white picture under it. */
export const GLASS_BLENDS = ['normal', 'screen', 'add', 'lighten', 'overlay', 'soft light', 'multiply', 'color'];

/* The effects in the main WebGL pass, which the glass layer can take or leave (glassEffects). The
   lens, the field and the bitmap layer come after the glass, so they always cover it. */
export const GLASS_EFFECTS = [
  { value: 'timeSplit', label: 'RGB time split' },
  { value: 'interlace', label: 'Interlace' },
  { value: 'tear', label: 'Tearing and tracking' },
  { value: 'rgb', label: 'RGB displacement' },
];

export const params = {
  webglOn: true, // false shows the plain <video> instead of the WebGL canvas
  stackOn: true, // play the visor's stacked file (color plus mattes) through the canvas; false plays the live black and white file

  // Visor stage (stacked file only): the color master graded to black and white in the shader,
  // with color returned through the visor matte.
  // The grade defaults were fitted to the live file (within about 2 of 255 on her).
  gradeBlack: 0.025, // Levels input black point, 0 to 1
  gradeWhite: 0.91, // Levels input white point
  gradeGamma: 0.4, // under 1 darkens the mid tones
  gradeOut: 0.353, // Levels output white: the brightest the picture gets
  backdrop: 0.72, // brightness of everything outside the subject matte, against the graded value (1 unchanged)
  visorView: 'composite', // one of VISOR_VIEWS; the others are for tuning
  revealOn: true, // the footage's own color returns on the glass (the visor matte)
  revealAmount: 1, // 0 to 1; how much color returns there
  revealSaturation: 0.76, // 0 gray, 1 the footage's color, up to 2 for more
  revealMode: 'layer', // one of REVEAL_MODES
  // The glass layer (revealMode 'layer'). revealAmount is its opacity, revealSaturation its saturation.
  glassExposure: -1, // stops: -1 halves the brightness, 1 doubles it
  glassContrast: 1, // around the mid tone; 1 unchanged
  glassBlend: 'normal', // one of GLASS_BLENDS
  glassEffects: 'timeSplit, interlace, tear, rgb', // the GLASS_EFFECTS that reach the glass; the rest leave it intact
  glassAboveDarken: true, // the glass shows at full strength over the page's darken overlay (.overlay.intro-video)
  revealDrive: 'always',
  edgeFrames: 8, // video frames the Start frame and End frame drives cover at each end of a move
  cleanFrames: 6, // video frames around a pose over which its "No glitch" effects fade out
  awakenClean: '', // effects kept off through the awaken scene (comma-separated EFFECTS values)
  awakenCleanAt: 'whole scene', // when: 'whole scene', or 'beginning' and/or 'end frame' (within cleanFrames of each)

  // 1. Frames
  timeSplitOn: false, // red and blue come from earlier frames than green, so motion leaves color ghosts
  timeSplitFrames: 6, // how many video frames blue trails green (red trails half as far); merges at rest
  timeSplitDrive: 'always',
  interlaceOn: false, // alternate rows show the current frame and an earlier one; combs apart in motion
  interlaceFrames: 2, // how many video frames behind the alternate rows are; they catch up at rest
  interlaceRows: 2, // css pixels per row
  interlaceDrive: 'head speed',

  // 2. Shape
  tearOn: false, // rows slide sideways, like a weak analog signal
  tearAmount: 0.01, // 0 to 1; how far a row may slide, up to a tenth of the screen
  tearRows: 4, // css pixels per torn row
  tearRate: 12, // how many times per second the tear pattern changes
  trackBand: 0.4, // 0 to 1; strength of the tracking band, a strip where rows tear hardest
  trackBandHeight: 0.12, // band height, as a share of the screen
  roll: 0, // 0 to 1; vertical roll, the picture slipping up the screen
  tearBend: 0, // 0 to 1; bright areas slide further than dark ones, so tears follow the face
  tearCursor: 0, // 0 to 1; a tear band that follows the cursor's height
  tearDrive: 'head speed',
  displaceOn: false, // moving noise picks regions of the picture and shifts them
  displaceAmount: 0.03, // how far a region shifts, as a share of the screen
  displaceScale: 4, // size of the noise pattern; higher makes smaller, busier regions
  displaceSpeed: 0.5, // how fast the pattern moves
  displaceCoverage: 0.3, // 0 to 1; how much of the picture is affected
  displaceDrive: 'always',
  rgbOn: false, // red, green and blue are each read from a slightly different place
  rgbMode: 'banded', // lens: grows toward the edges; directional: follows the head's motion, so it
  // is zero at rest and flips as the head turns back; banded: only some strips split, changing
  // several times a second; noise: the offset drifts and shimmers
  rgbAmount: 19, // largest offset, in css pixels
  rgbAngle: 135, // direction of the split in degrees (directional and banded)
  rgbDrive: 'head speed, start frame, end frame',
  // Randomizing (see RANDOM_GROUPS): a setting with `<key>Rand` true picks new values between
  // `<key>Lo` and `<key>Hi` (a choice setting picks from `<key>Choices`) instead of holding its
  // own. The group's settings time the picks for all of its randomized settings.
  shapeRandEveryLo: 0.3, // seconds between new values: at least this
  shapeRandEveryHi: 1.5, // and at most this, picked at random each time
  shapeRandGlide: 0.5, // 0 to 1; share of each interval spent easing into the new value (0 jumps)
  shapeRandBias: 0, // -1 to 1; -1 mostly low with rare high jumps, 0 even, 1 mostly high
  tearAmountRand: false, tearAmountLo: 0, tearAmountHi: 0.3,
  tearRowsRand: false, tearRowsLo: 1, tearRowsHi: 6,
  tearRateRand: false, tearRateLo: 1, tearRateHi: 12,
  trackBandRand: false, trackBandLo: 0, trackBandHi: 0.4,
  trackBandHeightRand: false, trackBandHeightLo: 0.01, trackBandHeightHi: 0.12,
  rollRand: false, rollLo: 0, rollHi: 0.3,
  tearBendRand: false, tearBendLo: 0, tearBendHi: 0.5,
  tearCursorRand: false, tearCursorLo: 0, tearCursorHi: 0.5,
  displaceAmountRand: false, displaceAmountLo: 0, displaceAmountHi: 0.03,
  displaceScaleRand: false, displaceScaleLo: 0.5, displaceScaleHi: 4,
  displaceSpeedRand: false, displaceSpeedLo: 0, displaceSpeedHi: 0.5,
  displaceCoverageRand: false, displaceCoverageLo: 0, displaceCoverageHi: 0.3,
  rgbModeRand: false, rgbModeChoices: 'lens, directional, banded, noise',
  rgbAmountRand: false, rgbAmountLo: 0, rgbAmountHi: 14,
  rgbAngleRand: false, rgbAngleLo: 0, rgbAngleHi: 360,

  // 3. Feedback
  moshOn: false, // blocks of the previous frame linger and slide instead of refreshing
  moshAmount: 0.5, // 0 to 1; how long blocks linger before the new frame shows through
  moshBlock: 48, // block size, in css pixels
  moshDrift: 4, // css pixels a lingering block slides per frame, along the head's motion
  moshDrive: '',

  // 4. Color
  bleedOn: false, // colors smear sideways from bright areas, like a worn tape
  bleedAmount: 1, // 0 to 3; strength of the smear
  bleedRange: 1, // 0 to 2; how far it reaches
  bleedDrive: 'always',
  lineOn: false, // a line screen: line thickness follows the brightness underneath
  lineSpacing: 6.5, // css pixels from one line to the next
  lineMin: 0.55, // 0 to 1; line thickness in the shadows
  lineMax: 0.9, // 0 to 1; line thickness in the highlights
  lineDrive: 'always',
  tintOn: false, // maps the picture to a single color, dark to bright
  tintHue: 0, // hue of the tint, in degrees (0 red, 120 green, 240 blue)
  tintAmount: 1, // 0 to 1; how much of the original color gives way to the tint
  tintDrive: 'always',

  // 5. Lens (needs WebGL 2; off without it)
  lensOn: false, // a shape over the picture: blurred inside, sharpening across a falloff band, grain on top
  lensShape: 'rounded rectangle', // one of LENS_SHAPES
  lensSize: 40, // lens height, % of the hero's height
  lensAspect: 1.55, // width over height (rounded rectangle only)
  lensRound: 7, // corner rounding, % of the hero's height (not used by the circle)
  lensBlur: 3.5, // largest blur (Gaussian sigma), % of the hero's height
  lensMagnify: 0, // 0 to 0.5; enlarges the picture inside the lens
  lensFalloff: 15, // width of the band where the blur thins out, % of the hero's height
  lensCurve: 1, // falloff exponent: under 1 blurs sooner, over 1 keeps the edge sharp longer
  lensDirection: 'blur inside', // or 'blur at the edge' (sharp in the middle)
  lensGrain: 0.12, // grain amount inside the lens
  lensGrainSize: 1.5, // grain cell, css px
  lensGrainAnimate: true, // grain changes 24 times a second
  lensFrost: 0.06, // 0 to 0.5; white veil inside the lens
  lensRim: 0.3, // 0 to 1; highlight along the lens edge
  lensX: 0.5, // lens center, 0 left to 1 right
  lensY: 0.5, // lens center, 0 top to 1 bottom
  lensFollow: false, // trails the cursor (fine pointers only); back to X and Y when the pointer leaves
  lensLag: 0.6, // seconds the lens takes to catch up with its target
  lensView: 'composite', // one of LENS_VIEWS; the others are for tuning
  lensDrive: 'always',
};

/* A pose's "No glitch" setting as a list of effect names. Older saves held true (every effect)
   or false (none). */
const cleanList = (value) => {
  if (value === true) return EFFECTS.map((effect) => effect.value);
  if (typeof value !== 'string') return [];
  return value.split(',').map((name) => name.trim()).filter(Boolean);
};

/* Randomizing
   Each group's settings that can pick their own values (the `<group>Rand...` settings time
   them). Every randomized setting keeps its own clock, so they don't change in step. */
export const RANDOM_GROUPS = {
  shape: [
    'tearAmount', 'tearRows', 'tearRate', 'trackBand', 'trackBandHeight', 'roll', 'tearBend', 'tearCursor',
    'displaceAmount', 'displaceScale', 'displaceSpeed', 'displaceCoverage',
    'rgbMode', 'rgbAmount', 'rgbAngle',
  ],
};

const randomState = {}; // per randomized setting: { current, from, to, start, glide, next }

// 0 to 1, leaning low (bias -1: a random number to the 4th power, so mostly small with the odd
// big one, like the tearing), even (0) or high (1).
const biased = (bias) => {
  const k = 1 + Math.min(Math.abs(bias), 1) * 3;
  const u = Math.random();
  return bias >= 0 ? 1 - (1 - u) ** k : u ** k;
};

const pick = (key, bias) => {
  if (`${key}Choices` in params) {
    const choices = cleanList(params[`${key}Choices`]);
    return choices.length ? choices[Math.floor(Math.random() * choices.length)] : params[key];
  }
  const lo = Number(params[`${key}Lo`]);
  const hi = Number(params[`${key}Hi`]);
  return lo + (hi - lo) * biased(bias);
};

// Runs every tick: each randomized setting picks a new value once its interval is up, then eases
// into it over the glide share of that interval (smoothstep), or jumps when glide is 0.
function randomize(now) {
  Object.entries(RANDOM_GROUPS).forEach(([group, keys]) => {
    const everyLo = Math.max(0.02, Number(params[`${group}RandEveryLo`]) || 0);
    const everyHi = Math.max(everyLo, Number(params[`${group}RandEveryHi`]) || 0);
    const glide = Math.max(0, Math.min(1, Number(params[`${group}RandGlide`]) || 0));
    const bias = Number(params[`${group}RandBias`]) || 0;

    keys.forEach((key) => {
      if (params[`${key}Rand`] !== true) {
        delete randomState[key];
        return;
      }
      const state = randomState[key] ??= { current: params[key], from: params[key], to: params[key], start: now, glide: 0, next: now };
      if (now >= state.next) {
        const interval = everyLo + Math.random() * (everyHi - everyLo);
        Object.assign(state, { from: state.current, to: pick(key, bias), start: now, glide: interval * glide, next: now + interval });
      }
      if (typeof state.to !== 'number' || typeof state.from !== 'number') {
        state.current = state.to;
      } else {
        const t = state.glide > 0 ? Math.min(1, (now - state.start) / state.glide) : 1;
        state.current = state.from + (state.to - state.from) * t * t * (3 - 2 * t);
      }
    });
  });
}

/* A setting's value right now: its randomized value while it has one, otherwise its own. */
export function value(key) {
  return params[`${key}Rand`] === true && key in randomState ? randomState[key].current : params[key];
}

const MAX_PIXEL_RATIO = 2;

/* Drivers: the reading that counts as full strength, and how long they take to ease. */
const FULL_HEAD_SPEED = 1.5; // video seconds per second
const FULL_CURSOR_SPEED = 1500; // css px per second
const DRIVE_EASE = 0.15; // seconds, roughly, to catch up with a new reading
const REST_FADE = 0.3; // seconds the start and end frame drives take to fade once the head stops

/* Banded RGB: strip height and how often the pattern changes. */
const RGB_BAND_HEIGHT = 24; // css px
const RGB_BAND_RATE = 8; // changes per second

/* Tearing and tracking. */
const TEAR_MAX_SHIFT = 0.1; // share of the screen width a row slides at tearAmount 1
const TRACK_BAND_SPEED = 0.15; // screen heights per second the tracking band drifts down
const ROLL_SPEED = 1.5; // screen heights per second the picture slips up at roll 1
const CURSOR_BAND_HEIGHT = 0.08; // share of the screen the cursor's tear band covers

const vertexSource = `
  attribute vec2 position;
  varying vec2 vUv;
  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

// uCover is the share of the video visible across and down; the rest is cropped evenly from
// both sides, like `object-fit: cover` with the default centered position.
// Offsets are in device pixels on screen: red is read `offset` away, blue the opposite way,
// green in place. uRgbAmount 0 skips the effect.
const fragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform sampler2D uVideo; // the current frame
  uniform sampler2D uRedFrame; // RGB time split: earlier frames for red and blue
  uniform sampler2D uBlueFrame;
  uniform float uSplit; // 0 to 1, how far red and blue come from those earlier frames
  uniform sampler2D uInterlaceFrame; // interlace: the earlier frame for alternate rows
  uniform float uInterlace; // 0 to 1, how far alternate rows come from it
  uniform float uInterlaceRows; // row height, device px
  uniform vec2 uCover;
  uniform vec2 uResolution;
  uniform float uPixelRatio;
  uniform float uTime;
  uniform float uRgbAmount;
  uniform float uRgbMode; // 0 lens, 1 directional, 2 banded, 3 noise
  uniform vec2 uRgbDir; // unit vector of the angle; directional also scales it by head speed
  uniform float uTearShift; // largest row slide, share of the screen width; 0 skips tearing
  uniform float uTearRows; // row height, device px
  uniform float uTearRate; // pattern changes per second
  uniform float uTrackBand; // 0 to 1
  uniform float uTrackBandHeight; // share of the screen
  uniform float uBandY; // tracking band center, 0 bottom to 1 top
  uniform float uRoll; // 0 to 1, how strongly the picture is rolling (for the seam bar)
  uniform float uRollPos; // screens the picture has slipped up so far
  uniform float uTearBend; // 0 to 1
  uniform float uTearCursor; // 0 to 1, already faded out while the cursor is away
  uniform float uCursorY; // cursor height, 0 bottom to 1 top
  uniform float uStack; // 1 when the frames are the stacked file: picture in the top half, mattes below
  uniform float uPaneEdge; // one texel of the frame's height, kept clear of the seam between panes
  uniform vec4 uGrade; // Levels: input black, input white, gamma, output white
  uniform float uBackdrop; // brightness outside the subject matte
  uniform float uReveal; // 0 to 1, color returned through the visor matte
  uniform float uRevealSat;
  uniform float uRevealMode; // index in REVEAL_MODES
  uniform vec3 uGlassGrade; // exposure (a multiplier), contrast, unused
  uniform float uGlassBlend; // index in GLASS_BLENDS
  uniform vec4 uGlassUse; // which effects reach the glass: time split, interlace, tear, rgb (1 or 0)
  uniform float uGlassOwn; // 1 when the glass leaves out some effect, so it is sampled again on its own
  uniform vec2 uDarken; // the page's darken overlay above this canvas: its gray level and opacity; 0 opacity skips
  uniform float uVisorView; // index in VISOR_VIEWS
  varying vec2 vUv;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Smooth value noise, 0 to 1.
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  // Off the left or right of the screen is black, as where a torn row slides away. In the
  // stacked file the picture is the top half of the frame (the top of the texture, as frames
  // are uploaded flipped).
  vec3 sampleFrom(sampler2D frame, vec2 screen) {
    if (screen.x < 0.0 || screen.x > 1.0) return vec3(0.0);
    vec2 uv = (screen - 0.5) * uCover + 0.5;
    if (uStack > 0.5) uv.y = clamp(0.5 + uv.y * 0.5, 0.5 + uPaneEdge, 1.0);
    return texture2D(frame, uv).rgb;
  }

  // The stacked file's mattes at a point on screen, from the current frame: subject (x) and
  // visor (y), 0 to 1.
  vec2 mattesAt(vec2 screen) {
    if (screen.x < 0.0 || screen.x > 1.0) return vec2(0.0);
    vec2 uv = (screen - 0.5) * uCover + 0.5;
    uv.y = clamp(uv.y * 0.5, 0.0, 0.5 - uPaneEdge);
    return texture2D(uVideo, uv).rg;
  }

  float levels(float x) {
    float t = clamp((x - uGrade.x) / max(uGrade.y - uGrade.x, 0.001), 0.0, 1.0);
    return pow(t, 1.0 / max(uGrade.z, 0.01)) * uGrade.w;
  }

  float lumaOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

  // The glass layer's blend against the picture under it (b), GLASS_BLENDS order.
  vec3 blendGlass(vec3 b, vec3 g) {
    if (uGlassBlend < 0.5) return g;
    if (uGlassBlend < 1.5) return 1.0 - (1.0 - b) * (1.0 - g);
    if (uGlassBlend < 2.5) return min(b + g, 1.0);
    if (uGlassBlend < 3.5) return max(b, g);
    if (uGlassBlend < 4.5) return mix(2.0 * b * g, 1.0 - 2.0 * (1.0 - b) * (1.0 - g), step(0.5, b));
    if (uGlassBlend < 5.5) return mix(b - (1.0 - 2.0 * g) * b * (1.0 - b), b + (2.0 * g - 1.0) * (sqrt(b) - b), step(0.5, g));
    if (uGlassBlend < 6.5) return b * g;
    // Color: the glass's hue and saturation at the picture's brightness.
    return clamp(g - lumaOf(g) + lumaOf(b), 0.0, 1.0);
  }

  // The page's darken overlay, which sits above this canvas, and its inverse: drawing undoDarken(x)
  // here shows as x on screen, so the glass can look as if it sat above the overlay.
  vec3 darkenOverlay(vec3 c) { return min(c, mix(c, vec3(uDarken.x), uDarken.y)); }
  vec3 undoDarken(vec3 c) {
    vec3 lifted = (c - uDarken.x * uDarken.y) / max(1.0 - uDarken.y, 0.001);
    return mix(c, lifted, step(vec3(uDarken.x), c));
  }

  // Visor stage: the color master graded to black and white (Levels, then the backdrop dimmed
  // through the subject matte), with color returned on the glass. glass and glassUv are the
  // glass's own sample and where it was read, which differ from the picture's when the glass
  // leaves out some effect.
  vec3 visor(vec3 color, vec2 uv, vec3 glass, vec2 glassUv) {
    vec2 matte = mattesAt(uv);
    if (uVisorView > 0.5 && uVisorView < 1.5) return color;
    if (uVisorView > 1.5 && uVisorView < 2.5) return vec3(matte.x);
    if (uVisorView > 2.5 && uVisorView < 3.5) return vec3(matte.y);

    float luma = lumaOf(color);
    float gray = levels(luma);
    vec3 base = vec3(gray) * mix(uBackdrop, 1.0, matte.x);
    vec3 result;
    if (uRevealMode < 0.5) {
      // Layer: the glass's own color, graded on its own and blended over the picture.
      float cover = mattesAt(glassUv).y * uReveal;
      vec3 g = glass * uGlassGrade.x;
      g = mix(vec3(lumaOf(g)), g, uRevealSat);
      g = clamp((g - 0.5) * uGlassGrade.y + 0.5, 0.0, 1.0);
      if (uDarken.y > 0.0) {
        vec3 under = darkenOverlay(base);
        result = undoDarken(mix(under, blendGlass(under, g), cover));
      } else {
        result = mix(base, blendGlass(base, g), cover);
      }
    } else {
      vec3 tinted;
      if (uRevealMode < 1.5) {
        // Natural: each channel's ratio to the footage's brightness, scaled onto the graded
        // brightness, so hue and saturation carry over without the grade's curve.
        vec3 ratio = color / max(luma, 0.004);
        tinted = clamp(gray * mix(vec3(1.0), ratio, uRevealSat), 0.0, 1.0);
      } else {
        vec3 graded = vec3(levels(color.r), levels(color.g), levels(color.b));
        tinted = max(mix(vec3(gray), graded, uRevealSat), 0.0);
      }
      result = mix(vec3(gray), tinted, matte.y * uReveal) * mix(uBackdrop, 1.0, matte.x);
    }

    if (uVisorView > 3.5) {
      // Mattes over the picture: subject in blue, visor in green.
      result = mix(result, vec3(0.1, 0.35, 1.0), matte.x * 0.35);
      result = mix(result, vec3(0.1, 1.0, 0.4), matte.y * 0.6);
    }
    return result;
  }

  vec3 sampleAt(vec2 screen) {
    return sampleFrom(uVideo, screen);
  }

  // How close y is to a band's center, 1 in the middle to 0 at its edges; wraps top to bottom.
  float bandWeight(float y, float center, float height) {
    float gap = abs(y - center);
    gap = min(gap, 1.0 - gap);
    return 1.0 - smoothstep(0.0, height * 0.5, gap);
  }

  // Tearing and tracking: where on screen this pixel reads from. Rows slide sideways by a
  // random amount, cubed so most barely move and a few jump far; the tracking band and the
  // cursor band tear harder and add a wavy skew. Roll slips the picture up, with a dark bar at
  // the seam. dim darkens that bar.
  vec2 tear(vec2 uv, inout float dim) {
    if (uRoll > 0.0 || uRollPos > 0.0) {
      float y = fract(uv.y - uRollPos);
      dim *= mix(1.0, smoothstep(0.0, 0.03, y) * smoothstep(1.0, 0.97, y), uRoll);
      uv.y = y;
    }
    if (uTearShift <= 0.0) return uv;

    float row = floor(uv.y * uResolution.y / uTearRows);
    float change = floor(uTime * uTearRate);
    float r = hash(vec2(row, change)) * 2.0 - 1.0;
    float shift = r * r * r;

    float band = uTrackBand * bandWeight(uv.y, uBandY, uTrackBandHeight)
      + uTearCursor * bandWeight(uv.y, uCursorY, ${CURSOR_BAND_HEIGHT.toFixed(2)});
    float wave = sin(uv.y * 90.0 + uTime * 12.0) * 0.3;
    shift += band * (hash(vec2(row, change + 3.0)) * 2.0 - 1.0 + wave) * 2.0;

    if (uTearBend > 0.0) {
      float luma = dot(sampleAt(uv), vec3(0.299, 0.587, 0.114));
      shift *= mix(1.0, luma * 2.0, uTearBend);
    }
    uv.x += shift * uTearShift;
    return uv;
  }

  vec2 rgbOffset() {
    float aspect = uResolution.x / uResolution.y;
    if (uRgbMode < 0.5) {
      // Lens: none in the middle, growing toward the corners, pointing outward.
      vec2 r = (vUv - 0.5) * 2.0 * vec2(aspect, 1.0);
      float reach = length(r) / length(vec2(aspect, 1.0));
      return normalize(r + 1e-5) * reach * reach * uRgbAmount;
    }
    if (uRgbMode < 1.5) return uRgbDir * uRgbAmount;
    if (uRgbMode < 2.5) {
      // Banded: about a third of the strips split, each by its own amount and sign.
      float band = floor(vUv.y * uResolution.y / (${RGB_BAND_HEIGHT.toFixed(1)} * uPixelRatio));
      float change = floor(uTime * ${RGB_BAND_RATE.toFixed(1)});
      float on = step(0.66, hash(vec2(band, change)));
      return uRgbDir * uRgbAmount * on * (hash(vec2(band, change + 7.0)) * 2.0 - 1.0);
    }
    // Noise: direction and size drift with slow moving noise.
    vec2 p = vUv * vec2(aspect, 1.0) * 3.0 + uTime * 0.3;
    float angle = noise(p) * 12.566;
    return vec2(cos(angle), sin(angle)) * noise(p + 17.0) * uRgbAmount;
  }

  // The picture at this pixel with the main pass's effects; use switches each on (1) or off (0):
  // tear, rgb, time split, interlace. uv returns where it was read, after tearing.
  vec3 picture(vec4 use, out vec2 uv, inout float dim) {
    uv = vUv;
    if (use.x > 0.5 && (uTearShift > 0.0 || uRoll > 0.0 || uRollPos > 0.0)) uv = tear(uv, dim);

    vec3 color;
    vec2 shift = vec2(0.0);
    if (use.y < 0.5 || uRgbAmount <= 0.0) {
      color = sampleAt(uv);
    } else {
      shift = rgbOffset() / uResolution;
      color = vec3(sampleAt(uv + shift).r, sampleAt(uv).g, sampleAt(uv - shift).b);
    }

    // RGB time split: red and blue from earlier frames, so motion leaves colored ghosts. Green
    // stays current and keeps the picture sharp. Any RGB displacement offsets still apply.
    if (use.z > 0.5 && uSplit > 0.0) {
      color.r = mix(color.r, sampleFrom(uRedFrame, uv + shift).r, uSplit);
      color.b = mix(color.b, sampleFrom(uBlueFrame, uv - shift).b, uSplit);
    }

    // Interlace: every other row, fixed to the screen, shows an earlier frame, so moving edges
    // comb apart and close up once the head stops.
    if (use.w > 0.5 && uInterlace > 0.0 && mod(floor(gl_FragCoord.y / uInterlaceRows), 2.0) > 0.5) {
      vec3 earlier = vec3(sampleFrom(uInterlaceFrame, uv + shift).r, sampleFrom(uInterlaceFrame, uv).g,
        sampleFrom(uInterlaceFrame, uv - shift).b);
      color = mix(color, earlier, uInterlace);
    }
    return color;
  }

  void main() {
    vec2 uv;
    float dim = 1.0;
    vec3 color = picture(vec4(1.0), uv, dim);

    // Visor stage, after Shape, so the mattes are read where the picture was (torn rows and all).
    // A glass layer that leaves out some effect reads the picture again without them.
    if (uStack > 0.5) {
      vec3 glass = color;
      vec2 glassUv = uv;
      if (uGlassOwn > 0.5 && uReveal > 0.0 && uRevealMode < 0.5) {
        float glassDim = 1.0;
        glass = picture(vec4(uGlassUse.z, uGlassUse.w, uGlassUse.x, uGlassUse.y), glassUv, glassDim);
      }
      color = visor(color, uv, glass, glassUv);
    }
    gl_FragColor = vec4(color * dim, 1.0);
  }
`;

/* Shape lens blur (WebGL 2 only; from references/lens-blur/Shape Lens Blur Study.html).
   With the lens on, the main pass above draws into a texture instead of the screen. Then a
   horizontal blur pass (only inside the lens's box, via scissor) and a final pass to the
   screen: vertical blur, frost, edge highlight and grain inside the lens, the plain picture
   outside it. Each pixel's blur is the largest blur times the falloff mask, so the picture
   sharpens gradually toward the edge. Wide blurs read smaller mip levels so the taps never
   skip detail. All lengths here are device px; the origin is bottom left. */
const lensVertexSource = `#version 300 es
  in vec2 position;
  void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const lensCommon = `
  uniform vec2 uRes;
  uniform float uPx; // device px per css px, for antialiasing
  uniform vec2 uCenter;
  uniform int uShape; // index in LENS_SHAPES
  uniform float uSize; // half height
  uniform float uAspect;
  uniform float uRound;
  uniform float uSigma; // largest blur
  uniform float uFalloff;
  uniform float uCurve;
  uniform int uDir; // 0 blur inside, 1 blur at the edge

  float sdBox(vec2 p, vec2 b) {
    vec2 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }
  float sdHex(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  float sdStar(vec2 p, float r, float rf) {
    const vec2 k1 = vec2(0.809016994375, -0.587785252292);
    const vec2 k2 = vec2(-k1.x, k1.y);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
  }

  // Distance to the lens edge, negative inside.
  float lensSDF(vec2 frag) {
    vec2 p = frag - uCenter;
    if (uShape == 0) return length(p) - uSize;
    if (uShape == 1) {
      vec2 b = vec2(uSize * uAspect, uSize);
      float r = min(uRound, min(b.x, b.y));
      return sdBox(p, b - r) - r;
    }
    if (uShape == 2) {
      float r = min(uRound, uSize * 0.9);
      return sdHex(p, uSize - r) - r;
    }
    float r = min(uRound, uSize * 0.35);
    return sdStar(p, uSize * 1.2 - r, 0.5) - r;
  }

  // 0 to 1: how much of the largest blur this pixel gets.
  float lensMask(float d) {
    float t = clamp(-d / max(uFalloff, uPx), 0.0, 1.0);
    t = pow(t * t * (3.0 - 2.0 * t), uCurve);
    if (uDir == 1) return (1.0 - t) * clamp(0.5 - d / uPx, 0.0, 1.0);
    return t;
  }

  const int TAPS = 20;
  vec3 gaussian(sampler2D tex, vec2 px, vec2 dir, float sigma) {
    if (sigma < 0.3) return textureLod(tex, px / uRes, 0.0).rgb;
    float stepPx = max(1.0, sigma * 3.0 / float(TAPS));
    float lod = log2(stepPx);
    vec3 sum = vec3(0.0);
    float weights = 0.0;
    for (int i = -TAPS; i <= TAPS; i++) {
      float x = float(i) * stepPx;
      float w = exp(-0.5 * x * x / (sigma * sigma));
      sum += w * textureLod(tex, (px + dir * x) / uRes, lod).rgb;
      weights += w;
    }
    return sum / weights;
  }
`;

const lensHorizontalSource = `#version 300 es
  precision highp float;
  uniform sampler2D uScene;
  uniform float uMagnify;
  ${lensCommon}
  out vec4 outColor;
  void main() {
    vec2 frag = gl_FragCoord.xy;
    float m = lensMask(lensSDF(frag));
    vec2 source = uCenter + (frag - uCenter) * (1.0 - uMagnify * m);
    outColor = vec4(gaussian(uScene, source, vec2(1.0, 0.0), uSigma * m), 1.0);
  }
`;

const lensFinalSource = `#version 300 es
  precision highp float;
  uniform sampler2D uScene; // the picture, unblurred
  uniform sampler2D uBlurH; // after the horizontal pass (valid inside the lens's box only)
  uniform int uView; // index in LENS_VIEWS
  uniform float uGrain;
  uniform float uGrainSize;
  uniform vec2 uSeed;
  uniform float uFrost;
  uniform float uRim;
  ${lensCommon}
  out vec4 outColor;

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;
    float d = lensSDF(frag);
    float m = lensMask(d);
    float edge = 1.0 - smoothstep(0.0, 1.5 * uPx, abs(d + uPx));

    if (uView == 1) {
      // Falloff mask: white is full blur, with the lens outline drawn in cyan.
      outColor = vec4(mix(vec3(m), vec3(0.39, 0.78, 0.88), 1.0 - smoothstep(0.0, 1.5 * uPx, abs(d))), 1.0);
      return;
    }
    vec2 cell = floor(frag / uGrainSize) + uSeed;
    float n = hash(cell) + hash(cell + vec2(17.3, 41.7)) - 1.0; // triangular, -1 to 1
    if (uView == 3) {
      outColor = vec4(vec3(0.5 + n * uGrain * m), 1.0);
      return;
    }
    // Outside the lens: the plain picture (the blur texture is stale out there).
    if (m <= 0.0 && (uView == 2 || edge <= 0.0)) {
      outColor = vec4(textureLod(uScene, frag / uRes, 0.0).rgb, 1.0);
      return;
    }
    vec3 color = gaussian(uBlurH, frag, vec2(0.0, 1.0), uSigma * m);
    if (uView == 0) {
      color = mix(color, vec3(1.0), uFrost * m);
      color = mix(color, vec3(1.0), edge * uRim * 0.6);
      color += n * uGrain * m;
    }
    outColor = vec4(color, 1.0);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

let refresh = () => {};
let levelOf = () => 0;

/* Re-applies `params`. */
export function update() {
  refresh();
}

/* How strongly a "Driven by" setting (one or more comma-separated DRIVES) runs right now, 0 to
   1, faded out near any pose whose No-glitch list names `effect` (a value from EFFECTS). For
   layers outside this module, such as glitch-field.js. 0 until init has run, under reduced
   motion, or when WebGL is unavailable. */
export function driveLevel(drive, effect) {
  return levelOf(drive, effect);
}

export function init() {
  const container = document.querySelector('.intro-video-container');
  const video = document.querySelector('#myVideo');
  if (!container || !video) return;

  const canvas = document.createElement('canvas');
  // WebGL 2 where available (the lens needs its mipmaps on video-sized textures); the main
  // shader is GLSL 1.00, which runs in either.
  const contextOptions = { alpha: false, antialias: false };
  const gl = canvas.getContext('webgl2', contextOptions) || canvas.getContext('webgl', contextOptions);
  if (!gl) return;
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

  // Every program reads the triangle from attribute 0, so one buffer setup serves them all.
  const link = (vertexText, fragmentText) => {
    const vertex = compile(gl, gl.VERTEX_SHADER, vertexText);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentText);
    if (!vertex || !fragment) return null;
    const linked = gl.createProgram();
    gl.attachShader(linked, vertex);
    gl.attachShader(linked, fragment);
    gl.bindAttribLocation(linked, 0, 'position');
    gl.linkProgram(linked);
    return gl.getProgramParameter(linked, gl.LINK_STATUS) ? linked : null;
  };

  const program = link(vertexSource, fragmentSource);
  if (!program) return;
  gl.useProgram(program);

  // One oversized triangle covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Shape lens blur: its two programs and two render targets (the main pass's output and the
  // horizontal blur), each mipmapped. Without WebGL 2, or if a shader fails, the lens stays off.
  const lens = (() => {
    if (!isWebGL2) return null;
    const horizontal = link(lensVertexSource, lensHorizontalSource);
    const final = link(lensVertexSource, lensFinalSource);
    if (!horizontal || !final) return null;
    const locations = new Map([[horizontal, new Map()], [final, new Map()]]);
    const at = (target, name) => {
      const known = locations.get(target);
      if (!known.has(name)) known.set(name, gl.getUniformLocation(target, name));
      return known.get(name);
    };
    const makeTarget = () => ({ texture: gl.createTexture(), buffer: gl.createFramebuffer(), width: 0, height: 0 });
    return { horizontal, final, at, scene: makeTarget(), blurH: makeTarget() };
  })();

  const sizeTarget = (target, width, height) => {
    if (target.width === width && target.height === height) return;
    Object.assign(target, { width, height });
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  // Video frames. Their size is rarely a power of two, which WebGL 1 only allows without
  // mipmaps and with edges clamped. There is a small pool of them (see Frame history below).
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const makeFrame = () => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };

  const uniform = {};
  ['uCover', 'uResolution', 'uPixelRatio', 'uTime', 'uRgbAmount', 'uRgbMode', 'uRgbDir', 'uTearShift', 'uTearRows',
    'uTearRate', 'uTrackBand', 'uTrackBandHeight', 'uBandY', 'uRoll', 'uRollPos', 'uTearBend', 'uTearCursor',
    'uCursorY', 'uSplit', 'uInterlace', 'uInterlaceRows', 'uStack', 'uPaneEdge', 'uGrade', 'uBackdrop', 'uReveal',
    'uRevealSat', 'uRevealMode', 'uVisorView', 'uGlassGrade', 'uGlassBlend', 'uGlassUse', 'uGlassOwn',
    'uDarken'].forEach((name) => {
    uniform[name] = gl.getUniformLocation(program, name);
  });
  // Texture units: 0 the current frame, 1 and 2 the earlier frames for the time split, 3 the
  // earlier frame for interlace.
  gl.uniform1i(gl.getUniformLocation(program, 'uVideo'), 0);
  gl.uniform1i(gl.getUniformLocation(program, 'uRedFrame'), 1);
  gl.uniform1i(gl.getUniformLocation(program, 'uBlueFrame'), 2);
  gl.uniform1i(gl.getUniformLocation(program, 'uInterlaceFrame'), 3);

  // Frame history, for the RGB time split and interlace. Each new video frame goes into its own
  // texture from the pool; `history` records which texture was on screen, sampled at the video's frame rate,
  // newest last. A frame held still is the same texture over and over, so it costs nothing,
  // and once the head stops the history fills with it and the ghosts merge back in.
  // The pool grows only as needed: at most the frames the furthest effect reaches back, plus 2.
  const frames = [makeFrame()];
  const history = [];
  let latest = -1; // pool index of the newest frame
  let sampleClock = 0;

  // How many history samples back red and blue read from (0 while the split is off).
  const splitLags = () => {
    if (params.timeSplitOn !== true) return { red: 0, blue: 0 };
    const blue = Math.max(1, Math.round(params.timeSplitFrames));
    return { red: Math.max(1, Math.round(blue / 2)), blue };
  };
  // How many history samples back interlace's alternate rows read from (0 while it is off).
  const interlaceLag = () => (params.interlaceOn === true ? Math.max(1, Math.round(params.interlaceFrames)) : 0);
  const frameBack = (n) => (history.length ? history[Math.max(0, history.length - 1 - n)] : latest);

  const sampleHistory = (dt) => {
    const keep = Math.max(splitLags().blue, interlaceLag()) + 1;
    sampleClock = Math.min(sampleClock + dt, keep / FPS);
    while (sampleClock >= 1 / FPS) {
      sampleClock -= 1 / FPS;
      if (latest >= 0) history.push(latest);
    }
    if (history.length > keep) history.splice(0, history.length - keep);
  };

  // A pool texture no recorded frame is using, made if none is free.
  const freeFrame = () => {
    const busy = new Set(history);
    busy.add(latest);
    const index = frames.findIndex((_, i) => !busy.has(i));
    if (index !== -1) return index;
    frames.push(makeFrame());
    return frames.length - 1;
  };

  // Same box as the video, which stops 90px short of the bottom. It goes first in the
  // container so it stacks where the video did: under the dark overlay and the grain.
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0 0 90px 0',
    width: '100%',
    height: 'calc(100% - 90px)',
    pointerEvents: 'none',
    visibility: 'hidden', // until the first frame is drawn
  });
  container.prepend(canvas);

  let hasFrame = false; // a frame has been uploaded and drawn
  let lost = false; // the WebGL context is gone; the plain video shows
  let dirty = true; // the video is showing a frame the texture doesn't have yet
  let uploadedTime = -1;
  let pixelRatio = 1;
  let frameStacked = false; // the newest uploaded frame came from the stacked file

  // Source: the stacked file only plays while this canvas can grade it. Otherwise (WebGL off in
  // the panel, the context lost, or `stackOn` false) the live black and white file plays, as it
  // did before, so nobody sees the bright, ungraded color master. A switch keeps the playhead's
  // time; hero-video.js keeps steering it.
  const liveSrc = video.getAttribute('src');
  const isStacked = () => video.currentSrc.includes(STACK_FILE);
  const chooseSource = () => {
    const url = params.stackOn === true && params.webglOn !== false && !lost ? STACK_SRC : liveSrc;
    if (!url || video.getAttribute('src') === url) return;
    const time = video.currentTime;
    video.src = url;
    if (time > 0) {
      video.addEventListener('loadedmetadata', () => {
        video.currentTime = Math.min(time, video.duration - 1 / FPS);
      }, { once: true });
    }
  };
  chooseSource();

  // Driver readings, 0 to 1 (head velocity keeps its sign, -1 to 1), eased toward the latest
  // measurement each tick. See `strength()`.
  const drivers = { velocity: 0, cursor: 0, scroll: 0, awaken: 0, rewind: 0, start: 0, end: 0 };
  // Per effect, how far "No glitch" poses fade it out right now: 1 on such a pose, 0 clear of one.
  const clean = Object.fromEntries(EFFECTS.map(({ value }) => [value, 0]));
  let moving = 0; // 1 while the playhead moves, fading over REST_FADE once it stops
  let menuOpen = false;
  let awakening = false; // from the preloader, or a menu close, until following starts
  let cursorTravel = 0; // css px the pointer moved since the last tick
  let lastPointer = null;
  let lastVideoTime = null;
  document.addEventListener('preloader:complete', () => { awakening = true; });
  document.addEventListener('hero:follow', (event) => { if (event.detail.active) awakening = false; });
  document.addEventListener('menu:toggle', (event) => {
    menuOpen = event.detail.open;
    if (!menuOpen) awakening = true; // closing the menu replays the awaken
  });
  // Tearing state: where the tracking band is, how far the picture has rolled (0 to 1), and the
  // cursor's height on the canvas (0 bottom to 1 top) with how present it is (fades out while
  // the pointer is outside the window).
  let bandPos = 0.5;
  let rollPos = 0;
  let cursorY = 0.5;
  let cursorInside = false;
  let cursorPresence = 0;

  // Lens position, 0 to 1 from the top left of the canvas. It glides to its target (the X and Y
  // settings, or the pointer while following) on a quickTo, remade when the lag changes.
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  let pointerClient = null; // the pointer's last position in the window, outside ignored elements
  const lensPos = { x: params.lensX, y: params.lensY };
  let lensTarget = { x: lensPos.x, y: lensPos.y };
  let lensMove = null;
  let lensMoveLag = null;
  const steerLens = () => {
    let x = Number(params.lensX);
    let y = Number(params.lensY);
    if (params.lensFollow === true && finePointer.matches && cursorInside && pointerClient) {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        x = (pointerClient.x - box.left) / box.width;
        y = (pointerClient.y - box.top) / box.height;
      }
    }
    x = Math.max(0, Math.min(1, x));
    y = Math.max(0, Math.min(1, y));
    const lag = Math.max(0, Number(params.lensLag) || 0);
    if (lag !== lensMoveLag) {
      lensMoveLag = lag;
      lensMove = lag > 0 ? {
        x: gsap.quickTo(lensPos, 'x', { duration: lag, ease: 'power3.out' }),
        y: gsap.quickTo(lensPos, 'y', { duration: lag, ease: 'power3.out' }),
      } : null;
      lensTarget = { x: NaN, y: NaN }; // send the target again through the new tweens
    }
    if (x === lensTarget.x && y === lensTarget.y) return;
    lensTarget = { x, y };
    if (lensMove) {
      lensMove.x(x);
      lensMove.y(y);
    } else {
      gsap.killTweensOf(lensPos);
      Object.assign(lensPos, lensTarget);
    }
  };

  window.addEventListener('pointermove', (event) => {
    // Over an element marked data-hero-ignore (the tuning panel), the pointer counts as gone,
    // and its next move outside starts a fresh reading rather than a jump.
    if (event.target instanceof Element && event.target.closest('[data-hero-ignore]')) {
      cursorInside = false;
      lastPointer = null;
      return;
    }
    if (lastPointer) cursorTravel += Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y);
    lastPointer = { x: event.clientX, y: event.clientY };
    pointerClient = lastPointer;
    const box = canvas.getBoundingClientRect();
    if (box.height) cursorY = 1 - (event.clientY - box.top) / box.height;
    cursorInside = true;
  }, { passive: true });
  document.addEventListener('mouseout', (event) => { if (!event.relatedTarget) cursorInside = false; });

  const readDrivers = (dt) => {
    const ease = 1 - Math.exp(-dt / DRIVE_EASE);
    // Eases toward the reading, then lands on it exactly once within half a percent, so an effect
    // faded to nothing really is 0 and the canvas can stop redrawing.
    const approach = (key, target) => {
      drivers[key] += (target - drivers[key]) * ease;
      if (Math.abs(target - drivers[key]) < 0.005) drivers[key] = target;
    };

    const time = video.currentTime;
    const velocity = lastVideoTime === null ? 0 : (time - lastVideoTime) / dt;
    lastVideoTime = time;
    approach('velocity', Math.max(-1, Math.min(1, velocity / FULL_HEAD_SPEED)));

    approach('cursor', Math.min(1, cursorTravel / dt / FULL_CURSOR_SPEED));
    cursorTravel = 0;

    const box = container.getBoundingClientRect();
    approach('scroll', box.height ? Math.max(0, Math.min(1, -box.top / box.height)) : 0);
    approach('awaken', awakening ? 1 : 0);
    approach('rewind', menuOpen ? Math.abs(drivers.velocity) : 0);

    // Start and end of the current move, in frames from each end, faded out at rest. The video's
    // time only changes when its frame does, so a crawling head reads as stop-start; the eased
    // velocity smooths that out.
    if (Math.abs(drivers.velocity) * FULL_HEAD_SPEED > 0.02) moving = 1;
    else moving *= Math.exp(-dt / REST_FADE);
    const reach = Math.max(params.edgeFrames, 1) / FPS;
    const near = (distance) => moving * Math.max(0, 1 - distance / reach);
    approach('start', move.to === null ? 0 : near(Math.abs(time - move.from)));
    approach('end', move.to === null ? 0 : near(Math.abs(move.to - time)));

    // "No glitch" poses: for each effect a pose lists, 1 on the pose's frame, falling to 0
    // `cleanFrames` frames away. The effect is scaled by what is left (see `strength()`).
    const cleanReach = Math.max(params.cleanFrames, 1) / FPS;
    const cleanNow = Object.fromEntries(EFFECTS.map(({ value }) => [value, 0]));
    POSES.forEach(({ id }) => {
      const listed = cleanList(gaze[`${id}Clean`]);
      const at = parseTimecode(gaze[id]);
      if (!listed.length || at === null) return;
      const fade = Math.max(0, 1 - Math.abs(time - at) / cleanReach);
      listed.forEach((effect) => { if (effect in cleanNow) cleanNow[effect] = Math.max(cleanNow[effect], fade); });
    });
    if (awakening && move.to !== null) {
      // The whole scene, or only near its first frame (where the move set off) and/or its last.
      const at = cleanList(params.awakenCleanAt);
      const near = (frame) => Math.max(0, 1 - Math.abs(time - frame) / cleanReach);
      const fade = at.includes('whole scene') ? 1 : Math.max(
        at.includes('beginning') ? near(move.from) : 0,
        at.includes('end frame') ? near(move.to) : 0,
      );
      cleanList(params.awakenClean).forEach((effect) => { if (effect in cleanNow) cleanNow[effect] = Math.max(cleanNow[effect], fade); });
    }
    Object.keys(clean).forEach((effect) => {
      clean[effect] += (cleanNow[effect] - clean[effect]) * ease;
      if (Math.abs(cleanNow[effect] - clean[effect]) < 0.005) clean[effect] = cleanNow[effect];
    });

    // The tracking band drifts down the screen. The roll slips the picture up while it runs,
    // and once it stops, glides to whichever frame edge is nearer, like a TV catching vertical
    // hold, so the picture never stays shifted.
    bandPos = (((bandPos - TRACK_BAND_SPEED * dt) % 1) + 1) % 1;
    const rollSpeed = value('roll') * strength('tear') * ROLL_SPEED;
    if (rollSpeed > 0.01) {
      rollPos = (rollPos + rollSpeed * dt) % 1;
    } else if (rollPos) {
      const target = rollPos > 0.5 ? 1 : 0;
      rollPos += (target - rollPos) * ease;
      if (Math.abs(target - rollPos) < 0.0005) rollPos = 0;
    }
    cursorPresence += ((cursorInside ? 1 : 0) - cursorPresence) * ease;
  };

  const driveValue = (drive) => {
    switch (drive) {
      case 'always': return 1;
      case 'head speed': return Math.abs(drivers.velocity);
      case 'cursor': return drivers.cursor;
      case 'menu rewind': return drivers.rewind;
      case 'awaken': return drivers.awaken;
      case 'scroll': return drivers.scroll;
      case 'start frame': return drivers.start;
      case 'end frame': return drivers.end;
      default: return 0;
    }
  };

  // The strongest of the drives a setting names, faded out near a pose that lists the effect
  // under "No glitch". Shared with other layers through driveLevel().
  levelOf = (drive, effect) => {
    if (reducedMotion) return 0;
    const driven = String(drive ?? '').split(',')
      .reduce((most, name) => Math.max(most, driveValue(name.trim())), 0);
    return driven * (1 - (clean[effect] ?? 0));
  };

  // How strongly an effect runs right now, 0 to 1, from its `<group>On` and `<group>Drive`.
  const strength = (group) => (params[`${group}On`] === true ? levelOf(params[`${group}Drive`], group) : 0);

  // Canvas or plain video. The video only turns invisible once the canvas has a picture,
  // and opacity (not display or visibility) keeps it decoding frames.
  const show = () => {
    const useCanvas = params.webglOn !== false && hasFrame && !lost;
    canvas.style.visibility = useCanvas ? 'visible' : 'hidden';
    video.style.opacity = useCanvas ? '0' : '';
  };

  // RGB displacement: largest offset in device px (0 = off), and its direction. Directional
  // follows the head: the split points along the angle while the playhead moves forward, flips
  // when it moves back, and shrinks to nothing as it stops.
  const rgbUniforms = () => {
    const amount = strength('rgb') * value('rgbAmount') * pixelRatio;
    const mode = Math.max(0, RGB_MODES.indexOf(value('rgbMode')));
    const angle = (value('rgbAngle') * Math.PI) / 180;
    const along = RGB_MODES[mode] === 'directional' ? drivers.velocity : 1;
    return { amount, mode, x: Math.cos(angle) * along, y: Math.sin(angle) * along };
  };

  // Tearing and tracking, each part scaled by the effect's strength.
  const tearUniforms = () => {
    const s = strength('tear');
    return {
      shift: value('tearAmount') * TEAR_MAX_SHIFT * s,
      rows: Math.max(value('tearRows'), 1) * pixelRatio,
      band: value('trackBand') * s,
      roll: value('roll') * s,
      bend: value('tearBend'),
      cursor: value('tearCursor') * s * cursorPresence,
    };
  };

  // The lens draws while it is on and has strength, or always in its tuning views.
  const lensActive = () => lens !== null && params.lensOn === true
    && (strength('lens') > 0.001 || (params.lensView !== 'composite' && !reducedMotion));

  // The two lens passes, reading the main pass from lens.scene. Lengths go to device px.
  const drawLens = () => {
    const s = strength('lens');
    const width = canvas.width;
    const height = canvas.height;
    const percent = height / 100;
    const shape = Math.max(0, LENS_SHAPES.indexOf(params.lensShape));
    const size = Math.max(params.lensSize, 1) * percent * 0.5;
    const aspect = shape === 1 ? Math.max(params.lensAspect, 0.1) : 1;
    const sigma = Math.max(params.lensBlur, 0) * percent * s;
    const center = { x: lensPos.x * width, y: (1 - lensPos.y) * height };
    const setShared = (target) => {
      const at = (name) => lens.at(target, name);
      gl.uniform2f(at('uRes'), width, height);
      gl.uniform1f(at('uPx'), pixelRatio);
      gl.uniform2f(at('uCenter'), center.x, center.y);
      gl.uniform1i(at('uShape'), shape);
      gl.uniform1f(at('uSize'), size);
      gl.uniform1f(at('uAspect'), aspect);
      gl.uniform1f(at('uRound'), Math.max(params.lensRound, 0) * percent);
      gl.uniform1f(at('uSigma'), sigma);
      gl.uniform1f(at('uFalloff'), Math.max(params.lensFalloff, 0) * percent);
      gl.uniform1f(at('uCurve'), Math.max(params.lensCurve, 0.05));
      gl.uniform1i(at('uDir'), params.lensDirection === 'blur at the edge' ? 1 : 0);
    };

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, lens.scene.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Horizontal pass, only over the lens's box: the shape, plus the vertical blur's reach and a
    // margin for the mip levels it reads.
    const reachX = shape === 1 ? size * aspect : size * 1.25;
    const reachY = size * 1.25;
    const margin = Math.max(1, (sigma * 3) / 20) * 2 + 4 * pixelRatio;
    const left = Math.max(0, Math.floor(center.x - reachX - margin));
    const bottom = Math.max(0, Math.floor(center.y - reachY - sigma * 3 - margin));
    const right = Math.min(width, Math.ceil(center.x + reachX + margin));
    const top = Math.min(height, Math.ceil(center.y + reachY + sigma * 3 + margin));
    gl.bindFramebuffer(gl.FRAMEBUFFER, lens.blurH.buffer);
    gl.useProgram(lens.horizontal);
    setShared(lens.horizontal);
    gl.uniform1i(lens.at(lens.horizontal, 'uScene'), 0);
    gl.uniform1f(lens.at(lens.horizontal, 'uMagnify'), Math.max(params.lensMagnify, 0) * s);
    if (right > left && top > bottom) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(left, bottom, right - left, top - bottom);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lens.blurH.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Final pass to the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(lens.final);
    setShared(lens.final);
    const at = (name) => lens.at(lens.final, name);
    gl.uniform1i(at('uScene'), 0);
    gl.uniform1i(at('uBlurH'), 1);
    gl.uniform1i(at('uView'), Math.max(0, LENS_VIEWS.indexOf(params.lensView)));
    gl.uniform1f(at('uGrain'), Math.max(params.lensGrain, 0) * s);
    gl.uniform1f(at('uGrainSize'), Math.max(params.lensGrainSize, 0.5) * pixelRatio);
    const k = params.lensGrainAnimate === true ? Math.floor(gsap.ticker.time * 24) : 0;
    gl.uniform2f(at('uSeed'), (k * 37) % 1000, (k * 91) % 1000);
    gl.uniform1f(at('uFrost'), Math.max(params.lensFrost, 0) * s);
    gl.uniform1f(at('uRim'), Math.max(params.lensRim, 0) * s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(program);
  };

  // Color returned on the glass: under reduced motion an 'always' drive still counts, since the
  // color is part of the still frame, not motion.
  const revealLevel = () => {
    if (params.revealOn !== true) return 0;
    if (reducedMotion) return String(params.revealDrive).includes('always') ? 1 : 0;
    return levelOf(params.revealDrive, 'reveal');
  };

  // The page's darken overlay over the hero (.overlay.intro-video: a flat color at some opacity,
  // mix-blend-mode darken), read from its computed style: its gray level and opacity. [0, 0]
  // when it's missing, hidden or not a darken blend.
  const overlayEl = document.querySelector('.overlay.intro-video');
  const darkenLevel = () => {
    if (!overlayEl) return [0, 0];
    const style = getComputedStyle(overlayEl);
    if (style.mixBlendMode !== 'darken' || style.display === 'none') return [0, 0];
    const rgb = (style.backgroundColor.match(/[\d.]+/g) || []).map(Number);
    if (rgb.length < 3) return [0, 0];
    const alpha = rgb.length > 3 ? rgb[3] : 1;
    return [Math.max(rgb[0], rgb[1], rgb[2]) / 255, Number(style.opacity) * alpha];
  };

  const visorUniforms = () => {
    gl.uniform1f(uniform.uStack, frameStacked ? 1 : 0);
    gl.uniform1f(uniform.uPaneEdge, 1 / Math.max(video.videoHeight, 1));
    gl.uniform4f(uniform.uGrade, Number(params.gradeBlack), Number(params.gradeWhite), Number(params.gradeGamma),
      Number(params.gradeOut));
    gl.uniform1f(uniform.uBackdrop, Number(params.backdrop));
    gl.uniform1f(uniform.uReveal, Math.max(0, Math.min(1, Number(params.revealAmount))) * revealLevel());
    gl.uniform1f(uniform.uRevealSat, Math.max(0, Number(params.revealSaturation)));
    gl.uniform1f(uniform.uVisorView, Math.max(0, VISOR_VIEWS.indexOf(params.visorView)));
    gl.uniform1f(uniform.uRevealMode, Math.max(0, REVEAL_MODES.indexOf(params.revealMode)));
    gl.uniform3f(uniform.uGlassGrade, 2 ** Number(params.glassExposure), Math.max(0, Number(params.glassContrast)), 0);
    gl.uniform1f(uniform.uGlassBlend, Math.max(0, GLASS_BLENDS.indexOf(params.glassBlend)));
    const reaching = String(params.glassEffects).split(',').map((name) => name.trim());
    const use = GLASS_EFFECTS.map(({ value }) => (reaching.includes(value) ? 1 : 0));
    gl.uniform4f(uniform.uGlassUse, ...use);
    gl.uniform1f(uniform.uGlassOwn, use.includes(0) ? 1 : 0);
    const darken = params.glassAboveDarken === true ? darkenLevel() : [0, 0];
    gl.uniform2f(uniform.uDarken, darken[0], darken[1]);
  };

  const draw = () => {
    if (!video.videoWidth || !canvas.width) return;
    const withLens = lensActive();
    if (withLens) {
      sizeTarget(lens.scene, canvas.width, canvas.height);
      sizeTarget(lens.blurH, canvas.width, canvas.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, lens.scene.buffer);
    }
    gl.useProgram(program);
    // The picture's size: in the stacked file, one pane (half the frame's height).
    const paneHeight = video.videoHeight / (frameStacked ? 2 : 1);
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / paneHeight);
    gl.uniform2f(uniform.uCover, canvas.width / (video.videoWidth * scale), canvas.height / (paneHeight * scale));
    visorUniforms();
    gl.uniform2f(uniform.uResolution, canvas.width, canvas.height);
    gl.uniform1f(uniform.uPixelRatio, pixelRatio);
    gl.uniform1f(uniform.uTime, gsap.ticker.time);
    const rgb = rgbUniforms();
    gl.uniform1f(uniform.uRgbAmount, rgb.amount);
    gl.uniform1f(uniform.uRgbMode, rgb.mode);
    gl.uniform2f(uniform.uRgbDir, rgb.x, rgb.y);
    const tear = tearUniforms();
    gl.uniform1f(uniform.uTearShift, tear.shift);
    gl.uniform1f(uniform.uTearRows, tear.rows);
    gl.uniform1f(uniform.uTearRate, Math.max(value('tearRate'), 1));
    gl.uniform1f(uniform.uTrackBand, tear.band);
    gl.uniform1f(uniform.uTrackBandHeight, Math.max(value('trackBandHeight'), 0.01));
    gl.uniform1f(uniform.uBandY, bandPos);
    gl.uniform1f(uniform.uRoll, tear.roll);
    gl.uniform1f(uniform.uRollPos, rollPos);
    gl.uniform1f(uniform.uTearBend, tear.bend);
    gl.uniform1f(uniform.uTearCursor, tear.cursor);
    gl.uniform1f(uniform.uCursorY, cursorY);
    const lags = splitLags();
    gl.uniform1f(uniform.uSplit, lags.blue ? strength('timeSplit') : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, frames[frameBack(lags.red)]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, frames[frameBack(lags.blue)]);
    const lace = interlaceLag();
    gl.uniform1f(uniform.uInterlace, lace ? strength('interlace') : 0);
    gl.uniform1f(uniform.uInterlaceRows, Math.max(params.interlaceRows, 1) * pixelRatio);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, frames[frameBack(lace)]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frames[latest]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (withLens) drawLens();
  };

  // The split and interlace show only while they still read an older frame than the current one.
  const splitVisible = () => {
    const lags = splitLags();
    return lags.blue > 0 && strength('timeSplit') > 0.01
      && (frameBack(lags.red) !== latest || frameBack(lags.blue) !== latest);
  };
  const interlaceVisible = () => {
    const lace = interlaceLag();
    return lace > 0 && strength('interlace') > 0.01 && frameBack(lace) !== latest;
  };

  const upload = () => {
    const index = freeFrame();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frames[index]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    latest = index;
    frameStacked = isStacked();
    if (!history.length) history.push(index);
    uploadedTime = video.currentTime;
    dirty = false;
    draw();
    if (!hasFrame) {
      hasFrame = true;
      show();
    }
  };

  const resize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (hasFrame) draw();
  };
  new ResizeObserver(resize).observe(container);
  resize();

  let visible = true;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) dirty = true;
  }).observe(container);

  // While the playhead moves, hero-video.js starts a new seek on every tick, before this
  // module's tick runs, so a check there would always find the video mid-seek and never copy a
  // frame. Instead each frame is copied the moment its seek finishes, when it is ready. The tick
  // below only catches a frame whose event was missed (off screen, or switched back on).
  const ready = () => !lost && visible && params.webglOn !== false && video.readyState >= 2 && !video.seeking;
  ['loadeddata', 'seeked'].forEach((type) => video.addEventListener(type, () => {
    dirty = true;
    if (ready()) upload();
  }));

  // Each tick: read the drivers, catch any missed frame, and redraw while an effect is running
  // (and once more as it fades to nothing, so its last trace is cleared).
  let effectWasOn = false;
  let lastReveal = -1;
  gsap.ticker.add((time, deltaTime) => {
    const dt = Math.min(Math.max(deltaTime / 1000, 0.001), 0.1);
    randomize(time);
    readDrivers(dt);
    sampleHistory(dt);
    steerLens();
    if (ready() && (dirty || video.currentTime !== uploadedTime)) {
      upload();
      return;
    }
    if (!hasFrame || lost || !visible || params.webglOn === false) return;
    const tear = tearUniforms();
    const effectOn = rgbUniforms().amount > 0.05 || rollPos !== 0 || splitVisible() || interlaceVisible() || lensActive()
      || (tear.shift > 0 && (tear.shift * canvas.width > 0.05 || tear.band > 0.001 || tear.cursor > 0.001));
    // A driven color reveal fades in and out, so redraw while it changes.
    const reveal = frameStacked ? revealLevel() : 0;
    const revealChanged = Math.abs(reveal - lastReveal) > 0.001;
    lastReveal = reveal;
    if (effectOn || effectWasOn || revealChanged) draw();
    effectWasOn = effectOn;
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    chooseSource();
    show();
  });

  refresh = () => {
    if (params.webglOn !== false) dirty = true;
    chooseSource();
    show();
  };
}
