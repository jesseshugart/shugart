/**
 * Bitmap layer
 * Rebuilds the hero video as 1-bit packets. The screen is a fine grid of square cells, grouped
 * into blocks of uneven size (a block may split into four, and those again). Each block reads
 * the video's brightness at its middle and draws itself in one pattern from a 1-bit tonal set:
 * empty, sparse dot lattices growing denser, a checkerboard, inverted lattices, solid. So the
 * face comes back as patterned blocks on a gray grid.
 *
 * The picture is never quite current. Each cell holds the last value its block gave it, and a
 * block only refreshes now and then: at random (`refresh`), when the video under it changes
 * (`motion`, so a turning head updates first where it moves and leaves stale blocks behind), or
 * when the slow scan line passes (`scan`). The block layout itself reshuffles (`reshuffle`), and
 * cells keep their old values until their new block refreshes, so fragments of the previous
 * layout survive inside the new one. A block that has just refreshed flashes inverted (`flash`).
 *
 * Driven like the glitch effects: `drive` names one or more DRIVES, the strongest sets the
 * layer's opacity (up to `opacity`) and, through `boost`, breaks it into smaller, faster blocks.
 * A pose whose No-glitch list includes "Bitmap layer" fades it out there. Not drawn while its
 * strength is 0; under reduced motion it stays off.
 *
 * Two passes: a state pass at one texel per cell (ping-ponged, since each frame keeps what the
 * last one held) and a screen pass that draws the cells, patterns and grid from it.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { startProgram, deferRenderer } from '../core/gl-programs.js';
import { observeHero } from '../core/hero-visibility.js';
import { heroPixelRatio } from '../core/render-scale.js';
import { gsap } from '../core/setup.js';
import { driveLevel, STACK_FILE, STACK_SIZE, stackPane, heroFit, params as glitch } from './hero-glitch.js';

/* Where the layer shows on the hero: everywhere, or cut to the glass matte (the stacked file's
   blue channel, through the same Levels as hero-glitch.js's masks: matteBlack, matteWhite), so
   her face inside the visor is the canvas. Only the stacked file has the matte; elsewhere, and
   on section targets, the layer shows everywhere. */
export const BITMAP_MASKS = ['everywhere', 'inside the glass', 'outside the glass',
  'inside her face', 'outside her face']; // her face under the glass: the green matte, no Levels
import { BLENDS } from './glitch-field.js';
import { MASK_SHAPE_GLSL, createMaskShaper, maskTarget } from './mask-shape.js';

export { BLENDS };

export const params = {
  on: false, // show the layer over the hero video
  drive: 'always', // what sets its strength, as for the glitch effects (comma-separated DRIVES)
  opacity: 0.29, // 0 to 1; the layer's opacity at full strength
  blend: 'darken', // CSS mix-blend-mode against the video; normal replaces it with the 1-bit picture
  boost: 0.2, // 0 to 1; how much the drive breaks the layer into smaller, faster blocks
  cell: 7, // css px per cell
  scale: 1.1, // multiplies the cell size, so the whole pattern (cells, blocks, lattices) grows or shrinks together
  line: 0.23, // 0 to 0.5; grid line width, as a share of a cell
  lineGray: 0.26, // 0 to 1; grid line brightness
  block: 18, // cells across the largest block
  split: 0.06, // 0 to 1; chance a block splits into four (up to three times)
  black: 0.09, // 0 to 1; video brightness that maps to the emptiest pattern (the video is dark: half of it is under 0.09)
  white: 0.15, // 0 to 1; video brightness that maps to solid
  gamma: 0.3, // above 1 darkens the mid-tones (sparser patterns), below 1 lightens them
  invert: false, // dark areas take the dense patterns instead
  refresh: 0.1, // random refreshes per block per second
  motion: 0.42, // 0 to 1; how readily a change in the video refreshes a block
  scan: 0, // screen heights per second the refresh line sweeps down (0 off)
  reshuffle: 0.3, // block layout changes per second
  flash: 0.05, // 0 to 2; how long a refreshed block stays inverted (0 never)
  seed: 1, // picks a different layout
  mask: 'everywhere', // one of BITMAP_MASKS
};

const MAX_PIXEL_RATIO = 1.5;

