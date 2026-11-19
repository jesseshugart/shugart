/**
 * Statement scene (landing page, scene 2)
 *
 * The section pins under the hero while its lines fill one after another, each sweeping
 * left to right as the visitor scrolls: a character starts ghosted, flashes as the sweep
 * reaches it, then settles to the fill colour. Scrolling back unwinds it, with no flash.
 *
 * Behaviour and timing from Arc's "Terminal Text Reveal" (terminal-text-reveal-animation),
 * rebuilt for this site: one scroll timeline for the whole scene instead of one trigger per
 * paragraph, so later beats (the fourth line, the collapse into the menu) can be added to it.
 *
 * Markup:
 *   <section class="statement">
 *     <h2 class="statement__text" aria-label="…full text…">
 *       <span aria-hidden="true">
 *         <span class="statement__line">…</span>   (one per line, filled in order)
 *
 * Colours are --statement-ghost, --statement-flash and --statement-fill on the section
 * (css/statement.css), read once at init.
 *
 * Scenes (ARC-IMPORTS.md, import 2): behind the text, one scene per line in
 * .statement__imagery (the nth .statement__scene goes with the nth line; a line without one
 * just sweeps). On the same timeline, per line:
 *   gap before the line   the outgoing scene goes out as the line's scene comes in (scrubbed)
 *   sweep 0 to 0.3        the scene's illustration comes in (scrubbed)
 *   sweep 0.5             the illustration's before to after change plays; crossing back plays
 *                         it in reverse (played, not scrubbed)
 * For line 1 the gap is the start of the pin. The scenes themselves are in statement-scenes.js.
 *
 * Fourth beat: after line 3, the text rises gently as the final line (.statement__line--final,
 * "AI-Ready Design") comes in beneath it, so all four lines stay centred; then that line
 * sweeps, the tail holds, and the pin releases. Scene 3 holds behind it. The slot to the
 * line's right (.statement__line-art) is kept for its illustration.
 */

import { gsap, ScrollTrigger, SplitText, MOTION } from '../core/setup.js';
import { createScene } from './statement-scenes.js';

/* Scroll and timing. One timeline unit is one line's sweep. */
const LINE_SCROLL = 0.75;  // viewport heights of scrolling per line
const LINE_GAP = 0.4;      // before each line, in line lengths: the scene change
const TAIL = 0.3;          // hold on the finished text before the scene releases
const FLASH_HOLD = 0.1;    // seconds a character keeps the flash colour (Arc: accentHold 100 ms)
const SETTLE = 0.1;        // seconds to settle into the fill colour (Arc: settleDuration)
const ENTRANCE_END = 0.3;  // share of the sweep over which the illustration comes in
const CHANGE_AT = 0.5;     // share of the sweep where the illustration changes
const FINAL_MOVE = 0.6;    // the fourth beat: the text rises as "AI-Ready Design" comes in
const FINAL_SWEEP = 0.6;   // its sweep: shorter, as the line is about half as long

/* Intro: before the pin and the sweeps, the three lines fade in and rise out of their masks,
   one after another, played rather than scrubbed (the hero name's duration and ease). */
const INTRO_START = 'top 75%'; // the first line's top enters the bottom 25% of the screen
const INTRO_DURATION = 1.2;
const INTRO_STAGGER = 0.15;    // seconds between lines
const INTRO_EASE = 'hop2';

