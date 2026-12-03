/**
 * Liquid cursor
 * Two styles: 'pixels' (the trail cut into flat square cells whose sizes nest like a quadtree,
 * bigger where the flow is fast, split at random), and 'smoke' (the original look, below).
 * A clear liquid, like rainbow smoke, that the cursor stirs, after the effect on lusion.co (written fresh):
 * a small fluid simulation on the GPU (velocity, swirl, pressure, and a "film" the cursor lays
 * down and the flow carries), drawn over the whole page as a translucent film. Its thickness
 * and slope shade it: a milky body, iridescent thin-film colors that shift with thickness and
 * gather along its edges, a highlight on its slopes and a little shade. It is an overlay, so it
 * cannot bend the page under it; bending the hero video through it would be a later step.
 *
 * One fixed canvas over the page (under the preloader, the cursor and the tuning panels). Fine
 * pointers only, off under reduced motion, and the simulation stops once the film has faded.
 * Needs WebGL 2 and half float render targets; without them nothing is drawn.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { site } from '../core/site.js';
import { heroPixelRatio, onRenderScale } from '../core/render-scale.js';
import { startProgram, whenProgramsDone } from '../core/gl-programs.js';

export const FLUID_STYLES = ['pixels', 'smoke'];
/* How the cursor disturbs the fluid: a wake (swirls shed to alternate sides behind it, a slight
   drag along) or a push (the fluid shoved forward with the cursor's momentum). */
export const FLUID_MOTIONS = ['wake', 'push'];
/* What sets the pixels' size: the wake's turbulence (how hard the flow curls) or its speed. */
export const FLUID_PIXEL_DRIVES = ['turbulence', 'speed'];
/* What of the trail shows: the trail itself, or nothing (it is only a mask for the hero's color
   reveal, hero-glitch.js), or both. */