const vertexSource = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Shared by both passes: hashing and the block layout.
const common = `
precision highp float;
uniform float uSeed, uEpoch, uBlock, uSplit, uBoost;

float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// The block a cell belongs to: origin (cells) in .xy, size in .z, a stable id in .w. The largest
// block may split into four, up to three times; the drive's boost makes splits likelier.
vec4 blockOf(vec2 c){
  float size = uBlock;
  vec2 o = floor(c / size) * size;
  float chance = clamp(uSplit + uBoost * .35, 0., .95);
  for (int i = 0; i < 3; i++){
    if (size < 2. || h21(o * .37 + vec2(size * 1.3, uEpoch) + uSeed * 7.) >= chance) break;
    size = floor(size * .5);
    o = floor(c / size) * size;
  }
  return vec4(o, size, h21(o * 1.7 + vec2(size, uEpoch * 3.1) + uSeed));
}
`;

// Pass 1: per cell, the brightness it shows (.r), its refresh flash (.g) and its pattern
// phase (.b); .a is 0 until the cell has been written once.
const stateSource = `${common}
uniform sampler2D uPrev, uVideo;
uniform vec2 uGrid, uCover;
uniform vec4 uPane; // scale (xy) and offset (zw) into the source: (1, 1, 0, 0) whole, or the stacked file's color pane
uniform float uTick, uDt, uRefresh, uMotion, uScanFrom, uScanTo, uFlashFade, uHasVideo, uTime, uNoiseLo, uNoiseHi;

float lumaAt(vec2 cell){
  vec2 uv = (cell + .5) / uGrid;
  vec2 v = clamp((uv - .5) * uCover + .5, .001, .999); // past the picture: its edge carried outward
  v = v * uPane.xy + uPane.zw;
  return dot(texture2D(uVideo, v).rgb, vec3(.299, .587, .114));
}

// With no picture (a section without an image or video), a slow drifting value noise stands in,
// spread between the black and white points so the patterns cover their full range.
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y);
}
float noiseLuma(vec2 cell){
  vec2 p = cell / 24.;
  float n = vn(p * .6 + uTime * .05 + uSeed) * .6 + vn(p * 1.7 - uTime * .09) * .4;
  return mix(uNoiseLo, uNoiseHi, smoothstep(.25, .75, n));
}

void main(){
  vec2 c = floor(gl_FragCoord.xy);
  vec4 prev = texture2D(uPrev, (c + .5) / uGrid);
  vec4 b = blockOf(c);
  vec2 mid = floor(b.xy + b.z * .5);
  float luma = uHasVideo > .5 ? lumaAt(mid) : noiseLuma(mid);
  vec4 held = texture2D(uPrev, (mid + .5) / uGrid);

  // Refresh this whole block now? Every cell of a block reaches the same answer: the inputs are
  // the block's id and its middle cell.
  float chance = uRefresh * (1. + uBoost * 2.) * uDt + max(abs(luma - held.r) - .04, 0.) * uMotion * 6.;
  bool random = h21(vec2(b.w * 91.7, uTick)) < chance;
  bool scanned = uScanTo > uScanFrom && b.y + b.z > uScanFrom && b.y < uScanTo;
  bool fresh = prev.a < .5;

  if (random || scanned || fresh) gl_FragColor = vec4(luma, fresh ? 0. : 1., h21(b.xy + b.w), 1.);
  else gl_FragColor = vec4(prev.r, prev.g * uFlashFade, prev.b, 1.);
}
`;

