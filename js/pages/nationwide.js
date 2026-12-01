/**
 * The Nationwide Financial case study (nationwide.html), carried over from the old build
 * (portfolio_old/nationwide.html with the intro text of js/transition.js and the scroll effects of
 * js/app.js), timings kept. Runs the same over the index (core/router.js) or loaded directly:
 * mount(main, { scroller, entered }) returns { unmount, leave }.
 *
 * - The entrance waits for `entered`: the title and the subtitle rise by character (0.6 s, 0.01 s
 *   apart, power2.out), the details by line (0.6 s, 0.1 s apart, from 0.3 s).
 * - The picture under the intro: at its own size, drifting down inside its frame as the page
 *   scrolls past (yPercent 40, scrubbed), settling from 1.1 to its size as it arrives (2 s hop2).
 * - The lead paragraph rises line by line as it comes into view (0.5 s sine.out, 0.1 s apart).
 * - The grid's panels and bands arrive as they come into view: each rises from 15% below its
 *   place (2 s hop2, from its top entering the screen), its picture fading in and settling from
 *   1.1 (2 s hop2, from 97% down the screen); a picture marked data-no-scale only fades in.
 * - Also the Spoek case study's behaviour (pages/spoek.js), which works the same way.
 * - Leaving (the menu transition's way back): the page's content fades out (0.5 s power2.in).
 */

import { gsap, ScrollTrigger, SplitText } from '../core/setup.js';
import { mountNextProject } from '../modules/next-project.js';

const ENTRANCE = {
  chars: 0, // the title and subtitle
  lines: 0.3, // the details
};

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const splits = [];

  const ctx = gsap.context(() => {
    // The picture under the intro: parallax, and settling to its size as it arrives.
    main.querySelectorAll('[data-parallax]').forEach((frame) => {
      const img = frame.querySelector('img');
      if (!img) return;
      gsap.to(img, {
        yPercent: 40,
        ease: 'none',
        scrollTrigger: { trigger: frame, scroller, start: 'top bottom', end: 'bottom top', scrub: true },
      });
      gsap.to(img, { scale: 1, duration: 2, ease: 'hop2', scrollTrigger: { trigger: frame, scroller, start: 'top 97%' } });
    });

    // The grid: each panel rises into place, its picture fading in and settling.
    main.querySelectorAll('[data-arrive]').forEach((panel) => {
      gsap.fromTo(panel, { yPercent: 15 }, {
        yPercent: 0,
        duration: 2,
        ease: 'hop2',
        scrollTrigger: { trigger: panel, scroller, start: 'top 100%' },
      });
      const img = panel.querySelector('img');
      if (img) {
        const settle = !img.hasAttribute('data-no-scale'); // some pictures only fade in
        gsap.fromTo(img, { autoAlpha: 0, scale: settle ? 1.1 : 1 }, {
          autoAlpha: 1,
          scale: 1,
          duration: 2,
          ease: 'hop2',
          scrollTrigger: { trigger: panel, scroller, start: 'top 97%' },
        });
      }
    });

    document.fonts.ready.then(() => ctx.add(() => {
      if (!main.isConnected) return;
      // The lead paragraph, line by line as it comes into view.
      main.querySelectorAll('[data-rise-lines]').forEach((element) => {
        const split = SplitText.create(element, { type: 'lines', mask: 'lines' });
        splits.push(split);
        gsap.from(split.lines, {
          opacity: 0,
          yPercent: 100,
          duration: 0.5,
          ease: 'sine.out',
          stagger: 0.1,
          scrollTrigger: { trigger: element, scroller, start: 'top 90%' },
        });
      });
    }));

    // The intro text, rising from below inside masks, once the page is shown.
    const reveal = (selector, type, options) => {
      const targets = main.querySelectorAll(selector);
      if (!targets.length) return;
      gsap.set(targets, { visibility: 'visible' });
      const split = SplitText.create(targets, { type, mask: type });
      splits.push(split);
      gsap.from(split[type], {
        y: '1.2em',
        autoAlpha: 0,
        duration: 0.6,
        ease: 'power2.out',
        ...options,
        onComplete: () => split.revert(),
      });
    };
    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      reveal('[data-chars]', 'chars', { stagger: 0.01, delay: ENTRANCE.chars });
      reveal('[data-lines]', 'lines', { stagger: 0.1, delay: ENTRANCE.lines });
    }));
  }, main);

  // The ending: the next project (2026-11-30, Jesse).
  const removeNext = mountNextProject(main, { scroller });

  // Pictures change the page's length as they load.
  const refresh = () => ScrollTrigger.refresh();
  const images = [...main.querySelectorAll('img')].filter((img) => !img.complete);
  images.forEach((img) => img.addEventListener('load', refresh, { once: true }));

  function leave() {
    return gsap.to([...main.children], { autoAlpha: 0, duration: 0.5, ease: 'power2.in' }).then();
  }

  return {
    leave,
    unmount() {
      images.forEach((img) => img.removeEventListener('load', refresh));
      removeNext();
      splits.forEach((split) => split.revert());
      ctx.revert();
      gsap.killTweensOf([...main.children]);
    },
  };
}