export const FLUID_SHOWS = ['mask only', 'trail', 'both'];
export const FLUID_BLENDS = ['normal', 'screen', 'lighten', 'plus-lighter', 'color-dodge', 'overlay', 'soft-light', 'hard-light',
  'multiply', 'darken', 'color-burn', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

export const params = {
  on: false,
  // Simulation
  simSize: 128, // velocity grid, cells along the screen's short side
  dyeSize: 512, // film grid, cells along the short side
  radius: 2.5, // brush radius, % of the screen's short side
  force: 0.6, // how hard the cursor pushes the liquid, times its speed
  amount: 3.55, // film laid down per stroke
  swirl: 4, // vorticity: how much the flow curls into eddies
  flowFade: 1.6, // how quickly the motion dies away (per second)
  filmFade: 1.4, // how quickly the film thins away (per second)
  pressure: 0.8, // pressure kept between frames
  pressureSteps: 20, // solver iterations: more is more liquid, costs more
  // Look
  opacity: 0.55, // the film's overall opacity
  body: 0.12, // how milky the film is where it is thick (low: a clear liquid)
  tint: '#ffffff', // the body's colour
  prism: 1, // iridescent colour strength
  prismScale: 1.4, // how fast the colours cycle with thickness
  prismShift: 0.1, // where in the cycle they start (0 to 1)
  edges: 0.35, // 0: colours everywhere (rainbow smoke); 1: only along the film's edges and slopes
  slope: 2.5, // how steep the surface reads (for the edges, highlight and shade)
  shine: 0.6, // highlight on the slopes
  shade: 0.12, // shade on the slopes facing away from the light
  blend: 'normal', // one of FLUID_BLENDS, the canvas's mix-blend-mode over the page
  show: 'mask only', // one of FLUID_SHOWS
  // Motion
  motion: 'wake', // one of FLUID_MOTIONS
  wakeShed: 8.8, // swirls shed per 100 css px travelled (alternating sides)
  wakeSpread: 1, // how hard the swirls push sideways, times Push
  wakeOffset: 0.45, // how far to the side each swirl starts, times the brush radius
  breakUp: 0, // drifting noise in the flow that distorts the swirls (0 off)
  breakUpScale: 6, // its size: higher is finer, choppier
  wakeDrag: 0.25, // the fluid dragged along behind, times Push (never ahead of the cursor)
  // Pixels style
  pixelDrive: 'turbulence', // one of FLUID_PIXEL_DRIVES
  pixelReverse: true, // reversed: fine at the cursor, bigger blocks back in the settling wake
  style: 'pixels', // one of FLUID_STYLES
  pixelCell: 6, // the smallest cell, css px
  pixelLevels: 4, // cell sizes: the smallest doubled this many times minus one (4: 6, 12, 24, 48 px)
  pixelSpeed: 1, // how strongly speed makes cells bigger
  pixelRandom: 0.6, // how much chance decides each split (0 speed alone)
  pixelGap: 1, // css px left between cells
  pixelThreshold: 0.05, // film below this leaves a cell empty
  pixelFlicker: 0, // cells re-pick their size this many times a second (0 steady)
};

let refresh = () => {};

/* Re-applies `params`. */
export function update() {
  refresh();
}

const vertexSource = `#version 300 es
  in vec2 aPos;
  uniform vec2 uTexel;
  out vec2 vUv, vL, vR, vT, vB;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    vL = vUv - vec2(uTexel.x, 0.0);
    vR = vUv + vec2(uTexel.x, 0.0);
    vT = vUv + vec2(0.0, uTexel.y);
    vB = vUv - vec2(0.0, uTexel.y);
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const head = `#version 300 es
  precision highp float;
  precision highp sampler2D;
  in vec2 vUv, vL, vR, vT, vB;
  out vec4 outColor;
`;

// Adds a soft round dab: velocity (xy) or film (x) around the point.
const splatSource = `${head}
  uniform sampler2D uTarget;
  uniform float uAspect;
  uniform vec2 uPoint;
  uniform vec3 uValue;
  uniform float uRadius;
  void main() {
    vec2 p = vUv - uPoint;
    p.x *= uAspect;
    vec3 dab = exp(-dot(p, p) / uRadius) * uValue;
    outColor = vec4(texture(uTarget, vUv).xyz + dab, 1.0);
  }
`;

// Carries a field along the velocity (semi-Lagrangian), fading it.
const advectSource = `${head}
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 uVelTexel;
  uniform float uDt;
  uniform float uFade;
  void main() {
    vec2 from = vUv - uDt * texture(uVelocity, vUv).xy * uVelTexel;
    outColor = texture(uSource, from) / (1.0 + uFade * uDt);
  }
`;

const curlSource = `${head}
  uniform sampler2D uVelocity;
  void main() {
    float L = texture(uVelocity, vL).y;
    float R = texture(uVelocity, vR).y;
    float T = texture(uVelocity, vT).x;
    float B = texture(uVelocity, vB).x;
    outColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
  }
`;

// Pushes the flow around its eddies, so it curls instead of smearing.
const vorticitySource = `${head}
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float uSwirl;
  uniform float uDt;
  uniform vec3 uNoise; // break up: strength, scale, time
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float h00 = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float h10 = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float h01 = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float h11 = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }
  void main() {
    float L = texture(uCurl, vL).x;
    float R = texture(uCurl, vR).x;
    float T = texture(uCurl, vT).x;
    float B = texture(uCurl, vB).x;
    float C = texture(uCurl, vUv).x;
    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
    force /= length(force) + 0.0001;
    force *= uSwirl * C;
    force.y *= -1.0;
    vec2 velocity = texture(uVelocity, vUv).xy + force * uDt;
    // Break up: a drifting noise force, scaled by how much the flow is already moving there,
    // so it distorts the swirls instead of stirring still air.
    if (uNoise.x > 0.0) {
      vec2 q = vUv * uNoise.y + vec2(uNoise.z * 0.13, -uNoise.z * 0.09);
      vec2 gust = vec2(vnoise(q) - 0.5, vnoise(q + 17.3) - 0.5) * 2.0;
      velocity += gust * uNoise.x * min(length(velocity), 400.0) * uDt * 6.0;
    }
    outColor = vec4(clamp(velocity, -1000.0, 1000.0), 0.0, 1.0);
  }
`;

const divergenceSource = `${head}
  uniform sampler2D uVelocity;
  void main() {
    vec2 C = texture(uVelocity, vUv).xy;
    float L = vL.x < 0.0 ? -C.x : texture(uVelocity, vL).x;
    float R = vR.x > 1.0 ? -C.x : texture(uVelocity, vR).x;
    float T = vT.y > 1.0 ? -C.y : texture(uVelocity, vT).y;
    float B = vB.y < 0.0 ? -C.y : texture(uVelocity, vB).y;
    outColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
  }
