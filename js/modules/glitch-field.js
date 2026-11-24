/**
 * Glitch field
 * A generated neon "datamosh" layer over the hero video: glitch blocks on a dot-matrix screen,
 * a radial starfield, chromatic fringing, glow, vignette and grain. It never reads the video;
 * it sits on its own canvas just above the picture (under the dark overlay and the grain) and
 * mixes in through `blend`.
 *
 * It is driven like the glitch effects in hero-glitch.js: `drive` names one or more DRIVES
 * ('end frame, menu rewind'), and the strongest sets the layer's opacity (up to `opacity`) and,
 * through `boost`, sets off the field's own bursts, so it can land on the same moments as the
 * picture effects. A pose whose No-glitch list includes "Glitch field" fades it out there. While
 * its strength is 0 it isn't drawn at all. Under reduced motion it stays off.
 *
 * Two passes keep it affordable: the block pattern only changes from one LED cell to the next,
 * so it is worked out once per cell into a small texture; the full-resolution pass then reads
 * that texture for the blocks, their color fringes and glow, and adds the dot-matrix mask,
 * stars, vignette and grain.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { startProgram, deferRenderer } from '../core/gl-programs.js';
import { gsap } from '../core/setup.js';
import { driveLevel, STACK_FILE, STACK_COLS, STACK_ROWS, params as glitch } from './hero-glitch.js';
import { MASK_SHAPE_GLSL, createMaskShaper, maskTarget } from './mask-shape.js';

/* Where the field shows on the hero: everywhere, or cut to the glass matte (the stacked file's
   blue channel, through hero-glitch.js's matteBlack and matteWhite), so her face inside the
   visor is its canvas. Only with the stacked file; section targets show it everywhere. */
export const FIELD_MASKS = ['everywhere', 'inside the glass', 'outside the glass',
  'inside her face', 'outside her face']; // her face under the glass: the green matte, no Levels

/* How the field mixes with the video (CSS mix-blend-mode), grouped by effect. Most of the field
   is black, and only some modes leave the video alone there: the brightening ones, difference
   and exclusion. The contrast modes darken the video where the field is black (hard light to
   black), the darkening modes and normal turn it black, and the color modes turn it gray
   (hue, saturation, color) or black (luminosity). Lower Opacity softens any of them. */
export const BLENDS = [
  'screen', 'lighten', 'plus-lighter', 'color-dodge', // brighten
  'overlay', 'soft-light', 'hard-light', // contrast
  'difference', 'exclusion', // invert where blocks sit
  'multiply', 'darken', 'color-burn', // darken
  'hue', 'saturation', 'color', 'luminosity', // color
  'normal',
];

export const params = {
  on: false, // show the field over the hero video
  drive: 'always', // what sets its strength, as for the glitch effects (comma-separated DRIVES)
  opacity: 1, // 0 to 1; the layer's opacity at full strength
  blend: 'screen', // CSS mix-blend-mode against the video
  boost: 0.5, // 0 to 1; how much the drive also sets off the field's own bursts
  cell: 5, // css px per LED cell
  gap: 0.12, // gap between LEDs (0 to 0.4)
  density: 0.75, // how many rows carry blocks
  burst: 1, // strength of the field's own glitch bursts
  speed: 1, // time scale
  chroma: 1, // RGB split, in cells
  stars: 1, // starfield brightness
  glow: 0.8, // glow from neighbouring cells
  vignette: 0.55, // darkening toward the corners
  grain: 0.06, // grain over the field
  cutRate: 0.45, // structure re-rolls per second
  jitterFps: 12, // tear updates per second
  seed: 1.7, // picks a different pattern
  mask: 'everywhere', // one of FIELD_MASKS
};

const MAX_PIXEL_RATIO = 1.5;

