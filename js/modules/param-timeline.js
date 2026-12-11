/**
 * Setting keyframes for the effects timeline
 * Besides an effect's strength (hero-glitch.js), a sequence on the effects timeline can key any
 * numeric setting of the hero's effect layers: hero-glitch.js (every effect, the visor masks and
 * light layers), the ASCII, bitmap and glitch field layers, and the grain. Its track sits in the
 * same `timeline` object under the id 'prop:<source>.<key>' (PARAM_SOURCES names the sources),
 * with keys in the setting's own units: { t, v, ease } as for strength.
 *
 * While a sequence with such tracks plays (or is previewed), each keyed setting follows its
 * curve; the value it had before is kept as its base and comes back when the sequence ends, or
 * when its track is removed, crossfading over FADE seconds like the strength curves. The base is
 * what Save writes (baseParams), so animation never overwrites the module files.
 *
 * init() must run before the effect modules' own ticks are added (it also prioritizes its tick),
 * so every frame is drawn with the animated values.
 */

import { gsap } from '../core/setup.js';
import { sequence, sequenceTime } from './hero-video.js';
import { timeline, curveAt, params as glitch, requestDraw } from './hero-glitch.js';
import { params as ascii } from './ascii-layer.js';
import { params as bitmap } from './bitmap-layer.js';
import { params as field } from './glitch-field.js';
import { params as noise } from './hero-noise.js';
import { params as asciiSweep } from './ascii-sweep.js';
import { params as asciiBackdrop } from './ascii-backdrop.js';
import { params as pixelSweep } from './pixel-sweep.js';
import { params as coverDissolve } from './cover-dissolve.js';
import { params as pageExit } from './page-exit.js';
import { params as dormant, keyed as dormantKeyed } from './hero-dormant.js';
import { params as depthStill } from './depth-still.js';

// The sweeps and the cover dissolve too (2026-11-29, Jesse); their modules read params each tick.
// And the Portfolio transition (page-exit.js), keyed on its own tab.
// The dormant still and its rise (2026-12-08, Jesse): keyed on the Intro tab.
export const PARAM_SOURCES = { glitch, ascii, bitmap, field, noise, asciiSweep, pixelSweep, coverDissolve, asciiBackdrop, pageExit, dormant, depthStill };
const FADE = 0.2; // seconds a setting crossfades over when the sequence changes

export const propId = (source, key) => `prop:${source}.${key}`;
export function parseProp(id) {
  const match = /^prop:(\w+)\.(\w+)$/.exec(id);
  return match && PARAM_SOURCES[match[1]] ? { source: match[1], key: match[2] } : null;
}

const base = new Map(); // id -> the setting's value without animation

/* Muted tracks (2026-11-30, Jesse: an eye on each keyed setting on the timeline): '<sequence>|<id>'.
   A muted track keeps its keys but is skipped, so the setting sits at its base value. Kept by the
   tuning panel (localStorage), not saved to the timeline file. */
export const muted = new Set();
export const muteId = (name, id) => `${name}|${id}`;

/* Whether a setting is being animated right now. */
export function isAnimated(source, key) {
  return base.has(propId(source, key));
}

/* A setting's value without animation. */
export function baseValue(source, key) {
  const id = propId(source, key);
  return base.has(id) ? base.get(id) : PARAM_SOURCES[source]?.[key];
}

/* Changes a setting's value without animation: the base while it is animated (it shows again
   once the sequence ends), otherwise the setting itself. */
export function setBase(source, key, value) {
  const id = propId(source, key);
  if (base.has(id)) base.set(id, value);
  else if (PARAM_SOURCES[source]) PARAM_SOURCES[source][key] = value;
}

/* A copy of a source's params with base values in place of animated ones, for Save. */
export function baseParams(source, params) {
  const copy = { ...params };
  base.forEach((value, id) => {
    const prop = parseProp(id);
    if (prop && prop.source === source) copy[prop.key] = value;
  });
  return copy;
}

/* Adds a key to a setting's track in `name` (a sequence) at `time`, or replaces the key within
   0.02s of it. Makes the track if there is none. */
export function recordKey(name, source, key, value, time) {
  const id = propId(source, key);
  const tracks = (timeline[name] ??= {});
  const keys = (tracks[id] ??= []);
  time = Math.round(time * 100) / 100;
  const near = keys.find((k) => Math.abs(k.t - time) < 0.02);
  if (near) near.v = value;
  else keys.push({ t: time, v: value, ease: 'power1.inOut' });
  keys.sort((a, b) => a.t - b.t);
}

let lastName = null;
let lastStart = null;
let lastPreview = false;
let fadeStart = -Infinity;
let fadeFrom = new Map();

function tick() {
  const now = gsap.ticker.time;
  const previewing = sequence.preview !== null && sequence.preview !== undefined;
  // A new sequence (or a preview starting or stopping): fade from the values on screen now.
  // A preview shows its curves exactly, with no fade.
  if (sequence.name !== lastName || sequence.start !== lastStart || previewing !== lastPreview) {
    lastName = sequence.name;
    lastStart = sequence.start;
    lastPreview = previewing;
    fadeFrom = new Map();
    base.forEach((value, id) => {
      const prop = parseProp(id);
      if (prop) fadeFrom.set(id, PARAM_SOURCES[prop.source][prop.key]);
    });
    fadeStart = previewing ? -Infinity : now;
  }
  const clock = sequenceTime(now); // scroll distance on the Scroll tab, else seconds
  const tracks = sequence.name ? timeline[sequence.name] : null;

  // Settings keyed in this sequence: keep their base the first time they animate.
  const active = new Set();
  if (tracks) {
    Object.entries(tracks).forEach(([id, keys]) => {
      if (!keys?.length || muted.has(muteId(sequence.name, id))) return;
      const prop = parseProp(id);
      if (!prop) return;
      const params = PARAM_SOURCES[prop.source];
      const current = base.has(id) ? base.get(id) : params[prop.key];
      if (typeof current !== 'number') return;
      if (!base.has(id)) base.set(id, current);
      active.add(id);
    });
  }

  const fading = now - fadeStart < FADE;
  const k = fading ? (now - fadeStart) / FADE : 1;
  const mix = k * k * (3 - 2 * k);
  let glitchChanged = false;
  base.forEach((value, id) => {
    const { source, key } = parseProp(id);
    const params = PARAM_SOURCES[source];
    let target = active.has(id) ? curveAt(tracks[id], clock) : value;
    if (fading && fadeFrom.has(id)) target = fadeFrom.get(id) + (target - fadeFrom.get(id)) * mix;
    if (params[key] !== target) {
      params[key] = target;
      if (source === 'glitch') glitchChanged = true;
    }
    // No longer keyed and faded back: it is plain again.
    if (!active.has(id) && !fading) {
      params[key] = value;
      base.delete(id);
    }
  });
  // hero-glitch.js only redraws on its own while an effect moves; ask for this frame.
  if (glitchChanged) requestDraw();
}

export function init() {
  dormantKeyed.animated = (key) => isAnimated('dormant', key);
  gsap.ticker.add(tick, false, true); // first in the frame, before the effects draw
}
