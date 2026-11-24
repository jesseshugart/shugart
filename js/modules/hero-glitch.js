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

import { startProgram, whenProgramsDone } from '../core/gl-programs.js';
import { trail } from './fluid-cursor.js';
import { gsap, reducedMotion } from '../core/setup.js';
import { move, FPS, parseTimecode, sequence, SEQUENCES, previewMotion } from './hero-video.js';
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
  { value: 'ascii', label: 'ASCII layer' }, // the layer in ascii-layer.js, over the bitmap
  { value: 'pixel', label: 'Pixel reveal' },
  { value: 'relight', label: 'Relight' },
  { value: 'focus', label: 'Focus' }, // a lens blur under noise, sharp inside a ring (after every other WebGL stage) // the cursor light on her, from the depth pane (visor stage) // the cursor's pixel grid uncovering the color (visor stage)
];

/* The RGB displacement patterns. */
export const RGB_MODES = ['lens', 'directional', 'banded', 'noise'];

/* Shape lens blur choices. */
export const LENS_SHAPES = ['circle', 'rounded rectangle', 'hexagon', 'star', 'face', 'glass'];
/* Relight's tuning views: the result, the surface direction (as color), the light alone, the
   shadows alone. */
export const RELIGHT_VIEWS = ['composite', 'surface', 'light only', 'shadows only', 'color mask'];
/* What Relight does with its light: shade her (light), lift the black and white where it falls
   so the footage's color shows (color mask), or both. */
export const RELIGHT_MODES = ['light', 'color mask', 'light and color'];
/* Where Relight's light comes from: a point at the cursor, or a sun whose direction the cursor's
   place on the screen sets (high: from above, shining south). */
/* What Relight's light does when the cursor leaves the window: stays where the cursor left and
   dims out, as if off into the distance (fade out); goes out past the nearest edge (stay off);
   or glides back to its rest position (rest). */
export const RELIGHT_LEAVES = ['fade out', 'stay off', 'rest'];
export const RELIGHT_AIMS = ['at the cursor', 'aimed by the cursor'];

/* The objects the Lens blur effect can take the shape of (its Objects choice). The geometric
   shapes above are for Glass elements on the page (glass.js) only. */
export const LENS_OBJECTS = ['face', 'glass'];
const lensObject = () => (LENS_OBJECTS.includes(params.lensShape) ? params.lensShape : LENS_OBJECTS[0]);
/* The mask shapes ('face', 'glass'): the lens takes the shape of her face or the visor glass,
   following them as she moves (stacked file only; nothing is blurred on the live file). The main
   pass writes the mask's signed distance into its alpha, which the lens passes read as their
   shape: LENS_MASK_RANGE (% of the hero's height) either side of the edge, square-root encoded
   so it stays exact near the edge. Face shape and Glass shape reshape it. */
const LENS_MASK_SHAPES = { face: 1, glass: 2 };
const LENS_MASK_RANGE = 20;
export const LENS_DIRECTIONS = ['blur inside', 'blur at the edge'];
export const LENS_VIEWS = ['composite', 'falloff mask', 'blur only', 'grain only'];

/* The visor's stacked scrub file (VISOR-BRIEF.md, Assets delivered): 3200 x 1440, the color
   master, the mattes (red subject, green her face under the glass, blue the whole glass), depth
   and its baked slopes, in a 2 x 2 grid of 1600 x 720 panes (STACK_COLS, STACK_ROWS).
   It is only ever shown through this canvas, which grades it; without WebGL, or with the
   canvas off, the live black and white file plays instead. */
export const STACK_FILE = 'gaze-stack-1600.mp4';
/* Its panes, read left to right, top to bottom (a column of four would pass the 2304 px height
   limit of many hardware H.264 decoders): 0 the color master, 1 the mattes, 2 depth (Video Depth
   Anything Large, gray, near is white), 3 the depth's slopes, baked from the float depth (red
   across, green up, in depth units per pane height: 0.5 + 0.5 * slope / STACK_SLOPE_SCALE).
   Every reader takes its pane through stackPane() or the GLSL stackUv(), so a change of layout
   changes only this. Built by Build/depth/build_stack_grid.py. (A full-size 2400 x 1620 layout,
   build_stack.py, was tried and set aside 2026-11-24: its half-size mattes and depth gave a dark
   rim along her profile.) */
export const STACK_COLS = 2;
export const STACK_ROWS = 2;
export const STACK_SIZE = [3200, 1440];
export const STACK_SLOPE_SCALE = 5.323; // from build_stack_grid.py's run
/* How every hero layer fits the footage to its canvas: like object-fit cover, but never taller
   than HERO_MAX_HEIGHT css px. Past that (a wide window) the picture stops growing; the space
   beside it shows the footage's edge carried outward (every read clamps to its pane's edge), so
   the backdrop's color extends. canvas: the layer's canvas (its pixel size and css height);
   paneWidth, paneHeight: the picture in the video's pixels. Returns { scale, cover }: device px
   per video px, and the share of the pane the canvas spans across and down (over 1 past it). */
export const HERO_MAX_HEIGHT = 1080;
/* What shows past the picture once it stops growing: the page (every hero layer is cut to the
   picture) or the backdrop's edge extended. */
export const HERO_SIDES = ['page', 'extend'];
export function heroFit(canvas, paneWidth, paneHeight) {
  const width = canvas.width;
  const height = canvas.height;
  const cssHeight = canvas.clientHeight || height;
  const cap = (HERO_MAX_HEIGHT * (height / cssHeight)) / Math.max(paneHeight, 1);
  const scale = Math.min(Math.max(width / Math.max(paneWidth, 1), height / Math.max(paneHeight, 1)), cap);
  return { scale, cover: [width / (paneWidth * scale), height / (paneHeight * scale)] };
}

/* A pane of a frame, in the video's own pixels: { x, y, width, height } (y from the top). */
export function stackPane(video, pane) {
  const w = (video?.videoWidth || STACK_SIZE[0]) / STACK_COLS;
  const h = (video?.videoHeight || STACK_SIZE[1]) / STACK_ROWS;
  return { x: (pane % STACK_COLS) * w, y: Math.floor(pane / STACK_COLS) * h, width: w, height: h };
}
/* GLSL: a uv within a pane (0 to 1, y up) to a uv within the frame, for a pane numbered left to
   right, top to bottom. Frames are uploaded flipped, so the top row is the top of the texture.
   edge keeps the read off the seams between panes. */
export const STACK_GLSL = `
vec2 stackUv(vec2 v, float pane, float edge) {
  vec2 size = vec2(1.0 / ${STACK_COLS}.0, 1.0 / ${STACK_ROWS}.0);
  float col = mod(pane, ${STACK_COLS}.0);
  float row = floor(pane / ${STACK_COLS}.0);
  vec2 lo = vec2(col, ${STACK_ROWS}.0 - 1.0 - row) * size;
  return clamp(lo + v * size, lo + edge, lo + size - edge);
}
`;
const STACK_SRC = `./assets/video/gaze-final/${STACK_FILE}`;

/* Visor stage tuning views: the finished picture, or one of the stacked file's layers. */
export const VISOR_VIEWS = ['composite', 'color master', 'subject matte', 'face matte (green)',
  'mattes over picture', 'glass matte (blue)', 'mask: display', 'mask: rim', 'mask: inner falloff',
  'mask: outer falloff', 'mask: face cast', 'mask: outside', 'masks over picture', 'distance field', 'depth'];

/* The visor's masks. All but the last are derived in the shader from one source, the glass
   matte (blue): the glass itself, its display area (the glass inset), a rim band along its edge,
   falloffs inside and outside the edge, light cast down from it onto her face, and everything
   outside it. The last is her face under the glass, the hand-masked face matte (green). A layer may
   use several; it takes the strongest of them at each pixel. */
export const VISOR_MASKS = [
  { value: 'glass', label: 'Glass' },
  { value: 'display', label: 'Display (inset)' },
  { value: 'rim', label: 'Rim band' },
  { value: 'inner', label: 'Inner falloff' },
  { value: 'outer', label: 'Outer falloff' },
  { value: 'cast', label: 'Face cast' },
  { value: 'outside', label: 'Outside the visor' },
  { value: 'face', label: 'Face (under the glass)' },
];
/* The rim: the glass minus the display inset (VISOR-BRIEF.md), or a band of its own along the edge. */
export const RIM_MODES = ['glass minus inset', 'band'];
/* Which matte the derived visor masks are built from: the glass (blue, the default) or her face
   under the glass (green), so the inset, rim, falloffs and the rest can follow the face's outline. */
export const MASK_SOURCES = ['glass (blue)', 'face (green)'];

/* The main-pass effects that can be limited to visor masks (`<effect>Mask`), in the shader's order. */
const FX_MASKED = ['tear', 'rgb', 'timeSplit', 'interlace'];
const DERIVED_MASKS = ['display', 'rim', 'inner', 'outer', 'cast', 'outside'];

/* Light layers over the glass color, bottom of the stack first. Each is the same kind of layer:
   a flat color through any mix of VISOR_MASKS, with its own opacity, blend mode, drive, Surface
   (the color scaled by the footage's brightness under it, so light lands on her features),
   Subject only (cut by the subject matte) and Above the darken overlay. Their names and masks
   are only starting points: any of them can be any light. */
export const VISOR_LAYERS = [
  { id: 'outShade', label: 'Outside shade' },
  { id: 'faceLight', label: 'Face light' },
  { id: 'displayLight', label: 'Display light' },
  { id: 'glow', label: 'Glow' },
  { id: 'rimLight', label: 'Rim light' },
];

/* How the glass gets its color. layer: the footage's own color as a layer of its own, cut out by
   the visor matte and laid over the black and white picture with its own exposure, contrast,
   saturation, blend mode and opacity, untouched by the grade. natural: the footage's hue and
   saturation laid onto the graded black and white brightness, so the glass stays exactly as
   bright as the grade made it. levels: the grade's Levels run on each channel (the first
   version; its gamma multiplies the differences between channels, so colors come out
   overdriven). */
export const REVEAL_MODES = ['layer', 'natural', 'levels'];

/* Blend modes for the glass layer against the black and white picture under it. */
/* The darkening layer's blend modes (CSS mix-blend-mode) and fills. */
export const DARKEN_BLENDS = ['darken', 'multiply', 'normal', 'color-burn', 'overlay', 'soft-light', 'hard-light',
  'luminosity', 'color', 'screen', 'lighten', 'difference', 'exclusion'];
