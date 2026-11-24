/**
 * Hero noise
 * A film-grain and interference layer over the hero video, drawn by a fragment shader in
 * plain WebGL. It sits inside .intro-video-container and blends with the video, so mid-gray
 * leaves the picture alone and only the grain shows. That unifies the video and hides the
 * pixelation where the playhead stops and turns around.
 *
 * On top of the grain, all off by default:
 *  - Color noise and contrast: from soft gray film grain to harsh RGB "snow".
 *  - Edge grain (vignette): grain heavier toward the corners than in the middle.
 *  - Scanlines: dark CRT lines, optionally scrolling.
 *  - Rolling band: a bright, noisy bar drifting down the screen, like VHS tracking.
 *  - Flicker: a random brightness dip or lift each time the grain changes.
 *  - Static bursts: brief moments where the grain jumps to full-screen snow.
 * The overlay never sees the picture, so these tint and texture it but cannot bend it.
 *
 * Each effect group (see RANGES) also has a second set of values for a span of the video:
 * while the playhead is between `<group>From` and `<group>To` (h:mm:ss:ff), the group's
 * `<key>In` values replace the global ones, crossfading over `<group>Fade` seconds on the
 * way in and out. `<group>RangeOn` switches the span on. It follows the playhead, so it
 * applies however the head gets there: the awaken, the idle drift, the cursor, the rewind.
 *
 * Grain steps at `fps`; scrolling lines, the band and bursts move every frame. Everything
 * pauses while the hero is off screen. Under prefers-reduced-motion a single still frame is
 * drawn (no scrolling, flicker or bursts).
 * No-ops when the video container isn't on the page or WebGL is unavailable.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { startProgram, whenProgramsDone } from '../core/gl-programs.js';
import { gsap, MOTION } from '../core/setup.js';
import { parseTimecode } from './hero-video.js';
import { STACK_FILE, STACK_COLS, STACK_ROWS } from './hero-glitch.js';

/* The effect groups that have a time-range set, and the values each one swaps. */
export const RANGES = {
  grain: ['strength', 'color', 'contrast', 'vignette'],
  scan: ['scan', 'scanSize', 'scanSpeed'],
  band: ['band', 'bandSpeed', 'bandHeight'],
  burst: ['flicker', 'burstRate', 'burstLength', 'burstStrength'],
};

export const params = {
  strength: 0.13, // 0 to 1; how far grain pushes away from mid-gray
  size: 0.7, // css pixels per grain
  fps: 30, // how many times per second the pattern changes
  blend: 'overlay', // CSS mix-blend-mode of the grain canvas
  color: 0, // 0 gray grain, 1 separate red, green and blue noise
  contrast: 1, // 1 soft; higher pushes grains toward black and white, like TV snow
  vignette: 0, // 0 even grain; 1 grain gathers at the edges and thins in the middle
  scan: 0, // 0 to 1; how dark the scanlines are
  scanSize: 3, // css pixels from one scanline to the next
  scanSpeed: -74, // css pixels per second the lines scroll down (negative scrolls up)
  band: 0, // 0 to 1; strength of the rolling band
  bandSpeed: -1, // screen heights per second the band travels down
  bandHeight: 0.01, // band height, as a share of the screen
  flicker: 0, // 0 to 1; random brightness change each time the grain changes
  burstRate: 0, // static bursts per second, on average; 0 switches them off
  burstLength: 0.12, // seconds each burst lasts
  burstStrength: 0.8, // 0 to 1; how close a burst comes to full-screen snow
  // Depth: the grain belongs to the scene, not a sheet over it. Its strength follows the depth
  // pane of the stacked file: depthNear on the nearest parts of her, depthFar on the farthest
  // and the backdrop, blending across depthFrom to depthTo (depth 0 far, 1 near). Her silhouette
  // counts as at least depthFloor deep, so the back of her helmet (where the depth range may
  // clip to 0) isn't taken for the backdrop. Scanlines, band and bursts stay screen effects.
  depthOn: true,
  depthNear: 0.25, // grain strength on the nearest parts, times Strength
  depthFar: 1, // on the farthest parts and the backdrop
  depthFrom: 0.05, // depth where the blend from far starts
  depthTo: 0.6, // depth where it reaches near
  depthFloor: 0.15, // the least depth inside her silhouette
  // Time-range values: used instead of the ones above while the playhead is in the span.
  grainRangeOn: false, grainFrom: '0:00:00:00', grainTo: '0:00:02:00', grainFade: 0.3,
  strengthIn: 0.12, colorIn: 0, contrastIn: 1, vignetteIn: 0,
  scanRangeOn: false, scanFrom: '0:00:00:00', scanTo: '0:00:02:00', scanFade: 0.3,
  scanIn: 0, scanSizeIn: 3, scanSpeedIn: 0,
  bandRangeOn: false, bandFrom: '0:00:00:00', bandTo: '0:00:02:00', bandFade: 0.3,
  bandIn: 0, bandSpeedIn: 0.12, bandHeightIn: 0.08,
  burstRangeOn: false, burstFrom: '0:00:00:00', burstTo: '0:00:02:00', burstFade: 0.3,
  flickerIn: 0, burstRateIn: 0, burstLengthIn: 0.12, burstStrengthIn: 0.8,
};

