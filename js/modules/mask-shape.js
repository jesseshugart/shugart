/**
 * Mask shape for the overlay layers
 * hero-glitch.js reshapes the glass and her face masks (Visor masks > Glass shape and Face shape:
 * inset, feather, edge noise, blocks) from distance fields in its own WebGL context. The overlay
 * layers (ascii-layer.js, bitmap-layer.js, glitch-field.js) are canvases of their own, and a
 * texture can't be shared between contexts, so each builds the same field here from its own copy
 * of the stacked frame and reshapes its mask with the same settings and the same edge noise
 * (formula, seeds and clock as hero-glitch.js), so their edges line up with the hero's.
 *
 * The field: the glass matte (blue, through matteBlack and matteWhite) in red and her face (green,
 * as it is) in alpha, copied at FIELD_SCALE of the pane and blurred, each at the blur its shape
 * needs. A blurred edge read back through the inverse normal CDF is the distance to that edge.
 * One blur each, so good to about 3 of its sigmas (up to 2.5% of the hero's height) from the
 * edge. Remade only when the frame or the settings change, and only while a layer cuts to a
 * reshaped mask.
 *
 * Use: put MASK_SHAPE_GLSL in the fragment shader (after its precision line) and read a mask
 * through shapedMask(which, screen, cover, plain); before drawing, call prepare() (it may switch
 * programs, framebuffers and the viewport, so set those again after), then apply() with the
 * layer's program in use.
 */

import { startProgram, programsDone, linkedProgram } from '../core/gl-programs.js';
import { gsap } from '../core/setup.js';
import { params as glitch, driveLevel, STACK_PANES, STACK_GLSL } from './hero-glitch.js';

const FIELD_SCALE = 0.25;
const FIELD_TAPS = 32;

export const MASK_SHAPE_GLSL = `${STACK_GLSL}
uniform sampler2D uShapeField;
uniform vec4 uShapeInfo; // glass blur, face blur (field texels), field texels per % of the hero's height, time
uniform vec4 uShapeGlass; // on (1 or 0), inset, feather, edge noise (scaled by its drive)
uniform vec4 uShapeGlassN; // bump size, speed, block size in screen units (x, y)
uniform vec4 uShapeFace;
uniform vec4 uShapeFaceN;
uniform float uShapeAspect; // canvas width over height

float msHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float msNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(msHash(i), msHash(i + vec2(1.0, 0.0)), u.x),
             mix(msHash(i + vec2(0.0, 1.0)), msHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float msErfinv(float x) {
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
float msProbit(float b) { return 1.41421356 * msErfinv(clamp(2.0 * b - 1.0, -0.9995, 0.9995)); }
float msWobble(vec2 at, vec4 s, float seed) {
  vec2 np = vec2(at.x * uShapeAspect, at.y) * 100.0 / max(s.x, 0.1);
  float t = uShapeInfo.w * s.y;
  return (msNoise(np + vec2(t, -0.7 * t) + seed) * 2.0 - 1.0) * 0.7
    + (msNoise(np * 2.3 + vec2(-1.3 * t, t) + 17.0 + seed) * 2.0 - 1.0) * 0.3;
}

// A visor mask at a screen point (0 to 1, bottom up): which 0 the glass, 1 her face. Reshaped when
// its shape is on; otherwise the plain value the layer read.
float shapedMask(float which, vec2 screen, vec2 cover, float plain) {
  vec4 shape = which < 0.5 ? uShapeGlass : uShapeFace;
  if (shape.x < 0.5) return plain;
  vec4 n = which < 0.5 ? uShapeGlassN : uShapeFaceN;
  vec2 at = screen;
  if (n.z > 0.0) at = (floor(screen / n.zw) + 0.5) * n.zw;
  vec2 f = (at - 0.5) * cover + 0.5;
  if (f.x < 0.0 || f.x > 1.0) return 0.0;
  vec4 s = texture2D(uShapeField, f);
  float sigma = which < 0.5 ? uShapeInfo.x : uShapeInfo.y;
  float d = msProbit(which < 0.5 ? s.r : s.a) * sigma / max(uShapeInfo.z, 0.0001);
  d += msWobble(at, n, which < 0.5 ? 0.0 : 41.0) * shape.w - shape.y;
  float feather = max(shape.z, 0.15);
  return smoothstep(-feather * 0.5, feather * 0.5, d);
}
`;

