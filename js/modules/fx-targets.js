/**
 * Section effects
 * Lays WebGL layer effects over any element marked with `data-fx`. Each target can run any of
 * the LAYERS, alone or stacked:
 *
 *   <section class="case-hero" data-fx="field">
 *   <div data-fx="field, bitmap" data-fx-name="footer-band">
 *   <figure data-fx>   (marked, with no effect chosen yet: pick them in the panel)
 *
 * Each target is named by `data-fx-name`, else its first class, else its position on the page.
 * The attribute's list is only the starting choice; once the panel saves, fx-targets.json (next
 * to this file) holds which effects each target runs and every effect's own settings: its
 * module's `params` plus On, Driven by, Opacity and Blend, starting from the hero's values with
 * the drive on "in view".
 *
 * Every effect gets its own canvas under the element's content and over its background, in
 * LAYERS order (the element gets `position: relative` if it had none, and `isolation: isolate`),
 * blending with the element's background. A canvas only gets a
 * WebGL context once its effect first has strength, and only draws while on screen with
 * strength above 0. Browsers allow about 16 WebGL contexts per page, so keep it to a handful.
 * The bitmap rebuilds the first image or video inside the element, or a drifting noise if
 * there is none.
 *
 * Drives (TARGET_DRIVES) are measured on each element, never from the hero video, so they work on
 * any page and every target reacts to its own situation: see driveValue below. Under reduced
 * motion targets stay off.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { params as heroField, createFieldRenderer } from './glitch-field.js';
import { params as heroBitmap, createBitmapRenderer } from './bitmap-layer.js';

/* What can drive a section effect, each measured on that section:
   always: full strength.
   in view: how much of the element is on screen.
   scroll position: peaks with the element centred on screen, 0 once it's off.
   scroll speed: how fast the page scrolls (full at FULL_SCROLL_SPEED) while the element shows.
   hover: full while the pointer is over it.
   cursor: how fast the pointer moves over it (full at FULL_CURSOR_SPEED). */
export const TARGET_DRIVES = ['always', 'in view', 'scroll position', 'scroll speed', 'hover', 'cursor'];
export const SETTINGS_FILE = 'fx-targets.json';

/* The layer effects a target can run, bottom of the stack first. `create` makes the renderer
   for a target's canvas (null if WebGL fails); `draw` renders one frame. */
export const LAYERS = [
  {
    value: 'field',
    label: 'Glitch field',
    defaults: heroField,
    create: (canvas) => createFieldRenderer(canvas),
    draw: (layer, level, dt) => {
      layer.time += dt * layer.params.speed;
      layer.renderer.draw(layer.params, level, layer.time);
    },
  },
  {
    value: 'bitmap',
    label: 'Bitmap',
    defaults: heroBitmap,
    create: (canvas, element) => createBitmapRenderer(canvas, element.querySelector('img, video')),
    draw: (layer, level, dt) => {
      // A playing video inside the element has a new frame most ticks.
      const source = layer.source;
      if (source instanceof HTMLVideoElement && source.currentTime !== layer.sourceTime) {
        layer.sourceTime = source.currentTime;
        layer.renderer.markDirty();
      }
      layer.renderer.draw(layer.params, level, dt);
    },
  },
];

const DRIVE_EASE = 0.15; // seconds, roughly, for each reading to catch up
const FULL_SCROLL_SPEED = 2000; // css px per second
const FULL_CURSOR_SPEED = 1500; // css px per second

/* Every target on the page, in page order: { name, element, settings: { effects }, layers }.
   `settings.effects` is the comma-separated list of LAYERS values it runs; `layers[value].params`
   holds that effect's settings. The panel edits these in place and calls update(). */
export const targets = [];

/* What Save writes to fx-targets.json: every target by name, keeping entries for targets on
   other pages. */
let saved = {};
export function settingsJSON() {
  const all = { ...saved };
  targets.forEach(({ name, settings, layers }) => {
    all[name] = { effects: settings.effects };
    LAYERS.forEach(({ value }) => { all[name][value] = { ...layers[value].params }; });
  });
  return `${JSON.stringify(all, null, 2)}\n`;
}

let refresh = () => {};
let markReady;

/* Resolves once the targets are found and their saved settings applied (the panel waits on it). */
export const ready = new Promise((resolve) => { markReady = resolve; });

/* Re-applies every target's settings. */
export function update() {
  refresh();
}

const list = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const known = (names) => names.filter((name) => LAYERS.some((layer) => layer.value === name)).join(', ');
const nameOf = (element, index) => element.dataset.fxName || element.classList[0] || `target-${index + 1}`;

// A saved entry in the current shape. The first version saved one effect's settings flat, with
// `effect: 'field'`.
const readEntry = (entry) => {
  if (!entry) return null;
  if ('effects' in entry) return entry;
  const { effect = 'field', ...flat } = entry;
  return { effects: effect, [effect]: flat };
};