// Pass 2: the screen. Brightness picks one of 11 patterns, densest last:
// empty; dots every 6, 5, 4, 3, 2 cells; checkerboard; holes every 2, 3, 4 cells; solid.
const screenSource = `${common}
uniform sampler2D uState;
uniform vec2 uCells;
uniform float uCellPx, uLine, uLineGray, uBlack, uWhite, uGamma, uInvert, uFlash;
uniform sampler2D uSource; // the source frame, for the glass matte
uniform vec2 uView, uCover; // canvas size (device px) and the share of the source it shows
uniform float uMask; // index in BITMAP_MASKS (0 everywhere)
uniform vec2 uMatte; // the glass matte's black and white points
${MASK_SHAPE_GLSL}

// Her face under the glass at this pixel: the stacked file's mattes pane, green channel.
float faceAt(vec2 frag){
  vec2 v = (frag / uView - .5) * uCover + .5;
  if (v.x < 0. || v.x > 1.) return 0.;
  v = stackUv(v, 1., .001);
  return texture2D(uSource, v).g;
}

// The glass matte at this pixel: the stacked file's mattes pane, blue channel.
float glassAt(vec2 frag){
  vec2 v = (frag / uView - .5) * uCover + .5;
  if (v.x < 0. || v.x > 1.) return 0.;
  v = stackUv(v, 1., .001);
  return clamp((texture2D(uSource, v).b - uMatte.x) / max(uMatte.y - uMatte.x, .01), 0., 1.);
}

float lattice(vec2 c, float p){ return step(mod(c.x, p), .5) * step(mod(c.y, p), .5); }

float pattern(float i, vec2 c){
  if (i < .5) return 0.;
  if (i < 5.5) return lattice(c, 7. - i);
  if (i < 6.5) return step(mod(c.x + c.y, 2.), .5);
  if (i < 9.5) return 1. - lattice(c, i - 5.);
  return 1.;
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 c = floor(frag / uCellPx);
  vec2 f = fract(frag / uCellPx);
  vec4 s = texture2D(uState, (c + .5) / uCells);

  float luma = clamp((s.r - uBlack) / max(uWhite - uBlack, .01), 0., 1.);
  luma = pow(luma, uGamma);
  if (uInvert > .5) luma = 1. - luma;
  float index = floor(luma * 10.999);

  // Each block's lattice starts at its own offset, so neighbouring blocks don't line up.
  vec2 phase = floor(vec2(s.b, fract(s.b * 37.)) * 6.);
  float on = pattern(index, c + phase);
  if (s.g * uFlash > .5) on = 1. - on;

  // Square cells with a thin gray grid between them, in white areas as well as black.
  vec2 d = abs(f - .5);
  float inside = step(max(d.x, d.y), .5 - uLine * .5);
  float v = mix(uLineGray, on, inside);
  // Cut to the glass, or to everything but it: the canvas is transparent elsewhere (premultiplied).
  float a = 1.;
  if (uMask > .5) {
    // Reshaped by the Glass shape or Face shape settings when they're on (mask-shape.js).
    vec2 at = frag / uView;
    float g = uMask < 2.5 ? shapedMask(0.0, at, uCover, glassAt(frag)) : shapedMask(1.0, at, uCover, faceAt(frag));
    a = mod(uMask, 2.) > .5 ? g : 1. - g; // odd indices are inside
  }
  gl_FragColor = vec4(vec3(v) * a, a);
}
`;

const locate = (gl, program, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));

const texture = (gl) => {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
};

/* A bitmap renderer on `canvas`, rebuilding `source` (a video or image element; null for the
   drifting noise). The hero and every section target (fx-targets.js) each get their own.
   Returns null when WebGL or the shaders fail. `draw(settings, level, dt)` sizes the canvas to
   its box, runs the layer's own clock and scan line, and renders one frame from a settings
   object shaped like `params`. `markDirty()` says the source has a new frame; `upload()` copies
   it in now if it can (the hero calls it the moment each seek finishes). `lost` turns true if
   the context is lost. */
export function createBitmapRenderer(canvas, source = null) {
  // Alpha, so a masked layer is transparent outside its mask (opaque everywhere otherwise).
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;

  // The programs compile in the background (core/gl-programs.js); until they are done the
  // renderer draws nothing.
  const programs = [stateSource, screenSource].map((fragment) => startProgram(gl, vertexSource, fragment));
  return deferRenderer(gl, programs, ([stateProgram, screenProgram]) => buildBitmapRenderer(canvas, gl, source, stateProgram, screenProgram));
}

