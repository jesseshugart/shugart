/**
 * Depth still (2026-12-07, Jesse: a test beside the hero video, after amaterasu.ai's hero): the
 * still of her with transparency (assets/images/hero/still.webp), its depth map and normal map
 * (made in Build/depth: still_depth.py, still_normals.py), drawn by three.js over a background of
 * its own, answering the cursor three ways:
 *   - depth parallax, ray marched (`depthUv` in the shader, after amaterasu's `advancedDepth`): a
 *     ray from each pixel steps through the depth map toward the cursor's angle (`steps`, then
 *     halving back to the surface within `hit`), so near parts slide over far ones and hide them.
 *     `amountX` / `amountY` is how far, `perspective` grows the shift away from the centre (reads as
 *     turning, not sliding), `focus` is the depth that stays still (0 the front);
 *   - tilt: the camera moves with the cursor (`cameraX`, `cameraY`, world units) and keeps looking
 *     at her, so the whole plane turns in 3D;
 *   - light: two coloured point lights follow the cursor across the normal map (`light0`,
 *     `light1`: colour, strength, place, how far the cursor moves them, reach), over `ambient`.
 * The cursor is eased heavily (`ease`, the share of the gap closed per 60th of a second; theirs
 * 0.04). Depth comes packed in two 8-bit channels (red the high byte, green the low), so the ray
 * march keeps 16-bit precision.
 *
 * init(container, settings, options) returns { params, state, update, destroy }. Change `params`
 * and call update() for settings that rebuild uniforms (colours); the rest are read every frame.
 *
 * For the hero's dormant state (modules/hero-dormant.js) it can be framed and quieted from outside:
 *   - options.placeRect(): her framing, { cx, cy, height } in css px of the container (her centre
 *     and full height), in place of `height`, `x` and `y`; optionally `landed` ({ cx, cy, height }),
 *     where she will be once landed, for the grade (the hero grows her to it as she rises);
 *   - state.lock (0 to 1): the cursor's lean, tilt, perspective and lights fading out, so at 1 she
 *     is the flat picture, exactly placed;
 *   - state.presence (0 to 1): the cursor's effect overall (it eases in after the preloader);
 *   - state.figure (0 to 1): her opacity over the background;
 *   - state.backgroundOnly: draw the background alone, her (and her jacket and cable) hidden (the
 *     hero keeps it behind the video, which has her cut out, once she has landed);
 *   - state.paused: skip drawing;
 *   - state.grade (0 to 1): her look moved to the hero's (see the grade below);
 *   - options.manual: no frame loop of its own; the caller calls render() (the hero's dormant
 *     state does, in the GSAP ticker after the hero has drawn, so it can read the hero's canvas).
 *
 * The grade (2026-12-07, Jesse: grade the still as she rises so the hand-off matches): with
 * options.heroCanvas and options.gradeRect() ({ rect: the hero canvas's box in css px, drop: how
 * far she still is below her landing place, css px, darken: the page's darken overlay or null }),
 * every pixel takes the hero's own rendered colour from where it will be once landed (the hero's
 * canvas read each frame; she and her background are moved together by the drop, so the picture
 * matches without a ghost). Outside the hero's box (her body below it) a brightness to colour
 * curve fitted from the two aligned pictures (GRADE_LUT, 16 steps, mean error 11 of 255 on her)
 * stands in. The page's darken overlay (solid fill, normal or darken blend) and the hero's own
 * background (lighten over #0a0a0a) are applied as the page stacks them.
 */

import * as THREE from 'three';

const ASSETS = {
  picture: './assets/images/hero/still.webp',
  depth: './assets/images/hero/still-depth.png',
  normal: './assets/images/hero/still-normal.webp',
  // The jacket as its own layer (Build/depth/still_jacket.py, still_web.py): her without it (a
  // band of neck and helmet carried down under its edges) and the jacket's own depth (blue: its cut).
  back: './assets/images/hero/still-back.webp',
  depthBack: './assets/images/hero/still-depth-back.png',
  depthJacket: './assets/images/hero/still-depth-jacket.png',
  // The cable on its own layer (Jesse's cable.png, still_web.py): its own depth, blue its cut; out of the back.
  depthCable: './assets/images/hero/still-depth-cable.png',
  // Masks for the ASCII layers, at half size: red her face under the glass, green the visor glass,
  // blue the display matte; the video's first frame's mattes placed on the still (its row 500).
  masks: './assets/images/hero/still-masks.png',
};

