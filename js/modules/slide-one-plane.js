/**
 * Slide one: the turbulent plane (prototype, SLIDE-ONE-PROTOTYPE-BRIEF.md)
 *
 * An isometric wireframe grid of square cells whose surface is turbulent (simplex noise) until
 * the calm plays, then flat and unified. Calm spreads left to right as a travelling band with
 * a soft front. The calm doesn't follow the scroll: setCalm(true) plays it forward at its own
 * speed and setCalm(false) plays it back (the carousel calls these as the scroll crosses slide
 * one's halfway mark). This module has no ScrollTrigger. The noise drifts slowly in time
 * while the surface is turbulent, so it stays alive when nothing else moves.
 *
 *   const plane = createSlideOnePlane(container);
 *   plane.setCalm(true);
 *
 * Step one of the brief: the plane only. Contours and the readout come next.
 */

import * as THREE from 'three';
import { gsap, reducedMotion } from '../core/setup.js';

/* ---- Tuning ---- */

// The grid
const COLS = 24;               // cells across
const ROWS = 16;               // cells deep
const SUBDIV = 4;              // points per cell edge, so the lines bend smoothly
const LINE_OPACITY = 0.6;

// The turbulence
const AMPLITUDE = 1.6;         // peak height, in cells
const NOISE_SCALE = 0.16;      // noise features per cell (higher: busier surface)
const NOISE_DETAIL = 0.5;      // weight of a second, finer octave (0: smooth swells only)
const NOISE_SPEED = 0.12;      // drift while turbulent, in noise units per second
const RIPPLE = 0.18;           // turbulence left behind the front, settled in the last stretch

// The calm front, in shares of the plane's width
const FRONT_SOFTNESS = 0.18;   // half-width of the band where calm takes over

// The calm, once triggered (played, not scrolled)
const CALM_DURATION = 2.4;     // seconds for the whole calm, front and settling
const CALM_EASE = 'power1.inOut';
const FRONT_END = 0.75;        // share of the calm by which the front has crossed the plane;
                               // the last ripples settle over the rest

// Framing
const MARGIN = 0.06;           // empty space around the plane, as a share of the view

/* ---- Noise: 3D simplex (after Stefan Gustavson's public-domain reference) ---- */

const GRAD = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function createNoise(seed = 1) {
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = seed;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const F3 = 1 / 3;
  const G3 = 1 / 6;

  const corner = (gi, x, y, z) => {
    const t = 0.6 - x * x - y * y - z * z;
    if (t < 0) return 0;
    const g = GRAD[gi];
    return t * t * t * t * (g[0] * x + g[1] * y + g[2] * z);
  };

  return function noise3(x, y, z) {
    const s3 = (x + y + z) * F3;
    const i = Math.floor(x + s3);
    const j = Math.floor(y + s3);
    const k = Math.floor(z + s3);
    const t = (i + j + k) * G3;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const z0 = z - (k - t);

    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;

    return 32 * (
      corner(perm[ii + perm[jj + perm[kk]]] % 12, x0, y0, z0)
      + corner(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3)
      + corner(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3)
      + corner(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12, x0 - 1 + 3 * G3, y0 - 1 + 3 * G3, z0 - 1 + 3 * G3)
    );
  };
}

/* ---- Helpers ---- */

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const phase = (p, start, end) => clamp01((p - start) / (end - start));
const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* ---- The plane ---- */

