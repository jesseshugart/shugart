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
 * Then the layer is hidden and the titles unfold.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { setTransition } from '../core/router.js';
import { whenImagesReady } from '../core/utils.js';
import { play as playExit } from './page-exit.js';

export const TIMING = {
  fade: 0.8, // the background, from the menu's black to the case study's colour
  fadeEase: 'power2.inOut',
  grace: 0.3, // past the fade, before the loading bar shows
  cap: 8, // from the click: the entrance plays even if pictures are still missing
};
const BLACK = '#0b0b0b'; // the menu's background (the statement section's)

export function createMenuToPage({ menu }) {
  if (!menu) return null;

  async function leave({ main, layer, enter }) {
    // Loading starts now, under the fold.
    let loaded = 0;
    let onProgress = () => {};
    const images = whenImagesReady(main, (share) => {
      loaded = share;
      onProgress(share);
    });
    const ready = Promise.race([images, new Promise((resolve) => gsap.delayedCall(TIMING.cap, resolve))]);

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
    if (link?.classList.contains('nav-portfolio')) {
      const veil = await playExit(layer, getComputedStyle(main).backgroundColor);
      layer.style.opacity = '0';
      veil.remove();
      menu.back();
      return;
    }
    await exit();
    await gsap.to(main, {
      backgroundColor: BLACK,
      duration: reducedMotion ? 0 : TIMING.fade,
      ease: TIMING.fadeEase,
    });
    layer.style.opacity = '0';
    menu.back();
  }

  const value = {
    accepts: (link) => Boolean(
      link.classList.contains('project-menu__item')
      && !link.hasAttribute('data-soon')
      && link.closest('.statement-carousel')?.classList.contains('is-menu'),
    ),
    leave,
    back,
  };
  setTransition(value);
  return value;
}
