/**
 * ASCII layer
 * The project menu's glyph treatment (field.js, references/ascii/), ported to the hero as a
 * layer of its own: the video split into cells, each drawn as the character (or dot) its
 * brightness picks. It reads the stacked file's color pane (her face in full color), so inside
 * the visor the glyphs follow her features exactly, and `mask` can cut it to the glass matte.
 *
 * Its own WebGL canvas above the bitmap layer, under the dark overlay and the grain, mixed in
 * with a CSS blend mode like the bitmap layer and the glitch field. Transparent where no glyph
 * is drawn (and outside its mask), so the video shows between the characters; Backing fills the
 * empty cells with black instead, for a screen look.
 *
 * Plain WebGL 1 (the hero loads no three.js), written fresh from field.js's shader: the same
 * character sets (GLYPH_SETS there), glyph and dot modes, ordered or random dither, flicker and
 * dimming. Differences: Auto levels is not ported (Black and White set the range by hand), a
 * cell averages a 3 by 3 grid of samples instead of a mip level, and glyphs can take the
 * footage's own color (Color from footage).
 *
 * Strength comes from the hero's drives through driveLevel(drive, 'ascii'), so poses can list
 * it under No glitch. Nothing is drawn while its strength is 0.
 */

import { startProgram, whenProgramsDone } from '../core/gl-programs.js';
import { gsap } from '../core/setup.js';
import { MASK_SHAPE_GLSL, createMaskShaper, maskTarget } from './mask-shape.js';
import { driveLevel, STACK_FILE, stackPane, heroFit, params as glitch, faceTouchSignal } from './hero-glitch.js';

/* Where the layer shows: everywhere, or cut to the glass matte (blue, through hero-glitch.js's
   matteBlack and matteWhite). Only the stacked file has the matte; on the live file it shows
   everywhere. */
export const ASCII_MASKS = ['everywhere', 'inside the glass', 'outside the glass',
  'inside her face', 'outside her face']; // her face under the glass: the green matte, no Levels

export const ASCII_MODES = ['glyphs', 'dots'];
export const ASCII_DITHERS = ['ordered', 'random'];

/* Character sets, darkest first (the same as field.js's GLYPH_SETS); any text works. */
export const ASCII_SETS = {
  '.=1/0': 'Shard (glyph-style)',
  '.:-=+*#%@': 'Classic ASCII',
  '.,:;irsXA253hMHGS#9B&@': 'Long ASCII ramp',
  '01': 'Binary',
  '.0123456789': 'Digits',
  '.-+x#': 'Plus and cross',
  '·∙•●': 'Dots',
  '░▒▓█': 'Blocks',
  '.─┼█': 'Box lines',
  '.:/\\|_-=': 'Slashes',
};

export const params = {
  on: true, // show the layer over the hero video
  drive: 'always', // what sets its strength (comma-separated DRIVES, as for the glitch effects)
  opacity: 0.32, // 0 to 1; the layer's opacity at full strength
  blend: 'plus-lighter', // CSS mix-blend-mode against the video
  mask: 'inside her face', // one of ASCII_MASKS
  backing: 0.16, // 0 to 1; black behind the glyphs inside the mask (0 the video shows between them)
  effect: 0.71, // 0 the footage itself (in color, inside the mask), 1 the full glyph treatment
  chars: '.─┼█', // the ramp, darkest to brightest (a space is an empty cell)
  size: 14, // a cell's height, in css px
  aspect: 0.71, // a cell's width, as a share of its height
  bold: false,
  black: 0.1, // levels on the footage's brightness: at or under this counts as black
  white: 0.85, // and at or over this as white
  gamma: 1.35, // over 1 darker mid-tones
  invert: false,
  cutoff: 0.15, // cells darker than this stay empty
  color: '#e8e8e8', // the glyphs' ink
  footageColor: 0.88, // 0 to 1; how much the glyphs take the footage's own color instead of the ink
  dim: 0.11, // share of cells drawn dimmer at any moment
  dimLevel: 0.49, // how bright a dimmed cell is
  flicker: 0.03, // share of cells switched to a neighbouring glyph at each change
  rate: 10.5, // changes a second (flicker and dimming)
  mode: 'glyphs', // one of ASCII_MODES
  dither: 'random', // dots: one of ASCII_DITHERS
  dotSize: 0.6, // dots: size, as a share of the cell
  dotRound: 0, // dots: 0 square, 1 round
  dotScale: 0, // dots: 0 on or off (dither), 1 every dot sized by brightness (halftone)
  // Face touch (an experiment, Jesse): the touch on her face (hero-glitch.js's face touch signal,
  // the painted mask's white under the cursor) changes the layer. Each amount is added at a full
  // touch, scaled by the signal; 0 leaves that setting alone.
  touchOn: false,
  touchOpacity: 0.21, // added to the opacity (so it can show even when its drive is 0)
  touchEffect: 0.05, // added to Effect (toward the full glyphs; negative toward the footage)
  touchSize: 0, // px added to the cell height (negative: finer cells)
  touchFlicker: 0, // added to Flicker
  touchDim: 0, // added to the dimmed share
  touchRate: 0, // added to the rate, changes a second
  touchBacking: 0, // added to the backing
  touchFootage: 0, // added to Color from footage
  touchCutoff: 0, // added to the cutoff (negative: more cells drawn)
};

