/**
 * From the project menu into a case study (Jesse's direction, 2026-11-29, step by step).
 *
 * Registered with the router (core/router.js setTransition) by field-scene.js, for a click on a
 * project menu entry with a page, while the menu slide shows. The router opens the case study in
 * its layer, invisible, with the index still showing beneath; then:
 *
 *   1. The menu goes out: every title folds away (the menu's own fold, at double speed), the
 *      selected one too; the hover's glyph picture fades with it.
 *   2. On the menu's black, the layer is shown with the case study's background set to that
 *      black (nothing changes on screen), and the background fades to the case study's own
 *      colour (TIMING.fade s, TIMING.fadeEase).
 *   3. The case study's entrance plays (its intro text, then everything else): `enter()` tells
 *      the page, which waits for it (its mount's `entered`).
 *
 * Hidden loading: the case study's pictures start loading as soon as it is opened (the router
 * puts it in the layer at the click), so they load during the fold and the fade. The entrance
 * waits until they're all loaded and decoded. Only if they still aren't ready TIMING.grace s
 * after the fade does a loading bar show (the preloader's, in the page's text colour, filling
 * from the centre as pictures arrive); after TIMING.cap s from the click the entrance plays
 * anyway.
 *
 * Back mirrors it: the case study's content goes out (its own leave(), given as `exit`), its
 * background fades to the menu's black (TIMING.fade), the layer is hidden (black on black) and
 * the menu's titles unfold (the menu's own unfold).
 *
 * By the header's Portfolio (Jesse, 2026-11-29): page-exit.js covers the case study from the
 * bottom in its own background colour (an ASCII wipe or an ASCII dissolve), then fades the covered
 * screen to the menu's black; its settings and keys are on the effects timeline's Portfolio tab.
 * Then the layer is hidden and the titles unfold. The nav's logo plays the same transition but
 * lands at the top of the index: under the covered screen the index moves to its top, then the
 * cover fades away from the hero (TIMING.topFade).
 */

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

import { gsap, ScrollTrigger, lenis, reducedMotion } from '../core/setup.js';
import { setTransition } from '../core/router.js';
import { whenImagesReady } from '../core/utils.js';
import { play as playExit } from './page-exit.js';

export const TIMING = {
  fade: 0.8, // the background, from the menu's black to the case study's colour
  fadeEase: 'power2.inOut',
  topFade: 1.2, // the logo's way back: the covered screen fading away from the hero
  fadeIn: 0.9, // a page opened from anywhere but the menu (the resume), fading in over the index
  fadeInEase: 'power2.inOut',
  fadeOut: 0.9, // and back to where it was opened, fading away
  fadeOutEase: 'power2.inOut',
  topFadeEase: 'power2.inOut',
  grace: 0.3, // past the fade, before the loading bar shows
  cap: 8, // from the click: the entrance plays even if pictures are still missing
};
const BLACK = '#0b0b0b'; // the menu's background (the statement section's)

export function createMenuToPage({ menu }) {
  // Without the menu (index since 2026-12-02: the project gallery replaced it) the transition is
  // still registered, for the resume and for the gallery's projects, which open as the resume does
  // (fade in, and back to where they were) until the gallery's own click is built (step 3).
  let openedFromMenu = true; // the page showing was opened by a menu entry (its titles folded away)

  async function leave({ link, main, layer, enter }) {
    // Loading starts now, under the fold.
    let loaded = 0;
    let onProgress = () => {};
    const images = whenImagesReady(main, (share) => {
      loaded = share;
      onProgress(share);
    });
    const ready = Promise.race([images, new Promise((resolve) => gsap.delayedCall(TIMING.cap, resolve))]);

    // From anywhere but the menu (the header's "2026 resume"): no titles to fold; the page fades in
    // over the index (its black from the menu's), then its entrance plays.
    openedFromMenu = Boolean(menu && link?.classList.contains('project-menu__item'));
    if (!openedFromMenu) {
      await ready;
      await gsap.to(layer, { opacity: 1, duration: reducedMotion ? 0.3 : TIMING.fadeIn, ease: TIMING.fadeInEase });
      enter();
      return;
    }
    await menu.leave();
    const colour = getComputedStyle(main).backgroundColor;
    gsap.set(main, { backgroundColor: BLACK });
    layer.style.opacity = '1';
    await gsap.to(main, {
      backgroundColor: colour,
      duration: reducedMotion ? 0 : TIMING.fade,
      ease: TIMING.fadeEase,
    });
    gsap.set(main, { clearProps: 'backgroundColor' });

    // Still loading: wait, with the bar showing if it takes past the grace.
    if (loaded < 1) {
      const bar = document.createElement('div');
      bar.className = 'page-loader';
      bar.style.color = getComputedStyle(main).color;
      const fill = document.createElement('span');
      fill.className = 'page-loader__fill';
      bar.append(fill);
      layer.append(bar);
      gsap.set(fill, { scaleX: loaded });
      onProgress = (share) => gsap.to(fill, { scaleX: share, duration: 0.4, ease: 'power2.out', overwrite: true });
      const show = gsap.to(bar, { autoAlpha: 1, duration: 0.6, ease: 'power2.out', delay: TIMING.grace });
      await ready;
      if (show.progress() > 0) {
        await gsap.to(fill, { scaleX: 1, duration: 0.3, ease: 'power2.out', overwrite: true });
        await gsap.to(bar, { autoAlpha: 0, duration: 0.4, ease: 'power2.inOut' });
      }
      show.kill();
      bar.remove();
    }
    enter();
  }

  async function back({ main, layer, exit, link }) {
    // Opened from anywhere but a menu entry (the resume, from the hero or the menu): back to where
    // it was, the menu's titles never having folded. Back
    // (the header link) plays the Portfolio transition, the browser's Back the page's own leave;
    // then the page fades away to the index as it was.
    if (!openedFromMenu && !link?.closest('.nav-logo')) {
      let veil = null;
      if (link?.classList.contains('nav-portfolio')) veil = await playExit(layer, getComputedStyle(main).backgroundColor);
      else await exit();
      await gsap.to(layer, { opacity: 0, duration: reducedMotion ? 0.3 : TIMING.fadeOut, ease: TIMING.fadeOutEase });
      veil?.remove();
      return;
    }
    if (link?.classList.contains('nav-portfolio')) {
      const veil = await playExit(layer, getComputedStyle(main).backgroundColor);
      layer.style.opacity = '0';
      veil.remove();
      menu?.back();
      return;
    }
    // The logo (2026-11-30, Jesse): the same transition, landing at the top of the index: under the
    // covered screen the index moves to its top, and once it draws smoothly the cover fades away.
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
      return { returnFocus: false }; // the menu is far below: no focus on its entry
    }
    await exit();
    await gsap.to(main, {
      backgroundColor: BLACK,
      duration: reducedMotion ? 0 : TIMING.fade,
      ease: TIMING.fadeEase,
    });
    layer.style.opacity = '0';
    menu?.back();
  }

  const value = {
    accepts: (link) => Boolean(
      (link.classList.contains('project-menu__item')
        && !link.hasAttribute('data-soon')
        && link.closest('.statement-carousel')?.classList.contains('is-menu'))
      // The header's "2026 resume", from anywhere on the index.
      || link.classList.contains('nav-resume')
      // A project in the gallery (opens as the resume does, for now).
      || Boolean(link.closest('[data-project-gallery]') && !link.hasAttribute('data-soon')),
    ),
    leave,
    back,
  };
  setTransition(value);
  return value;
}