`;

const scaleSource = `${head}
  uniform sampler2D uSource;
  uniform float uValue;
  void main() { outColor = uValue * texture(uSource, vUv); }
`;

const pressureSource = `${head}
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  void main() {
    float L = texture(uPressure, vL).x;
    float R = texture(uPressure, vR).x;
    float T = texture(uPressure, vT).x;
    float B = texture(uPressure, vB).x;
    float div = texture(uDivergence, vUv).x;
    outColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
  }
`;

const gradientSource = `${head}
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  void main() {
    float L = texture(uPressure, vL).x;
    float R = texture(uPressure, vR).x;
    float T = texture(uPressure, vT).x;
    float B = texture(uPressure, vB).x;
    vec2 velocity = texture(uVelocity, vUv).xy - vec2(R - L, T - B);
    outColor = vec4(velocity, 0.0, 1.0);
  }
`;

// The film as glass: thickness gives the body and the colour cycle, its slope the edges,
// highlight and shade. Premultiplied alpha.
const displaySource = `${head}
  uniform sampler2D uFilm;
  uniform float uOpacity;
  uniform float uBody;
  uniform vec3 uTint;
  uniform float uPrism;
  uniform float uPrismScale;
  uniform float uPrismShift;
  uniform float uEdges;
  uniform float uSlope;
  uniform float uShine;
  uniform float uShade;
  uniform vec2 uTexel;
  float thickness(float d) { return 1.0 - exp(-max(d, 0.0) * 2.5); }
  void main() {
    // Thickness saturates (0 to 1), so piled-up film reads as one deep pool, not many bands.
    float thick = thickness(texture(uFilm, vUv).x);
    float L = thickness(texture(uFilm, vL).x);
    float R = thickness(texture(uFilm, vR).x);
    float T = thickness(texture(uFilm, vT).x);
    float B = thickness(texture(uFilm, vB).x);
    // Slope per screen fraction, so the look doesn't change with the film's detail.
    vec2 grad = vec2(R - L, T - B) * uSlope * 0.5 / (uTexel * 512.0);
    vec3 n = normalize(vec3(-grad, 1.0));
    float steep = clamp(length(grad), 0.0, 1.0);

    // Thin-film colours: a cosine palette whose phase follows the thickness and the slope.
    float phase = thick * uPrismScale + uPrismShift + dot(n.xy, vec2(0.8, 0.5)) * 0.35;
    vec3 iris = 0.5 + 0.5 * cos(6.2831853 * (phase + vec3(0.0, 0.33, 0.67)));
    iris = mix(vec3(1.0), iris, 0.55); // pastel, as on a soap film
    float colorWeight = uPrism * mix(1.0, smoothstep(0.0, 0.6, steep), uEdges);
    vec3 color = mix(uTint, iris, clamp(colorWeight, 0.0, 1.0));

    vec3 light = normalize(vec3(-0.45, 0.6, 1.0));
    float lit = dot(n, light);
    color *= 1.0 - uShade * clamp(1.0 - lit, 0.0, 1.0) * 2.0;
    float spec = pow(max(dot(reflect(-light, n), vec3(0.0, 0.0, 1.0)), 0.0), 18.0) * uShine;
    color += spec;

    // Clear liquid: the body is faint (uBody); what shows is the colour running through the
    // smoke, stronger along its slopes, and the highlight.
    float alpha = uOpacity * clamp(thick * (uBody + colorWeight * 0.45) + steep * colorWeight * 0.4 + spec * 0.5, 0.0, 1.0);
    outColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
  }