// A setting with the face touch's amount added: `params[key] + touch * params[amount]`.
let touch = 0;
const touched = (key, amount) => (Number(params[key]) || 0) + touch * (Number(params[amount]) || 0);

const MAX_PIXEL_RATIO = 2;
const ATLAS_CELL = 64;

const vertexSource = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform sampler2D uVideo, uAtlas;
uniform vec2 uRes, uCell, uCover;
uniform float uStacked, uCount, uBlack, uWhite, uGamma, uInvert, uCutoff, uDim, uDimLevel, uFlicker;
uniform float uRate, uTime, uEffect, uMode, uDither, uDotSize, uDotRound, uDotScale, uMask, uBacking, uFootage;
uniform vec2 uMatte; // the glass matte's black and white points
uniform vec3 uInk;
${MASK_SHAPE_GLSL}

float hash(vec2 p, float s){ return fract(sin(dot(p, vec2(127.1, 311.7)) + s * 74.7) * 43758.5453); }

// An 8 by 8 ordered (Bayer) dither threshold for a cell, 0 to 1.
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(0.5 * a) * 0.25 + bayer2(a); }

// The source's uv at a screen point: the picture pane (the top of the stacked file).
vec2 paneUv(vec2 p){
  vec2 v = (p - 0.5) * uCover + 0.5;
  if (uStacked > 0.5) v = stackUv(v, 0.0, 0.0);
  return v;
}
vec3 footage(vec2 p){
  if (p.x < 0.0 || p.x > 1.0) return vec3(0.0);
  return texture2D(uVideo, paneUv(p)).rgb;
}
// Her face under the glass: the green matte.
float faceAt(vec2 p){
  if (uStacked < 0.5 || p.x < 0.0 || p.x > 1.0) return 0.0;
  vec2 v = (p - 0.5) * uCover + 0.5;
  v = stackUv(v, 1.0, 0.001);
  return texture2D(uVideo, v).g;
}
float glassAt(vec2 p){
  if (uStacked < 0.5 || p.x < 0.0 || p.x > 1.0) return 0.0;
  vec2 v = (p - 0.5) * uCover + 0.5;
  v = stackUv(v, 1.0, 0.001);
  return clamp((texture2D(uVideo, v).b - uMatte.x) / max(uMatte.y - uMatte.x, 0.01), 0.0, 1.0);
}

