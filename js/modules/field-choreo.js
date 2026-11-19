/**
 * Field choreography (FIELD-BRIEF.md): turns where the scroll is into the field's state
 *
 * Keyframes sit at points along the scroll, two per scene: A at its start and B at its
 * halfway mark (keys 'N-before' and 'N-after'; the intro, the screen before the pin, has
 * 'intro' and 'intro-after'). Progressive: a keyframe that isn't set shows the one before it,
 * so an unset A carries the previous B across the slide change (a slide's last frame is the
 * next slide's first) until it's given values of its own. Marks are extra keyframes placed anywhere inside a slide (`at`, a share of the
 * slide's stretch). The field heads for the last keyframe the scroll has passed; whenever
 * that changes it travels there, starting from wherever it is, so nothing jumps.
 *
 * Steps: any keyframe but the intro can hold in-between steps, passed through in order on the
 * way into it, each with its own time and ease, all played as one sequence when the scroll
 * crosses the keyframe's point. Scrolling back plays that sequence in reverse (the same
 * times, the eases backwards) to the keyframe before. A sequence turned around midway
 * reverses from where it is. Scrolling past several keyframes at once goes straight through
 * the steps of the one it lands on.
 *
 * Keyframes and steps hold every control except GLOBAL_KEYS (see field.js). An unset keyframe
 * copies the one before it, and the first one copies the field's own values, so nothing moves
 * until keyframes are set. They're stored with the field's settings in field-settings.json:
 *   "keyframes": {
 *     "1-after": { "values": {...}, "duration": 1.2, "ease": "power2.inOut",
 *                  "steps": [{ "values": {...}, "duration": 0.6, "ease": "power2.out" }] },
 *     "m1-1":    { "slide": 1, "at": 0.25, "values": {...}, "duration": 1, "ease": "sine.inOut" }
 *   }
 * (slide counts from 1, as in the labels).
 */

import * as THREE from 'three';
import { gsap, reducedMotion } from '../core/setup.js';
import { GLOBAL_KEYS } from './field.js';

export const EASES = ['none', 'power1.inOut', 'power2.inOut', 'power3.inOut', 'power2.out', 'power3.out', 'sine.inOut', 'expo.inOut', 'hop', 'hop2', 'settle', 'unfurl'];
export const ARRIVAL = { duration: 1.2, ease: 'power2.inOut' };

const isColor = (v) => typeof v === 'string' && v.startsWith('#');
const MIN_AT = 0.01;
const MAX_AT = 0.99;