const vertexSource = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Shared by both passes: hashes, the palette, the block generator and the burst curve.
const common = `
precision highp float;
uniform float uTime, uBurst, uBoost, uSeed, uCutRate, uJitterFps, uDensity;

float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2  h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(float x){ float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.), f * f * (3. - 2. * f)); }

// Weighted neon palette sampled from the reference.
vec3 palette(float r){
  if (r < .40) return vec3(1.00, .12, .56);  // hot pink
  if (r < .50) return vec3(1.00, .20, .38);  // red pink
  if (r < .66) return vec3(.08, .92, .96);   // cyan
  if (r < .76) return vec3(.82, 1.00, .10);  // lime
  if (r < .90) return vec3(.16, .36, 1.00);  // blue
  if (r < .95) return vec3(.30, 1.00, .22);  // green
  return vec3(.55, .25, 1.00);               // violet
}

// Where on screen the glitch mass sits (y from bottom, 0..1): sparse at the top,
// heavy through the lower middle, thinning at the very bottom.
float profile(float y){ return smoothstep(.88, .55, y) * smoothstep(.0, .22, y); }

// The field's own bursts, plus the drive's boost.
float burstAt(float t){
  return clamp(smoothstep(.55, .95, vnoise(t * .8 + uSeed * 10.)) * uBurst + uBoost, 0., 2.);
}

// Returns rgb in .rgb and coverage in .a for one cell.
vec4 glitch(vec2 c, vec2 n, float t, float burst){
  float cut   = floor(t * uCutRate + vnoise(t * .3 + uSeed) * 1.5 + burst * .8);
  float stepT = floor(t * uJitterFps);
  vec4 col = vec4(0.);

  for (int i = 0; i < 3; i++){
    float fi    = float(i);
    float bandH = fi == 0. ? 13. : (fi == 1. ? 6. : 2.);        // row height in cells
    float off   = h11(fi * 7.3 + cut + uSeed) * 9.;
    float ry    = floor(c.y / bandH + off);
    float rs    = h21(vec2(ry, fi * 17. + cut * 13. + uSeed));
    float yRow  = ((ry - off + .5) * bandH) / n.y;
    float floorP = fi == 2. ? .22 : .02;                          // small fragments reach the sky
    float prof  = max(profile(yRow), floorP);
    float rowOn = step(1. - uDensity * prof * (.85 + .6 * burst), rs);

    // Horizontal tear: some rows jump sideways each jitter step, more during bursts.
    float tear  = step(.55, h21(vec2(ry * 3.1 + fi, stepT)));
    float jit   = (h21(vec2(ry, stepT + fi * 7.)) - .5) * (4. + 50. * burst) * tear;
    float x     = c.x + floor(jit) + rs * 211.;

    float segW  = fi == 0. ? mix(25., 110., h21(vec2(ry, cut))) : mix(6., fi == 2. ? 16. : 45., h21(vec2(ry, fi * 5. + cut)));
    float sid   = floor(x / segW);
    float ss    = h21(vec2(sid, ry + fi * 31. + cut * 7.));
    float segOn = step(fi == 0. ? .45 : (fi == 1. ? .55 : .62), ss);

    vec3  sc    = palette(h21(vec2(sid * 1.7 + fi, ry + cut)));
    float hb    = h21(vec2(sid, ry * 2.3 + fi));
    bool  dim   = hb < .4;
    float bright = dim ? .16 + .22 * hb : .75 + .25 * hb;      // dim haze or full neon
    if (dim) sc = mix(sc, vec3(.85, .2, .6), .6);                // haze leans magenta

    // Ragged interior: cells drop out, more in dim blocks.
    float cellN = h21(c + vec2(cut * 17., fi * 3.));
    float keep  = step(dim ? .45 : .06, cellN);
    // Ragged top/bottom edge per column chunk.
    float sub   = fract(c.y / bandH);
    float edge  = h21(vec2(floor(x / 3.), ry + fi)) * .35;
    float shape = step(edge * step(.5, h11(ry + fi)), sub) * step(sub, 1. - edge * step(.5, h11(ry * 1.7 + fi)));

    float m = rowOn * segOn * keep * shape;
    col = mix(col, vec4(sc * bright * (.85 + .15 * cellN), 1.), m);
  }
  return col;
}
`;

// Pass 1: one pixel per LED cell, holding that cell's block color and coverage.
const cellSource = `${common}
uniform vec2 uGrid; // cells across and down
void main(){
  gl_FragColor = glitch(floor(gl_FragCoord.xy), uGrid, uTime, burstAt(uTime));
}
`;

