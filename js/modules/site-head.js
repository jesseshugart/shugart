/**
 * The site header on the index (2026-12-22, Jesse; css/site-head.css). It rides up with the light
 * blue section (.statement), its items 50 px below the section's top edge, and stops once the
 * section's top reaches the window's top, its items then 50 px from the window's top (Jesse); scrolling back up it rides down with the section again. The section is lifted by
 * hero-turn.js at its own speed, so CSS sticky can't follow it: the header is placed each frame
 * from the section's place on screen.
 * While a case page is open over the index (.in-page, set by core/router.js) it sits at the top
 * and the router takes the logo: back to Selected Works (works-row.js). With nothing open, the logo
 * puts the page on Selected Works. The name (an about page) and Contact link to # for now, and do
 * nothing; Menu opens the menu (menu-pages.js). Also started on a case page loaded on its own (case-entry.js), where there is no
 * section to follow and the stylesheet holds the header at the top.
 *
 * On a page with a dark background its logo, name and links are ON_DARK (2026-12-28, Jesse;
 * headColour). The page's own background colour decides, so a new dark page needs nothing more.
 */

import { gsap, lenis } from '../core/setup.js';
import { site } from '../core/site.js';

const GAP = 0; // px from the section's top edge to the header's top; its own 50 px padding puts its items 50 px below
const ON_DARK = '#cecece'; // the header's colour over a dark page
const DARK_BELOW = 0.4;    // a background darker than this (0 black, 1 white) counts as dark

// The header's colour for the page it is over: `main` is a page's <main>, or null for the index.
// At once, or over `duration` seconds, in step with a background changing. Called by the router for
// every page, and by the transitions that fade the background (works-row.js, case-template.js).
let shownOnDark = false;
export function headColour(main, { duration = 0, ease = 'none' } = {}) {
  const head = document.querySelector('[data-site-head]');
  const dark = Boolean(main) && isDark(getComputedStyle(main).backgroundColor);
  if (!head || dark === shownOnDark) return;
  shownOnDark = dark;
  gsap.killTweensOf(head, 'color');
  const from = getComputedStyle(head).color;
  gsap.set(head, { clearProps: 'color' }); // back to the stylesheet's colour, to read it
  const to = dark ? ON_DARK : getComputedStyle(head).color;
  gsap.fromTo(head, { color: from }, {
    color: to, duration, ease,
    onComplete: () => { if (!dark) gsap.set(head, { clearProps: 'color' }); },
  });
}

function isDark(colour) {
  const [r, g, b, a = 1] = colour.match(/[\d.]+/g).map(Number);
  return a > 0 && (0.299 * r + 0.587 * g + 0.114 * b) / 255 < DARK_BELOW;
}

export function init() {
  const head = document.querySelector('[data-site-head]');
  if (!head) return;
  const cover = document.querySelector('.statement');
  const setY = gsap.quickSetter(head, 'y', 'px');
  const inPage = () => document.documentElement.classList.contains('in-page');

  gsap.ticker.add(() => {
    if (!cover || inPage() || site.frozen) return; // the stylesheet holds it at the top; the menu holds it still
    setY(Math.max(0, cover.getBoundingClientRect().top) + GAP);
  });

  // The links still to come (#): nothing, rather than the browser's jump to the top
  head.querySelectorAll('a[href="#"]').forEach((link) => {
    link.addEventListener('click', (e) => e.preventDefault());
  });

  // The logo on the index with nothing open: onto Selected Works
  const works = document.querySelector('section.works');
  head.querySelector('.site-head__logo')?.addEventListener('click', (e) => {
    if (inPage() || !works) return; // over or on another page menu-pages.js takes it (the way back)
    e.preventDefault();
    const y = works.getBoundingClientRect().top + window.scrollY;
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
    else window.scrollTo(0, y);
  });
}