export function init() {
  const section = document.querySelector('.statement');
  if (!section) return;

  const text = section.querySelector('.statement__text');
  const lineEls = [...section.querySelectorAll('.statement__line:not(.statement__line--final)')];
  const finalEl = section.querySelector('.statement__line--final');
  if (!text || !lineEls.length) return;

  const style = getComputedStyle(section);
  const colors = {
    ghost: style.getPropertyValue('--statement-ghost').trim(),
    flash: style.getPropertyValue('--statement-flash').trim(),
    fill: style.getPropertyValue('--statement-fill').trim(),
  };

  // Words first, so a line can only wrap between words on narrow screens. A line's text can sit in
  // .statement__line-text, so whatever else the line holds (the illustration slot) isn't split.
  const split = (el) => ({
    el,
    lit: 0,
    chars: SplitText.create(el.querySelector('.statement__line-text') || el, {
      type: 'words,chars',
      wordsClass: 'statement__word',
      charsClass: 'statement__char',
      aria: 'none', // the heading carries the full text in aria-label
    }).chars,
  });
  const lines = lineEls.map(split);
  const final = finalEl ? split(finalEl) : null; // the fourth beat; no scene of its own

  const scenes = [...section.querySelectorAll('.statement__scene')].map(createScene);
  const sceneFor = (i) => (i < lines.length ? scenes[i] : undefined);

  // The scenes' running animations stop while the section is off screen.
  new IntersectionObserver(([entry]) => {
    scenes.forEach((scene) => scene.setOnScreen(entry.isIntersecting));
  }).observe(section);

  const mm = gsap.matchMedia();

  mm.add(MOTION.reduce, () => {
    [...lines, final].forEach((line) => line && gsap.set(line.chars, { color: colors.fill }));
    // No pin, so one picture: the last line's scene, in its after state.
    scenes.forEach((scene) => scene.reset());
    sceneFor(lines.length - 1)?.showFinal();
  });

  mm.add(MOTION.allow, () => {
    [...lines, final].forEach((line) => {
      if (!line) return;
      line.lit = 0;
      gsap.set(line.chars, { color: colors.ghost });
    });
    scenes.forEach((scene) => scene.reset());

    // Worked out up front: the trigger can measure its end before the tweens below are added.
    const length = lines.length * (1 + LINE_GAP) + (final ? FINAL_MOVE + FINAL_SWEEP : 0) + TAIL;

    const tl = gsap.timeline({
      defaults: { ease: 'none', duration: 1 },
      scrollTrigger: {
        trigger: section,
        start: 'top top',
        end: () => `+=${window.innerHeight * LINE_SCROLL * length}`,
        pin: true,
        scrub: true,
        invalidateOnRefresh: true,
      },
    });

    lines.forEach((line, i) => {
      const start = LINE_GAP + i * (1 + LINE_GAP);
      const scene = sceneFor(i);
      const previous = i > 0 ? sceneFor(i - 1) : undefined;

      // The gap: the previous scene goes out as this one comes in.
      const swap = { progress: 0 };
      tl.to(swap, {
        progress: 1,
        duration: LINE_GAP,
        onUpdate: () => {
          scene?.setPresence(swap.progress);
          previous?.setPresence(1 - swap.progress);
        },
      }, start - LINE_GAP);

      // The sweep. The change is read from the sweep's progress rather than fired by a callback,
      // so a jump across the halfway point in either direction still lands in the right state.
      const sweep = { progress: 0 };
      tl.to(sweep, {
        progress: 1,
        onUpdate: () => {
          light(line, sweep.progress);
          scene?.setEntrance(Math.min(1, sweep.progress / ENTRANCE_END));
          scene?.setChanged(sweep.progress >= CHANGE_AT);
        },
      }, start);
    });

    // The fourth beat. The final line is in the layout from the start, hidden, with the text
    // lowered by half its height so the visible lines stay centred. The text rises by that half
    // as the line comes in, so all of it stays centred; then the line sweeps like the others.
    if (final) {
      const end = lines.length * (1 + LINE_GAP);
      tl.fromTo(text,
        { y: () => final.el.offsetHeight / 2 },
        { y: 0, duration: FINAL_MOVE, ease: 'sine.inOut' }, end);
      tl.fromTo(final.el,
        { autoAlpha: 0 },
        { autoAlpha: 1, duration: FINAL_MOVE, ease: 'sine.inOut' }, end);

      const sweep = { progress: 0 };
      tl.to(sweep, {
        progress: 1,
        duration: FINAL_SWEEP,
        onUpdate: () => light(final, sweep.progress),
      }, end + FINAL_MOVE);
    }
    tl.to({}, { duration: TAIL });

    // The intro. It plays when the first line reaches the bottom 25% of the screen, and resets
    // when scrolled back above that point so it plays again on the way down.
    const intro = gsap.timeline({ paused: true }).fromTo(lineEls,
      { yPercent: 100, autoAlpha: 0 },
      { yPercent: 0, autoAlpha: 1, duration: INTRO_DURATION, stagger: INTRO_STAGGER, ease: INTRO_EASE });
    ScrollTrigger.create({
      trigger: lineEls[0],
      pinnedContainer: section, // the line sits inside the pinned section
      start: INTRO_START,
      onEnter: () => intro.restart(),
      onLeaveBack: () => intro.pause(0),
    });

    return () => {
      [...lines, final].forEach((line) => line && gsap.killTweensOf(line.chars));
    };
  });

  function light(line, progress) {
    const target = Math.min(line.chars.length, Math.floor(progress * line.chars.length + 1e-6));

    // Forward: each newly reached character flashes, then settles.
    for (let i = line.lit; i < target; i++) {
      gsap.fromTo(line.chars[i],
        { color: colors.flash },
        { color: colors.fill, delay: FLASH_HOLD, duration: SETTLE, ease: 'none', overwrite: true });
    }

    // Back: characters behind the sweep go straight back to the ghost.
    for (let i = target; i < line.lit; i++) {
      gsap.killTweensOf(line.chars[i]);
      gsap.set(line.chars[i], { color: colors.ghost });
    }

    line.lit = target;
  }
}