// Pass 2: the screen, reading the cell texture.
const screenSource = `${common}
uniform vec2  uRes, uCellTex;
uniform float uDpr, uCell, uGap, uChroma, uStars, uGlow, uVignette, uGrain;
uniform sampler2D uCells;
uniform sampler2D uMatte; // the hero's stacked frame, for the glass matte
uniform vec2 uCover; // the share of the frame's pane the canvas shows
uniform float uMask; // index in FIELD_MASKS (0 everywhere)
uniform vec2 uMatteLv; // the glass matte's black and white points
${MASK_SHAPE_GLSL}

float faceAt(vec2 frag){
  vec2 v = (frag / uRes - .5) * uCover + .5;
  if (v.x < 0. || v.x > 1.) return 0.;
  v = stackUv(v, 1., .001);
  return texture2D(uMatte, v).g;
}

float glassAt(vec2 frag){
  vec2 v = (frag / uRes - .5) * uCover + .5;
  if (v.x < 0. || v.x > 1.) return 0.;
  v = stackUv(v, 1., .001);
  return clamp((texture2D(uMatte, v).b - uMatteLv.x) / max(uMatteLv.y - uMatteLv.x, .01), 0., 1.);
}

vec4 cellAt(vec2 c){ return texture2D(uCells, (c + .5) / uCellTex); }

vec3 stars(vec2 frag, float t){
  vec3 acc = vec3(0.);
  vec2 ctr = uRes * .5;
  vec2 dir = normalize(frag - ctr + 1e-3);
  for (int L = 0; L < 3; L++){
    float fl   = float(L);
    float z    = fract(t * .025 * (1. + fl * .6) + fl * .33);
    float sc   = mix(1., 2.4, z);
    float fade = smoothstep(0., .25, z) * smoothstep(1., .7, z);
    vec2  q    = (frag - ctr) / sc + ctr + fl * 137.;
    float g    = (22. + fl * 16.) * uDpr;
    vec2  id   = floor(q / g);
    vec2  f    = q - id * g;
    vec2  r    = h22(id + fl * 11. + uSeed);
    float on   = step(.3, h21(id * 1.3 + fl));
    vec2  d    = (f - (.15 + .7 * r) * g) * sc / uDpr;
    float along = dot(d, dir);
    float perp  = dot(d, vec2(-dir.y, dir.x));
    float len   = 1. + 5. * z * h21(id + 3.);
    float s     = exp(-(perp * perp) / .7 - (along * along) / (len * len));
    float tw    = .55 + .45 * sin(t * (2. + 4. * r.x) + r.y * 6.28);
    vec3  tint  = mix(vec3(1.), palette(h21(id + 9. + fl)), .75);
    acc += tint * s * on * fade * tw * (.4 + .9 * r.y);
  }
  return acc;
}

void main(){
  vec2  frag = gl_FragCoord.xy;
  float cs   = uCell * uDpr;
  vec2  c    = floor(frag / cs);
  vec2  f    = fract(frag / cs);
  float t    = uTime;
  float burst = burstAt(t);

  // Chromatic fringe: red and blue read the neighbour cells.
  float ch = floor(uChroma * (1. + 2. * burst) + .5);
  vec4 gG = cellAt(c);
  vec4 gR = cellAt(c + vec2(ch, 0.));
  vec4 gB = cellAt(c - vec2(ch, 0.));
  // Fringe only where a neighbour block spills into an empty or darker cell.
  float lG = dot(gG.rgb, vec3(.33));
  vec3 g = gG.rgb
         + vec3(1., .1, .45) * max(dot(gR.rgb, vec3(.33)) - lG, 0.) * 1.2
         + vec3(.1, .6, 1.)  * max(dot(gB.rgb, vec3(.33)) - lG, 0.) * 1.2;
  float cover = gG.a;

  // Glow from neighbouring cells, unmasked so it fills the grid gaps.
  vec3 glow = (cellAt(c + vec2(3., 0.)).rgb + cellAt(c - vec2(3., 0.)).rgb
             + cellAt(c + vec2(0., 2.)).rgb + cellAt(c - vec2(0., 2.)).rgb) * .25;

  // Dot-matrix mask (square LEDs with soft edges).
  vec2  dd = abs(f - .5);
  float aa = 1.2 / cs;
  float m  = 1. - smoothstep(.5 - uGap - aa, .5 - uGap, max(dd.x, dd.y));

  vec3 col = g * m * 1.25 + (g * .4 + glow * .6) * uGlow * .7;

  // Faint lit grid in the dark areas.
  col += vec3(.06, .035, .08) * m * (.25 + .75 * h21(c + floor(t * 3.))) * .5;

  // Stars sit behind the blocks.
  col += stars(frag, t) * uStars * (1. - cover * .9);

  // Vignette, grain, gentle shoulder.
  vec2  vu = (frag / uRes - .5) * vec2(uRes.x / uRes.y, 1.);
  col *= 1. - uVignette * smoothstep(.25, 1.05, length(vu));
  col += (h21(frag + fract(t * 7.3) * 100.) - .5) * uGrain;
  col  = col / (1. + col * .12);
  // Cut to the glass, or to everything but it: transparent elsewhere (premultiplied).
  float a = 1.;
  if (uMask > .5) {
    // Reshaped by the Glass shape or Face shape settings when they're on (mask-shape.js).
    vec2 at = frag / uRes;
    float g = uMask < 2.5 ? shapedMask(0.0, at, uCover, glassAt(frag)) : shapedMask(1.0, at, uCover, faceAt(frag));
    a = mod(uMask, 2.) > .5 ? g : 1. - g; // odd indices are inside
  }
  gl_FragColor = vec4(max(col, 0.) * a, a);
}
`;