export const params = {
  // Depth parallax
  depth: 0.32, // all of it at once: scales the lean and the perspective (1 as amaterasu's, at the
  // test page's size; in the hero she is drawn about 1.5 times larger, so 0.65 matches what the test
  // page showed)
  amountX: 0.05, // how far the ray leans across at the window's edge (amaterasu 0.05)
  amountY: 0.158, // and up (the cursor in the top half)
  amountDown: 0.035, // and down (the cursor in the bottom half; Jesse 2026-12-08)
  amountYInvert: true, // flips the up and down lean: the cursor low acts as the cursor high
  perspective: 0.15, // the shift grows away from the centre by this much (0 a plain slide)
  focus: 0.35, // the depth that stays put, 0 the front, 1 the back
  // The jacket on its own layer, over her: lifted toward the viewer by a share of the depth, by
  // its own depth from the collar (about 0.4) to the shoulder (about 0.9), so each can stand off
  // her neck and helmet by its own amount. Flat at rest, so the lock is unchanged.
  jacketOn: true,
  jacketCollar: 0.12,
  jacketShoulder: 0.29,
  cableLift: 0, // the cable on its own layer, lifted toward the viewer by this share of the depth (0 where it is)
  // Her outline as a hard line moving with her: the cut is read through the depth smoothed by this
  // many halvings (each twice as wide), so it moves as a piece instead of stretching at steep edges; 0 off
  edgeRigid: 4,
  jacketZoom: 0, // how much of the lift goes into the perspective's zoom (1 as physics: nearer, larger, so it swells at rest)
  // The jacket's shadow on her (her neck under the collar): a soft copy of its cut, offset, moving
  // with the jacket; shown before she rises, gone as she lands
  jacketShadow: 0, // strength (off: Jesse 2026-12-08, it didn't work for him)
  jacketShadowX: 0, // offset, her heights (+ right)
  jacketShadowY: -0.05, // and (+ up, onto her neck)
  jacketShadowSoft: 0, // softness, her heights
  jacketShadowFollow: 1.05, // how far it moves with the lean against the jacket (its lift times this)
  steps: 45, // ray march steps (amaterasu 45)
  hit: 0.01, // how close to the surface the march stops
  ease: 0.04, // share of the cursor's gap closed per 60th of a second (amaterasu 0.04)
  easeY: 0.04, // the same for up and down alone (lower is slower)
  // Tilt
  cameraX: 0.06, // world units the camera moves across at the window's edge (she is 1 tall)
  cameraY: 0.08, // and up
  // Drift: she slides with the cursor as well as turning (as amaterasu's figure), her heights at
  // the window's edge (+ toward the cursor, - away); eased and faded with the rest of the effect,
  // so she is in place at the lock
  shiftX: -0.035, // away from the cursor (Jesse 2026-12-08)
  shiftY: 0.009, // toward the cursor up and down (Jesse 2026-12-08), her heights at the window's edge
  leaveRest: false, // the cursor leaving the window: false holds her where it left, true returns her to rest
  shiftDown: 0.04, // her drift down with the cursor in the bottom half (Jesse 2026-12-08: she only tilted there, anchored on her shoulder); Drift up is the top half
  upDownBlend: 0.4, // the up and down rates (drift and depth) blend across this much either side of the middle, share of half the window (0: a hard switch, which reads as a sticky spot)
  shiftYCurve: 1, // 1 even (smooth through the middle); higher only grows it toward the edges, keep 1 unless Drift up is well past the parallax's push
  fov: 30, // degrees
  // Her place (the dormant framing)
  height: 0.98, // her picture's height, share of the window's
  x: 0, // centre, share of the window's width from the middle (+ right)
  y: 0, // and of its height (+ up)
  // Light
  ambient: 0.9, // the picture's own light kept
  light0Color: '#4fc5b0', // amaterasu's two lights' colours
  light0Strength: 0.45,
  light0X: 0.6, light0Y: 0.8, light0Z: 0.58, // its place: across and up from her centre, toward the viewer (her heights)
  light0Follow: 1.59, // how far the cursor moves it (her heights at the window's edge)
  light0Reach: 1.6, // where its light has faded out (her heights)
  light1Color: '#2b83bc',
  light1Strength: 0.55,
  light1X: -0.8, light1Y: -0.4, light1Z: 0.4,
  light1Follow: 1.62,
  light1Reach: 1.6,
  // Background
  bgColor: '#111111',
  bgGlow: '#262a30',
  bgGlowAmount: 1,
  bgGlowX: 0.62, // centre, share of the window across
  bgGlowY: 0.42, // and down
  bgGlowSize: 0.75, // radius, window heights
  bgGlowFalloff: 1.4,
  // The flowing gradient (after amaterasu's hero background; our own shader): a bright curve across
  // the window, bent by three layers of drifting noise and travelling waves, from Colour 1 where it
  // is low to Colour 2 where it peaks. Laid over the base and glow by Amount.
  bgFlowOn: true,
  bgFlowAmount: 1,
  bgFlowColor1: '#83a7ba',
  bgFlowColor2: '#9ac8d5',
  bgFlowMax: 0.86, // the curve's value that reaches Colour 2
  bgFlowSpeed: 0.9, // the clouds' clock, units a second (amaterasu about 0.3; Jesse wanted faster)
  // The light: from one side of a diagonal line through this point (Jesse, 2026-12-08: from the upper
  // right, its edge running from the top left to the bottom right behind her; dark below and left,
  // as amaterasu's). Shape 'edge' lights the side above the line, fading across Spread; 'ridge' is
  // brightest on the line and falls away to either side.
  bgFlowShape: 'edge',
  bgFlowPeak: 0.49, // the line passes through this point: share across
  bgFlowPeakY: 0.48, // and down
  bgFlowAngle: 27, // the line's direction, degrees (0 level, + down to the right; -40 bottom left to top right)
  bgFlowSpread: 0.9, // the fade's width, window heights (negative: the light from the other side)
  bgFlowVertical: 0, // how much it falls off toward the top (0 none)
  // Passing clouds (Jesse, 2026-12-08: lighter, bigger, softer and more pronounced than the first
  // noise, which read as dark splotches): large soft billows of light laid over the light above, only
  // ever brightening it, drifting across and slowly changing shape.
  bgCloudAmount: 0.72, // how strongly they show (0 none)
  bgCloudColor: '#e5fbff', // their light
  bgCloudSize: 1.2, // a cloud's size, window heights
  bgCloudCover: 0.42, // how much of the sky they cover (0 to 1)
  bgCloudSoft: 0.58, // how blurred their edges are (0 crisp to 1 very soft)
  bgCloudDetail: 0.19, // finer billows inside them (0 smooth blobs)
  bgCloudDriftX: -0.15, // drift, window heights per unit of the clock (+ right)
  bgCloudDriftY: -0.34, // (+ down)
  bgCloudChange: 0.32, // how fast they change shape
  bgCloudInShadow: 0.25, // how much they show on the dark side (1 as much as in the light)
  // God rays (Jesse, 2026-12-08: a directional light from the top left to the bottom right, in the
  // background only, to justify the hard highlights along her face's edge): beams fanning out of a
  // source, broken by moving noise, fading with distance, with a soft haze in the cone and dust.
  rayOn: true,
  rayColor: '#d6f7ff', // the light's colour
  rayIntensity: 0.9, // its strength
  rayBlend: 'add', // RAY_BLENDS: screen, add, lighten, soft light, overlay
  rayX: 0.468, // where the beam starts (the middle of its start), share of the window across (outside it is fine)
  rayY: 1.104, // and down
  rayAngle: -90.1, // the beam's direction, degrees (0 right, + down)
  rayWidth: 0.922, // the beam's half width, window heights (a wide band of parallel shafts)
  rayFan: 10.3, // the shafts spread apart along the way, degrees (0 parallel)
  // The shafts' own direction (Jesse: parallel with the background's patterns, so no diagonal
  // lines over the vertical glyph columns): 'vertical', 'along the beam' or 'an angle' (rayShaftAngle).
  rayShafts: 'vertical',
  rayShaftAngle: 90, // with 'an angle': degrees (0 across, 90 vertical)
  raySoftness: 0.85, // the beam's edges (0 hard, 1 fades from the middle)
  rayLength: 3.2, // how far the light reaches, window heights
  rayFalloff: 1.99, // how it fades along the way (1 even, higher: sooner)
  rayNearFade: 0, // faded close to the source, window heights
  rayCount: 12.5, // shafts across the beam (how fine)
  rayContrast: 2.2, // beam sharpness (higher: thin bright shafts, darker gaps)
  rayVariation: 0.56, // how much the beams differ in width and strength
  rayBreakup: 0.6, // beams broken along their length (0 unbroken)
  rayHaze: 0.19, // soft light filling the cone between the beams
  rayDrift: 0.04, // the beams slide across the cone, beams a second
  rayShimmer: 0.405, // their shapes change, per second
  rayFlowReverse: true, // the breaks along the shafts flow back toward the source (up) instead of away from it
  rayFlicker: 0.12, // the light's strength breathing (0 steady)
  rayFlickerSpeed: 0.35, // how fast it breathes
  raySway: 0.4, // the direction swings, degrees
  raySwaySpeed: 0.1, // how fast it swings
  rayFollow: -0.06, // the source moves with the cursor, window heights at the edge (0 still)
  rayDust: 0, // floating specks lit inside the beams (0 none)
  rayDustSize: 1.6, // their size, css px
  rayDustDensity: 0.05, // how many (0 to 1)
  rayDustSpeed: -0.214, // their drift along the light, window heights a second
  // Heat haze (Arc's Jet Exhaust Heat, after Lucas Bebber for Codrops, rebuilt; Jesse, 2026-12-08:
  // on the dream still, shaped by a plume): the picture itself shimmers where the heat is, shifted
  // by two fast sine waves (across and down), as the air behind a jet engine.
  hazeOn: true,
  hazeStrength: 2.2, // 1 the original's shimmer (0.25% across, 0.16% down of the window)
  hazeSpeed: 0, // the waves' speed (1 the original's)
  hazeWaveX: 113, // waves across the window
  hazeWaveY: 18, // waves down it
  // The plume runs from its start to its end (Jesse: position both), shares of the window; it
  // flows from the start toward the end and has faded out by the end.
  hazeX: 0.489, // start across
  hazeY: 0.765, // start down (1 the bottom edge)
  hazeEndX: 0.49, // end across
  hazeEndY: 1.149, // end down
  hazeWidth: 0.525, // its width at the point, window heights
  hazeSpread: 0.85, // how much it widens as it travels
  hazeCover: 0.42, // 1 a solid plume; lower breaks it into wisps
  hazeSoft: 0.08, // the wisps' softness
  hazeSize: 85, // the wisps' width, css px
  hazeStretch: 1.2, // how much taller than wide
  hazeRise: -0.9, // the wisps' rise, window heights a second
  hazeChurn: 0.83, // how fast they churn
  hazeWhere: 'her', // 'everything', 'the background' or 'her'
  hazeOver: true, // over the ASCII layers (bends their glyphs too), else under them (the picture only)
  // Blur and grain (Jesse, 2026-12-08): a Gaussian blur and moving grain over the finished still,
  // masked by a vignette: clear inside an ellipse, growing to full past its soft edge.
  vigOn: false,
  vigAmount: 0.36, // the whole effect (0 to 1)
  vigBlur: 36.5, // the blur at full strength, css px (the Gaussian's sigma)
  vigNoise: 0.55, // the grain at full strength (0 to 1)
  vigNoiseSize: 0.5, // grain size, css px
  vigNoiseRate: 26, // new grain a second (0 still)
  vigNoiseColor: 0, // 0 grey grain, 1 coloured
  vigX: 0.387, // the clear ellipse's centre, across (shares of the window)
  vigY: 0.516, // and down
  vigWidth: 0.55, // its half width, window heights
  vigHeight: 0.42, // its half height, window heights
  vigAngle: 12, // its turn, degrees
  vigSoft: 0.97, // the edge, in multiples of its size: full strength this far past the ellipse
  vigCurve: 1.12, // the edge's shape (above 1 holds off longer, then rises)
  // Diffuse (pixel scatter, as Photoshop's Diffuse filter): each pixel shows a random neighbour
  // within this distance, so edges break into a frosted, sandy scatter; under the blur and grain.
  vigScatter: 16, // the farthest a pixel is taken from at full strength, css px (0 off)
  vigScatterMode: 'darken only', // VIG_SCATTER_MODES: normal, lighten only, darken only, anisotropic (along edges)
  vigScatterSize: 1, // pixels scatter in clumps this size, css px
  vigScatterRate: 22, // new scatter a second (0 still)
  vigWhere: 'in the centre', // where the effect is: 'at the edges' (the ellipse clear) or 'in the centre'
  vigTarget: 'the background', // what it applies to (STILL_ASCII_TARGETS): only that part is blurred and grained,
  // and blurred from its own pixels only, so nothing around it bleeds in
  vigTargetInvert: false, // everything but that part
  vigSpill: true, // its blur, scatter and grain spread past the part's shape (over what is around it)
  vigView: false, // show the mask (white: full effect)
  dither: 1, // levels of dither on everything (hides banding)
  // Her edge: where the ray lands on the wall of her silhouette the picture is stretched; it fades
  // out from this much stretch (screen px per picture px) to this
  stretchFrom: 1.4,
  stretchTo: 2,
  // Her outline against the background, feathered inward over this many css px (Jesse: the
  // jagged edge where the depth stretches it; 0 off), read from her own cut, so it never depends on the lean.
  edgeFeather: 2,
  // Tuning views
  view: 'composite', // 'composite', 'depth', 'normals', 'light only'
  // ASCII layers (see ASCII_LAYERS below; one line per setting so the panel's Save can write them).
  // Layer 1: a passing texture in the background gradient (Jesse, 2026-12-08), lightening its highlights by screen.
  // ASCII layer 1
  ascii1On: true,
  ascii1Target: 'the background',
  ascii1InvertMask: false, // the target's opposite
  ascii1KeepOffGlass: false, // never on the visor glass (it takes the ASCII when she wakes)
  ascii1Edge: 'smooth', // 'cells': the mask read per cell, so the outline steps with the glyphs
  ascii1Opacity: 1,
  ascii1Blend: 'screen',
  ascii1Effect: 0.78, // 0 the picture itself, 1 the full glyph treatment
  ascii1Backing: 0.16, // black behind the glyphs (0 the picture shows between them)
  ascii1Chars: '.─┼█', // darkest to brightest
  ascii1Size: 12, // a cell's height, css px
  ascii1Aspect: 0.71, // its width over its height
  ascii1Bold: false,
  ascii1Black: 0.55, // levels on the picture's brightness
  ascii1White: 0.85,
  ascii1Gamma: 1,
  ascii1InvertLevels: false,
  ascii1Cutoff: 0, // cells darker than this stay empty
  ascii1Color: '#e8e8e8', // the ink
  ascii1Footage: 0, // how much the glyphs take the picture's own colour instead of the ink
  ascii1Dim: 0.11, // share of cells dimmed at any moment
  ascii1DimLevel: 0.49,
  ascii1Flicker: 0.03, // share of cells switched to a neighbouring glyph at each change
  ascii1Rate: 10.5, // changes a second
  ascii1DepthMix: 0, // 0 the picture, 1 the depth
  ascii1DepthBlack: 0.05, // depth at or under this reads as black (far; her head sits about 0.1 to 0.45)
  ascii1DepthWhite: 0.45, // and at or over this as white (near)
  ascii1DepthInvert: false,
  ascii1DepthEdge: 0.13, // outlines where the depth changes sharply (between parts of her)
  ascii1DepthEdgeGain: 21.5,
  ascii1Tones: 'all',
  ascii1ToneFrom: 0.72, // brightness where it starts to count
  ascii1ToneTo: 0.8, // where it counts fully (shadows: the reverse)
  ascii1HeatMask: 1,
  ascii1HeatBend: 17, // css px at full heat
  ascii1HeatSize: 331, // a column's width, css px
  ascii1HeatStretch: 3.8, // how much taller than wide
  ascii1HeatRise: 1.25, // window heights a second
  ascii1HeatCover: 0.39, // how much of the window is hot (0 to 1)
  ascii1HeatSoft: 0.22, // how soft its edges are
  ascii1HeatChange: 0.23, // how fast it churns
  ascii1HeatRipple: 1.6, // the bend's ripples per column
  ascii1HeatSource: 'everywhere', // 'everywhere', or 'a point': a plume rising from one place
  ascii1HeatX: 0.5, // the point: share of the window across
  ascii1HeatY: 0.85, // and down
  ascii1HeatAngle: 0, // which way the heat flows, degrees (0 up, 90 right, -90 left); everywhere too
  ascii1HeatReach: 0.8, // how far the plume travels, window heights
  ascii1HeatWidth: 0.165, // its width at the point, window heights
  ascii1HeatSpread: 0.15, // how much it widens as it travels (width gained per height)
  ascii1SweepMode: 'off', // a front crossing the layer, glyphs behind it: off, the rise, a loop, position
  ascii1SweepPos: 0.5, // where the front is (position; keyable), 0 not started, 1 across
  ascii1SweepFrom: 0.46, // the rise: the front starts at this share of the rise
  ascii1SweepTo: 1, // and is across by this share
  ascii1SweepLoop: 4, // a loop: seconds a pass
  ascii1SweepBounce: true, // a loop: there and back (off: starts over)
  ascii1SweepAngle: 0, // the way it moves, degrees, 0 up, 90 right
  ascii1SweepSide: 'behind the front', // glyphs where it has passed, or ahead of it
  ascii1SweepSoft: 0.03, // softness of the front (window heights)
  ascii1SweepRagged: 0.05, // a ragged, slowly wobbling front (window heights)
  ascii1SweepBand: 0.05, // the live band at the front where cells scramble (window heights)
  ascii1SweepScramble: 14, // changes a second in the band
  ascii1SweepGlow: 0.6, // brighter glyphs in the band
  // ASCII layer 2
  ascii2On: false,
  ascii2Target: 'her',
  ascii2InvertMask: false,
  ascii2KeepOffGlass: true,
  ascii2Edge: 'smooth',
  ascii2Opacity: 0.32,
  ascii2Blend: 'add',
  ascii2Effect: 0.71,
  ascii2Backing: 0.16,
  ascii2Chars: '.─┼█',
  ascii2Size: 7.5,
  ascii2Aspect: 1.59,
  ascii2Bold: false,
  ascii2Black: 0,
  ascii2White: 0.85,
  ascii2Gamma: 0.46,
  ascii2InvertLevels: false,
  ascii2Cutoff: 0.15,
  ascii2Color: '#e8e8e8',
  ascii2Footage: 0.88,
  ascii2Dim: 0.11,
  ascii2DimLevel: 0.49,
  ascii2Flicker: 0.03,
  ascii2Rate: 10.5,
  ascii2DepthMix: 0,
  ascii2DepthBlack: 0.05,
  ascii2DepthWhite: 0.45,
  ascii2DepthInvert: false,
  ascii2DepthEdge: 0,
  ascii2DepthEdgeGain: 12,
  ascii2Tones: 'all',
  ascii2ToneFrom: 0.45,
  ascii2ToneTo: 0.8,
  ascii2HeatMask: 0,
  ascii2HeatBend: 0,
  ascii2HeatSize: 160,
  ascii2HeatStretch: 3,
  ascii2HeatRise: 0.25,
  ascii2HeatCover: 0.5,
  ascii2HeatSoft: 0.3,
  ascii2HeatChange: 0.8,
  ascii2HeatRipple: 3,
  ascii2HeatSource: 'everywhere',
  ascii2HeatX: 0.5,
  ascii2HeatY: 0.85,
  ascii2HeatAngle: 0,
  ascii2HeatReach: 0.8,
  ascii2HeatWidth: 0.08,
  ascii2HeatSpread: 0.35,
  ascii2SweepMode: 'off',
  ascii2SweepPos: 0.5,
  ascii2SweepFrom: 0,
  ascii2SweepTo: 1,
  ascii2SweepLoop: 4,
  ascii2SweepBounce: false,
  ascii2SweepAngle: 0,
  ascii2SweepSide: 'ahead of it',
  ascii2SweepSoft: 0.03,
  ascii2SweepRagged: 0.165,
  ascii2SweepBand: 0.05,
  ascii2SweepScramble: 14,
  ascii2SweepGlow: 0.6,
  // ASCII layer 3
  ascii3On: false,
  ascii3Target: 'her',
  ascii3InvertMask: false,
  ascii3KeepOffGlass: true,
  ascii3Edge: 'smooth',
  ascii3Opacity: 0.32,
  ascii3Blend: 'add',
  ascii3Effect: 0.71,
  ascii3Backing: 0.16,
  ascii3Chars: '.─┼█',
  ascii3Size: 14,
  ascii3Aspect: 0.71,
  ascii3Bold: false,
  ascii3Black: 0.1,
  ascii3White: 0.85,
  ascii3Gamma: 1.35,
  ascii3InvertLevels: false,
  ascii3Cutoff: 0.15,
  ascii3Color: '#e8e8e8',
  ascii3Footage: 0.88,
  ascii3Dim: 0.11,
  ascii3DimLevel: 0.49,
  ascii3Flicker: 0.03,
  ascii3Rate: 10.5,
  ascii3DepthMix: 0,
  ascii3DepthBlack: 0.05,
  ascii3DepthWhite: 0.45,
  ascii3DepthInvert: false,
  ascii3DepthEdge: 0,
  ascii3DepthEdgeGain: 12,
  ascii3Tones: 'all',
  ascii3ToneFrom: 0.45,
  ascii3ToneTo: 0.8,
  ascii3HeatMask: 0,
  ascii3HeatBend: 0,
  ascii3HeatSize: 160,
  ascii3HeatStretch: 3,
  ascii3HeatRise: 0.25,
  ascii3HeatCover: 0.5,
  ascii3HeatSoft: 0.3,
  ascii3HeatChange: 0.8,
  ascii3HeatRipple: 3,
  ascii3HeatSource: 'everywhere',
  ascii3HeatX: 0.5,
  ascii3HeatY: 0.85,
  ascii3HeatAngle: 0,
  ascii3HeatReach: 0.8,
  ascii3HeatWidth: 0.08,
  ascii3HeatSpread: 0.35,
  ascii3SweepMode: 'off',
  ascii3SweepPos: 0.5,
  ascii3SweepFrom: 0,
  ascii3SweepTo: 1,
  ascii3SweepLoop: 4,
  ascii3SweepBounce: true,
  ascii3SweepAngle: 0,
  ascii3SweepSide: 'ahead of it',
  ascii3SweepSoft: 0.03,
  ascii3SweepRagged: 0.05,
  ascii3SweepBand: 0.05,
  ascii3SweepScramble: 18.5,
  ascii3SweepGlow: 1.05,
};

export const VIEWS = ['composite', 'depth', 'normals', 'light only'];
export const VIG_WHERE = ['at the edges', 'in the centre'];
export const RAY_BLENDS = ['screen', 'add', 'lighten', 'soft light', 'overlay'];
export const RAY_SHAFTS = ['vertical', 'along the beam', 'an angle'];
export const VIG_SCATTER_MODES = ['normal', 'lighten only', 'darken only', 'anisotropic'];
export const FLOW_SHAPES = ['edge', 'ridge'];

/* ASCII layers over the still (Jesse, 2026-12-08: the ASCII is the continuity between her dream,
   the still in colour, and waking into the black and white hero, where the visor is her only colour).
   Each layer redraws the finished picture as glyphs inside one of the targets below, following the
   depth parallax (the masks are drawn through the same ray march as her). The visor stays clear by
   default (Keep off the glass): it takes the ASCII only once she wakes. Layer 1's look starts from
   the hero's visor ASCII (ascii-layer.js). Keys: ascii<n><Setting>. */
