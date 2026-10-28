/**
 * Hero noise
 * A film-grain layer over the hero video, drawn by a fragment shader in plain WebGL.
 * It sits inside .intro-video-container and blends with the video, so mid-gray
 * leaves the picture alone and only the grain shows. That unifies the video and
 * hides the pixelation where the playhead stops and turns around.
 *
 * Grain steps at `fps` and pauses while the hero is off screen. Under
 * prefers-reduced-motion a single still frame is drawn.
 * No-ops when the video container isn't on the page or WebGL is unavailable.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { gsap } from '../core/setup.js';

export const params = {
  strength: 0.1, // 0 to 1; how far grain pushes away from mid-gray
  size: 0.7, // css pixels per grain
  fps: 28, // how many times per second the pattern changes
  blend: 'overlay', // CSS mix-blend-mode of the grain canvas
};

const MAX_PIXEL_RATIO = 1.5;

const vertexSource = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision highp float;
  uniform float uStep;
  uniform float uStrength;
  uniform float uSize;

  // Hash without sine, stable across GPUs.
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 cell = floor(gl_FragCoord.xy / uSize);
    float n = hash(cell + vec2(uStep * 37.0, uStep * 17.0));
    float g = 0.5 + (n - 0.5) * uStrength;
    gl_FragColor = vec4(vec3(g), 1.0);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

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

  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) return;

  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  // One oversized triangle covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uStep = gl.getUniformLocation(program, 'uStep');
  const uStrength = gl.getUniformLocation(program, 'uStrength');
  const uSize = gl.getUniformLocation(program, 'uSize');

  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0 0 90px 0', // matches the video, which stops 90px short of the bottom
    width: '100%',
    height: 'calc(100% - 90px)',
    pointerEvents: 'none',
  });
  container.appendChild(canvas);

  let pixelRatio = 1;
  let step = 0;

  const draw = () => {
    canvas.style.mixBlendMode = params.blend;
    gl.uniform1f(uStep, step);
    gl.uniform1f(uStrength, params.strength);
    gl.uniform1f(uSize, params.size * pixelRatio);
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

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    let lastStep = -1;
    const tick = () => {
      if (!visible) return;
      const next = Math.floor(gsap.ticker.time * params.fps);
      if (next === lastStep) return;
      lastStep = next;
      step = next;
      draw();
    };

    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  });
}
