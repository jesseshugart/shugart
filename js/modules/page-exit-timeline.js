/**
 * The Portfolio transition (page-exit.js) on the index's effects timeline: its Portfolio tab
 * (sequence 'portfolio' in hero-video.js). While the transition plays, the timeline's `sequence`
 * is set to it, so param-timeline.js applies the tab's keys to page-exit's settings every frame
 * (restored after); and the tab's preview (scrub, Preview) draws it over the case study open over
 * the index, or over the page. Imported by field-scene.js, so only on the index.
 */

import { gsap } from '../core/setup.js';
import { keyed, length, createVeil } from './page-exit.js';
import { sequence, registerSequence } from './hero-video.js';
import { timeline } from './hero-glitch.js';
import { isAnimated, baseValue } from './param-timeline.js';

// The sequence the effects timeline was on before (restored after the transition).
let saved = null;
const enterSequence = (duration, preview) => {
  saved ??= { name: sequence.name, start: sequence.start, duration: sequence.duration };
  sequence.name = 'portfolio';
  sequence.start = gsap.ticker.time;
  sequence.duration = duration;
  sequence.preview = preview;
};
const leaveSequence = () => {
  if (!saved) return;
  sequence.name = saved.name;
  sequence.start = saved.start;
  sequence.duration = saved.duration;
  sequence.preview = null;
  saved = null;
};

Object.assign(keyed, {
  tracks: () => timeline.portfolio || {},
  has: (key) => isAnimated('pageExit', key),
  base: (key) => baseValue('pageExit', key),
  apply: () => {}, // param-timeline.js applies the keys on its own tick
  begin: (total) => enterSequence(total, null),
  end: leaveSequence,
});

/* Preview: redrawn every frame (after param-timeline has set the keyed settings), removed when the
   preview ends. */
let preview = null;
const previewTick = () => preview?.draw(sequence.preview ?? 0);
registerSequence('portfolio', {
  start() {
    const layer = document.querySelector('.page-layer');
    const main = layer?.querySelector('main');
    const colour = main ? getComputedStyle(main).backgroundColor : '#fafafa';
    preview?.remove();
    preview = createVeil(layer || document.body, colour);
    preview.canvas.style.pointerEvents = 'none'; // the panels and the page stay usable
    enterSequence(length(), 0);
    gsap.ticker.add(previewTick);
    return { duration: length() };
  },
  seek(time) {
    sequence.preview = Math.max(0, time);
  },
  end() {
    gsap.ticker.remove(previewTick);
    preview?.remove();
    preview = null;
    leaveSequence();
  },
});