const locate = (gl, program, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));

/* A field renderer on `canvas`: the WebGL programs, the cell texture and the two passes. The
   hero and every section target (fx-targets.js) each get their own. Returns null when WebGL or
   the shaders fail, so the caller simply shows nothing. `draw(settings, level, time)` sizes the
   canvas to its box and renders one frame from a settings object shaped like `params`; `lost`
   turns true if the context is lost. `matte` (the hero's video) lets `settings.mask` cut the field
   to the glass; `markDirty()` says it has a new frame, `upload()` copies it in while masked. */
export function createFieldRenderer(canvas, matte = null) {
  // Alpha, so a masked field is transparent outside its mask (opaque everywhere otherwise).
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;

  // The programs compile in the background (core/gl-programs.js); until they are done the
  // renderer draws nothing.
  const programs = [cellSource, screenSource].map((fragment) => startProgram(gl, vertexSource, fragment));
  return deferRenderer(gl, programs, ([cellProgram, screenProgram]) => buildFieldRenderer(canvas, gl, matte, cellProgram, screenProgram));
}

function buildFieldRenderer(canvas, gl, matte, cellProgram, screenProgram) {

  const shared = ['uTime', 'uBurst', 'uBoost', 'uSeed', 'uCutRate', 'uJitterFps', 'uDensity'];
  const cellUniform = locate(gl, cellProgram, [...shared, 'uGrid']);
  const screenUniform = locate(gl, screenProgram, [...shared, 'uRes', 'uCellTex', 'uDpr', 'uCell', 'uGap',
    'uChroma', 'uStars', 'uGlow', 'uVignette', 'uGrain', 'uCells', 'uMatte', 'uCover', 'uMask', 'uMatteLv']);

  // One oversized triangle covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // The cell texture pass 1 renders into: one texel per LED cell, read back exactly.
  const cells = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, cells);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const target = gl.createFramebuffer();
  let grid = { x: 0, y: 0, cols: 0, rows: 0 };
  let pixelRatio = 1;

  // The matte frame: copied from the video only while the field is masked to it.
  const matteTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, matteTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let hasMatte = false;
  let matteDirty = true;
  const shaper = createMaskShaper(gl); // reshapes the glass or face mask, as hero-glitch.js does
  let frameCount = 0;
  let masked = false; // the last draw used the mask
  const stacked = () => matte instanceof HTMLVideoElement && matte.currentSrc.includes(STACK_FILE);
  function upload() {
    if (!masked || !matteDirty || renderer.lost || !stacked() || matte.readyState < 2 || matte.seeking) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, matteTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, matte);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
    hasMatte = true;
    matteDirty = false;
    frameCount += 1;
  }

  const renderer = { lost: false, draw, upload, markDirty: () => { matteDirty = true; } };
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    renderer.lost = true;
  });

  // Match the canvas to its box, and the cell texture to the canvas and cell size.
  function fit(settings) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return false;
    pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const size = Math.max(settings.cell, 1) * pixelRatio;
    const x = w / size;
    const y = h / size;
    const cols = Math.ceil(x);
    const rows = Math.ceil(y);
    if (cols !== grid.cols || rows !== grid.rows) {
      gl.bindTexture(gl.TEXTURE_2D, cells);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cells, 0);
    }
    grid = { x, y, cols, rows };
    return true;
  }

  function setShared(uniform, settings, boost, time) {
    gl.uniform1f(uniform.uTime, time);
    gl.uniform1f(uniform.uBurst, settings.burst);
    gl.uniform1f(uniform.uBoost, boost);
    gl.uniform1f(uniform.uSeed, settings.seed);
    gl.uniform1f(uniform.uCutRate, settings.cutRate);
    gl.uniform1f(uniform.uJitterFps, settings.jitterFps);
    gl.uniform1f(uniform.uDensity, settings.density);
  }

  function draw(settings, level, time) {
    if (renderer.lost || !fit(settings)) return;
    const boost = level * settings.boost;

    // Pass 1: the block pattern, one texel per cell.
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, grid.cols, grid.rows);
    gl.useProgram(cellProgram);
    setShared(cellUniform, settings, boost, time);
    gl.uniform2f(cellUniform.uGrid, grid.x, grid.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // The mask needs the stacked file's matte pane. A reshaped mask's field is remade here,
    // before the screen pass sets its own state.
    const mask = stacked() ? Math.max(0, FIELD_MASKS.indexOf(settings.mask)) : 0;
    masked = mask > 0;
    if (masked) upload();
    const useMask = masked && hasMatte ? mask : 0;
    const paneWidth = (matte?.videoWidth || STACK_COLS) / STACK_COLS;
    const paneHeight = (matte?.videoHeight || STACK_ROWS) / STACK_ROWS;
    const paneScale = Math.max(canvas.width / paneWidth, canvas.height / paneHeight);
    const cover = [canvas.width / (paneWidth * paneScale), canvas.height / (paneHeight * paneScale)];
    if (useMask) shaper.prepare(matteTex, frameCount, paneWidth, paneHeight, cover[1], maskTarget(useMask));

    // Pass 2: the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(screenProgram);
    setShared(screenUniform, settings, boost, time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cells);
    gl.uniform1i(screenUniform.uCells, 0);
    gl.uniform2f(screenUniform.uRes, canvas.width, canvas.height);
    gl.uniform2f(screenUniform.uCellTex, grid.cols, grid.rows);
    gl.uniform1f(screenUniform.uDpr, pixelRatio);
    gl.uniform1f(screenUniform.uCell, Math.max(settings.cell, 1));
    gl.uniform1f(screenUniform.uGap, settings.gap);
    gl.uniform1f(screenUniform.uChroma, settings.chroma);
    gl.uniform1f(screenUniform.uStars, settings.stars);
    gl.uniform1f(screenUniform.uGlow, settings.glow);
    gl.uniform1f(screenUniform.uVignette, settings.vignette);
    gl.uniform1f(screenUniform.uGrain, settings.grain);
    gl.uniform1f(screenUniform.uMask, useMask);
    if (useMask) {
      gl.uniform2f(screenUniform.uCover, cover[0], cover[1]);
      shaper.apply(screenProgram, 2, canvas.width, canvas.height);
      const black = Math.max(0, Number(glitch.matteBlack) || 0);
      gl.uniform2f(screenUniform.uMatteLv, black, Math.max(black + 0.01, Number(glitch.matteWhite) || 1));
      gl.uniform1i(screenUniform.uMatte, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, matteTex);
      gl.activeTexture(gl.TEXTURE0);
    }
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
  if (!container) return;

  const canvas = document.createElement('canvas');
  const video = container.querySelector('video');
  const renderer = createFieldRenderer(canvas, video);
  if (!renderer) return;
  // Each frame is copied (while masked) the moment its seek finishes, as the bitmap layer does.
  if (video) ['loadeddata', 'seeked'].forEach((type) => video.addEventListener(type, () => {
    renderer.markDirty();
    renderer.upload();
  }));

  // Same box as the video, which stops 90px short of the bottom. It goes just above the video
  // picture (after hero-glitch.js's canvas if there is one), so the dark overlay and the grain
  // still sit on top of it.
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0 0 90px 0',
    width: '100%',
    height: 'calc(100% - 90px)',
    pointerEvents: 'none',
    opacity: '0',
  });
  const picture = container.querySelector(':scope > canvas');
  if (picture) picture.after(canvas);
  else container.prepend(canvas);

  let time = 3.2; // starts a little way in, past the opening frames' sparse pattern
  let visible = true;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(container);

  // Each tick: the field's clock runs, and while the drive gives it any strength it is drawn,
  // at that strength's share of `opacity`. driveLevel() is read after hero-glitch.js has
  // updated its drivers, since that module's tick was added first.
  let shownOpacity = 0;
  gsap.ticker.add((tickTime, deltaTime) => {
    time += Math.min(deltaTime / 1000, 0.1) * params.speed;
    const level = params.on === true && !renderer.lost ? driveLevel(params.drive, 'field') : 0;
    const opacity = Math.round(level * params.opacity * 1000) / 1000;
    if (opacity !== shownOpacity) {
      canvas.style.opacity = String(opacity);
      shownOpacity = opacity;
    }
    if (opacity > 0 && visible) renderer.draw(params, level, time);
  });

  refresh = () => {
    canvas.style.mixBlendMode = params.blend;
  };
  refresh();
}