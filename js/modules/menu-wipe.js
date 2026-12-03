/**
 * The header's "Portfolio" as a menu button (Jesse, 2026-11-29).
 *
 * On the index, anywhere but the project menu: the page fades to black (TIMING.out s); under the
 * black the page jumps to the project menu (the carousel's last slide) and waits (TIMING.hold)
 * for the carousel to finish arriving; then the black fades away (TIMING.in s) as the titles
 * unfold (the menu's own entrance, replayed from the start). On the menu it does nothing.
 * (A first version wiped the cover dissolve's band up the screen; Jesse found it forced and too
 * fast, and chose a fade out and in.)
 *
 * The nav's logo plays the same fade but lands at the top of the index (the hero); at the top it
 * does nothing.
 *
 * With a case study open over the index, the click is left to the router, which closes it with
 * the menu transition's way back (menu-to-page.js). On a case study loaded directly, the link
 * (index.html#menu) loads the index, which goes straight to the menu behind its preloader
 * (Jesse: Portfolio never takes you back to the top).
 *
 * While the menu is showing the link is disabled (aria-disabled, no hover underline, default
 * cursor; nav.css), since there's nowhere to go.
 *
 * On index the project gallery replaced the menu (2026-12-02): given `gallery`, Portfolio lands on
 * the gallery's top (its heading under the header) and is disabled while the gallery fills the
 * screen.
 */

import { gsap, ScrollTrigger, lenis, reducedMotion } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';

export const TIMING = {
  out: 0.9, // to black
  outEase: 'power2.inOut',
  hold: 0.8, // at least this long all black after the jump (then until the page draws smoothly
             // again, whenSmooth), while the carousel finishes moving to the menu slide
             // (its slide wipe and the statement's text wiping away take 1 s, power4.inOut, so
             // by 0.8 s they are all but done; was 1.05)
  in: 1.2, // the black fading away from over the menu
  inEase: 'power2.inOut',
};
const BLACK = '#0b0b0b';

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/* Resolves once the browser draws smoothly again: `count` frames in a row each under `under` ms,
   or after `maxWait` seconds whatever happens (2026-11-30, Jesse: the unfold stuttered at its start
   from the hero; the jump to the menu keeps the page busy for a while, the hero and the carousel
   catching up, longer on a busy machine than the fixed hold). */
function whenSmooth({ count = 6, under = 22, maxWait = 2 } = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let run = 0;
    const tick = (now) => {
      run = now - last < under ? run + 1 : 0;
      last = now;
      if (run >= count || now - start > maxWait * 1000) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export function createMenuWipe({ carousel, section, menu, gallery = null }) {
  const button = document.querySelector('.nav-portfolio');
  if (!button || !carousel || !section) return null;

  const veil = document.createElement('div');
  veil.className = 'menu-wipe';
  veil.setAttribute('aria-hidden', 'true');
  Object.assign(veil.style, {
    position: 'fixed', inset: '0', zIndex: '45', background: BLACK,
    opacity: '0', visibility: 'hidden', pointerEvents: 'none',
  });
  document.body.append(veil);
  let busy = false;

  // An element's place on the page from its layout (offsets), not its box on screen: near the top
  // the black section is still lifted by the hero's hold (a transform, hero-video.js), which put
  // the box a screen height higher than where the gallery is once the page is there.
  function layoutTop(el) {
    let y = 0;
    for (let node = el; node; node = node.offsetParent) y += node.offsetTop;
    return y;
  }

  // Where Portfolio lands: the gallery's top, or the menu (the carousel's pin, just before its end).
  function toMenu() {
    if (gallery) return jumpTo(Math.max(0, layoutTop(gallery)));
    const range = carousel.range?.();
    if (!range) return;
    jumpTo(Math.max(0, range.end - 10));
  }
  function jumpTo(y) {
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
    else window.scrollTo(0, y);
    ScrollTrigger.update();
  }

  // `to`: 'menu' (Portfolio) or 'top' (the logo, 2026-11-30, Jesse: the same transition, landing
  // at the top of the index).
  async function play(to = 'menu') {
    busy = true;
    const speed = reducedMotion ? 0.4 : 1;
    veil.style.pointerEvents = 'auto'; // nothing beneath takes a click meanwhile
    await gsap.to(veil, { autoAlpha: 1, duration: TIMING.out * speed, ease: TIMING.outEase });
    await reveal(to);
  }

  // From all black: to the menu (the black fades as the titles unfold) or to the top.
  async function reveal(to = 'menu') {
    busy = true;
    const speed = reducedMotion ? 0.4 : 1;
    if (to === 'top') jumpTo(0);
    else toMenu();
    await frame();
    await frame();
    // Back at the top, the scroll effects measure again: in the jump the hero's picture was placed
    // from the hero's pinned box before the pin had let go, 900 px off (2026-11-30), and stayed so.
    if (to === 'top') ScrollTrigger.refresh();
    if (TIMING.hold) await new Promise((resolve) => gsap.delayedCall(TIMING.hold, resolve));
    await whenSmooth(); // and longer if the page is still catching up with the jump
    veil.style.pointerEvents = 'none';
    if (to === 'menu') menu?.replay(); // the titles unfold as the black fades
    await gsap.to(veil, { autoAlpha: 0, duration: TIMING.in * speed, ease: TIMING.inEase });
    busy = false;
  }

  // Disabled while the menu shows, not while a case study is open over it (the link reads Back
  // there, and the router takes it; the layer opening or closing switches the scroller).
  // In the gallery: its top at or above the top of the screen, its end still below the middle.
  const inGallery = () => {
    if (!gallery) return false;
    const box = gallery.getBoundingClientRect();
    return box.top <= 10 && box.bottom > window.innerHeight / 2;
  };
  const onMenuNow = () => section.classList.contains('is-menu') || inGallery();
  const markDisabled = () => {
    const onMenu = onMenuNow() && !document.querySelector('.page-layer');
    if (onMenu) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  };
  new MutationObserver(markDisabled).observe(section, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('site:scroller', () => requestAnimationFrame(markDisabled)); // after the layer is added or removed
  if (gallery) {
    let was = null;
    gsap.ticker.add(() => {
      const now = inGallery();
      if (now !== was) { was = now; markDisabled(); }
    });
  }
  markDisabled();

  // Arriving from a case study loaded on its own (index.html#menu): the page starts black under the
  // preloader; once the preloader has finished (the page measured and settled), it moves to the
  // menu and the black fades as the titles unfold, as from the button. The hash is dropped, so a
  // reload starts at the top as usual.
  if (location.hash === '#menu') {
    history.replaceState(history.state, '', location.pathname + location.search);
    busy = true;
    gsap.set(veil, { autoAlpha: 1 });
    veil.style.pointerEvents = 'auto';
    whenPreloaded().then(reveal);
  }

  button.addEventListener('click', (event) => {
    // A case study open over the index: the router takes it back to the menu.
    if (document.querySelector('.page-layer')) return;
    event.preventDefault();
    if (busy || onMenuNow()) return;
    play();
  });

  // The logo: the same fade, landing at the top of the index; at the top already, nothing. With a
  // case study open over the index, the router takes it (menu-to-page.js lands at the top too).
  const logo = document.querySelector('.nav-logo a');
  logo?.addEventListener('click', (event) => {
    if (document.querySelector('.page-layer')) return;
    event.preventDefault();
    if (busy || window.scrollY < 10) return;
    play('top');
  });

  return { play };
}
