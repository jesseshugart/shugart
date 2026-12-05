/**
 * The page fade (was menu-to-page.js; the project menu it served was retired 2026-12-02, replaced
 * by the project gallery, which opens its case studies itself, project-gallery.js).
 *
 * Registered with the router (core/router.js setTransition) by field-scene.js, for the header's
 * "2026 resume" from anywhere on the index, and for the gallery's projects under reduced motion.
 * The router opens the page in its layer, invisible, with the index still showing beneath; its
 * pictures load (at most TIMING.cap s), then the layer fades in over the index (TIMING.fadeIn)
 * and the page's entrance plays (`enter()`, which its mount waits for as `entered`).
 *
 * Back returns to where it was opened: by the header's Back, page-exit.js covers the page (the
 * Portfolio transition, keyed on the effects timeline's Portfolio tab); by the browser's Back the
 * page plays its own leave (`exit`); then the layer fades away (TIMING.fadeOut). The nav's logo
 * plays the Portfolio transition and lands at the top of the index: under the covered screen the
 * index moves to its top, then the cover fades away from the hero (TIMING.topFade).
 */

import { gsap, ScrollTrigger, lenis, reducedMotion } from '../core/setup.js';
import { setTransition } from '../core/router.js';
import { whenImagesReady } from '../core/utils.js';
import { play as playExit } from './page-exit.js';

export const TIMING = {
  fadeIn: 0.9, // the page fading in over the index
  fadeInEase: 'power2.inOut',
  fadeOut: 0.9, // and away again, back to where it was opened
  fadeOutEase: 'power2.inOut',
  topFade: 1.2, // the logo's way back: the covered screen fading away from the hero
  topFadeEase: 'power2.inOut',
  cap: 8, // from the click: the page shows even if pictures are still missing
};

// Resolves once the browser draws smoothly again (6 frames in a row under 22 ms), at most 2 s.
function whenSmooth() {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let run = 0;
    const tick = (now) => {
      run = now - last < 22 ? run + 1 : 0;
      last = now;
      if (run >= 6 || now - start > 2000) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export function createPageFade() {
  async function leave({ main, layer, enter }) {
    // Loading starts at the click; the fade waits for it.
    await Promise.race([whenImagesReady(main), new Promise((resolve) => gsap.delayedCall(TIMING.cap, resolve))]);
    await gsap.to(layer, { opacity: 1, duration: reducedMotion ? 0.3 : TIMING.fadeIn, ease: TIMING.fadeInEase });
    enter();
  }

  async function back({ main, layer, exit, link }) {
    // The logo: the Portfolio transition, landing at the top of the index.
    if (link?.closest('.nav-logo')) {
      const veil = await playExit(layer, getComputedStyle(main).backgroundColor);
      if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
      else window.scrollTo(0, 0);
      ScrollTrigger.update();
      // Measured again once the jump has settled (the hero's picture was placed from its pinned box
      // before the pin had let go, 900 px off, and stayed so until the next scroll).
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      ScrollTrigger.refresh();
      await whenSmooth();
      await gsap.to(layer, { opacity: 0, duration: reducedMotion ? 0.3 : TIMING.topFade, ease: TIMING.topFadeEase });
      veil.remove();
      return { returnFocus: false }; // the link that opened it may be far below
    }
    // Back (the header link) plays the Portfolio transition, the browser's Back the page's own
    // leave; then the page fades away to the index as it was.
    let veil = null;
    if (link?.classList.contains('nav-portfolio')) veil = await playExit(layer, getComputedStyle(main).backgroundColor);
    else await exit();
    await gsap.to(layer, { opacity: 0, duration: reducedMotion ? 0.3 : TIMING.fadeOut, ease: TIMING.fadeOutEase });
    veil?.remove();
    return undefined;
  }

  const value = {
    accepts: (link) => Boolean(
      // The header's "2026 resume", from anywhere on the index.
      link.classList.contains('nav-resume')
      // A project in the gallery (under reduced motion; otherwise the gallery opens it itself).
      || (link.closest('[data-project-gallery]') && !link.hasAttribute('data-soon')),
    ),
    leave,
    back,
  };
  setTransition(value);
  return value;
}
