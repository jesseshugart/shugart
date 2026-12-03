/**
 * Pixel sweep (Jesse, 2026-11-27): under the ASCII sweep, a second effect for the hold (the hero's
 * pin, hero-video.js `heroHold`). A front rises from the bottom of the hero (its own timing, by
 * default ahead of the ASCII sweep's) and below it she breaks into blocks of many sizes over a
 * blurred copy of the footage:
 *
 * - Blocks: sizes from `blockMin` css px doubling `blockLevels` times. Each place starts at the
 *   largest size and splits into the next smaller one at random (`blockSplit`), re-picked
 *   `blockRate` times a second, so sizes mix and shift. Near the front blocks are bigger
 *   (`frontBig` over `frontReach`), and a wave of sizes travels through them (`waveAmount`,
 *   `waveLength`, `waveSpeed`). Each block is the average of the footage across it, with its own
 *   brightness nudge (`blockShade`), contrast, saturation and optional depth (`depthMix`).
 * - Her outline is read once per block, so it pixelates in steps of the block sizes, and blocks
 *   near the edge drop out (`edgeDrop` within `edgeReach`).
 * - Blur: under the blocks, the footage blurred by `blurRadius` css px (a 16-tap disc, turned per
 *   pixel so it doesn't band), on her or on everything below the front (`blurWhere`). It shows in
 *   the gaps between blocks (`blockGap`), where blocks drop out, and through them when
 *   `blockOpacity` is under 1.
 * - The band along the front: blocks there flash brighter (`bandGlow`) and jump size more often.
 *
 * Its own WebGL canvas in the hero, above the face's ASCII layer and under the ASCII sweep. Reads
 * the stacked file (color, mattes, depth); on the live file it covers the whole picture.
 */
import { startProgram, whenProgramsDone } from '../core/gl-programs.js';
import { gsap } from '../core/setup.js';
import { createChase } from '../core/chase.js';
import { observeHero } from '../core/hero-visibility.js';
import { heroPixelRatio } from '../core/render-scale.js';
import { STACK_FILE, STACK_GLSL, stackPane, heroFit } from './hero-glitch.js';
import { heroHold, heroReturn } from './hero-video.js';

export const PIXEL_WHERE = ['inside her', 'everywhere'];

export const params = {
  on: false,
  opacity: 1,
  blend: 'difference',
  // The front: where in the hold it leaves the bottom and passes the top (shares of the hold).
  sweepFrom: 0.4,
  sweepTo: 0.7,
  sweepEase: 'none',
  // Speed (Jesse: the sweep's speed set apart from the markers): 'scroll distance' starts at
  // sweepFrom and takes sweepDistance screen heights of scroll to cover her whole figure, whatever
  // sweepTo says (it can run on past the hold); 'markers' runs from sweepFrom to sweepTo.
  sweepRate: 'scroll distance',
  sweepDistance: 0.35,
  // Travel (Jesse: the markers set where the front should be; these set how it gets there):
  // it moves toward that place at most sweepSpeed picture heights a second (0: no limit), settles
  // onto it over sweepCatchUp seconds (an ease out), and changes speed over sweepAccel seconds (an
  // ease in). All 0: it follows the scroll exactly.
  sweepSpeed: 0.3,
  sweepCatchUp: 0.3,
  sweepAccel: 0.2,
  // Expand (Jesse, as on the cover dissolve: the front widens over the course of the sweep): its
  // live band, softness and raggedness are multiplied from 1 as it starts covering her up to
  // `expand` once it is past her head, along expandEase; the three switches choose which widen.
  expand: 0.95,
  expandEase: 'power1.in',
  expandBand: true,
  expandSoft: true,
  expandRagged: true,
  sweepSoft: 0.052, // share of the hero's height
  sweepRagged: 0.104, // how far columns of blocks run ahead or behind, share of the height
  sweepBand: 0.08, // the live band's height along the front
  bandGlow: 0.45, // extra brightness on the band
  where: 'inside her', // the blocks: one of PIXEL_WHERE
  // Blocks.
  blockMin: 4, // the smallest block, css px
  blockLevels: 3, // sizes: the smallest doubled up to this many times (6, 12, 24, 48, 96)
  blockSplit: 0.25, // 0 to 1; chance a block splits into the next smaller size (0 all largest, 1 all smallest)
  blockRate: 8, // re-picks a second (0 fixed)
  frontBig: 0.6, // 0 to 1; how much bigger blocks are near the front
  frontReach: 0.21, // how far below the front that lasts, share of the height
  waveAmount: 0.39, // 0 to 1; a wave of block sizes travelling up through her
  waveLength: 0.65, // its wavelength, share of the height
  waveSpeed: 0.6, // wavelengths a second
  blockGap: 4, // css px between blocks (the blur shows through)
  blockOpacity: 0.77,
  blockShade: 0.18, // 0 to 1; random brightness per block
  blockContrast: 1.86,
  blockSaturation: 0.27, // 0 grey, 1 the footage's own color
  blockBrightness: 1.03,
  depthMix: 0.47, // 0 footage brightness, 1 depth (near bright)
  edgeDrop: 0.5, // share of blocks along her outline that drop out
  edgeReach: 0.078, // how far in from the outline, share of the height
  // Blur under the blocks.
  blurOn: false,
  blurRadius: 0, // css px
  blurWhere: 'inside her', // one of PIXEL_WHERE
  blurAmount: 0, // 0 to 1
  blurBrightness: 0.59,
};