`;

// Pixels: the trail as flat square cells. From the largest size down, a cell is kept when the
// flow's speed at its centre (with a random nudge per cell) is enough for its size; otherwise it
// splits into four. Each cell shows the film at its centre, colored like the smoke.
const pixelSource = `${head}
  uniform sampler2D uFilm;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float uDrive; // 0 turbulence (curl), 1 speed
  uniform float uReverse; // 1: calm parts get the big cells
  uniform vec2 uRes;
  uniform float uCell;
  uniform float uLevels;
  uniform float uSpeed;
  uniform float uRandom;
  uniform float uGap;
  uniform float uThreshold;
  uniform float uSeed;
  uniform float uOpacity;
  uniform vec3 uTint;
  uniform float uPrism;
  uniform float uPrismScale;
  uniform float uPrismShift;
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  void main() {
    vec2 frag = gl_FragCoord.xy;
    float size = uCell;
    vec2 cell = floor(frag / uCell);
    for (int i = 3; i >= 0; i--) {
      if (float(i) > uLevels - 1.0) continue;
      float L = uCell * exp2(float(i));
      vec2 c = floor(frag / L);
      vec2 at = (c + 0.5) * L / uRes;
      float speed = uDrive > 0.5 ? length(texture(uVelocity, at).xy) * uSpeed / 40.0
        : abs(texture(uCurl, at).x) * uSpeed / 6.0;
      if (uReverse > 0.5) speed = max(uLevels - 1.0 - speed, 0.0);
      float nudge = (hash(c * 1.31 + L * 0.37 + uSeed) - 0.5) * 2.0 * uRandom * 1.5;
      if (i == 0 || speed + nudge >= float(i)) {
        size = L;
        cell = c;
        break;
      }
    }
    vec2 inCell = frag - cell * size;
    if (inCell.x < uGap || inCell.y < uGap) { outColor = vec4(0.0); return; }
    float film = 1.0 - exp(-max(texture(uFilm, (cell + 0.5) * size / uRes).x, 0.0) * 2.5);
    if (film < uThreshold) { outColor = vec4(0.0); return; }
    float phase = film * uPrismScale + uPrismShift + hash(cell + size) * 0.15;
    vec3 iris = 0.5 + 0.5 * cos(6.2831853 * (phase + vec3(0.0, 0.33, 0.67)));
    vec3 color = mix(uTint, mix(vec3(1.0), iris, 0.7), clamp(uPrism, 0.0, 1.0));
    float alpha = uOpacity * clamp((film - uThreshold) / max(1.0 - uThreshold, 0.01) * 1.4, 0.0, 1.0);
    outColor = vec4(color * alpha, alpha);
  }