void main(){
  vec2 q = gl_FragCoord.xy / uRes;
  float a = 1.0;
  if (uMask > 0.5) {
    // Reshaped by the Glass shape or Face shape settings when they're on (mask-shape.js).
    float g = uMask < 2.5 ? shapedMask(0.0, q, uCover, glassAt(q)) : shapedMask(1.0, q, uCover, faceAt(q));
    a = mod(uMask, 2.0) > 0.5 ? g : 1.0 - g; // odd indices are inside
  }
  if (a < 0.004) discard;

  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 local = fract(gl_FragCoord.xy / uCell);
  // The cell's color: the average of a 3 by 3 grid of samples across it.
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
    vec2 o = (vec2(float(i), float(j)) + 0.5) / 3.0;
    sum += footage((cell + o) * uCell / uRes);
  }
  vec3 cellColor = sum / 9.0;
  float raw = dot(cellColor, vec3(0.2126, 0.7152, 0.0722));
  float l = pow(clamp((raw - uBlack) / max(1e-3, uWhite - uBlack), 0.0, 1.0), uGamma);
  if (uInvert > 0.5) l = 1.0 - l;

  float glyph = 0.0;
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
      glyph = texture2D(uAtlas, vec2((index + local.x) / uCount, 1.0 - local.y)).a;
    } else {
      // Dots: on where the brightness passes the cell's dither threshold; the halftone sizes them.
      float threshold = uDither < 0.5 ? (bayer8(cell) + 0.5 / 64.0) : hash(cell, 11.0);
      bool on = t > threshold * (1.0 - uDotScale);
      if (flick) on = !on;
      if (on) {
        float r = 0.5 * uDotSize * mix(1.0, sqrt(t), uDotScale);
        vec2 d = abs(local - 0.5);
        float dist = mix(max(d.x, d.y), length(d), uDotRound);
        float aa = 0.75 / uCell.y;
        glyph = 1.0 - smoothstep(r - aa, r + aa, dist);
      }
    }
    glyph *= uEffect;
  }

  // Glyph ink (or the footage's own color), over the backing, over the footage as much as the
  // effect dial leaves of it. Premultiplied.
  vec3 ink = mix(uInk, clamp(cellColor / max(raw, 0.05) * 0.8, 0.0, 1.0), uFootage) * shade;
  float orig = 1.0 - uEffect;
  vec3 under = footage(q) * orig;
  float underA = max(orig, uBacking);
  vec3 color = ink * glyph + under * (1.0 - glyph);
  float alpha = glyph + underA * (1.0 - glyph);
  gl_FragColor = vec4(color, alpha) * a;
}
`;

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
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return;
  // The program compiles in the background (core/gl-programs.js); the layer starts once it's done.
  whenProgramsDone(gl, [startProgram(gl, vertexSource, fragmentSource)], ([program]) => {
    if (program) build({ container, video, canvas, gl, program });
  }, gsap.ticker);
}

function build({ container, video, canvas, gl, program }) {
  gl.useProgram(program);
  const uniform = Object.fromEntries(['uVideo', 'uAtlas', 'uRes', 'uCell', 'uCover', 'uStacked', 'uCount', 'uBlack',
    'uWhite', 'uGamma', 'uInvert', 'uCutoff', 'uDim', 'uDimLevel', 'uFlicker', 'uRate', 'uTime', 'uEffect', 'uMode',
    'uDither', 'uDotSize', 'uDotRound', 'uDotScale', 'uMask', 'uBacking', 'uFootage', 'uMatte', 'uInk']
    .map((name) => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(uniform.uVideo, 0);
  gl.uniform1i(uniform.uAtlas, 1);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const makeTexture = () => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };
  const videoTex = makeTexture();
  const shaper = createMaskShaper(gl); // reshapes the glass or face mask, as hero-glitch.js does
  let frameCount = 0; // changes with each uploaded frame, so the shaper knows when to remake its field
  const atlasTex = makeTexture();

  // The atlas: every character of the set in a row, white on transparent, one cell each (cells
  // ATLAS_CELL pixels tall, `aspect` of that wide). Rebuilt when the set, shape or weight change.
  let atlasKey = '';
  let count = 1;
  const updateAtlas = () => {
    const chars = Array.from(String(params.chars || ' '));
    const aspect = Math.min(2, Math.max(0.2, Number(params.aspect) || 0.62));
    const key = `${chars.join('')}|${aspect}|${params.bold}`;
    if (key === atlasKey) return;
    atlasKey = key;
    const cw = Math.max(8, Math.round(ATLAS_CELL * aspect));
    const atlas = document.createElement('canvas');
    atlas.width = cw * chars.length;
    atlas.height = ATLAS_CELL;
    const ctx = atlas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${params.bold === true ? 700 : 400} ${Math.round(ATLAS_CELL * 0.78)}px ui-monospace, "Cascadia Mono", Consolas, "Courier New", monospace`;
    chars.forEach((ch, i) => ctx.fillText(ch, cw * (i + 0.5), ATLAS_CELL * 0.54));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.activeTexture(gl.TEXTURE0);
    count = chars.length;
  };

  // Same box as the video. Above the picture, field and bitmap canvases; the grain (added after)
  // and the dark overlay stay on top.
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.layer = 'ascii';
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0 0 90px 0',
    width: '100%',
    height: 'calc(100% - 90px)',
    pointerEvents: 'none',
    opacity: '0',
  });
  // Above the other picture layers, under the grain (which may have been added first, since each
  // layer is built when its shader is ready).
  const below = [...container.querySelectorAll(':scope > canvas:not([data-layer="grain"])')].pop();
  if (below) below.after(canvas);
  else container.prepend(canvas);

  let visible = true;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(container);

  // Frames: copied the moment each seek finishes (while the layer shows), as the bitmap layer does.
  let dirty = true;
  let hasFrame = false;
  let shown = 0;
  const stacked = () => video.currentSrc.includes(STACK_FILE);
  const upload = () => {
    if (!dirty || shown <= 0 || video.readyState < 2 || video.seeking) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    dirty = false;
    hasFrame = true;
    frameCount += 1;
  };
  ['loadeddata', 'seeked'].forEach((type) => video.addEventListener(type, () => {
    dirty = true;
    upload();
  }));

  let lost = false;
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    canvas.style.opacity = '0';
  });

  // #rrggbb or #rrggbbaa; the alpha (the panel adds it when under 1) fades the ink.
  const hexColor = (hex) => {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})([\da-f]{2})?$/i.exec(String(hex).trim());
    if (!match) return [1, 1, 1];
    const alpha = match[4] ? parseInt(match[4], 16) / 255 : 1;
    return match.slice(1, 4).map((part) => (parseInt(part, 16) / 255) * alpha);
  };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const draw = (time) => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height || !video.videoWidth) return;
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    updateAtlas();

    const isStacked = stacked();
    const paneW = isStacked ? stackPane(video, 0).width : video.videoWidth;
    const paneH = isStacked ? stackPane(video, 0).height : video.videoHeight;
    const { scale } = heroFit(canvas, paneW, paneH);
    const maskIndex = isStacked ? Math.max(0, ASCII_MASKS.indexOf(params.mask)) : 0;
    if (shaper.prepare(videoTex, frameCount, paneW, paneH, h / (paneH * scale), maskTarget(maskIndex))) gl.useProgram(program);
    gl.viewport(0, 0, w, h);
    const cellH = Math.max(3, touched('size', 'touchSize') || 12) * ratio;
    const dots = params.mode === 'dots';
    const still = reducedMotion.matches;

    gl.uniform2f(uniform.uRes, w, h);
    gl.uniform2f(uniform.uCell, dots ? cellH : cellH * clamp(params.aspect, 0.2, 2), cellH);
    gl.uniform2f(uniform.uCover, w / (paneW * scale), h / (paneH * scale));
    gl.uniform1f(uniform.uStacked, isStacked ? 1 : 0);
    gl.uniform1f(uniform.uCount, count);
    gl.uniform1f(uniform.uBlack, clamp(params.black, 0, 1));
    gl.uniform1f(uniform.uWhite, clamp(params.white, 0, 1));
    gl.uniform1f(uniform.uGamma, Math.max(0.05, Number(params.gamma) || 1));
    gl.uniform1f(uniform.uInvert, params.invert === true ? 1 : 0);
    gl.uniform1f(uniform.uCutoff, clamp(touched('cutoff', 'touchCutoff'), 0, 0.99));
    gl.uniform1f(uniform.uDim, still ? 0 : clamp(touched('dim', 'touchDim'), 0, 1));
    gl.uniform1f(uniform.uDimLevel, clamp(params.dimLevel, 0, 1));
    gl.uniform1f(uniform.uFlicker, still ? 0 : clamp(touched('flicker', 'touchFlicker'), 0, 1));
    gl.uniform1f(uniform.uRate, Math.max(0, touched('rate', 'touchRate')));
    gl.uniform1f(uniform.uTime, time);
    gl.uniform1f(uniform.uEffect, clamp(touched('effect', 'touchEffect'), 0, 1));
    gl.uniform1f(uniform.uMode, dots ? 1 : 0);
    gl.uniform1f(uniform.uDither, params.dither === 'random' ? 1 : 0);
    gl.uniform1f(uniform.uDotSize, clamp(params.dotSize, 0.05, 1.5));
    gl.uniform1f(uniform.uDotRound, clamp(params.dotRound, 0, 1));
    gl.uniform1f(uniform.uDotScale, clamp(params.dotScale, 0, 1));
    gl.uniform1f(uniform.uMask, maskIndex);
    shaper.apply(program, 2, w, h);
    gl.uniform1f(uniform.uBacking, clamp(touched('backing', 'touchBacking'), 0, 1));
    gl.uniform1f(uniform.uFootage, clamp(touched('footageColor', 'touchFootage'), 0, 1));
    const black = Math.max(0, Number(glitch.matteBlack) || 0);
    gl.uniform2f(uniform.uMatte, black, Math.max(black + 0.01, Number(glitch.matteWhite) || 1));
    gl.uniform3f(uniform.uInk, ...hexColor(params.color));

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // Each tick: while the drive gives it any strength it is drawn, at that strength's share of
  // `opacity`. driveLevel() is read after hero-glitch.js has updated its drivers.
  let time = 0;
  gsap.ticker.add((tickTime, deltaTime) => {
    time += Math.min(deltaTime / 1000, 0.1);
    const level = params.on === true && !lost ? driveLevel(params.drive, 'ascii') : 0;
    touch = params.on === true && params.touchOn === true && !reducedMotion.matches ? faceTouchSignal.level : 0;
    const opacity = Math.round(clamp(level * clamp(params.opacity, 0, 1) + touch * (Number(params.touchOpacity) || 0), 0, 1) * 1000) / 1000;
    if (opacity !== shown) {
      canvas.style.opacity = String(opacity);
      shown = opacity;
    }
    if (opacity <= 0 || !visible) return;
    upload();
    if (hasFrame) draw(time);
  });

  refresh = () => {
    canvas.style.mixBlendMode = params.blend;
  };
  refresh();
}