const MAX_PIXEL_RATIO = 2;

const vertexSource = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const fragmentSource = `
precision highp float;
uniform sampler2D uVideo;
uniform vec2 uRes, uCover;
uniform float uStacked, uTime, uRatio;
uniform vec4 uFront; // front, softness, ragged, on
uniform vec2 uBand; // height, glow
uniform vec4 uBlocks; // smallest (device px), levels, split, rate
uniform vec4 uWave; // front bigness, front reach, wave amount, wave length
uniform vec4 uLook; // gap (device px), opacity, shade, contrast
uniform vec4 uLook2; // saturation, brightness, depth mix, wave speed
uniform vec4 uEdge; // drop, reach, blocks everywhere (1) or on her (0), blur everywhere (1) or on her (0)
uniform vec4 uBlur; // radius (device px), amount, brightness, on
${STACK_GLSL}

float hash(vec2 p, float s){ return fract(sin(dot(p, vec2(127.1, 311.7)) + s * 74.7) * 43758.5453); }

vec2 paneUv(vec2 p, float pane){
  vec2 v = (p - 0.5) * uCover + 0.5;
  if (uStacked > 0.5) v = stackUv(v, pane, pane > 0.5 ? 0.001 : 0.0);
  return v;
}
vec3 footage(vec2 p){
  if (p.x < 0.0 || p.x > 1.0) return vec3(0.0);
  return texture2D(uVideo, paneUv(p, 0.0)).rgb;
}
float subjectAt(vec2 p){
  if (uStacked < 0.5) return 1.0;
  if (p.x < 0.0 || p.x > 1.0) return 0.0;
  return texture2D(uVideo, paneUv(p, 1.0)).r;
}
float depthAt(vec2 p){
  if (uStacked < 0.5 || p.x < 0.0 || p.x > 1.0) return 0.0;
  return texture2D(uVideo, paneUv(p, 2.0)).g;
}

void main(){
  vec2 px = gl_FragCoord.xy;
  vec2 q = px / uRes;
  if (uFront.w < 0.5) discard;

  // The front at this column (ragged per column of the largest blocks, with a slow wobble).
  float big = uBlocks.x * pow(2.0, max(0.0, uBlocks.y - 1.0));
  float col = floor(px.x / big);
  float front = uFront.x + uFront.z * ((hash(vec2(col, 1.0), 9.0) - 0.5) * 2.0 + 0.5 * sin(uTime * 1.3 + col * 0.73));
  float d = front - q.y; // above 0: below the front, converted
  float cover = smoothstep(-uFront.y, uFront.y, d);
  if (cover < 0.004) discard;
  float band = (1.0 - smoothstep(0.0, max(uBand.x, 1e-4), abs(d))) * step(0.0, d + uFront.y);

  // The block this pixel is in: from the largest size, split down a level at a time.
  float near = uWave.x * exp(-max(d, 0.0) / max(uWave.y, 1e-3));
  float wave = uWave.z * sin(6.28318 * (q.y - front) / max(uWave.w, 1e-3) - uTime * uLook2.w * 6.28318);
  float split = clamp(uBlocks.z - near + wave * 0.5, 0.0, 1.0);
  float size = big;
  vec2 b = floor(px / size);
  float levels = max(1.0, uBlocks.y);
  for (int k = 0; k < 7; k++) {
    if (float(k) >= levels - 1.0) break;
    float tick = floor(uTime * (uBlocks.w + band * 6.0) + hash(b, 3.0 + float(k)) * 5.0);
    if (hash(b, tick + float(k) * 13.0) >= split) break;
    size *= 0.5;
    b = floor(px / size);
  }
  vec2 local = px - b * size;
  vec2 bc = (b + 0.5) * size / uRes; // the block's centre, 0 to 1

  // Her outline, read once per block (pixelated), with blocks near it dropping out.
  float m = 1.0;
  if (uEdge.z < 0.5) {
    m = step(0.5, subjectAt(bc));
    if (m > 0.5 && uEdge.x > 0.0) {
      vec2 unit = vec2(uRes.y / uRes.x, 1.0) * uEdge.y;
      float ring = 0.0;
      for (int i = 0; i < 4; i++) {
        float ang = float(i) * 1.5708 + 0.785;
        ring += subjectAt(bc + vec2(cos(ang), sin(ang)) * unit);
      }
      float edge = 1.0 - ring / 4.0; // 0 deep inside, up toward 1 at the outline
      float tick = floor(uTime * uBlocks.w + hash(b, 21.0) * 5.0);
      if (hash(b, tick + 17.0) < edge * uEdge.x * 2.0) m = 0.0;
    }
  }

  // The block's color: the footage averaged over a 4 by 4 grid across it.
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) {
    sum += footage((b * size + (vec2(float(i), float(j)) + 0.5) * size / 4.0) / uRes);
  }
  vec3 c = sum / 16.0;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uLook2.z > 0.0) {
    float dep = depthAt(bc);
    c = mix(c, vec3(dep) * (c / max(lum, 0.05)), uLook2.z);
    lum = mix(lum, dep, uLook2.z);
  }
  c = mix(vec3(lum), c, uLook2.x);
  c = (c - 0.5) * uLook.w + 0.5;
  c *= uLook2.y * (1.0 + (hash(b, floor(uTime * uBlocks.w) + 5.0) - 0.5) * 2.0 * uLook.z) * (1.0 + band * uBand.y);
  c = clamp(c, 0.0, 1.0);
  // The gap between blocks.
  float gap = uLook.x;
  float inBlock = step(gap * 0.5, local.x) * step(local.x, size - gap * 0.5) * step(gap * 0.5, local.y) * step(local.y, size - gap * 0.5);
  float blockA = cover * m * inBlock * uLook.y;

  // The blur beneath: a 16-tap disc of the footage, turned per pixel.
  float baseA = 0.0;
  vec3 base = vec3(0.0);
  if (uBlur.w > 0.5 && uBlur.y > 0.0) {
    float where = uEdge.w > 0.5 ? 1.0 : subjectAt(q);
    baseA = cover * where * uBlur.y;
    if (baseA > 0.004) {
      float turn = hash(px, 7.0) * 6.28318;
      vec2 unitPx = 1.0 / uRes;
      for (int i = 0; i < 16; i++) {
        float r = sqrt((float(i) + 0.5) / 16.0) * uBlur.x;
        float ang = float(i) * 2.39996 + turn;
        base += footage(q + vec2(cos(ang), sin(ang)) * r * unitPx);
      }
      base = base / 16.0 * uBlur.z;
    }
  }

  // Blocks over the blur, premultiplied.
  vec3 color = c * blockA + base * baseA * (1.0 - blockA);
  float alpha = blockA + baseA * (1.0 - blockA);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(color, alpha);
}
`;