export function createSlideOnePlane(container) {
  const noise3 = createNoise(7);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();

  // Isometric: an orthographic camera looking down the (1, 1, 1) diagonal.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  camera.position.set(1, 1, 1);
  camera.lookAt(0, 0, 0);

  // A lattice of points, SUBDIV per cell edge; segments join neighbours along the grid lines.
  const NX = COLS * SUBDIV + 1;
  const NZ = ROWS * SUBDIV + 1;
  const positions = new Float32Array(NX * NZ * 3);
  const across = new Float32Array(NX * NZ); // 0 at the left edge, 1 at the right
  for (let r = 0; r < NZ; r++) {
    for (let c = 0; c < NX; c++) {
      const i = r * NX + c;
      positions[i * 3] = c / SUBDIV - COLS / 2;
      positions[i * 3 + 2] = r / SUBDIV - ROWS / 2;
      across[i] = c / (NX - 1);
    }
  }

  const index = [];
  for (let row = 0; row <= ROWS; row++) {          // lines running across
    const r = row * SUBDIV;
    for (let c = 0; c < NX - 1; c++) index.push(r * NX + c, r * NX + c + 1);
  }
  for (let col = 0; col <= COLS; col++) {          // lines running deep
    const c = col * SUBDIV;
    for (let r = 0; r < NZ - 1; r++) index.push(r * NX + c, (r + 1) * NX + c);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(index);

  const material = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: LINE_OPACITY,
  });
  scene.add(new THREE.LineSegments(geometry, material));

  let time = 0;
  let onScreen = true;
  let dirty = true;

  // How far the calm has played, 0 (turbulent) to 1 (flat and still); only the tween moves it.
  const state = { calm: 0 };
  const calmTween = gsap.to(state, {
    calm: 1,
    duration: CALM_DURATION,
    ease: CALM_EASE,
    paused: true,
    onUpdate: () => { dirty = true; },
  });

  // How turbulent the surface is at a point, 0 (calm) to 1, from how far the front has come.
  function turbulence(x) {
    const front = -FRONT_SOFTNESS + phase(state.calm, 0, FRONT_END) * (1 + 2 * FRONT_SOFTNESS);
    const ahead = smoothstep(front - FRONT_SOFTNESS, front + FRONT_SOFTNESS, x);
    const ripple = RIPPLE * (1 - smoothstep(0, 1, phase(state.calm, FRONT_END, 1)));
    return Math.max(ahead, ripple);
  }

  const isStill = () => state.calm >= 1;

  function displace() {
    const z = time * NOISE_SPEED;
    const norm = 1 / (1 + NOISE_DETAIL);
    for (let i = 0; i < NX * NZ; i++) {
      const strength = turbulence(across[i]);
      let y = 0;
      if (strength > 0.0005) {
        const px = positions[i * 3] * NOISE_SCALE;
        const pz = positions[i * 3 + 2] * NOISE_SCALE;
        const n = noise3(px, pz, z) + NOISE_DETAIL * noise3(px * 2.1, pz * 2.1, z * 1.7 + 11);
        y = AMPLITUDE * strength * n * norm;
      }
      positions[i * 3 + 1] = y;
    }
    geometry.attributes.position.needsUpdate = true;
  }

  // Fit the plane (with room for its peaks) into the view, keeping cells square.
  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);

    camera.updateMatrixWorld();
    const view = camera.matrixWorldInverse;
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const x of [-COLS / 2, COLS / 2]) {
      for (const z of [-ROWS / 2, ROWS / 2]) {
        for (const y of [-AMPLITUDE, AMPLITUDE]) {
          const v = new THREE.Vector3(x, y, z).applyMatrix4(view);
          minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
          minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
        }
      }
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let halfW = (maxX - minX) / 2 / (1 - 2 * MARGIN);
    let halfH = (maxY - minY) / 2 / (1 - 2 * MARGIN);
    const aspect = width / height;
    if (halfW / halfH > aspect) halfH = halfW / aspect; else halfW = halfH * aspect;
    Object.assign(camera, { left: cx - halfW, right: cx + halfW, top: cy + halfH, bottom: cy - halfH });
    camera.updateProjectionMatrix();
    dirty = true;
  }

  function render() {
    displace();
    renderer.render(scene, camera);
    dirty = false;
  }

  // Each tick: drift the noise while there's turbulence, and redraw only when something changed.
  const tick = (_, deltaMs) => {
    if (!onScreen) return;
    if (!reducedMotion && !isStill()) {
      time += deltaMs / 1000;
      dirty = true;
    }
    if (dirty) render();
  };
  gsap.ticker.add(tick);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const visibility = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; });
  visibility.observe(container);
  resize();

  return {
    // true: play the calm forward from wherever it is; false: play it back.
    setCalm(on) {
      if (reducedMotion) {
        calmTween.progress(on ? 1 : 0).pause();
        dirty = true;
      } else if (on) calmTween.play();
      else calmTween.reverse();
    },
    destroy() {
      calmTween.kill();
      gsap.ticker.remove(tick);
      resizeObserver.disconnect();
      visibility.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