`;

// #rrggbb or #rrggbbaa (the panel adds the alpha when under 1); hexAlpha reads the alpha.
const hex = (value) => {
  const n = parseInt(String(value).replace('#', '').slice(0, 6), 16) || 0;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const hexAlpha = (value) => {
  const text = String(value).replace('#', '');
  return text.length === 8 ? (parseInt(text.slice(6), 16) || 0) / 255 : 1;
};

/* The trail's canvas and whether it is drawing, for the hero's color reveal (null until init). */
export const trail = { canvas: null, live: () => false };

export function init() {
  if (reducedMotion) return;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  if (!fine.matches) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'fluid-cursor';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '90', pointerEvents: 'none',
  });
  // preserveDrawingBuffer: the hero copies this canvas as its color reveal mask after it draws.
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return;
  document.body.appendChild(canvas);

  const sources = { splat: splatSource, advect: advectSource, curl: curlSource, vorticity: vorticitySource,
    divergence: divergenceSource, scale: scaleSource, pressure: pressureSource, gradient: gradientSource, display: displaySource,
    pixels: pixelSource };
  const names = Object.keys(sources);
  const started = names.map((name) => startProgram(gl, vertexSource, sources[name]));
  whenProgramsDone(gl, started, (linked) => {
    if (linked.every(Boolean)) build(canvas, gl, Object.fromEntries(names.map((name, i) => [name, linked[i]])));
  }, gsap.ticker);
}

function build(canvas, gl, programs) {
  // Uniform locations per program, looked up once.
  const locations = new Map();
  const use = (name) => {
    const program = programs[name];
    gl.useProgram(program);
    if (!locations.has(program)) locations.set(program, new Map());
    const known = locations.get(program);
    return (uniform) => {
      if (!known.has(uniform)) known.set(uniform, gl.getUniformLocation(program, uniform));
      return known.get(uniform);
    };
  };

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.BLEND);

  // Render targets: half float, linear, clamped. Pairs ping-pong.
  const target = (width, height) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, buffer, width, height, texel: [1 / width, 1 / height] };
  };
  const pair = (width, height) => {
    const p = { read: target(width, height), write: target(width, height) };
    p.swap = () => { [p.read, p.write] = [p.write, p.read]; };
    return p;
  };
  const free = (t) => { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.buffer); };

  let sim = null;
  let simKey = '';
  const gridSize = (short) => {
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const k = short / Math.max(1, Math.min(w, h));
    return [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))];
  };
  const allocate = () => {
    const [sw, sh] = gridSize(Math.max(16, Math.round(params.simSize)));
    const [dw, dh] = gridSize(Math.max(32, Math.round(params.dyeSize)));
    const key = `${sw}x${sh}|${dw}x${dh}`;
    if (key === simKey) return;
    if (sim) {
      [sim.velocity, sim.film, sim.pressure].forEach((p) => { free(p.read); free(p.write); });
      [sim.curl, sim.divergence].forEach(free);
    }
    simKey = key;
    sim = {
      velocity: pair(sw, sh), film: pair(dw, dh), pressure: pair(sw, sh),
      curl: target(sw, sh), divergence: target(sw, sh),
    };
  };

  const pixelRatio = () => heroPixelRatio(2);
  const resize = () => {
    const width = Math.round(window.innerWidth * pixelRatio());
    const height = Math.round(window.innerHeight * pixelRatio());
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    simKey = ''; // new proportions: a fresh simulation
    allocate();
  };
  window.addEventListener('resize', resize);
  onRenderScale(resize);
  resize();

  // One pass: bind inputs, draw into the target (or the screen).
  const blit = (out) => {
    if (out) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.buffer);
      gl.viewport(0, 0, out.width, out.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const bind = (at, uniform, texture, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture.texture ?? texture);
    gl.uniform1i(at(uniform), unit);
  };

  const splat = (x, y, dx, dy, film) => {
    const aspect = canvas.width / canvas.height;
    // The radius is a share of the short side, squared for the gaussian.
    const r = (Math.max(params.radius, 0.1) / 100) * (aspect > 1 ? 1 : 1 / aspect);
    const radius = r * r * (aspect > 1 ? aspect : 1);
    let at = use('splat');
    gl.uniform2fv(at('uTexel'), sim.velocity.read.texel);
    gl.uniform1f(at('uAspect'), aspect);
    gl.uniform2f(at('uPoint'), x, y);
    gl.uniform1f(at('uRadius'), radius);
    gl.uniform3f(at('uValue'), dx, dy, 0);
    bind(at, 'uTarget', sim.velocity.read, 0);
    blit(sim.velocity.write);
    sim.velocity.swap();

    at = use('splat');
    gl.uniform2fv(at('uTexel'), sim.film.read.texel);
    gl.uniform3f(at('uValue'), film, 0, 0);
    bind(at, 'uTarget', sim.film.read, 0);
    blit(sim.film.write);
    sim.film.swap();
  };

  const step = (dt) => {
    const vel = sim.velocity;
    let at = use('curl');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    bind(at, 'uVelocity', vel.read, 0);
    blit(sim.curl);

    at = use('vorticity');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    gl.uniform1f(at('uSwirl'), Math.max(params.swirl, 0));
    gl.uniform3f(at('uNoise'), Math.max(0, Number(params.breakUp) || 0), Math.max(0.5, Number(params.breakUpScale) || 6), performance.now() / 1000);
    gl.uniform1f(at('uDt'), dt);
    bind(at, 'uVelocity', vel.read, 0);
    bind(at, 'uCurl', sim.curl, 1);
    blit(vel.write);
    vel.swap();

    at = use('divergence');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    bind(at, 'uVelocity', vel.read, 0);
    blit(sim.divergence);

    at = use('scale');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    gl.uniform1f(at('uValue'), Math.min(Math.max(params.pressure, 0), 1));
    bind(at, 'uSource', sim.pressure.read, 0);
    blit(sim.pressure.write);
    sim.pressure.swap();

    at = use('pressure');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    bind(at, 'uDivergence', sim.divergence, 1);
    const steps = Math.max(1, Math.min(60, Math.round(params.pressureSteps)));
    for (let i = 0; i < steps; i += 1) {
      bind(at, 'uPressure', sim.pressure.read, 0);
      blit(sim.pressure.write);
      sim.pressure.swap();
    }

    at = use('gradient');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    bind(at, 'uPressure', sim.pressure.read, 0);
    bind(at, 'uVelocity', vel.read, 1);
    blit(vel.write);
    vel.swap();

    at = use('advect');
    gl.uniform2fv(at('uTexel'), vel.read.texel);
    gl.uniform2fv(at('uVelTexel'), vel.read.texel);
    gl.uniform1f(at('uDt'), dt);
    gl.uniform1f(at('uFade'), Math.max(params.flowFade, 0));
    bind(at, 'uVelocity', vel.read, 0);
    bind(at, 'uSource', vel.read, 1);
    blit(vel.write);
    vel.swap();

    gl.uniform2fv(at('uTexel'), sim.film.read.texel);
    gl.uniform1f(at('uFade'), Math.max(params.filmFade, 0));
    bind(at, 'uVelocity', vel.read, 0);
    bind(at, 'uSource', sim.film.read, 1);
    blit(sim.film.write);
    sim.film.swap();
  };

  const displayPixels = (time) => {
    const at = use('pixels');
    const ratio = canvas.width / Math.max(1, window.innerWidth);
    gl.uniform2fv(at('uTexel'), sim.film.read.texel);
    gl.uniform2f(at('uRes'), canvas.width, canvas.height);
    gl.uniform1f(at('uCell'), Math.max(1, (Number(params.pixelCell) || 6) * ratio));
    gl.uniform1f(at('uLevels'), Math.min(4, Math.max(1, Math.round(Number(params.pixelLevels) || 4))));
    gl.uniform1f(at('uSpeed'), Math.max(0, Number(params.pixelSpeed) || 0));
    gl.uniform1f(at('uRandom'), Math.max(0, Number(params.pixelRandom) || 0));
    gl.uniform1f(at('uGap'), Math.max(0, Number(params.pixelGap) || 0) * ratio);
    gl.uniform1f(at('uThreshold'), Math.min(0.95, Math.max(0, Number(params.pixelThreshold) || 0)));
    const flicker = Math.max(0, Number(params.pixelFlicker) || 0);
    gl.uniform1f(at('uSeed'), flicker > 0 ? (Math.floor(time * flicker) * 7.31) % 997 : 0);
    gl.uniform1f(at('uOpacity'), Math.max(params.opacity, 0) * hexAlpha(params.tint));
    gl.uniform3fv(at('uTint'), hex(params.tint));
    gl.uniform1f(at('uPrism'), Math.max(params.prism, 0));
    gl.uniform1f(at('uPrismScale'), params.prismScale);
    gl.uniform1f(at('uPrismShift'), params.prismShift);
    bind(at, 'uFilm', sim.film.read, 0);
    bind(at, 'uVelocity', sim.velocity.read, 1);
    bind(at, 'uCurl', sim.curl, 2);
    gl.uniform1f(at('uDrive'), params.pixelDrive === 'speed' ? 1 : 0);
    gl.uniform1f(at('uReverse'), params.pixelReverse === false ? 0 : 1);
    blit(null);
  };

  const display = () => {
    const at = use('display');
    gl.uniform2fv(at('uTexel'), sim.film.read.texel);
    gl.uniform1f(at('uOpacity'), Math.max(params.opacity, 0) * hexAlpha(params.tint));
    gl.uniform1f(at('uBody'), Math.max(params.body, 0));
    gl.uniform3fv(at('uTint'), hex(params.tint));
    gl.uniform1f(at('uPrism'), Math.max(params.prism, 0));
    gl.uniform1f(at('uPrismScale'), params.prismScale);
    gl.uniform1f(at('uPrismShift'), params.prismShift);
    gl.uniform1f(at('uEdges'), Math.min(Math.max(params.edges, 0), 1));
    gl.uniform1f(at('uSlope'), Math.max(params.slope, 0));
    gl.uniform1f(at('uShine'), Math.max(params.shine, 0));
    gl.uniform1f(at('uShade'), Math.max(params.shade, 0));
    bind(at, 'uFilm', sim.film.read, 0);
    blit(null);
  };

  // The pointer, in canvas uv (0 to 1, y up). Over the tuning panels (data-hero-ignore) it lays
  // nothing down, so working them leaves the page alone.
  let pointer = null;
  let wakeTravel = 0; // css px the cursor has travelled, for the wake's alternating sides
  let last = null;
  let lastInput = -Infinity;
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const ignored = site.paused || (event.target instanceof Element && event.target.closest('[data-hero-ignore]'));
    pointer = ignored ? null : { x: event.clientX / window.innerWidth, y: 1 - event.clientY / window.innerHeight };
    if (!pointer) last = null;
  }, { passive: true });
  document.addEventListener('mouseout', (event) => { if (!event.relatedTarget) { pointer = null; last = null; } });

  let running = false;
  trail.canvas = canvas;
  trail.live = () => running && params.on !== false;
  let cleared = true;
  const IDLE_STOP = 6; // seconds after the last stroke the simulation keeps running

  gsap.ticker.add((time, deltaTime) => {
    if (params.on === false) {
      if (!cleared) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        cleared = true;
      }
      return;
    }
    allocate();
    const dt = Math.min(Math.max(deltaTime / 1000, 0.001), 1 / 30);

    // Strokes: dabs along the way the pointer moved this frame, spaced by the brush size.
    if (pointer && last && (pointer.x !== last.x || pointer.y !== last.y)) {
      const aspect = canvas.width / canvas.height;
      const dx = pointer.x - last.x;
      const dy = pointer.y - last.y;
      const short = Math.min(window.innerWidth, window.innerHeight);
      const pixels = Math.hypot(dx * window.innerWidth, dy * window.innerHeight);
      const spacing = Math.max(1, (params.radius / 100) * short * 0.5);
      const count = Math.max(1, Math.min(10, Math.ceil(pixels / spacing)));
      const force = 6000 * Math.max(params.force, 0);
      const film = Math.max(params.amount, 0) * Math.min(1, pixels / 40) / count * 0.6;
      const ax = aspect > 1 ? aspect : 1;
      for (let i = 1; i <= count; i += 1) {
        const k = i / count;
        const x = last.x + dx * k;
        const y = last.y + dy * k;
        if (params.motion === 'push') {
          splat(x, y, (dx * force * ax) / count, (dy * force) / count, film);
          continue;
        }
        // Wake: the travel direction and its perpendicular, in screen proportions.
        const sx = dx * window.innerWidth;
        const sy = dy * window.innerHeight;
        const len = Math.hypot(sx, sy) || 1;
        const ux = sx / len;
        const uy = sy / len;
        const px = -uy;
        const py = ux;
        // Alternate sides with distance travelled, so swirls are shed left, right, left.
        wakeTravel += pixels / count;
        const side = Math.sin((wakeTravel / 100) * Math.PI * Math.max(0.1, Number(params.wakeShed) || 3)) >= 0 ? 1 : -1;
        const step = pixels / count;
        const push = (force / Math.max(window.innerWidth, window.innerHeight)) * step * 1.5;
        const offset = (Math.max(0, Number(params.wakeOffset) || 0) * params.radius / 100) * short;
        const ox = (px * side * offset) / window.innerWidth;
        const oy = (py * side * offset) / window.innerHeight;
        const spread = Math.max(0, Number(params.wakeSpread) || 0);
        const drag = Math.max(0, Number(params.wakeDrag) || 0);
        // Sideways at the shed point, plus a little drag along behind the cursor.
        splat(x + ox, y + oy, (px * side * spread + ux * drag) * push * ax, (py * side * spread + uy * drag) * push, film * 0.5);
        splat(x, y, ux * drag * push * ax, uy * drag * push, film * 0.5);
      }
      lastInput = time;
      running = true;
    }
    if (pointer) last = { ...pointer };

    if (!running) return;
    step(dt);
    if (params.style === 'smoke') display();
    else displayPixels(time);
    cleared = false;
    if (time - lastInput > IDLE_STOP) {
      running = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      cleared = true;
    }
  });

  refresh = () => {
    canvas.style.mixBlendMode = FLUID_BLENDS.includes(params.blend) ? params.blend : 'normal';
    canvas.style.opacity = params.show === 'mask only' ? '0' : '';
    canvas.hidden = params.on === false;
  };
  refresh();
}