export const ASCII_LAYERS = 3;
export const STILL_ASCII_TARGETS = ['everything', 'her', 'the background', 'the jacket', 'her without the jacket',
  'helmet and suit (no face, glass, jacket)', 'her face under the glass', 'the visor glass', 'face and glass',
  'the display matte'];
export const STILL_ASCII_BLENDS = ['normal', 'add', 'screen', 'multiply', 'overlay', 'soft light', 'lighten', 'darken', 'difference'];
export const STILL_ASCII_SOURCES = ['picture', 'depth'];
export const STILL_ASCII_TONES = ['all', 'highlights', 'shadows'];
export const STILL_HEAT_SOURCES = ['everywhere', 'a point'];
export const STILL_SWEEP_MODES = ['off', 'the rise', 'a loop', 'position'];
export const STILL_SWEEP_SIDES = ['behind the front', 'ahead of it'];
export const HAZE_WHERE = ['everything', 'the background', 'her'];
export const STILL_ASCII_EDGES = ['smooth', 'cells'];


/* The hero's look by the still's brightness (0 to 1 in 16 steps): the median of the hero's frame 0
   render over her, against the still placed on it (fitted 2026-12-07 from aligned captures). */
const GRADE_LUT = [[0.039, 0.039, 0.063], [0.039, 0.039, 0.075], [0.039, 0.043, 0.078], [0.047, 0.047, 0.078],
  [0.059, 0.063, 0.086], [0.106, 0.082, 0.094], [0.090, 0.102, 0.133], [0.098, 0.114, 0.141],
  [0.125, 0.165, 0.192], [0.153, 0.204, 0.235], [0.161, 0.212, 0.227], [0.137, 0.180, 0.188],
  [0.153, 0.169, 0.173], [0.176, 0.192, 0.192], [0.239, 0.329, 0.325], [0.322, 0.384, 0.392]];

/* The hero's own picture at a uv of its canvas, as the page shows it: the darken overlay over it
   (uDarken: colour, opacity; uDarkenMode 0 none, 1 normal, 2 darken), then lighten over the
   hero's background (#0a0a0a). */
const HERO_GLSL = /* glsl */ `
  uniform sampler2D uHero;
  uniform float uHeroReady;
  uniform vec4 uDarken;
  uniform float uDarkenMode;
  vec3 heroAt(vec2 hv) {
    vec3 c = textureLod(uHero, clamp(hv, vec2(0.001), vec2(0.999)), 0.0).rgb; // a fixed level: read in loops
    if (uDarkenMode > 1.5) c = mix(c, min(c, uDarken.rgb), uDarken.a);
    else if (uDarkenMode > 0.5) c = mix(c, uDarken.rgb, uDarken.a);
    return max(c, vec3(10.0 / 255.0));
  }
  // The hero's top edge, read for the strip above its canvas: four rows averaged, so the grain and
  // fine detail of its very last row don't carry up the strip as vertical streaks.
  vec3 heroTop(float x) {
    return (heroAt(vec2(x, 0.995)) + heroAt(vec2(x, 0.985)) + heroAt(vec2(x, 0.975)) + heroAt(vec2(x, 0.965))) * 0.25;
  }
`;

/* The background's read of the hero past the top of its canvas (the strip above it before she has
   landed): its top row carried up, averaged sideways from points where she isn't (the still's own
   outline, placed as landed), so the top of her helmet in that row doesn't streak. */
const HERO_ABOVE_GLSL = /* glsl */ `
  uniform sampler2D uPicture;
  uniform vec4 uHeroMap;
  vec3 heroAbove(vec2 hv, vec3 fallback) {
    vec3 c = vec3(0.0);
    float n = 0.0;
    for (int i = -6; i <= 6; i++) {
      vec2 h = vec2(hv.x + float(i) * 0.03, 0.995);
      vec2 su = vec2((h.x - uHeroMap.x) / uHeroMap.y, (h.y - uHeroMap.z) / uHeroMap.w);
      float her = (su.x > 0.0 && su.x < 1.0 && su.y > 0.0 && su.y < 1.0) ? textureLod(uPicture, su, 0.0).a : 0.0;
      float w = (1.0 - smoothstep(0.02, 0.3, her)) * exp(-float(i * i) / 18.0);
      c += heroTop(h.x) * w;
      n += w;
    }
    return hv.y <= 1.0 ? heroAt(hv) : (n > 0.01 ? c / n : fallback);
  }
`;

const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const figureFragment = /* glsl */ `
  uniform sampler2D uPicture;
  uniform sampler2D uDepth;
  uniform sampler2D uNormal;
  uniform vec2 uMouse;        // eased, -1 to 1, y up
  uniform vec4 uRay;          // amount x, amount y, perspective, focus
  uniform float uLayer;       // 0 the whole picture, 1 her without the jacket, 2 the jacket, 3 the cable
  uniform vec3 uLift;         // the jacket's lift: at the collar, at the shoulder, the larger
  uniform sampler2D uJacketCut; // the jacket's cut (blue of its depth), for its shadow on her
  uniform vec4 uShadow;       // the jacket's shadow on her: offset x, y (uv, up +), softness (uv of height), strength
  uniform vec4 uShadow2;      // its lift's share in the shadow's move, -, -, the lift's share in the zoom

  uniform vec2 uMarch;        // steps, hit threshold
  uniform float uAspect;      // the picture's width over its height
  uniform float uAmbient;
  uniform vec4 uL0;           // colour, strength
  uniform vec4 uL1;
  uniform vec4 uL0Pos;        // place (her heights), reach
  uniform vec4 uL1Pos;
  uniform float uDither;
  uniform float uView;
  uniform vec2 uStretch;      // edge fade: stretch where it starts, where it is gone
  uniform float uEdgeRigid;   // her outline moved by the depth smoothed to this level (0 off)
  uniform vec2 uFeather;      // her outline's feather, in the picture's uv across and down (0 off)
  uniform float uOpacity;
  uniform float uGrade;       // 0 her own look, 1 the hero's
  uniform vec4 uHeroMap;      // the still's uv to the hero canvas's: x = a + b u, y = c + d v
  uniform vec3 uLut[16];
  uniform sampler2D uMasks;   // the ASCII layers' masks: r face, g glass, b display matte
  uniform float uMaskPass;    // 1: draw the masks instead of her (r her, g face, b glass, a jacket)
  varying vec2 vUv;
  ${HERO_GLSL}

  vec3 lutAt(float y) {
    float x = clamp(y * 16.0 - 0.5, 0.0, 15.0);
    vec3 c = vec3(0.0);
    for (int i = 0; i < 16; i++) c += uLut[i] * max(0.0, 1.0 - abs(x - float(i)));
    return c;
  }

  // The jacket layer (uLayer 2) is lifted by uLift: x at the collar's depth, y at the
  // shoulder's, z the larger. The lift is taken off again here and given back through the focus
  // (the same move for a layer as a whole), so no depth goes past the front of the box.
  float gLod = 0.0; // the depth's level read: 0, or smoothed for her outline (uEdgeRigid)
  float depthAt(vec2 uv) {
    vec2 rg = textureLod(uDepth, uv, gLod).rg;
    float z = rg.r * (65280.0 / 65535.0) + rg.g * (255.0 / 65535.0); // 1 near, 0 far
    if (uLayer > 1.5) z += mix(uLift.x, uLift.y, smoothstep(0.4, 0.9, z)) - uLift.z;
    return z;
  }

  // amaterasu's advancedDepth: from the front of a box (z 0) a ray leans along b.xy (plus the
  // perspective term b.z away from the centre) and steps back until it meets the surface (z = 1
  // - depth), then halves its step back to it. c is the focus: the depth that stays put.
  // cz: the focus for the perspective term alone (c for both, but a lifted layer may keep its
  // lift out of the zoom).
  vec2 depthUv(vec2 a, vec3 b, float c, float cz) {
    vec3 d = vec3(a - 0.5, 0.0) * (1.0 - cz * b.z);
    d.xy -= b.xy * c;
    vec3 e = vec3(0.0, 0.0, 1.0);
    e.xy += (a - 0.5) * b.z + b.xy;
    e /= uMarch.x;
    for (int i = 0; i < 96; i++) {
      if (float(i) >= uMarch.x) break;
      d += e;
      float h = 1.0 - depthAt(d.xy + 0.5);
      if (d.z > h) {
        if (d.z - h < uMarch.y) break;
        d -= e;
        e *= 0.5;
      }
    }
    return d.xy + 0.5;
  }

  vec3 pointLight(vec3 n, vec3 p, vec4 light, vec4 place) {
    vec3 to = place.xyz - p;
    float dist = length(to);
    float fall = clamp(1.0 - dist / max(place.w, 0.01), 0.0, 1.0);
    return light.rgb * light.a * max(dot(n, to / max(dist, 1e-4)), 0.0) * fall * fall;
  }

  // The jacket's shadow over the back layer at uv: its cut, where the jacket is for this pixel
  // (shifted by the lean times its lift at the collar), offset and softened (a 16 tap disc).
  float jacketShadow(vec2 uv, vec2 lean) {
    vec2 at = uv - lean * uLift.x * uShadow2.x - uShadow.xy;
    float r = uShadow.z;
    float sum = 0.0;
    for (int i = 0; i < 16; i++) {
      float f = (float(i) + 0.5) / 16.0;
      float t = float(i) * 2.39996;
      vec2 o = vec2(cos(t), sin(t)) * sqrt(f) * r;
      o.x /= uAspect;
      sum += texture2D(uJacketCut, at + o).b;
    }
    return sum / 16.0;
  }

  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }

  void main() {
    vec2 lean = uMouse * uRay.xy;
    lean.y *= uAspect; // the box is square in uv; a lean up covers less of the picture's height
    // The jacket's lift goes into the lean in full; into the perspective's zoom only by
    // uShadow2.w (its average lift otherwise taken back out of it), so it doesn't swell at rest.
    float focus = uRay.w + (uLayer > 1.5 ? uLift.z : 0.0);
    float zoomFocus = focus - (uLayer > 1.5 ? (uLift.x + uLift.y) * 0.5 * (1.0 - uShadow2.w) : 0.0);
    vec2 uv = depthUv(vUv, vec3(lean, uRay.z), focus, zoomFocus);
    vec4 picture = texture2D(uPicture, uv);
    if (uLayer > 1.5) picture.a *= texture2D(uDepth, uv).b; // cut to the jacket (or the cable)
    // Her outline as a hard line: where the depth is steep at her edge the march stretches the
    // edge's pixels into streaks; the cut is read instead where the smoothed depth puts it, so
    // the outline moves as a piece with her (the colour still from the full depth; past its own
    // edge, from there too).
    vec2 cutUv = uv;
    if (uEdgeRigid > 0.0) {
      gLod = uEdgeRigid;
      cutUv = depthUv(vUv, vec3(lean, uRay.z), focus, zoomFocus);
      gLod = 0.0;
      vec4 r = texture2D(uPicture, cutUv);
      float cut = r.a * (uLayer > 1.5 ? textureLod(uDepth, cutUv, 0.0).b : 1.0);
      if (picture.a < 0.5) picture.rgb = r.rgb;
      picture.a = cut;
    }
    // Her silhouette is a cliff in the depth: where the ray lands on its wall, one edge pixel is
    // stretched across many on screen (streaks). There the picture's uv moves far more slowly than
    // the screen's, so it fades out and the background shows, as it would behind her edge.
    float stretch = length(fwidth(vUv)) / max(length(fwidth(cutUv)), 1e-6);
    picture.a *= 1.0 - smoothstep(uStretch.x, uStretch.y, stretch);
    // The feather: her cut (the still's own alpha, her outline against the background, not the
    // jacket's) averaged over a disc; 0.5 on the outline, 1 a feather's width inside it.
    if (uFeather.y > 0.0) {
      float sum = texture2D(uPicture, cutUv).a;
      for (int i = 0; i < 16; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 16.0);
        float t = fi * 2.39996;
        sum += texture2D(uPicture, cutUv + vec2(cos(t), sin(t)) * r * uFeather).a;
      }
      picture.a *= smoothstep(0.5, 1.0, sum / 17.0);
    }
    if (picture.a < 0.002) discard;
    if (uMaskPass > 1.5) {
      // The depth pass (drawn without blending, the jacket over her): r depth (1 near), g the
      // display matte, a where she is.
      if (picture.a < 0.5) discard;
      gl_FragColor = vec4(depthAt(uv), uLayer > 1.5 ? 0.0 : texture2D(uMasks, uv).b, 0.0, 1.0);
      return;
    }
    if (uMaskPass > 0.5) {
      // The mask pass, read where she is drawn so the masks follow the parallax; blended by MAX:
      // r her, g her face under the glass, b the glass, a the jacket.
      vec3 m = texture2D(uMasks, uv).rgb;
      float jk = uLayer > 1.5 ? 1.0 : (uLayer < 0.5 ? texture2D(uJacketCut, uv).b : 0.0);
      if (uLayer > 2.5) { gl_FragColor = vec4(picture.a, 0.0, 0.0, 0.0); return; } // the cable: her
      gl_FragColor = uLayer > 1.5 ? vec4(picture.a, 0.0, 0.0, picture.a)
        : vec4(picture.a, m.r * picture.a, m.g * picture.a, jk * picture.a);
      return;
    }

    vec3 n = normalize(texture2D(uNormal, uv).rgb * 2.0 - 1.0);
    vec3 p = vec3((uv - 0.5) * vec2(uAspect, 1.0), depthAt(uv) * 0.3);
    vec3 light = pointLight(n, p, uL0, uL0Pos) + pointLight(n, p, uL1, uL1Pos);

    // The grade (below) changes her base colour; the cursor's lights still play over it.
    vec3 base = picture.rgb;
    if (uGrade > 0.0) {
      vec2 hv = vec2(uHeroMap.x + uHeroMap.y * uv.x, uHeroMap.z + uHeroMap.w * uv.y);
      // Outside the hero's canvas the curve stands in. Past its top (the helmet before she has
      // landed) the curve is corrected by how far it is from the hero along the top row, averaged
      // sideways over her own pixels there, so the tone carries up without copying edges.
      vec2 out2 = max(-hv, hv - 1.0);
      float inside = (1.0 - smoothstep(0.0, 0.03, max(out2.x, out2.y))) * uHeroReady;
      vec3 curve = lutAt(dot(picture.rgb, vec3(0.2126, 0.7152, 0.0722)));
      if (hv.y > 1.0 && uHeroReady > 0.5) {
        vec3 res = vec3(0.0);
        float n = 0.0;
        for (int i = -6; i <= 6; i++) {
          vec2 h = vec2(hv.x + float(i) * 0.02, 0.995);
          vec2 su = vec2((h.x - uHeroMap.x) / uHeroMap.y, (h.y - uHeroMap.z) / uHeroMap.w);
          vec4 sp = textureLod(uPicture, su, 2.0);
          float w = smoothstep(0.3, 0.9, sp.a) * exp(-float(i * i) / 18.0);
          res += (heroTop(h.x) - lutAt(dot(sp.rgb, vec3(0.2126, 0.7152, 0.0722)))) * w;
          n += w;
        }
        if (n > 0.5) curve += res / n * (1.0 - smoothstep(0.0, 0.3, hv.y - 1.0));
      }
      vec3 graded = mix(curve, heroAt(hv), inside);
      base = mix(base, graded, uGrade);
    }
    // Graded, her own light is the video's (ambient 1); the cursor's lights add to it.
    vec3 color = base * (mix(uAmbient, 1.0, uGrade) + light);
    if (uLayer > 0.5 && uLayer < 1.5 && uShadow.w > 0.0) color *= 1.0 - uShadow.w * jacketShadow(uv, lean);
    if (uView > 0.5 && uView < 1.5) color = vec3(depthAt(uv));
    else if (uView > 1.5 && uView < 2.5) color = n * 0.5 + 0.5;
    else if (uView > 2.5) color = vec3(0.12) + light;
    color += ign(gl_FragCoord.xy) * uDither / 255.0;
    gl_FragColor = vec4(color, picture.a * uOpacity);
  }
`;