const vertexSource = `
attribute vec2 aPos;
varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Glass (levelled blue) in red, her face (green) in alpha, averaging 4 samples per texel. The
// source frame is uploaded flipped; paneV finds the mattes pane.
const extractSource = `
precision mediump float;
uniform sampler2D uVideo;
uniform vec2 uTexel;
uniform float uPaneEdge;
uniform vec2 uLevels;
varying vec2 vUv;
${STACK_GLSL}
vec2 at(vec2 p) {
  p.y = paneV(p.y, 1.0, uPaneEdge);
  vec3 m = texture2D(uVideo, p).rgb;
  return vec2(clamp((m.b - uLevels.x) / max(uLevels.y - uLevels.x, 0.01), 0.0, 1.0), m.g);
}
void main() {
  vec2 o = uTexel * 0.25;
  vec2 s = (at(vUv - o) + at(vUv + o) + at(vUv + vec2(o.x, -o.y)) + at(vUv + vec2(-o.x, o.y))) * 0.25;
  gl_FragColor = vec4(s.x, s.x, s.x, s.y);
}
`;

const blurSource = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uSource;
uniform vec2 uDir;
uniform vec4 uSigma;
uniform float uStep;
uniform float uReach;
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

const SHAPE_UNIFORMS = ['uShapeField', 'uShapeInfo', 'uShapeGlass', 'uShapeGlassN', 'uShapeFace', 'uShapeFaceN', 'uShapeAspect'];

/* The glass's or the face's shape settings, as hero-glitch.js reads them. */
const shapeOf = (prefix) => {
  const n = (key) => Number(glitch[`${prefix}${key}`]) || 0;
  return {
    on: glitch[`${prefix}ShapeOn`] === true,
    inset: n('Inset'),
    feather: Math.max(0, n('Feather')),
    noise: Math.max(0, n('Noise')),
    size: Math.max(0.1, n('NoiseSize')),
    speed: n('NoiseSpeed'),
    drive: glitch[`${prefix}NoiseDrive`],
    blocks: Math.max(0, n('Blocks')),
  };
};

/* `which`, from a layer's mask index (everywhere, inside/outside the glass, inside/outside her
   face): 'glass', 'face' or null. */
export function maskTarget(index) {
  if (index === 1 || index === 2) return 'glass';
  if (index === 3 || index === 4) return 'face';
  return null;
}

export function createMaskShaper(gl) {
  // Compiled in the background (core/gl-programs.js); the shapes stay off until both are done.
  const started = [extractSource, blurSource].map((fragment) => startProgram(gl, vertexSource, fragment));
  const at = (program, names) => Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));
  let ok = null; // null while compiling, then whether both linked
  let extract = null;
  let blur = null;
  let extractAt = {};
  let blurAt = {};
  const resolve = () => {
    if (ok !== null || !programsDone(gl, started)) return ok === true;
    [extract, blur] = started.map((program) => linkedProgram(gl, program));
    ok = Boolean(extract && blur);
    if (ok) {
      extractAt = at(extract, ['uVideo', 'uTexel', 'uPaneEdge', 'uLevels']);
      blurAt = at(blur, ['uSource', 'uDir', 'uSigma', 'uStep', 'uReach']);
    }
    return ok;
  };

  const target = () => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const buffer = gl.createFramebuffer();
    return { texture, buffer };
  };
  const field = { a: null, b: null, width: 0, height: 0, key: '' };
  const size = (width, height) => {
    if (field.width === width && field.height === height) return;
    field.a ??= target();
    field.b ??= target();
    [field.a, field.b].forEach(({ texture, buffer }) => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    field.width = width;
    field.height = height;
    field.key = '';
  };

  // What the last prepare() found: which shapes are in use, their blurs, texels per %.
  const state = { glass: false, face: false, sigmaGlass: 1, sigmaFace: 1, perPct: 1 };
  const sigmaFor = (shape) => Math.max(1, Math.min(2.5, Math.max(0.3,
    (Math.abs(shape.inset) + shape.feather / 2 + shape.noise + shape.blocks) / 2)) * state.perPct);

  return {
    /* Remakes the field when a reshaped mask is in use and the frame or settings changed.
       source: a texture holding the stacked frame, uploaded flipped; frameKey: changes with each
       new frame; paneWidth, paneHeight: one pane of the stacked file, in pixels; coverY: the share
       of the pane's height the canvas shows; which: 'glass', 'face' or null (the layer's mask).
       Returns true if it drew, in which case the layer must set its program, framebuffer and
       viewport again. Uses texture unit 0. */
    prepare(source, frameKey, paneWidth, paneHeight, coverY, which) {
      const glass = shapeOf('glass');
      const face = shapeOf('face');
      const linked = resolve();
      state.glass = linked && which === 'glass' && glass.on;
      state.face = linked && which === 'face' && face.on;
      if (!state.glass && !state.face) return false;

      const width = Math.max(8, Math.round(paneWidth * FIELD_SCALE));
      const height = Math.max(8, Math.round(paneHeight * FIELD_SCALE));
      size(width, height);
      state.perPct = (height * coverY) / 100;
      state.sigmaGlass = sigmaFor(glass);
      state.sigmaFace = sigmaFor(face);
      const black = Math.max(0, Number(glitch.matteBlack) || 0);
      const white = Math.max(black + 0.01, Number(glitch.matteWhite) || 1);
      const key = `${frameKey}|${black}|${white}|${state.sigmaGlass.toFixed(3)}|${state.sigmaFace.toFixed(3)}`;
      if (key === field.key) return false;
      field.key = key;

      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, field.a.buffer);
      gl.useProgram(extract);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, source);
      gl.uniform1i(extractAt.uVideo, 0);
      gl.uniform2f(extractAt.uTexel, 1 / width, 1 / height);
      gl.uniform1f(extractAt.uPaneEdge, 1 / Math.max(paneHeight * STACK_PANES, 1));
      gl.uniform2f(extractAt.uLevels, black, white);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const reach = 3 * Math.max(state.sigmaGlass, state.sigmaFace);
      gl.useProgram(blur);
      gl.uniform1i(blurAt.uSource, 0);
      gl.uniform4f(blurAt.uSigma, state.sigmaGlass, 1, 1, state.sigmaFace);
      gl.uniform1f(blurAt.uReach, reach);
      gl.uniform1f(blurAt.uStep, Math.max(1, reach / FIELD_TAPS));
      [[field.a, field.b, [1 / width, 0]], [field.b, field.a, [0, 1 / height]]].forEach(([from, to, dir]) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.uniform2f(blurAt.uDir, dir[0], dir[1]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return true;
    },

    /* Sets the shape uniforms on `program` (in use), with the field on texture `unit` (a number,
       not gl.TEXTURE0 + n). canvasWidth and canvasHeight: the layer's canvas in pixels. */
    apply(program, unit, canvasWidth, canvasHeight) {
      program.shapeAt ??= at(program, SHAPE_UNIFORMS);
      const u = program.shapeAt;
      const set = (prefix, on, uShape, uNoise) => {
        const s = shapeOf(prefix);
        const level = on && s.noise > 0 ? driveLevel(s.drive, `${prefix}Edge`) : 0;
        gl.uniform4f(uShape, on ? 1 : 0, s.inset, s.feather, s.noise * level);
        const block = s.blocks / 100;
        gl.uniform4f(uNoise, s.size, s.speed, on && block > 0 ? (block * canvasHeight) / canvasWidth : 0, block);
      };
      set('glass', state.glass, u.uShapeGlass, u.uShapeGlassN);
      set('face', state.face, u.uShapeFace, u.uShapeFaceN);
      gl.uniform4f(u.uShapeInfo, state.sigmaGlass, state.sigmaFace, state.perPct, gsap.ticker.time);
      gl.uniform1f(u.uShapeAspect, canvasWidth / Math.max(canvasHeight, 1));
      if (field.a) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, field.a.texture);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform1i(u.uShapeField, unit);
    },

    /* Whether the layer's mask is reshaped and its edge moves (so it must redraw every tick). */
    moving() {
      const moves = (prefix) => {
        const s = shapeOf(prefix);
        return s.noise > 0 && s.speed !== 0 && driveLevel(s.drive, `${prefix}Edge`) > 0.001;
      };
      return (state.glass && moves('glass')) || (state.face && moves('face'));
    },
  };
}
