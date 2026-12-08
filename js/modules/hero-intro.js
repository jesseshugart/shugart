/**
 * Hero intro
 * Page-load sequence: video fades up, title letters rise out of a mask,
 * then the tagline, side lines, scroll indicator and nav settle in.
 * Skipped under prefers-reduced-motion; elements simply stay in place.
 * With the dormant still (hero-dormant.js) the title and tagline wait for her to be woken and the
 * video needs no fade (the still gives way to it); the lines, indicator and nav come in as before.
 */

import { gsap, SplitText, MOTION } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';
import { dormant, whenWoken } from './hero-dormant.js';

export function init() {
  const title = document.querySelector('.intro-title');
  if (!title) return;

  const video = document.querySelector('.intro-video-container');
  const tagline = document.querySelector('.secondary-title');
  const lines = document.querySelectorAll('.hero-line');
  const scroll = document.querySelector('.scroll-indicator');
  const nav = document.querySelector('.navbar-container');

  const mm = gsap.matchMedia();

  mm.add(MOTION.allow, () => {
    let split;

    // Fonts must be loaded first or SplitText measures the fallback face.
    Promise.all([whenPreloaded(), document.fonts.ready]).then(() => {
      // Hidden from the start, so they don't show before their entrance.
      gsap.set([title, tagline], { autoAlpha: 0 });

      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      if (!dormant.used) tl.from(video, { autoAlpha: 0, duration: 1.6, ease: 'power2.inOut' }, 0);
      tl.from(lines, { scaleY: 0, transformOrigin: 'top', duration: 1.2, ease: 'hop' }, 1.0)
        .from(scroll, { autoAlpha: 0, y: 12, duration: 0.8 }, 1.6);
      if (nav) tl.from(nav, { autoAlpha: 0, y: -12, duration: 0.8 }, 1.2);

      // The title and tagline: with the rest, or when she is woken.
      whenWoken().then(() => {
        gsap.set([title, tagline], { autoAlpha: 1 });
        split = SplitText.create(title, { type: 'chars', mask: 'chars' });
        gsap.timeline({ defaults: { ease: 'power3.out' }, onComplete: () => split.revert() })
          .from(split.chars, { yPercent: 110, duration: 1.2, stagger: 0.06, ease: 'hop2' }, 0.3)
          .from(tagline, { autoAlpha: 0, y: 16, duration: 1 }, 1.1);
      });
    });

    return () => split && split.revert();
  });
}