const backgroundFragment = /* glsl */ `
  uniform vec2 uResolution;
  uniform vec3 uBase;
  uniform vec4 uGlow;      // colour, amount
  uniform vec4 uGlowLook;  // centre x, centre y (down), size (window heights), falloff
  uniform float uDither;
  uniform float uGrade;
  uniform vec4 uHeroScreen;   // gl_FragCoord to the hero canvas's uv: x = a + b fx, y = c + d fy
  uniform vec4 uFlowA;     // colour 1, amount (0 off)
  uniform vec4 uFlowB;     // colour 2, max
  uniform vec4 uFlowC;     // time, cloud size, cloud amount, softness
  uniform vec4 uFlowD;     // line across, spread, vertical, cover
  uniform vec4 uFlowE;     // cloud colour, detail
  uniform vec3 uFlowF;     // the line's point down, its angle (radians), shape (0 edge, 1 ridge)
  uniform vec4 uFlowG;     // drift x, y, change, in shadow
  uniform vec4 uRayA;      // colour, intensity (0 off)
  uniform vec4 uRayB;      // start x, y (window heights from the top left), angle (radians, + down), half width (window heights)
  uniform float uRayFan;   // radians the shafts spread over the beam's half width, per window height along it
  uniform float uRayFlow;  // 1 the breaks flow away from the source, -1 toward it
  uniform vec3 uRayShaft;  // the shafts' direction (x, y; y down), 1 to follow the beam
  uniform vec4 uRayC;      // softness, count, contrast, variation
  uniform vec4 uRayD;      // length (window heights), falloff, near fade, haze
  uniform vec4 uRayE;      // drift phase, shimmer time, strength (flicker), breakup
  uniform vec4 uRayF;      // dust amount, size (window heights), dust offset (window heights), density
  uniform float uRayBlend;
  varying vec2 vUv;
  ${HERO_GLSL}
  ${HERO_ABOVE_GLSL}
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5; }

  // 3D gradient noise (-1 to 1, roughly), hashed corners, quintic fade.
  vec3 hash3(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return fract(sin(p) * 43758.5453) * 2.0 - 1.0;
  }
  float gnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float n000 = dot(hash3(i), f);
    float n100 = dot(hash3(i + vec3(1, 0, 0)), f - vec3(1, 0, 0));
    float n010 = dot(hash3(i + vec3(0, 1, 0)), f - vec3(0, 1, 0));
    float n110 = dot(hash3(i + vec3(1, 1, 0)), f - vec3(1, 1, 0));
    float n001 = dot(hash3(i + vec3(0, 0, 1)), f - vec3(0, 0, 1));
    float n101 = dot(hash3(i + vec3(1, 0, 1)), f - vec3(1, 0, 1));
    float n011 = dot(hash3(i + vec3(0, 1, 1)), f - vec3(0, 1, 1));
    float n111 = dot(hash3(i + vec3(1, 1, 1)), f - vec3(1, 1, 1));
    return 1.6 * mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
                     mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
  }
  // A power curve peaking at a / (a + b), 1 at its peak.
  float pcurve(float x, float a, float b) {
    x = clamp(x, 0.0, 1.0);
    float k = pow(a + b, a + b) / (pow(a, a) * pow(b, b));
    return k * pow(x, a) * pow(1.0 - x, b);
  }
  // Soft cloud density, 0 to 1: a few octaves of noise, the coarse one carrying the shape, warped a
  // little by itself so the forms billow instead of sitting in a grid.
  float clouds(vec2 uv, float t) {
    vec2 warp = vec2(gnoise(vec3(uv * 0.5, t * 0.5)), gnoise(vec3(uv * 0.5 + 5.2, t * 0.5)));
    uv += warp * 0.35;
    float n = gnoise(vec3(uv, t));
    float f = 0.5, w = 0.5, sum = 1.0;
    for (int i = 0; i < 3; i++) {
      uv = uv * 2.03 + 1.7;
      n += gnoise(vec3(uv, t * 1.3)) * w * uFlowE.w;
      sum += w * uFlowE.w;
      w *= 0.5;
    }
    return clamp(0.5 + 0.5 * n / sum * 1.4, 0.0, 1.0);
  }
  vec3 flow(vec2 p, vec3 under) {
    float t = uFlowC.x;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    // The base curve: a ridge along the line through the peak (at Angle), as wide as Spread
    // (window heights), its sides uneven as amaterasu's (a power curve peaking at a / (a + b)).
    vec2 q = vec2((p.x - uFlowD.x) * aspect, p.y - uFlowF.x);
    float d = dot(q, vec2(-sin(uFlowF.y), cos(uFlowF.y))); // + below the line
    float sp = abs(uFlowD.y) < 0.05 ? 0.05 : uFlowD.y;
    const float a = 1.79, b = 1.25;
    float across = uFlowF.z > 0.5
      ? pcurve(d / sp + a / (a + b), a, b)
      : smoothstep(0.5, -0.5, d / sp); // lit above the line (below it with a negative Spread)
    float curve = across * mix(1.0, pow(clamp(p.y, 0.0, 1.0), 0.6), uFlowD.z);
    vec3 c = mix(uFlowA.rgb, uFlowB.rgb, smoothstep(0.0, max(uFlowB.w, 0.05), curve));
    // The clouds: lighter only, strongest in the light, drifting and slowly changing.
    vec2 cuv = vec2(p.x * aspect, p.y) / max(uFlowC.y, 0.05) - uFlowG.xy * t / max(uFlowC.y, 0.05);
    float density = clouds(cuv, t * uFlowG.z);
    float edge = mix(0.04, 0.5, clamp(uFlowC.w, 0.0, 1.0));
    float cover = 1.0 - clamp(uFlowD.w, 0.0, 1.0);
    float cloud = smoothstep(cover - edge, cover + edge, density);
    cloud *= uFlowC.z * mix(uFlowG.w, 1.0, clamp(curve, 0.0, 1.0));
    c = mix(c, max(c, uFlowE.rgb), clamp(cloud, 0.0, 1.0));
    return mix(under, c, uFlowA.w);
  }
  // God rays: a wide beam of parallel shafts from its start along its direction, in window
  // heights (y down); Fan spreads the shafts (and the beam) apart along the way.
  float rayHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  vec3 godRays(vec2 p, vec3 c) {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 q = vec2(p.x * aspect, p.y) - uRayB.xy;
    vec2 dir = vec2(cos(uRayB.z), sin(uRayB.z));
    float u = dot(q, dir);                       // along the beam
    float v = dot(q, vec2(-dir.y, dir.x));       // across it
    float hw = max(uRayB.w, 0.01);
    float grow = 1.0 + max(u, 0.0) * tan(uRayFan) / hw; // the beam widens with the fan
    float x = v / grow;                          // across, as at the start
    float cone = 1.0 - smoothstep(hw * (1.0 - clamp(uRayC.x, 0.0, 1.0)), hw, abs(x));
    if (cone <= 0.0) return c;
    float dist = max(u, 0.0);
    float along = 1.0 - clamp(dist / max(uRayD.x, 0.05), 0.0, 1.0);
    float fall = pow(along, max(uRayD.y, 0.05)) * smoothstep(0.0, max(uRayD.z, 0.001), u);
    if (fall <= 0.0) return c;
    // Shafts: noise across them, sliding and changing; broken along their length. They run along
    // the beam, or in their own direction (vertical, with the background's glyph columns).
    float sx = x, sl = dist;
    if (uRayShaft.z < 0.5) {
      sx = dot(q, vec2(-uRayShaft.y, uRayShaft.x));
      sl = dot(q, uRayShaft.xy);
    }
    float a = sx / hw * uRayC.y * 0.5 + uRayE.x;
    float n = gnoise(vec3(a, uRayE.y, 0.0)) * (1.0 - uRayC.w * 0.5)
      + gnoise(vec3(a * 2.7 + 11.0, uRayE.y * 1.7, 3.0)) * uRayC.w * 0.5;
    n += gnoise(vec3(a * 1.3, sl * 3.0 - uRayE.y * 2.0 * uRayFlow, 7.0)) * uRayE.w;
    float beam = pow(clamp(0.5 + 0.5 * n, 0.0, 1.0), max(uRayC.z, 0.1));
    float light = mix(beam, 1.0, clamp(uRayD.w, 0.0, 1.0) * 0.5) * cone * fall;
    // Dust: specks on a grid drifting along the light, lit only where the beams are.
    if (uRayF.x > 0.0) {
      vec2 dir = vec2(cos(uRayB.z), sin(uRayB.z));
      vec2 dp = vec2(p.x * aspect, p.y) - dir * uRayF.z;
      float cell = max(uRayF.y, 0.0005) * 14.0;
      vec2 id = floor(dp / cell);
      vec2 f = dp / cell - id;
      if (rayHash(id) < uRayF.w) {
        vec2 at = vec2(rayHash(id + 17.0), rayHash(id + 43.0)) * 0.8 + 0.1;
        float r = length(f - at) * cell / max(uRayF.y, 0.0005);
        float speck = (1.0 - smoothstep(0.3, 1.0, r)) * (0.4 + 0.6 * rayHash(id + 71.0));
        light += speck * uRayF.x * (0.3 + beam) * cone * fall;
      }
    }
    vec3 l = uRayA.rgb * light * uRayA.w * uRayE.z;
    if (uRayBlend < 0.5) return 1.0 - (1.0 - c) * (1.0 - clamp(l, 0.0, 1.0));
    if (uRayBlend < 1.5) return c + l;
    if (uRayBlend < 2.5) return max(c, l);
    vec3 b = clamp(0.5 + l, 0.0, 1.0);
    if (uRayBlend < 3.5) return mix(c - (1.0 - 2.0 * b) * c * (1.0 - c), c + (2.0 * b - 1.0) * (sqrt(c) - c), step(0.5, b));
    return mix(2.0 * c * b, 1.0 - 2.0 * (1.0 - c) * (1.0 - b), step(0.5, c));
  }
  void main() {
    vec2 p = vec2(vUv.x, 1.0 - vUv.y);
    vec2 d = (p - uGlowLook.xy) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    float r = clamp(length(d) / max(uGlowLook.z, 0.01), 0.0, 1.0);
    float g = pow(1.0 - r * r * (3.0 - 2.0 * r), max(uGlowLook.w, 0.05));
    vec3 c = mix(uBase, uGlow.rgb, g * uGlow.a);
    if (uFlowA.w > 0.0) c = flow(p, c);
    if (uRayA.w > 0.0) c = godRays(p, c);
    if (uGrade > 0.0) {
      vec2 hv = vec2(uHeroScreen.x + uHeroScreen.y * gl_FragCoord.x, uHeroScreen.z + uHeroScreen.w * gl_FragCoord.y);
      vec3 hero = hv.y > 1.0 ? heroAbove(hv, heroTop(hv.x)) : heroAt(hv);
      c = mix(c, hero, uGrade * uHeroReady); // past its edges, its edge carried on
    }
    gl_FragColor = vec4(c + ign(gl_FragCoord.xy) * uDither / 255.0, 1.0);
  }
`;

const hex = (value) => {
  const h = String(value || '#000000').replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
};

/* The ASCII pass: the scene drawn into a texture, the masks and the depth drawn through the same
   planes (so they follow the parallax), then one full-screen pass applies the layers in order. */