let refresh = () => {};
export function update() { refresh(); }

export function init() {
  const container = document.querySelector('.intro-video-container');
  const video = container?.querySelector('video');
  if (!container || !video) return;

  // The front, each tick (before the layer draws).
  const state = { on: false, front: -1, soft: 0, ragged: 0, band: 0 };
  const travel = createChase(-1);
  gsap.ticker.add((tickTime, deltaMs) => {
    const soft = Math.max(0, Number(params.sweepSoft) || 0);
    const ragged = Math.max(0, Number(params.sweepRagged) || 0);
    const band = Math.max(0, Number(params.sweepBand) || 0);
    // Expand: each width's factor at the end of the sweep (see expand).
    const grow = Math.max(0, Number(params.expand) || 1);
    const endSoft = params.expandSoft === false ? 1 : grow;
    const endRagged = params.expandRagged === false ? 1 : grow;
    // Below the picture at 0 (nothing converted), past its top at 1 (all of her), with the widths
    // as they are at each end.
    const low = -(soft + band + ragged * 1.5);
    const high = 1 + soft * endSoft + ragged * endRagged * 1.5;
    const from = Number(params.sweepFrom) || 0;
    const to = Math.max(from + 0.001, Number(params.sweepTo) || 1);
    let ease = gsap.parseEase(params.sweepEase || 'none');
    if (typeof ease !== 'function') ease = (x) => x;
    let raw = (heroHold.progress - from) / (to - from);
    if (params.sweepRate === 'scroll distance') {
      // Scroll since the start marker, over the distance (see sweepRate).
      const scrolled = window.scrollY - heroHold.start - from * heroHold.length;
      raw = scrolled / (Math.max(0.01, Number(params.sweepDistance) || 0.01) * window.innerHeight);
    }
    const held = ease(Math.min(1, Math.max(0, raw)));
    // On the way up it scrubs back with the cover line (hero-video.js sweepReturnOn).
    const target = low + (high - low) * Math.min(held, heroReturn.returnProgress);
    // Travel toward that place (see sweepSpeed).
    const dt = Math.min(0.1, Math.max(0, (deltaMs || 0) / 1000));
    const front = travel.step(target, dt, {
      speed: Math.max(0, Number(params.sweepSpeed) || 0),
      catchUp: Math.max(0, Number(params.sweepCatchUp) || 0),
      accel: Math.max(0, Number(params.sweepAccel) || 0),
    });
    // The widths now, from the front's own progress (1 at its start, `expand` at its end).
    let expandEase = gsap.parseEase(params.expandEase || 'none');
    if (typeof expandEase !== 'function') expandEase = (x) => x;
    const widen = 1 + (grow - 1) * expandEase(Math.min(1, Math.max(0, (front - low) / (high - low))));
    const softNow = soft * (params.expandSoft === false ? 1 : widen);
    const raggedNow = ragged * (params.expandRagged === false ? 1 : widen);
    const bandNow = band * (params.expandBand === false ? 1 : widen);
    state.on = params.on === true && front > low + 0.001;
    state.front = front;
    state.soft = softNow;
    state.ragged = raggedNow;
    state.band = bandNow;
  });

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return;
  whenProgramsDone(gl, [startProgram(gl, vertexSource, fragmentSource)], ([program]) => {
    if (program) build({ container, video, canvas, gl, program, state });
  }, gsap.ticker);
}