export const DARKEN_FILLS = ['solid', 'linear gradient', 'radial gradient'];
export const DARKEN_SIZES = ['closest-side', 'farthest-side', 'closest-corner', 'farthest-corner'];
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
  gradeBlack: 0.1, // Levels input black point, 0 to 1
  gradeWhite: 0.98, // Levels input white point
  gradeGamma: 0.55, // under 1 darkens the mid tones
  gradeOut: 0.38, // Levels output white: the brightest the picture gets
  // Background: everything outside her and the visor (not the subject matte, not the glass).
  // Applied after the black and white grade; Backdrop above is its brightness.
  heroSides: 'page', // one of HERO_SIDES
  bgOn: true,
  bgContrast: 1, // contrast around Pivot (1 unchanged)
  bgPivot: 0.18, // the grey level contrast turns around
  bgColor: 0, // how much of the footage's own color returns on it (0 black and white, 1 its color)
  bgTint: '#4173b4', // a color laid over it (color blend: its hue at the picture's brightness)
  bgTintAmount: 0, // 0 to 1
  bgDarkenColor: '#0c0c0c', // the page's darken overlay over the whole hero (.overlay.intro-video): its color
  bgDarkenOpacity: 0.2, // and opacity (of the whole layer)
  bgDarkenBlend: 'normal', // one of DARKEN_BLENDS
  bgDarkenFill: 'solid', // one of DARKEN_FILLS; a gradient runs from Color to Color 2
  bgDarkenColor2: '#0c0c0c', // the gradient's second color
  bgDarkenAlpha1: 1, // the first color's own opacity, 0 to 1 (gradients)
  bgDarkenAlpha2: 0, // the second color's own opacity
  bgDarkenStart: 0, // where the first color ends, % along the gradient
  bgDarkenEnd: 100, // where the second color begins
  bgDarkenAngle: 180, // linear: degrees, 0 toward the top, 90 toward the right, 180 toward the bottom
  bgDarkenX: 50, // radial: centre, % across
  bgDarkenY: 50, // radial: centre, % down
  bgDarkenSize: 'farthest-corner', // radial: one of DARKEN_SIZES
  backdrop: 0.82, // brightness of everything outside the subject matte, against the graded value (1 unchanged)
  visorView: 'composite', // one of VISOR_VIEWS; the others are for tuning
  revealOn: true, // the footage's own color returns on the glass (the visor matte)
  revealAmount: 1, // 0 to 1; how much color returns there
  revealSaturation: 0.76, // 0 gray, 1 the footage's color, up to 2 for more
  revealMode: 'layer', // one of REVEAL_MODES
  // The glass layer (revealMode 'layer'). revealAmount is its opacity, revealSaturation its saturation.
  glassExposure: -0.85, // stops: -1 halves the brightness, 1 doubles it
  glassContrast: 1.29, // around the mid tone; 1 unchanged
  glassBlend: 'normal', // one of GLASS_BLENDS
  glassEffects: 'timeSplit, interlace, tear, rgb', // the GLASS_EFFECTS that reach the glass; the rest leave it intact
  glassAboveDarken: true, // the glass shows at full strength over the page's darken overlay (.overlay.intro-video)
  glassMask: 'glass', // the VISOR_MASKS the glass color shows through (comma-separated)
  revealDrive: 'always',

  // Visor masks, derived from the glass matte. Lengths are % of the hero's height.
  // The glass matte's own Levels, applied before anything reads it. The video stores color at half
  // resolution, so the green matte's sharp edge bleeds into the blue: the glass dips to about 0.8
  // along the green matte's edge (now her face's outline), a ghost of it. Everything above the white point counts as glass.
  maskSource: 'glass (blue)', // one of MASK_SOURCES: the matte every derived mask (and the Glass mask) is built from
  matteBlack: 0.27, // the glass matte's black point, 0 to 1 (clears compression traces outside it)
  matteWhite: 0.48, // its white point (fills the dip along the old green edge)
  // Glass shape: reshapes the glass mask itself, rebuilt from its distance field, so the Glass mask
  // and every mask derived from it (display, rim, falloffs, outside) follow. Off, the matte is used
  // as it is. Reaches the effects in this module only; the overlay layers' own glass masks (bitmap,
  // glitch field, ASCII) still read the plain matte.
  glassShapeOn: true,
  glassInset: 0.05, // how far the edge moves inward (+, contracts the glass) or outward (-)
  glassFeather: 0, // width of its soft edge (0 keeps it crisp, antialiased)
  glassNoise: 0, // edge noise: how far moving noise pushes the edge in and out
  glassNoiseSize: 0.3, // edge noise: size of its bumps
  glassNoiseSpeed: 0.35, // edge noise: how fast it moves (0 holds it still)
  glassNoiseDrive: 'always', // what sets the edge noise's strength (DRIVES, comma-separated)
  glassBlocks: 0, // blocky edge: the edge is read in square blocks this size (0 off)
  // Face shape: the same for her face mask (the green matte, 'face' in every Masks list), from its
  // own distance field (the field's alpha channel). Like the glass shape, this canvas only.
  faceShapeOn: true,
  faceInset: 1.65, // how far the face's edge moves inward (+, contracts) or outward (-)
  faceFeather: 3.7, // width of its soft edge
  faceNoise: 0, // edge noise: how far moving noise pushes the edge in and out
  faceNoiseSize: 0.7, // edge noise: size of its bumps
  faceNoiseSpeed: 0.5, // edge noise: how fast it moves (0 holds it still)
  faceNoiseDrive: 'always', // what sets the edge noise's strength (DRIVES, comma-separated)
  faceBlocks: 0, // blocky edge: square blocks this size (0 off)
  maskInset: 0, // display: how far inside the glass's edge the display starts
  maskInsetSoft: 0.95, // display: width of its soft edge
  maskRimMode: 'glass minus inset', // one of RIM_MODES; the band settings below apply to 'band'
  maskRimOffset: 0.7, // rim: the band's center, moved inward (+) or outward (-) from the edge
  maskRimWidth: 0.55, // rim: band width
  maskRimSoft: 0.86, // rim: soft edge on each side
  maskInnerReach: 1.7, // inner falloff: 1 at the edge, 0 this far inside
  maskInnerCurve: 1.15, // inner falloff: over 1 hugs the edge, under 1 spreads inward
  maskOuterReach: 0.1, // outer falloff: 1 at the edge, 0 this far outside
  maskOuterCurve: 2, // outer falloff: as the inner curve
  maskOutsideGap: 0, // outside: starts this far out from the glass's edge
  maskOutsideSoft: 0, // outside: width of its soft edge (0 follows the matte's own edge)
  maskCastLength: 17.5, // face cast: how far down the light carries
  maskCastSpread: 0, // face cast: blur of the cast shape, so it spreads as it falls
  maskCastAngle: -40, // face cast: degrees from straight down (+ toward her right of screen)
  maskCastCurve: 2.3, // face cast: fade along its length; over 1 fades sooner
  maskCastSkipGlass: true, // face cast: not on the glass itself, only below and around it

  // Light layers (VISOR_LAYERS), all off to start.
  outShadeOn: true, outShadeMask: 'glass, display, rim, inner, outer, cast, outside, face', outShadeColor: '#28292a', outShadeAmount: 0.24,
  outShadeBlend: 'multiply', outShadeSurface: 0.47, outShadeSubject: true, outShadeAboveDarken: true, outShadeDrive: 'always',
  faceLightOn: true, faceLightMask: 'cast', faceLightColor: '#81b0ee', faceLightAmount: 0.36,
  faceLightBlend: 'lighten', faceLightSurface: 0.61, faceLightSubject: true, faceLightAboveDarken: false, faceLightDrive: 'always',
  displayLightOn: true, displayLightMask: 'display, cast', displayLightColor: '#7fd4ff', displayLightAmount: 0.65,
  displayLightBlend: 'color', displayLightSurface: 0.27, displayLightSubject: false, displayLightAboveDarken: true, displayLightDrive: 'always',
  glowOn: false, glowMask: 'outer', glowColor: '#7fd4ff', glowAmount: 0.5,
  glowBlend: 'add', glowSurface: 0, glowSubject: false, glowAboveDarken: true, glowDrive: 'always',
  rimLightOn: false, rimLightMask: 'rim', rimLightColor: '#ffffff', rimLightAmount: 0.6,
  rimLightBlend: 'add', rimLightSurface: 0, rimLightSubject: false, rimLightAboveDarken: true, rimLightDrive: 'always',
  edgeFrames: 8, // video frames the Start frame and End frame drives cover at each end of a move
  cleanFrames: 6, // video frames around a pose over which its "No glitch" effects fade out
  awakenClean: '', // effects kept off through the awaken scene (comma-separated EFFECTS values)
  awakenCleanAt: 'whole scene', // when: 'whole scene', or 'beginning' and/or 'end frame' (within cleanFrames of each)

  // 1. Frames
  timeSplitOn: true, // red and blue come from earlier frames than green, so motion leaves color ghosts
  timeSplitFrames: 8, // how many video frames blue trails green (red trails half as far); merges at rest
  timeSplitDrive: 'always',
  timeSplitMask: 'display', // VISOR_MASKS it is limited to (comma-separated); empty runs it everywhere
  interlaceOn: false, // alternate rows show the current frame and an earlier one; combs apart in motion
  interlaceFrames: 2, // how many video frames behind the alternate rows are; they catch up at rest
  interlaceRows: 3, // css pixels per row
  interlaceDrive: 'always',
  interlaceMask: '', // VISOR_MASKS it is limited to (comma-separated); empty runs it everywhere

  // 2. Shape
  tearOn: false, // rows slide sideways, like a weak analog signal
  tearAmount: 0.11, // 0 to 1; how far a row may slide, up to a tenth of the screen
  tearRows: 4, // css pixels per torn row
  tearRate: 12, // how many times per second the tear pattern changes
  trackBand: 0.4, // 0 to 1; strength of the tracking band, a strip where rows tear hardest
  trackBandHeight: 0.12, // band height, as a share of the screen
  roll: 0, // 0 to 1; vertical roll, the picture slipping up the screen
  tearBend: 0, // 0 to 1; bright areas slide further than dark ones, so tears follow the face
  tearCursor: 0, // 0 to 1; a tear band that follows the cursor's height
  tearDrive: 'head speed',
  tearMask: '', // VISOR_MASKS it is limited to (comma-separated); empty runs it everywhere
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
  rgbAmount: 8.5, // largest offset, in css pixels
  rgbAngle: 135, // direction of the split in degrees (directional and banded)
  rgbDrive: 'head speed, start frame, end frame',
  rgbMask: 'glass', // VISOR_MASKS it is limited to (comma-separated); empty runs it everywhere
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
  lineOn: true, // a line screen: line thickness follows the brightness underneath
  lineSpacing: 10, // css pixels from one line to the next
  lineMin: 0.42, // 0 to 1; line thickness in the shadows
  lineMax: 0.61, // 0 to 1; line thickness in the highlights
  lineDrive: 'always',
  tintOn: true, // maps the picture to a single color, dark to bright
  tintHue: 266, // hue of the tint, in degrees (0 red, 120 green, 240 blue)
  tintAmount: 1, // 0 to 1; how much of the original color gives way to the tint
  tintDrive: 'always',

  // 5. Lens (needs WebGL 2; off without it)
  // Focus: a lens blur under noise. Sharp inside the inner ring, blurring out to the outer ring
  // and beyond, the blur a disc (like an out of focus lens) sampled through noise, so it reads as
  // grain rather than a smooth smear; colors can split along it (dispersion). The shape is an
  // ellipse: radii along its angle, Aspect the ratio of that radius to the one across it. Drawn
  // after every other WebGL stage (the lens blur included). WebGL 2. Off to start.
  focusOn: false,
  focusDrive: 'always',
  focusX: 0.5, // centre, 0 left to 1 right
  focusY: 0.45, // centre, 0 top to 1 bottom
  focusInner: 7, // sharp radius, % of the hero's height (along the angle)
  focusOuter: 38, // where the blur is full, % of the hero's height
  focusAspect: 1, // the ellipse: radius along the angle over the one across it
  focusAngle: 0, // degrees; 0 has the handle straight up
  focusCurve: 1.3, // falloff from inner to outer: above 1 stays sharp longer
  focusBlur: 2.5, // the largest blur radius, % of the hero's height
  focusGrain: 1, // noise in the blur: 0 smooth, 1 fully stochastic (grainy)
  focusGrainAnimate: true, // the noise changes every frame
  focusDispersion: 0.35, // colors split along the blur, outward from the centre
  focusSamples: 24, // samples per pixel (more is smoother, costs more)
  focusFollow: false, // the centre trails the cursor (fine pointers)
  focusLag: 0.5, // seconds it takes to catch up
  // Relight: a light that follows the cursor, shading her from the depth pane (after the
  // Codrops "Relighting Images" technique, written fresh for WebGL 1): the depth's slope gives each
  // point's facing, with fine detail from the picture's own brightness; the light sits at the
  // cursor, Height above her, with distance falloff, a highlight and soft shadows found by
  // stepping toward the light through the depth. Ambient dims the footage's own lighting so the
  // cursor light can shape her. Her only (the subject matte). Stacked file only.
  relightOn: true,
  relightDrive: 'always',
  relightIntensity: 3.25, // the light's strength
  relightColor: '#fff1e2', // its color
  relightAmbient: 1, // how bright her unlit side stays (1 leaves the footage's own lighting)
  relightHeight: 0.47, // the light's height above her, in hero heights
  relightSize: 0.23, // the light's radius, hero heights: 0 a point (hard, splotchy), larger a soft box
  relightRadius: 1.09, // falloff distance, in hero heights
  relightRelief: 0.45, // how deep her depth range is, in hero heights (more: stronger shading)
  relightDetail: 0.38, // fine detail from the picture's brightness (pores, edges, lips)
  relightBaked: true, // the surface from the slopes baked from the float depth (smooth, crisp edges); off works them out from the 8-bit depth
  relightSmooth: 2, // css px the surface is smoothed over: more keeps only the broad forms (the 8-bit way needs about 12)
  relightSpecular: 0.82, // highlight strength
  relightShininess: 63, // highlight tightness
  relightShadow: 0.35, // shadow strength
  relightSoftness: 0.021, // shadow edge softness, in hero heights
  relightSteps: 14, // shadow samples toward the light (up to 24)
  relightLeave: 'fade out', // one of RELIGHT_LEAVES
  relightFadeOut: 1.4, // seconds the light takes to dim out when the cursor leaves (fade out)
  relightFadeIn: 0.5, // seconds it takes to come back up when the cursor returns
  relightFollow: true, // the light follows the cursor (fine pointers); else it sits at X and Y
  relightX: 0.3, // rest position, 0 left to 1 right (also where it goes when the pointer leaves)
  relightY: 0.3, // 0 top to 1 bottom
  relightLag: 0.45, // seconds the light takes to catch up with the cursor
  relightAim: 'aimed by the cursor', // one of RELIGHT_AIMS
  relightTilt: 60, // degrees the light leans from straight on with the cursor at a screen edge (aimed)
  relightAimFlip: false, // reverse the aim (cursor high: light from below)
  relightView: 'composite', // one of RELIGHT_VIEWS
  relightMode: 'color mask', // one of RELIGHT_MODES
  relightMaskFrom: 1.57, // light level (light times Intensity) where color starts to show
  relightMaskTo: 2.5, // light level where it is fully shown
  relightMaskExposure: 0, // the revealed color's exposure, stops
  relightMaskSaturation: 1, // its saturation
  relightMaskAbove: true, // shown at full strength over the page's darken overlay
  relightMaskTone: 0.37, // 0: the color at the grey treatment's own brightness (hue and saturation only, no heavy lights or darks); 1: the footage's own lighting
  relightMaskSpecular: 0, // how much the highlight shapes the mask (it opens most where surfaces catch the light); nothing is added as light
  relightMaskCurve: 1, // mask contrast: above 1 keeps the reveal on the brightest, most squarely lit surfaces
  relightMaskBlur: 10, // lens blur on the mask, css px (0 off); only in the band at the bottom
  relightMaskBlurTop: 27, // the band's top, % of the hero's height from the bottom
  relightMaskBlurFeather: 20, // % over which the blur fades out below Top
  relightMaskBlurNoise: 1, // 0 smooth, 1 grainy (the samples spread by noise)
  relightMaskBlurAnimate: false, // the noise changes every frame
  relightMaskBlurSamples: 10, // samples (up to 16; each reads the mask again)
  relightMaskSurface: 0.27, // how much her forms shape the light for the mask: 0 a pool fading with distance only, 1 fully shaped
  // Pixel reveal: the cursor uncovers the footage's color behind the black and white grade
  // through a grid of square cells pinned to the screen. Each cell remembers how close and how
  // recently the cursor passed (the trail, 0 to 1); each object (background, her, the glass,
  // her face) shows its color where the trail passes its own threshold (reach: 1 opens wide
  // around the cursor, near 0 only right under it) at its own amount. Stacked file only.
  // Trail reveal: the cursor trail (fluid-cursor.js) as a mask; where its cells are, the black
  // and white lifts and the footage's color shows. Per region amounts, like the pixel reveal.
  trailOn: true,
  trailGain: 1.6, // mask strength from the trail's density
  trailTone: 0.25, // 0 the color at the grey's brightness, 1 the footage's own lighting
  trailExposure: 0, // stops
  trailSaturation: 1,
  trailAbove: true, // shown at full strength over the darken overlay
  trailBg: 1, trailSubject: 1, trailGlass: 1, trailFace: 1, // per region amounts
  pixOn: false,
  pixDrive: 'always',
  pixCell: 14, // cell size, css px
  pixGap: 1, // css px left between cells, so the grid shows in what is revealed
  pixBrush: 9, // brush radius, % of the hero's height
  pixFalloff: 0.7, // 0 a hard brush edge, 1 a soft one (more of it falls under each object's reach)
  pixTrail: 0.9, // seconds a cell takes to fade back to black and white
  pixDither: 0.3, // per-cell randomness of where an object's edge falls
  pixFlicker: 0.08, // share of cells in the trail that blink at random
  pixFlickerRate: 12, // blinks per second
  pixExposure: 0, // the revealed color's exposure, stops
  pixSaturation: 1, // its saturation
  pixAboveDarken: true, // shown at full strength over the page's darken overlay
  pixBgAmount: 1, pixBgReach: 0.7, // the background (outside her)
  pixSubjectAmount: 0, pixSubjectReach: 0.5, // her, outside the glass
  pixGlassAmount: 0, pixGlassReach: 0.9, // the visor glass
  pixFaceAmount: 0, pixFaceReach: 0.9, // her face under the glass
  lensOn: false, // a shape over the picture: blurred inside, sharpening across a falloff band, grain on top
  lensShape: 'face', // one of LENS_OBJECTS: the object the lens takes the shape of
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
  ${STACK_GLSL}
  uniform vec4 uGrade; // Levels: input black, input white, gamma, output white
  uniform float uBackdrop; // brightness outside the subject matte
  uniform vec4 uBg; // on, contrast, pivot, color return
  uniform vec4 uBgTint; // tint color, amount
  uniform float uReveal; // 0 to 1, color returned through the visor matte
  uniform float uRevealSat;
  uniform float uRevealMode; // index in REVEAL_MODES
  uniform vec3 uGlassGrade; // exposure (a multiplier), contrast, unused
  uniform float uGlassBlend; // index in GLASS_BLENDS
  uniform vec4 uGlassUse; // which effects reach the glass: time split, interlace, tear, rgb (1 or 0)
  uniform float uGlassOwn; // 1 when the glass leaves out some effect, so it is sampled again on its own
  uniform vec2 uDarken; // the page's darken overlay above this canvas: its gray level and opacity; 0 opacity skips
  uniform float uGlassAbove; // 1: the glass layer is drawn above the darken overlay
  uniform vec4 uGlassMaskA; // the masks the glass layer uses, VISOR_MASKS order (1 or 0): first four
  uniform vec4 uGlassMaskB; // and last four
  uniform float uVisorView; // index in VISOR_VIEWS

  // Visor masks, all derived from the glass matte (the blue channel). uMaskField is the matte
  // blurred at three sizes (red near, green far, blue for the face cast) at a quarter of the
  // pane's size; a blurred edge reads back as a signed distance (see glassDistance).
  uniform sampler2D uMaskField;
  uniform float uFieldOn; // 1 while the field is current and some mask needs it
  uniform vec4 uRelight; // intensity (times strength, 0 skips), ambient, specular, shininess
  uniform vec3 uRelightPos; // the light: screen x, y (0 to 1, y up) and height (hero heights)
  uniform vec4 uRelightGeo; // relief, detail, radius, shadow softness (hero heights but detail)
  uniform vec3 uRelightShadow; // shadow strength, steps, view (RELIGHT_VIEWS index)
  uniform vec3 uRelightColor;
  uniform float uRelightSmooth; // smoothing radius, device px
  uniform float uRelightBaked; // 1: slopes from the baked pane
  uniform float uRelightSize; // the light's radius, hero heights (0 a point)
  uniform vec2 uRelightMaskShape; // highlight in the mask, contrast curve
  uniform vec4 uRelightBlur; // mask lens blur: radius (device px), samples, band top, feather (0 to 1 from the bottom)
  uniform vec2 uRelightBlurNoise; // noise amount, seed
  uniform vec4 uRelightAim; // aimed (0/1), tilt (radians), flip (1 or -1), presence (the fade out, 0 to 1)
  uniform vec4 uRelightMask; // mode (RELIGHT_MODES index), from, to, above the darken overlay
  uniform vec4 uRelightMaskColor; // exposure gain, saturation, tone, surface shaping
  uniform sampler2D uPixTrail; // the pixel reveal's trail, one texel per cell, row 0 at the bottom
  uniform vec4 uPixGrid; // cell and gap (device px), columns, rows
  uniform vec4 uPixObj; // amount per object: background, her, glass, face
  uniform vec4 uPixReach; // reach per object
  uniform vec4 uPixLook; // dither, flicker share, flicker rate, 0
  uniform sampler2D uTrail; // the cursor trail's canvas (unit 6); its alpha is the mask
  uniform vec4 uTrailMap; // hero uv to trail uv: offset x, scale x, offset y, scale y
  uniform vec4 uTrailOn; // strength (0 skips), gain, tone, above the darken overlay
  uniform vec4 uTrailObj; // background, her, glass, face
  uniform vec2 uTrailColor; // exposure gain, saturation
  uniform vec4 uPixColor; // exposure gain, saturation, above the darken overlay, strength (0 skips)
  uniform float uLensMask; // 0, or the lens's mask shape (LENS_MASK_SHAPES): its distance goes in the alpha
  uniform vec3 uFieldSigma; // each channel's blur, in field texels
  uniform float uFieldToPct; // field texels to % of the hero's height
  uniform vec2 uPctToField; // % of the hero's height to a step in field coordinates (x, y)
  uniform vec4 uMaskA; // display inset, its softness, rim offset (+ inward), rim width
  uniform vec4 uMaskB; // rim softness, inner falloff reach, inner curve, outer falloff reach
  uniform vec4 uGlassShape; // glass shape on (1 or 0), inset, feather, edge noise (already scaled by its drive)
  uniform vec4 uGlassNoise; // edge noise size, speed; block size in screen units (x, y)
  uniform vec4 uFaceShape; // the same two for her face mask
  uniform vec4 uFaceNoise;
  uniform float uFaceSigma; // the face channel's blur (the field's alpha), in field texels
  uniform vec4 uMaskC; // outer curve, outside gap, outside softness, face cast skips the glass (1 or 0)
  uniform vec2 uMatteLevels; // the source matte's black and white points
  uniform float uMaskSource; // index in MASK_SOURCES: 0 the glass (blue), 1 her face (green)
  // Effects limited to visor masks, in picture()'s order: tear, rgb, time split, interlace.
  uniform vec4 uFxAll; // 1: the effect runs everywhere
  uniform vec4 uFxMaskA[4];
  uniform vec4 uFxMaskB[4];
  uniform float uRimBand; // 1: the rim is its own band; 0: the glass minus the inset
  uniform vec4 uMaskCast; // face cast length, angle (radians from straight down), curve, on (1 or 0)

  // Light layers over the glass color, bottom of the stack first (VISOR_LAYERS).
  uniform vec4 uLayerColor[${VISOR_LAYERS.length}]; // color, and opacity (already times its drive); 0 skips
  uniform vec4 uLayerMaskA[${VISOR_LAYERS.length}];
  uniform vec4 uLayerMaskB[${VISOR_LAYERS.length}];
  uniform vec4 uLayerOpt[${VISOR_LAYERS.length}]; // blend (GLASS_BLENDS index), surface, subject only, above the darken overlay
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
    if (uStack > 0.5) uv = stackUv(uv, 0.0, uPaneEdge);
    return texture2D(frame, uv).rgb;
  }

  // The stacked file's mattes at a point on screen, from the current frame, 0 to 1: subject
  // (red), her face under the glass (green) and the glass matte (blue).
  vec3 mattesAt(vec2 screen) {
    if (screen.x < 0.0 || screen.x > 1.0) return vec3(0.0);
    vec2 uv = (screen - 0.5) * uCover + 0.5;
    uv = stackUv(uv, 1.0, uPaneEdge);
    return texture2D(uVideo, uv).rgb;
  }

  // Depth at a point on screen, from the current frame, 0 (far) to 1 (near): the depth pane's
  // green channel (most of the luma, so the least compression noise).
  float depthAt(vec2 screen) {
    if (screen.x < 0.0 || screen.x > 1.0) return 0.0;
    vec2 uv = (screen - 0.5) * uCover + 0.5;
    uv = stackUv(uv, 2.0, uPaneEdge);
    return texture2D(uVideo, uv).g;
  }

  // The depth's slope at a point on screen, baked from the float depth (pane 3): across and up,
  // in depth units per pane height.
  vec2 slopeAt(vec2 screen) {
    if (screen.x < 0.0 || screen.x > 1.0) return vec2(0.0);
    vec2 uv = (screen - 0.5) * uCover + 0.5;
    uv = stackUv(uv, 3.0, uPaneEdge);
    return (texture2D(uVideo, uv).rg - 0.5) * ${(2 * STACK_SLOPE_SCALE).toFixed(3)};
  }

  // Inverse error function (Giles' single precision approximation).
  float erfinv(float x) {
    float w = -log((1.0 - x) * (1.0 + x));
    float p;
    if (w < 5.0) {
      w -= 2.5;
      p = 2.81022636e-08;
      p = 3.43273939e-07 + p * w;
      p = -3.5233877e-06 + p * w;
      p = -4.39150654e-06 + p * w;
      p = 0.00021858087 + p * w;
      p = -0.00125372503 + p * w;
      p = -0.00417768164 + p * w;
      p = 0.246640727 + p * w;
      p = 1.50140941 + p * w;
    } else {
      w = sqrt(w) - 3.0;
      p = -0.000200214257;
      p = 0.000100950558 + p * w;
      p = 0.00134934322 + p * w;
      p = -0.00367342844 + p * w;
      p = 0.00573950773 + p * w;
      p = -0.0076224613 + p * w;
      p = 0.00943887047 + p * w;
      p = 1.00167406 + p * w;
      p = 2.83297682 + p * w;
    }
    return p * x;
  }

  // A straight edge blurred by a Gaussian of size sigma reads, at distance d from it, the
  // normal distribution's CDF of d / sigma; its inverse turns the blurred matte back into a
  // distance, good to about 3 sigma either side.
  float probit(float b) { return 1.41421356 * erfinv(clamp(2.0 * b - 1.0, -0.9995, 0.9995)); }

  // Edge noise for a reshaped mask, -1 to 1: two layers of value noise moving at the speed in
  // settings.y, bumps settings.x % of the hero's height across. The seed keeps masks apart.
  float edgeWobble(vec2 at, vec4 settings, float seed) {
    vec2 np = vec2(at.x * uResolution.x / max(uResolution.y, 1.0), at.y) * 100.0 / max(settings.x, 0.1);
    float t = uTime * settings.y;
    return (noise(np + vec2(t, -0.7 * t) + seed) * 2.0 - 1.0) * 0.7
      + (noise(np * 2.3 + vec2(-1.3 * t, t) + 17.0 + seed) * 2.0 - 1.0) * 0.3;
  }

  // Signed distance to her face's edge (the green matte), % of the hero's height, positive inside.
  // One blur only, so good to about 3 of its sigmas from the edge.
  float faceDistance(vec2 f) {
    return probit(texture2D(uMaskField, f).a) * uFaceSigma * uFieldToPct;
  }

  // Signed distance to the glass's edge at a point of the field, % of the hero's height,
  // positive inside. The near field is sharp but short; past twice its size the far field takes over.
  float glassDistance(vec2 f) {
    vec4 s = texture2D(uMaskField, f);
    float near = probit(s.r) * uFieldSigma.x;
    float far = probit(s.g) * uFieldSigma.y;
    float reach = 2.0 * uFieldSigma.x;
    return mix(near, far, smoothstep(reach * 0.75, reach, abs(near))) * uFieldToPct;
  }

  // Face cast: light from the glass falling down (turned by the cast angle), strongest at the
  // glass and fading over the cast length: the brightest of 16 looks back up toward the glass.
  float castAt(vec2 f) {
    vec2 up = vec2(sin(uMaskCast.y), cos(uMaskCast.y)) * uPctToField * uMaskCast.x;
    float best = 0.0;
    for (int i = 0; i < 16; i++) {
      float t = float(i) / 15.0;
      float k = texture2D(uMaskField, f + up * t).b;
      best = max(best, k * pow(1.0 - t, uMaskCast.z));
    }
    return best;
  }

  // Every visor mask at a point on screen, 0 to 1. VISOR_MASKS order.
  struct Masks {
    float glass;
    float display;
    float rim;
    float inner;
    float outer;
    float faceCast;
    float outside;
    float face;
    float subject;
    float dist;
    float faceDist; // her face's signed distance (reshaped by Face shape), for the lens
  };

  Masks masksAt(vec2 screen) {
    vec3 raw = mattesAt(screen);
    // The source matte (MASK_SOURCES) stands in as raw.b from here on, through its Levels.
    float source = uMaskSource > 0.5 ? raw.g : raw.b;
    raw.b = clamp((source - uMatteLevels.x) / max(uMatteLevels.y - uMatteLevels.x, 0.01), 0.0, 1.0);
    Masks m;
    m.glass = raw.b;
    m.face = raw.g;
    m.subject = raw.r;
    m.outside = 1.0 - raw.b;
    m.display = 0.0;
    m.rim = 0.0;
    m.inner = 0.0;
    m.outer = 0.0;
    m.faceCast = 0.0;
    m.dist = -100.0;
    m.faceDist = -100.0;
    if (uFieldOn < 0.5) return m;

    // Glass shape: blocks read the field once per block, so the edge steps; the inset and noise
    // move the edge (the distance itself), and the glass is rebuilt from it with the feather.
    // Everything below follows the reshaped glass.
    bool shaped = uGlassShape.x > 0.5;
    vec2 at = screen;
    if (shaped && uGlassNoise.z > 0.0) at = (floor(screen / uGlassNoise.zw) + 0.5) * uGlassNoise.zw;
    vec2 f = (at - 0.5) * uCover + 0.5;
    float d = glassDistance(f);
    if (shaped) {
      d += edgeWobble(at, uGlassNoise, 0.0) * uGlassShape.w - uGlassShape.y;
      float feather = max(uGlassShape.z, 0.15);
      raw.b = smoothstep(-feather * 0.5, feather * 0.5, d);
      m.glass = raw.b;
      m.outside = 1.0 - raw.b;
    }
    // Face shape: her face mask rebuilt the same way from its own distance.
    if (uFaceShape.x > 0.5) {
      vec2 fat = screen;
      if (uFaceNoise.z > 0.0) fat = (floor(screen / uFaceNoise.zw) + 0.5) * uFaceNoise.zw;
      float fd = faceDistance((fat - 0.5) * uCover + 0.5) + edgeWobble(fat, uFaceNoise, 41.0) * uFaceShape.w - uFaceShape.y;
      float faceFeather = max(uFaceShape.z, 0.15);
      m.face = smoothstep(-faceFeather * 0.5, faceFeather * 0.5, fd);
      m.faceDist = fd;
    } else if (uLensMask > 0.5) {
      m.faceDist = faceDistance((screen - 0.5) * uCover + 0.5);
    }
    m.dist = d;
    // Display: the glass shrunk by the inset, with a soft edge; never past the glass itself.
    float soft = max(uMaskA.y, 0.001);
    m.display = min(raw.b, smoothstep(uMaskA.x - soft * 0.5, uMaskA.x + soft * 0.5, d));
    // Rim: a band along the edge, moved inward by the offset.
    float halfWidth = uMaskA.w * 0.5;
    m.rim = uRimBand > 0.5 ? 1.0 - smoothstep(halfWidth, halfWidth + max(uMaskB.x, 0.001), abs(d - uMaskA.z))
      : max(raw.b - m.display, 0.0);
    // Falloffs: 1 at the edge, fading to 0 over their reach, inside the glass and outside it.
    m.inner = raw.b * pow(1.0 - clamp(d / max(uMaskB.y, 0.001), 0.0, 1.0), uMaskB.z);
    m.outer = (1.0 - raw.b) * pow(1.0 - clamp(-d / max(uMaskB.w, 0.001), 0.0, 1.0), uMaskC.x);
    // Outside: everything but the glass, starting the gap away from its edge.
    float outSoft = max(uMaskC.z, 0.001);
    m.outside = min(1.0 - raw.b, smoothstep(uMaskC.y - outSoft * 0.5, uMaskC.y + outSoft * 0.5, -d));
    if (uMaskCast.w > 0.5) m.faceCast = castAt(f) * mix(1.0, 1.0 - raw.b, uMaskC.w);
    return m;
  }

  // The strongest of the masks a layer uses (a and b: VISOR_MASKS order, 1 or 0).
  float pickMask(Masks m, vec4 a, vec4 b) {
    float k = max(max(a.x * m.glass, a.y * m.display), max(a.z * m.rim, a.w * m.inner));
    return max(k, max(max(b.x * m.outer, b.y * m.faceCast), max(b.z * m.outside, b.w * m.face)));
  }

  float levels(float x) {
    float t = clamp((x - uGrade.x) / max(uGrade.y - uGrade.x, 0.001), 0.0, 1.0);
    return pow(t, 1.0 / max(uGrade.z, 0.01)) * uGrade.w;
  }

  float lumaOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

  // A layer (g) blended onto the picture under it (b), mode in GLASS_BLENDS order.
  vec3 blendMode(vec3 b, vec3 g, float mode) {
    if (mode < 0.5) return g;
    if (mode < 1.5) return 1.0 - (1.0 - b) * (1.0 - g);
    if (mode < 2.5) return min(b + g, 1.0);
    if (mode < 3.5) return max(b, g);
    if (mode < 4.5) return mix(2.0 * b * g, 1.0 - 2.0 * (1.0 - b) * (1.0 - g), step(0.5, b));
    if (mode < 5.5) return mix(b - (1.0 - 2.0 * g) * b * (1.0 - b), b + (2.0 * g - 1.0) * (sqrt(b) - b), step(0.5, g));
    if (mode < 6.5) return b * g;
    // Color: the layer's hue and saturation at the picture's brightness.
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
  // One layer composited onto s, which is the picture as it shows on screen (after the darken
  // overlay). A layer above the overlay blends onto that directly; one under it blends onto
  // what is under the overlay, and is darkened with the rest.
  vec3 layerOver(vec3 s, vec3 c, float k, float mode, float above) {
    if (above > 0.5) return mix(s, blendMode(s, c, mode), k);
    return mix(s, darkenOverlay(blendMode(undoDarken(s), c, mode)), k);
  }

  // A view's index in VISOR_VIEWS.
  bool viewIs(float index) { return abs(uVisorView - index) < 0.5; }

  // Pixel reveal at this pixel, 0 to 1: its cell's trail against each object's threshold.
  float pixelReveal(Masks m) {
    if (uPixColor.w <= 0.0) return 0.0;
    vec2 cell = floor(gl_FragCoord.xy / uPixGrid.x);
    vec2 inCell = gl_FragCoord.xy - cell * uPixGrid.x;
    if (inCell.x < uPixGrid.y || inCell.y < uPixGrid.y) return 0.0; // the gap: the grid shows
    float t = texture2D(uPixTrail, (cell + 0.5) / uPixGrid.zw).r;
    if (t <= 0.002) return 0.0;
    float jitter = (hash(cell * 1.37 + 3.1) - 0.5) * uPixLook.x;
    vec4 need = 1.0 - uPixReach + jitter;
    vec4 on = step(need, vec4(t)) * step(0.001, uPixReach);
    // Each pixel belongs to one object: face over glass over her over the background.
    float wFace = m.face;
    float wGlass = m.glass * (1.0 - m.face);
    float wHer = m.subject * (1.0 - m.glass);
    float wBack = 1.0 - max(m.subject, m.glass);
    float k = dot(vec4(wBack, wHer, wGlass, wFace), on * uPixObj);
    // Flicker: a share of the trail's cells blink, on to off or off to on.
    float blink = step(hash(cell + floor(uTime * uPixLook.z) * 17.31), uPixLook.y);
    if (blink > 0.5) k = k > 0.0 ? 0.0 : dot(vec4(wBack, wHer, wGlass, wFace), uPixObj) * step(0.05, t);
    return clamp(k, 0.0, 1.0) * uPixColor.w;
  }

  // Relight. Space: x across in hero heights (times the aspect), y up, z toward the viewer.
  vec3 surfaceAt(vec2 screen, float aspect) {
    return vec3(screen.x * aspect, screen.y, depthAt(screen) * uRelightGeo.x);
  }
  // Depth averaged over a small disc (centre and eight around it, half the radius out).
  float smoothDepth(vec2 p, vec2 r) {
    float sum = depthAt(p) * 2.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      sum += depthAt(p + vec2(cos(a), sin(a)) * r * 0.6);
    }
    return sum / 10.0;
  }
  // Applies the cursor light to s (the graded picture) where she is (k, the subject matte).
  // Relight's facing at a point: the slope of the depth (baked, or from the 8-bit depth), plus
  // fine detail from the picture's brightness.
  vec3 relightNormal(vec2 uv, float aspect, vec2 px) {
    // Facing from the slope of a smoothed depth, over the smoothing radius, so the depth's 8-bit
    // steps and compression ripples don't read as topology.
    vec2 r = px * max(uRelightSmooth, 1.0);
    vec2 slope;
    if (uRelightBaked > 0.5) {
      // Baked slopes (per pane height): to per hero height, the share of the pane shown.
      vec2 sum = slopeAt(uv) * 2.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        sum += slopeAt(uv + vec2(cos(a), sin(a)) * r * 0.6);
      }
      slope = sum / 10.0 * uCover.y * uRelightGeo.x;
    } else {
      float dx = smoothDepth(uv + vec2(r.x, 0.0), r) - smoothDepth(uv - vec2(r.x, 0.0), r);
      float dy = smoothDepth(uv + vec2(0.0, r.y), r) - smoothDepth(uv - vec2(0.0, r.y), r);
      slope = vec2(dx / (2.0 * r.x * aspect), dy / (2.0 * r.y)) * uRelightGeo.x;
    }
    // Fine detail: the picture's brightness read as a little relief.
    vec2 e = px * 2.5;
    float lx = lumaOf(sampleFrom(uVideo, uv + vec2(e.x, 0.0))) - lumaOf(sampleFrom(uVideo, uv - vec2(e.x, 0.0)));
    float ly = lumaOf(sampleFrom(uVideo, uv + vec2(0.0, e.y))) - lumaOf(sampleFrom(uVideo, uv - vec2(0.0, e.y)));
    slope += vec2(lx, ly) * uRelightGeo.y * 6.0;
    return normalize(vec3(-slope, 1.0));
  }
  // Where the light sits for a surface point p (at the cursor, or aimed by it).
  vec3 relightLight(vec3 p, float aspect) {
    vec3 lightPos = vec3(uRelightPos.x * aspect, uRelightPos.y, uRelightGeo.x + uRelightPos.z);
    if (uRelightAim.x > 0.5) {
      // Aimed: the cursor's offset from the screen's centre sets the direction the light comes
      // from (high: from above), leaning up to Tilt at the edges; it sits as far away as the
      // cursor's light would, so falloff and the pool around the cursor stay the same.
      vec2 o = (uRelightPos.xy - 0.5) * 2.0 * uRelightAim.z;
      float lean = min(length(o), 1.0) * uRelightAim.y;
      vec2 across = length(o) > 0.0001 ? normalize(o) : vec2(0.0);
      vec3 from = vec3(across * sin(lean), cos(lean));
      lightPos = p + from * length(lightPos - p);
    }
    return lightPos;
  }
  // The color mask at a point, 0 to 1 (see relight()), with the subject matte there.
  float relightMaskAt(vec2 uv, float aspect, vec2 px) {
    vec3 n = relightNormal(uv, aspect, px);
    vec3 p = surfaceAt(uv, aspect);
    vec3 lightPos = relightLight(p, aspect);
    vec3 toLight = lightPos - p;
    float dist = length(toLight);
    vec3 axis = toLight / max(dist, 0.0001);
    vec3 side = normalize(cross(axis, abs(axis.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(axis, side);
    float diffuse = 0.0;
    float spec = 0.0;
    for (int i = 0; i < 8; i++) {
      float f = (float(i) + 0.5) / 8.0;
      float a = float(i) * 2.3999632;
      vec3 l = normalize(lightPos + (side * cos(a) + up * sin(a)) * sqrt(f) * uRelightSize - p);
      diffuse += max(dot(n, l), 0.0);
      spec += pow(max(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0), max(uRelight.w, 1.0));
    }
    diffuse /= 8.0;
    spec = spec / 8.0 * uRelight.z;
    float falloff = 1.0 / (1.0 + pow(dist / max(uRelightGeo.z, 0.01), 2.0));
    float level = (mix(1.0, diffuse, uRelightMaskColor.w) + spec * uRelightMaskShape.x) * falloff * uRelight.x;
    return pow(smoothstep(uRelightMask.y, max(uRelightMask.z, uRelightMask.y + 0.001), level), max(uRelightMaskShape.y, 0.05))
      * mattesAt(uv).r;
  }

  vec3 relight(vec3 s, vec2 uv, float k, vec3 color) {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 px = 1.0 / max(uResolution, vec2(1.0));
    vec3 n = relightNormal(uv, aspect, px);

    vec3 p = surfaceAt(uv, aspect);
    vec3 lightPos = relightLight(p, aspect);
    vec3 toLight = lightPos - p;
    float dist = length(toLight);
    // An area light: light and highlight averaged over 8 points on a disc of Light size (a
    // golden-angle spiral, facing the surface point), so bumps catch a blend of directions.
    float diffuse = 0.0;
    float spec = 0.0;
    vec3 axis = toLight / max(dist, 0.0001);
    vec3 side = normalize(cross(axis, abs(axis.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(axis, side);
    for (int i = 0; i < 8; i++) {
      float f = (float(i) + 0.5) / 8.0;
      float a = float(i) * 2.3999632;
      vec3 at = lightPos + (side * cos(a) + up * sin(a)) * sqrt(f) * uRelightSize;
      vec3 l = normalize(at - p);
      diffuse += max(dot(n, l), 0.0);
      spec += pow(max(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0), max(uRelight.w, 1.0));
    }
    diffuse /= 8.0;
    spec = spec / 8.0 * uRelight.z;
    float falloff = 1.0 / (1.0 + pow(dist / max(uRelightGeo.z, 0.01), 2.0));

    // Soft shadows: step toward the light; any surface rising above the ray dims it.
    float lit = 1.0;
    for (int i = 1; i <= 24; i++) {
      if (float(i) > uRelightShadow.y) break;
      float t = float(i) / (uRelightShadow.y + 1.0);
      vec3 q = p + toLight * t * 0.5;
      vec2 qs = vec2(q.x / aspect, q.y);
      if (qs.x < 0.0 || qs.x > 1.0 || qs.y < 0.0 || qs.y > 1.0) break;
      float above = surfaceAt(qs, aspect).z - q.z;
      // The penumbra widens with the light's size and how far the blocker is from the point.
      float soft = max(uRelightGeo.w, 0.0005) + uRelightSize * t * 0.5;
      lit = min(lit, 1.0 - smoothstep(0.0, soft, above));
    }
    float shadow = mix(1.0, lit, uRelightShadow.x);

    k *= uRelightAim.w; // fading out: the whole effect dims evenly, after the mask's thresholds
    float light = diffuse * falloff * shadow;
    // The color mask: the light's brightness alone (how squarely each surface faces it and how
    // far it is), no shadow and no highlight; brightest is most transparent, 0 to 1.
    float level = (mix(1.0, diffuse, uRelightMaskColor.w) + spec * uRelightMaskShape.x) * falloff * uRelight.x;
    float mask = pow(smoothstep(uRelightMask.y, max(uRelightMask.z, uRelightMask.y + 0.001), level), max(uRelightMaskShape.y, 0.05)) * k;
    // Mask lens blur: in the band at the bottom of the hero (full below Top minus Feather, none
    // above Top), the mask is averaged over a disc, like an out of focus lens, its samples turned
    // and spread by noise (a golden-angle spiral). Only the mask: the picture stays sharp.
    float blurBand = 1.0 - smoothstep(uRelightBlur.z - uRelightBlur.w, uRelightBlur.z, uv.y);
    float blurRadius = uRelightBlur.x * blurBand;
    if (blurRadius > 0.5 && k > 0.0) {
      float n1 = hash(gl_FragCoord.xy + uRelightBlurNoise.y);
      float turn = n1 * 6.2831853 * uRelightBlurNoise.x;
      float sum = mask;
      for (int i = 0; i < 16; i++) {
        if (float(i) >= uRelightBlur.y) break;
        float kk = (float(i) + mix(0.5, fract(n1 * 7.13 + float(i) * 0.618), uRelightBlurNoise.x)) / uRelightBlur.y;
        float ang = float(i) * 2.3999632 + turn;
        sum += relightMaskAt(uv + vec2(cos(ang), sin(ang)) * sqrt(kk) * blurRadius * px, aspect, px);
      }
      mask = sum / (uRelightBlur.y + 1.0);
    }
    if (uRelightShadow.z > 0.5 && uRelightShadow.z < 1.5) return n * 0.5 + 0.5;
    if (uRelightShadow.z > 1.5 && uRelightShadow.z < 2.5) return uRelightColor * (light * uRelight.x + spec * falloff * shadow) * k;
    if (uRelightShadow.z > 2.5 && uRelightShadow.z < 3.5) return vec3(shadow) * k;
    if (uRelightShadow.z > 3.5) return vec3(mask);

    vec3 result = s;
    if (uRelightMask.x < 0.5 || uRelightMask.x > 1.5) {
      vec3 shaded = s * mix(1.0, uRelight.y, min(uRelight.x, 1.0))
        + s * uRelightColor * light * uRelight.x
        + uRelightColor * spec * falloff * shadow * uRelight.x * 0.5;
      result = mix(s, shaded, k);
    }
    if (uRelightMask.x > 0.5) {
      // Lift the black and white where the light falls: the footage's own color shows there.
      // Its hue and saturation at the picture's own brightness (Tone 0), or with the footage's
      // own lighting (Tone 1), so its hot highlights and deep shadows needn't come through.
      vec3 ratio = mix(vec3(1.0), color / max(lumaOf(color), 0.004), uRelightMaskColor.y);
      vec3 tinted = lumaOf(result) * ratio;
      vec3 own = mix(vec3(lumaOf(color)), color, uRelightMaskColor.y);
      vec3 c = clamp(mix(tinted, own, uRelightMaskColor.z) * uRelightMaskColor.x, 0.0, 1.0);
      result = layerOver(result, c, mask, 0.0, uRelightMask.w);
    }
    return result;
  }

  // The Background item: contrast, the footage's own color and a tint, outside her and the glass
  // (w, 0 to 1). c is the graded picture there, footage the color master.
  vec3 background(vec3 c, vec3 footage, float w) {
    if (uBg.x < 0.5 || w <= 0.0) return c;
    vec3 r = max((c - uBg.z) * uBg.y + uBg.z, 0.0);
    vec3 ratio = footage / max(lumaOf(footage), 0.004);
    r = mix(r, clamp(lumaOf(r) * ratio, 0.0, 1.0), uBg.w);
    r = mix(r, blendMode(r, uBgTint.rgb, 7.0), uBgTint.a);
    return mix(c, r, w);
  }

  vec3 visor(vec3 color, vec2 uv, vec3 glass, vec2 glassUv) {
    Masks m = masksAt(uv);
    if (viewIs(1.0)) return color;
    if (viewIs(2.0)) return vec3(m.subject);
    if (viewIs(3.0)) return vec3(m.face);
    if (viewIs(5.0)) return vec3(m.glass);
    if (viewIs(6.0)) return vec3(m.display);
    if (viewIs(7.0)) return vec3(m.rim);
    if (viewIs(8.0)) return vec3(m.inner);
    if (viewIs(9.0)) return vec3(m.outer);
    if (viewIs(10.0)) return vec3(m.faceCast);
    if (viewIs(11.0)) return vec3(m.outside);
    if (viewIs(14.0)) return vec3(depthAt(uv));
    if (viewIs(13.0)) {
      // Distance field: warm inside the glass, cool outside, a step every 1% of the hero's
      // height, the edge in white.
      float d = m.dist;
      vec3 tone = d > 0.0 ? vec3(1.0, 0.62, 0.25) : vec3(0.25, 0.6, 1.0);
      tone *= (0.3 + 0.7 * exp(-abs(d) * 0.25)) * (0.8 + 0.2 * step(0.5, fract(d)));
      return mix(tone, vec3(1.0), 1.0 - smoothstep(0.0, 0.12, abs(d)));
    }

    float luma = lumaOf(color);
    float gray = levels(luma);
    float bgW = 1.0 - max(m.subject, m.glass);
    vec3 base = background(vec3(gray) * mix(uBackdrop, 1.0, m.subject), color, bgW);
    vec3 s;
    if (uRevealMode < 0.5) {
      // Layer: the glass's own color, graded on its own and blended over the picture.
      float cover = uReveal;
      if (cover > 0.0) cover *= uGlassOwn > 0.5 ? pickMask(masksAt(glassUv), uGlassMaskA, uGlassMaskB)
        : pickMask(m, uGlassMaskA, uGlassMaskB);
      vec3 g = glass * uGlassGrade.x;
      g = mix(vec3(lumaOf(g)), g, uRevealSat);
      g = clamp((g - 0.5) * uGlassGrade.y + 0.5, 0.0, 1.0);
      s = layerOver(darkenOverlay(base), g, cover, uGlassBlend, uGlassAbove);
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
      float cover = pickMask(m, uGlassMaskA, uGlassMaskB) * uReveal;
      s = darkenOverlay(background(mix(vec3(gray), tinted, cover) * mix(uBackdrop, 1.0, m.subject), color, bgW));
    }

    // Pixel reveal: the footage's own color in the cells the cursor's trail opens, under the lights.
    // Trail reveal: the cursor trail's cells uncover the footage's color.
    if (uTrailOn.x > 0.0) {
      vec2 tuv = vec2(uTrailMap.x + uv.x * uTrailMap.y, uTrailMap.z + uv.y * uTrailMap.w);
      float tm = clamp(texture2D(uTrail, tuv).a * uTrailOn.y, 0.0, 1.0);
      float wFace = m.face;
      float wGlass = m.glass * (1.0 - m.face);
      float wHer = m.subject * (1.0 - m.glass);
      float wBack = 1.0 - max(m.subject, m.glass);
      tm *= dot(vec4(wBack, wHer, wGlass, wFace), uTrailObj) * uTrailOn.x;
      if (tm > 0.0) {
        vec3 ratio = mix(vec3(1.0), color / max(lumaOf(color), 0.004), uTrailColor.y);
        vec3 tinted = lumaOf(s) * ratio;
        vec3 own = mix(vec3(lumaOf(color)), color, uTrailColor.y);
        vec3 c = clamp(mix(tinted, own, uTrailOn.z) * uTrailColor.x, 0.0, 1.0);
        s = layerOver(s, c, tm, 0.0, uTrailOn.w);
      }
    }
    float px = pixelReveal(m);
    if (px > 0.0) {
      vec3 c = color * uPixColor.x;
      c = clamp(mix(vec3(lumaOf(c)), c, uPixColor.y), 0.0, 1.0);
      s = layerOver(s, c, px, 0.0, uPixColor.z);
    }

    // Relight: the cursor light on her, shaped by the depth pane.
    if (uRelight.x > 0.0 || uRelightShadow.z > 0.5) {
      vec3 r = relight(s, uv, m.subject, color);
      if (uRelightShadow.z > 0.5) return r;
      s = r;
    }

    // Light layers, bottom of the stack first. Surface scales a layer's color by the footage's
    // brightness under it, so light lands on her features rather than lying flat over them.
    for (int i = 0; i < ${VISOR_LAYERS.length}; i++) {
      float a = uLayerColor[i].a;
      if (a <= 0.0) continue;
      vec4 opt = uLayerOpt[i];
      float k = pickMask(m, uLayerMaskA[i], uLayerMaskB[i]) * mix(1.0, m.subject, opt.z) * a;
      vec3 c = uLayerColor[i].rgb * mix(1.0, clamp(luma * 2.0, 0.0, 1.0), opt.y);
      s = layerOver(s, c, k, opt.x, opt.w);
    }
    vec3 result = undoDarken(s);

    if (viewIs(4.0)) {
      // Mattes over the picture: subject in blue, glass in purple, her face in green.
      result = mix(result, vec3(0.1, 0.35, 1.0), m.subject * 0.35);
      result = mix(result, vec3(0.55, 0.4, 1.0), m.glass * 0.45);
      result = mix(result, vec3(0.1, 1.0, 0.4), m.face * 0.5);
    }
    if (viewIs(12.0)) {
      // Derived masks over the picture: outside dimmed, outer falloff cyan, face cast orange,
      // inner falloff yellow, display green, rim white.
      result *= 1.0 - m.outside * 0.4;
      result = mix(result, vec3(0.2, 0.85, 1.0), m.outer * 0.6);
      result = mix(result, vec3(1.0, 0.55, 0.15), m.faceCast * 0.6);
      result = mix(result, vec3(1.0, 0.9, 0.2), m.inner * 0.5);
      result = mix(result, vec3(0.2, 1.0, 0.45), m.display * 0.45);
      result = mix(result, vec3(1.0), m.rim * 0.8);
      result = mix(result, vec3(1.0, 0.35, 0.7), m.face * 0.35); // her face in pink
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

  // The picture at this pixel with the main pass's effects; use scales each, 0 (off) to 1: tear,
  // rgb, time split, interlace (a visor mask's value, so masked effects fade at its edge). uv
  // returns where it was read, after tearing.
  vec3 picture(vec4 use, out vec2 uv, inout float dim) {
    uv = vUv;
    if (use.x > 0.0 && (uTearShift > 0.0 || uRoll > 0.0 || uRollPos > 0.0)) {
      float tornDim = 1.0;
      uv = mix(vUv, tear(vUv, tornDim), use.x);
      dim *= mix(1.0, tornDim, use.x);
    }

    vec3 color;
    vec2 shift = vec2(0.0);
    if (use.y <= 0.0 || uRgbAmount <= 0.0) {
      color = sampleAt(uv);
    } else {
      shift = rgbOffset() / uResolution * use.y;
      color = vec3(sampleAt(uv + shift).r, sampleAt(uv).g, sampleAt(uv - shift).b);
    }

    // RGB time split: red and blue from earlier frames, so motion leaves colored ghosts. Green
    // stays current and keeps the picture sharp. Any RGB displacement offsets still apply.
    if (use.z > 0.0 && uSplit > 0.0) {
      color.r = mix(color.r, sampleFrom(uRedFrame, uv + shift).r, uSplit * use.z);
      color.b = mix(color.b, sampleFrom(uBlueFrame, uv - shift).b, uSplit * use.z);
    }

    // Interlace: every other row, fixed to the screen, shows an earlier frame, so moving edges
    // comb apart and close up once the head stops.
    if (use.w > 0.0 && uInterlace > 0.0 && mod(floor(gl_FragCoord.y / uInterlaceRows), 2.0) > 0.5) {
      vec3 earlier = vec3(sampleFrom(uInterlaceFrame, uv + shift).r, sampleFrom(uInterlaceFrame, uv).g,
        sampleFrom(uInterlaceFrame, uv - shift).b);
      color = mix(color, earlier, uInterlace * use.w);
    }
    return color;
  }

  // How strongly each main-pass effect runs at this pixel: 1 where it runs everywhere, else the
  // strongest of its visor masks, read where the pixel is before any tearing.
  vec4 effectWeights() {
    if (uStack < 0.5 || min(min(uFxAll.x, uFxAll.y), min(uFxAll.z, uFxAll.w)) > 0.5) return vec4(1.0);
    Masks m = masksAt(vUv);
    return vec4(
      uFxAll.x > 0.5 ? 1.0 : pickMask(m, uFxMaskA[0], uFxMaskB[0]),
      uFxAll.y > 0.5 ? 1.0 : pickMask(m, uFxMaskA[1], uFxMaskB[1]),
      uFxAll.z > 0.5 ? 1.0 : pickMask(m, uFxMaskA[2], uFxMaskB[2]),
      uFxAll.w > 0.5 ? 1.0 : pickMask(m, uFxMaskA[3], uFxMaskB[3]));
  }

  void main() {
    vec2 uv;
    float dim = 1.0;
    vec4 weights = effectWeights();
    vec3 color = picture(weights, uv, dim);

    // Visor stage, after Shape, so the mattes are read where the picture was (torn rows and all).
    // A glass layer that leaves out some effect reads the picture again without them.
    if (uStack > 0.5) {
      vec3 glass = color;
      vec2 glassUv = uv;
      if (uGlassOwn > 0.5 && uReveal > 0.0 && uRevealMode < 0.5) {
        float glassDim = 1.0;
        glass = picture(min(weights, vec4(uGlassUse.z, uGlassUse.w, uGlassUse.x, uGlassUse.y)), glassUv, glassDim);
      }
      color = visor(color, uv, glass, glassUv);
    }
    // For a lens shaped like a mask: the mask's signed distance, square-root encoded.
    float alpha = 1.0;
    if (uLensMask > 0.5) {
      float d = -${LENS_MASK_RANGE}.0;
      if (uStack > 0.5) {
        Masks lm = masksAt(uv);
        d = uLensMask < 1.5 ? lm.faceDist : lm.dist;
      }
      float k = clamp(d / ${LENS_MASK_RANGE}.0, -1.0, 1.0);
      alpha = 0.5 + 0.5 * sign(k) * sqrt(abs(k));
    }
    gl_FragColor = vec4(color * dim, alpha);
  }
`;

/* Visor mask field. The glass matte (the blue channel of the stacked file's mattes pane) is
   copied at FIELD_SCALE of the pane's size, averaging 4 by 4 source pixels, then blurred
   horizontally and vertically at three sizes at once, one per channel: red near (sharp, for the
   inset and rim), green far (for the falloffs and the outside gap), blue for the face cast. The
   main pass reads a blurred edge back as a distance (probit), so one blurred copy serves every
   mask derived from the glass. Alpha carries her face (the green matte) with a blur of its own,
   for the face shape. Remade only when the frame or the sizes change. */
const FIELD_SCALE = 0.25;
const FIELD_TAPS = 32; // taps each side of the blur, at most; wide blurs space them out

const fieldExtractSource = `
  precision mediump float;
  uniform sampler2D uVideo;
  uniform vec2 uTexel; // one field texel, in pane coordinates
  uniform float uPaneEdge;
  ${STACK_GLSL}
  uniform vec2 uLevels; // the source matte's black and white points (matteBlack, matteWhite)
  uniform float uSource; // 0 the glass (blue), 1 her face (green)
  varying vec2 vUv;
  float glassAt(vec2 p) {
    p = stackUv(p, 1.0, uPaneEdge);
    // The same Levels as the main pass (see matteBlack): compression traces of blue along the
    // subject's edge would read as ridges in the distance, and the dip along the old green edge
    // as a ghost of it.
    vec3 mattes = texture2D(uVideo, p).rgb;
    float source = uSource > 0.5 ? mattes.g : mattes.b;
    return clamp((source - uLevels.x) / max(uLevels.y - uLevels.x, 0.01), 0.0, 1.0);
  }
  // Her face (the green matte, as the main pass reads it: no Levels), for the face's own distance.
  float faceAt(vec2 p) {
    p = stackUv(p, 1.0, uPaneEdge);
    return texture2D(uVideo, p).g;
  }
  void main() {
    vec2 o = uTexel * 0.25;
    float b = (glassAt(vUv - o) + glassAt(vUv + o) + glassAt(vUv + vec2(o.x, -o.y)) + glassAt(vUv + vec2(-o.x, o.y))) * 0.25;
    float f = (faceAt(vUv - o) + faceAt(vUv + o) + faceAt(vUv + vec2(o.x, -o.y)) + faceAt(vUv + vec2(-o.x, o.y))) * 0.25;
    gl_FragColor = vec4(b, b, b, f);
  }
`;

const fieldBlurSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform sampler2D uSource;
  uniform vec2 uDir; // one field texel along the blur's axis
  uniform vec4 uSigma; // per channel, in texels (alpha: her face)
  uniform float uStep; // texels between taps
  uniform float uReach; // texels: three of the largest sigma
  varying vec2 vUv;
  void main() {
    vec4 sum = texture2D(uSource, vUv);
    vec4 total = vec4(1.0);
    vec4 inv = 1.0 / max(2.0 * uSigma * uSigma, vec4(1e-4));
    for (int i = 1; i <= ${FIELD_TAPS}; i++) {
      float x = float(i) * uStep;
      if (x > uReach) break;
      vec4 w = exp(-x * x * inv);
      sum += (texture2D(uSource, vUv + uDir * x) + texture2D(uSource, vUv - uDir * x)) * w;
      total += 2.0 * w;
    }
    gl_FragColor = sum / total;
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

  // Distance to the lens edge, negative inside. Mask shapes read the distance the main pass left
  // in the picture's alpha (see LENS_MASK_SHAPES).
  float lensSDF(vec2 frag) {
    if (uShape >= 4) {
      float k = 2.0 * (textureLod(uScene, frag / uRes, 0.0).a - 0.5);
      return -sign(k) * k * k * ${LENS_MASK_RANGE}.0 * uRes.y / 100.0;
    }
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

/* Focus (see focusOn): one pass reading the finished picture (mipmapped). Each pixel's blur
   radius follows its place in the ellipse; samples spread over a disc of that radius on a
   golden-angle spiral, turned and scaled by noise per pixel, so the blur is grainy; red and blue
   read a little further out and in along the line from the centre (dispersion). */
const focusSource = `#version 300 es
  precision highp float;
  uniform sampler2D uScene;
  uniform vec2 uRes;
  uniform vec2 uCenter; // device px, origin bottom left
  uniform vec4 uShape; // inner, outer (device px along the angle), aspect, angle (radians)
  uniform vec4 uBlur; // largest radius (device px), curve, grain, dispersion
  uniform float uSamples;
  uniform float uSeed;
  out vec4 outColor;
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  void main() {
    vec2 frag = gl_FragCoord.xy;
    vec2 d = frag - uCenter;
    float c = cos(uShape.w), s = sin(uShape.w);
    // Local frame: x along the angle (0 is up), y across it, scaled by the aspect.
    vec2 local = vec2(d.x * s + d.y * c, (-d.x * c + d.y * s) * uShape.z);
    float t = clamp((length(local) - uShape.x) / max(uShape.y - uShape.x, 1.0), 0.0, 1.0);
    t = pow(t * t * (3.0 - 2.0 * t), uBlur.y);
    float radius = uBlur.x * t;
    vec2 uv = frag / uRes;
    if (radius < 0.5) { outColor = vec4(textureLod(uScene, uv, 0.0).rgb, 1.0); return; }
    vec2 out1 = length(d) > 0.001 ? normalize(d) : vec2(0.0);
    vec2 split = out1 * radius * uBlur.w * 0.35;
    float n1 = hash(frag + uSeed);
    float n2 = hash(frag.yx * 1.7 + uSeed + 13.1);
    float turn = mix(0.0, n1 * 6.2831853, uBlur.z);
    float lod = log2(max(radius / sqrt(uSamples), 1.0)) * (1.0 - 0.7 * uBlur.z);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 48; i++) {
      if (float(i) >= uSamples) break;
      float k = (float(i) + mix(0.5, fract(n2 + float(i) * 0.618), uBlur.z)) / uSamples;
      float a = float(i) * 2.3999632 + turn;
      vec2 o = vec2(cos(a), sin(a)) * sqrt(k) * radius;
      sum.r += textureLod(uScene, (frag + o + split) / uRes, lod).r;
      sum.g += textureLod(uScene, (frag + o) / uRes, lod).g;
      sum.b += textureLod(uScene, (frag + o - split) / uRes, lod).b;
    }
    outColor = vec4(sum / uSamples, 1.0);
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

let refresh = () => {};
let levelOf = () => 0;
let drawWanted = false;
let glassSurface = () => null;

/* Glass elements over the hero (glass.js): each frame, that module fills this with one lens per
   element whose glass is drawn here, in css px from the canvas's top left: { x, y (center),
   halfHeight, aspect, round, shape (LENS_SHAPES index), blur, falloff, curve, dir (0 blur
   inside, 1 at the edge), magnify, grain, grainSize, grainAnimate, frost, rim }, strengths
   already applied. They draw through the same passes as the Lens blur effect. */
export const heroLenses = [];

/* The canvas glass is drawn into, while it can draw lenses (WebGL 2, the canvas showing a
   picture); null otherwise, and glass elements fall back to their CSS version. */
export function glassCanvas() {
  return glassSurface();
}

/* Redraws the canvas on the next tick without uploading a new frame: for settings changed by
   code (param-timeline.js), since the canvas only redraws by itself while an effect moves. */
export function requestDraw() {
  drawWanted = true;
}
let maskPreview = false;

/* Effects timeline. For each sequence the playhead plays (SEQUENCES in hero-video.js: the awaken,
   the menu rewind, the hold, the replay, the hover and so on), an effect can have a curve of keys
   on that sequence's own clock, in seconds from its start: { t, v, ease }, v 0 to 1, `ease` (a
   GSAP ease name) shaping the way to the next key. Before the first key the curve holds the first
   value, after the last the last. While the sequence plays, the curve multiplies the effect's
   strength, on top of its On switch, its drive, its No-glitch poses and its masks, so an effect
   with no keys in a sequence runs as it always did (1). Changing sequence crossfades the curves
   over SEQUENCE_FADE seconds, so an effect never jumps.
   Saved in js/modules/hero-timeline.json as { sequence: { effect: [keys] } }, loaded at start;
   the tuning panel edits `timeline` in place. Targets: every effect, the glass color and each
   light layer. */
export const TIMELINE_FILE = 'hero-timeline.json';
export const timeline = {};
export const TIMELINE_TARGETS = [
  ...EFFECTS,
  { value: 'reveal', label: 'Glass color' },
  { value: 'glassEdge', label: 'Glass edge noise' },
  { value: 'faceEdge', label: 'Face edge noise' },
  ...VISOR_LAYERS.map(({ id, label }) => ({ value: id, label })),
];
export { SEQUENCES };
const SEQUENCE_FADE = 0.2;

const easeCache = new Map();
const easeOf = (name) => {
  if (!easeCache.has(name)) {
    let fn;
    try { fn = gsap.parseEase(name || 'none'); } catch { fn = null; }
    easeCache.set(name, typeof fn === 'function' ? fn : (p) => p);
  }
  return easeCache.get(name);
};

/* A curve's value at `t` seconds (keys sorted by t); 1 with no keys. */
export function curveAt(keys, t) {
  if (!keys || !keys.length) return 1;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i += 1) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.t) {
      const span = b.t - a.t;
      const p = span > 0 ? (t - a.t) / span : 1;
      return a.v + (b.v - a.v) * easeOf(a.ease)(p);
    }
  }
  return keys[keys.length - 1].v;
}

/* Seconds into the sequence playing now, and its name, for the panel's playhead. */
export function sequenceClock() {
  const time = sequence.preview ?? gsap.ticker.time - sequence.start;
  return { name: sequence.name, time, duration: sequence.duration, preview: sequence.preview !== null };
}

/* What Save writes to hero-timeline.json: sequences and effects with keys only. */
export function timelineJSON() {
  const out = {};
  Object.entries(timeline).forEach(([name, tracks]) => {
    Object.entries(tracks || {}).forEach(([effect, keys]) => {
      if (!keys || !keys.length) return;
      out[name] ??= {};
      out[name][effect] = keys.map(({ t, v, ease }) => ({ t: +t.toFixed(3), v: +v.toFixed(3), ease: ease || 'none' }));
    });
  });
  return `${JSON.stringify(out, null, 2)}
`;
}

/* Resolves once hero-timeline.json has been read (or found missing). */
export const timelineReady = fetch(new URL(`./${TIMELINE_FILE}`, import.meta.url), { cache: 'no-store' })
  .then((response) => (response.ok ? response.json() : {}))
  .catch(() => ({}))
  .then((saved) => {
    Object.entries(saved || {}).forEach(([name, tracks]) => {
      timeline[name] = {};
      Object.entries(tracks || {}).forEach(([effect, keys]) => {
        if (Array.isArray(keys)) timeline[name][effect] = keys
          .filter((key) => Number.isFinite(key?.t) && Number.isFinite(key?.v))
          .map(({ t, v, ease }) => ({ t, v, ease: ease || 'none' }))
          .sort((a, b) => a.t - b.t);
      });
    });
  });

/* Re-applies `params`. */
export function update() {
  refresh();
}

/* While on, the picture shows the derived visor masks over it (the 'masks over picture' view)
   when View is the composite, so mask settings show even with no layer using them. For the
   tuning panel's Show masks checkbox. Never saved. */
export function previewMasks(on) {
  maskPreview = on === true;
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

  // Every program, started now (the lens's only with WebGL 2). Each reads the triangle from
  // attribute 0, so one buffer setup serves them all.
  const pairs = [[vertexSource, fragmentSource], [vertexSource, fieldExtractSource], [vertexSource, fieldBlurSource]];
  if (isWebGL2) pairs.push([lensVertexSource, lensHorizontalSource], [lensVertexSource, lensFinalSource], [lensVertexSource, focusSource]);
  // They compile in the background (core/gl-programs.js), during the preloader, which counts them.
  const started = new Map(pairs.map(([vertexText, fragmentText]) => [fragmentText, startProgram(gl, vertexText, fragmentText, 'position')]));

  // The scene's state, followed from now: the build below may only run after these events.
  document.addEventListener('preloader:complete', () => { scene.awakening = true; });
  document.addEventListener('hero:follow', (event) => { if (event.detail.active) scene.awakening = false; });
  document.addEventListener('menu:toggle', (event) => {
    scene.menuOpen = event.detail.open;
    if (!scene.menuOpen) scene.awakening = true; // closing the menu replays the awaken
  });

  // The video file is chosen now, as hero-video.js waits on it (see chooseSource in build). The
  // stacked file is hidden until the canvas draws it, so its ungraded color never shows; if the
  // shaders fail, the live file comes back.
  const liveSrc = video.getAttribute('src');
  const fallBack = () => {
    if (liveSrc && video.getAttribute('src') !== liveSrc) video.src = liveSrc;
    video.style.opacity = '';
  };
  if (params.stackOn === true && params.webglOn !== false) {
    video.src = STACK_SRC;
    video.style.opacity = '0';
  }

  const fragments = [...started.keys()];
  whenProgramsDone(gl, [...started.values()], (linked) => {
    const link = (vertexText, fragmentText) => linked[fragments.indexOf(fragmentText)] ?? null;
    if (!build({ container, video, canvas, gl, isWebGL2, link, liveSrc })) fallBack();
  }, gsap.ticker);
}

const scene = { awakening: false, menuOpen: false };

/* The rest of init, once the programs have linked. False if the main program failed. */
function build({ container, video, canvas, gl, isWebGL2, link, liveSrc }) {
  const program = link(vertexSource, fragmentSource);
  if (!program) return false;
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
    const focus = link(lensVertexSource, focusSource); // null: Focus stays off
    if (!horizontal || !final) return null;
    const locations = new Map([[horizontal, new Map()], [final, new Map()], [focus, new Map()]]);
    const at = (target, name) => {
      const known = locations.get(target);
      if (!known.has(name)) known.set(name, gl.getUniformLocation(target, name));
      return known.get(name);
    };
    const makeTarget = () => ({ texture: gl.createTexture(), buffer: gl.createFramebuffer(), width: 0, height: 0 });
    return { horizontal, final, focus, at, scene: makeTarget(), blurH: makeTarget(), post: makeTarget() };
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
    'uCursorY', 'uSplit', 'uInterlace', 'uInterlaceRows', 'uStack', 'uPaneEdge', 'uGrade', 'uBackdrop', 'uBg', 'uBgTint', 'uReveal',
    'uRevealSat', 'uRevealMode', 'uVisorView', 'uGlassGrade', 'uGlassBlend', 'uGlassUse', 'uGlassOwn',
    'uDarken', 'uGlassAbove', 'uGlassMaskA', 'uGlassMaskB', 'uFieldOn', 'uFieldSigma', 'uFieldToPct', 'uPctToField',
    'uMaskA', 'uMaskB', 'uMaskC', 'uLensMask', 'uPixGrid', 'uPixObj', 'uPixReach', 'uPixLook', 'uPixColor', 'uTrailMap', 'uTrailOn', 'uTrailObj', 'uTrailColor', 'uRelight', 'uRelightPos', 'uRelightGeo', 'uRelightShadow', 'uRelightColor', 'uRelightSmooth', 'uRelightBaked', 'uRelightSize', 'uRelightMask', 'uRelightMaskColor', 'uRelightAim', 'uRelightMaskShape', 'uRelightBlur', 'uRelightBlurNoise', 'uGlassShape', 'uGlassNoise', 'uFaceShape', 'uFaceNoise', 'uFaceSigma', 'uMaskCast', 'uRimBand', 'uMatteLevels', 'uMaskSource', 'uFxAll', 'uFxMaskA', 'uFxMaskB', 'uLayerColor', 'uLayerMaskA', 'uLayerMaskB', 'uLayerOpt'].forEach((name) => {
    uniform[name] = gl.getUniformLocation(program, name);
  });
  gl.uniform1i(gl.getUniformLocation(program, 'uMaskField'), 4);
  gl.uniform1i(gl.getUniformLocation(program, 'uPixTrail'), 5);
  gl.uniform1i(gl.getUniformLocation(program, 'uTrail'), 6);

  // Visor mask field (see fieldExtractSource): two render targets at FIELD_SCALE of the pane,
  // half float where it can be rendered to (WebGL 2 with EXT_color_buffer_float), else 8 bit.
  // The result ends in field.a. Null if a shader fails; the derived masks are then 0.
  const field = (() => {
    const extract = link(vertexSource, fieldExtractSource);
    const blur = link(vertexSource, fieldBlurSource);
    if (!extract || !blur) return null;
    const half = isWebGL2 && gl.getExtension('EXT_color_buffer_float');
    const at = (target, name) => gl.getUniformLocation(target, name);
    const makeTarget = () => ({ texture: gl.createTexture(), buffer: gl.createFramebuffer() });
    return {
      extract, blur, half, width: 0, height: 0, key: '',
      a: makeTarget(), b: makeTarget(),
      extractAt: { uTexel: at(extract, 'uTexel'), uPaneEdge: at(extract, 'uPaneEdge'), uVideo: at(extract, 'uVideo'), uLevels: at(extract, 'uLevels'), uSource: at(extract, 'uSource') },
      blurAt: Object.fromEntries(['uSource', 'uDir', 'uSigma', 'uStep', 'uReach'].map((name) => [name, at(blur, name)])),
    };
  })();

  const sizeField = (width, height) => {
    if (field.width === width && field.height === height) return;
    Object.assign(field, { width, height, key: '' });
    [field.a, field.b].forEach((target) => {
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      if (field.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    });
    // A half float target this driver can't render to falls back to 8 bit.
    if (field.half && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      field.half = false;
      field.width = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      sizeField(width, height);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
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
  // The effects timeline's multiplier per target (see `timeline`), and the values it fades from
  // when the sequence changes.
  const sequenceScale = Object.fromEntries(TIMELINE_TARGETS.map(({ value }) => [value, 1]));
  let sequenceFrom = { ...sequenceScale };
  let sequenceStart = null;
  let moving = 0; // 1 while the playhead moves, fading over REST_FADE once it stops
  let cursorTravel = 0; // css px the pointer moved since the last tick
  let lastPointer = null;
  let lastVideoTime = null;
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

  // Relight's light, 0 to 1 from the top left of the canvas, gliding after the cursor like the lens.
  const lightPos = { x: Number(params.relightX) || 0.3, y: Number(params.relightY) || 0.3 };
  let lightTarget = { x: NaN, y: NaN };
  let lightMove = null;
  let lightMoveLag = null;
  let lightShown = { x: NaN, y: NaN };
  const steerLight = () => {
    let x = Number(params.relightX);
    let y = Number(params.relightY);
    // Over the page's scrollbar the light holds where the cursor last was on the page (the
    // pointer often crosses it on the way out or in at the right edge), rather than resting.
    if (params.relightFollow === true && finePointer.matches && (cursorInside || (overScrollbar && !pointerOutside)) && pointerClient) {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        x = (pointerClient.x - box.left) / box.width;
        y = (pointerClient.y - box.top) / box.height;
      }
    } else if (params.relightFollow === true && params.relightLeave === 'fade out' && pointerOutside && pointerClient) {
      // Fading out: the light stays where the cursor left while it dims.
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        x = (pointerClient.x - box.left) / box.width;
        y = (pointerClient.y - box.top) / box.height;
      }
    } else if (params.relightFollow === true && params.relightLeave === 'stay off' && pointerOutside && pointerClient) {
      // Left the window: out past the edge nearest where the cursor left, until it returns.
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        x = (pointerClient.x - box.left) / box.width;
        y = (pointerClient.y - box.top) / box.height;
        const edges = [x, 1 - x, y, 1 - y];
        const nearest = edges.indexOf(Math.min(...edges));
        const OUT = 0.6; // a share of the picture past the edge, beyond the light's reach
        if (nearest === 0) x = -OUT;
        else if (nearest === 1) x = 1 + OUT;
        else if (nearest === 2) y = -OUT;
        else y = 1 + OUT;
      }
    }
    const lag = Math.max(0, Number(params.relightLag) || 0);
    if (lag !== lightMoveLag) {
      lightMoveLag = lag;
      lightMove = lag > 0 ? {
        x: gsap.quickTo(lightPos, 'x', { duration: lag, ease: 'power3.out' }),
        y: gsap.quickTo(lightPos, 'y', { duration: lag, ease: 'power3.out' }),
      } : null;
      lightTarget = { x: NaN, y: NaN };
    }
    if (x === lightTarget.x && y === lightTarget.y) return;
    lightTarget = { x, y };
    if (lightMove) {
      lightMove.x(x);
      lightMove.y(y);
    } else {
      gsap.killTweensOf(lightPos);
      Object.assign(lightPos, lightTarget);
    }
  };
  // The light's presence, 0 to 1: dims when the cursor leaves the window (fade out), comes back
  // up when it returns. Multiplies the light's intensity, so the color mask fades with it.
  const lightPresence = { v: 1 };
  let presenceShown = 1;
  const presenceMoving = () => Math.abs(lightPresence.v - presenceShown) > 1e-4;
  // Whether the light moved since the last draw (the canvas only redraws while something moves).
  const lightMoving = () => Math.abs(lightPos.x - lightShown.x) > 1e-4 || Math.abs(lightPos.y - lightShown.y) > 1e-4;

  window.addEventListener('pointermove', (event) => {
    // Over an element marked data-hero-ignore (the tuning panel), the pointer counts as gone,
    // and its next move outside starts a fresh reading rather than a jump.
    overScrollbar = event.target instanceof Element && event.target.closest('.scrollbar') !== null;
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
  let pointerOutside = false; // the cursor has left the window (not just gone over a panel)
  let overScrollbar = false; // the pointer is over the page's scrollbar (see steerLight)
  document.addEventListener('mouseout', (event) => {
    if (event.relatedTarget) return;
    cursorInside = false;
    overScrollbar = false;
    pointerOutside = true;
    if (params.relightLeave === 'fade out') {
      gsap.to(lightPresence, { v: 0, duration: Math.max(0.05, Number(params.relightFadeOut) || 1.4), ease: 'sine.inOut', overwrite: true });
    }
  });
  // Coming back in: the light starts just outside the edge where the cursor enters (off the
  // picture, so the jump never shows) and glides in with it, rather than sweeping across from
  // where the cursor left.
  window.addEventListener('pointermove', (event) => {
    // Coming in over a data-hero-ignore element (the scrollbar at the right edge, a panel) still
    // counts as outside: otherwise the light glides to its rest point there, then back to the
    // cursor once it reaches the page.
    if (pointerOutside && event.target instanceof Element && event.target.closest('[data-hero-ignore]')) return;
    if (pointerOutside && params.relightLeave !== 'rest') {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        let x = (event.clientX - box.left) / box.width;
        let y = (event.clientY - box.top) / box.height;
        if (params.relightLeave === 'fade out') {
          // It starts right where the cursor enters (it was dimmed, so the jump never shows)
          // and comes back up.
          gsap.to(lightPresence, { v: 1, duration: Math.max(0.05, Number(params.relightFadeIn) || 0.5), ease: 'sine.out', overwrite: true });
        } else {
          const edges = [x, 1 - x, y, 1 - y];
          const nearest = edges.indexOf(Math.min(...edges));
          if (nearest === 0) x = -0.6;
          else if (nearest === 1) x = 1.6;
          else if (nearest === 2) y = -0.6;
          else y = 1.6;
        }
        gsap.killTweensOf(lightPos);
        lightPos.x = x;
        lightPos.y = y;
        lightMoveLag = null; // the glide is remade from here
        lightTarget = { x: NaN, y: NaN };
      }
    }
    pointerOutside = false;
  }, { passive: true });

  // Pixel reveal trail: a value per cell (0 to 1), pinned to the canvas, row 0 at the bottom
  // like gl_FragCoord. Each tick it fades by the trail time and takes the brush along the
  // cursor's path since the last tick; it goes to the GPU as a one-byte texture (unit 5).
  const pix = { texture: gl.createTexture(), cols: 0, rows: 0, cell: 0, values: null, bytes: null, active: false, from: null };
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, pix.texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  // Its strength: its own On switch and drive (keys pix..., not pixel..., so not strength()).
  const pixStrength = () => (params.pixOn === true ? levelOf(params.pixDrive, 'pixel') : 0);
  const pixUpload = () => {
    for (let i = 0; i < pix.values.length; i += 1) pix.bytes[i] = Math.round(pix.values[i] * 255);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, pix.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, pix.cols, pix.rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pix.bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
  };
  const updatePixels = (dt) => {
    const strengthNow = frameStacked ? pixStrength() : 0;
    const cell = Math.max(2, Math.round(Math.max(Number(params.pixCell) || 14, 2) * pixelRatio));
    const cols = Math.max(1, Math.ceil(canvas.width / cell));
    const rows = Math.max(1, Math.ceil(canvas.height / cell));
    if (cols !== pix.cols || rows !== pix.rows || cell !== pix.cell) {
      Object.assign(pix, { cols, rows, cell, values: new Float32Array(cols * rows), bytes: new Uint8Array(cols * rows), from: null });
      pixUpload();
    }
    if (strengthNow <= 0) {
      if (pix.active) {
        pix.values.fill(0);
        pixUpload();
        pix.active = false;
        drawWanted = true;
      }
      pix.from = null;
      return;
    }
    let any = false;
    const fade = dt / Math.max(Number(params.pixTrail) || 0.9, 0.02);
    for (let i = 0; i < pix.values.length; i += 1) {
      if (pix.values[i] > 0) {
        pix.values[i] = Math.max(0, pix.values[i] - fade);
        if (pix.values[i] > 0) any = true;
      }
    }
    // The brush, in device px from the canvas's bottom left, along the path since last tick.
    let at = null;
    if (cursorInside && pointerClient && finePointer.matches) {
      const box = canvas.getBoundingClientRect();
      const k = box.width ? canvas.width / box.width : pixelRatio;
      at = { x: (pointerClient.x - box.left) * k, y: canvas.height - (pointerClient.y - box.top) * k };
    }
    if (at) {
      const radius = Math.max(1, (Math.max(Number(params.pixBrush) || 0, 0.1) / 100) * canvas.height);
      const soft = Math.min(Math.max(Number(params.pixFalloff) || 0, 0.01), 1);
      const from = pix.from ?? at;
      const travel = Math.hypot(at.x - from.x, at.y - from.y);
      const steps = Math.min(24, Math.max(1, Math.ceil(travel / (cell * 0.75))));
      const reach = Math.ceil(radius / cell) + 1;
      for (let step = 1; step <= steps; step += 1) {
        const px = from.x + ((at.x - from.x) * step) / steps;
        const py = from.y + ((at.y - from.y) * step) / steps;
        const cx = Math.floor(px / cell);
        const cy = Math.floor(py / cell);
        for (let y = Math.max(0, cy - reach); y <= Math.min(rows - 1, cy + reach); y += 1) {
          for (let x = Math.max(0, cx - reach); x <= Math.min(cols - 1, cx + reach); x += 1) {
            const d = Math.hypot((x + 0.5) * cell - px, (y + 0.5) * cell - py) / radius;
            if (d >= 1) continue;
            const v = Math.min(1, (1 - d) / soft);
            const i = y * cols + x;
            if (v > pix.values[i]) pix.values[i] = v;
          }
        }
      }
      any = true;
      pix.from = at;
    } else {
      pix.from = null;
    }
    if (any || pix.active) pixUpload();
    pix.active = any;
  };
  const relightUniforms = () => {
    const view = Math.max(0, RELIGHT_VIEWS.indexOf(params.relightView));
    const s = frameStacked ? strength('relight') : 0;
    presenceShown = lightPresence.v;
    const n = (key) => Math.max(0, Number(params[key]) || 0);
    gl.uniform4f(uniform.uRelight, n('relightIntensity') * s, Math.min(n('relightAmbient'), 1), n('relightSpecular'), Math.max(n('relightShininess'), 1));
    gl.uniform3f(uniform.uRelightPos, lightPos.x, 1 - lightPos.y, n('relightHeight'));
    gl.uniform4f(uniform.uRelightGeo, n('relightRelief'), n('relightDetail'), Math.max(n('relightRadius'), 0.01), n('relightSoftness'));
    gl.uniform3f(uniform.uRelightShadow, Math.min(n('relightShadow'), 1), Math.min(24, Math.max(1, Math.round(n('relightSteps')))), frameStacked && params.relightOn === true ? view : 0);
    gl.uniform3fv(uniform.uRelightColor, hexColor(params.relightColor || '#ffffff'));
    gl.uniform1f(uniform.uRelightSmooth, Math.max(1, (Number(params.relightSmooth) || 1) * pixelRatio));
    gl.uniform1f(uniform.uRelightBaked, params.relightBaked === false ? 0 : 1);
    gl.uniform1f(uniform.uRelightSize, Math.max(0, Number(params.relightSize) || 0));
    gl.uniform2f(uniform.uRelightMaskShape, Math.max(0, Number(params.relightMaskSpecular) || 0), Math.max(0.05, Number(params.relightMaskCurve) || 1));
    gl.uniform4f(uniform.uRelightBlur, Math.max(0, Number(params.relightMaskBlur) || 0) * pixelRatio,
      Math.min(16, Math.max(1, Math.round(Number(params.relightMaskBlurSamples) || 10))),
      Math.min(1, Math.max(0, (Number(params.relightMaskBlurTop) || 0) / 100)), Math.max(0.001, (Number(params.relightMaskBlurFeather) || 0) / 100));
    gl.uniform2f(uniform.uRelightBlurNoise, Math.min(1, Math.max(0, Number(params.relightMaskBlurNoise) || 0)),
      params.relightMaskBlurAnimate === true ? (Math.floor(gsap.ticker.time * 30) * 7.31) % 997 : 0);
    gl.uniform4f(uniform.uRelightAim, params.relightAim === 'aimed by the cursor' ? 1 : 0,
      (Math.min(89, Math.max(0, Number(params.relightTilt) || 0)) * Math.PI) / 180, params.relightAimFlip === true ? -1 : 1,
      params.relightLeave === 'fade out' ? lightPresence.v : 1);
    gl.uniform4f(uniform.uRelightMask, Math.max(0, RELIGHT_MODES.indexOf(params.relightMode)),
      Number(params.relightMaskFrom) || 0, Number(params.relightMaskTo) || 0, params.relightMaskAbove === true ? 1 : 0);
    gl.uniform4f(uniform.uRelightMaskColor, 2 ** (Number(params.relightMaskExposure) || 0), Math.max(0, Number(params.relightMaskSaturation) || 0),
      Math.min(1, Math.max(0, Number(params.relightMaskTone) || 0)), Math.min(1, Math.max(0, Number(params.relightMaskSurface) || 0)));
    lightShown = { ...lightPos };
  };

  // Trail reveal: the trail's canvas copied in (texture unit 6) while it draws, and its uniforms.
  const trailTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE6);
  gl.bindTexture(gl.TEXTURE_2D, trailTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.activeTexture(gl.TEXTURE0);
  let trailWasLive = false;
  const trailActive = () => frameStacked && params.trailOn === true && trail.canvas !== null && trail.canvas.width > 0;
  const trailUniforms = () => {
    const live = trailActive() && trail.live();
    let strength = 0;
    if (live || trailWasLive) {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, trailTex);
      if (live) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, trail.canvas);
        strength = 1;
      }
      gl.activeTexture(gl.TEXTURE0);
    }
    trailWasLive = live;
    const box = canvas.getBoundingClientRect();
    const W = Math.max(window.innerWidth, 1);
    const H = Math.max(window.innerHeight, 1);
    gl.uniform4f(uniform.uTrailMap, box.left / W, box.width / W, 1 - (box.top + box.height) / H, box.height / H);
    const n = (key) => Math.max(0, Number(params[key]) || 0);
    gl.uniform4f(uniform.uTrailOn, strength, n('trailGain'), Math.min(1, n('trailTone')), params.trailAbove === true ? 1 : 0);
    gl.uniform4f(uniform.uTrailObj, n('trailBg'), n('trailSubject'), n('trailGlass'), n('trailFace'));
    gl.uniform2f(uniform.uTrailColor, 2 ** (Number(params.trailExposure) || 0), n('trailSaturation'));
  };

  const pixUniforms = () => {
    const s = frameStacked && pix.active ? pixStrength() : 0;
    const n = (key) => Math.max(0, Number(params[key]) || 0);
    gl.uniform4f(uniform.uPixGrid, pix.cell, Math.round(n('pixGap') * pixelRatio), pix.cols, pix.rows);
    gl.uniform4f(uniform.uPixObj, n('pixBgAmount'), n('pixSubjectAmount'), n('pixGlassAmount'), n('pixFaceAmount'));
    gl.uniform4f(uniform.uPixReach, n('pixBgReach'), n('pixSubjectReach'), n('pixGlassReach'), n('pixFaceReach'));
    gl.uniform4f(uniform.uPixLook, n('pixDither'), n('pixFlicker'), Math.max(n('pixFlickerRate'), 0.1), 0);
    gl.uniform4f(uniform.uPixColor, 2 ** (Number(params.pixExposure) || 0), n('pixSaturation'), params.pixAboveDarken === true ? 1 : 0, s);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, pix.texture);
    gl.activeTexture(gl.TEXTURE0);
  };

  const readDrivers = (dt) => {
    const ease = 1 - Math.exp(-dt / DRIVE_EASE);
    // Eases toward the reading, then lands on it exactly once within half a percent, so an effect
    // faded to nothing really is 0 and the canvas can stop redrawing.
    const approach = (key, target) => {
      drivers[key] += (target - drivers[key]) * ease;
      if (Math.abs(target - drivers[key]) < 0.005) drivers[key] = target;
    };

    const time = video.currentTime;
    // In a timeline preview the head's speed comes from the move's own curve at the scrubbed
    // moment, so a paused or dragged scrub shows the effects as they are in motion.
    const velocity = previewMotion.active ? previewMotion.velocity
      : lastVideoTime === null ? 0 : (time - lastVideoTime) / dt;
    lastVideoTime = time;
    const previewing = previewMotion.active ? sequence.name : null;
    const inAwaken = previewing ? previewing === 'awaken' || previewing === 'replay' : scene.awakening;
    const inRewind = previewing ? previewing === 'rewind' : scene.menuOpen;
    approach('velocity', Math.max(-1, Math.min(1, velocity / FULL_HEAD_SPEED)));

    approach('cursor', Math.min(1, cursorTravel / dt / FULL_CURSOR_SPEED));
    cursorTravel = 0;

    const box = container.getBoundingClientRect();
    approach('scroll', box.height ? Math.max(0, Math.min(1, -box.top / box.height)) : 0);
    approach('awaken', inAwaken ? 1 : 0);
    approach('rewind', inRewind ? Math.abs(drivers.velocity) : 0);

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
    if (inAwaken && move.to !== null) {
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

    // Effects timeline: the current sequence's curves, crossfaded from the last sequence's values.
    // A timeline preview reads its own clock and shows the curves exactly, with no crossfade.
    const now = gsap.ticker.time;
    if (sequence.start !== sequenceStart) {
      sequenceStart = sequence.start;
      sequenceFrom = { ...sequenceScale };
    }
    const clock = sequence.preview ?? now - sequence.start;
    const fade = sequence.preview !== null ? 1 : Math.min(1, (now - sequence.start) / SEQUENCE_FADE);
    const mix = fade * fade * (3 - 2 * fade);
    const tracks = sequence.name ? timeline[sequence.name] : null;
    TIMELINE_TARGETS.forEach(({ value: id }) => {
      const target = curveAt(tracks?.[id], clock);
      sequenceScale[id] = sequenceFrom[id] + (target - sequenceFrom[id]) * mix;
    });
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
    return driven * (1 - (clean[effect] ?? 0)) * (sequenceScale[effect] ?? 1);
  };

  // The glass edge noise's strength, 0 to 1 (its drive; 'glassEdge' on the effects timeline).
  const glassNoiseLevel = () => (params.glassShapeOn === true && Number(params.glassNoise) > 0
    ? levelOf(params.glassNoiseDrive, 'glassEdge') : 0);
  // The same for her face's edge noise ('faceEdge' on the timeline).
  const faceNoiseLevel = () => (params.faceShapeOn === true && Number(params.faceNoise) > 0
    ? levelOf(params.faceNoiseDrive, 'faceEdge') : 0);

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

  // Focus: whether it draws, its centre (gliding after the cursor when following), its pass.
  const focusActive = () => lens !== null && lens.focus !== null && params.focusOn === true && strength('focus') > 0.001;
  const focusPos = { x: Number(params.focusX), y: Number(params.focusY) };
  const steerFocus = (dt) => {
    let x = Number(params.focusX);
    let y = Number(params.focusY);
    if (params.focusFollow === true && finePointer.matches && cursorInside && pointerClient) {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        x = (pointerClient.x - box.left) / box.width;
        y = (pointerClient.y - box.top) / box.height;
      }
    }
    const lag = Math.max(0, Number(params.focusLag) || 0);
    const k = lag > 0 ? 1 - Math.exp(-dt / (lag / 4)) : 1;
    focusPos.x += (x - focusPos.x) * k;
    focusPos.y += (y - focusPos.y) * k;
  };
  const drawFocus = (source) => {
    const width = canvas.width;
    const height = canvas.height;
    const s = strength('focus');
    const percent = height / 100;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(lens.focus);
    const at = (name) => lens.at(lens.focus, name);
    gl.uniform1i(at('uScene'), 0);
    gl.uniform2f(at('uRes'), width, height);
    gl.uniform2f(at('uCenter'), focusPos.x * width, (1 - focusPos.y) * height);
    const inner = Math.max(0, Number(params.focusInner) || 0) * percent;
    gl.uniform4f(at('uShape'), inner, Math.max(inner + 1, (Number(params.focusOuter) || 0) * percent),
      Math.max(0.05, Number(params.focusAspect) || 1), ((Number(params.focusAngle) || 0) * Math.PI) / 180);
    gl.uniform4f(at('uBlur'), Math.max(0, Number(params.focusBlur) || 0) * percent * s, Math.max(0.1, Number(params.focusCurve) || 1),
      Math.min(1, Math.max(0, Number(params.focusGrain) || 0)), Math.max(0, Number(params.focusDispersion) || 0));
    gl.uniform1f(at('uSamples'), Math.min(48, Math.max(4, Math.round(Number(params.focusSamples) || 24))));
    gl.uniform1f(at('uSeed'), params.focusGrainAnimate === false ? 0 : (Math.floor(gsap.ticker.time * 30) * 7.31) % 997);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(program);
  };

  // Glass elements can be drawn here while the canvas shows the picture and lenses are possible.
  glassSurface = () => (lens !== null && params.webglOn !== false && hasFrame && !lost && visible ? canvas : null);

  // The Lens blur effect's mask shape (LENS_MASK_SHAPES), or 0: only on the stacked file.
  const lensMaskShape = () => (frameStacked && field && lensActive() ? LENS_MASK_SHAPES[lensObject()] : 0);

  // The lens draws while it is on and has strength, or always in its tuning views.
  const lensActive = () => lens !== null && params.lensOn === true
    && (strength('lens') > 0.001 || (params.lensView !== 'composite' && !reducedMotion));

  // Every lens to draw this frame, in device px with the origin bottom left: the Lens blur
  // effect's, then one per glass element over the hero (heroLenses, from glass.js).
  const lensSpecs = () => {
    const specs = [];
    const width = canvas.width;
    const height = canvas.height;
    // Its object's mask only exists on the stacked file; elsewhere it draws nothing.
    if (lensActive() && lensMaskShape() > 0) {
      const s = strength('lens');
      const percent = height / 100;
      specs.push({
        center: { x: lensPos.x * width, y: (1 - lensPos.y) * height },
        shape: LENS_SHAPES.indexOf(lensObject()),
        size: height / 2, // unused by an object: its mask is the shape, anywhere on the canvas
        aspect: 1,
        round: 0,
        sigma: Math.max(params.lensBlur, 0) * percent * s,
        falloff: Math.max(params.lensFalloff, 0) * percent,
        curve: Math.max(params.lensCurve, 0.05),
        dir: params.lensDirection === 'blur at the edge' ? 1 : 0,
        magnify: Math.max(params.lensMagnify, 0) * s,
        view: Math.max(0, LENS_VIEWS.indexOf(params.lensView)),
        grain: Math.max(params.lensGrain, 0) * s,
        grainSize: Math.max(params.lensGrainSize, 0.5) * pixelRatio,
        animate: params.lensGrainAnimate === true,
        frost: Math.max(params.lensFrost, 0) * s,
        rim: Math.max(params.lensRim, 0) * s,
      });
    }
    if (heroLenses.length) {
      const box = canvas.getBoundingClientRect();
      const k = box.width ? width / box.width : pixelRatio;
      heroLenses.forEach((g) => specs.push({
        center: { x: g.x * k, y: height - g.y * k },
        shape: g.shape,
        size: Math.max(g.halfHeight, 1) * k,
        aspect: g.shape === 1 ? Math.max(g.aspect, 0.01) : 1,
        round: Math.max(g.round, 0) * k,
        sigma: Math.max(g.blur, 0) * k,
        falloff: Math.max(g.falloff, 0) * k,
        curve: Math.max(g.curve, 0.05),
        dir: g.dir,
        magnify: Math.max(g.magnify, 0),
        view: 0,
        grain: Math.max(g.grain, 0),
        grainSize: Math.max(g.grainSize, 0.5) * k,
        animate: g.grainAnimate === true,
        frost: Math.max(g.frost, 0),
        rim: Math.max(g.rim, 0),
      }));
    }
    return specs;
  };

  // The two lens passes for each lens, reading the main pass from lens.scene. The first lens's
  // final pass covers the screen (the plain picture outside it); later ones only their own box.
  const drawLens = (specs, into = null) => {
    const width = canvas.width;
    const height = canvas.height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, lens.scene.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    specs.forEach((spec, index) => {
      const { center, shape, size, aspect, sigma } = spec;
      const setShared = (target) => {
        const at = (name) => lens.at(target, name);
        gl.uniform2f(at('uRes'), width, height);
        gl.uniform1f(at('uPx'), pixelRatio);
        gl.uniform2f(at('uCenter'), center.x, center.y);
        gl.uniform1i(at('uShape'), shape);
        gl.uniform1f(at('uSize'), size);
        gl.uniform1f(at('uAspect'), aspect);
        gl.uniform1f(at('uRound'), spec.round);
        gl.uniform1f(at('uSigma'), sigma);
        gl.uniform1f(at('uFalloff'), spec.falloff);
        gl.uniform1f(at('uCurve'), spec.curve);
        gl.uniform1i(at('uDir'), spec.dir);
      };

      // The lens's box: the shape, plus the vertical blur's reach and a margin for the mip
      // levels it reads. The horizontal pass only runs inside it.
      const reachX = shape === 1 ? size * aspect : size * 1.25;
      const reachY = size * 1.25;
      const margin = Math.max(1, (sigma * 3) / 20) * 2 + 4 * pixelRatio;
      const whole = shape >= 4; // a mask shape: anywhere on the canvas
      const left = whole ? 0 : Math.max(0, Math.floor(center.x - reachX - margin));
      const bottom = whole ? 0 : Math.max(0, Math.floor(center.y - reachY - sigma * 3 - margin));
      const right = whole ? width : Math.min(width, Math.ceil(center.x + reachX + margin));
      const top = whole ? height : Math.min(height, Math.ceil(center.y + reachY + sigma * 3 + margin));
      const hasBox = right > left && top > bottom;
      if (!hasBox && index > 0) return;

      gl.bindFramebuffer(gl.FRAMEBUFFER, lens.blurH.buffer);
      gl.useProgram(lens.horizontal);
      setShared(lens.horizontal);
      gl.uniform1i(lens.at(lens.horizontal, 'uScene'), 0);
      gl.uniform1f(lens.at(lens.horizontal, 'uMagnify'), spec.magnify);
      if (hasBox) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(left, bottom, right - left, top - bottom);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lens.blurH.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, into);
      gl.useProgram(lens.final);
      setShared(lens.final);
      const at = (name) => lens.at(lens.final, name);
      gl.uniform1i(at('uScene'), 0);
      gl.uniform1i(at('uBlurH'), 1);
      gl.uniform1i(at('uView'), spec.view);
      gl.uniform1f(at('uGrain'), spec.grain);
      gl.uniform1f(at('uGrainSize'), spec.grainSize);
      const k = spec.animate ? Math.floor(gsap.ticker.time * 24) : 0;
      gl.uniform2f(at('uSeed'), ((k + index * 7) * 37) % 1000, ((k + index * 7) * 91) % 1000);
      gl.uniform1f(at('uFrost'), spec.frost);
      gl.uniform1f(at('uRim'), spec.rim);
      if (index > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(left, bottom, right - left, top - bottom);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
    });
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
  const applyDarken = () => {
    if (!overlayEl) return;
    const rgba = (hex, alpha) => {
      const [r, g, b] = hexColor(hex || '#000000').map((v) => Math.round(v * 255));
      return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, Number(alpha)))})`;
    };
    const fill = DARKEN_FILLS.includes(params.bgDarkenFill) ? params.bgDarkenFill : 'solid';
    if (fill === 'solid') {
      overlayEl.style.backgroundImage = '';
      overlayEl.style.backgroundColor = params.bgDarkenColor || '';
    } else {
      const stops = `${rgba(params.bgDarkenColor, params.bgDarkenAlpha1)} ${Number(params.bgDarkenStart) || 0}%, `
        + `${rgba(params.bgDarkenColor2, params.bgDarkenAlpha2)} ${Number(params.bgDarkenEnd) || 0}%`;
      overlayEl.style.backgroundColor = 'transparent';
      overlayEl.style.backgroundImage = fill === 'linear gradient'
        ? `linear-gradient(${Number(params.bgDarkenAngle) || 0}deg, ${stops})`
        : `radial-gradient(${DARKEN_SIZES.includes(params.bgDarkenSize) ? params.bgDarkenSize : 'farthest-corner'} at ${Number(params.bgDarkenX) || 0}% ${Number(params.bgDarkenY) || 0}%, ${stops})`;
    }
    overlayEl.style.opacity = Number.isFinite(Number(params.bgDarkenOpacity)) ? String(params.bgDarkenOpacity) : '';
    overlayEl.style.mixBlendMode = DARKEN_BLENDS.includes(params.bgDarkenBlend) ? params.bgDarkenBlend : 'darken';
  };
  applyDarken();
  const darkenLevel = () => {
    if (!overlayEl) return [0, 0];
    const style = getComputedStyle(overlayEl);
    // Layers drawn 'above the darken overlay' undo a flat darken only; with a gradient or another
    // blend they are simply under it like everything else.
    if (style.mixBlendMode !== 'darken' || style.display === 'none' || style.backgroundImage !== 'none') return [0, 0];
    const rgb = (style.backgroundColor.match(/[\d.]+/g) || []).map(Number);
    if (rgb.length < 3) return [0, 0];
    const alpha = rgb.length > 3 ? rgb[3] : 1;
    return [Math.max(rgb[0], rgb[1], rgb[2]) / 255, Number(style.opacity) * alpha];
  };

  // A light layer's strength: off, or its opacity times its drive ('always' still counts under
  // reduced motion, as for the glass color).
  const layerLevel = (id) => {
    if (params[`${id}On`] !== true) return 0;
    const amount = Math.max(0, Math.min(1, Number(params[`${id}Amount`]) || 0));
    if (reducedMotion) return String(params[`${id}Drive`]).includes('always') ? amount : 0;
    return amount * levelOf(params[`${id}Drive`], id);
  };

  const maskSource = () => Math.max(0, MASK_SOURCES.indexOf(params.maskSource));
  const matteLevels = () => {
    const black = Math.max(0, Math.min(0.9, Number(params.matteBlack) || 0));
    return [black, Math.max(black + 0.01, Math.min(1, Number(params.matteWhite) || 1))];
  };

  // A mask list as the shader's two vec4s (VISOR_MASKS order, 1 or 0).
  const maskFlags = (list) => {
    const names = cleanList(list);
    return VISOR_MASKS.map(({ value }) => (names.includes(value) ? 1 : 0));
  };

  const hexColor = (hex) => {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(String(hex).trim());
    return match ? match.slice(1).map((part) => parseInt(part, 16) / 255) : [1, 1, 1];
  };

  // The masks something on screen uses right now: the glass color's, every visible light
  // layer's, and the one the tuning view shows.
  // The view in use: the panel's mask preview stands in for the composite.
  const viewIndex = () => {
    const index = Math.max(0, VISOR_VIEWS.indexOf(params.visorView));
    return maskPreview && index === 0 ? VISOR_VIEWS.indexOf('masks over picture') : index;
  };
  const MASK_VIEWS = { 3: ['face'], 5: ['glass'], 6: ['display'], 7: ['rim'], 8: ['inner'], 9: ['outer'], 10: ['cast'], 11: ['outside'], 12: DERIVED_MASKS, 13: ['display'] };
  const masksInUse = () => {
    const used = new Set(MASK_VIEWS[viewIndex()] || []);
    if (revealLevel() > 0) cleanList(params.glassMask).forEach((name) => used.add(name));
    VISOR_LAYERS.forEach(({ id }) => {
      if (layerLevel(id) > 0) cleanList(params[`${id}Mask`]).forEach((name) => used.add(name));
    });
    FX_MASKED.forEach((effect) => {
      if (strength(effect) > 0) cleanList(params[`${effect}Mask`]).forEach((name) => used.add(name));
    });
    return used;
  };

  // The field's three blurs, in field texels, from the mask settings (lengths are % of the hero's
  // height). Near is just wide enough for the inset and rim (at least a texel), far covers the
  // longest reach, and the cast's blur is at least a 16th of its length so its 16 looks join up.
  const fieldSigmas = (coverY) => {
    const perPct = (field.height * coverY) / 100;
    const p = (key) => Math.max(0, Number(params[key]) || 0);
    const shapeNeed = params.glassShapeOn === true
      ? Math.abs(Number(params.glassInset) || 0) + p('glassFeather') / 2 + p('glassNoise') + p('glassBlocks') : 0;
    const nearNeed = Math.max(p('maskInset') + p('maskInsetSoft') / 2,
      Math.abs(Number(params.maskRimOffset) || 0) + p('maskRimWidth') / 2 + p('maskRimSoft'), shapeNeed);
    const nearPct = Math.min(1.5, Math.max(0.3, nearNeed / 2));
    // A lens shaped like the face or glass needs its falloff's depth (the face's single blur tops
    // out at 2.5%, about 7% deep).
    const lensNeed = (shape) => (lensMaskShape() === shape ? p('lensFalloff') : 0);
    const faceNeed = Math.max(Math.abs(Number(params.faceInset) || 0) + p('faceFeather') / 2 + p('faceNoise') + p('faceBlocks'),
      lensNeed(LENS_MASK_SHAPES.face) * 0.8);
    const reach = Math.max(nearNeed, p('maskInnerReach'), p('maskOuterReach'), p('maskOutsideGap') + p('maskOutsideSoft') / 2,
      lensNeed(LENS_MASK_SHAPES.glass));
    const texels = (pct) => Math.max(1, pct * perPct);
    const near = texels(nearPct);
    return {
      near,
      far: Math.max(near * 1.5, texels(reach / 2.5)),
      cast: texels(Math.max(p('maskCastSpread'), p('maskCastLength') / 16)),
      face: texels(Math.min(2.5, Math.max(0.3, faceNeed / 2))),
      perPct,
    };
  };

  // Remakes the field from the current frame when the frame or the blurs have changed. Leaves the
  // main program in use and the screen (or nothing) bound; the caller binds its own target after.
  const updateField = (sigma) => {
    const mattes = stackPane(video, 1);
    const width = Math.max(8, Math.round(mattes.width * FIELD_SCALE));
    const height = Math.max(8, Math.round(mattes.height * FIELD_SCALE));
    sizeField(width, height);
    const key = `${latest}|${maskSource()}|${matteLevels().join(',')}|${sigma.near.toFixed(3)}|${sigma.far.toFixed(3)}|${sigma.cast.toFixed(3)}|${sigma.face.toFixed(3)}`;
    if (key === field.key) return;
    field.key = key;

    gl.viewport(0, 0, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, field.a.buffer);
    gl.useProgram(field.extract);
    gl.uniform1i(field.extractAt.uVideo, 0);
    gl.uniform2f(field.extractAt.uTexel, 1 / width, 1 / height);
    gl.uniform1f(field.extractAt.uPaneEdge, 1 / Math.max(video.videoHeight, 1));
    gl.uniform2f(field.extractAt.uLevels, ...matteLevels());
    gl.uniform1f(field.extractAt.uSource, maskSource());
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frames[latest]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const reach = 3 * Math.max(sigma.near, sigma.far, sigma.cast, sigma.face);
    gl.useProgram(field.blur);
    gl.uniform1i(field.blurAt.uSource, 0);
    gl.uniform4f(field.blurAt.uSigma, sigma.near, sigma.far, sigma.cast, sigma.face);
    gl.uniform1f(field.blurAt.uReach, reach);
    gl.uniform1f(field.blurAt.uStep, Math.max(1, reach / FIELD_TAPS));
    [[field.a, field.b, [1 / width, 0]], [field.b, field.a, [0, 1 / height]]].forEach(([from, to, dir]) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform2f(field.blurAt.uDir, dir[0], dir[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
  };

  const visorUniforms = (cover) => {
    // Masks first: they may remake the field, which uses its own programs and targets.
    const used = frameStacked && field ? masksInUse() : new Set();
    // A reshaped glass is rebuilt from the field, so any mask in use needs it then.
    const fieldOn = [...used].some((name) => DERIVED_MASKS.includes(name)) || (params.glassShapeOn === true && used.size > 0)
      || (params.faceShapeOn === true && used.has('face')) || lensMaskShape() > 0;
    if (fieldOn) {
      const sigma = fieldSigmas(cover[1]);
      updateField(sigma);
      gl.uniform3f(uniform.uFieldSigma, sigma.near, sigma.far, sigma.cast);
      gl.uniform1f(uniform.uFaceSigma, sigma.face);
      gl.uniform1f(uniform.uFieldToPct, 1 / sigma.perPct);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, field.a.texture);
      gl.activeTexture(gl.TEXTURE0); // so later bindings never replace the field's
    }
    gl.uniform1f(uniform.uFieldOn, fieldOn ? 1 : 0);
    gl.uniform2f(uniform.uPctToField, (canvas.height * cover[0]) / (canvas.width * 100), cover[1] / 100);
    const n = (key) => Number(params[key]) || 0;
    gl.uniform4f(uniform.uMaskA, n('maskInset'), n('maskInsetSoft'), n('maskRimOffset'), Math.max(0, n('maskRimWidth')));
    gl.uniform4f(uniform.uMaskB, n('maskRimSoft'), n('maskInnerReach'), Math.max(0.05, n('maskInnerCurve')), n('maskOuterReach'));
    gl.uniform4f(uniform.uMaskC, Math.max(0.05, n('maskOuterCurve')), n('maskOutsideGap'), n('maskOutsideSoft'),
      params.maskCastSkipGlass === true ? 1 : 0);
    gl.uniform4f(uniform.uMaskCast, Math.max(0, n('maskCastLength')), (n('maskCastAngle') * Math.PI) / 180,
      Math.max(0.05, n('maskCastCurve')), used.has('cast') && n('maskCastLength') > 0 ? 1 : 0);

    gl.uniform4f(uniform.uGlassShape, params.glassShapeOn === true ? 1 : 0, n('glassInset'), Math.max(0, n('glassFeather')),
      Math.max(0, n('glassNoise')) * glassNoiseLevel());
    const block = Math.max(0, n('glassBlocks')) / 100;
    gl.uniform4f(uniform.uGlassNoise, Math.max(0.1, n('glassNoiseSize')), n('glassNoiseSpeed'),
      params.glassShapeOn === true && block > 0 ? (block * canvas.height) / canvas.width : 0, block);
    gl.uniform4f(uniform.uFaceShape, params.faceShapeOn === true ? 1 : 0, n('faceInset'), Math.max(0, n('faceFeather')),
      Math.max(0, n('faceNoise')) * faceNoiseLevel());
    const faceBlock = Math.max(0, n('faceBlocks')) / 100;
    gl.uniform4f(uniform.uFaceNoise, Math.max(0.1, n('faceNoiseSize')), n('faceNoiseSpeed'),
      params.faceShapeOn === true && faceBlock > 0 ? (faceBlock * canvas.height) / canvas.width : 0, faceBlock);
    gl.uniform1f(uniform.uRimBand, params.maskRimMode === 'band' ? 1 : 0);
    const fxFlags = FX_MASKED.map((effect) => maskFlags(params[`${effect}Mask`]));
    gl.uniform4f(uniform.uFxAll, ...FX_MASKED.map((effect) => (cleanList(params[`${effect}Mask`]).length ? 0 : 1)));
    gl.uniform4fv(uniform.uFxMaskA, fxFlags.flatMap((flags) => flags.slice(0, 4)));
    gl.uniform4fv(uniform.uFxMaskB, fxFlags.flatMap((flags) => flags.slice(4, 8)));
    gl.uniform2f(uniform.uMatteLevels, ...matteLevels());
    gl.uniform1f(uniform.uMaskSource, maskSource());
    const glassFlags = maskFlags(params.glassMask);
    gl.uniform4f(uniform.uGlassMaskA, ...glassFlags.slice(0, 4));
    gl.uniform4f(uniform.uGlassMaskB, ...glassFlags.slice(4, 8));
    gl.uniform1f(uniform.uGlassAbove, params.glassAboveDarken === true ? 1 : 0);

    const colors = [];
    const masksA = [];
    const masksB = [];
    const options = [];
    VISOR_LAYERS.forEach(({ id }) => {
      const flags = maskFlags(params[`${id}Mask`]);
      colors.push(...hexColor(params[`${id}Color`]), frameStacked ? layerLevel(id) : 0);
      masksA.push(...flags.slice(0, 4));
      masksB.push(...flags.slice(4, 8));
      options.push(Math.max(0, GLASS_BLENDS.indexOf(params[`${id}Blend`])),
        Math.max(0, Math.min(1, Number(params[`${id}Surface`]) || 0)),
        params[`${id}Subject`] === true ? 1 : 0, params[`${id}AboveDarken`] === true ? 1 : 0);
    });
    gl.uniform4fv(uniform.uLayerColor, colors);
    gl.uniform4fv(uniform.uLayerMaskA, masksA);
    gl.uniform4fv(uniform.uLayerMaskB, masksB);
    gl.uniform4fv(uniform.uLayerOpt, options);

    gl.uniform1f(uniform.uStack, frameStacked ? 1 : 0);
    gl.uniform1f(uniform.uPaneEdge, 1 / Math.max(video.videoHeight, 1));
    gl.uniform4f(uniform.uGrade, Number(params.gradeBlack), Number(params.gradeWhite), Number(params.gradeGamma),
      Number(params.gradeOut));
    gl.uniform1f(uniform.uBackdrop, Number(params.backdrop));
    gl.uniform4f(uniform.uBg, params.bgOn === false ? 0 : 1, Math.max(0, Number(params.bgContrast) || 0),
      Number(params.bgPivot) || 0, Math.min(1, Math.max(0, Number(params.bgColor) || 0)));
    const bgTint = hexColor(params.bgTint || '#000000');
    gl.uniform4f(uniform.uBgTint, bgTint[0], bgTint[1], bgTint[2], Math.min(1, Math.max(0, Number(params.bgTintAmount) || 0)));
    gl.uniform1f(uniform.uReveal, Math.max(0, Math.min(1, Number(params.revealAmount))) * revealLevel());
    gl.uniform1f(uniform.uRevealSat, Math.max(0, Number(params.revealSaturation)));
    gl.uniform1f(uniform.uVisorView, viewIndex());
    gl.uniform1f(uniform.uRevealMode, Math.max(0, REVEAL_MODES.indexOf(params.revealMode)));
    gl.uniform3f(uniform.uGlassGrade, 2 ** Number(params.glassExposure), Math.max(0, Number(params.glassContrast)), 0);
    gl.uniform1f(uniform.uGlassBlend, Math.max(0, GLASS_BLENDS.indexOf(params.glassBlend)));
    const reaching = String(params.glassEffects).split(',').map((name) => name.trim());
    const use = GLASS_EFFECTS.map(({ value }) => (reaching.includes(value) ? 1 : 0));
    gl.uniform4f(uniform.uGlassUse, ...use);
    gl.uniform1f(uniform.uGlassOwn, use.includes(0) ? 1 : 0);
    // Every layer knows whether it sits above the page's darken overlay or under it, so the
    // overlay is always passed in (the shader undoes it once, at the end).
    const darken = darkenLevel();
    gl.uniform2f(uniform.uDarken, darken[0], darken[1]);
  };

  const draw = () => {
    if (!video.videoWidth || !canvas.width) return;
    const specs = lens ? lensSpecs() : [];
    const withFocus = focusActive();
    const withLens = specs.length > 0 || withFocus;
    gl.useProgram(program);
    // The picture's size: in the stacked file, one pane.
    const pane = frameStacked ? stackPane(video, 0) : { width: video.videoWidth, height: video.videoHeight };
    const paneWidth = pane.width;
    const paneHeight = pane.height;
    const { cover } = heroFit(canvas, paneWidth, paneHeight);
    // Sides: cut every hero layer (CSS clip on the container's canvases and video) to the picture.
    const cut = params.heroSides !== 'extend' && (cover[0] > 1.0005 || cover[1] > 1.0005);
    const clip = cut ? `inset(${((canvas.clientHeight * (1 - 1 / cover[1])) / 2).toFixed(1)}px ${((canvas.clientWidth * (1 - 1 / cover[0])) / 2).toFixed(1)}px)` : 'none';
    if (container.style.getPropertyValue('--hero-clip') !== clip) container.style.setProperty('--hero-clip', clip);
    gl.uniform2f(uniform.uCover, cover[0], cover[1]);
    visorUniforms(cover); // before binding the lens's target: it may draw the mask field
    pixUniforms();
    trailUniforms();
    relightUniforms();
    gl.uniform1f(uniform.uLensMask, specs.length ? lensMaskShape() : 0);
    if (withLens) {
      sizeTarget(lens.scene, canvas.width, canvas.height);
      sizeTarget(lens.blurH, canvas.width, canvas.height);
      if (withFocus && specs.length) sizeTarget(lens.post, canvas.width, canvas.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, lens.scene.buffer);
    }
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
    if (specs.length) drawLens(specs, withFocus ? lens.post.buffer : null);
    if (withFocus) drawFocus(specs.length ? lens.post : lens.scene);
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
    updatePixels(dt);
    steerLight();
    steerFocus(dt);
    if (ready() && (dirty || video.currentTime !== uploadedTime)) {
      upload();
      return;
    }
    if (!hasFrame || lost || !visible || params.webglOn === false) return;
    const tear = tearUniforms();
    // A moving glass edge (its noise animates, or its drive changes it) redraws every tick too.
    const edgeMoving = frameStacked && ((glassNoiseLevel() > 0.001
      && (Number(params.glassNoiseSpeed) !== 0 || params.glassNoiseDrive !== 'always'))
      || (faceNoiseLevel() > 0.001 && (Number(params.faceNoiseSpeed) !== 0 || params.faceNoiseDrive !== 'always')));
    const effectOn = edgeMoving || focusActive() || (trailActive() && trail.live()) || pix.active || (frameStacked && strength('relight') > 0 && (lightMoving() || presenceMoving())) || rgbUniforms().amount > 0.05 || rollPos !== 0 || splitVisible() || interlaceVisible() || lensActive()
      || (tear.shift > 0 && (tear.shift * canvas.width > 0.05 || tear.band > 0.001 || tear.cursor > 0.001));
    // A driven color reveal or light layer fades in and out, so redraw while it changes.
    const reveal = frameStacked ? VISOR_LAYERS.reduce((sum, { id }) => sum + layerLevel(id), revealLevel()) : 0;
    const revealChanged = Math.abs(reveal - lastReveal) > 0.001;
    lastReveal = reveal;
    if (effectOn || effectWasOn || revealChanged || drawWanted) draw();
    drawWanted = false;
    effectWasOn = effectOn;
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    chooseSource();
    show();
  });

  refresh = () => {
    applyDarken();
    if (params.webglOn !== false) dirty = true;
    chooseSource();
    show();
  };
  return true;
}
