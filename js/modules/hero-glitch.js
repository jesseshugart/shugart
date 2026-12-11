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
 * names from EFFECTS) fades those effects out as the playhead nears its frame, fully off on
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
import { observeHero } from '../core/hero-visibility.js';
import { heroPixelRatio, onRenderScale, setRenderScale } from '../core/render-scale.js';
import { site, onSitePause } from '../core/site.js';
import { trail } from './fluid-cursor.js';
import { gsap, reducedMotion } from '../core/setup.js';
import { move, FPS, parseTimecode, sequence, SEQUENCES, previewMotion, steerTouch, heroReturn, heroTitleMotion, sequenceTime, scrollClock, heroTurn } from './hero-video.js';
import { POSES, params as gaze } from './hero-gaze.js';

/* What can set an effect's strength. 'start frame' and 'end frame' follow the playhead's
   current move (see `move` in hero-video.js): start is full as the head sets off and fades over
   the first `edgeFrames` frames of travel; end fades in over the last `edgeFrames` and peaks on
   arrival. Both fade away once the head comes to rest.
   A `<group>Drive` setting can name several, comma-separated ('head speed, end frame'); the
   effect then runs at the strongest of them, so any one can bring it in. None leaves it off. */
export const DRIVES =['always', 'head speed', 'cursor', 'menu rewind', 'awaken', 'scroll', 'start frame', 'end frame', 'face touch'];

/* Face touch (Jesse: the ASCII and other effects answering the touch on her face): how strongly
   the cursor presses on the painted rig masks right now, 0 to 1, the mask's value under it (its
   white), eased. A drive ('face touch') for any effect, and read by ascii-layer.js's Face touch
   settings. */
export const faceTouchSignal = { level: 0, raw: 0 };

/* Every effect, by its settings prefix (`<value>On`, `<value>Drive`) and panel name, in stacking
   order. A pose's "No glitch" list in hero-gaze.js names the ones to fade out near it. */
/* The visor reflection as drawn, for the panel's on-screen handle: `follow` its offset down the
   pane from following the title (pane heights), `aspect` the text's width over height, `cover`
   the picture's cover fit [x, y] and `pane` the pane's width over height. */
export const reflectView = { follow: 0, aspect: 4, cover: [1, 1], pane: 16 / 9 };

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
  { value: 'display', label: 'Visor display' },
  { value: 'reflect', label: 'Visor reflection' }, // the title mirrored on the curved glass (end of the visor stage)
  { value: 'distort', label: 'Visor distortion' }, // bends everything inside the glass (before the visor stage)
  { value: 'mesh', label: 'Face mesh' }, // faint grid lines on her face around the cursor, bent by the depth (after the visor stage)
  { value: 'parallax', label: 'Depth parallax' }, // the scene shifted by depth as the cursor moves (first, before every other stage) // the glass as a screen of vertical streams (visor stage)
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
/* Touch: where it works. 'held frame' fades it out as the video moves off frame 1. */
export const TOUCH_WHERE = ['face rig areas', 'everywhere', 'held frame'];
/* Her skin outside the visor on the held frame (frame 1), white where skin, the same framing
   as one pane of the stacked file (any size; it is stretched to the pane). Optional. */
/* Helmet reveal: a still of the back of her helmet in color, cut out at the held first frame's
   framing (2400 x 1080, transparent elsewhere; source references/helmet-reveal.png). Its own item:
   a soft round mask trails the cursor and uncovers it wherever it passes. */
export const HELMET_REVEAL_FILE = './assets/video/gaze-final/helmet-reveal.webp';
export const HELMET_WHERE = ['held frame', 'every frame'];
export const TOUCH_SKIN_FILE = './assets/video/gaze-final/skin-held-frame.png';
/* Face rig on the held frame: parts of her face that answer the cursor's nearness. Each is a
   soft zone pinned to the held first frame (x, y: 0 to 1 across and down the picture; size and
   reach in picture heights) that moves one of RIG_MOVES ways: along its direction (angle, degrees,
   0 right, 90 up), pushed away from the cursor, or flaring out from its centre (amount a share of
   its size). Lips can hinge at the mouth corner (rigCornerX, rigCornerY), so it stays put. */
export const RIG_PARTS = [
  { id: 'rigNose', label: 'Nose', file: 'nose' }, // tip and wing as one piece around the nostril (the nostril itself never moves: it loses its shape)
  { id: 'rigUpperLip', label: 'Upper lip', file: 'upper-lip' },
  { id: 'rigLowerLip', label: 'Lower lip', file: 'lower-lip' },
  { id: 'rigCheek', label: 'Cheek', file: 'cheek' },
  { id: 'rigJaw', label: 'Jaw', file: 'jaw' }, // the chin and the underside of the jaw
  // Not a moving part (its On stays off): Jesse's mask of her mouth that the visor's lights keep
  // off (<id>Avoid lists), from references/light-cast-maskout.png, tracked like the others.
  { id: 'rigLightBlock', label: 'Mouth (light block)', file: 'light-block' },
];
/* A part's own area, cut out of the held frame: RIG_MASK_DIR/<file>.png, the frame's size, the
   part opaque and everything else transparent. Used in place of the ellipse when present (and
   its part's UseMask is on); its centre then comes from the mask. Up to eight parts (RIG_MASK_SLOTS). */
const RIG_MASK_SLOTS = 8;
const RIG_MASK_H = 540; // each mask's height in the packed texture (two halves of four channels)
export const RIG_MASK_DIR = './assets/video/gaze-final/rig/';
/* For the panel's on-screen rig tool: how the picture sits in the canvas (cover, the pane's
   aspect) and which parts use a mask, with each mask's centre (0 to 1 across and down). */
export const rigView = { cover: [1, 1], aspect: 1600 / 720, masked: [], centres: {} };
export const RIG_MOVES = ['along its direction', 'away from the cursor', 'flare'];
/* What makes the parts move: touch (the cursor inside a part's area carries it along its path as
   it moves, and it springs back when the cursor stops or leaves), or nearness (the closer the
   cursor, the further it moves). */
export const RIG_RESPONDS = ['touch', 'grab', 'nearness'];
/* Face mesh: when it shows (on her face either way). */
export const MESH_WHERE = ['menu breathe', 'on her face'];
/* Face mesh: what it is confined to: the face rig's painted masks (cheek, lips, nose, jaw; the
   parts that are on), or the whole face area from the jaw into her eyes. */
export const MESH_AREAS = ['painted masks', 'face area'];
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
   than heroMaxHeight() css px. Past that (a wide window) the picture stops growing; the space
   beside it shows the footage's edge carried outward (every read clamps to its pane's edge), so
   the backdrop's color extends. canvas: the layer's canvas (its pixel size and css height);
   paneWidth, paneHeight: the picture in the video's pixels. Returns { scale, cover }: device px
   per video px, and the share of the pane the canvas spans across and down (over 1 past it). */
// From --hero-cap in hero.css (the one place to change it), in css px. It follows the window's
// size (2026-12-08), so it is measured from a hidden probe, again after every resize.
let heroCap = 0;
export function heroMaxHeight() {
  if (!heroCap) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:var(--hero-cap)';
    document.body.append(probe);
    heroCap = probe.getBoundingClientRect().height || 1080;
    probe.remove();
  }
  return heroCap;
}
window.addEventListener('resize', () => { heroCap = 0; });
/* What shows past the picture once it stops growing: the page (every hero layer is cut to the
   picture) or the backdrop's edge extended. */
