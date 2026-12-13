/**
 * Test page for the depth still (still-depth-test.html; modules/depth-still.js): the still with
 * its depth and normal maps, answering the cursor, and a panel (lil-gui) to tune it. Settings are
 * kept in localStorage between reloads; Copy puts them on the clipboard as the `params` lines to
 * paste into depth-still.js.
 */

import { createSweepHandles } from './modules/still-sweep-handles.js';
import GUI from 'https://cdn.jsdelivr.net/npm/lil-gui@0.20.0/dist/lil-gui.esm.min.js';
import { init, params, VIEWS, ASCII_LAYERS, STILL_ASCII_TARGETS, STILL_ASCII_BLENDS, STILL_ASCII_EDGES, STILL_ASCII_TONES, STILL_HEAT_SOURCES, HAZE_WHERE, STILL_SWEEP_MODES, STILL_SWEEP_SIDES, VIG_WHERE, VIG_SCATTER_MODES, RAY_BLENDS, RAY_SHAFTS } from './modules/depth-still.js';
import { createRayHandles } from './modules/still-ray-handles.js';
import { createVignetteHandles } from './modules/still-vignette-handles.js';

const STORE = 'depth-still-test';
const defaults = { ...params };
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { saved = {}; }
// Her place across and up had no effect before (the camera followed her); the old saved defaults
// would now move her off centre.
if (saved.x === 0.18) delete saved.x;
if (saved.y === 0.01) delete saved.y;
// The hero draws her larger and starts Depth at 0.65; here she is at the size it was tuned at.
if (saved.depth === undefined) saved.depth = 1;

const still = init(document.querySelector('.depth-still'), saved);
const save = () => {
  localStorage.setItem(STORE, JSON.stringify(params));
  still.update();
};

const gui = new GUI({ title: 'Depth still' });
gui.domElement.setAttribute('data-hero-ignore', '');
const add = (folder, key, ...rest) => folder.add(params, key, ...rest).onChange(save);
const color = (folder, key, label) => folder.addColor(params, key).name(label).onChange(save);

const depth = gui.addFolder('Depth parallax');
add(depth, 'depth', 0, 2, 0.01).name('Depth (all of it)');
add(depth, 'amountX', 0, 0.2, 0.001).name('Amount across');
add(depth, 'amountY', 0, 0.2, 0.001).name('Amount up');
add(depth, 'amountDown', -0.2, 0.2, 0.001).name('Amount down');
add(depth, 'amountYInvert').name('Invert');
add(depth, 'perspective', -1, 1, 0.01).name('Perspective');
add(depth, 'jacketOn').name('Jacket on its own layer');
add(depth, 'edgeFeather', 0, 30, 0.5).name('Soften her outline (css px)');
add(depth, 'edgeRigid', 0, 8, 0.25).name('Hard outline moving with her (smoothing, 0 off)');
add(depth, 'stretchFrom', 1, 6, 0.05).name('Edge stretch fade starts');
add(depth, 'stretchTo', 1.05, 10, 0.05).name('Edge stretch fade gone by');
add(depth, 'jacketCollar', -0.3, 1, 0.01).name('Jacket lift at the collar');
add(depth, 'jacketShoulder', -0.3, 1, 0.01).name('Jacket lift at the shoulder');
add(depth, 'cableLift', -0.3, 1, 0.01).name('Cable lift (its own layer)');
add(depth, 'jacketZoom', 0, 1, 0.01).name('Jacket zoom with the lift');
add(depth, 'jacketShadow', 0, 1, 0.01).name('Jacket shadow');
add(depth, 'jacketShadowX', -0.05, 0.05, 0.001).name('Shadow offset across');
add(depth, 'jacketShadowY', -0.05, 0.05, 0.001).name('Shadow offset up');
add(depth, 'jacketShadowSoft', 0, 0.06, 0.001).name('Shadow softness');
add(depth, 'jacketShadowFollow', 0, 4, 0.05).name('Shadow moves with the lean');
add(depth, 'focus', 0, 1, 0.01).name('Focus (depth that stays)');
add(depth, 'steps', 4, 96, 1).name('Steps');
add(depth, 'hit', 0.001, 0.05, 0.001).name('Hit threshold');
add(depth, 'ease', 0.002, 0.3, 0.001).name('Ease across');
add(depth, 'easeY', 0.002, 0.3, 0.001).name('Ease up and down');
add(depth, 'stretchFrom', 1, 10, 0.1).name('Edge fade from (stretch)');
add(depth, 'stretchTo', 1, 20, 0.1).name('Edge fade to');

