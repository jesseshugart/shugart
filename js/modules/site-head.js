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
 */

import { gsap, lenis } from '../core/setup.js';
import { site } from '../core/site.js';

const GAP = 0; // px from the section's top edge to the header's top; its own 50 px padding puts its items 50 px below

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
