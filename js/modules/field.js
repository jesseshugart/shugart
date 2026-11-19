/**
 * The field (FIELD-BRIEF.md): the statement scene's shared illustration
 *
 * Columns and rows of short flat dashes on one plane. Around a focus point the plane is
 * disrupted: it stretches apart (opening the middle), bulges out of its flat, and its dashes
 * turn (by default fanning out from the focus, as in the reference). The most disrupted row
 * can turn the accent red. The whole plane sits in 3D and can be turned, tilted and seen with
 * any amount of perspective.
 *
 * The dashes behave as marks on one connected sheet: each follows its target position and
 * angle on a spring, and dashes further from the focus respond later, so a change rolls
 * across the field rather than snapping. The pattern itself holds still; what moves on its
 * own is the sheet: slow waves roll through it (the dashes ride and tilt with the surface)
 * and its angle sways, all scaled by one idle intensity.
 *
 * This module takes a state (the control values) and draws; it knows nothing about scrolling
 * or keyframes.
 *
 *   const field = createField(container);
 *   field.set({ focusY: -0.2, strength: 0.8 });
 */

import * as THREE from 'three';
import { gsap, reducedMotion } from '../core/setup.js';

/* Every control, with defaults that reproduce the reference image. Units: one dash length. */
export const DEFAULTS = {
  // The grid
  columns: 8,
  rows: 44,
  dashLength: 1,
  dashThickness: 0.04,
  gapX: 0.17,           // between columns
  rowPitch: 0.2,        // between rows

  // The disruption
  focusX: 0,            // -1 (left edge) to 1 (right edge)
  focusY: -0.12,        // -1 (bottom) to 1 (top)
  strength: 1,          // how far dashes turn: 1 points them along their line to the focus
  reachX: 2,            // share of the half-width affected (above 1 reaches every column)
  reachY: 0.62,         // share of the half-height affected: the slice
  falloff: 1.5,         // edge of the slice: under 1 a plateau with a sharp edge, over 1 a soft peak
  spreadY: 0.6,         // how far rows are pushed apart from the focus row (opens the middle)
  spreadX: 0,           // the same, sideways
  bulge: 0,             // how far the disrupted area lifts out of the plane
  behavior: 'fan',      // fan | mirror | swirl | flow

  // The red row
  redOn: true,
  redThreshold: 0.6,    // how strong the row's disruption must be before it turns red
  redExtent: 0,         // rows either side of the most disrupted one that turn red too
  redStrength: 1,       // how red, at most

  // The plane in space
  rotateX: 0,           // degrees
  rotateY: 0,
  rotateZ: 0,
  perspective: 0,       // 0 flat (like the reference) to 1 deep
  size: 0.5,            // the field's height as a share of the view's
  positionX: 0,         // -1 to 1 of the view
  positionY: 0,

  // How it moves
  response: 2.2,        // how quickly dashes follow (spring frequency, per second)
  bounce: 0.25,         // overshoot: 0 none, towards 1 springy
  ripple: 1.2,          // how much later dashes far from the focus respond

  // The cursor: over the field, the focus trails it on a spring
  cursorOn: true,
  cursorFollow: 1.1,    // how quickly the focus catches up (spring frequency, per second)
  cursorMomentum: 0.35, // how much it carries on and overshoots: 0 none, towards 1 a lot
  cursorBoost: 0,       // extra strength while the cursor moves fast (0 off)

  // Idle: the sheet moves on its own; the pattern on it holds still
  idleIntensity: 0.5,   // master: 0 still, 1 full
  swayAmount: 6,        // degrees the plane's angle wanders, at full intensity
  undulation: 0.5,      // height of the waves rolling through the sheet, at full intensity
  waveSize: 6,          // wavelength, in dash lengths
  idleSpeed: 0.25,      // how fast the sheet moves

  // Colour (the site's background shows through)
  lineColor: '#a19fa0',
  redColor: '#bb3838',
};