const ASCII_K = 15; // vec4s per layer
const asciiFragment = /* glsl */ `
  uniform sampler2D uScene;
  uniform sampler2D uMask;    // r her, g face, b glass, a jacket
  uniform sampler2D uDepthT;  // r depth (1 near), g display matte, a her
  uniform sampler2D uAtlas0;
  uniform sampler2D uAtlas1;
  uniform sampler2D uAtlas2;
  uniform vec2 uRes;
  uniform float uTime;
  uniform vec4 uHaze;        // strength (0 off), clock (radians), waves across, waves down
  uniform sampler2D uBack;   // the background alone (the haze on the background or on her)
  uniform vec2 uHazeLook;    // where (0 everything, 1 the background, 2 her), over the ASCII (1)
  uniform vec4 uHaze8, uHaze9, uHaze10, uHaze11; // its plume, as a layer's heat
  uniform vec2 uVigTarget;   // the blur and grain's part (STILL_ASCII_TARGETS, -1 none), inverted (1)
  uniform float uOn[${ASCII_LAYERS}];
  uniform vec4 uL[${ASCII_LAYERS * ASCII_K}];
  varying vec2 vUv;

  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 hash3(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return fract(sin(p) * 43758.5453) * 2.0 - 1.0;
  }
  float gnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return 1.6 * mix(mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1, 0, 0)), f - vec3(1, 0, 0)), u.x),
                         mix(dot(hash3(i + vec3(0, 1, 0)), f - vec3(0, 1, 0)), dot(hash3(i + vec3(1, 1, 0)), f - vec3(1, 1, 0)), u.x), u.y),
                     mix(mix(dot(hash3(i + vec3(0, 0, 1)), f - vec3(0, 0, 1)), dot(hash3(i + vec3(1, 0, 1)), f - vec3(1, 0, 1)), u.x),
                         mix(dot(hash3(i + vec3(0, 1, 1)), f - vec3(0, 1, 1)), dot(hash3(i + vec3(1, 1, 1)), f - vec3(1, 1, 1)), u.x), u.y), u.z);
  }
  // Heat: tall columns rising up the window, warped by themselves so they waver and curl.
  // l8: mask amount, bend (device px), column width (device px), stretch;
  // l9: rise (window heights a second), cover, softness, churn. Returns (heat, bend x, bend y).
  // l10: ripples, source (0 everywhere, 1 a point), the point (device px, y up); l11: the flow's
  // angle (radians, 0 up), reach (device px), width at the point (device px), spread.
  vec3 heatAt(vec2 fc, vec4 l8, vec4 l9, vec4 l10, vec4 l11) {
    float t = uTime;
    // The flow's own frame: along it (y) and across it (x), from the point when there is one.
    vec2 dir = vec2(sin(l11.x), cos(l11.x));
    vec2 perp = vec2(dir.y, -dir.x);
    vec2 rel = fc - (l10.y > 0.5 ? l10.zw : vec2(0.0));
    vec2 rc = vec2(dot(rel, perp), dot(rel, dir));
    float colH = max(l8.z * max(l8.w, 0.2), 1.0);
    vec2 q = vec2(rc.x / max(l8.z, 1.0), rc.y / colH);
    q.y -= t * l9.x * uRes.y / colH; // flowing
    q.x += 0.6 * gnoise(vec3(q * 0.6, t * l9.w * 0.4));
    float n = gnoise(vec3(q, t * l9.w * 0.5)) + 0.5 * gnoise(vec3(q * 2.1 + 4.3, t * l9.w * 0.8));
    float cover = 1.0 - clamp(l9.y, 0.0, 1.0);
    float soft = max(l9.z, 0.01);
    float heat = smoothstep(cover - soft, cover + soft, 0.5 + 0.35 * n);
    if (l10.y > 0.5) {
      // A plume: from the point along the flow, widening as it travels, fading out by its reach.
      float along = rc.y;
      float w = max(l11.z, 1.0) + max(along, 0.0) * l11.w;
      float plume = smoothstep(-l11.z * 0.5, l11.z * 0.5, along)
        * (1.0 - smoothstep(l11.y * 0.45, max(l11.y, 1.0), along))
        * exp(-2.0 * (rc.x / w) * (rc.x / w));
      heat *= plume;
    }
    vec2 r = q * l10.x;
    vec2 b = vec2(gnoise(vec3(r + 3.1, t * l9.w * 1.6)), 0.35 * gnoise(vec3(r + 7.7, t * l9.w * 1.6))) * l8.y * heat;
    vec2 bend = perp * b.x + dir * b.y; // mostly across the flow
    return vec3(heat, bend);
  }

  float targetOf(float t, vec4 m, float display) {
    if (t < 0.5) return 1.0;                                   // everything
    if (t < 1.5) return m.r;                                   // her
    if (t < 2.5) return 1.0 - m.r;                             // the background
    if (t < 3.5) return m.a;                                   // the jacket
    if (t < 4.5) return clamp(m.r - m.a, 0.0, 1.0);            // her without the jacket
    if (t < 5.5) return clamp(m.r - max(m.g, m.b) - m.a, 0.0, 1.0); // helmet and suit
    if (t < 6.5) return m.g;                                   // her face under the glass
    if (t < 7.5) return m.b;                                   // the visor glass
    if (t < 8.5) return max(m.g, m.b);                         // face and glass
    return display;                                            // the display matte
  }
  vec3 blendOf(float mode, vec3 a, vec3 b) {
    if (mode < 0.5) return b;
    if (mode < 1.5) return a + b;
    if (mode < 2.5) return 1.0 - (1.0 - a) * (1.0 - b);
    if (mode < 3.5) return a * b;
    if (mode < 4.5) return mix(2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b), step(0.5, a));
    if (mode < 5.5) return mix(a - (1.0 - 2.0 * b) * a * (1.0 - a), a + (2.0 * b - 1.0) * (sqrt(a) - a), step(0.5, b));
    if (mode < 6.5) return max(a, b);
    if (mode < 7.5) return min(a, b);
    return abs(a - b);
  }

  vec3 applyLayer(vec3 c, vec3 pix, int i, sampler2D atlas, vec2 fcIn) {
    vec4 l0 = uL[i * ${ASCII_K}], l1 = uL[i * ${ASCII_K} + 1], l2 = uL[i * ${ASCII_K} + 2], l3 = uL[i * ${ASCII_K} + 3];
    vec4 l4 = uL[i * ${ASCII_K} + 4], l5 = uL[i * ${ASCII_K} + 5], l6 = uL[i * ${ASCII_K} + 6], l7 = uL[i * ${ASCII_K} + 7];
    vec4 l8 = uL[i * ${ASCII_K} + 8], l9 = uL[i * ${ASCII_K} + 9], l10 = uL[i * ${ASCII_K} + 10], l11 = uL[i * ${ASCII_K} + 11];
    vec4 l12 = uL[i * ${ASCII_K} + 12], l13 = uL[i * ${ASCII_K} + 13], l14 = uL[i * ${ASCII_K} + 14];
    vec2 fc0 = fcIn;
    // Heat: where it is, the layer shows (its mask) and what it reads is bent (the glyphs shimmer)
    vec3 heat = vec3(1.0, 0.0, 0.0);
    if (l8.x > 0.0 || l8.y > 0.0) heat = heatAt(fc0, l8, l9, l10, l11);
    vec2 fc = fc0 + heat.yz;
    if (l8.y > 0.0) pix = texture2D(uScene, fc / uRes).rgb;
    vec2 cs = max(vec2(l1.y, l1.x), vec2(2.0));
    vec2 cell = floor(fc / cs);
    vec2 cc = (cell + 0.5) * cs / uRes;
    // The mask, per pixel or per cell
    vec2 mu = l0.w > 0.5 ? cc : fc / uRes;
    vec4 dm = texture2D(uDepthT, mu);
    float m = targetOf(l0.y, texture2D(uMask, mu), dm.g * dm.a);
    vec4 mk = texture2D(uMask, mu);
    if (mod(l0.z, 2.0) > 0.5) m = 1.0 - m;
    if (l0.z > 1.5) m *= 1.0 - mk.b; // kept off the visor glass
    m *= mix(1.0, heat.x, clamp(l8.x, 0.0, 1.0));
    // The sweep: a front crossing the layer a cell at a time (ragged, wobbling), the glyphs where
    // it has passed (or ahead of it), and a live band at the front where cells scramble and glow.
    float band = 0.0;
    if (l12.x > 0.5) {
      vec2 cp = (cell + 0.5) * cs;
      float along = dot(cp, l12.zw);
      float across = dot(cp, vec2(l12.w, -l12.z)) / (cs.x * 5.0) + uTime * 0.12;
      float fa = floor(across), fr = fract(across);
      float wob = mix(hash(vec2(fa, 3.7)), hash(vec2(fa + 1.0, 3.7)), fr * fr * (3.0 - 2.0 * fr));
      float rag = (wob - 0.5) * 2.0 * l13.y + (hash(cell + 7.7) - 0.5) * l13.y * 0.6;
      float dist = l12.y - (along + rag); // above 0: the front has passed this cell
      float cov = l13.x > 0.0 ? smoothstep(-l13.x, l13.x, dist) : step(0.0, dist);
      if (l14.x > 0.5) cov = 1.0 - cov;
      band = l13.z > 0.0 ? 1.0 - smoothstep(0.0, l13.z, abs(dist)) : 0.0;
      m *= max(cov, band);
    }
    // Tones: only in the picture's highlights or shadows
    if (l4.w > 0.5) {
      float tl = smoothstep(l7.z, max(l7.w, l7.z + 0.001), luma(pix));
      m *= l4.w < 1.5 ? tl : 1.0 - tl;
    }
    float a = l0.x * m;
    if (a <= 0.0) return c;
    // The cell's colour and brightness (the original picture, four taps)
    vec2 q = cs * 0.25 / uRes;
    vec3 col = (texture2D(uScene, cc + vec2(-q.x, -q.y)).rgb + texture2D(uScene, cc + vec2(q.x, -q.y)).rgb
      + texture2D(uScene, cc + vec2(-q.x, q.y)).rgb + texture2D(uScene, cc + q).rgb) * 0.25;
    float t = clamp((luma(col) - l2.x) / max(l2.y - l2.x, 0.001), 0.0, 1.0);
    t = pow(t, max(l2.z, 0.01));
    if (l4.z > 0.5) t = 1.0 - t;
    // Or her depth (near bright), with outlines where it changes sharply
    if (l6.x > 0.0) {
      vec4 dc = texture2D(uDepthT, cc);
      float dz = dc.a > 0.5 ? dc.r : 0.0;
      float dt = clamp((dz - l6.y) / max(l6.z - l6.y, 0.001), 0.0, 1.0);
      if (l6.w > 0.5) dt = 1.0 - dt;
      if (l7.x > 0.0) {
        vec2 o = cs / uRes;
        float dx = abs(texture2D(uDepthT, cc + vec2(o.x, 0.0)).r - texture2D(uDepthT, cc - vec2(o.x, 0.0)).r);
        float dy = abs(texture2D(uDepthT, cc + vec2(0.0, o.y)).r - texture2D(uDepthT, cc - vec2(0.0, o.y)).r);
        dt = max(dt, clamp(max(dx, dy) * l7.y, 0.0, 1.0) * l7.x);
      }
      t = mix(t, dt, l6.x);
    }
    float n = max(l1.z, 1.0);
    float idx = floor(t * n * 0.9999);
    float h1 = hash(cell + l5.w * 1.37), h2 = hash(cell.yx + l5.w * 2.11), h3 = hash(cell + l5.w * 0.73 + 9.1);
    if (h1 < l5.x) idx += h2 < 0.5 ? -1.0 : 1.0;
    if (band > 0.0 && hash(cell + l14.y * 0.917) < band) idx = floor(hash(cell.yx + l14.y * 1.31) * n);
    idx = clamp(idx, 0.0, n - 1.0);
    vec2 local = fract(fc / cs);
    float g = texture2D(atlas, vec2((idx + local.x) / n, local.y)).a * step(l2.w, t);
    float dimF = h3 < l5.y ? l5.z : 1.0;
    vec3 own = col / max(max(col.r, max(col.g, col.b)), 0.05);
    vec3 ink = mix(l3.rgb, own, l3.w) * dimF * (1.0 + l13.w * band);
    // The glyph layer: ink on the backing (black at Backing) over the picture, toward the picture by Effect
    vec3 glyphs = mix(pix * (1.0 - l4.y), ink, g);
    vec3 look = mix(pix, glyphs, l4.x);
    vec3 blended = l1.w < 0.5 ? look : blendOf(l1.w, c, ink * g * l4.x);
    return mix(c, clamp(blended, 0.0, 1.0), a);
  }

  void main() {
    vec2 fc = gl_FragCoord.xy;
    vec2 shift = vec2(0.0);
    vec3 pix;
    if (uHaze.x > 0.0) {
      // The heat haze: everything read through two fast sine waves where the plume is (and where
      // it is asked for: her, the background or everything).
      vec2 uv0 = fc / uRes;
      float mask = heatAt(fc, uHaze8, uHaze9, uHaze10, uHaze11).x;
      vec2 w = vec2(sin(uv0.x * uHaze.z + uHaze.y * -0.73), sin(uv0.y * uHaze.w + uHaze.y * 0.5));
      shift = w * vec2(0.0025, 0.0016) * uHaze.x * mask * uRes;
      vec2 uvS = (fc + shift) / uRes;
      if (uHazeLook.x > 1.5) {
        // On her: she is read shifted, laid over the background read in place.
        pix = mix(texture2D(uBack, uv0).rgb, texture2D(uScene, uvS).rgb, texture2D(uMask, uvS).r);
      } else if (uHazeLook.x > 0.5) {
        // On the background: the background alone is read shifted, and she is laid over it in
        // place, so her outline never wavers and nothing of her is pulled out into the haze.
        pix = mix(texture2D(uBack, uvS).rgb, texture2D(uScene, uv0).rgb, texture2D(uMask, uv0).r);
      } else {
        pix = texture2D(uScene, uvS).rgb;
      }
    } else {
      pix = texture2D(uScene, fc / uRes).rgb;
    }
    vec3 c = pix;
    // Over the ASCII: the layers are read at the shifted place too, so their glyphs bend with it.
    vec2 fl = uHazeLook.y > 0.5 ? fc + shift : fc;
    if (uOn[0] > 0.5) c = applyLayer(c, pix, 0, uAtlas0, fl);
    if (uOn[1] > 0.5) c = applyLayer(c, pix, 1, uAtlas1, fl);
    if (uOn[2] > 0.5) c = applyLayer(c, pix, 2, uAtlas2, fl);
    // Alpha: the blur and grain's part (1 when it applies everywhere).
    float vt = 1.0;
    if (uVigTarget.x > -0.5) {
      vec4 dm = texture2D(uDepthT, fc / uRes);
      vt = targetOf(uVigTarget.x, texture2D(uMask, fc / uRes), dm.g * dm.a);
      if (uVigTarget.y > 0.5) vt = 1.0 - vt;
    }
    gl_FragColor = vec4(c, vt);
  }
`;