function build({ container, video, canvas, gl, program, state }) {
  gl.useProgram(program);
  const uniform = Object.fromEntries(['uVideo', 'uRes', 'uCover', 'uStacked', 'uTime', 'uRatio', 'uFront', 'uBand',
    'uBlocks', 'uWave', 'uLook', 'uLook2', 'uEdge', 'uBlur'].map((name) => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(uniform.uVideo, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const videoTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, videoTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.layer = 'pixel-sweep';
  Object.assign(canvas.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '0',
  });
  // Under the ASCII sweep, above everything else on the picture but the grain.
  const sweepCanvas = container.querySelector(':scope > canvas[data-layer="ascii-sweep"]');
  if (sweepCanvas) sweepCanvas.before(canvas);
  else {
    const below = [...container.querySelectorAll(':scope > canvas:not([data-layer="grain"])')].pop();
    if (below) below.after(canvas);
    else container.prepend(canvas);
  }

  let visible = true;
  observeHero(container, (shown) => { visible = shown; });

  let dirty = true;
  let hasFrame = false;
  let shown = 0;
  const upload = () => {
    if (!dirty || shown <= 0 || video.readyState < 2 || video.seeking) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    dirty = false;
    hasFrame = true;
  };
  ['loadeddata', 'seeked'].forEach((type) => video.addEventListener(type, () => { dirty = true; upload(); }));

  let lost = false;
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); lost = true; canvas.style.opacity = '0'; });

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const draw = (time) => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height || !video.videoWidth) return;
    const ratio = heroPixelRatio(MAX_PIXEL_RATIO);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const stacked = video.currentSrc.includes(STACK_FILE);
    const paneW = stacked ? stackPane(video, 0).width : video.videoWidth;
    const paneH = stacked ? stackPane(video, 0).height : video.videoHeight;
    const { scale } = heroFit(canvas, paneW, paneH);
    const still = reducedMotion.matches;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uniform.uRes, w, h);
    gl.uniform2f(uniform.uCover, w / (paneW * scale), h / (paneH * scale));
    gl.uniform1f(uniform.uStacked, stacked ? 1 : 0);
    gl.uniform1f(uniform.uTime, still ? 0 : time);
    gl.uniform1f(uniform.uRatio, ratio);
    // The widths as expanded this tick (see expand).
    gl.uniform4f(uniform.uFront, state.front, Math.max(1e-4, clamp(state.soft, 0, 0.6)), clamp(state.ragged, 0, 0.9), 1);
    gl.uniform2f(uniform.uBand, clamp(state.band, 0, 1.5), clamp(params.bandGlow, 0, 4));
    gl.uniform4f(uniform.uBlocks, Math.max(1, Number(params.blockMin) || 6) * ratio, Math.round(clamp(params.blockLevels, 1, 7)),
      clamp(params.blockSplit, 0, 1), still ? 0 : Math.max(0, Number(params.blockRate) || 0));
    gl.uniform4f(uniform.uWave, clamp(params.frontBig, 0, 1), clamp(params.frontReach, 0.001, 1), clamp(params.waveAmount, 0, 1), clamp(params.waveLength, 0.01, 1));
    gl.uniform4f(uniform.uLook, Math.max(0, Number(params.blockGap) || 0) * ratio, clamp(params.blockOpacity, 0, 1),
      clamp(params.blockShade, 0, 1), Math.max(0, Number(params.blockContrast) || 1));
    gl.uniform4f(uniform.uLook2, clamp(params.blockSaturation, 0, 2), Math.max(0, Number(params.blockBrightness) || 0),
      clamp(params.depthMix, 0, 1), still ? 0 : Number(params.waveSpeed) || 0);
    gl.uniform4f(uniform.uEdge, clamp(params.edgeDrop, 0, 1), clamp(params.edgeReach, 0.002, 0.3),
      params.where === 'everywhere' ? 1 : 0, params.blurWhere === 'everywhere' ? 1 : 0);
    gl.uniform4f(uniform.uBlur, Math.max(0, Number(params.blurRadius) || 0) * ratio, clamp(params.blurAmount, 0, 1),
      Math.max(0, Number(params.blurBrightness) || 0), params.blurOn === false ? 0 : 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let time = 0;
  gsap.ticker.add((tickTime, deltaTime) => {
    time += Math.min(deltaTime / 1000, 0.1);
    const opacity = params.on === true && !lost && state.on ? clamp(params.opacity, 0, 1) : 0;
    if (opacity !== shown) { canvas.style.opacity = String(opacity); shown = opacity; }
    if (opacity <= 0 || !visible) return;
    upload();
    if (hasFrame) draw(time);
  });

  refresh = () => { canvas.style.mixBlendMode = params.blend; };
  refresh();
}