export async function init() {
  const elements = [...document.querySelectorAll('[data-fx]')];
  if (!elements.length) {
    markReady();
    return;
  }

  try {
    const response = await fetch(new URL(`./${SETTINGS_FILE}`, import.meta.url), { cache: 'no-store' });
    if (response.ok) saved = await response.json();
  } catch {
    saved = {};
  }

  elements.forEach((element, index) => {
    const name = nameOf(element, index);
    const entry = readEntry(saved[name]);
    const settings = { effects: known(list(entry ? entry.effects : element.dataset.fx)) };

    // The effects sit under the element's content and over its own background: the element
    // becomes its own stacking context (isolation), and inside it a z-index of -1 paints after
    // the background but before every child, positioned or not (a .content-band included). The
    // canvases go in first, in LAYERS order, so later effects stack over earlier ones.
    if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
    element.style.isolation = 'isolate';
    const first = element.firstChild;
    const layers = {};
    LAYERS.forEach(({ value, defaults }) => {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        zIndex: '-1',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        opacity: '0',
      });
      element.insertBefore(canvas, first);
      layers[value] = {
        params: { ...defaults, on: true, drive: 'in view', ...(entry?.[value] ?? {}) },
        canvas,
        renderer: undefined, // created the first time it has strength; null if WebGL fails
        source: element.querySelector('img, video'),
        sourceTime: -1,
        time: 3.2,
        shownOpacity: 0,
      };
    });

    const target = {
      name, element, settings, layers, onScreen: false, hovering: false, travel: 0, lastPointer: null,
      readings: { 'in view': 0, 'scroll position': 0, 'scroll speed': 0, hover: 0, cursor: 0 },
    };
    element.addEventListener('pointerenter', () => { target.hovering = true; });
    element.addEventListener('pointerleave', () => {
      target.hovering = false;
      target.lastPointer = null;
    });
    // Pointer travel over this element, for the cursor drive. Over an element marked
    // data-hero-ignore (the tuning panel) it doesn't count.
    element.addEventListener('pointermove', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-hero-ignore]')) return;
      if (target.lastPointer) target.travel += Math.hypot(event.clientX - target.lastPointer.x, event.clientY - target.lastPointer.y);
      target.lastPointer = { x: event.clientX, y: event.clientY };
    }, { passive: true });
    new IntersectionObserver(([entry]) => { target.onScreen = entry.isIntersecting; }).observe(element);
    targets.push(target);
  });

  // How strongly an effect's drive runs on its target: the strongest of the drives it names.
  // Names that aren't section drives (an older save naming a hero drive) count as 0.
  const levelOf = (target, params) => {
    if (reducedMotion || params.on !== true) return 0;
    return list(params.drive).reduce((most, drive) => {
      if (drive === 'always') return 1;
      return Math.max(most, target.readings[drive] ?? 0);
    }, 0);
  };

  // Page scroll speed, shared by every target's 'scroll speed' reading.
  let lastScroll = window.scrollY;

  // Each tick: measure each target's drives and ease toward them, then set each effect's
  // opacity and draw it if it shows. An effect the target doesn't run is hidden.
  gsap.ticker.add((tickTime, deltaTime) => {
    const dt = Math.min(Math.max(deltaTime / 1000, 0.001), 0.1);
    const ease = 1 - Math.exp(-dt / DRIVE_EASE);
    const viewHeight = window.innerHeight;
    const scrollSpeed = Math.min(1, Math.abs(window.scrollY - lastScroll) / dt / FULL_SCROLL_SPEED);
    lastScroll = window.scrollY;

    targets.forEach((target) => {
      const now = { 'in view': 0, 'scroll position': 0, 'scroll speed': 0, hover: target.hovering ? 1 : 0 };
      if (target.onScreen) {
        const box = target.element.getBoundingClientRect();
        const shown = Math.min(box.bottom, viewHeight) - Math.max(box.top, 0);
        now['in view'] = Math.max(0, Math.min(1, shown / Math.max(Math.min(box.height, viewHeight), 1)));
        // 1 with the element's middle at the screen's middle, 0 once it has scrolled fully off.
        const offset = Math.abs(box.top + box.height / 2 - viewHeight / 2);
        now['scroll position'] = Math.max(0, 1 - offset / ((viewHeight + box.height) / 2));
        now['scroll speed'] = scrollSpeed;
      }
      now.cursor = Math.min(1, target.travel / dt / FULL_CURSOR_SPEED);
      target.travel = 0;

      Object.entries(now).forEach(([key, goal]) => {
        const reading = target.readings[key] + (goal - target.readings[key]) * ease;
        target.readings[key] = Math.abs(goal - reading) < 0.005 ? goal : reading;
      });
      const running = list(target.settings.effects);
      LAYERS.forEach((effect) => {
        const layer = target.layers[effect.value];
        const level = running.includes(effect.value) ? levelOf(target, layer.params) : 0;
        if (level > 0 && layer.renderer === undefined) layer.renderer = effect.create(layer.canvas, target.element);
        const live = layer.renderer && !layer.renderer.lost;
        const opacity = live ? Math.round(level * layer.params.opacity * 1000) / 1000 : 0;
        if (opacity !== layer.shownOpacity) {
          layer.canvas.style.opacity = String(opacity);
          layer.shownOpacity = opacity;
        }
        if (opacity > 0 && target.onScreen) effect.draw(layer, level, dt);
      });
    });
  });

  refresh = () => {
    targets.forEach(({ layers }) => {
      Object.values(layers).forEach(({ canvas, params }) => { canvas.style.mixBlendMode = params.blend; });
    });
  };
  refresh();
  markReady();
}