const tilt = gui.addFolder('Tilt (camera)');
add(tilt, 'cameraX', 0, 0.4, 0.005).name('Across');
add(tilt, 'cameraY', 0, 0.4, 0.005).name('Up');
add(tilt, 'shiftX', -0.1, 0.1, 0.001).name('Drift across');
add(tilt, 'shiftY', -0.1, 0.1, 0.001).name('Drift up');
add(tilt, 'shiftDown', -0.1, 0.2, 0.001).name('Drift down');
add(tilt, 'leaveRest').name('Rest when the cursor leaves');
add(tilt, 'upDownBlend', 0, 1, 0.01).name('Up / down blend');
add(tilt, 'shiftYCurve', 1, 5, 0.1).name('Drift up: growth to edges');
add(tilt, 'fov', 10, 80, 1).name('Field of view');

const place = gui.addFolder('Her place');
add(place, 'height', 0.3, 1.5, 0.01).name('Height (window)');
add(place, 'x', -0.5, 0.5, 0.005).name('Across');
add(place, 'y', -0.5, 0.5, 0.005).name('Up');

const light = gui.addFolder('Light');
add(light, 'ambient', 0, 1.5, 0.01).name('Ambient (own light)');
for (const i of [0, 1]) {
  const f = light.addFolder(`Light ${i + 1}`);
  color(f, `light${i}Color`, 'Colour');
  add(f, `light${i}Strength`, 0, 3, 0.01).name('Strength');
  add(f, `light${i}X`, -2, 2, 0.01).name('Across');
  add(f, `light${i}Y`, -2, 2, 0.01).name('Up');
  add(f, `light${i}Z`, 0, 2, 0.01).name('Toward the viewer');
  add(f, `light${i}Follow`, 0, 2, 0.01).name('Follows the cursor');
  add(f, `light${i}Reach`, 0.1, 4, 0.01).name('Reach');
}

const hz = gui.addFolder('Heat haze');
add(hz, 'hazeOn').name('On');
add(hz, 'hazeWhere', HAZE_WHERE).name('Bends');
add(hz, 'hazeOver').name('Over the ASCII layers');
add(hz, 'hazeStrength', 0, 8, 0.05).name('Strength');
add(hz, 'hazeSpeed', 0, 4, 0.05).name('Speed');
add(hz, 'hazeWaveX', 1, 120, 1).name('Waves across');
add(hz, 'hazeWaveY', 1, 120, 1).name('Waves down');
add(hz, 'hazeX', -0.2, 1.2, 0.01).name('Start across');
add(hz, 'hazeY', -0.2, 1.2, 0.01).name('Start down');
add(hz, 'hazeEndX', -0.2, 1.2, 0.01).name('End across');
add(hz, 'hazeEndY', -0.2, 1.2, 0.01).name('End down');
add(hz, 'hazeWidth', 0.005, 1, 0.005).name('Width at the point');
add(hz, 'hazeSpread', 0, 2, 0.01).name('Spread');
add(hz, 'hazeCover', 0, 1, 0.01).name('Cover');
add(hz, 'hazeSoft', 0.01, 1, 0.01).name('Wisp softness');
add(hz, 'hazeSize', 20, 800, 1).name('Wisp width');
add(hz, 'hazeStretch', 0.5, 10, 0.1).name('Wisp height');
add(hz, 'hazeRise', -1, 2, 0.01).name('Wisp rise');
add(hz, 'hazeChurn', 0, 4, 0.01).name('Wisp churn');
hz.close();