export function createChoreo(field, data = {}) {
  const keyframes = data.keyframes || {};
  const slides = data.slides || 4;
  const triggerAt = data.triggerAt ?? 0.5;
  let following = true;            // false while the panel is editing a keyframe
  let current = null;              // the keyframe the field is heading for
  let value = -1;                  // the carousel's progress, 0 to 1; -1 to 0 through the intro (as it scrolls into view)
  let seq = null;                  // the sequence playing: { tween, a, b } (the keyframes at its two ends)

  const own = (values) => Object.fromEntries(Object.entries(values).filter(([k]) => !GLOBAL_KEYS.includes(k)));
  const isMark = (key) => typeof keyframes[key]?.at === 'number';

  // Every keyframe in scroll order: { key, label, slide (from 0; -1 for the intro), at, pos, mark }.
  let order = [];
  function sort() {
    // The intro is a scene of its own (the screen before the pin), in two parts like a slide:
    // Intro A at its start and Intro B at its halfway mark. (Labels: A is a scene's first part,
    // its Before; B its second, its After. The keys keep the old names.)
    const list = [
      { key: 'intro', label: 'Intro A', slide: -1, at: 0, pos: -1, mark: false },
      { key: 'intro-after', label: 'Intro B', slide: -1, at: triggerAt, pos: triggerAt - 1, mark: false },
    ];
    // Every slide has an A (its start) and a B (its halfway mark). Progressive: a keyframe that
    // isn't set shows the one before it, so an unset A carries the previous B across the slide
    // change, and nothing changes there until the A is given values of its own.
    for (let s = 0; s < slides; s++) {
      list.push({ key: `${s + 1}-before`, label: `${s + 1}A`, slide: s, at: 0, pos: s, mark: false });
      list.push({ key: `${s + 1}-after`, label: `${s + 1}B`, slide: s, at: triggerAt, pos: s + triggerAt, mark: false });
    }
    for (const [key, k] of Object.entries(keyframes)) {
      if (!isMark(key)) continue;
      // Slide 0 is the intro: the screen of scroll before the carousel pins (pos -1 to 0).
      if (k.slide === 0) {
        list.push({ key, label: `Intro at ${Math.round(k.at * 100)}%`, slide: -1, at: k.at, pos: k.at - 1, mark: true });
        continue;
      }
      const s = Math.min(slides - 1, Math.max(0, (k.slide || 1) - 1));
      list.push({ key, label: `${s + 1} at ${Math.round(k.at * 100)}%`, slide: s, at: k.at, pos: s + k.at, mark: true });
    }
    // Stable: at the same point, the fixed keyframe comes first.
    order = list.sort((x, y) => x.pos - y.pos || x.mark - y.mark);
  }
  sort();

  const indexOf = (key) => order.findIndex((stop) => stop.key === key);

  // The keyframe for a progress: the last one whose point the scroll has passed. Through the
  // intro (v from -1 to 0) only intro keyframes count; 1 Before needs the carousel started.
  function keyAt(v) {
    const p = v > 0 ? v * slides : v;
    let key = 'intro';
    for (const stop of order) if (stop.pos <= p && (v > 0 || stop.pos < 0)) key = stop.key;
    return key;
  }

  // A keyframe's values, filled in from the ones before it where it isn't set (and, before any
  // set keyframe, from what the field shows now).
  function resolve(key) {
    let values = own(field.state);
    for (const { key: name } of order) {
      if (keyframes[name]?.values) values = { ...values, ...keyframes[name].values };
      if (name === key) break;
    }
    return values;
  }

  const arrival = (key) => ({ ...ARRIVAL, ...(keyframes[key] || {}) });
  const steps = (key) => keyframes[key]?.steps || [];
  const stepValues = (key, i) => ({ ...resolve(order[indexOf(key) - 1]?.key ?? key), ...(steps(key)[i]?.values || {}) });

  // Room for the largest grid any keyframe or step uses, so a glide never rebuilds the grid partway.
  function reserve() {
    let columns = field.state.columns;
    let rows = field.state.rows;
    const take = (values) => {
      if (values?.columns) columns = Math.max(columns, values.columns);
      if (values?.rows) rows = Math.max(rows, values.rows);
    };
    for (const k of Object.values(keyframes)) {
      take(k.values);
      (k.steps || []).forEach((step) => take(step.values));
    }
    field.reserve(columns, rows);
  }
  reserve();

  // Mix two sets of values.
  const ca = new THREE.Color();
  const cb = new THREE.Color();
  function mix(from, to, t) {
    const next = {};
    for (const k of Object.keys(to)) {
      const f = from[k];
      const v = to[k];
      if (typeof v === 'number' && typeof f === 'number') next[k] = f + (v - f) * t;
      else if (isColor(v) && isColor(f)) next[k] = `#${ca.set(f).lerp(cb.set(v), t).getHexString()}`;
      else next[k] = t < 0.5 ? f : v; // choices and on/off switch halfway
    }
    return next;
  }

  /* Play through points P0..Pn: segment i runs from P(i-1) to Pi over legs[i-1] ({ duration,
     ease }). One tween runs the whole time line with no ease of its own; each segment eases
     itself, so played backwards every segment runs its ease backwards too. `backward` starts it
     at the end and plays it to the start. a and b name the keyframes at P0 and Pn. */
  function play(points, legs, { backward = false, a = null, b = null } = {}) {
    seq?.tween.kill();
    seq = null;
    const ends = legs.reduce((list, leg) => [...list, (list.at(-1) || 0) + Math.max(0.0001, leg.duration || 0)], []);
    const total = ends.at(-1);
    const eases = legs.map((leg) => gsap.parseEase(leg.ease) || ((t) => t));
    const apply = (time) => {
      let i = 0;
      while (i < ends.length - 1 && time > ends[i]) i++;
      const start = i ? ends[i - 1] : 0;
      const t = Math.min(1, Math.max(0, (time - start) / (ends[i] - start)));
      field.set(mix(points[i], points[i + 1], eases[i](t)));
    };
    if (reducedMotion) {
      apply(backward ? 0 : total);
      return;
    }
    const clock = { time: 0 };
    const tween = gsap.to(clock, { time: total, duration: total, ease: 'none', paused: true, onUpdate: () => apply(clock.time) });
    if (backward) {
      tween.progress(1);
      tween.reverse();
    } else tween.play();
    seq = { tween, a, b };
  }

  // Straight to a keyframe from wherever the field is, at the keyframe's own speed.
  function glide(key) {
    play([own(field.state), resolve(key)], [arrival(key)], { b: key });
  }

  // The sequence that leads into a keyframe: its steps, then the keyframe itself.
  function sequenceInto(key) {
    const list = steps(key);
    return {
      points: [...list.map((_, i) => stepValues(key, i)), resolve(key)],
      legs: [...list.map((step) => ({ ...ARRIVAL, ...step })), arrival(key)],
    };
  }

  // From the keyframe the field was heading for to a new one.
  function travel(from, to) {
    // Turned around during a sequence: run it back (or on again) from where it is.
    if (seq?.tween.isActive() && from && (to === seq.a || to === seq.b)) {
      if (to === seq.a) seq.tween.reverse();
      else seq.tween.play();
      return;
    }
    const i = indexOf(from);
    const j = indexOf(to);
    if (i < 0 || j < 0) {
      glide(to);
      return;
    }
    if (j > i) {
      // Forwards: through the steps into the new keyframe.
      const { points, legs } = sequenceInto(to);
      play([own(field.state), ...points], legs, { a: from, b: to });
    } else {
      // Backwards: the sequence leading out of the new keyframe, played in reverse.
      const next = order[j + 1].key;
      const { points, legs } = sequenceInto(next);
      points[points.length - 1] = own(field.state);
      play([resolve(to), ...points], legs, { backward: true, a: to, b: from });
    }
  }

  // After keyframes are added, moved or removed.
  function changed() {
    sort();
    reserve();
  }

  return {
    keyframes,
    resolve,
    arrival,
    steps,
    stepValues,
    get stops() { return order; },
    get current() { return current; },
    get following() { return following; },
    get value() { return value; },
    get playing() { return Boolean(seq?.tween.isActive()); },
    isMark,
    // The carousel's progress changed: head for the matching keyframe, if it's a new one.
    update(next) {
      value = next;
      const key = keyAt(next);
      if (key === current) return;
      const from = current;
      current = key;
      if (following) travel(from, key);
    },
    // Panel: stop or resume following the scroll (resuming glides to where the scroll is).
    follow(on) {
      following = on;
      if (on && current) glide(current);
      else seq?.tween.kill();
    },
    // Panel: show a keyframe (or one of its steps) as it is, right away.
    show(key, step = null) {
      seq?.tween.kill();
      field.set(step === null ? resolve(key) : stepValues(key, step));
    },
    // Panel: play the sequence into a keyframe from the keyframe before it (or back out of it).
    preview(key, backward = false) {
      const j = indexOf(key);
      if (j < 1) return;
      const before = order[j - 1].key;
      const { points, legs } = sequenceInto(key);
      play([resolve(before), ...points], legs, { backward, a: before, b: key });
    },
    // Panel: store values into a keyframe.
    set(key, values) {
      keyframes[key] = { ...arrival(key), ...(keyframes[key] || {}), values: own(values) };
      reserve();
    },
    setArrival(key, settings) {
      keyframes[key] = { ...arrival(key), ...(keyframes[key] || {}), ...settings };
    },
    // Panel: steps, each { values, duration, ease }.
    addStep(key, values) {
      keyframes[key] = { ...arrival(key), ...(keyframes[key] || {}) };
      keyframes[key].steps = [...steps(key), { ...ARRIVAL, values: own(values) }];
      reserve();
      return keyframes[key].steps.length - 1;
    },
    setStep(key, i, settings) {
      const list = steps(key);
      if (!list[i]) return;
      if (settings.values) settings = { ...settings, values: own(settings.values) };
      list[i] = { ...list[i], ...settings };
      reserve();
    },
    moveStep(key, i, by) {
      const list = steps(key);
      const j = i + by;
      if (!list[i] || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    },
    removeStep(key, i) {
      const list = steps(key);
      list.splice(i, 1);
      if (!list.length) delete keyframes[key].steps;
      reserve();
    },
    // Panel: marks, extra keyframes inside a slide. `slide` counts from 0 here; -1 is the intro.
    addMark(slide, at, values) {
      let n = 1;
      while (keyframes[`m${slide + 1}-${n}`]) n++;
      const key = `m${slide + 1}-${n}`;
      keyframes[key] = { ...ARRIVAL, slide: slide + 1, at: Math.min(MAX_AT, Math.max(MIN_AT, at)), values: own(values) };
      changed();
      return key;
    },
    moveMark(key, at) {
      if (!isMark(key)) return;
      keyframes[key].at = Math.min(MAX_AT, Math.max(MIN_AT, at));
      changed();
    },
    removeMark(key) {
      if (!isMark(key)) return;
      delete keyframes[key];
      changed();
      if (current === key) current = keyAt(value);
    },
    // Where the page is, as a slide (from 0) and a share of it; null above the carousel.
    where() {
      if (value <= 0) return { slide: -1, at: value + 1 }; // in the intro
      const p = Math.min(value * slides, slides - 0.0001);
      return { slide: Math.floor(p), at: p - Math.floor(p) };
    },
    // Panel: one control's value into a keyframe ('1-after') or one of its steps ('1-after#0').
    // A keyframe that wasn't set gets just this value; the rest still come from the ones before.
    setValue(target, name, value) {
      if (!target || GLOBAL_KEYS.includes(name)) return;
      const [key, step] = target.split('#');
      if (step !== undefined) {
        const list = steps(key);
        const i = +step;
        if (!list[i]) return;
        list[i] = { ...list[i], values: { ...(list[i].values || {}), [name]: value } };
      } else {
        const k = keyframes[key] || {};
        keyframes[key] = { ...arrival(key), ...k, values: { ...(k.values || {}), [name]: value } };
      }
      if (name === 'columns' || name === 'rows') reserve();
    },
    // Panel: replace every keyframe (restoring a working copy).
    load(next = {}) {
      Object.keys(keyframes).forEach((key) => delete keyframes[key]);
      Object.assign(keyframes, next);
      changed();
      current = keyAt(value);
      if (following && current) glide(current);
    },
    toJSON() {
      return { keyframes };
    },
  };
}