export const HERO_SIDES = ['page', 'extend'];
export function heroFit(canvas, paneWidth, paneHeight) {
  const width = canvas.width;
  const height = canvas.height;
  const cssHeight = canvas.clientHeight || height;
  const cap = (heroMaxHeight() * (height / cssHeight)) / Math.max(paneHeight, 1);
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
// STACK_VERSION goes on the address so browsers fetch a rebuilt file of the same name instead of
// a cached one; raise it whenever the file is rebuilt (7: slopes baked from unclipped depth;
// 8: re-encoded for size, a keyframe every 6 frames at CRF 23, 9 MB from 41; v7 kept beside it).
const STACK_VERSION = 8;
const STACK_SRC = `./assets/video/gaze-final/${STACK_FILE}?v=${STACK_VERSION}`;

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
  // Colour through the grade (2026-12-10, Jesse: no black and white during the awaken): 0 black
  // and white, 1 the footage's colour. Key it on the Awaken tab (the timeline crossfades back to
  // this base as the sequence ends). gradeColorTone: 0 the colour at the grade's brightness (hue and
  // saturation only), 1 the footage's own brightness too.
  gradeOn: false, // false: no black and white at all, the footage's own colour and brightness (the Black and white item's checkbox)
  gradeColor: 0,
  gradeColorTone: 0,
  // Background: everything outside her and the visor (not the subject matte, not the glass).
  // Applied after the black and white grade; Backdrop above is its brightness.
  renderScale: 1, // the most device px per css px the hero's canvases draw at (core/render-scale.js): 1 skips a 2x screen's extra pixels, which the footage can't fill; 2 the earlier
  heroSides: 'extend', // one of HERO_SIDES (2026-12-02, Jesse: the backdrop extended to the window's edges)
  bgOn: true,
  bgContrast: 1, // contrast around Pivot (1 unchanged)
  bgPivot: 0.18, // the grey level contrast turns around
  bgColor: 0, // how much of the footage's own color returns on it (0 black and white, 1 its color)
  bgTint: '#4173b4', // a color laid over it (color blend: its hue at the picture's brightness)
  bgTintAmount: 0, // 0 to 1
  // Background gradient (2026-11-29, Jesse: a linear gradient behind her, pushing upward and
  // filling the hero over the scroll): laid over the Background item only (outside her and the
  // glass), so she stays in front of it; under every layer above the picture. Angles as CSS (0
  // toward the top, 90 toward the right), so Color 1 at Start and Color 2 at End, % along the
  // gradient line (past 0 or 100 starts it off the hero, to push it in from an edge). Each colour
  // has its opacity; bgGradBlend (GLASS_BLENDS) lays it on the background; bgGradEase 'smooth'
  // softens the ends; bgGradDither (levels) breaks up banding. All keyframeable on the effects
  // timeline (the Scroll tab puts keys at places on the page). bgGradOpacity 0 leaves it out.
  // Light-up (2026-11-29, Jesse: the intro reveal driven by light, from the black of the logo
  // intro to her lit, instead of the preloader panel sliding away): how much light reaches each
  // part of the picture, 0 black to 1 as it is, all keyframeable (the Awaken tab of the effects
  // timeline holds the reveal). lightExposure everything; lightBackground outside her and the
  // glass (with its gradient, so the gradient can come up first); lightSubject her figure;
  // lightGlass the visor. lightOverlays dims the overlay canvases (ASCII on her face, bitmap,
  // glitch field, sweeps, grain), all but the background ASCII (ascii-backdrop.js, its own
  // opacity), so nothing shows before its light. Stacked file only (it uses the mattes).
  lightOn: true,
  lightExposure: 1,
  lightBackground: 1,
  lightSubject: 1,
  lightGlass: 1,
  lightOverlays: 1,
  bgGradOpacity: 0,
  bgGradColor1: '#0b0b0bb5',
  bgGradAlpha1: 1,
  bgGradColor2: '#ffffff',
  bgGradAlpha2: 0,
  bgGradAngle: 0,
  bgGradStart: -100,
  bgGradEnd: 0,
  bgGradBlend: 'screen',
  bgGradEase: 'linear',
  bgGradDither: 1,
  // Replace background (2026-12-07, Jesse: a true background behind her, as amaterasu.ai draws its
  // figure over a WebGL scene; the footage's own backdrop, a light grey glow graded down into a few
  // dark levels, showed as rings): her and the glass are cut out by the mattes (Matte from / to
  // tighten the cut) and laid over a background drawn here at full precision and dithered: a base
  // color with a soft glow (centre, size in hero heights, falloff). Edge clean takes the old
  // backdrop's grey back out of her edge pixels (it is read from a ring of points just outside her,
  // Edge reach % of the hero's height away), so she doesn't carry a light halo onto a dark ground.
  // The Background item's contrast, tint and gradient, the light-up and the darken overlay still
  // apply on top. Stacked file only. Colors as they come out of the canvas, under the darken overlay.
  bgReplaceOn: false,
  bgReplaceColor: '#161616', // the base
  bgReplaceGlow: '#2c2c2c', // the glow's color at its centre
  bgReplaceGlowAmount: 1, // 0 no glow
  bgReplaceGlowX: 15, // the glow's centre, % across the hero
  bgReplaceGlowY: 10, // and % down
  bgReplaceGlowSize: 1.4, // its radius, hero heights
  bgReplaceGlowFalloff: 1.6, // over 1 holds the centre longer, under 1 spreads it
  bgReplaceDither: 1, // levels of dither on the background (0 off)
  bgReplaceMatteFrom: 0.05, // the mattes' Levels for the cut: under this is background
  bgReplaceMatteTo: 0.95, // over this is all her
  bgReplaceEdgeClean: 1, // 0 to 1: how much of the old backdrop is taken out of her edges
  bgReplaceEdgeReach: 3, // how far out the old backdrop is read, % of the hero's height
  outDither: 1, // levels of dither on the hero's whole output (0 off): hides banding anywhere in the picture
  bgDarkenColor: '#0c0c0c00', // the page's darken overlay over the whole hero (.overlay.intro-video): its color
  bgDarkenOpacity: 0.2, // and opacity (of the whole layer)
  bgDarkenBlend: 'soft-light', // one of DARKEN_BLENDS
  bgDarkenFill: 'solid', // one of DARKEN_FILLS; a gradient runs from Color to Color 2
  bgDarkenColor2: '#0c0c0c00', // the gradient's second color
  bgDarkenAlpha1: 0, // the first color's own opacity, 0 to 1 (gradients)
  bgDarkenAlpha2: 0, // the second color's own opacity
  bgDarkenStart: 0, // where the first color ends, % along the gradient
  bgDarkenEnd: 100, // where the second color begins
  bgDarkenAngle: 180, // linear: degrees, 0 toward the top, 90 toward the right, 180 toward the bottom
  bgDarkenX: 50, // radial: centre, % across
  bgDarkenY: 50, // radial: centre, % down
  bgDarkenSize: 'farthest-corner', // radial: one of DARKEN_SIZES
  backdrop: 0.98, // brightness of everything outside the subject matte, against the graded value (1 unchanged)
  visorView: 'composite', // one of VISOR_VIEWS; the others are for tuning
  revealOn: false, // the footage's own color returns on the glass (the visor matte)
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
  outShadeBlend: 'multiply', outShadeSurface: 0.47, outShadeSubject: true, outShadeAboveDarken: true, outShadeDrive: 'always', outShadeTouch: 0, outShadeAvoid: '', outShadeReach: 0,
  faceLightOn: true, faceLightMask: 'cast', faceLightColor: '#81b0ee', faceLightAmount: 0.44,
  faceLightBlend: 'lighten', faceLightSurface: 0.61, faceLightSubject: true, faceLightAboveDarken: false, faceLightDrive: 'always', faceLightTouch: 0, faceLightAvoid: 'Upper lip, Lower lip, Mouth (light block)', faceLightReach: 0,
  displayLightOn: true, displayLightMask: 'display, cast', displayLightColor: '#7fd4ff', displayLightAmount: 0.65,
  displayLightBlend: 'color', displayLightSurface: 0.27, displayLightSubject: false, displayLightAboveDarken: true, displayLightDrive: 'always', displayLightTouch: 0, displayLightAvoid: 'Upper lip, Lower lip, Mouth (light block)', displayLightReach: 0,
  glowOn: false, glowMask: 'outer', glowColor: '#7fd4ff', glowAmount: 0.5,
  glowBlend: 'add', glowSurface: 0, glowSubject: false, glowAboveDarken: true, glowDrive: 'always', glowTouch: 0, glowAvoid: '', glowReach: 0,
  rimLightOn: false, rimLightMask: 'rim', rimLightColor: '#ffffff', rimLightAmount: 0.6,
  rimLightBlend: 'add', rimLightSurface: 0, rimLightSubject: false, rimLightAboveDarken: true, rimLightDrive: 'always', rimLightTouch: 0, rimLightAvoid: '', rimLightReach: 0,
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
  relightColor: '#ffffff', // its color
  relightAmbient: 1, // how bright her unlit side stays (1 leaves the footage's own lighting)
  relightHeight: 0.47, // the light's height above her, in hero heights
  relightSize: 0.305, // the light's radius, hero heights: 0 a point (hard, splotchy), larger a soft box
  relightRadius: 1.09, // falloff distance, in hero heights
  relightRelief: 0.45, // how deep her depth range is, in hero heights (more: stronger shading)
  relightDetail: 0.38, // fine detail from the picture's brightness (pores, edges, lips)
  relightBaked: true, // the surface from the slopes baked from the float depth (smooth, crisp edges); off works them out from the 8-bit depth
  relightSmooth: 24, // css px the surface is smoothed over: more keeps only the broad forms (the 8-bit way needs about 12)
  relightSpecular: 0.68, // highlight strength
  relightShininess: 73, // highlight tightness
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
  relightTiltBelow: 60, // the most it leans to come from below (cursor low on the page); lower keeps light from below grazing
  relightAimFlip: false, // reverse the aim (cursor high: light from below)
  relightView: 'composite', // one of RELIGHT_VIEWS
  relightMode: 'color mask', // one of RELIGHT_MODES
  relightMaskFrom: 1.57, // light level (light times Intensity) where color starts to show
  relightMaskTo: 2.5, // light level where it is fully shown
  relightMaskExposure: 0, // the revealed color's exposure, stops
  relightMaskSaturation: 1, // its saturation
  relightMaskAbove: true, // shown at full strength over the page's darken overlay
  // Visor reflection (2026-11-29, Jesse; an experiment): the title (SHUGART, in its red) reflected on
  // the visor as she faces the camera: drawn into a texture (the title's own font), mirrored like a
  // real reflection, bent over the curved glass (convex: squeezed toward its edge, and arced),
  // brighter toward the rim, blended onto the glass only. Placed on the picture (moves with her
  // and the parallax), shown over a frame range around her facing pose.
  reflectOn: false,
  reflectDrive: 'always',
  reflectText: '', // empty: the page's title
  reflectColor: '#bb3838', // the title's red
  reflectMirror: false, // Jesse: reads the right way round (on: backwards, like a true reflection)
  reflectX: 0.482, // its centre across the picture, 0 to 1
  reflectY: 0.352, // and down it, 0 to 1
  reflectSize: 0.605, // its width, a share of the picture's width
  reflectAngle: 2, // degrees
  reflectCurve: 0.39, // convex glass: squeezes the text toward its ends (0 flat)
  reflectArc: -0.15, // bends the line of text into an arc (negative the other way)
  reflectOpacity: 0.7,
  reflectExposure: 0, // stops
  reflectBlend: 'screen', // one of GLASS_BLENDS
  reflectAbove: false, // over the page's darken overlay at full strength
  reflectBlur: 0.5, // softness, px at the texture's 256 px type
  reflectFringe: 0.012, // red and blue split outward and in (share of its width)
  reflectRim: 1.5, // extra strength toward the glass's edge (0 none)
  reflectRimWidth: 5.7, // how far in from the edge that reaches, % of the hero's height
  // Distortion (2026-11-29, Jesse): each part 0 to leave it out. Ripple: moving value noise pushes
  // the text about (reflectWarp, a share of the text's height; Size, cells across its height; Speed).
  // Wave: the line sways up and down along its length (reflectWave, share of its height; Length,
  // waves across its width; Speed). Glitch: rows of the text slide sideways at random
  // (reflectGlitch, share of its width; Rows; Rate, new picks a second; Share of rows moved).
  // Visor bend: moved by the Visor distortion's own move (1 the same, 0 not at all).
  reflectWarp: 0,
  reflectWarpSize: 3,
  reflectWarpSpeed: 0.5,
  reflectWave: 0,
  reflectWaveLength: 1.5,
  reflectWaveSpeed: 1,
  reflectGlitch: 0,
  reflectGlitchRows: 6,
  reflectGlitchRate: 8,
  reflectGlitchShare: 0.3,
  reflectVisorBend: 0,
  // Shape (same day, Jesse: bend, bulge, stretch and the like), in the text's own box (-1 to 1
  // across and down it), each neutral by default: Stretch across and down (1 as is), Skew (slants
  // it, + leans right), Taper (one end taller than the other, + the right end), Bend (curls the
  // whole word around a circle, letters turning with it; + bows up in the middle), Bulge (a lens
  // swelling the text around a centre, negative pinches it in), Twist (swirls it around the same
  // centre, degrees at the centre); Centre across and down (-1 to 1 in its box) and Radius (a share
  // of its width) for bulge and twist.
  // Wrap (Jesse: simulating a reflection off a curved glass visor): the text laid on a cylinder
  // turning away across (reflectWrapX) and down (reflectWrapY), 0 flat to 1 a quarter turn at its
  // ends: even in the middle, crowding toward the edges as the glass turns away.
  // Fresnel reflection and transmission (Jesse): glass reflects little facing the eye and nearly
  // all at a grazing angle, and lets through what it doesn't reflect. The visor's facing angle
  // comes from a dome profile over the glass's distance field (flat across its middle, turning
  // away over reflectFresnelWidth % of the hero's height from its edge); Schlick's
  // F = F0 + (1 - F0)(1 - cos)^power, F0 the reflectance facing on (bare glass 0.04, a coated
  // visor more). Only the text's reflection (Jesse: the Fresnel is specific to the reflected
  // text): its strength is F times reflectFresnelGain, and under its letters what's behind the
  // glass dims by F times reflectTransmit (transmission, 1 - F); nothing changes off the letters.
  // reflectFresnelView shows F in grey inside the letters. Replaces the rim boost while on.
  reflectFresnelOn: false,
  reflectF0: 0.2,
  reflectFresnelPower: 5,
  reflectFresnelWidth: 8,
  reflectFresnelGain: 1,
  reflectTransmit: 0.6,
  reflectFresnelView: false,
  // Frames (Jesse: the Fresnel profile assumes the visor faces the camera): active from
  // reflectFresnelFrom to reflectFresnelTo, easing in and out over reflectFresnelFade frames
  // either side (0 switches at once). Outside the range the rim boost applies again.
  reflectFresnelFrom: 255,
  reflectFresnelTo: 309,
  reflectFresnelFade: 10,
  reflectWrapX: 0,
  reflectWrapY: 0,
  reflectStretchX: 1,
  reflectStretchY: 1,
  reflectSkew: 0,
  reflectTaper: 0,
  reflectBend: 0,
  reflectBulge: 0,
  reflectTwist: 0,
  reflectFormX: 0,
  reflectFormY: 0,
  reflectFormRadius: 0.5,
  // When it starts (2026-11-29, Jesse: it appeared late, or not at all on the way up, because the
  // frame trails the scroll and the way up never reaches the From frame): 'scroll position' shows
  // it from reflectFromScroll screen heights past the hold's start (the Scroll tab's units), both
  // ways, faded over reflectFadeScroll; 'frame' uses reflectFrom (and reflectUntil). With
  // reflectDuringTurn it also shows throughout her turn on the way back up.
  reflectStart: 'scroll position',
  reflectFromScroll: 0.85,
  reflectFadeScroll: 0.05,
  reflectDuringTurn: true,
  // Start and stop frames (Jesse): whatever Starts by says, the reflection shows only on frames
  // reflectStartFrame to reflectStopFrame (the turn on the way up included), easing in and out over
  // reflectFrameFade frames (0 switches at once). The defaults cover the whole clip.
  reflectStartFrame: 0,
  reflectStopFrame: 309,
  reflectFrameFade: 0,
  reflectFrom: 298, // shown from this frame
  reflectTo: 309, // to this frame (with reflectUntil 'the To frame')
  // Until (Jesse: the experience is at the end of the scroll, not the end of the video): 'off
  // screen' keeps it from reflectFrom on, through the parallax, until the hero leaves the screen
  // (still only while scrolling up, see reflectWhen); 'the To frame' ends it at reflectTo.
  reflectUntil: 'off screen',
  reflectFade: 0, // fading in and out over this many frames either side
  // Following the title (Jesse: the title's parallax movement emulated in the reflection): the
  // reflection moves up and down with the name's movement against the picture, times this
  // (1 the same distance on screen, under 1 less, as a curved mirror shrinks motion; negative the
  // other way; 0 still).
  reflectFollow: 0.5,
  // When (Jesse): 'scrolling up' shows it only while the page last scrolled up (any amount; it
  // goes once the page scrolls down), easing in and out over reflectSwitch seconds; 'always'.
  reflectWhen: 'always', // Jesse: persistent, both ways (was 'scrolling up')
  reflectSwitch: 0.4,
  helmetOn: false, // Helmet reveal: the helmet still (HELMET_REVEAL_FILE) uncovered by a soft round mask that trails the cursor
  helmetAmount: 1, // its opacity in the mask's centre
  helmetRadius: 0.14, // the mask's radius, hero heights
  helmetFeather: 0.6, // the soft edge, a share of the radius (1 soft from the centre)
  helmetLag: 0.25, // seconds the mask takes to catch up with the cursor
  helmetFadeIn: 0.3, // seconds it takes to appear when the cursor comes in
  helmetFadeOut: 0.8, // seconds it takes to fade when the cursor leaves the window or goes over a panel
  helmetExposure: 0, // its exposure, stops
  helmetBlend: 'normal', // how it combines with the picture under it, one of GLASS_BLENDS
  helmetAbove: true, // shown at full strength over the page's darken overlay
  // Visor distortion: everything inside the glass (her face behind it, the glass color, the visor
  // display's lines) bent together, like thick curved glass, a ripple, a soft lens under the
  // cursor and glitchy blocks. Applied after the parallax and touch, before every other stage.
  distortOn: false,
  distortDrive: 'always',
  distortKeepInside: true, // never read from outside the glass, so the visor's edge stays put
  distortRefract: 6, // curved glass: how far the picture is pulled in at the rim, % of the hero's height (negative pushes out)
  distortReach: 2.3, // how far in from the edge the curve reaches, %
  distortMagnify: 0.02, // magnification inside the glass (negative shrinks), around Centre X and Y
  distortX: 0.325, // the magnification's centre, 0 to 1 across the canvas
  distortY: 0, // and down
  distortFringe: 0.35, // color fringing at the rim: red and blue split along the curve, %
  distortRipple: 12.25, // ripple or heat haze: how far the picture wobbles, css px
  distortRippleSize: 155, // the size of its waves, css px
  distortRippleSpeed: 0.4, // how fast it moves
  distortRippleRise: 0.12, // how much it drifts upward, like heat (0 none)
  distortCursor: 0, // cursor lens: positive bulges (magnifies) under the cursor, negative pinches
  distortCursorRadius: 29, // its radius, % of the hero's height
  distortCursorLag: 0.35, // seconds it takes to catch the cursor
  distortDrag: 0.39, // the glass dragged along as the cursor moves, springing back (0 none, 1 full)
  distortSpring: 2.5, // how fast it springs back (cycles a second)
  distortBounce: 0.21, // how much it overshoots (0 none, 0.9 wobbly)
  distortBlocks: 0, // digital block shift: how far blocks slide sideways, css px
  distortBlockW: 339, // a block's width, css px
  distortBlockH: 234, // a block's height, css px
  distortBlockRate: 7.1, // how often the blocks change, a second
  distortBlockShare: 0.29, // share of blocks shifted at a time
  helmetWhere: 'held frame', // one of HELMET_WHERE: only while the first frame is held (it is cut from it), or always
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
  // Touch: the cursor as a fingertip on her skin. A soft dent where it rests (the skin drawn in
  // toward it, its walls shaded from the light's side), and the skin dragged along as it moves,
  // springing back. Only on her skin: the skin mask (TOUCH_SKIN_FILE, her skin outside the visor
  // on the held frame) if present, else her silhouette outside the glass. Stacked file only.
  // Depth parallax: as the cursor moves, the picture shifts by its depth (the stacked file's depth
  // pane, every frame): nearer parts further than far ones, around the focus depth, which stays
  // still. Everything read from the frame moves with it (mattes, depth, the light). Stacked file.
  parallaxOn: true,
  parallaxDrive: 'always',
  parallaxAmount: 0.012, // the furthest shift, in hero heights, at the window's edge
  parallaxFocus: 0.45, // the depth that stays still (0 far to 1 near); nearer moves with the cursor, farther against it
  parallaxVertical: 0.6, // how much the cursor's height moves it, against its sideways position
  parallaxLag: 0.6, // seconds it takes to follow the cursor
  parallaxInVideo: true, // only while the cursor is over the video's box; outside it eases back to the centre (2026-11-30, Jesse)
  parallaxInvert: false, // near parts move away from the cursor instead
  parallaxSteps: 4, // refinements per pixel (more: cleaner edges where depth jumps)
  // Face mesh (an experiment, Jesse: the depth map seen as a faint web where the cursor touches
  // her): very faint white grid lines on her face around the cursor, fading to nothing at its
  // reach, bent by the depth so they follow her forms like a scanner's projected grid, shaded by
  // which way the surface faces, and drawn where the skin is (so a grab stretches them). Confined
  // to the face area (rig/face-area.png, tracked) on frames 0 to rigFrames, else her silhouette.
  meshOn: false,
  meshDrive: 'always',
  meshWhere: 'menu breathe', // one of MESH_WHERE
  meshArea: 'painted masks', // one of MESH_AREAS (Jesse: only where the masks are)
  // Face touch signal (the 'face touch' drive and the ASCII layer's Face touch): the painted mask's
  // value under the cursor, from the parts listed (empty: every part that is on), on frames 0 to
  // rigFrames.
  faceTouchOn: true, // the face touch mode's master switch: off, nothing answers the cursor on her face (skin, steering, cursor look, mesh, dent, the signal)
  faceTouchLightReach: 6, // the lights' touch brightening stays within this far of the visor glass, % of hero height (Jesse: not under the nose onto the lips)
  faceTouchLightSoft: 0.6, // share of that reach over which it fades out
  faceTouchLightAvoid: 'Nose, Upper lip, Lower lip', // rig parts (labels) the brightening never lands on (their painted masks)
  // Light layers kept off rig parts (<id>Avoid lists; Jesse: at the resting pose the face cast
  // poured over her lips). Uses the parts' painted masks, so only on the rig's frames.
  lightReachSoft: 0.4, // light layers with a Reach fade out over this share of it (below the glass)
  lightAvoidBlur: 2.5, // the parts' masks blurred over this, % of hero height, so the light fades across the lip line instead of stopping at it
  lightAvoidEdge: 0.1, // blurred mask values under this still take the light (a little bleed across the lip's contour)
  lightAvoidSoft: 0.6, // how gradually it goes from lit to kept off above that
  lightAvoidFade: 24, // frames after the rig's frames over which it eases out (and in, coming back)
  lightAvoidAmount: 1, // how much is kept off on the part itself (1 none of the light)
  faceTouchParts: 'Nose, Upper lip, Lower lip, Cheek, Jaw', // rig part labels, comma-separated; empty for every part that is on
  faceTouchCurve: 1, // power on the mask's value: over 1 only the most intense areas count
  faceTouchMotion: 0, // 0 a resting cursor counts fully, 1 only a moving one (full at faceTouchSpeed)
  faceTouchSpeed: 0.6, // cursor speed for full strength with Motion, picture heights a second
  faceTouchRise: 0.12, // seconds to rise toward a stronger touch
  faceTouchFall: 0.6, // seconds to fall back
  meshAvoid: 'Nose, Upper lip, Lower lip', // rig parts (labels) the mesh keeps clear of: it fades out before reaching them
  meshAvoidFade: 0.091, // how far before those parts it has faded out, hero heights
  meshOpacity: 0.06, // the lines' strength at the cursor
  meshCell: 0.029, // the grid's spacing, hero heights
  meshWidth: 0.65, // line width, css px
  meshCross: 0.96, // the second direction's lines: 1 a square mesh, 0 horizontal scan lines only
  meshBend: 0.288, // how far the depth shifts the lines (hero heights from far to near): their curve over her forms
  meshSmooth: 19.5, // the depth read over this many css px, so its compression ripples don't wobble the lines
  meshRadius: 0.25, // the reach around the cursor, hero heights
  meshSoft: 0.31, // share of the reach over which they fade out
  meshShade: 0.97, // 0 even; 1 brighter where her surface faces the light (top left), fainter where it turns away
  meshLag: 1.3, // seconds the patch takes to catch up with the cursor
  meshFadeIn: 0.59, // seconds to appear when the cursor comes onto her face
  meshFadeOut: 0.33, // seconds to fade when it leaves
  // Visor display: the glass as a screen of vertical streams, her face forming out of them where
  // it is bright, the whole display trailing her movement (visorDisplay in the shader, the cell
  // pass in displaySource). WebGL 2 and the stacked file only.
  displayOn: true,
  displayDrive: '',
  displayOpacity: 0.64, // how much of the glass the display covers (1 hides her face behind it)
  displayBlend: 'add', // one of GLASS_BLENDS
  displayMask: 'glass', // the VISOR_MASKS it shows through (comma-separated)
  displayAbove: true, // shown at full strength over the page's darken overlay
  displayRotate: 39.5, // degrees the lines turn from vertical (keyframe it to follow her head)
  displayWave: 9, // wave distortion: how far the lines sway sideways, css px (0 straight)
  displayWaveLength: 595, // the length of one wave down a line, css px
  displayWaveSpeed: -0.3, // how fast the waves travel (cycles a second)
  displayWaveDrift: 1.22, // how much the waves differ from line to line (0 all in step)
  displayBulge: -0.25, // curvature: positive convex (the lines bunch toward the glass edge, a dome), negative concave (they spread toward it, a bowl), 0 flat
  displayBulgeX: 0.105, displayBulgeY: 0.563, // the bulge's centre on the picture (0 to 1 across and down; the glass's middle on the held frame)
  displayBulgeReach: 10.7, // how far in from the edge the curve reaches, % of the hero's height
  displayCurveShade: 0.37, // the display dims toward the edge, as a curved surface catching less light (0 none)
  displayInset: 1.7, // the display pulled in from the glass edge, % of the hero's height
  displayInsetSoft: 7.3, // the softness of that edge, %
  displayEdgeBlur: 0.56, // blur of the lines near the edge, 0 to 1
  displayEdgeBlurWidth: 6.5, // how far in from the edge the blur reaches, %
  displayCell: 3.5, // a column's width, css px (the columns are pinned to the screen)
  displayAspect: 4.7, // how far apart the streams' samples are down a column, times the width
  displayLine: 0.45, // a line's width, a share of its column (the rest is the dark gap)
  displayLineSoft: 0.26, // softness of the line's sides, a share of its column
  displayGlow: 1.69, // the soft glow under the lines (the streams blurred across the columns)
  displayBase: 0.95, // the streams' brightness where her face isn't (the field across the glass)
  displayFace: 2.3, // how much her face's brightness brightens the streams
  displayContours: 1.87, // her face's depth contours (rings of equal depth) brightening the streams
  displayContourStep: 0.143, // depth between contour rings (depth runs 0 far to 1 near)
  displayContourWidth: 0.77, // a ring's width, a share of the step
  displaySeeThrough: 1.09, // her graded face showing through between the lines
  displayShimmer: 1.01, // slow drifting brighter patches (the liquid crystal)
  displayShimmerSize: 27, // their size, in columns
  displayShimmerSpeed: 0.26, // how fast they drift and change
  displayDrops: 0.46, // share of runs that are short, near white drops
  displayDensify: 1.89, // how much her face fills the gaps between runs
  displayFaceBlack: 0.98, // levels on her face's brightness
  displayFaceWhite: 0.82,
  displayBlur: 8.2, // the face smeared down the columns, in cells either way
  displaySpeed: 34.5, // stream speed, cells per second (each column between half and all of it)
  displayRun: 0.56, // share of a stream that is lit (long runs, short gaps)
  displayPeriod: 26, // a run plus its gap, in cells
  displayLag: 0.61, // seconds the face signal takes to catch up with her (the display trails her)
  displayRise: 0.23, // seconds to light up (afterglow)
  displayFade: 2.5, // seconds to fade (afterglow)
  displayLow: '#080c72', // the ramp: unlit (the glass between the lines)
  displayMid: '#14c8ff', // half lit
  displayHigh: '#f0fdff', // fully lit
  displayKeep: 1, // the glass's own highlights (chrome reflections) kept on top, 0 to 1
  displayKeepFrom: 0.6, // footage brightness where they start
  // Face rig (see RIG_PARTS): on the held frame only, since its parts are pinned to it.
  rigOn: true,
  // The rig works on frames 0 to rigFrames (the menu's breathe sequence plays them), fading out
  // over 3 frames past it; rigTrackOn moves every part's area with her through those frames, from
  // RIG_MASK_DIR/track.json (tools/rig-track.py).
  rigFrames: 22,
  rigTrackOn: true,
  rigRespond: 'touch', // one of RIG_RESPONDS
  rigTouchGain: 2.5, // touch: how far the cursor's motion carries a part (per picture height a second)
  // Grab (rigRespond 'grab'): over the solid part of a mask the skin under the cursor is taken
  // hold of and pulled along with it, any direction, pooling where the mask is strongest; it lets
  // go smoothly as the cursor slides into the feathered edge, and springs back in place.
  rigCoreFrom: 0.55, rigCoreTo: 0.9, // the mask's value under the cursor where the grab starts, and where it is full
  rigGrabReach: 0.035, // picture heights of cursor travel that stretch a part to its Amount (a soft limit, never past it)
  rigGrabFit: 1.6, // the pull's reach from the size of the hotspot under the cursor, times this (its core plus a share of the feather around it); 0 uses each part's Spread
  rigGrabFitLag: 0.15, // seconds the reach takes to grow or shrink as the cursor passes from one hotspot to another
  rigGrabLeash: 2.5, // the farthest the cursor gets from the hold, in Reaches: past it the hold is dragged along, so a long drag keeps the skin at full stretch
  rigGrabSlip: 0, // per second the hold relaxes toward the cursor even while it is still, letting the skin settle (0: holds as long as the cursor stays)
  rigGrabLock: 0, // 0 the skin follows the cursor any way it goes, 1 only along each part's path
  rigGrabPool: 2, // the mask's value raised to this inside each part: higher keeps the move to the solid core, the taper lagging
  rigGrabDent: true, // the touch dent only works in the core as well
  rigReleaseSpring: 5, // how quickly a part springs back once let go (per second)
  rigReleaseBounce: 0.25, // its overshoot coming back, 0 none
  rigLocal: 0.07, // touch spread for a part without its own (`<part>Spread`); see below
  rigFeather: 0.35, // the falloff at each area's perimeter, a share of its size (inside it, the part moves as one)
  rigGuide: false, // the tuning panel's on-screen shape guide (outlines and handles) while a face item is selected
  rigShow: false, // draw the parts' zones, reach and the mouth corner on screen, for placing them
  rigSpring: 10, // how quickly the parts follow and spring back (per second)
  rigBounce: 0.4, // 0 settles without overshoot, 1 wobbles
  rigCornerX: 0.325, rigCornerY: 0.472, // the mouth corner, where hinged lips stay put
  rigNoseOn: true, rigNoseX: 0.298, rigNoseY: 0.273, rigNoseSize: 0.05, rigNoseShape: 1, rigNoseRotate: 0, rigNoseReach: 0.16,
  rigNoseMaskX: 0, rigNoseMaskY: 0, rigNoseMaskScale: 1, rigNoseMaskStretch: 1, rigNoseMaskRotate: 0, // its mask moved (picture widths, heights; down +), scaled, stretched (height), turned (degrees)
  rigNoseSpread: 0.11, // touch: how far its movement reaches from where the cursor touches, picture heights (0: the part moves as one)
  rigNoseDent: 0.3, // how strongly the touch dent works inside it (0 none)
  rigNoseUseMask: true, // use its mask file when present (see RIG_MASK_DIR)
  rigNoseMove: 'away from the cursor', rigNoseAngle: 90, rigNoseAmount: 0.01, rigNoseHinge: false,
  rigUpperLipOn: true, rigUpperLipX: 0.294, rigUpperLipY: 0.407, rigUpperLipSize: 0.075, rigUpperLipShape: 0.45, rigUpperLipRotate: -25, rigUpperLipReach: 0.18,
  rigUpperLipMaskX: 0, rigUpperLipMaskY: 0, rigUpperLipMaskScale: 1, rigUpperLipMaskStretch: 1, rigUpperLipMaskRotate: 0, // its mask moved (picture widths, heights; down +), scaled, stretched (height), turned (degrees)
  rigUpperLipSpread: 0.235, // touch: how far its movement reaches from where the cursor touches, picture heights (0: the part moves as one)
  rigUpperLipDent: 0.28, // how strongly the touch dent works inside it (0 none)
  rigUpperLipUseMask: true, // use its mask file when present (see RIG_MASK_DIR)
  rigUpperLipMove: 'along its direction', rigUpperLipAngle: 78, rigUpperLipAmount: 0.017, rigUpperLipHinge: true,
  rigLowerLipOn: true, rigLowerLipX: 0.283, rigLowerLipY: 0.49, rigLowerLipSize: 0.075, rigLowerLipShape: 0.45, rigLowerLipRotate: -25, rigLowerLipReach: 0.18,
  rigLowerLipMaskX: 0.004, rigLowerLipMaskY: -0.001, rigLowerLipMaskScale: 1.06, rigLowerLipMaskStretch: 1.25, rigLowerLipMaskRotate: 2, // its mask moved (picture widths, heights; down +), scaled, stretched (height), turned (degrees)
  rigLowerLipSpread: 0.13, // touch: how far its movement reaches from where the cursor touches, picture heights (0: the part moves as one)
  rigLowerLipDent: 0.43, // how strongly the touch dent works inside it (0 none)
  rigLightBlockOn: false, rigLightBlockUseMask: true, // the mouth's light block: never moves, only keeps the lights off
  rigLowerLipUseMask: true, // use its mask file when present (see RIG_MASK_DIR)
  rigLowerLipMove: 'along its direction', rigLowerLipAngle: -102, rigLowerLipAmount: 0.021, rigLowerLipHinge: true,
  rigCheekOn: true, rigCheekX: 0.408, rigCheekY: 0.444, rigCheekSize: 0.21, rigCheekShape: 0.75, rigCheekRotate: 0, rigCheekReach: 0.155,
  rigCheekMaskX: -0.006, rigCheekMaskY: 0.059000000000000004, rigCheekMaskScale: 1.1, rigCheekMaskStretch: 1.51, rigCheekMaskRotate: 6, // its mask moved (picture widths, heights; down +), scaled, stretched (height), turned (degrees)
  rigCheekSpread: 0.42, // touch: how far its movement reaches from where the cursor touches, picture heights (0: the part moves as one)
  rigCheekDent: 1, // how strongly the touch dent works inside it (0 none)
  rigCheekUseMask: true, // use its mask file when present (see RIG_MASK_DIR)
  rigCheekMove: 'along its direction', rigCheekAngle: -114, rigCheekAmount: 0.028, rigCheekHinge: true,
  rigJawOn: true, rigJawX: 0.33, rigJawY: 0.62, rigJawSize: 0.15, rigJawShape: 0.5, rigJawRotate: 0, rigJawReach: 0.25,
  rigJawMaskX: 0, rigJawMaskY: 0, rigJawMaskScale: 1, rigJawMaskStretch: 1, rigJawMaskRotate: 0, // its mask moved (picture widths, heights; down +), scaled, stretched (height), turned (degrees)
  rigJawSpread: 0.2, // touch: how far its movement reaches from where the cursor touches, picture heights (0: the part moves as one)
  rigJawDent: 1, // how strongly the touch dent works inside it (0 none)
  rigJawUseMask: true, // use its mask file when present (see RIG_MASK_DIR)
  rigJawMove: 'along its direction', rigJawAngle: -90, rigJawAmount: 0.012, rigJawHinge: false,
  touchOn: true,
  touchWhere: 'face rig areas', // one of TOUCH_WHERE: only inside the face rig's areas on the held frame, everywhere, or anywhere on the held frame
  touchRadius: 0.05, // the fingertip's reach, hero heights
  touchDent: 0.22, // how deep it presses (the skin drawn in toward it)
  touchPress: 2.2, // the dent times this while the mouse button is held
  touchNudge: 1, // how far moving drags the skin along
  touchNudgeMax: 0.6, // the drag's limit, times the reach
  touchSpring: 14, // how quickly the skin springs back (per second)
  touchBounce: 0.35, // 0 settles without overshoot, 1 wobbles
  touchFollow: 0.06, // seconds the fingertip lags the cursor
  touchShade: 0.6, // shading of the dent's walls, from the light's side
  touchShadeTurn: 0.5, // seconds the shading takes to turn when the light's direction changes
  touchIn: 0.25, // seconds to settle onto the skin when the cursor arrives, and to lift off
  touchSkinMask: true, // use the skin mask when it has loaded
  touchGlass: 1, // 1: the visor glass is hard (never dents); 0: it dents with her
  trailOn: true,
  trailGain: 1.6, // mask strength from the trail's density
  trailTone: 0.25, // 0 the color at the grey's brightness, 1 the footage's own lighting
  trailExposure: 0, // stops
  trailSaturation: 1,
  trailAbove: true, // shown at full strength over the darken overlay
  trailBg: 1, trailSubject: 1, trailGlass: 1, trailFace: 1, // per region amounts
  pixOn: false,
  pixDrive: 'always',
  pixCell: 8, // cell size, css px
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
  uniform vec2 uGradeColor; // colour amount (0 black and white), tone (0 at the grade's brightness)
  uniform float uBackdrop; // brightness outside the subject matte
  uniform vec4 uBg; // on, contrast, pivot, color return
  uniform vec4 uBgTint; // tint color, amount
  uniform vec4 uBgGradA; // the gradient's first colour, its opacity
  uniform vec4 uBgGradB; // second colour, its opacity
  uniform vec4 uBgGrad; // opacity (0 off), angle (radians, CSS: 0 up), start, end (0 to 1)
  uniform vec4 uBgGradLook; // blend (GLASS_BLENDS index), ease (1 smooth), dither (levels)
  uniform vec4 uBgReplace; // on, matte from, matte to, edge clean (0 to 1)
  uniform vec4 uBgReplaceLook; // edge reach (% of hero height), dither (levels), glow size (hero heights), glow falloff
  uniform vec4 uBgReplaceA; // base color, 0
  uniform vec4 uBgReplaceB; // glow color, glow amount
  uniform vec2 uBgReplacePos; // glow centre, 0 to 1 across and down the hero
  uniform float uOutDither; // levels of dither on the final output
  uniform vec4 uLight; // light-up: exposure, background, her figure, the glass (1 each: as it is)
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
  uniform float uRelightBelow; // how far the light may lean to come from below, a share of Tilt (aimed)
  uniform vec4 uRelightAim; // aimed (0/1), tilt (radians), flip (1 or -1), presence (the fade out, 0 to 1)
  uniform sampler2D uHelmetTex; // the helmet still (unit 11), in pane coordinates
  uniform vec4 uHelmet; // strength (0 off), exposure (multiplier), above the darken overlay, blend (GLASS_BLENDS index)
  uniform vec4 uReflectPos; // its centre in the pane (0 to 1, y up), half width and half height (pane heights)
  uniform vec4 uReflect; // strength (0 off), exposure (multiplier), above the darken overlay, blend (GLASS_BLENDS index)
  uniform vec4 uReflectShape; // curve, arc, angle (radians), mirror (1 or 0)
  uniform vec4 uReflectLook; // fringe, rim boost, rim width (%), pane aspect (width over height)
  uniform vec4 uReflectWarp; // ripple amount, size, speed, visor bend
  uniform vec4 uReflectWave; // wave amount, length, speed, glitch amount
  uniform vec3 uReflectGlitch; // glitch rows, rate, share
  uniform vec4 uReflectForm; // stretch across, stretch down, skew, taper
  uniform vec4 uReflectBend; // bend, bulge, twist (radians), radius (share of its width)
  uniform vec2 uReflectCentre; // bulge and twist centre, -1 to 1 in its box
  uniform vec2 uReflectWrap; // wrap across, down (0 flat to 1 a quarter turn)
  uniform vec4 uFresnel; // on (the effect's strength, 0 off), F0, power, edge width (%)
  uniform vec4 uFresnelLook; // gain, transmission dimming, unused, view (1 or 0)
  uniform sampler2D uReflectTex; // the text (unit 13), straight alpha, y up
  uniform vec4 uHelmetPos; // the mask's centre (0 to 1, y up), radius (hero heights), feather (share of the radius)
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
  uniform sampler2D uDisplay; // the display's cells (unit 8): b their lit value
  uniform vec4 uDisplayGrid; // cell width and height (device px), columns, rows
  uniform vec4 uDisplayGeo; // the lines' turn (cos, sin), the grid's half size (device px)
  uniform vec4 uDisplayWave; // sway (device px), wave length (device px), speed (cycles a second), time
  uniform float uDisplayDrift; // how much the waves differ from line to line
  uniform vec2 uDisplayCentre; // the bulge's centre, screen (0 to 1, y up)
  uniform vec3 uDisplayCurve; // bulge, its reach (% of hero height), shading toward the edge
  uniform vec4 uDisplayEdge; // inset (% hero height), its softness, edge blur reach (%), edge blur amount
  uniform vec4 uDisplayLook; // strength (times opacity; 0 skips), line width, line softness (shares of a column), above the darken overlay
  uniform vec2 uDisplayGlow; // the glow under the lines, her face seen through
  uniform vec4 uDisplayMaskA; // VISOR_MASKS it shows through
  uniform vec4 uDisplayMaskB;
  uniform vec4 uDisplayLow; // the ramp's colors, and their alpha (fades the display there)
  uniform vec4 uDisplayMid;
  uniform vec4 uDisplayHigh;
  uniform vec3 uDisplayKeep; // highlights kept, where they start, blend (GLASS_BLENDS index)
  uniform vec4 uDistort; // strength, refraction (% hero height), its reach (%), magnification
  uniform vec4 uDistortLens; // magnification centre (0 to 1, y up), fringe (%), keep inside (1 or 0)
  uniform vec4 uDistortRipple; // amount (device px), size (device px), speed, rise
  uniform vec4 uDistortBlocks; // amount (device px), width, height (device px), share
  uniform float uDistortRate; // block changes a second
  uniform vec4 uDistortCursor; // centre (0 to 1, y up), radius (% hero height), amount
  uniform vec2 uDistortDrag; // the glass dragged along (screen units)
  vec2 visorShift; // set by visorWarp(): the distortion's move here (screen units)
  vec2 visorFringe; // and its red and blue split
  uniform vec4 uParallax; // shift at depth 1 from the focus (screen units x, y), focus depth, refinements (0 skips)
  uniform vec4 uMesh; // face mesh: the patch's centre (screen, y up), reach (hero heights), strength (0 skips)
  uniform vec4 uMeshGrid; // spacing (hero heights), line width (device px), second direction (0 to 1), bend (hero heights per unit of depth)
  uniform vec4 uMeshLook; // fade share of the reach, shading, painted masks (2), face area (1) or her silhouette (0), device px per hero height
  uniform vec4 uMeshArea; // the face area's centre (picture, y up) and its track's move (y up)
  uniform vec4 uMeshTurn; // the track's turn (cos, sin), its scale, the picture's aspect
  uniform sampler2D uMeshMask; // the face area (unit 12), picture coordinates
  uniform float uMeshSmooth; // the depth's smoothing radius, device px (0: one read)
  uniform float uMeshAvoid[${RIG_PARTS.length}]; // 1: the mesh keeps clear of this part
  uniform vec2 uMeshClear; // the fade before those parts (picture heights); 1 when any is listed
  uniform vec4 uTouch; // fingertip x, y (screen, 0 to 1, y up), reach (hero heights), strength (0 skips)
  uniform vec4 uTouchPush; // drag x, y (hero heights), dent depth, shading
  uniform vec4 uTouchSkin; // skin mask loaded (1 or 0), glass hardness, light direction x, y (screen, y up)
  uniform sampler2D uTouchMask; // the skin mask (unit 7), in pane coordinates
  // Face rig, per part (RIG_PARTS), in the picture's coordinates (0 to 1, y up) and picture
  // heights: centre x, y, size, on (1 or 0); moved by x, y, flare, hinged at the corner (1 or 0).
  uniform vec4 uRigA[${RIG_PARTS.length}];
  uniform vec4 uRigB[${RIG_PARTS.length}];
  uniform vec4 uRigC; // mouth corner x, y; the picture's aspect; show the parts (1 or 0)
  uniform vec4 uRigD[${RIG_PARTS.length}]; // its area: shape (height over width), rotation cos, sin; its mask's channel + 1 (0 the ellipse)
  uniform sampler2D uRigMask; // the parts' masks, one per channel, feathered inward (unit 10)
  uniform vec4 uRigM[${RIG_PARTS.length}]; // its mask's move x, y (y up), scale, stretch
  uniform vec4 uRigN[${RIG_PARTS.length}]; // its mask's turn cos, sin, and its centre x, y (y up)
  uniform vec4 uRigE[${RIG_PARTS.length}]; // its path's direction x, y (for showing it); its touch spread (0: moves as one); its touch dent (0 none)
  uniform float uTouchParts; // 1: the touch dent only inside the parts' areas
  uniform vec3 uRigTouch; // where the cursor last touched (picture coords, y up) and the spread (0: whole parts move)
  uniform vec4 uRigGrab; // grab mode (1 or 0), the pooling power, the core's start and end (dent held to the core when end > start)
  uniform float uRigFeather; // the falloff band at each area's perimeter, a share of its size
  uniform float uRigOn; // 1 while some part moves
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
  uniform float uLayerTouch[${VISOR_LAYERS.length}]; // opacity added by the face touch, kept near the glass
  uniform vec2 uLayerReach; // that brightening's reach from the glass (% of hero height) and its fade share
  uniform float uLightAvoid[${RIG_PARTS.length}]; // 1: that brightening keeps off this rig part
  uniform float uLayerAvoid[${VISOR_LAYERS.length * RIG_PARTS.length}]; // per light layer and rig part: 1 keeps that layer off the part
  uniform vec4 uLayerAvoidLook; // edge, softness, amount, and its strength at this frame (1 on the rig's frames, fading out after)
  uniform float uLayerAvoidBlur; // the parts' masks blurred over this, picture heights
  uniform float uLayerFar[${VISOR_LAYERS.length}]; // each layer's reach past the glass edge, % of hero height (0: no limit)
  uniform float uLayerFarSoft; // share of the reach it fades over
  float rigWeight(vec2 q, vec4 A, vec4 D, vec4 M, vec4 N); // defined with the face rig, below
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
      if (o.y < 0.0) o.y *= uRelightBelow; // from below it leans less (see relightTiltBelow)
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
        // Faded like the mask above the band (uRelightAim.w): without it the band stayed at full
        // strength while the light faded out or back in, a hard line at the band's top.
        sum += relightMaskAt(uv + vec2(cos(ang), sin(ang)) * sqrt(kk) * blurRadius * px, aspect, px) * uRelightAim.w;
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
    // The gradient, in the hero's own box (the canvas), along a CSS-style angle.
    if (uBgGrad.x > 0.0) {
      vec2 px = gl_FragCoord.xy - 0.5 * uResolution;          // from the centre, y up
      vec2 dir = vec2(sin(uBgGrad.y), cos(uBgGrad.y));         // 0: toward the top
      float len = abs(uResolution.x * dir.x) + abs(uResolution.y * dir.y);
      float t = dot(px, dir) / max(len, 1.0) + 0.5;
      t = clamp((t - uBgGrad.z) / max(uBgGrad.w - uBgGrad.z, 1e-4), 0.0, 1.0);
      if (uBgGradLook.y > 0.5) t = t * t * (3.0 - 2.0 * t);
      vec3 gc = mix(uBgGradA.rgb, uBgGradB.rgb, t);
      float ga = mix(uBgGradA.a, uBgGradB.a, t) * uBgGrad.x;
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      gc = clamp(gc + n * uBgGradLook.z / 255.0, 0.0, 1.0);
      r = mix(r, blendMode(r, gc, uBgGradLook.x), ga);
    }
    return mix(c, r, w);
  }

  // Interleaved gradient noise, -0.5 to 0.5: dither that reads as flat grain, not a pattern.
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }

  // Replace background (bgReplaceOn): her and the glass (raw, the larger of their mattes) as a cut,
  // through the cut's Levels.
  float replaceAlpha(float raw) {
    return smoothstep(uBgReplace.y, max(uBgReplace.z, uBgReplace.y + 0.001), raw);
  }

  // The new background at this pixel: the base color with the glow, dithered.
  vec3 replaceBg() {
    vec2 p = gl_FragCoord.xy / uResolution;
    p.y = 1.0 - p.y; // down, as the settings
    vec2 d = (p - uBgReplacePos) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    float r = clamp(length(d) / max(uBgReplaceLook.z, 0.01), 0.0, 1.0);
    float g = pow(1.0 - r * r * (3.0 - 2.0 * r), max(uBgReplaceLook.w, 0.05));
    vec3 c = mix(uBgReplaceA.rgb, uBgReplaceB.rgb, g * uBgReplaceB.a);
    return clamp(c + ign(gl_FragCoord.xy) * uBgReplaceLook.y / 255.0, 0.0, 1.0);
  }

  // Her edge pixels are part old backdrop: c = a * her + (1 - a) * backdrop. The backdrop there is
  // read from two rings of points around the pixel, each counted by how far outside her it is, and
  // taken back out, leaving her own color.
  vec3 unmixEdge(vec3 c, vec2 uv, float a) {
    if (uBgReplace.w <= 0.0 || a <= 0.002 || a >= 0.998) return c;
    vec2 unit = vec2(uResolution.y / max(uResolution.x, 1.0), 1.0) * uBgReplaceLook.x * 0.01;
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int ring = 1; ring <= 2; ring++) {
      for (int i = 0; i < 8; i++) {
        float t = (float(i) + 0.5 * float(ring)) * 0.785398;
        vec2 q = uv + vec2(cos(t), sin(t)) * unit * float(ring);
        if (q.x < 0.0 || q.x > 1.0) continue;
        vec3 mt = mattesAt(q);
        float w = pow(1.0 - max(mt.r, mt.b), 4.0);
        sum += sampleFrom(uVideo, q) * w;
        total += w;
      }
    }
    if (total < 0.01) return c;
    vec3 back = sum / total;
    vec3 own = clamp((c - (1.0 - a) * back) / max(a, 0.08), 0.0, 1.0);
    return mix(c, own, uBgReplace.w);
  }

  // The picture outside her: the footage's backdrop dimmed by Backdrop, or, replacing it, the new
  // background with her laid over it by the cut (fgA).
  vec3 backed(vec3 v, float subject, float fgA, vec3 bg) {
    if (uBgReplace.x > 0.5) return mix(bg, v, fgA);
    return v * mix(uBackdrop, 1.0, subject);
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

    float rawA = max(m.subject, m.glass);
    bool replacing = uBgReplace.x > 0.5;
    float fgA = replacing ? replaceAlpha(rawA) : 0.0;
    vec3 newBg = vec3(0.0);
    if (replacing) {
      color = unmixEdge(color, uv, rawA);
      newBg = replaceBg();
    }
    float luma = lumaOf(color);
    float gray = levels(luma);
    // Colour through the grade (gradeColor): the footage's hue at the graded brightness, or its own.
    vec3 graded = vec3(gray);
    if (uGradeColor.x > 0.0) {
      vec3 natural = color * (gray / max(luma, 0.001));
      graded = mix(graded, mix(natural, color, uGradeColor.y), uGradeColor.x);
    }
    float bgW = replacing ? 1.0 - fgA : 1.0 - rawA;
    vec3 base = background(backed(graded, m.subject, fgA, newBg), color, bgW);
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
      s = darkenOverlay(background(backed(mix(vec3(gray), tinted, cover), m.subject, fgA, newBg), color, bgW));
    }

    // Visor display: a dash per cell, its length and color from the cell's lit value, with a
    // dark gap between columns; the glass's own highlights kept on top.
    if (uDisplayLook.x > 0.0) {
      float k = pickMask(m, uDisplayMaskA, uDisplayMaskB) * uDisplayLook.x;
      // Inset: pulled in from the glass edge (m.dist, % of the hero's height inside the glass).
      if (uDisplayEdge.x > 0.0) k *= smoothstep(uDisplayEdge.x - uDisplayEdge.y * 0.5, uDisplayEdge.x + uDisplayEdge.y * 0.5, m.dist);
      if (k > 0.0) {
        // Grid space: the screen turned with the lines around its centre, then the waves: each
        // line sways sideways along its length, two waves travelling at different speeds.
        vec2 fc = gl_FragCoord.xy + visorShift * uResolution - uResolution * 0.5;
        // Curvature: within the reach of the edge (dome, 0 at the rim to 1 at the reach), the
        // display bunches toward the rim like stripes on a dome turning away, and dims there.
        float dome = 1.0;
        if ((uDisplayCurve.x != 0.0 || uDisplayCurve.z > 0.0) && m.dist < uDisplayCurve.y) {
          float u = clamp(m.dist / max(uDisplayCurve.y, 0.01), 0.0, 1.0);
          dome = sqrt(max(0.0, 1.0 - (1.0 - u) * (1.0 - u)));
          if (uDisplayCurve.x != 0.0) {
            // Radial (negative: concave, the lines spread toward the rim instead): from the bulge's centre outward, the display is read from further out, so
            // the lines bunch toward the rim; smooth everywhere, strongest near the edge.
            vec2 c0 = uDisplayCentre * uResolution; // device px from the canvas's bottom left
            vec2 out0 = gl_FragCoord.xy - c0;
            fc += out0 * uDisplayCurve.x * 0.35 * (1.0 - dome);
          }
        }
        vec2 gp = vec2(uDisplayGeo.x * fc.x - uDisplayGeo.y * fc.y, uDisplayGeo.y * fc.x + uDisplayGeo.x * fc.y) + uDisplayGeo.zw;
        if (uDisplayWave.x > 0.0) {
          float ph = gp.y / uDisplayWave.y * 6.2831853;
          float tw = uDisplayWave.w * uDisplayWave.z * 6.2831853;
          float drift = gp.x / uDisplayWave.y * uDisplayDrift * 6.2831853;
          gp.x += uDisplayWave.x * (0.7 * sin(ph + tw + drift) + 0.3 * sin(ph * 2.13 - tw * 1.37 + drift * 1.7 + 1.3));
        }
        // The column's value, smooth down the column (between its samples).
        float column = floor(gp.x / uDisplayGrid.x);
        float across = gp.x / uDisplayGrid.x - column; // 0 to 1 across the column
        float down = gp.y / uDisplayGrid.y - 0.5;
        float row = floor(down);
        vec2 texel = 1.0 / uDisplayGrid.zw;
        vec2 at = (vec2(column, row) + 0.5) * texel;
        float v = mix(texture2D(uDisplay, at).b, texture2D(uDisplay, at + vec2(0.0, texel.y)).b, down - row);
        // The line: a bright core across the column with soft sides, the rest a dark gap.
        float halfLine = uDisplayLook.y * 0.5;
        float line = 1.0 - smoothstep(halfLine, halfLine + max(uDisplayLook.z, 0.01), abs(across - 0.5));
        // The glow: the streams blurred across a few columns and rows.
        float glow = 0.0;
        for (int i = -2; i <= 2; i++) {
          vec2 gAt = at + vec2(float(i), 0.0) * texel;
          glow += (texture2D(uDisplay, gAt).b + texture2D(uDisplay, gAt + vec2(0.0, texel.y * 2.0)).b
            + texture2D(uDisplay, gAt - vec2(0.0, texel.y * 2.0)).b) * (3.0 - abs(float(i)));
        }
        glow /= 27.0;
        float g = glow * uDisplayGlow.x;
        float lit = clamp(v * line + g * 0.6, 0.0, 1.0);
        // Edge blur: near the glass edge the crisp lines give way to their blurred glow.
        if (uDisplayEdge.w > 0.0) {
          float near = 1.0 - smoothstep(uDisplayEdge.x, uDisplayEdge.x + uDisplayEdge.z, m.dist);
          lit = mix(lit, clamp(glow * 1.2, 0.0, 1.0), near * uDisplayEdge.w);
        }
        vec4 ramp = lit < 0.5 ? mix(uDisplayLow, uDisplayMid, lit * 2.0) : mix(uDisplayMid, uDisplayHigh, lit * 2.0 - 1.0);
        vec3 c = ramp.rgb;
        k *= ramp.a;
        // Shading of the curve: dimmer and fainter toward the rim.
        float shadeK = mix(1.0, dome, uDisplayCurve.z);
        c *= shadeK;
        k *= mix(1.0, 0.4 + 0.6 * dome, uDisplayCurve.z);
        // Her face seen through, between the lines: the graded picture under the display, tinted.
        c += lumaOf(s) * uDisplayGlow.y * (1.0 - line * v) * mix(vec3(1.0), uDisplayMid.rgb, 0.8) * 1.5;
        float keep = smoothstep(uDisplayKeep.y, 1.0, lumaOf(glass)) * uDisplayKeep.x;
        c = max(c, glass * keep);
        s = layerOver(s, c, k, uDisplayKeep.z, uDisplayLook.w);
      }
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

    // Helmet reveal: the helmet still (pinned to the picture, so it moves with the parallax),
    // uncovered by a soft round mask around the cursor (pinned to the screen).
    if (uHelmet.x > 0.0) {
      vec4 h = texture2D(uHelmetTex, (uv - 0.5) * uCover + 0.5);
      vec2 d = (gl_FragCoord.xy / max(uResolution, vec2(1.0)) - uHelmetPos.xy) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
      float open = 1.0 - smoothstep(1.0 - uHelmetPos.w, 1.0, length(d) / max(uHelmetPos.z, 0.001));
      if (h.a > 0.0 && open > 0.0) s = layerOver(s, clamp(h.rgb * uHelmet.y, 0.0, 1.0), h.a * open * uHelmet.x, uHelmet.w, uHelmet.z);
    }

    // Light layers, bottom of the stack first. Surface scales a layer's color by the footage's
    // brightness under it, so light lands on her features rather than lying flat over them.
    // The face touch's brightening stays near the glass: full inside it, fading out over the
    // reach below and around it (without the distance field, on the glass only).
    float nearGlass = uFieldOn > 0.5
      ? 1.0 - smoothstep(uLayerReach.x * (1.0 - uLayerReach.y), uLayerReach.x, -m.dist)
      : m.glass;
    // The rig parts' painted masks here, read once for every layer that keeps off any of them
    // (and the touch brightening's list).
    float partW[${RIG_PARTS.length}];
    vec2 rq = (uv - 0.5) * uCover + 0.5;
    for (int j = 0; j < ${RIG_PARTS.length}; j++) {
      partW[j] = 0.0;
      float wanted = uLightAvoid[j];
      for (int i = 0; i < ${VISOR_LAYERS.length}; i++) wanted = max(wanted, uLayerAvoid[i * ${RIG_PARTS.length} + j] * step(0.001, uLayerAvoidLook.w));
      if (wanted < 0.5) continue;
      // Blurred: the centre and two rings of 8 around it, averaged, so a crisp painted edge
      // (the lip line) fades out over the blur's width.
      float sum = rigWeight(rq, uRigA[j], uRigD[j], uRigM[j], uRigN[j]);
      float n = 1.0;
      if (uLayerAvoidBlur > 0.0) {
        vec2 k = vec2(uRigC.z, 1.0);
        for (int ring = 1; ring <= 2; ring++) {
          float rad = uLayerAvoidBlur * float(ring) * 0.5;
          for (int t = 0; t < 8; t++) {
            float ang = float(t) * 0.7853982 + float(ring) * 0.3927;
            sum += rigWeight(rq + vec2(cos(ang), sin(ang)) * rad / k, uRigA[j], uRigD[j], uRigM[j], uRigN[j]);
            n += 1.0;
          }
        }
      }
      partW[j] = sum / n;
    }
    // ...and off the listed rig parts (nose, lips), softly.
    if (nearGlass > 0.0) {
      float avoid = 0.0;
      for (int j = 0; j < ${RIG_PARTS.length}; j++) if (uLightAvoid[j] > 0.5) avoid = max(avoid, partW[j]);
      nearGlass *= 1.0 - smoothstep(0.0, 0.6, avoid);
    }
    for (int i = 0; i < ${VISOR_LAYERS.length}; i++) {
      float a = clamp(uLayerColor[i].a + uLayerTouch[i] * nearGlass, 0.0, 1.0);
      if (a <= 0.0) continue;
      vec4 opt = uLayerOpt[i];
      // Kept off its listed parts: above the mask's soft edge, gradually, by the amount.
      float off = 0.0;
      if (uLayerAvoidLook.w > 0.0) {
        for (int j = 0; j < ${RIG_PARTS.length}; j++) {
          if (uLayerAvoid[i * ${RIG_PARTS.length} + j] > 0.5) off = max(off, partW[j]);
        }
        // Faded in and out with the playhead around the rig's frames (w), so it never pops.
        off = smoothstep(uLayerAvoidLook.x, uLayerAvoidLook.x + uLayerAvoidLook.y, off) * uLayerAvoidLook.z * uLayerAvoidLook.w;
      }
      a *= 1.0 - off;
      // Its reach: fades out past this far from the glass, on every frame (Jesse: no light bleed
      // onto her lips anywhere in the video). Needs the glass distance field.
      if (uLayerFar[i] > 0.0 && uFieldOn > 0.5) {
        a *= 1.0 - smoothstep(uLayerFar[i] * (1.0 - uLayerFarSoft), uLayerFar[i], -m.dist);
        if (a <= 0.0) continue;
      }
      float k = pickMask(m, uLayerMaskA[i], uLayerMaskB[i]) * mix(1.0, m.subject, opt.z) * a;
      vec3 c = uLayerColor[i].rgb * mix(1.0, clamp(luma * 2.0, 0.0, 1.0), opt.y);
      s = layerOver(s, c, k, opt.x, opt.w);
    }
    // Visor reflection: the title on the curved glass (see reflectOn). Local coordinates around its
    // centre in pane heights, turned, then bent like a convex mirror (squeezed toward the ends,
    // arced), read as the text (mirrored), with red and blue split; brighter toward the rim.
    // Fresnel (see reflectFresnelOn): the visor's facing angle from a dome profile over the glass's
    // distance field, Schlick's reflectance F, applied to the text only (below).
    float fresnel = 1.0;
    if (uFresnel.x > 0.0 && m.glass > 0.0 && uFieldOn > 0.5) {
      float e = 1.0 - clamp(m.dist / max(uFresnel.w, 0.01), 0.0, 1.0); // 0 inside, 1 at the edge
      float facing = sqrt(max(0.0, 1.0 - e * e)); // cos of the angle on a round edge
      fresnel = uFresnel.y + (1.0 - uFresnel.y) * pow(1.0 - facing, max(uFresnel.z, 0.1));
    }
    if (uReflect.x > 0.0 && m.glass > 0.0) {
      vec2 q = (uv + visorShift * uReflectWarp.w - 0.5) * uCover + 0.5;
      vec2 p = (q - uReflectPos.xy) * vec2(uReflectLook.w, 1.0);
      float ca = cos(uReflectShape.z);
      float sa = sin(uReflectShape.z);
      p = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y);
      vec2 n = p / max(uReflectPos.z, 1e-4); // -1 to 1 across its width
      n *= 1.0 + uReflectShape.x * dot(n, n);
      n.y += uReflectShape.y * n.x * n.x;
      // Shape: b is the text's box, -1 to 1 across and down (y up); each step maps the point on
      // the glass back to where it reads in the text.
      float bx = uReflectPos.z / max(uReflectPos.w, 1e-4); // width over height
      vec2 b = vec2(n.x, n.y * bx);
      // Wrap: on the glass x = sin(a * s) / sin(s), so the text reads at asin(x * sin(s)) / s.
      if (uReflectWrap.x > 0.001) {
        float sx = uReflectWrap.x * 1.5707;
        b.x = asin(clamp(b.x * sin(sx), -1.0, 1.0)) / sx + step(1.0, abs(b.x)) * sign(b.x) * 2.0;
      }
      if (uReflectWrap.y > 0.001) {
        float sy = uReflectWrap.y * 1.5707;
        b.y = asin(clamp(b.y * sin(sy), -1.0, 1.0)) / sy + step(1.0, abs(b.y)) * sign(b.y) * 2.0;
      }
      b /= vec2(max(uReflectForm.x, 0.05), max(uReflectForm.y, 0.05));
      b.x -= uReflectForm.z * b.y;
      b.y /= max(0.1, 1.0 + uReflectForm.w * b.x);
      if (abs(uReflectBend.x) > 0.001) {
        // Around a circle of radius 1 / bend (in widths), the word along its arc.
        float sg = sign(uReflectBend.x);
        vec2 w = vec2(b.x, b.y * sg / bx); // width units, flipped so the bow is up
        float R = 1.0 / abs(uReflectBend.x);
        vec2 d = vec2(w.x, R + w.y);
        w = vec2(atan(d.x, d.y) * R, length(d) - R);
        b = vec2(w.x, w.y * sg * bx);
      }
      if (uReflectBend.y != 0.0 || uReflectBend.z != 0.0) {
        vec2 d = b - uReflectCentre;
        vec2 dw = vec2(d.x, d.y / bx); // circular in width units
        float r = length(dw) / max(uReflectBend.w * 2.0, 0.01);
        float fall = 1.0 - smoothstep(0.0, 1.0, r);
        dw *= max(0.05, 1.0 - uReflectBend.y * fall);
        float a = uReflectBend.z * fall * fall;
        dw = vec2(cos(a) * dw.x - sin(a) * dw.y, sin(a) * dw.x + cos(a) * dw.y);
        b = uReflectCentre + vec2(dw.x, dw.y * bx);
      }
      vec2 t = b * 0.5 + 0.5;
      if (uReflectShape.w > 0.5) t.x = 1.0 - t.x;
      // Distortion, in the text's own units (t: 0 to 1 across its width and height).
      float ta = uReflectPos.z / max(uReflectPos.w, 1e-4); // the text's width over its height
      if (uReflectWarp.x > 0.0) {
        vec2 np = vec2(t.x * ta, t.y) * uReflectWarp.y;
        float tw = uTime * uReflectWarp.z;
        vec2 d = vec2(noise(np + vec2(tw, 0.0)), noise(np + vec2(5.2, 1.3) - vec2(0.0, tw))) - 0.5;
        t += d * 2.0 * uReflectWarp.x * vec2(1.0 / ta, 1.0);
      }
      if (uReflectWave.x > 0.0) t.y += uReflectWave.x * sin((t.x * uReflectWave.y + uTime * uReflectWave.z * 0.5) * 6.2832);
      if (uReflectWave.w > 0.0) {
        float row = floor(t.y * max(uReflectGlitch.x, 1.0));
        float tick = floor(uTime * uReflectGlitch.y);
        if (hash(vec2(row, tick)) < uReflectGlitch.z) t.x += (hash(vec2(row + 3.1, tick + 7.7)) - 0.5) * 2.0 * uReflectWave.w;
      }
      vec2 off = (t - 0.5) * uReflectLook.x;
      vec4 tg = texture2D(uReflectTex, t);
      float tr = texture2D(uReflectTex, t + off).r;
      float tb = texture2D(uReflectTex, t - off).b;
      float inside = step(0.0, t.x) * step(t.x, 1.0) * step(0.0, t.y) * step(t.y, 1.0);
      float rim = uFieldOn > 0.5 ? 1.0 + uReflectLook.y * (1.0 - smoothstep(0.0, max(uReflectLook.z, 0.01), m.dist)) : 1.0;
      if (uFresnel.x > 0.0) {
        float fa = min(uFresnel.x, 1.0);
        rim = mix(rim, fresnel * uFresnelLook.x, fa);
        // Transmission, under the letters only: what's behind lets through 1 - F.
        float under = fa * min(uReflect.x, 1.0) * tg.a * inside * m.glass;
        s *= 1.0 - fresnel * uFresnelLook.y * under;
        if (uFresnelLook.w > 0.5) { s = mix(s, vec3(fresnel), tg.a * inside * m.glass); rim = 0.0; }
      }
      float k = uReflect.x * tg.a * inside * m.glass * rim;
      if (k > 0.0) s = layerOver(s, clamp(vec3(tr, tg.g, tb) * uReflect.y, 0.0, 1.0), min(k, 1.0), uReflect.w, uReflect.z);
    }

    // Light-up (see lightOn): the light reaching each part, background, her, the glass.
    float lit = mix(mix(uLight.y, uLight.z, m.subject), uLight.w, m.glass) * uLight.x;
    s *= lit;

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
  // A face rig part's area at q (the picture's coordinates): its distance from the centre, 1 on
  // the perimeter (an ellipse: size the half width, shape the height over it, rotated).
  float rigArea(vec2 q, vec4 A, vec4 D) {
    vec2 d = (q - A.xy) * vec2(uRigC.z, 1.0);
    vec2 e = vec2(dot(d, vec2(D.y, D.z)), dot(d, vec2(-D.z, D.y)));
    e.y /= max(D.x, 0.05);
    return length(e) / max(A.z, 1e-4);
  }

  // A part's weight at q, 0 to 1: its mask (already feathered inward from its edge), else its
  // ellipse feathered over the last uRigFeather of its size.
  // Where to read a part's mask for the point q: the mask moved, scaled, stretched and turned
  // around its centre (the inverse, in picture heights so turning keeps its shape).
  vec2 rigMaskUv(vec2 q, vec4 M, vec4 N) {
    vec2 k = vec2(uRigC.z, 1.0);
    vec2 p = (q - N.zw - M.xy) * k;
    p = vec2(dot(p, N.xy), dot(p, vec2(-N.y, N.x)));
    p /= vec2(max(M.z, 0.01), max(M.z * M.w, 0.01));
    return N.zw + p / k;
  }
  float rigWeight(vec2 q, vec4 A, vec4 D, vec4 M, vec4 N) {
    if (D.w > 0.5) {
      // Two stacked halves of four channels each: slots 1 to 4 in the lower half, 5 to 8 above.
      vec2 uv = rigMaskUv(q, M, N);
      float upper = step(4.5, D.w);
      float c = D.w - upper * 4.0;
      uv.y = clamp(uv.y, 0.5 / ${RIG_MASK_H}.0, 1.0 - 0.5 / ${RIG_MASK_H}.0) * 0.5 + upper * 0.5;
      vec4 t = texture2D(uRigMask, uv);
      return c < 1.5 ? t.r : c < 2.5 ? t.g : c < 3.5 ? t.b : t.a;
    }
    return 1.0 - smoothstep(1.0 - uRigFeather, 1.0, rigArea(q, A, D));
  }

  // Depth parallax: where the picture is read from so that the point on screen at p shows what
  // has shifted there by its depth. Solved by refining: guess, read the depth there, correct.
  vec2 parallax(vec2 p) {
    if (uParallax.w < 0.5 || uStack < 0.5) return p;
    vec2 q = p;
    for (int i = 0; i < 8; i++) {
      if (float(i) >= uParallax.w) break;
      q = p - uParallax.xy * (depthAt(q) - uParallax.z);
    }
    return q;
  }

  // Touch: where the picture is read from at p, with the fingertip's dent and drag, and how the
  // dent's walls shade the color (1 none). Set once per pixel in main(), before picture().
  vec2 touchUv;
  float touchShade;
  void touchWarp(vec2 p) {
    touchUv = p;
    touchShade = 1.0;
    if (uStack < 0.5 || (uTouch.w <= 0.0 && uRigOn < 0.5)) return;
    vec2 off = vec2(0.0); // screen units
    float shade = 0.0;
    // Where the fingertip may dent: everywhere, or only inside the face rig's areas.
    float allowed = 1.0;
    if (uTouchParts > 0.5 && uTouch.w > 0.0) {
      vec2 q = (p - 0.5) * uCover + 0.5;
      allowed = 0.0;
      for (int i = 0; i < ${RIG_PARTS.length}; i++) {
        if (uRigA[i].w < 0.5) continue;
        float inPart = rigWeight(q, uRigA[i], uRigD[i], uRigM[i], uRigN[i]);
        if (uRigGrab.x > 0.5 && uRigGrab.w > uRigGrab.z) inPart = smoothstep(uRigGrab.z, uRigGrab.w, inPart);
        allowed = max(allowed, inPart * uRigE[i].w);
      }
    }
    // The fingertip.
    if (uTouch.w > 0.0 && allowed > 0.0) {
      float aspect = uResolution.x / uResolution.y;
      vec2 d = (p - uTouch.xy) * vec2(aspect, 1.0); // hero heights
      float R = max(uTouch.z, 0.001);
      float r2 = dot(d, d) / (R * R);
      if (r2 < 9.0) {
        float dent = exp(-r2 * 2.0); // within the reach
        float wide = exp(-r2 * 0.5); // the drag carries further
        // Read from further out in the dent (the skin drawn in toward the fingertip), and from
        // behind the drag (the skin carried along with it).
        off += (d * uTouchPush.z * dent - uTouchPush.xy * wide) * uTouch.w * allowed / vec2(aspect, 1.0);
        // The dent's walls: the side nearer the light falls into shadow, the far side catches it.
        vec2 slope = d / R * 4.0 * uTouchPush.z * dent;
        shade = dot(slope, uTouchSkin.zw) * uTouchPush.w * uTouch.w * allowed;
      }
    }
    // The face rig, in the picture's coordinates (picture heights across and up).
    if (uRigOn > 0.5) {
      vec2 q = (p - 0.5) * uCover + 0.5;
      vec2 k = vec2(uRigC.z, 1.0);
      vec2 rigOff = vec2(0.0);
      for (int i = 0; i < ${RIG_PARTS.length}; i++) {
        vec4 A = uRigA[i];
        vec4 B = uRigB[i];
        if (A.w < 0.5) continue;
        vec2 d = (q - A.xy) * k;
        float w = rigWeight(q, A, uRigD[i], uRigM[i], uRigN[i]); // full inside, feathered to none at the perimeter
        if (w <= 0.0) continue;
        // Grab: the move pools in the mask's solid core, the tapered edge lagging behind.
        if (uRigGrab.x > 0.5) w = pow(w, uRigGrab.y);
        // Touch: strongest under the fingertip, fading with distance, so a touch on the lip
        // doesn't carry the far cheek with it.
        float spread = uRigE[i].z * uRigTouch.z;
        if (spread > 0.0) {
          vec2 t = (q - uRigTouch.xy) * k / spread;
          w *= exp(-dot(t, t) * 1.5);
        }
        if (B.w > 0.5) {
          // Hinged: nothing at the mouth corner, full at the part's centre and beyond.
          float toCorner = length((A.xy - uRigC.xy) * k);
          w *= smoothstep(0.0, 1.0, clamp(length((q - uRigC.xy) * k) / max(toCorner, 1e-4), 0.0, 1.0));
        }
        // Read from behind the move (the part carried along it), and from nearer the centre
        // when flaring (the part grows outward).
        rigOff -= (B.xy + d * B.z) * w;
      }
      off += rigOff / k / uCover;
    }
    if (dot(off, off) < 1e-12 && shade == 0.0) return;
    // Her skin here: the skin mask, else her silhouette outside the glass.
    vec3 m = mattesAt(p);
    float skin = uTouchSkin.x > 0.5 ? texture2D(uTouchMask, (p - 0.5) * uCover + 0.5).r : m.r;
    skin *= 1.0 - m.b * uTouchSkin.y;
    if (skin <= 0.001) return;
    // Never pull from the visor glass: the closer the point read from is to the glass, the less
    // the warp moves, so the visor's edge stays where it is.
    vec2 from = p + off * skin;
    float hard = mattesAt(from).b * uTouchSkin.y;
    touchUv = p + off * skin * (1.0 - hard);
    touchShade = clamp(1.0 - shade * skin, 0.4, 1.6);
  }

  // Visor distortion: moves touchUv inside the glass. visorShift is the move (screen units), so the
  // display's lines bend with it; visorFringe splits red and blue along the glass's curve.
  void visorWarp() {
    visorShift = vec2(0.0);
    visorFringe = vec2(0.0);
    if (uDistort.x <= 0.0 || uStack < 0.5) return;
    vec2 p = touchUv;
    float w = masksAt(p).glass;
    if (w <= 0.001) return;
    vec2 hero = vec2(uResolution.y / max(uResolution.x, 1.0), 1.0); // a hero height in screen units
    vec2 off = vec2(0.0);
    // Curved glass: near the rim the picture is read from further in along the edge's normal
    // (thick glass bends the edge inward), easing out over the reach.
    if ((uDistort.y != 0.0 || uDistortLens.z > 0.0) && uFieldOn > 0.5) {
      vec2 f = (p - 0.5) * uCover + 0.5;
      float d = glassDistance(f);
      float t = 1.0 - clamp(d / max(uDistort.z, 0.01), 0.0, 1.0);
      t *= t;
      vec2 e = uPctToField * 0.5;
      vec2 grad = vec2(glassDistance(f + vec2(e.x, 0.0)) - glassDistance(f - vec2(e.x, 0.0)),
        glassDistance(f + vec2(0.0, e.y)) - glassDistance(f - vec2(0.0, e.y)));
      vec2 n = dot(grad, grad) > 1e-8 ? normalize(grad) : vec2(0.0);
      off += n * hero * uDistort.y * 0.01 * t;
      visorFringe = n * hero * uDistortLens.z * 0.01 * t;
    }
    // Magnification around the centre.
    if (uDistort.w != 0.0) off += (p - uDistortLens.xy) * (1.0 / max(1.0 + uDistort.w, 0.05) - 1.0);
    // Ripple: two layers of moving noise, drifting upward like heat.
    if (uDistortRipple.x > 0.0) {
      vec2 q = gl_FragCoord.xy / max(uDistortRipple.y, 1.0);
      float t = uTime * uDistortRipple.z;
      vec2 rise = vec2(0.0, -uTime * uDistortRipple.w);
      vec2 r = vec2(noise(q + rise + vec2(t, 0.37 * t)), noise(q + rise + vec2(11.3 - 0.41 * t, 5.7 + t))) * 2.0 - 1.0;
      r = r * 0.7 + (vec2(noise(q * 2.3 + rise * 2.0 + vec2(-t, 3.1)), noise(q * 2.3 + rise * 2.0 + vec2(7.9, 1.3 * t))) * 2.0 - 1.0) * 0.3;
      off += r * uDistortRipple.x / max(uResolution, vec2(1.0));
    }
    // Cursor lens: a soft bulge (or pinch) under the cursor, and the glass dragged along.
    if (uDistortCursor.w != 0.0 || dot(uDistortDrag, uDistortDrag) > 0.0) {
      vec2 dc = (p - uDistortCursor.xy) / hero;
      float fall = 1.0 - smoothstep(0.0, 1.0, length(dc) / max(uDistortCursor.z * 0.01, 0.001));
      fall *= fall;
      off -= (p - uDistortCursor.xy) * uDistortCursor.w * 0.5 * fall;
      off -= uDistortDrag * fall;
    }
    // Blocks: a share of blocks pinned to the screen slide sideways, changing a few times a second.
    if (uDistortBlocks.x > 0.0) {
      vec2 cell = floor(gl_FragCoord.xy / max(uDistortBlocks.yz, vec2(1.0)));
      float epoch = floor(uTime * uDistortRate);
      vec2 seed = cell + vec2(epoch * 7.31, epoch * 3.17);
      if (hash(seed) < uDistortBlocks.w) off.x += (hash(seed + 19.7) * 2.0 - 1.0) * uDistortBlocks.x / max(uResolution.x, 1.0);
    }
    off *= w * uDistort.x;
    visorFringe *= w * uDistort.x;
    // Never read from outside the glass: the further out the point read from, the less it moves.
    if (uDistortLens.w > 0.5) {
      float inside = masksAt(p + off).glass;
      off *= inside;
      visorFringe *= inside;
    }
    touchUv = p + off;
    visorShift = off;
  }

  // The face rig's parts drawn over the picture, for placing them (rigShow): each part's size
  // as a ring, the mouth corner as a dot.
  // Face mesh: faint lines of a grid that wraps her face, around the cursor (see meshOn). Read at
  // touchUv, where the skin is after the touch, so pulling her skin stretches them.
  vec3 meshOverlay(vec3 color) {
    if (uMesh.w <= 0.0 || uStack < 0.5) return color;
    float aspect = uResolution.x / uResolution.y;
    float r = max(uMesh.z, 1e-4);
    float dist = length((vUv - uMesh.xy) * vec2(aspect, 1.0));
    if (dist > r) return color;
    float fall = 1.0 - smoothstep(r * (1.0 - uMeshLook.x), r, dist);
    vec2 p = touchUv;
    // Only on her face: the face area moved back to frame 0 by its track, or her silhouette.
    float area = 0.0;
    if (uMeshLook.z > 1.5) {
      // The rig's painted masks (the parts that are on), where her skin is, each with its own
      // softness and its place on her through the breathe.
      vec2 q = (p - 0.5) * uCover + 0.5;
      for (int i = 0; i < ${RIG_PARTS.length}; i++) {
        if (uRigA[i].w < 0.5 || uMeshAvoid[i] > 0.5) continue;
        area = max(area, rigWeight(q, uRigA[i], uRigD[i], uRigM[i], uRigN[i]));
      }
    } else if (uMeshLook.z > 0.5) {
      vec2 q = (p - 0.5) * uCover + 0.5;
      vec2 k = vec2(uMeshTurn.w, 1.0);
      vec2 o = (q - uMeshArea.xy - uMeshArea.zw) * k;
      o = vec2(uMeshTurn.x * o.x - uMeshTurn.y * o.y, uMeshTurn.y * o.x + uMeshTurn.x * o.y) / max(uMeshTurn.z, 0.01);
      area = texture2D(uMeshMask, uMeshArea.xy + o / k).a;
    } else {
      area = mattesAt(p).r;
    }
    if (area <= 0.001) return color;
    // Kept clear of the listed parts (nose, lips): fully gone on them and fading in over
    // uMeshClear.x away from them. Their nearness is the part's weight read on rings around
    // the point, each ring further out counting less.
    if (uMeshClear.y > 0.5 && uMeshLook.z > 0.5) {
      vec2 q = (p - 0.5) * uCover + 0.5;
      vec2 k = vec2(uRigC.z, 1.0);
      float near = 0.0;
      for (int i = 0; i < ${RIG_PARTS.length}; i++) {
        if (uMeshAvoid[i] < 0.5) continue;
        near = max(near, rigWeight(q, uRigA[i], uRigD[i], uRigM[i], uRigN[i]));
        for (int ring = 1; ring <= 3; ring++) {
          float t = float(ring) / 3.0;
          float rad = uMeshClear.x * t;
          for (int j = 0; j < 8; j++) {
            float ang = float(j) * 0.7853982 + t * 0.4;
            vec2 o = vec2(cos(ang), sin(ang)) * rad / k;
            near = max(near, rigWeight(q + o, uRigA[i], uRigD[i], uRigM[i], uRigN[i]) * (1.0 - t + 1.0 / 6.0));
          }
        }
      }
      area *= 1.0 - smoothstep(0.0, 0.85, near);
      if (area <= 0.001) return color;
    }
    // The grid on her surface: hero heights, shifted by the depth so the lines curve over her
    // forms, as a scanner's projected grid does.
    float depth = uMeshSmooth > 0.5 ? smoothDepth(p, uMeshSmooth / uResolution) : depthAt(p);
    vec2 g = (vec2(p.x * aspect, p.y) + vec2(0.6, 1.0) * depth * uMeshGrid.w) / max(uMeshGrid.x, 1e-4);
    float pxCell = max(uMeshGrid.x * uMeshLook.w, 1.0);
    float halfW = 0.5 * uMeshGrid.y / pxCell;
    float aa = 1.0 / pxCell;
    float across = 1.0 - smoothstep(halfW, halfW + aa, abs(fract(g.y + 0.5) - 0.5));
    float down = (1.0 - smoothstep(halfW, halfW + aa, abs(fract(g.x + 0.5) - 0.5))) * uMeshGrid.z;
    float line = max(across, down);
    // Brighter where her surface faces the light (top left, toward the viewer), fainter away.
    vec3 n = normalize(vec3(-slopeAt(p) * uCover.y, 1.0));
    float facing = clamp(dot(n, normalize(vec3(-0.45, 0.6, 0.65))), 0.0, 1.0);
    float shade = mix(1.0, 0.25 + 1.1 * facing, uMeshLook.y);
    float a = clamp(line * fall * area * uMesh.w * shade, 0.0, 1.0);
    return color + (1.0 - color) * a;
  }

  vec3 rigOverlay(vec3 color, vec2 p) {
    if (uRigC.w < 0.5 || uStack < 0.5) return color;
    vec2 q = (p - 0.5) * uCover + 0.5;
    vec2 k = vec2(uRigC.z, 1.0);
    float px = uCover.y / uResolution.y; // one device px in picture heights
    for (int i = 0; i < ${RIG_PARTS.length}; i++) {
      vec4 A = uRigA[i];
      if (A.w < 0.5) continue;
      float r = rigArea(q, uRigA[i], uRigD[i]);
      float ring = uRigD[i].w > 0.5 ? 0.0 : 1.0 - smoothstep(1.0 * px, 2.5 * px, abs(r - 1.0) * A.z * 0.8);
      // A masked part: its area tinted.
      if (uRigD[i].w > 0.5) color = mix(color, vec3(1.0, 0.25, 0.2), rigWeight(q, uRigA[i], uRigD[i], uRigM[i], uRigN[i]) * 0.45);
      vec2 d = (q - A.xy) * k;
      float dot0 = 1.0 - smoothstep(2.0 * px, 4.0 * px, length(d));
      // The path: a line from the centre along its direction, half the part's size each way.
      vec2 dir = uRigE[i].xy;
      float along = dot(d, dir);
      float path = (1.0 - smoothstep(0.8 * px, 2.0 * px, abs(dot(d, vec2(-dir.y, dir.x)))))
        * step(abs(along), A.z * 0.6) * step(0.001, dot(dir, dir));
      color = mix(color, vec3(1.0, 0.25, 0.2), max(ring, dot0) * 0.9);
      color = mix(color, vec3(1.0, 0.85, 0.2), path * 0.9);
    }
    float c = length((q - uRigC.xy) * k);
    color = mix(color, vec3(0.2, 1.0, 0.5), (1.0 - smoothstep(3.0 * px, 5.0 * px, c)) * 0.9);
    return color;
  }

  vec3 picture(vec4 use, out vec2 uv, inout float dim) {
    uv = touchUv;
    if (use.x > 0.0 && (uTearShift > 0.0 || uRoll > 0.0 || uRollPos > 0.0)) {
      float tornDim = 1.0;
      uv = mix(touchUv, tear(touchUv, tornDim), use.x);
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
    if (dot(visorFringe, visorFringe) > 0.0) {
      color.r = sampleAt(uv + shift + visorFringe).r;
      color.b = sampleAt(uv - shift - visorFringe).b;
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
    touchWarp(parallax(vUv));
    visorWarp();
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
    vec3 outColor = rigOverlay(meshOverlay(color * dim * touchShade), vUv);
    if (uOutDither > 0.0) outColor = clamp(outColor + ign(gl_FragCoord.xy + 0.5) * uOutDither / 255.0, 0.0, 1.0);
    gl_FragColor = vec4(outColor, alpha);
  }
`;

/* Visor display cell pass: one texel per display cell (see displayOn). r: her face signal at
   the cell, smeared down the column and lagging behind her (displayLag); g: the brightness her
   face and the drifting patches give the cell, lighting up fast and fading slowly (displayRise,
   displayFade); b: the cell's lit value, the streams (never smeared) times that brightness.
   Ping-pong between two targets, each reading the last. */
const displaySource = `
  precision highp float;
  uniform sampler2D uVideo;
  uniform sampler2D uPrev;
  uniform vec2 uGrid; // columns, rows
  uniform vec2 uCellPx; // one cell, device px
  uniform vec2 uRes; // the canvas, device px
  uniform vec4 uGeo; // the lines' turn (cos, sin) and the grid's half size, device px
  uniform vec2 uCover;
  uniform float uPaneEdge;
  ${STACK_GLSL}
  uniform vec4 uStream; // speed (cells per second), run, period (cells), time
  uniform vec4 uFace; // black, white, gain, vertical blur (cells)
  uniform vec4 uLevel; // base, densify, dither, drops
  uniform vec4 uShimmer; // amount, size (columns), speed, a cell's height over its width
  uniform vec3 uContour; // amount, step, width (share of the step)
  uniform vec3 uRate; // this frame's share for the lag, the rise, the fade
  varying vec2 vUv;
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  // A point in the grid (cells, the grid turned with the lines) to the screen (0 to 1).
  vec2 gridToScreen(vec2 g) {
    vec2 d = g * uCellPx - uGeo.zw;
    return (vec2(uGeo.x * d.x + uGeo.y * d.y, -uGeo.y * d.x + uGeo.x * d.y) + uRes * 0.5) / uRes;
  }
  void main() {
    vec2 cell = floor(vUv * uGrid);
    // Her face here, smeared down the column: brightness inside the face matte, averaged over
    // a few cells up and down.
    float face = 0.0;
    float weight = 0.0;
    for (int i = -4; i <= 4; i++) {
      float w = exp(-float(i * i) / 8.0);
      vec2 screen = gridToScreen(cell + vec2(0.5, 0.5 + float(i) / 4.0 * uFace.w));
      vec2 p = (screen - 0.5) * uCover + 0.5;
      if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) continue;
      vec3 c = texture2D(uVideo, stackUv(p, 0.0, uPaneEdge)).rgb;
      float matte = texture2D(uVideo, stackUv(p, 1.0, uPaneEdge)).g;
      float l = clamp((dot(c, vec3(0.299, 0.587, 0.114)) - uFace.x) / max(uFace.y - uFace.x, 0.001), 0.0, 1.0);
      face += l * matte * w;
      weight += w;
    }
    face = weight > 0.0 ? face / weight : 0.0;
    // Her face's depth contours: rings of equal depth inside the face matte, so her brow, eye
    // sockets and nose read as bands of brighter streams.
    if (uContour.x > 0.0) {
      vec2 p = (gridToScreen(cell + 0.5) - 0.5) * uCover + 0.5;
      if (p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0) {
        float depth = texture2D(uVideo, stackUv(p, 2.0, uPaneEdge)).g;
        float matte = texture2D(uVideo, stackUv(p, 1.0, uPaneEdge)).g;
        float f = fract(depth / max(uContour.y, 0.001));
        float ring = 1.0 - smoothstep(0.0, max(uContour.z, 0.01), min(f, 1.0 - f) * 2.0);
        face = max(face, ring * matte * uContour.x);
      }
    }
    vec4 prev = texture2D(uPrev, vUv);
    float dither = (hash(vUv * 917.0 + uStream.w * 13.0) - 0.5) * uLevel.z;
    float lagged = clamp(mix(prev.r, face, uRate.x) + dither, 0.0, 1.0);
    // Slow drifting patches over the whole display (the liquid crystal), round on screen.
    vec2 np = vec2(cell.x, cell.y * uShimmer.w) / max(uShimmer.y, 1.0);
    float t = uStream.w * uShimmer.z;
    float patches = noise(np + vec2(t * 0.7, -t)) * 0.65 + noise(np * 2.1 - vec2(t, t * 0.4) + 9.0) * 0.35;
    float shimmer = smoothstep(0.35, 0.9, patches) * uShimmer.x;

    // The column's stream: runs moving down, each column at its own speed and phase.
    float column = cell.x;
    float speed = uStream.x * mix(0.5, 1.0, hash(vec2(column, 3.1)));
    float period = max(uStream.z * mix(0.7, 1.3, hash(vec2(column, 7.7))), 1.0);
    float pos = (cell.y + uStream.w * speed) / period + hash(vec2(column, 1.3));
    float seg = floor(pos);
    float along = fract(pos); // 0 at the run's leading (lower) end
    float run = clamp(uStream.y + lagged * uLevel.y, 0.02, 1.0);
    // Some runs are short near white drops.
    float drop = step(1.0 - uLevel.w, hash(vec2(column, seg) + 5.3));
    run = mix(run, min(run, 0.18), drop);
    // Soft ends: bright at the leading (lower) end, fading up the tail.
    float lit = smoothstep(0.0, 0.04, along) * (1.0 - smoothstep(run * 0.6, run, along));
    float bright = mix(0.3, 1.0, hash(vec2(column, seg))) * mix(1.0, 0.4, along / run);
    bright = mix(bright, 1.6, drop);
    // The brightness her face and the patches give this cell, lighting up fast and fading
    // slowly (the afterglow), so bright areas trail her; the streams run through it unsmeared.
    float level = clamp(uLevel.x + lagged * uFace.z + shimmer, 0.0, 2.0) * 0.5;
    float k = level > prev.g ? uRate.y : uRate.z;
    float envelope = clamp(mix(prev.g, level, k) + dither, 0.0, 1.0);
    float value = clamp(lit * bright * envelope * 2.0, 0.0, 1.0);
    gl_FragColor = vec4(lagged, envelope, value, 1.0);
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
  const time = sequenceTime();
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
  if (isWebGL2) pairs.push([lensVertexSource, lensHorizontalSource], [lensVertexSource, lensFinalSource], [lensVertexSource, focusSource], [vertexSource, displaySource]);
  // They compile in the background (core/gl-programs.js), during the preloader, which counts them.
  const started = new Map(pairs.map(([vertexText, fragmentText]) => [fragmentText, startProgram(gl, vertexText, fragmentText, 'position')]));

  // The scene's state, followed from now: the build below may only run after these events.
  document.addEventListener('preloader:complete', () => { scene.awakening = true; });
  document.addEventListener('hero:follow', (event) => { if (event.detail.active) scene.awakening = false; });
  // A toggle while a page is open over the index waits for the index to show (as hero-video.js).
  let menuWhilePaused = null;
  const onMenu = (open) => {
    if (open === scene.menuOpen) return;
    scene.menuOpen = open;
    if (!scene.menuOpen) scene.awakening = true; // closing the menu replays the awaken
  };
  document.addEventListener('menu:toggle', (event) => {
    if (site.paused) menuWhilePaused = event.detail.open;
    else onMenu(event.detail.open);
  });
  onSitePause((paused) => {
    if (paused || menuWhilePaused === null) return;
    onMenu(menuWhilePaused);
    menuWhilePaused = null;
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
    'uCursorY', 'uSplit', 'uInterlace', 'uInterlaceRows', 'uStack', 'uPaneEdge', 'uGrade', 'uGradeColor', 'uBackdrop', 'uBg', 'uBgTint', 'uBgGradA', 'uBgGradB', 'uBgGrad', 'uBgGradLook', 'uBgReplace', 'uBgReplaceLook', 'uBgReplaceA', 'uBgReplaceB', 'uBgReplacePos', 'uOutDither', 'uLight', 'uReveal',
    'uRevealSat', 'uRevealMode', 'uVisorView', 'uGlassGrade', 'uGlassBlend', 'uGlassUse', 'uGlassOwn',
    'uDarken', 'uGlassAbove', 'uGlassMaskA', 'uGlassMaskB', 'uFieldOn', 'uFieldSigma', 'uFieldToPct', 'uPctToField',
    'uMaskA', 'uMaskB', 'uMaskC', 'uLensMask', 'uPixGrid', 'uPixObj', 'uPixReach', 'uPixLook', 'uPixColor', 'uParallax', 'uDistort', 'uDistortLens', 'uDistortRipple', 'uDistortBlocks', 'uDistortRate', 'uDistortCursor', 'uDistortDrag', 'uDisplayGrid', 'uDisplayGeo', 'uDisplayWave', 'uDisplayDrift', 'uDisplayCurve', 'uDisplayCentre', 'uDisplayEdge', 'uDisplayLook', 'uDisplayGlow', 'uDisplayMaskA', 'uDisplayMaskB', 'uDisplayLow', 'uDisplayMid', 'uDisplayHigh', 'uDisplayKeep', 'uTouch', 'uTouchPush', 'uTouchSkin', 'uRigA', 'uRigB', 'uRigC', 'uRigD', 'uRigM', 'uRigN', 'uRigE', 'uRigOn', 'uTouchParts', 'uRigFeather', 'uRigTouch', 'uRigGrab', 'uMesh', 'uMeshGrid', 'uMeshLook', 'uMeshArea', 'uMeshTurn', 'uMeshSmooth', 'uMeshAvoid', 'uMeshClear', 'uTrailMap', 'uTrailOn', 'uTrailObj', 'uTrailColor', 'uRelight', 'uRelightPos', 'uRelightGeo', 'uRelightShadow', 'uRelightColor', 'uRelightSmooth', 'uRelightBaked', 'uRelightSize', 'uRelightMask', 'uHelmet', 'uHelmetPos', 'uReflect', 'uReflectPos', 'uReflectShape', 'uReflectLook', 'uReflectWarp', 'uReflectWave', 'uReflectGlitch', 'uReflectForm', 'uReflectBend', 'uReflectCentre', 'uReflectWrap', 'uFresnel', 'uFresnelLook', 'uRelightMaskColor', 'uRelightAim', 'uRelightBelow', 'uRelightMaskShape', 'uRelightBlur', 'uRelightBlurNoise', 'uGlassShape', 'uGlassNoise', 'uFaceShape', 'uFaceNoise', 'uFaceSigma', 'uMaskCast', 'uRimBand', 'uMatteLevels', 'uMaskSource', 'uFxAll', 'uFxMaskA', 'uFxMaskB', 'uLayerColor', 'uLayerMaskA', 'uLayerMaskB', 'uLayerOpt', 'uLayerTouch', 'uLayerReach', 'uLightAvoid', 'uLayerAvoid', 'uLayerAvoidLook', 'uLayerAvoidBlur', 'uLayerFar', 'uLayerFarSoft'].forEach((name) => {
    uniform[name] = gl.getUniformLocation(program, name);
  });
  gl.uniform1i(gl.getUniformLocation(program, 'uMaskField'), 4);
  gl.uniform1i(gl.getUniformLocation(program, 'uPixTrail'), 5);
  gl.uniform1i(gl.getUniformLocation(program, 'uTrail'), 6);
  gl.uniform1i(gl.getUniformLocation(program, 'uTouchMask'), 7);
  gl.uniform1i(gl.getUniformLocation(program, 'uDisplay'), 8);
  gl.uniform1i(gl.getUniformLocation(program, 'uRigMask'), 10);
  gl.uniform1i(gl.getUniformLocation(program, 'uHelmetTex'), 11);
  gl.uniform1i(gl.getUniformLocation(program, 'uReflectTex'), 13);
  gl.uniform1i(gl.getUniformLocation(program, 'uMeshMask'), 12);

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

  // Same box as the video. It goes first in the
  // container so it stacks where the video did: under the dark overlay and the grain.
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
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
    // Over the nav bar and the header's controls (and anything with its own cursor mode), nothing
    // beneath answers: her face isn't touched there. Not the header's empty strip, which spans the
    // top of the visor.
    overNav = event.target instanceof Element
      && event.target.closest('.navbar-container, header .nav-element, header .resume-button, header a, header button, [data-cursor]') !== null;
    // With a page open over the index (core/site.js) the pointer counts as gone too.
    if (site.paused || (event.target instanceof Element && event.target.closest('[data-hero-ignore]'))) {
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
  onSitePause((paused) => {
    if (!paused) return;
    cursorInside = false;
    lastPointer = null;
  });
  let pointerOutside = false; // the cursor has left the window (not just gone over a panel)
  let overScrollbar = false; // the pointer is over the page's scrollbar (see steerLight)
  let overNav = false; // the pointer is over the nav bar or a header control: the face's touch, steering and the cursor's touch look ignore it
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
    if (site.paused) return;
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
    // Its alpha is how strongly the light is tinted (0 plain white light).
    const lightTint = hexAlpha(params.relightColor || '#ffffff');
    gl.uniform3fv(uniform.uRelightColor, hexColor(params.relightColor || '#ffffff').map((v) => 1 + (v - 1) * lightTint));
    gl.uniform1f(uniform.uRelightSmooth, Math.max(1, (Number(params.relightSmooth) || 1) * pixelRatio));
    gl.uniform1f(uniform.uRelightBaked, params.relightBaked === false ? 0 : 1);
    gl.uniform1f(uniform.uRelightSize, Math.max(0, Number(params.relightSize) || 0));
    gl.uniform2f(uniform.uRelightMaskShape, Math.max(0, Number(params.relightMaskSpecular) || 0), Math.max(0.05, Number(params.relightMaskCurve) || 1));
    gl.uniform4f(uniform.uRelightBlur, Math.max(0, Number(params.relightMaskBlur) || 0) * pixelRatio,
      Math.min(16, Math.max(1, Math.round(Number(params.relightMaskBlurSamples) || 10))),
      Math.min(1, Math.max(0, (Number(params.relightMaskBlurTop) || 0) / 100)), Math.max(0.001, (Number(params.relightMaskBlurFeather) || 0) / 100));
    gl.uniform2f(uniform.uRelightBlurNoise, Math.min(1, Math.max(0, Number(params.relightMaskBlurNoise) || 0)),
      params.relightMaskBlurAnimate === true ? (Math.floor(gsap.ticker.time * 30) * 7.31) % 997 : 0);
    const tilt = Math.min(89, Math.max(0, Number(params.relightTilt) || 0));
    const below = Math.min(89, Math.max(0, Number.isFinite(Number(params.relightTiltBelow)) ? Number(params.relightTiltBelow) : tilt));
    gl.uniform1f(uniform.uRelightBelow, tilt > 0 ? Math.min(1, below / tilt) : 1);
    gl.uniform4f(uniform.uRelightAim, params.relightAim === 'aimed by the cursor' ? 1 : 0,
      (Math.min(89, Math.max(0, Number(params.relightTilt) || 0)) * Math.PI) / 180, params.relightAimFlip === true ? -1 : 1,
      params.relightLeave === 'fade out' ? lightPresence.v : 1);
    gl.uniform4f(uniform.uRelightMask, Math.max(0, RELIGHT_MODES.indexOf(params.relightMode)),
      Number(params.relightMaskFrom) || 0, Number(params.relightMaskTo) || 0, params.relightMaskAbove === true ? 1 : 0);
    gl.uniform4f(uniform.uRelightMaskColor, 2 ** (Number(params.relightMaskExposure) || 0), Math.max(0, Number(params.relightMaskSaturation) || 0),
      Math.min(1, Math.max(0, Number(params.relightMaskTone) || 0)), Math.min(1, Math.max(0, Number(params.relightMaskSurface) || 0)));
    lightShown = { ...lightPos };
  };
  // Helmet reveal: the mask trails the cursor (canvas 0 to 1 from the top left) and fades in and
  // out with it; when it comes back after fading out it starts where the cursor is.
  const helmet = { x: 0.5, y: 0.5, presence: 0, shown: '' };
  const helmetLevel = () => {
    if (!helmetReady || !frameStacked || params.helmetOn !== true || !finePointer.matches) return 0;
    const held = params.helmetWhere === 'every frame' ? 1 : heldness();
    return Math.min(1, Math.max(0, Number(params.helmetAmount) || 0)) * held;
  };
  const steerHelmet = (dt) => {
    const box = canvas.getBoundingClientRect();
    const inside = helmetLevel() > 0 && cursorInside && pointerClient && box.width > 0 && box.height > 0;
    if (inside) {
      const tx = (pointerClient.x - box.left) / box.width;
      const ty = (pointerClient.y - box.top) / box.height;
      if (helmet.presence < 0.01) { helmet.x = tx; helmet.y = ty; }
      const ease = 1 - Math.exp(-dt / Math.max(0.01, Number(params.helmetLag) || 0));
      helmet.x += (tx - helmet.x) * ease;
      helmet.y += (ty - helmet.y) * ease;
      if (Math.abs(tx - helmet.x) < 1e-4) helmet.x = tx;
      if (Math.abs(ty - helmet.y) < 1e-4) helmet.y = ty;
    }
    const time = Math.max(0.01, Number(inside ? params.helmetFadeIn : params.helmetFadeOut) || 0.01);
    helmet.presence = Math.min(1, Math.max(0, helmet.presence + ((inside ? 1 : -1) * dt) / time));
  };
  const helmetShown = () => helmetLevel() * helmet.presence * helmet.presence * (3 - 2 * helmet.presence);
  const helmetUniforms = () => {
    const level = helmetShown();
    gl.uniform4f(uniform.uHelmet, level, 2 ** (Number(params.helmetExposure) || 0), params.helmetAbove === true ? 1 : 0,
      Math.max(0, GLASS_BLENDS.indexOf(params.helmetBlend)));
    gl.uniform4f(uniform.uHelmetPos, helmet.x, 1 - helmet.y, Math.max(0.001, Number(params.helmetRadius) || 0),
      Math.min(1, Math.max(0.001, Number(params.helmetFeather) || 0)));
    helmet.shown = `${helmet.x},${helmet.y},${level}`;
  };
  // Redraw while it moves or fades (not while it sits still or stays hidden).
  // Visor distortion: the cursor lens trails the cursor (canvas 0 to 1 from the top left) and a
  // damped spring trails the lens, so moving drags the glass and it springs back.
  const distort = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, vx: 0, vy: 0, presence: 0, shown: '' };
  const distortLevel = () => (frameStacked ? strength('distort') : 0);
  const steerDistort = (dt) => {
    const box = canvas.getBoundingClientRect();
    const inside = distortLevel() > 0 && cursorInside && pointerClient && finePointer.matches && box.width > 0 && box.height > 0;
    if (inside) {
      const tx = (pointerClient.x - box.left) / box.width;
      const ty = (pointerClient.y - box.top) / box.height;
      if (distort.presence < 0.01) Object.assign(distort, { x: tx, y: ty, sx: tx, sy: ty, vx: 0, vy: 0 });
      const ease = 1 - Math.exp(-dt / Math.max(0.01, Number(params.distortCursorLag) || 0));
      distort.x += (tx - distort.x) * ease;
      distort.y += (ty - distort.y) * ease;
    }
    const k = (2 * Math.PI * Math.max(0.1, Number(params.distortSpring) || 2.5)) ** 2;
    const damping = 2 * (1 - Math.min(0.95, Math.max(0, Number(params.distortBounce) || 0))) * Math.sqrt(k);
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const h = dt / steps;
      distort.vx += (k * (distort.x - distort.sx) - damping * distort.vx) * h;
      distort.vy += (k * (distort.y - distort.sy) - damping * distort.vy) * h;
      distort.sx += distort.vx * h;
      distort.sy += distort.vy * h;
    }
    if (Math.abs(distort.x - distort.sx) < 1e-5 && Math.abs(distort.vx) < 1e-4) { distort.sx = distort.x; distort.vx = 0; }
    if (Math.abs(distort.y - distort.sy) < 1e-5 && Math.abs(distort.vy) < 1e-4) { distort.sy = distort.y; distort.vy = 0; }
    distort.presence = Math.min(1, Math.max(0, distort.presence + ((inside ? 1 : -1) * dt) / (inside ? 0.25 : 0.6)));
  };
  const distortValues = () => {
    const level = distortLevel();
    const n = (key, fallback = 0) => { const v = Number(params[key]); return Number.isFinite(v) ? v : fallback; };
    const fade = distort.presence * distort.presence * (3 - 2 * distort.presence);
    return {
      level,
      cursor: n('distortCursor') * fade,
      drag: Math.max(0, n('distortDrag')) * fade,
      ripple: Math.max(0, n('distortRipple')) * pixelRatio,
      blocks: Math.max(0, n('distortBlocks')) * pixelRatio,
    };
  };
  const distortUniforms = () => {
    const v = distortValues();
    const n = (key, fallback = 0) => { const x = Number(params[key]); return Number.isFinite(x) ? x : fallback; };
    gl.uniform4f(uniform.uDistort, v.level, n('distortRefract'), Math.max(0.1, n('distortReach', 5)), n('distortMagnify'));
    gl.uniform4f(uniform.uDistortLens, n('distortX', 0.5), 1 - n('distortY', 0.45), Math.max(0, n('distortFringe')),
      params.distortKeepInside === false ? 0 : 1);
    gl.uniform4f(uniform.uDistortRipple, v.ripple, Math.max(1, n('distortRippleSize', 90)) * pixelRatio, n('distortRippleSpeed', 0.4),
      n('distortRippleRise', 0.3));
    gl.uniform4f(uniform.uDistortBlocks, v.blocks, Math.max(1, n('distortBlockW', 90)) * pixelRatio,
      Math.max(1, n('distortBlockH', 18)) * pixelRatio, Math.min(1, Math.max(0, n('distortBlockShare', 0.12))));
    gl.uniform1f(uniform.uDistortRate, Math.max(0, n('distortBlockRate', 5)));
    gl.uniform4f(uniform.uDistortCursor, distort.x, 1 - distort.y, Math.max(0.1, n('distortCursorRadius', 12)), v.cursor);
    gl.uniform2f(uniform.uDistortDrag, (distort.x - distort.sx) * v.drag, -(distort.y - distort.sy) * v.drag);
    distort.shown = `${v.level},${v.cursor},${v.drag},${distort.x},${distort.y},${distort.sx},${distort.sy}`;
  };
  // Redraw every tick while it animates (ripple, blocks) or the cursor lens moves or fades.
  const distortMoving = () => {
    const v = distortValues();
    if (v.level <= 0) return distort.shown !== '' && !distort.shown.startsWith('0,');
    if ((v.ripple > 0 && Number(params.distortRippleSpeed) !== 0) || (v.blocks > 0 && Number(params.distortBlockRate) > 0)) return true;
    return `${v.level},${v.cursor},${v.drag},${distort.x},${distort.y},${distort.sx},${distort.sy}` !== distort.shown;
  };
  const helmetMoving = () => `${helmet.x},${helmet.y},${helmetShown()}` !== helmet.shown && (helmetShown() > 0 || !helmet.shown.endsWith(',0'));
  // Helmet reveal: the still (texture unit 11), loaded once.
  let helmetReady = false;
  {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.activeTexture(gl.TEXTURE0);
    const image = new Image();
    image.onload = () => {
      if (gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE11);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.activeTexture(gl.TEXTURE0);
      helmetReady = true;
      drawWanted = true;
    };
    image.onerror = () => {};
    image.src = HELMET_REVEAL_FILE;
  }
  // Visor reflection: the text drawn into a canvas (the title's font, size 256 px, its color,
  // softened by the blur) and uploaded to texture unit 13; redrawn when the text, color or blur change.
  const reflectTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE13);
  gl.bindTexture(gl.TEXTURE_2D, reflectTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.activeTexture(gl.TEXTURE0);
  const reflect = { key: '', aspect: 4, fontReady: false, shown: '', presence: 0 };
  // Scrolling up (reflectWhen): its presence eases toward 1 while the page last scrolled up.
  gsap.ticker.add((time, deltaMs) => {
    const want = params.reflectWhen === 'always' || heroReturn.returning ? 1 : 0;
    if (reflect.presence === want) return;
    const step = Math.min(0.1, Math.max(0, (deltaMs || 0) / 1000)) / Math.max(0.01, Number(params.reflectSwitch) || 0.01);
    reflect.presence = want > reflect.presence ? Math.min(1, reflect.presence + step) : Math.max(0, reflect.presence - step);
  });
  if (document.fonts?.load) document.fonts.load('400 256px Berghan').then(() => { reflect.fontReady = true; reflect.key = ''; drawWanted = true; }, () => { reflect.fontReady = true; });
  else reflect.fontReady = true;
  const reflectText = () => String(params.reflectText || document.querySelector('.intro-title')?.textContent || 'SHUGART').trim().toUpperCase();
  const updateReflectTexture = () => {
    const blur = Math.max(0, Number(params.reflectBlur) || 0);
    const key = `${reflectText()}|${params.reflectColor}|${blur}|${reflect.fontReady}`;
    if (key === reflect.key || gl.isContextLost()) return;
    reflect.key = key;
    const size = 256;
    const pad = Math.ceil(blur * 3) + 16;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const font = `400 ${size}px Berghan, "Aspekta", sans-serif`;
    g.font = font;
    if ('letterSpacing' in g) g.letterSpacing = `${(-4.2 / 320) * size}px`; // the title's tracking
    const width = Math.ceil(g.measureText(reflectText()).width);
    c.width = width + pad * 2;
    c.height = Math.ceil(size * 1.05) + pad * 2;
    g.font = font;
    if ('letterSpacing' in g) g.letterSpacing = `${(-4.2 / 320) * size}px`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = /^#[\da-f]{6}/i.test(String(params.reflectColor)) ? String(params.reflectColor).slice(0, 7) : '#bb3838';
    if (blur > 0) g.filter = `blur(${blur}px)`;
    g.fillText(reflectText(), c.width / 2, c.height / 2 + size * 0.04);
    reflect.aspect = c.width / c.height;
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D, reflectTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.activeTexture(gl.TEXTURE0);
  };
  // Its strength: the drive, times the frame range's window (faded at both ends).
  // The Fresnel's frame range (reflectFresnelFrom to reflectFresnelTo, faded over reflectFresnelFade).
  const fresnelFrames = () => {
    const frame = video.currentTime * FPS;
    const fade = Math.max(0, Number(params.reflectFresnelFade) || 0);
    const from = Number(params.reflectFresnelFrom) || 0;
    const to = Number(params.reflectFresnelTo) || 0;
    const edge = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
    if (fade <= 0) return frame >= from && frame <= to + 1 ? 1 : 0;
    return edge((frame - (from - fade)) / fade) * (1 - edge((frame - (to + 1)) / fade));
  };
  const reflectLevel = () => {
    if (!frameStacked) return 0;
    const level = strength('reflect');
    if (level <= 0) return 0;
    const frame = video.currentTime * FPS; // the footage's own rate (30 read the last frame as past 309)
    const fade = Math.max(0.001, Number(params.reflectFade) || 0);
    const from = Number(params.reflectFrom) || 0;
    const to = Number(params.reflectTo) || 0;
    const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
    const p = reflect.presence;
    let window;
    if (params.reflectStart === 'frame') {
      const out = params.reflectUntil === 'the To frame' ? 1 - smooth((frame - to) / fade) : 1;
      window = smooth((frame - (from - fade)) / fade) * out;
    } else {
      // From a place on the page, until the hero is off screen (it stops drawing then).
      const scrollFade = Math.max(0.001, Number(params.reflectFadeScroll) || 0);
      window = smooth((scrollClock() - ((Number(params.reflectFromScroll) || 0) - scrollFade)) / scrollFade);
    }
    if (params.reflectDuringTurn !== false && heroTurn.active) window = 1;
    // The start and stop frames, always.
    {
      const span = Math.max(0, Number(params.reflectFrameFade) || 0);
      const start = Number(params.reflectStartFrame) || 0;
      const stop = Number(params.reflectStopFrame ?? 309);
      if (span <= 0) window *= frame >= start && frame <= stop + 1 ? 1 : 0;
      else window *= smooth((frame - (start - span)) / span) * (1 - smooth((frame - (stop + 1)) / span));
    }
    return level * p * p * (3 - 2 * p) * window;
  };
  const reflectUniforms = (cover) => {
    const level = reflectLevel() * Math.min(1, Math.max(0, Number(params.reflectOpacity) || 0));
    if (level > 0) updateReflectTexture();
    const pane = stackPane(video, 0);
    const paneAspect = pane.width / Math.max(1, pane.height);
    const halfW = (Math.max(0.01, Number(params.reflectSize) || 0.3) * paneAspect) / 2; // pane heights
    gl.uniform4f(uniform.uReflect, level, 2 ** (Number(params.reflectExposure) || 0), params.reflectAbove === true ? 1 : 0,
      Math.max(0, GLASS_BLENDS.indexOf(params.reflectBlend)));
    // The title's parallax (reflectFollow), from screen px to the pane's height.
    const coverY = heroFit(canvas, pane.width, pane.height).cover[1];
    const paneOnScreen = Math.max(1, (canvas.clientHeight || canvas.height) / Math.max(0.01, coverY));
    const follow = ((Number(params.reflectFollow) || 0) * heroTitleMotion.relative) / paneOnScreen;
    reflect.follow = follow;
    Object.assign(reflectView, { level, follow, aspect: reflect.aspect, cover: heroFit(canvas, pane.width, pane.height).cover, pane: paneAspect });
    gl.uniform4f(uniform.uReflectPos, Number(params.reflectX ?? 0.5), 1 - (Number(params.reflectY ?? 0.3) + follow), halfW, halfW / Math.max(0.1, reflect.aspect));
    gl.uniform4f(uniform.uReflectShape, Number(params.reflectCurve) || 0, Number(params.reflectArc) || 0,
      ((Number(params.reflectAngle) || 0) * Math.PI) / 180, params.reflectMirror === false ? 0 : 1);
    gl.uniform4f(uniform.uReflectLook, Math.max(0, Number(params.reflectFringe) || 0) * 2, Math.max(0, Number(params.reflectRim) || 0),
      Math.max(0.01, Number(params.reflectRimWidth) || 0), paneAspect);
    const num = (key) => Number(params[key]) || 0;
    gl.uniform4f(uniform.uReflectWarp, Math.max(0, num('reflectWarp')), Math.max(0.01, num('reflectWarpSize')), num('reflectWarpSpeed'), num('reflectVisorBend'));
    gl.uniform4f(uniform.uReflectWave, Math.max(0, num('reflectWave')), num('reflectWaveLength'), num('reflectWaveSpeed'), Math.max(0, num('reflectGlitch')));
    gl.uniform4f(uniform.uReflectForm, num('reflectStretchX') || 1, num('reflectStretchY') || 1, num('reflectSkew'), num('reflectTaper'));
    gl.uniform4f(uniform.uReflectBend, num('reflectBend'), num('reflectBulge'), (num('reflectTwist') * Math.PI) / 180, Math.max(0.01, num('reflectFormRadius')));
    // Fresnel follows the effect's own strength (On, Driven by, the timeline), not the text's
    // scroll window: the glass reflects whether or not the text shows.
    const fresnelOn = params.reflectFresnelOn === true ? strength('reflect') * fresnelFrames() : 0;
    gl.uniform4f(uniform.uFresnel, fresnelOn, Math.min(1, Math.max(0, num('reflectF0'))), num('reflectFresnelPower') || 5, Math.max(0.01, num('reflectFresnelWidth')));
    gl.uniform4f(uniform.uFresnelLook, Math.max(0, num('reflectFresnelGain')), Math.min(1, Math.max(0, num('reflectTransmit'))), 0, params.reflectFresnelView === true ? 1 : 0);
    gl.uniform2f(uniform.uReflectWrap, Math.min(1, Math.max(0, num('reflectWrapX'))), Math.min(1, Math.max(0, num('reflectWrapY'))));
    gl.uniform2f(uniform.uReflectCentre, num('reflectFormX'), -num('reflectFormY'));
    gl.uniform3f(uniform.uReflectGlitch, Math.max(1, num('reflectGlitchRows')), Math.max(0, num('reflectGlitchRate')), Math.min(1, Math.max(0, num('reflectGlitchShare'))));
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D, reflectTex);
    gl.activeTexture(gl.TEXTURE0);
    reflect.shown = `${level.toFixed(4)}|${heroTitleMotion.relative.toFixed(1)}|${reflectShapeKey()}`;
  };
  // The settings that change where the reflection draws, for redrawing when one changes.
  const reflectShapeKey = () => JSON.stringify(Object.keys(params).filter((key) => key.startsWith('reflect')).map((key) => params[key]));
  const reflectMoving = () => {
    const level = reflectLevel() * Math.min(1, Math.max(0, Number(params.reflectOpacity) || 0));
    // A moving distortion redraws every tick while the reflection shows.
    if (level > 0 && ((Number(params.reflectWarp) > 0 && Number(params.reflectWarpSpeed) !== 0)
      || (Number(params.reflectWave) > 0 && Number(params.reflectWaveSpeed) !== 0)
      || (Number(params.reflectGlitch) > 0 && Number(params.reflectGlitchRate) > 0 && Number(params.reflectGlitchShare) > 0))) return true;
    return `${level.toFixed(4)}|${heroTitleMotion.relative.toFixed(1)}|${reflectShapeKey()}` !== reflect.shown;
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

  // Touch: the skin mask (texture unit 7, loaded if the file exists), the fingertip's place, its
  // press and the skin's drag (a spring), and their uniforms.
  const touchTex = gl.createTexture();
  let touchMaskReady = false;
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D, touchTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.activeTexture(gl.TEXTURE0);
  {
    const image = new Image();
    image.onload = () => {
      if (gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, touchTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.activeTexture(gl.TEXTURE0);
      touchMaskReady = true;
      drawWanted = true;
    };
    image.onerror = () => {}; // no skin mask yet: her silhouette outside the glass stands in
    image.src = TOUCH_SKIN_FILE;
  }
  const touch = {
    x: NaN, y: NaN, // the fingertip, 0 to 1 from the canvas's top left (lags the cursor)
    level: 0, // 0 lifted off to 1 resting; more while pressed
    dragX: 0, dragY: 0, dragVX: 0, dragVY: 0, // the skin's drag (hero heights) and its speed
    lastX: NaN, lastY: NaN, // the cursor last tick, hero heights
    down: false,
  };
  window.addEventListener('pointerdown', (event) => { if (event.button === 0) touch.down = true; }, { passive: true });
  window.addEventListener('pointerup', () => { touch.down = false; }, { passive: true });
  window.addEventListener('blur', () => { touch.down = false; });
  // How much of the held frame is on screen (the menu holds the start, playhead 0 to frame 1):
  // 1 holding it, 0 three frames past it.
  const heldness = () => {
    const frame = video.currentTime * 30;
    return 1 - Math.min(1, Math.max(0, (frame - 1.5) / 3));
  };
  // The face rig's frames: 0 to rigFrames (the menu's breathe), fading out over 3 frames past.
  // The lights' keep-off (face parts) at the frame on screen: full on the rig's frames, easing out
  // over lightAvoidFade frames after them (Jesse: it vanished and came back at once as the head
  // left or reached the breathe). The masks hold their last tracked place meanwhile.
  const lightAvoidHeld = () => {
    const frame = video.currentTime * 30;
    const last = Math.max(0, rigNum('rigFrames', 22));
    const fade = Math.max(0.5, rigNum('lightAvoidFade', 24));
    const t = Math.min(1, Math.max(0, (frame - last) / fade));
    return 1 - t * t * (3 - 2 * t);
  };
  const rigHeld = () => {
    const frame = video.currentTime * 30;
    const last = Math.max(0, rigNum('rigFrames', 22)) + 0.5;
    return 1 - Math.min(1, Math.max(0, (frame - last) / 3));
  };
  const touchStrength = () => {
    if (!frameStacked || params.touchOn !== true || !finePointer.matches) return 0;
    if (params.touchWhere === 'face rig areas') return params.rigOn === true ? rigHeld() : 0;
    return params.touchWhere === 'held frame' ? heldness() : 1;
  };
  const updateTouch = (dt) => {
    const box = canvas.getBoundingClientRect();
    const over = params.faceTouchOn !== false && cursorInside && !overNav && pointerClient && box.width > 0 && box.height > 0 && touchStrength() > 0;
    const n = (key, fallback) => { const v = Number(params[key]); return Number.isFinite(v) ? v : fallback; };
    // Settle on or lift off.
    const press = touch.down ? Math.max(1, n('touchPress', 2.2)) : 1;
    const goal = over ? press : 0;
    const ease = 1 - Math.exp(-dt / Math.max(0.02, n('touchIn', 0.25) / 3));
    touch.level += (goal - touch.level) * ease;
    if (Math.abs(goal - touch.level) < 0.002) touch.level = goal;
    let vx = 0;
    let vy = 0;
    if (over) {
      const cx = (pointerClient.x - box.left) / box.width;
      const cy = (pointerClient.y - box.top) / box.height;
      if (!Number.isFinite(touch.x) || touch.level < 0.01) { touch.x = cx; touch.y = cy; }
      const follow = 1 - Math.exp(-dt / Math.max(0.001, n('touchFollow', 0.06)));
      touch.x += (cx - touch.x) * follow;
      touch.y += (cy - touch.y) * follow;
      // The cursor's speed, hero heights per second.
      const hx = (pointerClient.x - box.left) / box.height;
      const hy = (pointerClient.y - box.top) / box.height;
      if (Number.isFinite(touch.lastX)) { vx = (hx - touch.lastX) / dt; vy = (hy - touch.lastY) / dt; }
      touch.lastX = hx;
      touch.lastY = hy;
    } else {
      touch.lastX = NaN;
      touch.lastY = NaN;
    }
    // The skin's drag: pulled along by the cursor's motion, springing back (a damped spring).
    const R = Math.max(0.001, n('touchRadius', 0.05));
    const limit = R * Math.max(0, n('touchNudgeMax', 0.6));
    let tx = vx * 0.04 * n('touchNudge', 1) * Math.min(1, touch.level);
    let ty = vy * 0.04 * n('touchNudge', 1) * Math.min(1, touch.level);
    const len = Math.hypot(tx, ty);
    if (len > limit && len > 0) { tx *= limit / len; ty *= limit / len; }
    const w = Math.max(0.5, n('touchSpring', 14));
    const zeta = Math.max(0.1, 1 - Math.min(1, Math.max(0, n('touchBounce', 0.35))) * 0.85);
    touch.dragVX += ((tx - touch.dragX) * w * w - 2 * zeta * w * touch.dragVX) * dt;
    touch.dragVY += ((ty - touch.dragY) * w * w - 2 * zeta * w * touch.dragVY) * dt;
    touch.dragX += touch.dragVX * dt;
    touch.dragY += touch.dragVY * dt;
    if (Math.abs(touch.dragX) + Math.abs(touch.dragY) + Math.abs(touch.dragVX) + Math.abs(touch.dragVY) < 1e-6) {
      touch.dragX = 0;
      touch.dragY = 0;
      touch.dragVX = 0;
      touch.dragVY = 0;
    }
  };
  // Face rig: each part's response (0 to 1, a damped spring toward the cursor's nearness).
  let lastCover = [1, 1];
  let lastPaneAspect = 1600 / 720;
  const rig = RIG_PARTS.map(() => ({ v: 0, vel: 0, lastX: 0, lastY: 1, gx: 0, gy: 0, gvx: 0, gvy: 0, reach: 0 }));
  // Grab: where the skin was taken hold of (picture coords, y up; NaN until the cursor is in a core).
  const rigHold = { x: NaN, y: NaN, grabbing: false, part: null, pose: null };
  let faceTouchShown = false; // what hero:face-touch last said
  const rigTouchAt = { x: 0.5, y: 0.5 }; // where the cursor last was over the picture (y up)
  const rigCursor = { x: NaN, y: NaN, vx: 0, vy: 0 }; // the cursor in the picture (0 to 1, y up) and its speed (picture heights a second)
  // How far inside a part's area the cursor is: 1 well inside, 0 on or past its perimeter.
  // The parts' masks: each file found is drawn into one channel of a packed texture at half the
  // frame's size, feathered inward (blurred, then only its inner half kept, so nothing past the
  // edge moves), with a copy kept here for the cursor test and its centre for the hinge and path.
  const RIG_MASK_W = 1200;
  const rigMasks = { images: {}, channel: {}, data: {}, centre: {}, key: '' };
  const rigMaskTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE10);
  gl.bindTexture(gl.TEXTURE_2D, rigMaskTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.activeTexture(gl.TEXTURE0);
  RIG_PARTS.forEach(({ id, file }) => {
    const image = new Image();
    image.onload = () => { rigMasks.images[id] = image; rigMasks.key = ''; };
    image.onerror = () => {};
    image.src = `${RIG_MASK_DIR}${file}.png`;
  });
  // The masks' track over the first frames (tools/rig-track.py): per part file, per frame, the
  // move (shares of the picture, down +), turn (degrees clockwise) and scale of its area.
  let rigTrack = null;
  fetch(`${RIG_MASK_DIR}track.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => { if (data && data.parts) rigTrack = data; })
    .catch(() => {});
  const RIG_FILE = Object.fromEntries(RIG_PARTS.map(({ id, file }) => [id, file]));
  // Touch steering's trigger: her face from the jaw into her eyes (RIG_MASK_DIR/face-area.png,
  // tools/face-area.py), its alpha kept at 600 x 270, its centre for the track.
  const faceArea = { data: null, w: 600, h: 270, cx: 0.5, cy: 0.5 };
  {
    const image = new Image();
    image.onload = () => {
      const work = document.createElement('canvas');
      work.width = faceArea.w;
      work.height = faceArea.h;
      const ctx = work.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, faceArea.w, faceArea.h);
      const rgba = ctx.getImageData(0, 0, faceArea.w, faceArea.h).data;
      const data = new Uint8Array(faceArea.w * faceArea.h);
      let sum = 0;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < data.length; i++) {
        data[i] = rgba[i * 4 + 3];
        sum += data[i];
        sx += data[i] * (i % faceArea.w);
        sy += data[i] * Math.floor(i / faceArea.w);
      }
      if (sum > 0) { faceArea.cx = sx / sum / faceArea.w; faceArea.cy = sy / sum / faceArea.h; }
      faceArea.data = data;
    };
    image.onerror = () => {};
    image.src = `${RIG_MASK_DIR}face-area.png`;
  }
  const NO_TRACK = { dx: 0, dy: 0, turn: 0, scale: 1 };
  // A part's tracked pose at the frame on screen, blended between frames; none past the track.
  const rigTrackAt = (id) => {
    const rows = rigTrack && params.rigTrackOn !== false ? rigTrack.parts[RIG_FILE[id]] : null;
    if (!rows || !rows.length) return NO_TRACK;
    const f = Math.min(rows.length - 1, Math.max(0, video.currentTime * (rigTrack.fps || 30)));
    const a = rows[Math.floor(f)];
    const b = rows[Math.min(rows.length - 1, Math.floor(f) + 1)];
    const t = f - Math.floor(f);
    return { dx: a[0] + (b[0] - a[0]) * t, dy: a[1] + (b[1] - a[1]) * t, turn: a[2] + (b[2] - a[2]) * t, scale: a[3] + (b[3] - a[3]) * t };
  };
  const rigCornerAt = () => {
    const rows = rigTrack && params.rigTrackOn !== false ? rigTrack.corner : null;
    let dx = 0;
    let dy = 0;
    if (rows && rows.length) {
      const f = Math.min(rows.length - 1, Math.max(0, video.currentTime * (rigTrack.fps || 30)));
      const a = rows[Math.floor(f)];
      const b = rows[Math.min(rows.length - 1, Math.floor(f) + 1)];
      const t = f - Math.floor(f);
      dx = a[0] + (b[0] - a[0]) * t;
      dy = a[1] + (b[1] - a[1]) * t;
    }
    return { x: rigNum('rigCornerX', 0.3) + dx, y: rigNum('rigCornerY', 0.5) + dy };
  };
  // Whether a point (picture coordinates, y up) is on her face, 0 to 1: the face area moved back
  // from the frame on screen to frame 0 by its track. Without the file, the rig's areas.
  const onFaceArea = (x, y) => {
    if (!faceArea.data) return RIG_PARTS.some(({ id }) => params[`${id}On`] === true && rigValueAt(id, x, y) > 0.05) ? 1 : 0;
    const rows = rigTrack && params.rigTrackOn !== false ? rigTrack.parts['face-area'] : null;
    let k = NO_TRACK;
    if (rows && rows.length) {
      const f = Math.min(rows.length - 1, Math.max(0, video.currentTime * (rigTrack.fps || 30)));
      const r = rows[Math.round(f)];
      k = { dx: r[0], dy: r[1], turn: r[2], scale: r[3] };
    }
    const a = lastPaneAspect;
    // In y-down picture heights: undo the move, the turn (clockwise) and the scale around the centre.
    let px = (x - faceArea.cx - k.dx) * a;
    let py = (1 - y) - faceArea.cy - k.dy;
    const t = (-k.turn * Math.PI) / 180;
    [px, py] = [px * Math.cos(t) - py * Math.sin(t), px * Math.sin(t) + py * Math.cos(t)];
    const fx = Math.round((faceArea.cx + px / a / k.scale) * faceArea.w);
    const fy = Math.round((faceArea.cy + py / k.scale) * faceArea.h);
    if (fx < 0 || fx >= faceArea.w || fy < 0 || fy >= faceArea.h) return 0;
    return faceArea.data[fy * faceArea.w + fx] / 255;
  };
  // A part's mask placement this frame: its own Mask settings plus the track.
  const rigPlace = (id) => {
    const k = rigTrackAt(id);
    return {
      x: rigNum(`${id}MaskX`, 0) + k.dx,
      y: rigNum(`${id}MaskY`, 0) + k.dy,
      // Mask Rotate turns counterclockwise (y up); the track's turn is clockwise on screen.
      turn: ((rigNum(`${id}MaskRotate`, 0) - k.turn) * Math.PI) / 180,
      scale: Math.max(0.01, rigNum(`${id}MaskScale`, 1) * k.scale),
      stretch: Math.max(0.01, rigNum(`${id}MaskStretch`, 1)),
    };
  };
  // Rebuilds the packed masks when the masks in use or the feather change.
  const packRigMasks = () => {
    const used = RIG_PARTS.filter(({ id }) => rigMasks.images[id] && params[`${id}UseMask`] !== false)
      .slice(0, RIG_MASK_SLOTS);
    const feather = Math.min(1, Math.max(0.02, rigNum('rigFeather', 0.35)));
    const key = `${used.map(({ id }) => id).join(',')}|${feather}|${used.map(({ id }) => rigNum(`${id}Size`, 0.05)).join(',')}`;
    if (key === rigMasks.key) return;
    rigMasks.key = key;
    rigMasks.channel = {};
    rigMasks.data = {};
    rigMasks.centre = {};
    const packed = new Uint8Array(RIG_MASK_W * RIG_MASK_H * 2 * 4);
    const work = document.createElement('canvas');
    work.width = RIG_MASK_W;
    work.height = RIG_MASK_H;
    const ctx = work.getContext('2d', { willReadFrequently: true });
    used.forEach(({ id }, slot) => {
      const channel = slot % 4;
      const half = slot >= 4 ? RIG_MASK_H : 0; // slots 5 to 8 go in the upper half
      // The cutout's own alpha (its painted soft edges kept), times a blurred copy of it, so hard
      // edges also fade inward over the feather (a share of the part's size, in mask pixels)
      // while nothing past the cutout moves.
      const blur = Math.max(0.5, feather * rigNum(`${id}Size`, 0.05) * RIG_MASK_H * 0.5);
      ctx.clearRect(0, 0, RIG_MASK_W, RIG_MASK_H);
      ctx.drawImage(rigMasks.images[id], 0, 0, RIG_MASK_W, RIG_MASK_H);
      const own = ctx.getImageData(0, 0, RIG_MASK_W, RIG_MASK_H).data;
      ctx.clearRect(0, 0, RIG_MASK_W, RIG_MASK_H);
      ctx.filter = `blur(${blur.toFixed(1)}px)`;
      ctx.drawImage(rigMasks.images[id], 0, 0, RIG_MASK_W, RIG_MASK_H);
      ctx.filter = 'none';
      const alpha = ctx.getImageData(0, 0, RIG_MASK_W, RIG_MASK_H).data;
      const data = new Uint8Array(RIG_MASK_W * RIG_MASK_H);
      let sx = 0;
      let sy = 0;
      let sum = 0;
      for (let y = 0; y < RIG_MASK_H; y += 1) {
        for (let x = 0; x < RIG_MASK_W; x += 1) {
          const index = (y * RIG_MASK_W + x) * 4 + 3;
          const a = own[index] / 255;
          const t = Math.min(1, alpha[index] / 255 / 0.85); // the blurred copy, full a little inside
          const v = a * t * t * (3 - 2 * t);
          const byte = Math.round(v * 255);
          data[y * RIG_MASK_W + x] = byte;
          // Rows are flipped for the texture (row 0 at the bottom, like the picture's y up).
          packed[((half + RIG_MASK_H - 1 - y) * RIG_MASK_W + x) * 4 + channel] = byte;
          if (a > 0.5) { sx += x; sy += y; sum += 1; }
        }
      }
      rigMasks.channel[id] = slot + 1;
      rigView.masked = used.map((part) => part.id);
      rigMasks.data[id] = data;
      rigMasks.centre[id] = sum > 0 ? { x: sx / sum / RIG_MASK_W, y: sy / sum / RIG_MASK_H } : null;
    });
    if (!used.length) rigView.masked = [];
    rigView.centres = { ...rigMasks.centre };
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, rigMaskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, RIG_MASK_W, RIG_MASK_H * 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, packed);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // the frames' uploads rely on it staying on
    gl.activeTexture(gl.TEXTURE0);
  };
  // A part's centre (0 to 1 across and down): from its mask when it has one, else X and Y.
  const rigCentre = (id) => {
    const c = rigMasks.centre[id];
    if (c) { const m = rigPlace(id); return { x: c.x + m.x, y: c.y + m.y }; }
    const k = rigTrackAt(id);
    return { x: rigNum(`${id}X`, 0.5) + k.dx, y: rigNum(`${id}Y`, 0.5) + k.dy };
  };
  // Where a point (the picture's coordinates, y up) reads a part's mask (see rigMaskUv).
  const rigMaskPoint = (id, x, y) => {
    const c = rigMasks.centre[id];
    const a = lastPaneAspect;
    const { x: mx, y: my, turn, scale, stretch } = rigPlace(id);
    let px = (x - c.x - mx) * a;
    let py = y - (1 - c.y) + my;
    [px, py] = [px * Math.cos(turn) + py * Math.sin(turn), -px * Math.sin(turn) + py * Math.cos(turn)];
    return { x: c.x + px / scale / a, y: (1 - c.y) + py / (scale * stretch) };
  };
  const rigInside = (id) => rigValueAt(id, rigCursor.x, rigCursor.y);
  // How big the hotspot under a point is: from it, 8 rays out to where the mask drops under
  // `edge`; each opposite pair's sum is a width across the hotspot, and their mean halved is its
  // radius (picture heights), the same wherever in the hotspot the point is.
  const rigHotspot = (id, x, y, edge) => {
    const step = 0.004;
    const limit = 0.6;
    const out = [];
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const dx = (Math.cos(a) * step) / lastPaneAspect;
      const dy = Math.sin(a) * step;
      let r = 0;
      while (r < limit && rigValueAt(id, x + (dx * r) / step, y + (dy * r) / step) >= edge) r += step;
      out.push(r);
    }
    return (out[0] + out[4] + out[1] + out[5] + out[2] + out[6] + out[3] + out[7]) / 8;
  };
  const rigValueAt = (id, px, py) => {
    const data = rigMasks.data[id];
    if (data) {
      const m = rigMaskPoint(id, px, py);
      const x = Math.round(m.x * RIG_MASK_W);
      const y = Math.round((1 - m.y) * RIG_MASK_H);
      if (!(x >= 0 && x < RIG_MASK_W && y >= 0 && y < RIG_MASK_H)) return 0;
      return data[y * RIG_MASK_W + x] / 255;
    }
    const dx = (px - rigCentre(id).x) * lastPaneAspect;
    const dy = py - (1 - rigCentre(id).y);
    const a = (rigNum(`${id}Rotate`, 0) * Math.PI) / 180;
    const ex = dx * Math.cos(a) + dy * Math.sin(a);
    const ey = (-dx * Math.sin(a) + dy * Math.cos(a)) / Math.max(0.05, rigNum(`${id}Shape`, 1));
    const r = Math.hypot(ex, ey) / Math.max(1e-4, rigNum(`${id}Size`, 0.05));
    const feather = Math.min(1, Math.max(0.02, rigNum('rigFeather', 0.35)));
    const t = Math.min(1, Math.max(0, (r - (1 - feather)) / feather));
    return 1 - t * t * (3 - 2 * t);
  };
  const rigNum = (key, fallback) => { const v = Number(params[key]); return Number.isFinite(v) ? v : fallback; };
  // The face touch signal: the strongest listed mask under the cursor, shaped and eased.
  const updateFaceTouch = (dt, over, held) => {
    let raw = 0;
    if (over && Number.isFinite(rigCursor.x)) {
      const listed = String(params.faceTouchParts || '').split(',').map((s) => s.trim()).filter(Boolean);
      RIG_PARTS.forEach(({ id, label }) => {
        if (listed.length ? !listed.includes(label) : params[`${id}On`] !== true) return;
        raw = Math.max(raw, rigValueAt(id, rigCursor.x, rigCursor.y));
      });
      raw = Math.pow(Math.min(1, raw), Math.max(0.1, rigNum('faceTouchCurve', 1))) * held;
      const motion = Math.min(1, Math.max(0, rigNum('faceTouchMotion', 0)));
      if (motion > 0) {
        const speed = Math.hypot(rigCursor.vx, rigCursor.vy) / Math.max(0.01, rigNum('faceTouchSpeed', 0.6));
        raw *= 1 - motion + motion * Math.min(1, speed);
      }
    }
    faceTouchSignal.raw = raw;
    const time = raw > faceTouchSignal.level ? rigNum('faceTouchRise', 0.12) : rigNum('faceTouchFall', 0.6);
    const next = faceTouchSignal.level + (raw - faceTouchSignal.level) * (1 - Math.exp(-dt / Math.max(0.01, time)));
    faceTouchSignal.level = Math.abs(next - raw) < 0.002 ? raw : next;
  };
  const updateRig = (dt) => {
    packRigMasks();
    const held = frameStacked && params.rigOn === true && finePointer.matches ? rigHeld() : 0;
    const box = canvas.getBoundingClientRect();
    const over = params.faceTouchOn !== false && held > 0 && cursorInside && !overNav && pointerClient && box.width > 0 && box.height > 0;
    if (over) {
      const sx = (pointerClient.x - box.left) / box.width;
      const sy = 1 - (pointerClient.y - box.top) / box.height;
      const x = (sx - 0.5) * lastCover[0] + 0.5;
      const y = (sy - 0.5) * lastCover[1] + 0.5;
      // The cursor's speed in picture heights a second, eased a little so a single jumpy event
      // doesn't fling a part.
      const vx = Number.isFinite(rigCursor.x) ? ((x - rigCursor.x) * lastPaneAspect) / dt : 0;
      const vy = Number.isFinite(rigCursor.y) ? (y - rigCursor.y) / dt : 0;
      const ease = 1 - Math.exp(-dt / 0.05);
      rigCursor.vx += (vx - rigCursor.vx) * ease;
      rigCursor.vy += (vy - rigCursor.vy) * ease;
      rigCursor.x = x;
      rigCursor.y = y;
    } else {
      rigCursor.x = NaN;
      rigCursor.y = NaN;
      rigCursor.vx = 0;
      rigCursor.vy = 0;
    }
    const touchMode = params.rigRespond !== 'nearness';
    const w = Math.max(0.5, rigNum('rigSpring', 10));
    const zeta = Math.max(0.1, 1 - Math.min(1, Math.max(0, rigNum('rigBounce', 0.4))) * 0.85);
    // Touch steering (hero-video.js): whether the cursor is on her face (the face area, jaw to
    // eyes), and where, so its vertical travel can scrub the breathe.
    const touchingFace = over && onFaceArea(rigCursor.x, rigCursor.y) > 0.3;
    steerTouch(touchingFace, touchingFace ? rigCursor.y : NaN);
    // The cursor's touch look (cursor.js): on her face while the menu breathes or she is steered.
    const faceTouch = touchingFace && (sequence.name === 'breathe' || sequence.name === 'steer');
    if (faceTouch !== faceTouchShown) {
      faceTouchShown = faceTouch;
      document.dispatchEvent(new CustomEvent('hero:face-touch', { detail: { on: faceTouch } }));
    }
    updateFaceTouch(dt, over, held);
    if (params.rigRespond === 'grab') { updateGrab(dt, over, held, w, zeta); return; }
    RIG_PARTS.forEach(({ id }, i) => {
      let goal = 0;
      if (over && params[`${id}On`] === true && touchMode) {
        // Touch: inside the area, the cursor's motion along the path carries the part (signed,
        // so it moves back and forth with the cursor); pushing and flaring parts answer the
        // touch itself.
        const inside = rigInside(id) * held;
        if (params[`${id}Move`] === 'along its direction') {
          const a = (rigNum(`${id}Angle`, 90) * Math.PI) / 180;
          const along = rigCursor.vx * Math.cos(a) + rigCursor.vy * Math.sin(a);
          goal = Math.max(-1, Math.min(1, along * rigNum('rigTouchGain', 3))) * inside;
        } else {
          goal = inside;
        }
      } else if (over && params[`${id}On`] === true) {
        const dx = (rigCursor.x - rigCentre(id).x) * lastPaneAspect;
        const dy = rigCursor.y - (1 - rigCentre(id).y);
        const reach = Math.max(0.001, rigNum(`${id}Reach`, 0.2));
        const t = Math.min(1, Math.hypot(dx, dy) / reach);
        goal = (1 - t * t * (3 - 2 * t)) * held; // smooth: full on the part, none at its reach
      }
      const s = rig[i];
      s.vel += ((goal - s.v) * w * w - 2 * zeta * w * s.vel) * dt;
      s.v += s.vel * dt;
      if (goal === 0 && Math.abs(s.v) + Math.abs(s.vel) < 1e-5) { s.v = 0; s.vel = 0; }
      // Touch moves are signed; a part's travel never passes its amount either way.
      s.v = Math.max(-1.2, Math.min(1.2, s.v));
    });
  };
  // Grab: each part's pull is a 2D spring (in shares of its Amount) toward the cursor's travel from
  // the hold, softly capped and faded by how deep in the mask's core the cursor is. While the cursor
  // is in a core the hold slips slowly after it; out of every core it stays put, so the skin springs
  // back where it was pulled, on the softer release spring.
  const updateGrab = (dt, over, held, w, zeta) => {
    const from = rigNum('rigCoreFrom', 0.55);
    const to = Math.max(from + 0.001, rigNum('rigCoreTo', 0.9));
    const reach = Math.max(0.001, rigNum('rigGrabReach', 0.035));
    const lock = Math.min(1, Math.max(0, rigNum('rigGrabLock', 0)));
    const wr = Math.max(0.5, rigNum('rigReleaseSpring', 5));
    const zr = Math.max(0.1, 1 - Math.min(1, Math.max(0, rigNum('rigReleaseBounce', 0.25))) * 0.85);
    const cores = RIG_PARTS.map(({ id }) => {
      if (!over || params[`${id}On`] !== true) return 0;
      const t = Math.min(1, Math.max(0, (rigInside(id) - from) / (to - from)));
      return t * t * (3 - 2 * t) * held;
    });
    // As she moves (the breathe), the held point moves with the part it was taken on.
    if (Number.isFinite(rigHold.x) && rigHold.part) {
      const now = rigPlace(rigHold.part);
      const was = rigHold.pose;
      if (was && (now.x !== was.x || now.y !== was.y || now.turn !== was.turn || now.scale !== was.scale)) {
        const c = rigCentre(rigHold.part);
        const a = lastPaneAspect;
        const before = { x: c.x - now.x + was.x, y: 1 - (c.y - now.y + was.y) };
        let px = (rigHold.x - before.x) * a;
        let py = rigHold.y - before.y;
        const d = now.turn - was.turn; // the area's own turn since last frame (counterclockwise, y up)
        [px, py] = [px * Math.cos(d) - py * Math.sin(d), px * Math.sin(d) + py * Math.cos(d)];
        const k = now.scale / was.scale;
        rigHold.x = c.x + (px * k) / a;
        rigHold.y = 1 - c.y + py * k;
      }
      rigHold.pose = now;
    }
    const inCore = Math.max(0, ...cores) > 0;
    const settled = rig.every((s) => Math.abs(s.gx) + Math.abs(s.gy) < 0.02);
    if (inCore) {
      // Take hold where the cursor comes in, unless the skin is still springing back from a pull.
      if (!Number.isFinite(rigHold.x) || (settled && !rigHold.grabbing)) {
        rigHold.x = rigCursor.x;
        rigHold.y = rigCursor.y;
        // The part it was taken on (the deepest core), whose skin the hold then rides on.
        const best = cores.indexOf(Math.max(...cores));
        rigHold.part = RIG_PARTS[best].id;
        rigHold.pose = rigPlace(rigHold.part);
      }
      // The stretch follows the cursor's position: a still cursor keeps it. Only the leash (a long
      // drag) or an optional slow slip moves the hold.
      const slip = 1 - Math.exp(-dt * Math.max(0, rigNum('rigGrabSlip', 0)));
      rigHold.x += (rigCursor.x - rigHold.x) * slip;
      rigHold.y += (rigCursor.y - rigHold.y) * slip;
      const leash = Math.max(0.1, rigNum('rigGrabLeash', 2.5)) * Math.max(0.001, rigNum('rigGrabReach', 0.035));
      const lx = (rigCursor.x - rigHold.x) * lastPaneAspect;
      const ly = rigCursor.y - rigHold.y;
      const gap = Math.hypot(lx, ly);
      if (gap > leash) {
        rigHold.x = rigCursor.x - (lx / gap) * leash / lastPaneAspect;
        rigHold.y = rigCursor.y - (ly / gap) * leash;
      }
    }
    rigHold.grabbing = inCore;
    RIG_PARTS.forEach(({ id }, i) => {
      const s = rig[i];
      let gx = 0;
      let gy = 0;
      const holding = cores[i] > 0;
      if (holding) {
        // The cursor's travel from the hold, in reaches; the path lock keeps only its share along the path.
        let dx = ((rigCursor.x - rigHold.x) * lastPaneAspect) / reach;
        let dy = (rigCursor.y - rigHold.y) / reach;
        if (lock > 0) {
          const a = (rigNum(`${id}Angle`, 90) * Math.PI) / 180;
          const along = dx * Math.cos(a) + dy * Math.sin(a);
          dx += (along * Math.cos(a) - dx) * lock;
          dy += (along * Math.sin(a) - dy) * lock;
        }
        const len = Math.hypot(dx, dy);
        const soft = len > 1e-6 ? Math.tanh(len) / len : 1; // never past the part's Amount
        gx = dx * soft * cores[i];
        gy = dy * soft * cores[i];
      }
      // The pull's reach follows the hotspot under the cursor, eased; once let go it keeps the
      // last, so the skin springs back over the same area it was pulled.
      const fit = Math.max(0, rigNum('rigGrabFit', 1.6));
      if (holding && fit > 0) {
        const goalReach = Math.max(0.01, rigHotspot(id, rigCursor.x, rigCursor.y, from) * fit);
        const k = s.reach > 0 ? 1 - Math.exp(-dt / Math.max(0.01, rigNum('rigGrabFitLag', 0.15))) : 1;
        s.reach += (goalReach - s.reach) * k;
      }
      const ww = holding ? w : wr;
      const zz = holding ? zeta : zr;
      s.gvx += ((gx - s.gx) * ww * ww - 2 * zz * ww * s.gvx) * dt;
      s.gvy += ((gy - s.gy) * ww * ww - 2 * zz * ww * s.gvy) * dt;
      s.gx += s.gvx * dt;
      s.gy += s.gvy * dt;
      if (!holding && Math.abs(s.gx) + Math.abs(s.gy) + Math.abs(s.gvx) + Math.abs(s.gvy) < 1e-5) { s.gx = 0; s.gy = 0; s.gvx = 0; s.gvy = 0; s.reach = 0; }
      // The other modes' state rests while grabbing.
      s.v = 0;
      s.vel = 0;
    });
    if (!inCore && rig.every((s) => s.gx === 0 && s.gy === 0)) { rigHold.x = NaN; rigHold.y = NaN; rigHold.part = null; rigHold.pose = null; }
  };
  const rigActive = () => params.rigShow === true || rig.some((s) => s.v !== 0 || s.vel !== 0 || s.gx !== 0 || s.gy !== 0);
  const rigA = new Float32Array(RIG_PARTS.length * 4);
  const rigB = new Float32Array(RIG_PARTS.length * 4);
  const rigD = new Float32Array(RIG_PARTS.length * 4);
  const rigM = new Float32Array(RIG_PARTS.length * 4);
  const rigN = new Float32Array(RIG_PARTS.length * 4);
  const rigE = new Float32Array(RIG_PARTS.length * 4);
  const rigUniforms = () => {
    let moving = 0;
    RIG_PARTS.forEach(({ id }, i) => {
      const cx = rigCentre(id).x;
      const cy = 1 - rigCentre(id).y;
      const size = Math.max(0.001, rigNum(`${id}Size`, 0.05));
      const on = params[`${id}On`] === true;
      rigA.set([cx, cy, size, on ? 1 : 0], i * 4);
      const turn = (rigNum(`${id}Rotate`, 0) * Math.PI) / 180;
      rigD.set([Math.max(0.05, rigNum(`${id}Shape`, 1)), Math.cos(turn), Math.sin(turn), rigMasks.channel[id] || 0], i * 4);
      const mc = rigMasks.centre[id] || { x: 0.5, y: 0.5 };
      const place = rigPlace(id);
      rigM.set([place.x, -place.y, place.scale, place.stretch], i * 4);
      rigN.set([Math.cos(place.turn), Math.sin(place.turn), mc.x, 1 - mc.y], i * 4);
      const pathAngle = (rigNum(`${id}Angle`, 90) * Math.PI) / 180;
      const showsPath = params[`${id}Move`] === 'along its direction';
      const fitted = params.rigRespond === 'grab' && rigNum('rigGrabFit', 1.6) > 0 && rig[i].reach > 0 ? rig[i].reach : NaN;
      const ownSpread = Number.isFinite(fitted) ? fitted : Number(params[`${id}Spread`]);
      rigE.set([showsPath ? Math.cos(pathAngle) : 0, showsPath ? Math.sin(pathAngle) : 0, Math.max(0, Number.isFinite(ownSpread) ? ownSpread : rigNum('rigLocal', 0.07)), Math.max(0, rigNum(`${id}Dent`, 1))], i * 4);
      const v = on ? rig[i].v : 0;
      const amount = rigNum(`${id}Amount`, 0) * v;
      let mx = 0;
      let my = 0;
      let flare = 0;
      const move = params[`${id}Move`];
      if (params.rigRespond === 'grab') {
        // Pulled along with the cursor: its Amount is the farthest the skin goes.
        const amt = on ? rigNum(`${id}Amount`, 0) : 0;
        mx = rig[i].gx * amt;
        my = rig[i].gy * amt;
      } else if (move === 'flare') {
        flare = amount;
      } else if (move === 'away from the cursor') {
        const dx = (cx - rigCursor.x) * lastPaneAspect;
        const dy = cy - rigCursor.y;
        const len = Math.hypot(dx, dy);
        if (len > 1e-5 && Number.isFinite(len)) { mx = (dx / len) * amount; my = (dy / len) * amount; }
        else if (amount !== 0) {
          // The cursor has gone: the part springs back along the way it was last pushed.
          mx = rig[i].lastX * Math.sign(amount) * Math.abs(amount);
          my = rig[i].lastY * Math.sign(amount) * Math.abs(amount);
        }
        if (len > 1e-5 && Number.isFinite(len)) { rig[i].lastX = dx / len; rig[i].lastY = dy / len; }
      } else {
        const a = (rigNum(`${id}Angle`, 90) * Math.PI) / 180;
        mx = Math.cos(a) * amount;
        my = Math.sin(a) * amount;
      }
      if (mx !== 0 || my !== 0 || flare !== 0) moving = 1;
      rigB.set([mx, my, flare, params[`${id}Hinge`] === true ? 1 : 0], i * 4);
    });
    gl.uniform4fv(uniform.uRigA, rigA);
    gl.uniform4fv(uniform.uRigB, rigB);
    gl.uniform4fv(uniform.uRigD, rigD);
    gl.uniform4fv(uniform.uRigM, rigM);
    gl.uniform4fv(uniform.uRigN, rigN);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, rigMaskTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform4fv(uniform.uRigE, rigE);
    gl.uniform1f(uniform.uTouchParts, params.touchWhere === 'face rig areas' ? 1 : 0);
    gl.uniform1f(uniform.uRigFeather, Math.min(1, Math.max(0.02, rigNum('rigFeather', 0.35))));
    // The spread holds its centre where the cursor last was, so a part springs back in place.
    // Grab: the spread centres on the hold, so the pull pools where the skin was taken.
    if (params.rigRespond === 'grab') {
      if (Number.isFinite(rigHold.x)) { rigTouchAt.x = rigHold.x; rigTouchAt.y = rigHold.y; }
    } else if (Number.isFinite(rigCursor.x)) { rigTouchAt.x = rigCursor.x; rigTouchAt.y = rigCursor.y; }
    // z: 1 while parts move by touch (each part's own spread then applies), 0 by nearness.
    gl.uniform3f(uniform.uRigTouch, rigTouchAt.x, rigTouchAt.y, params.rigRespond !== 'nearness' ? 1 : 0);
    const grabOn = params.rigRespond === 'grab';
    const coreFrom = rigNum('rigCoreFrom', 0.55);
    gl.uniform4f(uniform.uRigGrab, grabOn ? 1 : 0, Math.max(0.1, rigNum('rigGrabPool', 2)), coreFrom,
      grabOn && params.rigGrabDent !== false ? Math.max(coreFrom + 0.001, rigNum('rigCoreTo', 0.9)) : coreFrom);
    const corner = rigCornerAt();
    gl.uniform4f(uniform.uRigC, corner.x, 1 - corner.y, lastPaneAspect,
      params.rigShow === true && frameStacked ? 1 : 0);
    gl.uniform1f(uniform.uRigOn, moving && frameStacked ? 1 : 0);
  };
  let touchWasOn = false;
  const touchActive = () => {
    const on = touch.level > 0 || touch.dragX !== 0 || touch.dragY !== 0;
    const was = touchWasOn;
    touchWasOn = on;
    return on || was;
  };
  // The light's direction across the dent, on screen (y up), turning gradually. It points toward
  // Relight's light when that is on and clearly off to one side; while the light sits near the
  // fingertip (it follows the cursor too, so the gap between them flips as the cursor moves) it
  // blends toward a steady light from the top left, so the shading never switches sides at once.
  const TOUCH_LIGHT_DEFAULT = { x: -0.6, y: 0.8 };
  const touchLight = { ...TOUCH_LIGHT_DEFAULT };
  const steerTouchLight = (dt) => {
    let tx = TOUCH_LIGHT_DEFAULT.x;
    let ty = TOUCH_LIGHT_DEFAULT.y;
    if (params.relightOn === true && Number.isFinite(touch.x)) {
      const aspect = canvas.width / Math.max(1, canvas.height);
      const vx = (lightPos.x - touch.x) * aspect;
      const vy = -(lightPos.y - touch.y);
      const len = Math.hypot(vx, vy);
      const t = Math.min(1, Math.max(0, (len - 0.03) / 0.2)); // near: the default; 0.23 away: the light's
      const w = t * t * (3 - 2 * t);
      if (len > 1e-5) {
        tx = tx * (1 - w) + (vx / len) * w;
        ty = ty * (1 - w) + (vy / len) * w;
      }
    }
    const ease = 1 - Math.exp(-dt / Math.max(0.01, Number(params.touchShadeTurn) || 0.5));
    touchLight.x += (tx - touchLight.x) * ease;
    touchLight.y += (ty - touchLight.y) * ease;
    const l = Math.hypot(touchLight.x, touchLight.y);
    // Kept at full length, except when turning right round, where it passes through flat.
    if (l > 0.35) { touchLight.x /= l; touchLight.y /= l; }
  };
  // Depth parallax: the cursor's place on screen (-1 to 1 from the centre, y up), eased; back to
  // the centre when the pointer leaves, is over a panel, or (parallaxInVideo) is off the video's box.
  const parallaxAt = { x: 0, y: 0 };
  let heroArea = null; // the video's box (the hero), found on first use
  let parallaxShown = { x: NaN, y: NaN, level: NaN };
  const steerParallax = (dt) => {
    let tx = 0;
    let ty = 0;
    let over = true;
    if (params.parallaxInVideo !== false && pointerClient) {
      heroArea ??= document.querySelector('.landing-container') || document.querySelector('.intro-video-container');
      const box = heroArea?.getBoundingClientRect() ?? { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
      over = pointerClient.x >= box.left && pointerClient.x <= box.right && pointerClient.y >= box.top && pointerClient.y <= box.bottom;
    }
    if (cursorInside && pointerClient && finePointer.matches && over) {
      tx = (pointerClient.x / Math.max(1, window.innerWidth)) * 2 - 1;
      ty = 1 - (pointerClient.y / Math.max(1, window.innerHeight)) * 2;
    }
    const ease = 1 - Math.exp(-dt / Math.max(0.01, Number(params.parallaxLag) || 0.6));
    parallaxAt.x += (tx - parallaxAt.x) * ease;
    parallaxAt.y += (ty - parallaxAt.y) * ease;
    if (Math.abs(tx - parallaxAt.x) < 1e-4) parallaxAt.x = tx;
    if (Math.abs(ty - parallaxAt.y) < 1e-4) parallaxAt.y = ty;
  };
  const parallaxLevel = () => (frameStacked ? strength('parallax') : 0);
  const parallaxMoving = () => {
    const level = parallaxLevel();
    return level > 0 && (parallaxAt.x !== parallaxShown.x || parallaxAt.y !== parallaxShown.y || level !== parallaxShown.level);
  };
  // Face mesh (see meshOn). The face area (texture unit 12), loaded once.
  {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE12);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.activeTexture(gl.TEXTURE0);
    const image = new Image();
    image.onload = () => {
      if (gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE12);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.activeTexture(gl.TEXTURE0);
      drawWanted = true;
    };
    image.onerror = () => {};
    image.src = `${RIG_MASK_DIR}face-area.png`;
  }
  // The patch: where it is (screen, y up), trailing the cursor, and how present (fading in on
  // her face, out off it).
  const meshAt = { x: 0.5, y: 0.5, presence: 0 };
  let meshShown = '';
  const steerMesh = (dt) => {
    let on = false;
    const box = canvas.getBoundingClientRect();
    if (frameStacked && params.meshOn === true && cursorInside && !overNav && pointerClient && finePointer.matches && box.width > 0 && box.height > 0) {
      const sx = (pointerClient.x - box.left) / box.width;
      const sy = 1 - (pointerClient.y - box.top) / box.height;
      const breathing = sequence.name === 'breathe' || sequence.name === 'steer';
      const when = params.meshWhere === 'on her face' || breathing;
      const x = (sx - 0.5) * lastCover[0] + 0.5;
      const y = (sy - 0.5) * lastCover[1] + 0.5;
      // On the tracked frames the face area decides; past them, the shader keeps it to her silhouette.
      const tracked = video.currentTime * 30 <= rigNum('rigFrames', 22) + 0.5;
      const face = tracked ? onFaceArea(x, y) > 0.3 : true;
      on = when && face && sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1;
      if (on) {
        if (meshAt.presence < 0.01) { meshAt.x = sx; meshAt.y = sy; }
        const follow = 1 - Math.exp(-dt / Math.max(0.01, Number(params.meshLag) || 0.18));
        meshAt.x += (sx - meshAt.x) * follow;
        meshAt.y += (sy - meshAt.y) * follow;
      }
    }
    const fade = Math.max(0.02, Number(on ? params.meshFadeIn : params.meshFadeOut) || 0.4);
    meshAt.presence += ((on ? 1 : 0) - meshAt.presence) * (1 - Math.exp(-dt / (fade / 3)));
    if (Math.abs((on ? 1 : 0) - meshAt.presence) < 0.002) meshAt.presence = on ? 1 : 0;
  };
  const meshLevel = () => (frameStacked && params.faceTouchOn !== false && params.meshOn === true && meshAt.presence > 0
    ? strength('mesh') * meshAt.presence * Math.max(0, Number(params.meshOpacity) || 0) : 0);
  const meshMoving = () => `${meshAt.x},${meshAt.y},${meshLevel()}` !== meshShown && (meshLevel() > 0 || !meshShown.endsWith(',0'));
  const meshUniforms = () => {
    const level = meshLevel();
    const box = canvas.getBoundingClientRect();
    const dpr = box.width > 0 ? canvas.width / box.width : 1;
    gl.uniform4f(uniform.uMesh, meshAt.x, meshAt.y, Math.max(0.001, Number(params.meshRadius) || 0.14), level);
    gl.uniform4f(uniform.uMeshGrid, Math.max(0.002, Number(params.meshCell) || 0.022),
      Math.max(0.1, Number(params.meshWidth) || 1) * dpr, Math.min(1, Math.max(0, Number(params.meshCross) ?? 1)), Number(params.meshBend) || 0);
    // The face area's track at the frame on screen (as onFaceArea reads it); past it, her silhouette.
    const tracked = video.currentTime * 30 <= rigNum('rigFrames', 22) + 0.5;
    const rows = rigTrack && params.rigTrackOn !== false ? rigTrack.parts['face-area'] : null;
    let k = { dx: 0, dy: 0, turn: 0, scale: 1 };
    if (rows && rows.length) {
      const r = rows[Math.min(rows.length - 1, Math.max(0, Math.round(video.currentTime * (rigTrack.fps || 30))))];
      k = { dx: r[0], dy: r[1], turn: r[2], scale: r[3] };
    }
    const t = (k.turn * Math.PI) / 180;
    gl.uniform4f(uniform.uMeshLook, Math.min(1, Math.max(0.01, Number(params.meshSoft) || 0.85)),
      Math.min(1, Math.max(0, Number(params.meshShade) || 0)),
      !tracked ? 0 : params.meshArea === 'face area' ? (faceArea.data ? 1 : 0) : 2, canvas.height);
    gl.uniform4f(uniform.uMeshArea, faceArea.cx, 1 - faceArea.cy, k.dx, -k.dy);
    gl.uniform4f(uniform.uMeshTurn, Math.cos(t), Math.sin(t), k.scale, lastPaneAspect);
    gl.uniform1f(uniform.uMeshSmooth, Math.max(0, Number(params.meshSmooth) || 0) * dpr);
    const avoid = String(params.meshAvoid || '').split(',').map((s) => s.trim()).filter(Boolean);
    const avoided = RIG_PARTS.map(({ label }) => (avoid.includes(label) ? 1 : 0));
    gl.uniform1fv(uniform.uMeshAvoid, avoided);
    gl.uniform2f(uniform.uMeshClear, Math.max(0.001, Number(params.meshAvoidFade) || 0) * (lastCover ? lastCover[1] : 1),
      avoided.some(Boolean) ? 1 : 0);
    meshShown = `${meshAt.x},${meshAt.y},${level}`;
  };
  const parallaxUniforms = () => {
    const level = parallaxLevel();
    const amount = Math.max(0, Number(params.parallaxAmount) || 0) * level * (params.parallaxInvert === true ? -1 : 1);
    const aspect = canvas.width / Math.max(1, canvas.height);
    const vertical = Math.max(0, Number(params.parallaxVertical) || 0);
    const steps = level > 0 && amount !== 0 ? Math.min(8, Math.max(1, Math.round(Number(params.parallaxSteps) || 4))) : 0;
    gl.uniform4f(uniform.uParallax, (parallaxAt.x * amount) / aspect, parallaxAt.y * amount * vertical,
      Math.min(1, Math.max(0, Number(params.parallaxFocus) || 0)), steps);
    parallaxShown = { x: parallaxAt.x, y: parallaxAt.y, level };
  };
  const touchUniforms = () => {
    const strength = touchStrength() * Math.min(1, touch.level);
    const pressDepth = Math.max(1, touch.level);
    const n = (key) => Math.max(0, Number(params[key]) || 0);
    gl.uniform4f(uniform.uTouch, Number.isFinite(touch.x) ? touch.x : 0.5, Number.isFinite(touch.y) ? 1 - touch.y : 0.5,
      n('touchRadius'), strength);
    // The drag in screen units (y up), and the dent's depth (deeper while pressed).
    gl.uniform4f(uniform.uTouchPush, touch.dragX, -touch.dragY, n('touchDent') * pressDepth, n('touchShade'));
    gl.uniform4f(uniform.uTouchSkin, touchMaskReady && params.touchSkinMask !== false ? 1 : 0,
      Math.min(1, n('touchGlass')), touchLight.x, touchLight.y);
  };

  // Visor display: the cell pass's program and its two targets (one texel per cell), half float
  // where it can be rendered to, else 8 bit with a little dither so slow fades still reach 0.
  const display = (() => {
    if (!isWebGL2) return null;
    const prog = link(vertexSource, displaySource);
    if (!prog) return null;
    const names = ['uVideo', 'uPrev', 'uGrid', 'uCellPx', 'uRes', 'uGeo', 'uCover', 'uPaneEdge', 'uStream', 'uFace', 'uLevel', 'uRate', 'uShimmer', 'uContour'];
    return {
      prog,
      at: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(prog, name)])),
      half: !!gl.getExtension('EXT_color_buffer_float'),
      targets: [0, 1].map(() => ({ texture: gl.createTexture(), buffer: gl.createFramebuffer() })),
      cols: 0, rows: 0, current: 0, last: 0,
    };
  })();
  const sizeDisplay = (cols, rows) => {
    if (display.cols === cols && display.rows === rows) return;
    display.cols = cols;
    display.rows = rows;
    display.targets.forEach((target) => {
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      if (display.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, cols, rows, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    if (display.half && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      display.half = false;
      display.cols = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      sizeDisplay(cols, rows);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  const displayLevel = () => (display && frameStacked ? strength('display') : 0);
  // Runs the cell pass (one step of the streams, the lag and the afterglow) and binds the result
  // to texture unit 8; then the display's uniforms. Leaves the main program in use.
  const displayUniforms = (cover) => {
    const level = displayLevel();
    const n = (key, fallback) => { const v = Number(params[key]); return Number.isFinite(v) ? v : fallback; };
    if (level <= 0) {
      gl.uniform4f(uniform.uDisplayLook, 0, 0, 0, 0);
      display && (display.last = 0);
      return;
    }
    const cellW = Math.max(1, n('displayCell', 3) * pixelRatio);
    const cellH = Math.max(1, cellW * Math.max(0.25, n('displayAspect', 2)));
    // The grid turns with the lines, so it covers the canvas's diagonal; its centre is the canvas's.
    const turn = (n('displayRotate', 0) * Math.PI) / 180;
    const span = Math.hypot(canvas.width, canvas.height) + 2 * Math.max(0, n('displayWave', 0)) * pixelRatio;
    const cols = Math.max(1, Math.ceil(span / cellW));
    const rows = Math.max(1, Math.ceil(span / cellH));
    const geo = [Math.cos(turn), Math.sin(turn), (cols * cellW) / 2, (rows * cellH) / 2];
    sizeDisplay(cols, rows);
    const now = performance.now() / 1000;
    const dt = display.last ? Math.min(0.1, Math.max(0.001, now - display.last)) : 0.016;
    display.last = now;
    const share = (seconds) => 1 - Math.exp(-dt / Math.max(0.001, seconds));
    const from = display.targets[display.current];
    const to = display.targets[1 - display.current];
    display.current = 1 - display.current;

    gl.viewport(0, 0, cols, rows);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
    gl.useProgram(display.prog);
    const at = display.at;
    gl.uniform1i(at.uVideo, 0);
    gl.uniform1i(at.uPrev, 9);
    gl.uniform2f(at.uGrid, cols, rows);
    gl.uniform2f(at.uCellPx, cellW, cellH);
    gl.uniform2f(at.uRes, canvas.width, canvas.height);
    gl.uniform4f(at.uGeo, ...geo);
    gl.uniform2f(at.uCover, cover[0], cover[1]);
    gl.uniform1f(at.uPaneEdge, 1 / Math.max(video.videoHeight, 1));
    gl.uniform4f(at.uStream, Math.max(0, n('displaySpeed', 9)), Math.min(1, Math.max(0, n('displayRun', 0.7))),
      Math.max(1, n('displayPeriod', 14)), gsap.ticker.time % 1000);
    gl.uniform4f(at.uFace, n('displayFaceBlack', 0.08), n('displayFaceWhite', 0.6), Math.max(0, n('displayFace', 1.6)),
      Math.max(0, n('displayBlur', 2.5)));
    gl.uniform4f(at.uLevel, Math.max(0, n('displayBase', 0.42)), Math.max(0, n('displayDensify', 0.5)), display.half ? 0 : 1.5 / 255,
      Math.min(1, Math.max(0, n('displayDrops', 0.12))));
    gl.uniform4f(at.uShimmer, Math.max(0, n('displayShimmer', 0.35)), Math.max(1, n('displayShimmerSize', 18)),
      Math.max(0, n('displayShimmerSpeed', 0.15)), cellH / cellW);
    gl.uniform3f(at.uContour, Math.max(0, n('displayContours', 0.6)), Math.max(0.002, n('displayContourStep', 0.035)),
      Math.min(1, Math.max(0.01, n('displayContourWidth', 0.3))));
    gl.uniform3f(at.uRate, share(n('displayLag', 0.25)), share(n('displayRise', 0.04)), share(n('displayFade', 0.6)));
    gl.activeTexture(gl.TEXTURE9);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frames[latest]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, to.texture);
    gl.activeTexture(gl.TEXTURE0);

    const flags = maskFlags(params.displayMask);
    gl.uniform4f(uniform.uDisplayGrid, cellW, cellH, cols, rows);
    gl.uniform4f(uniform.uDisplayGeo, ...geo);
    gl.uniform4f(uniform.uDisplayWave, Math.max(0, n('displayWave', 0)) * pixelRatio, Math.max(1, n('displayWaveLength', 160)) * pixelRatio,
      n('displayWaveSpeed', 0.6), gsap.ticker.time % 1000);
    gl.uniform4f(uniform.uDisplayEdge, Math.max(0, n('displayInset', 0)), Math.max(0.01, n('displayInsetSoft', 1.5)),
      Math.max(0.01, n('displayEdgeBlurWidth', 4)), Math.min(1, Math.max(0, n('displayEdgeBlur', 0))));
    {
      const [kx, ky] = cover;
      gl.uniform2f(uniform.uDisplayCentre, (n('displayBulgeX', 0.47) - 0.5) / kx + 0.5, 1 - ((n('displayBulgeY', 0.24) - 0.5) / ky + 0.5));
    }
    gl.uniform3f(uniform.uDisplayCurve, Math.max(-1, Math.min(1, n('displayBulge', 0))), Math.max(0.1, n('displayBulgeReach', 6)), Math.min(1, Math.max(0, n('displayCurveShade', 0))));
    gl.uniform1f(uniform.uDisplayDrift, Math.max(0, n('displayWaveDrift', 0.3)));
    gl.uniform4f(uniform.uDisplayLook, level * Math.min(1, Math.max(0, n('displayOpacity', 0.85))),
      Math.min(1, Math.max(0, n('displayLine', 0.45))), Math.max(0, n('displayLineSoft', 0.35)), params.displayAbove === true ? 1 : 0);
    gl.uniform2f(uniform.uDisplayGlow, Math.max(0, n('displayGlow', 0.55)), Math.max(0, n('displaySeeThrough', 0.25)));
    gl.uniform4f(uniform.uDisplayMaskA, ...flags.slice(0, 4));
    gl.uniform4f(uniform.uDisplayMaskB, ...flags.slice(4, 8));
    gl.uniform4f(uniform.uDisplayLow, ...hexColor(params.displayLow), hexAlpha(params.displayLow));
    gl.uniform4f(uniform.uDisplayMid, ...hexColor(params.displayMid), hexAlpha(params.displayMid));
    gl.uniform4f(uniform.uDisplayHigh, ...hexColor(params.displayHigh), hexAlpha(params.displayHigh));
    gl.uniform3f(uniform.uDisplayKeep, Math.min(1, Math.max(0, n('displayKeep', 0.6))), n('displayKeepFrom', 0.55),
      Math.max(0, GLASS_BLENDS.indexOf(params.displayBlend)));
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
    // Only the rewind itself: the menu's breathe moves the head too, and should play clean.
    const inRewind = previewing ? previewing === 'rewind' : scene.menuOpen && sequence.name === 'rewind';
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
    const clock = sequenceTime(now);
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
      case 'face touch': return faceTouchSignal.level;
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
  // Applied when a setting changes: from the panel (refresh) and every tick, so keys on the effects
  // timeline (the gradient's Start and End pushed along the scroll, say) play out. Returns true
  // when it changed something (the canvas then redraws, since layers above it undo the darken).
  let darkenShown = '';
  let overlayLight = 1; // the overlay canvases' light-up brightness, as last set
  const darkenKeys = ['bgDarkenColor', 'bgDarkenColor2', 'bgDarkenAlpha1', 'bgDarkenAlpha2', 'bgDarkenOpacity', 'bgDarkenBlend',
    'bgDarkenFill', 'bgDarkenStart', 'bgDarkenEnd', 'bgDarkenAngle', 'bgDarkenX', 'bgDarkenY', 'bgDarkenSize'];
  const applyDarken = () => {
    if (!overlayEl) return false;
    const key = darkenKeys.map((k) => params[k]).join('|');
    if (key === darkenShown) return false;
    darkenShown = key;
    const rgba = (hex, alpha) => {
      const [r, g, b] = hexColor(hex || '#000000').map((v) => Math.round(v * 255));
      return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, Number(alpha))) * hexAlpha(hex || '#000000')})`;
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
    return true;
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
  const layerBase = (id) => {
    if (params[`${id}On`] !== true) return 0;
    const base = Math.max(0, Math.min(1, Number(params[`${id}Amount`]) || 0));
    if (reducedMotion) return String(params[`${id}Drive`]).includes('always') ? base : 0;
    return base * levelOf(params[`${id}Drive`], id);
  };
  // Brighter (or dimmer) while she is touched: <id>Touch is added at a full face touch, in
  // proportion to it (the same signal that lights up the ASCII in the visor). Drawn only near the
  // glass (faceTouchLightReach), so it is passed apart from the base.
  const layerTouch = (id) => {
    if (params[`${id}On`] !== true || reducedMotion) return 0;
    return faceTouchSignal.level * (Number(params[`${id}Touch`]) || 0) * levelOf(params[`${id}Drive`], id);
  };
  const layerLevel = (id) => Math.max(0, layerBase(id) + layerTouch(id));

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

  // A color as #rrggbb or #rrggbbaa (the panel adds the alpha when it is under 1): its red,
  // green and blue 0 to 1, and its alpha separately (1 when it has none).
  const hexColor = (hex) => {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})(?:[\da-f]{2})?$/i.exec(String(hex).trim());
    return match ? match.slice(1, 4).map((part) => parseInt(part, 16) / 255) : [1, 1, 1];
  };
  const hexAlpha = (hex) => {
    const match = /^#?[\da-f]{6}([\da-f]{2})$/i.exec(String(hex).trim());
    return match ? parseInt(match[1], 16) / 255 : 1;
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
    if (displayLevel() > 0) {
      cleanList(params.displayMask).forEach((name) => used.add(name));
      if (Number(params.displayInset) > 0 || Number(params.displayEdgeBlur) > 0 || Number(params.displayBulge) !== 0 || Number(params.displayCurveShade) > 0) used.add('inner'); // needs the glass's distance field
    }
    if (distortLevel() > 0) used.add('inner'); // the distortion reads the glass and its distance field
    if (reflectLevel() > 0 && Number(params.reflectRim) > 0) used.add('inner'); // the reflection's rim
    if (params.reflectFresnelOn === true && strength('reflect') * fresnelFrames() > 0) used.add('inner'); // its Fresnel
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
      lensNeed(LENS_MASK_SHAPES.glass), params.reflectOn === true && Number(params.reflectRim) > 0 ? p('reflectRimWidth') : 0,
      params.reflectOn === true && params.reflectFresnelOn === true ? p('reflectFresnelWidth') : 0);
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
    const touches = [];
    VISOR_LAYERS.forEach(({ id }) => {
      const flags = maskFlags(params[`${id}Mask`]);
      colors.push(...hexColor(params[`${id}Color`]), frameStacked ? layerBase(id) * hexAlpha(params[`${id}Color`]) : 0);
      touches.push(frameStacked ? layerTouch(id) * hexAlpha(params[`${id}Color`]) : 0);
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
    gl.uniform1fv(uniform.uLayerTouch, touches);
    const lightAvoid = String(params.faceTouchLightAvoid || '').split(',').map((s) => s.trim()).filter(Boolean);
    gl.uniform1fv(uniform.uLightAvoid, RIG_PARTS.map(({ label }) => (lightAvoid.includes(label) ? 1 : 0)));
    gl.uniform1fv(uniform.uLayerAvoid, VISOR_LAYERS.flatMap(({ id }) => {
      const list = String(params[`${id}Avoid`] || '').split(',').map((s) => s.trim());
      return RIG_PARTS.map(({ label }) => (list.includes(label) ? 1 : 0));
    }));
    gl.uniform4f(uniform.uLayerAvoidLook, Math.min(0.99, Math.max(0, Number(params.lightAvoidEdge) || 0)),
      Math.max(0.01, Number(params.lightAvoidSoft) || 0.45), Math.min(1, Math.max(0, Number(params.lightAvoidAmount ?? 1))),
      frameStacked ? lightAvoidHeld() : 0);
    gl.uniform1fv(uniform.uLayerFar, VISOR_LAYERS.map(({ id }) => Math.max(0, Number(params[`${id}Reach`]) || 0)));
    gl.uniform1f(uniform.uLayerFarSoft, Math.min(1, Math.max(0.01, Number(params.lightReachSoft) || 0.4)));
    gl.uniform1f(uniform.uLayerAvoidBlur, (Math.max(0, Number(params.lightAvoidBlur) || 0) / 100) * (lastCover ? lastCover[1] : 1));
    gl.uniform2f(uniform.uLayerReach, Math.max(0.01, Number(params.faceTouchLightReach) || 0),
      Math.min(1, Math.max(0.01, Number(params.faceTouchLightSoft) || 0.6)));

    gl.uniform1f(uniform.uStack, frameStacked ? 1 : 0);
    gl.uniform1f(uniform.uPaneEdge, 1 / Math.max(video.videoHeight, 1));
    gl.uniform4f(uniform.uGrade, Number(params.gradeBlack), Number(params.gradeWhite), Number(params.gradeGamma),
      Number(params.gradeOut));
    gl.uniform2f(uniform.uGradeColor, params.gradeOn === false ? 1 : Math.min(1, Math.max(0, Number(params.gradeColor) || 0)), params.gradeOn === false ? 1 : Math.min(1, Math.max(0, Number(params.gradeColorTone) || 0)));
    gl.uniform1f(uniform.uBackdrop, Number(params.backdrop));
    gl.uniform4f(uniform.uBg, params.bgOn === false ? 0 : 1, Math.max(0, Number(params.bgContrast) || 0),
      Number(params.bgPivot) || 0, Math.min(1, Math.max(0, Number(params.bgColor) || 0)));
    const bgTint = hexColor(params.bgTint || '#000000');
    gl.uniform4f(uniform.uBgTint, bgTint[0], bgTint[1], bgTint[2], Math.min(1, Math.max(0, Number(params.bgTintAmount) || 0)) * hexAlpha(params.bgTint || '#000000'));
    {
      const unit = (v) => Math.min(1, Math.max(0, Number(v) || 0));
      const c1 = hexColor(params.bgGradColor1 || '#000000');
      const c2 = hexColor(params.bgGradColor2 || '#000000');
      gl.uniform4f(uniform.uBgGradA, c1[0], c1[1], c1[2], unit(params.bgGradAlpha1) * hexAlpha(params.bgGradColor1 || '#000000'));
      gl.uniform4f(uniform.uBgGradB, c2[0], c2[1], c2[2], unit(params.bgGradAlpha2) * hexAlpha(params.bgGradColor2 || '#000000'));
      gl.uniform4f(uniform.uBgGrad, params.bgOn === false ? 0 : unit(params.bgGradOpacity), ((Number(params.bgGradAngle) || 0) * Math.PI) / 180,
        (Number(params.bgGradStart) || 0) / 100, (Number(params.bgGradEnd ?? 100)) / 100);
      const light = (key) => (params.lightOn === false ? 1 : Math.max(0, Number(params[key] ?? 1)));
      gl.uniform4f(uniform.uLight, light('lightExposure'), light('lightBackground'), light('lightSubject'), light('lightGlass'));
      gl.uniform4f(uniform.uBgGradLook, Math.max(0, GLASS_BLENDS.indexOf(params.bgGradBlend)), params.bgGradEase === 'smooth' ? 1 : 0,
        Math.max(0, Number(params.bgGradDither) || 0), 0);
      const num = (key, fallback = 0) => (Number.isFinite(Number(params[key])) ? Number(params[key]) : fallback);
      const base = hexColor(params.bgReplaceColor || '#000000');
      const glow = hexColor(params.bgReplaceGlow || '#000000');
      gl.uniform4f(uniform.uBgReplace, params.bgReplaceOn ? 1 : 0, unit(num('bgReplaceMatteFrom', 0.05)),
        unit(num('bgReplaceMatteTo', 0.95)), unit(num('bgReplaceEdgeClean', 1)));
      gl.uniform4f(uniform.uBgReplaceLook, Math.max(0.1, num('bgReplaceEdgeReach', 3)), Math.max(0, num('bgReplaceDither', 1)),
        Math.max(0.01, num('bgReplaceGlowSize', 1.4)), Math.max(0.05, num('bgReplaceGlowFalloff', 1.6)));
      gl.uniform4f(uniform.uBgReplaceA, base[0], base[1], base[2], 0);
      gl.uniform4f(uniform.uBgReplaceB, glow[0], glow[1], glow[2], Math.max(0, num('bgReplaceGlowAmount', 1)) * hexAlpha(params.bgReplaceGlow || '#000000'));
      gl.uniform2f(uniform.uBgReplacePos, num('bgReplaceGlowX', 15) / 100, num('bgReplaceGlowY', 10) / 100);
      gl.uniform1f(uniform.uOutDither, Math.max(0, num('outDither', 1)));
    }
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
    lastCover = cover;
    rigView.cover = cover;
    rigView.aspect = paneWidth / Math.max(1, paneHeight);
    lastPaneAspect = paneWidth / Math.max(1, paneHeight);
    // Sides: cut every hero layer (CSS clip on the container's canvases and video) to the picture.
    const cut = params.heroSides !== 'extend' && (cover[0] > 1.0005 || cover[1] > 1.0005);
    const clip = cut ? `inset(${((canvas.clientHeight * (1 - 1 / cover[1])) / 2).toFixed(1)}px ${((canvas.clientWidth * (1 - 1 / cover[0])) / 2).toFixed(1)}px)` : 'none';
    if (container.style.getPropertyValue('--hero-clip') !== clip) container.style.setProperty('--hero-clip', clip);
    gl.uniform2f(uniform.uCover, cover[0], cover[1]);
    visorUniforms(cover); // before binding the lens's target: it may draw the mask field
    if (display) displayUniforms(cover); // the display's cell pass, likewise before the lens's target
    pixUniforms();
    trailUniforms();
    touchUniforms();
    parallaxUniforms();
    meshUniforms();
    rigUniforms();
    relightUniforms();
    helmetUniforms();
    reflectUniforms();
    distortUniforms();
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
    pixelRatio = heroPixelRatio(MAX_PIXEL_RATIO);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (hasFrame) draw();
  };
  new ResizeObserver(resize).observe(container);
  onRenderScale(resize);
  // The render scale is a setting here (panel, Save); every hero layer reads it from core.
  setRenderScale(params.renderScale);
  gsap.ticker.add(() => setRenderScale(params.renderScale));
  resize();

  let visible = true;
  // Off screen, or covered by the section rising over the hero: not drawn.
  observeHero(container, (shown) => {
    visible = shown;
    if (visible) dirty = true;
  });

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
    if (applyDarken()) drawWanted = true; // keyed darken settings (effects timeline)
    // The overlay canvases' light (lightOverlays times exposure), as a CSS brightness, set only
    // while it isn't 1 (and once back to 1), so their own modules' styles are left alone.
    {
      const k = params.lightOn === false ? 1
        : Math.max(0, Number(params.lightOverlays ?? 1)) * Math.max(0, Number(params.lightExposure ?? 1));
      const shown = Math.round(k * 1000) / 1000;
      if (shown !== 1 || overlayLight !== 1) {
        overlayLight = shown;
        const filter = shown === 1 ? '' : `brightness(${shown})`;
        canvas.parentElement?.querySelectorAll(':scope > canvas').forEach((el) => {
          if (el !== canvas && el.dataset.layer !== 'ascii-backdrop' && el.style.filter !== filter) el.style.filter = filter;
        });
      }
    }
    steerLight();
    steerFocus(dt);
    updateTouch(dt);
    steerTouchLight(dt);
    steerParallax(dt);
    steerMesh(dt);
    steerHelmet(dt);
    steerDistort(dt);
    updateRig(dt);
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
    const effectOn = reflectMoving() || edgeMoving || focusActive() || touchActive() || rigActive() || parallaxMoving() || meshMoving() || helmetMoving() || distortMoving() || displayLevel() > 0 || (display && display.last > 0) || (trailActive() && trail.live()) || pix.active || (frameStacked && strength('relight') > 0 && (lightMoving() || presenceMoving())) || rgbUniforms().amount > 0.05 || rollPos !== 0 || splitVisible() || interlaceVisible() || lensActive()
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