export const BEHAVIORS = ['fan', 'mirror', 'swirl', 'flow'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// A dash looks the same turned half a turn: keep angles within a quarter turn of flat.
const fold = (a) => {
  let r = a % Math.PI;
  if (r > Math.PI / 2) r -= Math.PI;
  if (r < -Math.PI / 2) r += Math.PI;
  return r;
};

export function createField(container, initial = {}) {
  const state = { ...DEFAULTS, ...initial };

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(1, 1, 0.1, 1000);
  const plane = new THREE.Group(); // the field's sheet: turned and placed as a whole
  scene.add(plane);

  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const quad = new THREE.PlaneGeometry(1, 1);
  let mesh = null;
  let dashes = []; // per dash: grid place and spring state

  const lineColor = new THREE.Color();
  const redColor = new THREE.Color();
  const mixed = new THREE.Color();
  const dummy = new THREE.Object3D();

  // (Re)build the dashes when the grid's size changes; springs start at rest on the flat grid.
  function build() {
    if (mesh) {
      plane.remove(mesh);
      mesh.dispose();
    }
    const count = state.columns * state.rows;
    mesh = new THREE.InstancedMesh(quad, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    plane.add(mesh);
    dashes = [];
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.columns; c++) {
        dashes.push({ c, r, x: 0, y: 0, z: 0, a: 0, vx: 0, vy: 0, vz: 0, va: 0, red: 0, settled: false });
      }
    }
    built = { columns: state.columns, rows: state.rows };
  }
  let built = null;

  let time = 0;
  let onScreen = true;

  // The grid's flat layout, centred on the plane's origin.
  function layout() {
    const width = state.columns * (state.dashLength + state.gapX) - state.gapX;
    const height = (state.rows - 1) * state.rowPitch;
    return { width, height };
  }

  /* The cursor. The pointer's last place is kept and turned into a spot on the plane every
     frame (the page can scroll, or the plane turn, under a still pointer). The focus used for
     drawing is a spring: towards that spot while the pointer is over the field, back to the
     panel's focus otherwise. */
  const pointer = { x: 0, y: 0, inside: false };
  const focus = { x: state.focusX, y: state.focusY, vx: 0, vy: 0, speed: 0 };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const sheet = new THREE.Plane();
  const hit = new THREE.Vector3();

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = !event.target.closest?.('[data-hero-ignore]'); // not over the panels
  };
  const onPointerLeave = () => { pointer.inside = false; };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave);

  // Where the pointer is on the plane, in focus units (-1 to 1 across the grid), or null.
  function pointerOnPlane(width, height) {
    if (!state.cursorOn || !pointer.inside) return null;
    const box = container.getBoundingClientRect();
    if (pointer.x < box.left || pointer.x > box.right || pointer.y < box.top || pointer.y > box.bottom) return null;
    ndc.set(((pointer.x - box.left) / box.width) * 2 - 1, -((pointer.y - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    plane.updateMatrixWorld();
    sheet.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 0, 1).transformDirection(plane.matrixWorld),
      new THREE.Vector3().setFromMatrixPosition(plane.matrixWorld),
    );
    if (!raycaster.ray.intersectPlane(sheet, hit)) return null;
    plane.worldToLocal(hit);
    return { x: clamp(hit.x / (width / 2), -1.5, 1.5), y: clamp(hit.y / (height / 2), -1.5, 1.5) };
  }

  function followFocus(dt, width, height) {
    const target = pointerOnPlane(width, height) || { x: state.focusX, y: state.focusY };
    if (reducedMotion) {
      Object.assign(focus, { x: target.x, y: target.y, vx: 0, vy: 0, speed: 0 });
      return;
    }
    const k = (Math.PI * 2 * state.cursorFollow) ** 2;
    const c = 2 * clamp(1 - state.cursorMomentum, 0.05, 1) * Math.sqrt(k);
    focus.vx += (k * (target.x - focus.x) - c * focus.vx) * dt; focus.x += focus.vx * dt;
    focus.vy += (k * (target.y - focus.y) - c * focus.vy) * dt; focus.y += focus.vy * dt;
    // How fast the focus is moving, eased, in grid half-widths per second.
    focus.speed += (Math.hypot(focus.vx, focus.vy) - focus.speed) * Math.min(1, dt * 6);
  }

  // Targets for every dash from the current state, and the red row.
  function targets(width, height) {
    const strength = state.strength * (1 + state.cursorBoost * Math.min(1, focus.speed / 2));
    const fx = focus.x * width / 2;
    const fy = focus.y * height / 2;
    const rx = Math.max(1e-3, state.reachX * width / 2);
    const ry = Math.max(1e-3, state.reachY * height / 2);

    const rowPeak = new Float32Array(state.rows);
    const out = dashes.map((d) => {
      const x = -width / 2 + d.c * (state.dashLength + state.gapX) + state.dashLength / 2;
      const y = height / 2 - d.r * state.rowPitch;
      const nx = (x - fx) / rx;
      const ny = (y - fy) / ry;
      const w = Math.pow(clamp(1 - (nx * nx + ny * ny), 0, 1), state.falloff); // 1 at the focus, 0 outside the reach
      rowPeak[d.r] = Math.max(rowPeak[d.r], w * strength);

      // The sheet stretches apart from the focus: within the reach, rows (and columns) move out
      // towards its edge and pack together there, never past it or past each other, so the
      // sheet stays in one piece. How far depends on how disrupted the other direction is.
      const wx = Math.pow(clamp(1 - nx * nx, 0, 1), state.falloff);
      const wy = Math.pow(clamp(1 - ny * ny, 0, 1), state.falloff);
      const stretch = (u, amount) => (Math.abs(u) >= 1 ? u : Math.sign(u) * Math.abs(u) ** (1 / (1 + amount)));
      const tx = fx + stretch(nx, state.spreadX * wy) * rx;
      const ty = fy + stretch(ny, state.spreadY * wx) * ry;
      const tz = state.bulge * w * strength;

      // How the dash turns, by the chosen rule, scaled by how disrupted its place is.
      const radial = Math.atan2(ty - fy, tx - fx);
      let turn;
      if (state.behavior === 'mirror') turn = -fold(radial);
      else if (state.behavior === 'swirl') turn = fold(radial + Math.PI / 2);
      else if (state.behavior === 'flow') turn = fold(Math.sin(x * 0.6) * 1.2 + Math.cos(y * 0.5) * 0.8);
      else turn = fold(radial);
      const ta = turn * clamp(strength * w, 0, 1);

      // Further from the focus, slower to respond: the change rolls outward.
      const dist = Math.hypot(nx, ny);
      return { x: tx, y: ty, z: tz, a: ta, lag: 1 + state.ripple * dist };
    });

    // The red row: the most disrupted one (and its neighbours, by extent), once it's strong enough.
    let peak = 0;
    for (let r = 1; r < state.rows; r++) if (rowPeak[r] > rowPeak[peak]) peak = r;
    const redFor = (r) => {
      if (!state.redOn || Math.abs(r - peak) > state.redExtent) return 0;
      return state.redStrength * smoothstep(state.redThreshold - 0.08, state.redThreshold + 0.08, rowPeak[r]);
    };
    return { out, redFor };
  }

  // The idle sheet: the height of its slow waves at a point. Two overlapping wave trains at
  // different angles and speeds, so the motion never visibly repeats or marches in one line.
  function surface(x, y) {
    const amp = (reducedMotion ? 0 : state.idleIntensity) * state.undulation;
    if (!amp) return 0;
    const k = (Math.PI * 2) / Math.max(0.5, state.waveSize);
    const t = time * state.idleSpeed * Math.PI * 2;
    return amp * (
      0.6 * Math.sin(k * 0.8 * x + t * 0.9) * Math.cos(k * y + t * 0.6)
      + 0.4 * Math.sin(k * 1.3 * (0.6 * x - 0.8 * y) + t * 1.3)
    );
  }

  // Damped springs towards the targets (semi-implicit Euler, stable at frame rates down to 30).
  function step(dt) {
    if (!built || built.columns !== state.columns || built.rows !== state.rows) build();
    const { width, height } = layout();
    followFocus(dt, width, height);
    const { out, redFor } = targets(width, height);
    const k0 = (Math.PI * 2 * state.response) ** 2;
    const zeta = clamp(1 - state.bounce, 0.05, 1);
    const e = 0.05; // for the surface's slope

    dashes.forEach((d, i) => {
      const t = out[i];
      if (reducedMotion || !d.settled) {
        // Start (or, under reduced motion, stay) exactly on target.
        Object.assign(d, { x: t.x, y: t.y, z: t.z, a: t.a, vx: 0, vy: 0, vz: 0, va: 0, settled: true });
      } else {
        const k = k0 / (t.lag * t.lag);
        const c = 2 * zeta * Math.sqrt(k);
        d.vx += (k * (t.x - d.x) - c * d.vx) * dt; d.x += d.vx * dt;
        d.vy += (k * (t.y - d.y) - c * d.vy) * dt; d.y += d.vy * dt;
        d.vz += (k * (t.z - d.z) - c * d.vz) * dt; d.z += d.vz * dt;
        d.va += (k * (t.a - d.a) - c * d.va) * dt; d.a += d.va * dt;
      }
      const red = redFor(d.r);
      d.red += (red - d.red) * Math.min(1, dt * state.response * 3);

      // The dash rides the idle sheet: lifted by its waves and tilted to lie along its surface.
      const h = surface(d.x, d.y);
      const slopeX = (surface(d.x + e, d.y) - h) / e;
      const slopeY = (surface(d.x, d.y + e) - h) / e;
      dummy.position.set(d.x, d.y, d.z + h);
      dummy.rotation.set(Math.atan(slopeY), -Math.atan(slopeX), d.a);
      dummy.scale.set(state.dashLength, state.dashThickness, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, mixed.copy(lineColor).lerp(redColor, d.red));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    return height;
  }

  // The plane's turn and place, with the idle sway on top; the camera keeps the field at its size.
  function frame(height) {
    const { width: viewW, height: viewH } = container.getBoundingClientRect();
    if (!viewW || !viewH) return;
    const sway = (reducedMotion ? 0 : state.idleIntensity) * state.swayAmount;
    const s = time * state.idleSpeed * Math.PI * 2 * 0.6; // the sway is slower than the waves
    const deg = THREE.MathUtils.degToRad;
    plane.rotation.set(
      deg(state.rotateX + sway * Math.sin(s * 0.71)),
      deg(state.rotateY + sway * Math.sin(s * 0.53 + 1.3)),
      deg(state.rotateZ + sway * 0.3 * Math.sin(s * 0.37 + 2.1)),
    );

    const aspect = viewW / viewH;
    const viewHeight = height / clamp(state.size, 0.05, 4); // world height the view shows at the plane
    const fov = THREE.MathUtils.lerp(1, 60, clamp(state.perspective, 0, 1));
    const distance = viewHeight / 2 / Math.tan(deg(fov) / 2);
    camera.fov = fov;
    camera.aspect = aspect;
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.position.set(0, 0, distance);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    plane.position.set(state.positionX * viewHeight * aspect / 2, state.positionY * viewHeight / 2, 0);
  }

  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (width && height) renderer.setSize(width, height, false);
  }

  const tick = (_, deltaMs) => {
    if (!onScreen) return;
    const dt = Math.min(deltaMs / 1000, 1 / 30);
    time += dt;
    lineColor.set(state.lineColor);
    redColor.set(state.redColor);
    const height = step(dt);
    frame(height);
    renderer.render(scene, camera);
  };
  gsap.ticker.add(tick);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const visibility = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; });
  visibility.observe(container);
  resize();

  return {
    state,
    // Change any controls; the dashes glide to the new shape.
    set(values) {
      Object.assign(state, values);
    },
    destroy() {
      gsap.ticker.remove(tick);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      resizeObserver.disconnect();
      visibility.disconnect();
      mesh?.dispose();
      quad.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
