/**
 * Case study page (PAGE-TRANSITION-BRIEF.md, the page contract). Runs the same way whether the
 * page was loaded directly or opened over the index by core/router.js: mount(main, { scroller })
 * starts it and returns its unmount, which undoes everything it made.
 *
 * Step 1 has no case study design yet, so all it does is the one thing every page will: elements
 * marked data-reveal rise into view as they're scrolled to (a ScrollTrigger on `scroller`), which
 * shows that triggers work over the index and are gone after unmount.
 */

import { gsap } from '../core/setup.js';

export function mount(main, { scroller = window } = {}) {
  const ctx = gsap.context(() => {
    main.querySelectorAll('[data-reveal]').forEach((element) => {
      gsap.from(element, {
        autoAlpha: 0,
        y: 40,
        duration: 1,
        ease: 'power3.out',
        scrollTrigger: { trigger: element, scroller, start: 'top 85%', toggleActions: 'play none none reverse' },
      });
    });
  }, main);
  // Everything made inside the context (tweens, their ScrollTriggers) is reverted and killed.
  return () => ctx.revert();
}