// Blur and grain: a separable Gaussian (run across, then down, at half size) and the final mix
// of the sharp still, its blur and moving grain through the vignette's mask.
const vigBlurFragment = /* glsl */ `
  uniform sampler2D uSrc;
  uniform vec2 uStep;   // one texel along the pass's direction
  uniform float uSigma; // texels
  uniform float uPremul; // 1 on the first pass: weight each sample by its alpha (the part)
  varying vec2 vUv;
  void main() {
    vec4 acc = vec4(0.0);
    float sum = 0.0;
    for (int i = -12; i <= 12; i++) {
      float x = float(i) * uSigma * 0.25; // out to 3 sigma
      float w = exp(-0.5 * (x * x) / (uSigma * uSigma));
      vec4 t = texture2D(uSrc, vUv + uStep * x);
      if (uPremul > 0.5) t.rgb *= t.a;
      acc += t * w;
      sum += w;
    }
    gl_FragColor = acc / sum; // premultiplied
  }
`;
const vigFinalFragment = /* glsl */ `
  uniform sampler2D uSharp;
  uniform sampler2D uBlur;
  uniform vec4 uV0; // centre (device px, y up), half width, half height
  uniform vec4 uV1; // cos, sin of the turn, edge softness, curve
  uniform vec4 uV2; // amount, grain, grain size (device px), grain tick
  uniform vec4 uV3; // grain colour, in the centre, view the mask, blur on
  uniform vec4 uV4; // scatter: distance (device px), mode, tick, clump size (device px)
  uniform vec2 uRes;
  uniform float uSpill; // 1: spreads past the part's shape
  varying vec2 vUv;
  // Integer hash (pcg3d): a float hash lost precision once the grain's tick grew, and its values
  // ran in streaks down the columns.
  vec3 hash3(vec3 p) {
    uvec3 v = uvec3(ivec3(p)) * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return vec3(v) / 4294967295.0;
  }
  void main() {
    vec2 d = gl_FragCoord.xy - uV0.xy;
    // Turned clockwise on screen (y up here): the ellipse's own axes.
    vec2 r = vec2(dot(d, vec2(uV1.x, -uV1.y)), dot(d, vec2(uV1.y, uV1.x)));
    float e = length(r / max(uV0.zw, vec2(1.0)));
    float m = smoothstep(0.0, 1.0, clamp((e - 1.0) / max(uV1.z, 0.001), 0.0, 1.0));
    m = pow(m, max(uV1.w, 0.05));
    if (uV3.y > 0.5) m = 1.0 - m;
    vec4 sharp = texture2D(uSharp, vUv);
    m *= uV2.x;
    // Where it shows: on its part only, or (spilling) wherever its blur reaches.
    vec4 bl = uV3.w > 0.5 ? texture2D(uBlur, vUv) : vec4(0.0);
    float reach = uSpill > 0.5 ? max(sharp.a, bl.a) : sharp.a;
    float mv = m; // the vignette alone: a spilling scatter can land anywhere
    m *= reach;
    if (uV3.z > 0.5) { gl_FragColor = vec4(vec3(m), 1.0); return; }
    vec3 c = sharp.rgb;
    if (uSpill > 0.5) m = mv * (uV4.x > 0.0 ? 1.0 : reach);
    if (uV4.x > 0.0 && m > 0.0) {
      // Diffuse: a random neighbour, from inside the part only.
      vec2 cell = floor(gl_FragCoord.xy / max(uV4.w, 1.0));
      vec3 h = hash3(vec3(cell, uV4.z + 9000.0));
      vec2 off = (h.xy * 2.0 - 1.0) * uV4.x * m;
      if (uV4.y > 2.5) {
        // Anisotropic: along the edges (across the brightness gradient), so contours smear, not blur.
        vec2 px = 1.0 / uRes;
        float lx = dot(texture2D(uSharp, vUv + vec2(px.x, 0.0)).rgb - texture2D(uSharp, vUv - vec2(px.x, 0.0)).rgb, vec3(0.333));
        float ly = dot(texture2D(uSharp, vUv + vec2(0.0, px.y)).rgb - texture2D(uSharp, vUv - vec2(0.0, px.y)).rgb, vec3(0.333));
        vec2 gr = vec2(lx, ly);
        vec2 t = length(gr) > 0.002 ? normalize(vec2(-gr.y, gr.x)) : normalize(h.xy * 2.0 - 1.0 + 0.0001);
        off = t * (h.z * 2.0 - 1.0) * uV4.x * m;
      }
      vec4 o = texture2D(uSharp, vUv + off / uRes);
      if (o.a > 0.5) {
        float lo = dot(o.rgb, vec3(0.299, 0.587, 0.114));
        float lc = dot(c, vec3(0.299, 0.587, 0.114));
        if (uV4.y < 0.5 || uV4.y > 2.5 || (uV4.y < 1.5 ? lo > lc : lo < lc)) c = o.rgb;
      }
    }
    if (uV3.w > 0.5) {
      // The blur of the part's own pixels (premultiplied by the part, so nothing outside bleeds in).
      vec4 b = texture2D(uBlur, vUv);
      // Spilling: the part's blur laid over what is around it, by how much of it reaches here.
      if (b.a > 0.001) c = mix(c, b.rgb / b.a, uSpill > 0.5 ? mv * b.a : m);
    }
    if (uSpill > 0.5) m = mv * reach;
    // Film grain: a random value per grain cell, new each tick, shaped as a bell (two draws
    // averaged) so most grains are faint and a few strong.
    vec2 g = floor(gl_FragCoord.xy / max(uV2.z, 1.0));
    vec3 a = hash3(vec3(g, uV2.w));
    vec3 b = hash3(vec3(g, uV2.w + 4096.0));
    vec3 r3 = (a + b - 1.0) * 0.5;
    vec3 n = mix(vec3(r3.x), r3, uV3.x);
    c += n * uV2.y * m;
    gl_FragColor = vec4(c, 1.0);
  }
`;