/* The group each range key belongs to. */
const GROUP_OF = Object.fromEntries(Object.entries(RANGES).flatMap(([group, keys]) => keys.map((key) => [key, group])));

const MAX_PIXEL_RATIO = 1.5;
const BURST_FADE = 0.1; // seconds a burst takes to fade out

const vertexSource = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  uniform vec2 uResolution;
  uniform float uStep;
  uniform float uStrength;
  uniform float uSize;
  uniform float uColor;
  uniform float uContrast;
  uniform float uVignette;
  uniform float uScan;
  uniform float uScanSize;
  uniform float uScanOffset;
  uniform float uBand;
  uniform float uBandY;
  uniform float uBandHeight;
  uniform float uShift;
  uniform float uBurst;
  uniform sampler2D uDepth; // left half the depth pane, right half the mattes pane (small copies)
  uniform vec2 uCover; // the share of the pane the canvas shows (as the hero canvas)
  uniform vec4 uDepthMap; // on, near, far, floor
  uniform vec2 uDepthRange; // from, to

  // Hash without sine, stable across GPUs.
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Noise in 0..1 to -1..1, pushed toward the ends as contrast rises.
  float shape(float n) {
    float d = n * 2.0 - 1.0;
    return sign(d) * pow(abs(d), 1.0 / uContrast);
  }

  void main() {
    vec2 px = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y); // y runs down
    vec2 uv = px / uResolution;
    vec2 seed = floor(px / uSize) + vec2(uStep * 37.0, uStep * 17.0);

    float gray = hash(seed);
    vec3 rgb = vec3(hash(seed + 11.3), hash(seed + 23.7), hash(seed + 41.9));
    vec3 n = mix(vec3(gray), rgb, uColor);
    vec3 d = vec3(shape(n.r), shape(n.g), shape(n.b));

    // Edge grain: 0 in the middle, 1 in the corners.
    float edge = clamp(length(uv - 0.5) * 1.414, 0.0, 1.0);
    float amount = uStrength * mix(1.0, edge * edge * 2.0, uVignette);

    // Depth: grain strength by how near this point is (uv runs top down, as the copy does).
    if (uDepthMap.x > 0.5) {
      vec2 p = clamp((uv - 0.5) * uCover + 0.5, 0.002, 0.998);
      float depth = texture2D(uDepth, vec2(p.x * 0.5, p.y)).g;
      float subject = texture2D(uDepth, vec2(0.5 + p.x * 0.5, p.y)).r;
      depth = mix(0.0, max(depth, uDepthMap.w), subject);
      amount *= mix(uDepthMap.z, uDepthMap.y, smoothstep(uDepthRange.x, max(uDepthRange.y, uDepthRange.x + 0.001), depth));
    }

    // Rolling band, wrapping from the bottom back to the top.
    float gap = abs(uv.y - uBandY);
    gap = min(gap, 1.0 - gap);
    float band = uBand * (1.0 - smoothstep(0.0, uBandHeight * 0.5, gap));
    amount += band * 0.6;

    // Static burst takes the grain toward full snow.
    amount = mix(amount, 1.0, uBurst);

    vec3 g = 0.5 + d * 0.5 * amount;
    g += band * 0.12 + uShift;

    // Scanlines: dark lines between lighter rows.
    float line = 0.5 + 0.5 * cos(6.2831853 * (px.y - uScanOffset) / uScanSize);
    g -= uScan * 0.5 * line;

    gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
  }
