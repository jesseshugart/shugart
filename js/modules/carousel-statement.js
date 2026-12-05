/**
 * The statement's text in the field carousel (2026-11-29, Jesse: consolidating the statement into
 * the carousel; replaces the carousel's placeholder lines).
 *
 * One text layer over the first four slides, so the lines build up as in the statement instead of
 * leaving with each slide's wipe:
 *   line 1      rises out of its mask as the carousel comes into view (the first line's top
 *               entering the bottom 25% of the screen, as the statement's intro)
 *   lines 2, 3  rise in as their slides arrive (played; going back, they sink again)
 *   slide 4     the text lifts by half a line as "AI-Ready Design" fades in beneath it (played)
 *   each line   fills with its slide's bar (scrubbed, Jesse's choice; the statement's flash and
 *               settle, from statement-text.js), from FILL_FROM to FILL_TO of the slide
 *   slide 5     if a page has one (the project menu was, until 2026-12-02): the text wipes away
 *               upwards with its slide, and back
 *
 * Markup (inside .statement-carousel, after the slides):
 *   <h2 class="statement-carousel__text" aria-label="…">
 *     <span aria-hidden="true">
 *       <span class="statement__mask"><span class="statement__line">…</span></span>   (×3)
 *       <span class="statement__line statement__line--final"><span class="statement__line-text">…
 *
 * createCarouselStatement() returns { progress: { slide: fn(p) }, state(state) } for the
 * carousel's init (its `progress` option and onState), or null if the page has no text layer.
 */

import { gsap, ScrollTrigger, MOTION } from '../core/setup.js';
import { readColors, splitLine, light, RISE_DURATION, RISE_EASE } from './statement-text.js';

const FILL_FROM = 0.1; // share of a slide's stretch where its line's fill starts
const FILL_TO = 0.9;   // and where it is full (before the next slide's wipe)
const LINE_START = 'top 75%'; // line 1 rises in when its top enters the bottom 25% of the screen
const WIPE_DURATION = 1;      // leaving for the menu: the carousel's wipe
const WIPE_EASE = 'power4.inOut';

export function createCarouselStatement() {
  const section = document.querySelector('.statement-carousel');
  const text = section?.querySelector('.statement-carousel__text');
  if (!text) return null;

  const lineEls = [...text.querySelectorAll('.statement__line:not(.statement__line--final)')];
  const finalEl = text.querySelector('.statement__line--final');
  if (!lineEls.length) return null;

  const colors = readColors(text);
  const lines = lineEls.map((el) => splitLine(el));
  const final = finalEl ? splitLine(finalEl) : null;
  const all = final ? [...lines, final] : lines; // slide i fills all[i]
  const menuSlide = all.length; // the slide after the text's slides

  const fill = (p) => gsap.utils.clamp(0, 1, (p - FILL_FROM) / Math.max(0.001, FILL_TO - FILL_FROM));
  let reduced = false;
  let rises = [];
  let lift = null;
  let leave = null;

  const mm = gsap.matchMedia();
  mm.add(MOTION.reduce, () => {
    reduced = true;
    all.forEach((line) => gsap.set(line.chars, { color: colors.fill }));
    return () => { reduced = false; };
  });
  mm.add(MOTION.allow, () => {
    all.forEach((line) => {
      line.lit = 0;
      gsap.set(line.chars, { color: colors.ghost });
    });
    rises = lineEls.map((el) => gsap.fromTo(el,
      { yPercent: 100, autoAlpha: 0 },
      { yPercent: 0, autoAlpha: 1, duration: RISE_DURATION, ease: RISE_EASE, paused: true }));
    // The fourth beat: the final line is in the layout from the start, hidden, with the text
    // lowered by half its height so the visible lines stay centred; it rises as the line comes in.
    if (final) {
      lift = gsap.timeline({ paused: true })
        .fromTo(text, { y: () => final.el.offsetHeight / 2 }, { y: 0, duration: RISE_DURATION, ease: RISE_EASE }, 0)
        .fromTo(final.el, { autoAlpha: 0 }, { autoAlpha: 1, duration: RISE_DURATION, ease: RISE_EASE }, 0);
    }
    leave = gsap.fromTo(text, { clipPath: 'inset(0% 0% 0% 0%)' },
      { clipPath: 'inset(0% 0% 100% 0%)', duration: WIPE_DURATION, ease: WIPE_EASE, paused: true });
    // Line 1, as the carousel scrolls into view.
    const first = ScrollTrigger.create({
      trigger: lineEls[0],
      pinnedContainer: section,
      start: LINE_START,
      onEnter: () => rises[0].play(),
      onLeaveBack: () => rises[0].reverse(),
    });
    // The lift's half line follows the window's size.
    const remeasure = () => {
      if (!lift) return;
      const at = lift.progress();
      // A paused timeline set to the progress it already has doesn't redraw, so the new half line
      // was never applied: step away and back.
      lift.invalidate().progress(at < 0.5 ? 1 : 0, true).progress(at, true);
    };
    // Before the triggers measure (refreshInit), so the line's own trigger reads the new offset
    // (2026-12-01: on 'refresh' it came after them, 9 px off at 1600 x 900 to 1200 x 800).
    ScrollTrigger.addEventListener('refreshInit', remeasure);
    return () => {
      first.kill();
      ScrollTrigger.removeEventListener('refreshInit', remeasure);
      [...rises, lift, leave].forEach((tween) => tween?.kill());
      all.forEach((line) => gsap.killTweensOf(line.chars));
      gsap.set([text, ...lineEls, final?.el].filter(Boolean), { clearProps: 'all' });
      rises = [];
      lift = null;
      leave = null;
    };
  });

  const progress = {};
  all.forEach((line, i) => {
    progress[i] = (p) => { if (!reduced) light(line, fill(p), colors); };
  });

  // Which slide is on: lines 2 and 3 rise as their slides arrive, the lift on slide 4, the wipe
  // away on the menu. Going back reverses each.
  const state = ({ started, index }) => {
    if (reduced) return;
    const at = started ? index : -1;
    rises.forEach((rise, i) => {
      if (i === 0) return; // line 1 follows its own trigger
      if (at >= i) rise.play();
      else rise.reverse();
    });
    if (lift) {
      if (at >= lines.length) lift.play();
      else lift.reverse();
    }
    if (leave) {
      if (at >= menuSlide) leave.play();
      else leave.reverse();
    }
  };

  return { progress, state };
}