function createAsciiPass(renderer, scene, camera, { figure, jacket, cable, background, figureUniforms }) {
  const target = (samples = 0) => new THREE.WebGLRenderTarget(1, 1, {
    samples, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const sceneRT = target(4);
  const maskRT = target(4);
  const depthRT = target(0);
  const bgRT = target(0); // the background alone, for a haze that bends it behind her
  const compRT = target(0); // the finished still, when the blur and grain go over it
  const blurA = target(0); // the blur, half size: across, then down
  const blurB = target(0);
  depthRT.texture.minFilter = THREE.NearestFilter;
  depthRT.texture.magFilter = THREE.NearestFilter;

  const ATLAS_CELL = 64;
  const atlases = Array.from({ length: ASCII_LAYERS }, () => ({ key: '', count: 1, texture: null }));
  const updateAtlas = (i) => {
    const pre = `ascii${i + 1}`;
    const chars = Array.from(String(params[`${pre}Chars`] || ' '));
    const aspect = Math.min(2, Math.max(0.2, Number(params[`${pre}Aspect`]) || 0.62));
    const key = `${chars.join('')}|${aspect}|${params[`${pre}Bold`]}`;
    const a = atlases[i];
    if (key === a.key) return a;
    a.key = key;
    const cw = Math.max(8, Math.round(ATLAS_CELL * aspect));
    const canvas = document.createElement('canvas');
    canvas.width = cw * chars.length;
    canvas.height = ATLAS_CELL;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${params[`${pre}Bold`] === true ? 700 : 400} ${Math.round(ATLAS_CELL * 0.78)}px ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace`;
    chars.forEach((ch, k) => ctx.fillText(ch, cw * (k + 0.5), ATLAS_CELL * 0.54));
    a.texture?.dispose();
    a.texture = new THREE.CanvasTexture(canvas);
    a.texture.colorSpace = THREE.NoColorSpace;
    a.texture.minFilter = THREE.LinearFilter;
    a.texture.generateMipmaps = false;
    a.count = chars.length;
    return a;
  };

  const L = Array.from({ length: ASCII_LAYERS * ASCII_K }, () => new THREE.Vector4());
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: asciiFragment,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: {
      uScene: { value: sceneRT.texture },
      uMask: { value: maskRT.texture },
      uBack: { value: bgRT.texture },
      uDepthT: { value: depthRT.texture },
      uAtlas0: { value: null },
      uAtlas1: { value: null },
      uAtlas2: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uOn: { value: new Array(ASCII_LAYERS).fill(0) },
      uTime: { value: 0 },
      uHaze: { value: new THREE.Vector4() },
      uHazeLook: { value: new THREE.Vector2() },
      uHaze8: { value: new THREE.Vector4() },
      uHaze9: { value: new THREE.Vector4() },
      uHaze10: { value: new THREE.Vector4() },
      uHaze11: { value: new THREE.Vector4() },
      uVigTarget: { value: new THREE.Vector2(-1, 0) },
      uL: { value: L },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadVertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const vigBlur = new THREE.ShaderMaterial({
    vertexShader: quadVertex, fragmentShader: vigBlurFragment, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { uSrc: { value: null }, uStep: { value: new THREE.Vector2() }, uSigma: { value: 1 }, uPremul: { value: 0 } },
  });
  const vigFinal = new THREE.ShaderMaterial({
    vertexShader: quadVertex, fragmentShader: vigFinalFragment, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: {
      uSharp: { value: compRT.texture }, uBlur: { value: blurB.texture },
      uV0: { value: new THREE.Vector4() }, uV1: { value: new THREE.Vector4() },
      uV2: { value: new THREE.Vector4() }, uV3: { value: new THREE.Vector4() },
      uV4: { value: new THREE.Vector4() }, uRes: { value: new THREE.Vector2(1, 1) }, uSpill: { value: 0 },
    },
  });
  const runQuad = (mat, rt) => {
    quad.material = mat;
    renderer.setRenderTarget(rt);
    renderer.render(quadScene, quadCamera);
    quad.material = material;
  };

  let time = 0;
  let hazeClock = 0;
  let dtLast = 0;
  const clear = new THREE.Color();
  const pick = (list, value) => Math.max(0, list.indexOf(value));
  return {
    render(dt, state) {
      time += dt;
      dtLast = dt;
      const on = [];
      for (let i = 0; i < ASCII_LAYERS; i++) {
        const pre = `ascii${i + 1}`;
        on.push(params[`${pre}On`] === true && Number(params[`${pre}Opacity`]) > 0);
      }
      const haze = params.hazeOn === true && Number(params.hazeStrength) > 0;
      const vig = params.vigOn === true && Number(params.vigAmount) > 0
        && (Number(params.vigBlur) > 0 || Number(params.vigNoise) > 0 || Number(params.vigScatter) > 0 || params.vigView === true);
      const vigTarget = vig ? STILL_ASCII_TARGETS.indexOf(params.vigTarget) : 0;
      const vigPart = vigTarget > 0 || (vig && params.vigTargetInvert === true && vigTarget === 0);
      const needMask = on.some(Boolean) || haze || vigPart;
      if (!needMask && !vig) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      if (sceneRT.width !== size.x || sceneRT.height !== size.y) {
        for (const rt of [sceneRT, maskRT, depthRT, bgRT, compRT]) rt.setSize(size.x, size.y);
        for (const rt of [blurA, blurB]) rt.setSize(Math.max(1, size.x >> 1), Math.max(1, size.y >> 1));
      }
      const dpr = renderer.getPixelRatio();
      const u = material.uniforms;
      u.uRes.value.copy(size);
      u.uTime.value = time;
      {
        const h = (k) => Number(params[k]) || 0;
        hazeClock += dtLast * 60 * (Math.PI / 2) * h('hazeSpeed'); // the original counted frames
        u.uHaze.value.set(haze ? h('hazeStrength') : 0, hazeClock, h('hazeWaveX'), h('hazeWaveY'));
        u.uHazeLook.value.set(Math.max(0, HAZE_WHERE.indexOf(params.hazeWhere)), params.hazeOver ? 1 : 0);
        u.uHaze8.value.set(1, 0, Math.max(4, h('hazeSize')) * dpr, h('hazeStretch'));
        u.uHaze9.value.set(h('hazeRise'), h('hazeCover'), h('hazeSoft'), h('hazeChurn'));
        u.uHaze10.value.set(3, 1, h('hazeX') * size.x, (1 - h('hazeY')) * size.y);
        // From the start to the end, in device px with y up: the flow's angle (0 up) and its reach.
        const fx = (h('hazeEndX') - h('hazeX')) * size.x;
        const fy = (h('hazeY') - h('hazeEndY')) * size.y;
        const reach = Math.max(1, Math.hypot(fx, fy));
        u.uHaze11.value.set(Math.atan2(fx, fy), reach, h('hazeWidth') * size.y, h('hazeSpread'));
      }
      let needDepth = vigTarget === STILL_ASCII_TARGETS.length - 1;
      // 'everything' inverted is nothing; any part is read in the composite (target 0 there means all).
      u.uVigTarget.value.set(vigPart ? Math.max(vigTarget, 0) : -1, params.vigTargetInvert === true ? 1 : 0);
      for (let i = 0; i < ASCII_LAYERS; i++) {
        const pre = `ascii${i + 1}`;
        const v = (k) => Number(params[`${pre}${k}`]) || 0;
        u.uOn.value[i] = on[i] ? 1 : 0;
        if (!on[i]) continue;
        const atlas = updateAtlas(i);
        u[`uAtlas${i}`].value = atlas.texture;
        const h = Math.max(2, v('Size')) * dpr;
        const w = h * Math.min(2, Math.max(0.2, v('Aspect') || 0.62));
        const ink = hex(params[`${pre}Color`]);
        const tgt = pick(STILL_ASCII_TARGETS, params[`${pre}Target`]);
        const b = i * ASCII_K;
        L[b].set(Math.min(1, v('Opacity')), tgt, (params[`${pre}InvertMask`] ? 1 : 0) + (params[`${pre}KeepOffGlass`] ? 2 : 0),
          params[`${pre}Edge`] === 'cells' ? 1 : 0);
        L[b + 1].set(h, w, atlas.count, pick(STILL_ASCII_BLENDS, params[`${pre}Blend`]));
        L[b + 2].set(v('Black'), v('White'), v('Gamma') || 1, v('Cutoff'));
        L[b + 3].set(ink[0], ink[1], ink[2], v('Footage'));
        L[b + 4].set(v('Effect'), v('Backing'), params[`${pre}InvertLevels`] ? 1 : 0, pick(STILL_ASCII_TONES, params[`${pre}Tones`]));
        L[b + 5].set(v('Flicker'), v('Dim'), v('DimLevel'), Math.floor(time * Math.max(0, v('Rate'))));
        L[b + 6].set(Math.min(1, Math.max(0, v('DepthMix'))), v('DepthBlack'), v('DepthWhite'), params[`${pre}DepthInvert`] ? 1 : 0);
        L[b + 7].set(v('DepthEdge'), v('DepthEdgeGain'), v('ToneFrom'), v('ToneTo'));
        L[b + 8].set(Math.min(1, Math.max(0, v('HeatMask'))), v('HeatBend') * dpr, Math.max(4, v('HeatSize')) * dpr, v('HeatStretch'));
        L[b + 9].set(v('HeatRise'), v('HeatCover'), v('HeatSoft'), v('HeatChange'));
        L[b + 10].set(v('HeatRipple') || 3, params[`${pre}HeatSource`] === 'a point' ? 1 : 0,
          v('HeatX') * size.x, (1 - v('HeatY')) * size.y);
        L[b + 11].set((v('HeatAngle') * Math.PI) / 180, v('HeatReach') * size.y, v('HeatWidth') * size.y, v('HeatSpread'));
        {
          // The sweep's front: along its direction (device px, y up), from just before the window's
          // first corner to just past its last, by the mode's progress.
          const mode = params[`${pre}SweepMode`];
          let prog = 0;
          if (mode === 'the rise') {
            prog = (Number(state?.rise) - v('SweepFrom')) / Math.max(v('SweepTo') - v('SweepFrom'), 0.001);
          } else if (mode === 'a loop') {
            const f = (time / Math.max(v('SweepLoop'), 0.1)) % (params[`${pre}SweepBounce`] ? 2 : 1);
            prog = f > 1 ? 2 - f : f;
          } else if (mode === 'position') prog = v('SweepPos');
          prog = Math.min(1, Math.max(0, prog || 0));
          const ang = (v('SweepAngle') * Math.PI) / 180;
          const dx = Math.sin(ang), dy = Math.cos(ang);
          const ps = [0, size.x * dx, size.y * dy, size.x * dx + size.y * dy];
          const soft = v('SweepSoft') * size.y, rag = v('SweepRagged') * size.y, bandW = v('SweepBand') * size.y;
          const margin = soft + rag * 1.3 + bandW + 2;
          const lo = Math.min(...ps), hi = Math.max(...ps);
          const front = lo - margin + (hi - lo + 2 * margin) * prog;
          L[b + 12].set(mode && mode !== 'off' ? 1 : 0, front, dx, dy);
          L[b + 13].set(soft, rag, bandW, v('SweepGlow'));
          L[b + 14].set(params[`${pre}SweepSide`] === 'ahead of it' ? 1 : 0, Math.floor(time * Math.max(0, v('SweepScramble'))), 0, 0);
        }
        if (v('DepthMix') > 0 || tgt === STILL_ASCII_TARGETS.length - 1) needDepth = true;
      }

      // 1. The scene, as it would show (and the background alone, when the haze bends one of them).
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);
      if (haze && params.hazeWhere !== 'everything') {
        const shown = [figure.visible, jacket.visible, cable.visible];
        figure.visible = false;
        jacket.visible = false;
        cable.visible = false;
        renderer.setRenderTarget(bgRT);
        renderer.render(scene, camera);
        [figure.visible, jacket.visible, cable.visible] = shown;
      }
      // 2. The masks and 3. the depth: the same planes, the background left out.
      if (needMask) {
      renderer.getClearColor(clear);
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0x000000, 0);
      background.visible = false;
      const mats = [figure.material, jacket.material, cable.material];
      for (const m of mats) {
        m.blending = THREE.CustomBlending;
        m.blendEquation = THREE.MaxEquation;
        m.blendSrc = THREE.OneFactor;
        m.blendDst = THREE.OneFactor;
      }
      figureUniforms.uMaskPass.value = 1;
      renderer.setRenderTarget(maskRT);
      renderer.render(scene, camera);
      if (needDepth) {
        for (const m of mats) m.blending = THREE.NoBlending;
        figureUniforms.uMaskPass.value = 2;
        renderer.setRenderTarget(depthRT);
        renderer.render(scene, camera);
      }
      for (const m of mats) m.blending = THREE.NormalBlending;
      figureUniforms.uMaskPass.value = 0;
      background.visible = true;
      renderer.setClearColor(clear, alpha);
      }
      // 4. The layers, to the screen (or, under the blur and grain, to be finished).
      renderer.setRenderTarget(vig ? compRT : null);
      renderer.render(quadScene, quadCamera);
      if (!vig) return;
      // 5. Blur and grain through the vignette.
      const n = (k) => Number(params[k]) || 0;
      const sigma = (n('vigBlur') * dpr) / 2; // half size texels
      const blurOn = sigma > 0.25 && params.vigView !== true;
      if (blurOn) {
        vigBlur.uniforms.uSigma.value = Math.max(sigma, 0.5);
        vigBlur.uniforms.uSrc.value = compRT.texture;
        vigBlur.uniforms.uStep.value.set(1 / blurA.width, 0);
        vigBlur.uniforms.uPremul.value = 1;
        runQuad(vigBlur, blurA);
        vigBlur.uniforms.uPremul.value = 0;
        vigBlur.uniforms.uSrc.value = blurA.texture;
        vigBlur.uniforms.uStep.value.set(0, 1 / blurB.height);
        runQuad(vigBlur, blurB);
      }
      const ang = (n('vigAngle') * Math.PI) / 180;
      const f = vigFinal.uniforms;
      f.uV0.value.set(n('vigX') * size.x, (1 - n('vigY')) * size.y, n('vigWidth') * size.y, n('vigHeight') * size.y);
      f.uV1.value.set(Math.cos(ang), Math.sin(ang), n('vigSoft'), n('vigCurve') || 1);
      f.uV2.value.set(Math.min(1, n('vigAmount')), n('vigNoise'), Math.max(0.5, n('vigNoiseSize')) * dpr,
        n('vigNoiseRate') > 0 ? Math.floor(time * n('vigNoiseRate')) % 997 : 0);
      f.uV3.value.set(n('vigNoiseColor'), params.vigWhere === 'in the centre' ? 1 : 0, params.vigView ? 1 : 0, blurOn ? 1 : 0);
      f.uV4.value.set(n('vigScatter') * dpr, Math.max(0, VIG_SCATTER_MODES.indexOf(params.vigScatterMode)),
        n('vigScatterRate') > 0 ? Math.floor(time * n('vigScatterRate')) % 4093 : 0, Math.max(1, n('vigScatterSize') * dpr));
      f.uRes.value.set(size.x, size.y);
      f.uSpill.value = params.vigSpill === true ? 1 : 0;
      runQuad(vigFinal, null);
    },
    dispose() {
      for (const rt of [sceneRT, maskRT, depthRT, bgRT, compRT, blurA, blurB]) rt.dispose();
      vigBlur.dispose();
      vigFinal.dispose();
      for (const a of atlases) a.texture?.dispose();
      material.dispose();
    },
  };
}

export function init(container, settings = {}, options = {}) {
  Object.assign(params, settings);
  const state = { lock: 0, presence: 1, figure: 1, paused: false, grade: 0, backgroundOnly: false };
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // colours pass through as they are
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // World units are css px: the camera sits where a plane at z 0 shows at exactly its size, so a
  // flat, centred, unturned plane lands on the pixels it is given (what the lock needs).
  const camera = new THREE.PerspectiveCamera(params.fov, 1, 1, 100000);

  const loader = new THREE.TextureLoader();
  let loaded = 0;
  const load = (url) => {
    const t = loader.load(url, () => {
      loaded += 1;
      if (loaded === 8) options.onLoad?.();
    });
    t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  };
  const picture = load(ASSETS.picture);
  const depth = load(ASSETS.depth);
  const normal = load(ASSETS.normal);
  const back = load(ASSETS.back);
  const depthBack = load(ASSETS.depthBack);
  const depthJacket = load(ASSETS.depthJacket);
  const depthCable = load(ASSETS.depthCable);
  const masks = load(ASSETS.masks);
  for (const t of [picture, back]) {
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  // The depths' smaller levels are the smoothed depth her outline moves by (edgeRigid). Averaging
  // the packed bytes averages the depth (it is linear in them). Read at level 0 otherwise.
  for (const t of [depth, depthBack, depthJacket, depthCable]) {
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
  }

  // The hero's canvas, read each frame while grading (shared uniform objects for both materials).
  // options.heroCanvas: the canvas, or a function giving it (it may be added to the page later);
  // drawn and visible, else the curve alone grades her.
  const heroCanvas = () => {
    const c = typeof options.heroCanvas === 'function' ? options.heroCanvas() : options.heroCanvas;
    return c && c.width > 0 && c.style.visibility !== 'hidden' ? c : null;
  };
  let heroTexture = null;
  const heroMap = { value: new THREE.Vector4() }; // the still's uv to the hero's (both materials)
  const heroUniforms = {
    uHero: { value: null },
    uHeroReady: { value: 0 },
    uDarken: { value: new THREE.Vector4() },
    uDarkenMode: { value: 0 },
  };

  // The background: a screen-filling quad, drawn first.
  const background = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: backgroundFragment,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uResolution: { value: new THREE.Vector2() },
        uBase: { value: new THREE.Vector3() },
        uGlow: { value: new THREE.Vector4() },
        uGlowLook: { value: new THREE.Vector4() },
        uDither: { value: 1 },
        uFlowA: { value: new THREE.Vector4() },
        uFlowB: { value: new THREE.Vector4() },
        uFlowC: { value: new THREE.Vector4() },
        uFlowD: { value: new THREE.Vector4() },
        uFlowE: { value: new THREE.Vector4() },
        uFlowG: { value: new THREE.Vector4() },
        uFlowF: { value: new THREE.Vector3() },
        uRayA: { value: new THREE.Vector4() },
        uRayB: { value: new THREE.Vector4() },
        uRayC: { value: new THREE.Vector4() },
        uRayD: { value: new THREE.Vector4() },
        uRayE: { value: new THREE.Vector4(0, 0, 1, 0) },
        uRayF: { value: new THREE.Vector4() },
        uRayBlend: { value: 0 },
        uRayFan: { value: 0 },
        uRayShaft: { value: new THREE.Vector3(0, 1, 0) },
        uRayFlow: { value: 1 },
        uGrade: { value: 0 },
        uHeroScreen: { value: new THREE.Vector4() },
        uPicture: { value: picture },
        uHeroMap: heroMap,
        ...heroUniforms,
      },
    }),
  );
  background.frustumCulled = false;
  background.renderOrder = -1;
  scene.add(background);

  const mouse = new THREE.Vector2();
  let flowTime = 0; // the flowing gradient's clock
  let rayTime = 0; // the god rays' clock
  const eased = new THREE.Vector2();
  const lean = new THREE.Vector2(); // eased times how much of the effect is left
  const figureUniforms = {
    uPicture: { value: picture },
    uDepth: { value: depth },
    uNormal: { value: normal },
    uMouse: { value: lean },
    uRay: { value: new THREE.Vector4() },
    uLayer: { value: 0 },
    uLift: { value: new THREE.Vector3() },
    uJacketCut: { value: depthJacket },
    uShadow: { value: new THREE.Vector4() },
    uShadow2: { value: new THREE.Vector4() },
    uMarch: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
    uAmbient: { value: 1 },
    uL0: { value: new THREE.Vector4() },
    uL1: { value: new THREE.Vector4() },
    uL0Pos: { value: new THREE.Vector4() },
    uL1Pos: { value: new THREE.Vector4() },
    uDither: { value: 1 },
    uView: { value: 0 },
    uStretch: { value: new THREE.Vector2(1.4, 2) },
    uFeather: { value: new THREE.Vector2() },
    uEdgeRigid: { value: 0 },
    uOpacity: { value: 1 },
    uGrade: { value: 0 },
    uHeroMap: heroMap,
    uLut: { value: GRADE_LUT.map((c) => new THREE.Vector3(...c)) },
    uMasks: { value: masks },
    uMaskPass: { value: 0 },
    ...heroUniforms,
  };
  // Her (without the jacket while it is its own layer), then the jacket over her: the same plane
  // twice, sharing every uniform but the picture, the depth and the layer. Both flat in one plane,
  // so they're drawn in order, not by depth.
  const plane = new THREE.PlaneGeometry(1, 1);
  const layerMaterial = (uniforms) => new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: figureFragment, uniforms, transparent: true, depthTest: false, depthWrite: false,
  });
  const figure = new THREE.Mesh(plane, layerMaterial(figureUniforms));
  const jacketUniforms = { ...figureUniforms, uPicture: { value: picture }, uDepth: { value: depthJacket }, uLayer: { value: 2 } };
  const jacket = new THREE.Mesh(plane, layerMaterial(jacketUniforms));
  // The cable, between her and the jacket, with its own lift.
  const cableUniforms = { ...figureUniforms, uPicture: { value: picture }, uDepth: { value: depthCable }, uLayer: { value: 3 },
    uLift: { value: new THREE.Vector3() } };
  const cable = new THREE.Mesh(plane, layerMaterial(cableUniforms));
  for (const [i, mesh] of [figure, cable, jacket].entries()) {
    mesh.frustumCulled = false;
    mesh.renderOrder = i;
    scene.add(mesh);
  }

  const ascii = createAsciiPass(renderer, scene, camera, { figure, jacket, cable, background, figureUniforms, jacketUniforms });

  let aspect = 2400 / 2037; // the picture's, until it has loaded
  picture.onUpdate = () => {
    const img = picture.image;
    if (img?.width) aspect = img.width / img.height;
  };

  let width = 1;
  let height = 1;
  let distance = 1;
  function layout() {
    width = container.clientWidth || window.innerWidth;
    height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = width / height;
    camera.fov = params.fov;
    camera.updateProjectionMatrix();
    distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(params.fov) / 2));
    camera.position.set(0, 0, distance);
    camera.lookAt(0, 0, 0);
    background.material.uniforms.uResolution.value.set(width, height);
  }

  // Uniforms read from params: every frame (so keyed settings follow the effects timeline), and
  // from update() after a change.
  // The vertical amount: Amount up with the cursor in the top half, Amount down in the bottom
  // (the shift is 0 at the middle either way, so the switch is seamless).
  function amountUp(y = 1) {
    const up = Number(params.amountY) || 0;
    const down = Number(params.amountDown ?? params.amountY) || 0;
    // As a multiplier on the lean: the blended offset over the lean (its rate at the middle).
    const amount = Math.abs(y) < 1e-4 ? rateAt(0, up, down) : upDown(y, up, down) / y;
    return params.amountYInvert ? -amount : amount;
  }
  // Up and down rates (Jesse 2026-12-08: a hard switch at the middle read as a sticky spot): the
  // rate at y (-1 bottom, 1 top) runs from `down` to `up` along a smoothstep across upDownBlend
  // either side of the middle, and upDown() is its integral from the middle, so the movement's
  // speed changes gradually; outside the blend it is the plain rate.
  function rateAt(t, up, down) {
    const w = Math.max(Number(params.upDownBlend) || 0, 1e-4);
    const k = Math.min(Math.max((t + w) / (2 * w), 0), 1);
    return down + (up - down) * k * k * (3 - 2 * k);
  }
  function upDown(y, up, down) {
    const steps = 24;
    let sum = 0;
    for (let i = 0; i < steps; i += 1) sum += rateAt(((i + 0.5) / steps) * y, up, down);
    return (sum / steps) * y;
  }

  function sync() {
    const u = figureUniforms;
    u.uRay.value.set(params.amountX, amountUp(), params.perspective, params.focus);
    const layered = Boolean(params.jacketOn);
    jacket.visible = layered;
    cable.visible = layered; // the back layer is without it
    const cl = Number(params.cableLift) || 0;
    cableUniforms.uLift.value.set(cl, cl, Math.max(cl, 0));
    u.uEdgeRigid.value = Math.max(0, Number(params.edgeRigid) || 0);
    u.uLayer.value = layered ? 1 : 0;
    u.uPicture.value = layered ? back : picture;
    u.uDepth.value = layered ? depthBack : depth;
    const collar = Number(params.jacketCollar) || 0;
    const shoulder = Number(params.jacketShoulder) || 0;
    u.uLift.value.set(collar, shoulder, Math.max(collar, shoulder, 0));
    u.uShadow.value.set((Number(params.jacketShadowX) || 0) / aspect, Number(params.jacketShadowY) || 0,
      Math.max(0, Number(params.jacketShadowSoft) || 0), layered ? Math.max(0, Number(params.jacketShadow) || 0) : 0);
    u.uShadow2.value.set(Number(params.jacketShadowFollow) || 0, 0, 0, Math.min(Math.max(Number(params.jacketZoom) || 0, 0), 1));
    u.uMarch.value.set(Math.max(1, Math.round(params.steps)), params.hit);
    u.uL0.value.set(...hex(params.light0Color), params.light0Strength);
    u.uL1.value.set(...hex(params.light1Color), params.light1Strength);
    u.uDither.value = params.dither;
    u.uView.value = Math.max(0, VIEWS.indexOf(params.view));
    u.uStretch.value.set(params.stretchFrom, Math.max(params.stretchTo, params.stretchFrom + 0.01));
    const b = background.material.uniforms;
    b.uBase.value.set(...hex(params.bgColor));
    b.uGlow.value.set(...hex(params.bgGlow), params.bgGlowAmount);
    b.uGlowLook.value.set(params.bgGlowX, params.bgGlowY, params.bgGlowSize, params.bgGlowFalloff);
    b.uDither.value = params.dither;
    b.uFlowA.value.set(...hex(params.bgFlowColor1), params.bgFlowOn ? params.bgFlowAmount : 0);
    b.uFlowB.value.set(...hex(params.bgFlowColor2), params.bgFlowMax);
    b.uFlowC.value.set(flowTime, params.bgCloudSize, params.bgCloudAmount, params.bgCloudSoft);
    b.uFlowD.value.set(params.bgFlowPeak, params.bgFlowSpread, params.bgFlowVertical, params.bgCloudCover);
    b.uFlowE.value.set(...hex(params.bgCloudColor), params.bgCloudDetail);
    b.uFlowG.value.set(params.bgCloudDriftX, params.bgCloudDriftY, params.bgCloudChange, params.bgCloudInShadow);
    b.uFlowF.value.set(params.bgFlowPeakY, (params.bgFlowAngle * Math.PI) / 180, params.bgFlowShape === 'ridge' ? 1 : 0);
    b.uRayA.value.set(...hex(params.rayColor), params.rayOn ? params.rayIntensity : 0);
    b.uRayC.value.set(params.raySoftness, params.rayCount, params.rayContrast, params.rayVariation);
    b.uRayD.value.set(params.rayLength, params.rayFalloff, params.rayNearFade, params.rayHaze);
    b.uRayBlend.value = Math.max(0, RAY_BLENDS.indexOf(params.rayBlend));
  }
  function update() {
    sync();
    layout();
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const onMove = (event) => {
    if (reduced) return;
    mouse.set((event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2);
  };
  // Leaving the window: she holds where the cursor left (its place on the leave, clamped to the
  // window's edge, since the last move before a quick exit falls short of it), or returns to rest.
  const onLeave = (event) => {
    if (params.leaveRest) { mouse.set(0, 0); return; }
    if (reduced || !Number.isFinite(event?.clientX)) return;
    const c = (v) => Math.min(1, Math.max(-1, v));
    mouse.set(c((event.clientX / window.innerWidth) * 2 - 1), c(1 - (event.clientY / window.innerHeight) * 2));
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave);
  window.addEventListener('resize', layout);

  const mix = (a, b, t) => a + (b - a) * t;
  let last = performance.now();
  let frame = 0;
  function tick(now) {
    if (!options.manual) frame = requestAnimationFrame(tick);
    render(now);
  }
  // heroFresh: the hero's canvas was drawn in this frame (read it); otherwise its last copy stands.
  function render(now = performance.now(), heroFresh = false) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const easeOf = (e) => 1 - Math.pow(1 - Math.min(Math.max(Number(e) || 0, 0), 1), dt * 60);
    eased.x += (mouse.x - eased.x) * easeOf(params.ease);
    eased.y += (mouse.y - eased.y) * easeOf(params.easeY);
    if (state.paused) return;
    flowTime += dt * (Number(params.bgFlowSpeed) || 0);
    rayTime += dt;
    {
      // God rays: the moving parts, every frame (the rest in sync()).
      const r = (k) => Number(params[k]) || 0;
      const b = background.material.uniforms;
      const aspect = width / Math.max(height, 1);
      const sway = ((r('raySway') * Math.PI) / 180) * Math.sin(rayTime * r('raySwaySpeed') * Math.PI * 2);
      const follow = r('rayFollow');
      b.uRayA.value.w = params.rayOn === true ? r('rayIntensity') : 0;
      b.uRayB.value.set(r('rayX') * aspect + eased.x * follow, r('rayY') - eased.y * follow,
        (r('rayAngle') * Math.PI) / 180 + sway, Math.max(0.01, r('rayWidth')));
      b.uRayFan.value = (Math.min(80, Math.max(0, r('rayFan'))) * Math.PI) / 180;
      {
        const mode = params.rayShafts;
        const sa = mode === 'an angle' ? (r('rayShaftAngle') * Math.PI) / 180 : Math.PI / 2;
        b.uRayFlow.value = params.rayFlowReverse ? -1 : 1;
        b.uRayShaft.value.set(Math.cos(sa), Math.sin(sa), mode === 'along the beam' ? 1 : 0);
      }
      const flick = 1 + r('rayFlicker') * (Math.sin(rayTime * r('rayFlickerSpeed') * 6.283) * 0.6
        + Math.sin(rayTime * r('rayFlickerSpeed') * 15.1 + 1.3) * 0.4);
      b.uRayE.value.set(rayTime * r('rayDrift'), rayTime * r('rayShimmer'), Math.max(0, flick), r('rayBreakup'));
      b.uRayF.value.set(r('rayDust'), (r('rayDustSize') || 1) / Math.max(height, 1), rayTime * r('rayDustSpeed'), r('rayDustDensity'));
    }

    sync();
    if (state.backgroundOnly) { figure.visible = false; jacket.visible = false; cable.visible = false; }
    else figure.visible = true; // (the jacket and cable are set by sync())
    if (camera.fov !== params.fov) layout();
    const lock = Math.min(Math.max(state.lock, 0), 1);
    const effect = Math.min(Math.max(state.presence, 0), 1) * (1 - lock);
    lean.copy(eased).multiplyScalar(effect);
    const depthLean = Math.max(0, Number(params.depth) || 0);

    // Her framing: the one given, else her own (height, x, y of the window).
    const place = options.placeRect?.();
    const cx = place ? place.cx : width / 2 + params.x * width;
    const cy = place ? place.cy : height / 2 - params.y * height;
    // Never past her own size (Jesse): the still's height in css px.
    const natural = picture.image?.height || Infinity;
    const tall = Math.min(natural, place ? place.height : Math.max(params.height, 0.05) * height);
    figure.scale.set(tall * aspect, tall, 1);
    // The feather in the picture's uv: css px over her size on screen.
    figureUniforms.uFeather.value.set(
      (Number(params.edgeFeather) || 0) / Math.max(tall * aspect, 1), (Number(params.edgeFeather) || 0) / Math.max(tall, 1));
    figure.position.set(cx - width / 2 + lean.x * (Number(params.shiftX) || 0) * tall,
      height / 2 - cy + upDown(Math.sign(lean.y) * Math.pow(Math.abs(lean.y), Math.max(0.2, Number(params.shiftYCurve) || 1)),
        Number(params.shiftY) || 0, Number(params.shiftDown ?? params.shiftY) || 0) * tall, 0);

    // Tilt: as amaterasu's camera moving with the cursor and looking back at her, done by turning
    // her plane about its centre by the same angles (so the camera can stay put for the lock).
    const away = distance / tall; // the camera's distance in her heights
    figure.rotation.set(Math.atan((lean.y * params.cameraY) / away), Math.atan((lean.x * params.cameraX) / away), 0);
    jacket.position.copy(figure.position);
    jacket.scale.copy(figure.scale);
    jacket.rotation.copy(figure.rotation);
    cable.position.copy(figure.position);
    cable.scale.copy(figure.scale);
    cable.rotation.copy(figure.rotation);

    // The lights, placed around her centre and moved by the cursor; they fade with the effect.
    const u = figureUniforms;
    // The perspective term zooms her by depth even at rest (1 + perspective x (depth below the
    // focus)), so it fades with the rest of the effect: at the lock she is the flat picture.
    u.uRay.value.set(params.amountX * depthLean, amountUp(lean.y) * depthLean, params.perspective * effect * depthLean, params.focus);
    u.uL0.value.w = params.light0Strength * effect;
    u.uL1.value.w = params.light1Strength * effect;
    u.uAmbient.value = mix(params.ambient, 1, lock);
    u.uOpacity.value = state.figure;
    u.uShadow.value.w *= 1 - lock; // the video has no such shadow: gone by the lock
    u.uAspect.value = aspect;
    u.uL0Pos.value.set(params.light0X + lean.x * params.light0Follow, params.light0Y + lean.y * params.light0Follow,
      params.light0Z, params.light0Reach);
    u.uL1Pos.value.set(params.light1X + lean.x * params.light1Follow, params.light1Y + lean.y * params.light1Follow,
      params.light1Z, params.light1Reach);

    // The grade: where each pixel will be once landed, in the hero canvas's uv (y up).
    const grade = Math.min(Math.max(state.grade, 0), 1);
    const info = grade > 0 ? options.gradeRect?.() : null;
    const b = background.material.uniforms;
    u.uGrade.value = info ? grade : 0;
    b.uGrade.value = u.uGrade.value;
    if (info) {
      const { rect, drop = 0, darken = null } = info;
      const source = heroFresh ? heroCanvas() : null;
      if (source) {
        if (!heroTexture || heroTexture.image !== source) {
          heroTexture?.dispose();
          heroTexture = new THREE.Texture(source);
          heroTexture.colorSpace = THREE.NoColorSpace;
          heroTexture.minFilter = THREE.LinearFilter;
          heroTexture.generateMipmaps = false;
          heroUniforms.uHero.value = heroTexture;
        }
        heroTexture.needsUpdate = true;
        heroUniforms.uHeroReady.value = 1;
      }
      // Where she will be once landed: the place given for it (the hero grows her as she rises),
      // else this one raised by the drop.
      const landed = place?.landed;
      const lTall = landed ? Math.min(natural, landed.height) : tall;
      const w = lTall * aspect;
      const left = (landed ? landed.cx : cx) - w / 2;
      const top = landed ? landed.cy - lTall / 2 : cy - tall / 2 - drop; // her top once landed
      u.uHeroMap.value.set((left - rect.left) / rect.width, w / rect.width,
        1 - (top + lTall - rect.top) / rect.height, lTall / rect.height);
      const dpr = renderer.getPixelRatio();
      b.uHeroScreen.value.set(-rect.left / rect.width, 1 / (dpr * rect.width),
        1 - (height - drop - rect.top) / rect.height, 1 / (dpr * rect.height));
      heroUniforms.uDarkenMode.value = darken ? (darken.mode === 'darken' ? 2 : 1) : 0;
      if (darken) heroUniforms.uDarken.value.set(...hex(darken.color), darken.opacity);
    }
    ascii.render(dt, state);
  }

  update();
  if (!options.manual) frame = requestAnimationFrame(tick);

  return {
    params,
    state,
    update,
    render,
    destroy() {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('resize', layout);
      heroTexture?.dispose();
      for (const t of [picture, depth, normal, back, depthBack, depthJacket, depthCable, masks]) t.dispose();
      ascii.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
