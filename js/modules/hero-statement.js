/**
 * Hero statement
 * The statement in the section that rises over the hero (.statement .hero-statement, "Make the
 * complex feel simple...") and the paragraphs under it (2026-12-16, Jesse: the same transition
 * on the paragraphs) come in line by line, each line fading in out of a blur, one after another
 * in reading order: the heading's lines, then each paragraph's.
 *
 * When: hero-turn.js decides when the cover's content shows (its coverTextAt, a share of the
 * cover's rise) and announces it with `hero:cover-text` on document ({ show, instant }). Showing
 * plays the lines in; hiding (the cover dropping back below that point) plays them back out,
 * `outSpeed` times faster.
 *
 * The lines come from one SplitText over all of them with autoSplit, so they are split again
 * when the window's width or the font changes the line breaks; the animation returned from
 * onSplit keeps its progress through that. No mask: a mask would crop the blur.
 * No-ops when the statement isn't on the page.
 */

// What is split, in reading order (querySelectorAll keeps the page's order).
const TARGETS = '.statement .statement-container .hero-statement, .statement .statement-container p';

import { gsap, SplitText, reducedMotion } from '../core/setup.js';

export const params = {
  lineDelay: 0.1,      // seconds after the cover's content starts showing before the first line
  lineTime: 1.2,       // seconds each line takes
  lineStagger: 0.12,   // seconds between one line and the next
  lineEase: 'power3.out',
  lineBlur: 12,        // px of blur each heading line starts from
  paragraphBlur: 5,    // px of blur each paragraph line starts from (lighter: the text is smaller)
  outSpeed: 2,         // hiding plays the lines back this many times faster
};

export function init() {
  const targets = [...document.querySelectorAll(TARGETS)];
  if (!targets.length) return;

  let timeline = null;

  SplitText.create(targets, {
    type: 'lines',
    autoSplit: true,
    onSplit(self) {
      timeline = gsap.timeline({ paused: true }).fromTo(
        self.lines,
        {
          opacity: 0,
          filter: (i, line) => `blur(${line.closest('p') ? params.paragraphBlur : params.lineBlur}px)`,
        },
        {
          opacity: 1,
          filter: 'blur(0px)',
          duration: params.lineTime,
          ease: params.lineEase,
          stagger: params.lineStagger,
        },
        params.lineDelay,
      );
      return timeline; // SplitText keeps its progress when it splits again
    },
  });

  document.addEventListener('hero:cover-text', ({ detail: { show, instant } }) => {
    if (!timeline) return;
    if (instant || reducedMotion) {
      timeline.pause().progress(show ? 1 : 0);
    } else if (show) {
      timeline.timeScale(1).play();
    } else {
      timeline.timeScale(params.outSpeed).reverse();
    }
  });
}
