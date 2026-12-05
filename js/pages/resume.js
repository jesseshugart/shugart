/**
 * The resume (resume.html; 2026-11-30, Jesse: the general resume in the project menu's look).
 * Runs the same over the index (core/router.js) or loaded directly: mount(main, { scroller,
 * entered }) returns { unmount, leave }.
 *
 * - The entrance waits for `entered`: the name rises by character (0.75 s, 0.02 s apart,
 *   power3.out, the menu's rise), then the title by line and the contact line and download fade
 *   up (0.6 s, from 0.35 s).
 * - Each section's label and content fade up as they come into view (0.8 s power3.out), once the
 *   page is shown; what's on screen from the start waits AFTER_INTRO, so it follows the name.
 * - Each job unfolds as a menu entry as it comes into view (UNFOLD, the menu's timings): its number
 *   and the company's first letter rise from their masks, the rest of the company slides in from
 *   the right letter by letter, the slanted divider draws in, the role and dates slide in from the
 *   right, then its text fades up.
 * - Leaving (Back with the browser): the page's content fades out (0.5 s power2.in).
 * Reduced motion: everything shows at once.
 */

import { gsap, SplitText, reducedMotion } from '../core/setup.js';

// What's already on screen when the page opens (the summary, say) waits for the intro: it starts
// this long after the name begins rising (2026-11-30, Jesse: the summary was there before the
// title came in).
const AFTER_INTRO = 0.9;
// How far below the name's line its letter masks reach, in em (room for descenders: g, j, y).
const DESCENT = 0.22;

const UNFOLD = {
  rise: 0.75, // number and first letter rising; the rest sliding in (the retired project menu's)
  charStagger: 0.03,
  divider: 1, // the divider drawing in
  meta: 0.6, // role and dates sliding in
  body: 0.8, // the job's text fading up
  angle: 20, // the divider's slant, degrees
};

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const splits = [];

  const ctx = gsap.context(() => {
    if (reducedMotion) {
      gsap.set(main.querySelectorAll('[data-chars], [data-lines], [data-rise], [data-job], [data-section] > .rsm__label, [data-section] > .rsm__content > *'), { visibility: 'visible' });
      return;
    }

    // Sections: hidden from the start, then their label and content fade up as they arrive, once the
    // page is shown (the experience list's jobs have their own unfold, below).
    const sections = [...main.querySelectorAll('[data-section]')].map((section) => {
      const parts = [section.querySelector('.rsm__label'), ...section.querySelectorAll('.rsm__content > :not(.rsm__job)')].filter(Boolean);
      gsap.set(parts, { autoAlpha: 0, y: 24 });
      return { section, parts };
    });
    const jobs = [...main.querySelectorAll('[data-job]')];
    gsap.set(jobs, { autoAlpha: 0 });

    // On screen at the start (start 'top 85%' already passed): after the intro.
    const waitFor = (element) => {
      const top = element.getBoundingClientRect().top;
      const height = scroller === window ? window.innerHeight : scroller.clientHeight;
      return top < height * 0.85 ? AFTER_INTRO : 0;
    };

    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      sections.forEach(({ section, parts }) => {
        gsap.to(parts, {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: 'power3.out',
          stagger: 0.06,
          delay: waitFor(section),
          scrollTrigger: { trigger: section, scroller, start: 'top 85%' },
        });
      });

      // Jobs: each unfolds as a menu entry.
      jobs.forEach((job) => {
        gsap.set(job, { autoAlpha: 1 });
        const index = job.querySelector('.rsm__index');
        const company = job.querySelector('.rsm__company');
        const divider = job.querySelector('.rsm__divider');
        const meta = job.querySelector('.rsm__meta');
        const body = job.querySelector('.rsm__job-body');
        const split = SplitText.create(company, { type: 'chars', mask: 'chars' });
        splits.push(split);
        const [first, ...rest] = split.chars;
        const tl = gsap.timeline({
          defaults: { ease: 'power3.out' },
          delay: waitFor(job),
          scrollTrigger: { trigger: job, scroller, start: 'top 85%' },
        });
        tl.from([index, first], { yPercent: 100, autoAlpha: 0, duration: UNFOLD.rise }, 0)
          .from(rest, { xPercent: 125, autoAlpha: 0, duration: UNFOLD.rise, stagger: UNFOLD.charStagger }, 0.1)
          .fromTo(divider, { rotation: UNFOLD.angle, scaleY: 0 }, { rotation: UNFOLD.angle, scaleY: 1, duration: UNFOLD.divider }, 0.2)
          .from(meta, { x: 40, autoAlpha: 0, duration: UNFOLD.meta }, 0.35)
          .from(body, { y: 18, autoAlpha: 0, duration: UNFOLD.body }, 0.45);
      });
    }));

    // The intro, once the page is shown.
    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      const name = main.querySelector('[data-chars]');
      const lines = main.querySelectorAll('[data-lines]');
      const rise = main.querySelectorAll('[data-rise]');
      gsap.set([name, ...lines, ...rise], { visibility: 'visible' });
      if (name) {
        const split = SplitText.create(name, { type: 'chars', mask: 'chars' });
        splits.push(split);
        // Each letter's mask reaches DESCENT below the line (2026-11-30, Jesse: the tight line
        // height cut the tail of the g off as it rose), the layout unchanged by a matching negative
        // margin; the letters start that much lower too, so nothing shows before they rise.
        split.chars.forEach((char) => {
          const mask = char.parentElement; // the mask SplitText wraps round each letter
          if (!mask || mask === name) return;
          mask.style.paddingBottom = `${DESCENT}em`;
          mask.style.marginBottom = `-${DESCENT}em`;
        });
        gsap.from(split.chars, { yPercent: 100 + DESCENT * 100 / 0.95 + 5, duration: 0.75, ease: 'power3.out', stagger: 0.02, onComplete: () => split.revert() });
      }
      if (lines.length) {
        const split = SplitText.create(lines, { type: 'lines', mask: 'lines' });
        splits.push(split);
        gsap.from(split.lines, { yPercent: 100, duration: 0.6, ease: 'power3.out', stagger: 0.1, delay: 0.25, onComplete: () => split.revert() });
      }
      gsap.from(rise, { y: 16, autoAlpha: 0, duration: 0.6, ease: 'power3.out', stagger: 0.08, delay: 0.35 });
    }));
  }, main);

  function leave() {
    return gsap.to([...main.children], { autoAlpha: 0, duration: 0.5, ease: 'power2.in' }).then();
  }

  return {
    leave,
    unmount() {
      splits.forEach((split) => split.revert());
      ctx.revert();
      gsap.killTweensOf([...main.children]);
    },
  };
}