function buildBitmapRenderer(canvas, gl, source, stateProgram, screenProgram) {

  const shared = ['uSeed', 'uEpoch', 'uBlock', 'uSplit', 'uBoost'];
  const stateUniform = locate(gl, stateProgram, [...shared, 'uPrev', 'uVideo', 'uGrid', 'uCover', 'uPane', 'uTick', 'uDt',
    'uRefresh', 'uMotion', 'uScanFrom', 'uScanTo', 'uFlashFade', 'uHasVideo', 'uTime', 'uNoiseLo', 'uNoiseHi']);
  const screenUniform = locate(gl, screenProgram, [...shared, 'uState', 'uCells', 'uCellPx', 'uLine', 'uLineGray',
    'uBlack', 'uWhite', 'uGamma', 'uInvert', 'uFlash', 'uSource', 'uView', 'uCover', 'uMask', 'uMatte']);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // The source frame, flipped so its top is at the top of the GL picture, read smoothly.
  const sourceTex = texture(gl);
  const shaper = createMaskShaper(gl); // reshapes the glass or face mask, as hero-glitch.js does
  let frameCount = 0;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  let hasSource = false;
  let dirty = true;

  // Two state textures, one cell per texel: each frame reads one and writes the other.
  const states = [texture(gl), texture(gl)];
  const targets = [gl.createFramebuffer(), gl.createFramebuffer()];
  let current = 0;
  let grid = { cols: 0, rows: 0 };

  let pixelRatio = 1;
  let time = 0;
  let tick = 0;
  let scanPos = 0; // 0 top to 1 bottom

  const renderer = { lost: false, draw, upload, markDirty: () => { dirty = true; } };
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    renderer.lost = true;
  });

  // The hero's stacked file (see STACK_FILE in hero-glitch.js) holds the picture in its top
  // pane; only that pane is read.
  const stacked = () => source instanceof HTMLVideoElement && source.currentSrc.includes(STACK_FILE);
  const sourceSize = () => ({
    width: stacked() ? stackPane(source, 0).width : (source?.videoWidth || source?.naturalWidth || 1),
    height: stacked() ? stackPane(source, 0).height : (source?.videoHeight || source?.naturalHeight || 1),
  });
  const ready = () => source && (source instanceof HTMLVideoElement
    ? source.readyState >= 2 && !source.seeking
    : source.complete && source.naturalWidth > 0);

  function upload() {
    if (!dirty || renderer.lost || !ready()) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    hasSource = true;
    dirty = false;
    frameCount += 1;
  }

  // Device px per cell: the cell size times the scale, never under one device pixel.
  const cellPx = (settings) => Math.max(settings.cell * Math.max(settings.scale, 0) * pixelRatio, 1);

  // Match the canvas to its box and the state textures to the canvas and cell size; a new size
  // starts them blank, so every cell is written fresh on the next frame.
  function fit(settings) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return false;
    pixelRatio = heroPixelRatio(MAX_PIXEL_RATIO);
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const size = cellPx(settings);
    const cols = Math.ceil(w / size);
    const rows = Math.ceil(h / size);
    if (cols !== grid.cols || rows !== grid.rows) {
      states.forEach((tex, i) => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      });
      grid = { cols, rows };
    }
    return true;
  }

  function setShared(uniform, settings, boost) {
    gl.uniform1f(uniform.uSeed, settings.seed);
    gl.uniform1f(uniform.uEpoch, Math.floor(time * settings.reshuffle * (1 + boost * 2)));
    gl.uniform1f(uniform.uBlock, Math.max(1, Math.round(settings.block)));
    gl.uniform1f(uniform.uSplit, settings.split);
    gl.uniform1f(uniform.uBoost, boost);
  }

  function draw(settings, level, dt) {
    // The clock and the scan line run whether or not this frame can draw.
    time += dt;
    tick += 1;
    const scanFrom = scanPos;
    scanPos += dt * Math.max(settings.scan, 0);
    const wrapped = scanPos >= 1;
    if (wrapped) scanPos -= 1;
    const scanTo = settings.scan > 0 ? (wrapped ? 1 : scanPos) : scanFrom;

    if (renderer.lost || !fit(settings)) return;
    upload();
    const boost = level * settings.boost;

    // Pass 1: read state `current`, write the other.
    const next = 1 - current;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[next]);
    gl.viewport(0, 0, grid.cols, grid.rows);
    gl.useProgram(stateProgram);
    setShared(stateUniform, settings, boost);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, states[current]);
    gl.uniform1i(stateUniform.uPrev, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.uniform1i(stateUniform.uVideo, 1);
    gl.uniform2f(stateUniform.uGrid, grid.cols, grid.rows);
    const { width, height } = sourceSize();
    // Section targets fill their element (cover); the hero's canvas is capped like the picture.
    const scale = (source instanceof HTMLVideoElement && source.id === 'myVideo') ? heroFit(canvas, width, height).scale : Math.max(canvas.width / width, canvas.height / height);
    gl.uniform2f(stateUniform.uCover, canvas.width / (width * scale), canvas.height / (height * scale));
    if (stacked()) {
      const p = stackPane(null, 0);
      gl.uniform4f(stateUniform.uPane, p.width / STACK_SIZE[0], p.height / STACK_SIZE[1], p.x / STACK_SIZE[0], 1 - (p.y + p.height) / STACK_SIZE[1]);
    }
    else {
      gl.uniform4f(stateUniform.uPane, 1, 1, 0, 0);
    }
    gl.uniform1f(stateUniform.uTick, tick);
    gl.uniform1f(stateUniform.uDt, dt);
    gl.uniform1f(stateUniform.uRefresh, settings.refresh);
    gl.uniform1f(stateUniform.uMotion, settings.motion);
    // The scan band, in cell rows counted from the bottom as GL does.
    gl.uniform1f(stateUniform.uScanFrom, (1 - scanTo) * grid.rows);
    gl.uniform1f(stateUniform.uScanTo, (1 - scanFrom) * grid.rows);
    gl.uniform1f(stateUniform.uFlashFade, Math.exp(-dt / Math.max(settings.flash * 0.25, 0.001)));
    gl.uniform1f(stateUniform.uHasVideo, hasSource ? 1 : 0);
    gl.uniform1f(stateUniform.uTime, time);
    gl.uniform1f(stateUniform.uNoiseLo, settings.black);
    gl.uniform1f(stateUniform.uNoiseHi, settings.white);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    current = next;

    // The mask reads the matte pane, so only with the stacked file as the source. A reshaped
    // mask's field is remade here, before the screen pass sets its own state.
    const mask = hasSource && stacked() ? Math.max(0, BITMAP_MASKS.indexOf(settings.mask)) : 0;
    shaper.prepare(sourceTex, frameCount, width, height, canvas.height / (height * scale), maskTarget(mask));

    // Pass 2: the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(screenProgram);
    setShared(screenUniform, settings, boost);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, states[current]);
    gl.uniform1i(screenUniform.uState, 0);
    gl.uniform2f(screenUniform.uCells, grid.cols, grid.rows);
    gl.uniform1f(screenUniform.uCellPx, cellPx(settings));
    gl.uniform1f(screenUniform.uLine, settings.line);
    gl.uniform1f(screenUniform.uLineGray, settings.lineGray);
    gl.uniform1f(screenUniform.uBlack, settings.black);
    gl.uniform1f(screenUniform.uWhite, settings.white);
    gl.uniform1f(screenUniform.uGamma, Math.max(settings.gamma, 0.05));
    gl.uniform1f(screenUniform.uInvert, settings.invert === true ? 1 : 0);
    gl.uniform1f(screenUniform.uFlash, settings.flash > 0 ? 1 : 0);
    gl.uniform1f(screenUniform.uMask, mask);
    shaper.apply(screenProgram, 2, canvas.width, canvas.height);
    gl.uniform1i(screenUniform.uSource, 1);
    gl.uniform2f(screenUniform.uView, canvas.width, canvas.height);
    gl.uniform2f(screenUniform.uCover, canvas.width / (width * scale), canvas.height / (height * scale));
    const black = Math.max(0, Number(glitch.matteBlack) || 0);
    gl.uniform2f(screenUniform.uMatte, black, Math.max(black + 0.01, Number(glitch.matteWhite) || 1));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return renderer;
}