`;

let redraw = () => {};

/* Re-applies `params` to the canvas and redraws the current frame. */
export function update() {
  redraw();
}

export function init() {
  const container = document.querySelector('.intro-video-container');
  if (!container) return;

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;

  // The program compiles in the background (core/gl-programs.js); the grain starts once it's done.
  whenProgramsDone(gl, [startProgram(gl, vertexSource, fragmentSource, null)], ([program]) => {
    if (program) build({ container, canvas, gl, program });
  }, gsap.ticker);
}

function build({ container, canvas, gl, program }) {
  gl.useProgram(program);

  // One oversized triangle covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = {};
  ['uResolution', 'uStep', 'uStrength', 'uSize', 'uColor', 'uContrast', 'uVignette', 'uScan', 'uScanSize',
    'uScanOffset', 'uBand', 'uBandY', 'uBandHeight', 'uShift', 'uBurst', 'uDepth', 'uCover', 'uDepthMap', 'uDepthRange'].forEach((name) => {
    uniform[name] = gl.getUniformLocation(program, name);
  });

  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0 0 90px 0', // matches the video, which stops 90px short of the bottom
    width: '100%',
    height: 'calc(100% - 90px)',
    pointerEvents: 'none',
  });
  canvas.dataset.layer = 'grain'; // the ASCII layer goes in under it
  container.appendChild(canvas);

  const video = document.querySelector('#myVideo');
  let pixelRatio = 1;

  // Depth: small copies of the stacked file's depth and mattes panes, side by side, made in a 2D
  // canvas each time the video shows a new frame and uploaded to texture unit 0.
  const COPY_W = 400;
  const COPY_H = 180;
  const copy = document.createElement('canvas');
  copy.width = COPY_W * 2;
  copy.height = COPY_H;
  const copyContext = copy.getContext('2d');
  const depthTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, depthTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.uniform1i(uniform.uDepth, 0);
  let copiedTime = -1;
  let hasDepth = false;
  const stacked = () => video && video.currentSrc.includes(STACK_FILE);
  const copyDepth = () => {
    if (!stacked() || video.readyState < 2 || video.seeking || video.currentTime === copiedTime) return;
    const paneW = video.videoWidth / STACK_COLS;
    const paneH = video.videoHeight / STACK_ROWS;
    // Pane 2 (depth) is the second row's first column; pane 1 (mattes) the first row's second.
    copyContext.drawImage(video, 0, paneH, paneW, paneH, 0, 0, COPY_W, COPY_H);
    copyContext.drawImage(video, paneW, 0, paneW, paneH, COPY_W, 0, COPY_W, COPY_H);
    gl.bindTexture(gl.TEXTURE_2D, depthTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, copy);
    copiedTime = video.currentTime;
    hasDepth = true;
  };
  if (video) video.addEventListener('seeked', () => { copiedTime = -1; });
  // The share of a pane the canvas shows, as the hero canvas covers it.
  const coverOf = () => {
    if (!video || !video.videoWidth || !canvas.width) return [1, 1];
    const paneW = video.videoWidth / STACK_COLS;
    const paneH = video.videoHeight / STACK_ROWS;
    const scale = Math.max(canvas.width / paneW, canvas.height / paneH);
    return [canvas.width / (paneW * scale), canvas.height / (paneH * scale)];
  };

  // What changes over time; the motion branch below moves these, a still frame keeps them at rest.
  // `scanPos` (css px) and `bandPos` (screens) add up speed over time, so a change of speed
  // never makes the lines or the band jump.
  const live = { step: 0, scanPos: 0, bandPos: 0, shift: 0, burst: 0 };

  // How far each group has crossfaded into its time-range values: 0 global, 1 range.
  const mix = Object.fromEntries(Object.keys(RANGES).map((group) => [group, 0]));

  // The value in effect: global, range, or a blend while crossfading.
  const value = (key) => {
    const group = GROUP_OF[key];
    const m = group ? mix[group] : 0;
    return m ? params[key] + (params[`${key}In`] - params[key]) * m : params[key];
  };

  // Whether the playhead is inside a group's span (either way round).
  const inRange = (group) => {
    if (!params[`${group}RangeOn`] || !video) return false;
    const from = parseTimecode(params[`${group}From`]);
    const to = parseTimecode(params[`${group}To`]);
    if (from === null || to === null) return false;
    const time = video.currentTime;
    return time >= Math.min(from, to) && time <= Math.max(from, to);
  };

  const draw = () => {
    const scanSize = Math.max(value('scanSize'), 1) * pixelRatio;
    const scanOffset = ((live.scanPos * pixelRatio) % scanSize + scanSize) % scanSize;

    canvas.style.mixBlendMode = params.blend;
    gl.uniform2f(uniform.uResolution, canvas.width, canvas.height);
    gl.uniform1f(uniform.uStep, live.step);
    gl.uniform1f(uniform.uStrength, value('strength'));
    gl.uniform1f(uniform.uSize, params.size * pixelRatio);
    gl.uniform1f(uniform.uColor, value('color'));
    gl.uniform1f(uniform.uContrast, Math.max(value('contrast'), 0.1));
    gl.uniform1f(uniform.uVignette, value('vignette'));
    gl.uniform1f(uniform.uScan, value('scan'));
    gl.uniform1f(uniform.uScanSize, scanSize);
    gl.uniform1f(uniform.uScanOffset, scanOffset);
    gl.uniform1f(uniform.uBand, value('band'));
    gl.uniform1f(uniform.uBandY, ((live.bandPos % 1) + 1) % 1);
    gl.uniform1f(uniform.uBandHeight, Math.max(value('bandHeight'), 0.01));
    gl.uniform1f(uniform.uShift, live.shift);
    gl.uniform1f(uniform.uBurst, live.burst);
    if (params.depthOn === true) copyDepth();
    const depthOn = params.depthOn === true && hasDepth && stacked();
    gl.uniform2fv(uniform.uCover, coverOf());
    gl.uniform4f(uniform.uDepthMap, depthOn ? 1 : 0, Number(params.depthNear) || 0, Number(params.depthFar) || 0, Number(params.depthFloor) || 0);
    gl.uniform2f(uniform.uDepthRange, Number(params.depthFrom) || 0, Number(params.depthTo) || 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, depthTexture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  redraw = draw;

  const resize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw();
  };

  new ResizeObserver(resize).observe(container);
  resize();

  let visible = true;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  }).observe(container);

  const mm = gsap.matchMedia();

  mm.add(MOTION.allow, () => {
    let lastStep = -1;
    let burstStart = -Infinity;
    let nextBurst = null; // ticker time of the next burst; null while bursts are off

    // Bursts arrive at random, on average `burstRate` times a second.
    const scheduleBurst = (now) => {
      const rate = value('burstRate');
      nextBurst = rate > 0 ? now + gsap.utils.random(0.3, 1.7) / rate : null;
    };

    const burstAt = (now) => {
      const since = now - burstStart;
      const length = Math.max(value('burstLength'), 0.02);
      const strength = value('burstStrength');
      if (since < 0) return 0;
      if (since <= length) return strength;
      return strength * Math.max(1 - (since - length) / BURST_FADE, 0);
    };

    const tick = (time, deltaTime) => {
      if (!visible) return;
      const now = gsap.ticker.time;
      const dt = Math.min(deltaTime / 1000, 0.1);

      // Crossfade each group toward its range values while the playhead is in its span.
      let fading = false;
      Object.keys(RANGES).forEach((group) => {
        const goal = inRange(group) ? 1 : 0;
        if (mix[group] === goal) return;
        const fade = params[`${group}Fade`];
        const change = fade > 0 ? dt / fade : 1;
        mix[group] = goal > mix[group] ? Math.min(mix[group] + change, 1) : Math.max(mix[group] - change, 0);
        fading = true;
      });

      if (value('burstRate') <= 0) nextBurst = null;
      else if (nextBurst === null) scheduleBurst(now);
      else if (now >= nextBurst) {
        burstStart = now;
        scheduleBurst(now);
      }

      const step = Math.floor(now * params.fps);
      const stepped = step !== lastStep;
      if (stepped) {
        lastStep = step;
        live.step = step;
        live.shift = (Math.random() - 0.5) * value('flicker') * 0.3;
      }

      const scanSpeed = value('scanSpeed');
      const bandSpeed = value('bandSpeed');
      live.scanPos += scanSpeed * dt;
      live.bandPos += bandSpeed * dt;

      const burst = burstAt(now);
      const moving = fading || (value('scan') > 0 && scanSpeed !== 0) || value('band') > 0 || burst > 0 || burst !== live.burst;
      if (!stepped && !moving) return;

      live.burst = burst;
      draw();
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      Object.keys(mix).forEach((group) => { mix[group] = 0; });
      Object.assign(live, { scanPos: 0, bandPos: 0, shift: 0, burst: 0 });
      draw();
    };
  });
}