const rays = gui.addFolder('God rays');
add(rays, 'rayOn').name('On');
color(rays, 'rayColor', 'Colour');
add(rays, 'rayIntensity', 0, 3, 0.01).name('Intensity');
add(rays, 'rayBlend', RAY_BLENDS).name('Blend');
add(rays, 'rayX', -1, 2, 0.001).name('Source across (share of the window)');
add(rays, 'rayY', -1, 2, 0.001).name('Source down');
add(rays, 'rayAngle', -180, 180, 0.1).name('Direction (degrees, 0 right, + down)');
add(rays, 'rayWidth', 0.01, 2, 0.005).name('Beam width (half, window heights)');
add(rays, 'raySoftness', 0, 1, 0.01).name('Beam edge softness');
add(rays, 'rayShafts', RAY_SHAFTS).name('Shafts run');
add(rays, 'rayShaftAngle', -90, 180, 0.5).name('Shaft angle');
add(rays, 'rayFan', 0, 45, 0.1).name('Fan (degrees; 0 parallel)');
add(rays, 'rayLength', 0.05, 5, 0.01).name('Reach (window heights)');
add(rays, 'rayFalloff', 0.1, 5, 0.01).name('Fade along the way (1 even)');
add(rays, 'rayNearFade', 0, 1, 0.005).name('Fade near the source (window heights)');
add(rays, 'rayCount', 1, 80, 0.5).name('Beams (how fine)');
add(rays, 'rayContrast', 0.2, 8, 0.01).name('Beam sharpness');
add(rays, 'rayVariation', 0, 1, 0.01).name('Beam variation');
add(rays, 'rayBreakup', 0, 1.5, 0.01).name('Broken along their length');
add(rays, 'rayHaze', 0, 1, 0.01).name('Haze between the beams');
add(rays, 'rayDrift', -1, 1, 0.001).name('Drift across (beams a second)');
add(rays, 'rayShimmer', 0, 2, 0.005).name('Shimmer (changes a second)');
add(rays, 'rayFlowReverse').name('Reverse the flow (toward the source)');
add(rays, 'rayFlicker', 0, 1, 0.01).name('Flicker (strength breathing)');
add(rays, 'rayFlickerSpeed', 0, 4, 0.01).name('Flicker speed');
add(rays, 'raySway', 0, 20, 0.1).name('Sway (degrees)');
add(rays, 'raySwaySpeed', 0, 2, 0.01).name('Sway speed');
add(rays, 'rayFollow', -0.5, 0.5, 0.005).name('Follows the cursor (window heights)');
add(rays, 'rayDust', 0, 2, 0.01).name('Dust in the beams');
add(rays, 'rayDustSize', 0.5, 6, 0.1).name('Dust size (css px)');
add(rays, 'rayDustDensity', 0, 1, 0.01).name('Dust amount');
add(rays, 'rayDustSpeed', -0.3, 0.3, 0.001).name('Dust drift (window heights a second)');
rays.close();
{
  const handles = createRayHandles({
    params,
    set(values) {
      Object.assign(params, values);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      save();
    },
    visible: () => !gui._closed && !rays._closed,
  });
  const loop = () => { handles.layout(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}

const vg = gui.addFolder('Blur and grain (vignette)');
add(vg, 'vigOn').name('On');
add(vg, 'vigWhere', VIG_WHERE).name('Effect');
add(vg, 'vigTarget', STILL_ASCII_TARGETS).name('Applies to');
add(vg, 'vigTargetInvert').name('Everything but that');
add(vg, 'vigSpill').name('Spills past its shape');
add(vg, 'vigView').name('Show the mask');
add(vg, 'vigAmount', 0, 1, 0.01).name('Amount');
add(vg, 'vigBlur', 0, 80, 0.5).name('Blur (css px)');
add(vg, 'vigNoise', 0, 1, 0.01).name('Grain');
add(vg, 'vigNoiseSize', 0.5, 8, 0.1).name('Grain size');
add(vg, 'vigNoiseRate', 0, 60, 1).name('Grain a second');
add(vg, 'vigNoiseColor', 0, 1, 0.01).name('Grain colour');
add(vg, 'vigScatter', 0, 60, 0.5).name('Diffuse distance');
add(vg, 'vigScatterMode', VIG_SCATTER_MODES).name('Diffuse mode');
add(vg, 'vigScatterSize', 1, 12, 0.5).name('Diffuse clump size');
add(vg, 'vigScatterRate', 0, 60, 1).name('Diffuse a second');
add(vg, 'vigX', -0.2, 1.2, 0.001).name('Centre across');
add(vg, 'vigY', -0.2, 1.2, 0.001).name('Centre down');
add(vg, 'vigWidth', 0.01, 2, 0.001).name('Half width');
add(vg, 'vigHeight', 0.01, 2, 0.001).name('Half height');
add(vg, 'vigAngle', -180, 180, 1).name('Turn');
add(vg, 'vigSoft', 0, 3, 0.01).name('Edge softness');
add(vg, 'vigCurve', 0.2, 4, 0.01).name('Edge curve');
vg.close();
{
  const handles = createVignetteHandles({
    params,
    set(values) {
      Object.assign(params, values);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      save();
    },
    visible: () => !gui._closed && !vg._closed,
  });
  const loop = () => { handles.layout(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}

const bg = gui.addFolder('Background');
color(bg, 'bgColor', 'Base');
color(bg, 'bgGlow', 'Glow');
add(bg, 'bgGlowAmount', 0, 1, 0.01).name('Glow amount');
add(bg, 'bgGlowX', -0.5, 1.5, 0.01).name('Glow across');
add(bg, 'bgGlowY', -0.5, 1.5, 0.01).name('Glow down');
add(bg, 'bgGlowSize', 0.05, 3, 0.01).name('Glow size');
add(bg, 'bgGlowFalloff', 0.1, 5, 0.05).name('Glow falloff');
add(bg, 'dither', 0, 4, 0.1).name('Dither (levels)');
const fl = gui.addFolder('Flowing gradient');
add(fl, 'bgFlowOn').name('On');
add(fl, 'bgFlowAmount', 0, 1, 0.01).name('Amount');
color(fl, 'bgFlowColor1', 'Colour 1 (low)');
color(fl, 'bgFlowColor2', 'Colour 2 (peak)');
add(fl, 'bgFlowMax', 0.05, 2, 0.01).name('Peak reaches colour 2 at');
add(fl, 'bgFlowSpeed', 0, 2, 0.01).name('Cloud speed');
add(fl, 'bgFlowShape', ['edge', 'ridge']).name('Shape');
add(fl, 'bgFlowPeak', -0.5, 1.5, 0.01).name('Light line across');
add(fl, 'bgFlowPeakY', -0.5, 1.5, 0.01).name('Light line down');
add(fl, 'bgFlowAngle', -90, 90, 1).name('Light line angle');
add(fl, 'bgFlowSpread', -4, 4, 0.01).name('Spread (window heights)');
add(fl, 'bgFlowVertical', 0, 1, 0.01).name('Falls off toward the top');
add(fl, 'bgCloudAmount', 0, 1, 0.01).name('Clouds');
color(fl, 'bgCloudColor', 'Cloud light');
add(fl, 'bgCloudSize', 0.2, 4, 0.01).name('Cloud size');
add(fl, 'bgCloudCover', 0, 1, 0.01).name('Cloud cover');
add(fl, 'bgCloudSoft', 0, 1, 0.01).name('Cloud softness');
add(fl, 'bgCloudDetail', 0, 1, 0.01).name('Cloud detail');
add(fl, 'bgCloudDriftX', -0.5, 0.5, 0.01).name('Drift across');
add(fl, 'bgCloudDriftY', -0.5, 0.5, 0.01).name('Drift down');
add(fl, 'bgCloudChange', 0, 1, 0.01).name('Change of shape');
add(fl, 'bgCloudInShadow', 0, 1, 0.01).name('Clouds in the shadow');


const asciiFolders = [];
for (let n = 1; n <= ASCII_LAYERS; n++) {
  const f = gui.addFolder(`ASCII layer ${n}`);
  asciiFolders[n] = f;
  const k = (name) => `ascii${n}${name}`;
  add(f, k('On')).name('On');
  add(f, k('Target'), STILL_ASCII_TARGETS).name('Where');
  add(f, k('InvertMask')).name('Everywhere but there');
  add(f, k('KeepOffGlass')).name('Keep off the visor glass');
  add(f, k('Edge'), STILL_ASCII_EDGES).name('Mask edge');
  add(f, k('Opacity'), 0, 1, 0.01).name('Opacity');
  add(f, k('Blend'), STILL_ASCII_BLENDS).name('Blend');
  add(f, k('Effect'), 0, 1, 0.01).name('Effect');
  add(f, k('Backing'), 0, 1, 0.01).name('Backing');
  add(f, k('Tones'), STILL_ASCII_TONES).name('Tones');
  add(f, k('ToneFrom'), 0, 1, 0.01).name('Tones from');
  add(f, k('ToneTo'), 0, 1, 0.01).name('Tones fully at');
  add(f, k('HeatMask'), 0, 1, 0.01).name('Heat mask');
  add(f, k('HeatBend'), 0, 60, 0.5).name('Heat bend (px)');
  add(f, k('HeatSize'), 20, 800, 1).name('Heat column width');
  add(f, k('HeatStretch'), 0.5, 10, 0.1).name('Heat column height');
  add(f, k('HeatRise'), -1, 2, 0.01).name('Heat rise');
  add(f, k('HeatCover'), 0, 1, 0.01).name('Heat cover');
  add(f, k('HeatSoft'), 0.01, 1, 0.01).name('Heat softness');
  add(f, k('HeatChange'), 0, 4, 0.01).name('Heat churn');
  add(f, k('HeatRipple'), 0.5, 12, 0.1).name('Heat ripples');
  add(f, k('HeatSource'), STILL_HEAT_SOURCES).name('Heat from');
  add(f, k('HeatX'), -0.2, 1.2, 0.01).name('Heat point across');
  add(f, k('HeatY'), -0.2, 1.2, 0.01).name('Heat point down');
  add(f, k('HeatAngle'), -180, 180, 1).name('Heat flows toward');
  add(f, k('HeatReach'), 0.05, 3, 0.01).name('Plume reach');
  add(f, k('HeatWidth'), 0.005, 1, 0.005).name('Plume width');
  add(f, k('HeatSpread'), 0, 2, 0.01).name('Plume spread');
  add(f, k('SweepMode'), STILL_SWEEP_MODES).name('Sweep');
  add(f, k('SweepPos'), 0, 1, 0.005).name('Sweep position');
  add(f, k('SweepFrom'), 0, 1, 0.01).name('Sweep from (rise)');
  add(f, k('SweepTo'), 0, 1, 0.01).name('Sweep to (rise)');
  add(f, k('SweepLoop'), 0.2, 20, 0.1).name('Sweep loop (s)');
  add(f, k('SweepBounce')).name('Loop there and back');
  add(f, k('SweepAngle'), -180, 180, 1).name('Sweep toward (deg)');
  add(f, k('SweepSide'), STILL_SWEEP_SIDES).name('Glyphs');
  add(f, k('SweepSoft'), 0, 0.5, 0.005).name('Sweep softness');
  add(f, k('SweepRagged'), 0, 0.5, 0.005).name('Sweep ragged');
  add(f, k('SweepBand'), 0, 0.5, 0.005).name('Sweep live band');
  add(f, k('SweepScramble'), 0, 60, 0.5).name('Band scramble');
  add(f, k('SweepGlow'), 0, 3, 0.05).name('Band glow');
  add(f, k('Chars')).name('Characters');
  add(f, k('Size'), 3, 60, 0.5).name('Cell height');
  add(f, k('Aspect'), 0.2, 2, 0.01).name('Cell width');
  add(f, k('Bold')).name('Bold');
  add(f, k('Black'), 0, 1, 0.01).name('Black point');
  add(f, k('White'), 0, 1, 0.01).name('White point');
  add(f, k('Gamma'), 0.2, 3, 0.01).name('Gamma');
  add(f, k('InvertLevels')).name('Invert brightness');
  add(f, k('Cutoff'), 0, 1, 0.01).name('Cutoff');
  add(f, k('DepthMix'), 0, 1, 0.01).name('Depth mix');
  add(f, k('DepthBlack'), 0, 1, 0.01).name('Depth black (far)');
  add(f, k('DepthWhite'), 0, 1, 0.01).name('Depth white (near)');
  add(f, k('DepthInvert')).name('Depth inverted');
  add(f, k('DepthEdge'), 0, 1, 0.01).name('Depth outlines');
  add(f, k('DepthEdgeGain'), 1, 60, 0.5).name('Outline gain');
  color(f, k('Color'), 'Ink');
  add(f, k('Footage'), 0, 1, 0.01).name('Colour from the picture');
  add(f, k('Dim'), 0, 1, 0.01).name('Dimmed cells');
  add(f, k('DimLevel'), 0, 1, 0.01).name('Dimmed brightness');
  add(f, k('Flicker'), 0, 1, 0.01).name('Flicker');
  add(f, k('Rate'), 0, 30, 0.5).name('Changes a second');
  f.close();
}

add(gui, 'view', VIEWS).name('View');
gui.add({
  copy() {
    const lines = Object.entries(params).map(([k, v]) => `  ${k}: ${JSON.stringify(v).replace(/"/g, "'")},`).join('\n');
    navigator.clipboard?.writeText(lines);
  },
}, 'copy').name('Copy settings');
gui.add({
  reset() {
    Object.assign(params, defaults);
    localStorage.removeItem(STORE);
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
    still.update();
  },
}, 'reset').name('Reset to defaults');
gui.close();

// The heat haze's start (filled) and end (hollow), draggable on screen while Heat haze is open.
{
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('data-hero-ignore', '');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:50;pointer-events:none;overflow:visible';
  svg.innerHTML = '<line stroke="#8f84ff" stroke-width="1.4" stroke-dasharray="4 4"/>'
    + '<circle data-end="start" r="7" fill="#fff" stroke="#6d5ce7" stroke-width="2" style="pointer-events:all;cursor:grab"/>'
    + '<circle data-end="end" r="7" fill="rgba(0,0,0,0.01)" stroke="#fff" stroke-width="2" style="pointer-events:all;cursor:grab"/>';
  document.body.appendChild(svg);
  const line = svg.querySelector('line');
  const dot = (end) => svg.querySelector(`[data-end="${end}"]`);
  const keys = { start: ['hazeX', 'hazeY'], end: ['hazeEndX', 'hazeEndY'] };
  const layout = () => {
    const show = params.hazeOn && !hz._closed && !gui._closed;
    svg.style.display = show ? '' : 'none';
    if (show) {
      const inX = (v) => Math.min(innerWidth - 9, Math.max(9, v)), inY = (v) => Math.min(innerHeight - 9, Math.max(9, v));
      const sx = inX(params.hazeX * innerWidth), sy = inY(params.hazeY * innerHeight);
      const ex = inX(params.hazeEndX * innerWidth), ey = inY(params.hazeEndY * innerHeight);
      line.setAttribute('x1', sx); line.setAttribute('y1', sy);
      line.setAttribute('x2', ex); line.setAttribute('y2', ey);
      dot('start').setAttribute('cx', sx); dot('start').setAttribute('cy', sy);
      dot('end').setAttribute('cx', ex); dot('end').setAttribute('cy', ey);
    }
    requestAnimationFrame(layout);
  };
  requestAnimationFrame(layout);
  Object.entries(keys).forEach(([end, [kx, ky]]) => dot(end).addEventListener('pointerdown', (event) => {
    event.preventDefault();
    const el = event.currentTarget;
    el.setPointerCapture(event.pointerId);
    const clamp = (v) => Math.round(Math.min(1.2, Math.max(-0.2, v)) * 1000) / 1000;
    const offX = event.clientX - params[kx] * innerWidth, offY = event.clientY - params[ky] * innerHeight;
    const move = (e) => {
      params[kx] = clamp((e.clientX - offX) / innerWidth);
      params[ky] = clamp((e.clientY - offY) / innerHeight);
      hz.controllersRecursive().forEach((c) => c.updateDisplay());
      save();
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }));
}

// The ASCII sweeps' direction (arrow tips) and, in position mode, their fronts, while a layer's folder is open.
{
  const handles = createSweepHandles({
    params,
    set(values) {
      Object.assign(params, values);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      save();
    },
    visible: (i) => !gui._closed && asciiFolders[i] && !asciiFolders[i]._closed,
  });
  const loop = () => { handles.layout(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