let refresh = () => {};

/* Re-applies `params`. */
export function update() {
  refresh();
}

export function init() {
  const container = document.querySelector('.intro-video-container');
  const video = container?.querySelector('video');
  if (!container || !video) return;

  const canvas = document.createElement('canvas');
  const renderer = createBitmapRenderer(canvas, video);
  if (!renderer) return;

  // Same box as the video. It goes above the picture canvases (after the glitch field's, if
  // there is one), so the dark overlay and the grain still sit on top of it.
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    opacity: '0',
  });
  const below = [...container.querySelectorAll(':scope > canvas')].slice(0, 2).pop();
  if (below) below.after(canvas);
  else container.prepend(canvas);

  let visible = true;
  observeHero(container, (shown) => { visible = shown; }); // off screen or covered: not drawn

  // While the head moves, hero-video.js starts a new seek every tick before this module's tick
  // runs, so a check there would always find the video mid-seek. Each frame is copied the moment
  // its seek finishes instead (while the layer is showing); the draw only catches a missed one.
  let shownOpacity = 0;
  ['loadeddata', 'seeked'].forEach((type) => video.addEventListener(type, () => {
    renderer.markDirty();
    if (shownOpacity > 0) renderer.upload();
  }));

  // Each tick: while the drive gives it any strength it is drawn at that strength's share of
  // `opacity`. driveLevel() is read after hero-glitch.js has updated its drivers, since that
  // module's tick was added first.
  gsap.ticker.add((tickTime, deltaTime) => {
    const dt = Math.min(Math.max(deltaTime / 1000, 0.001), 0.1);
    const level = params.on === true && !renderer.lost ? driveLevel(params.drive, 'bitmap') : 0;
    const opacity = Math.round(level * params.opacity * 1000) / 1000;
    if (opacity !== shownOpacity) {
      canvas.style.opacity = String(opacity);
      shownOpacity = opacity;
    }
    if (opacity > 0 && visible) renderer.draw(params, level, dt);
  });

  refresh = () => {
    canvas.style.mixBlendMode = params.blend;
  };
  refresh();
}