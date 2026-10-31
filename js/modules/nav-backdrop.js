/**
 * Nav backdrop
 * Keeps .navbar-backdrop, the pill's blended twin (see nav.css), exactly under the nav
 * pill. The pill's place comes from the header's flex layout and its moves from other
 * modules (the intro's fade and drop, nav-expand.js's width), so rather than repeat any
 * of that, the twin copies the pill's on-screen box, opacity and visibility each tick,
 * after GSAP has rendered, and writes only what changed.
 * No-ops when either element isn't on the page.
 */

import { gsap } from '../core/setup.js';

export function init() {
  const bar = document.querySelector('.navbar-container');
  const twin = document.querySelector('.navbar-backdrop');
  if (!bar || !twin) return;

  let last = '';

  gsap.ticker.add(() => {
    const { left, top, width, height } = bar.getBoundingClientRect();
    const { opacity, visibility } = getComputedStyle(bar);
    const next = `${left} ${top} ${width} ${height} ${opacity} ${visibility}`;
    if (next === last) return;
    last = next;

    Object.assign(twin.style, {
      transform: `translate(${left}px, ${top}px)`,
      width: `${width}px`,
      height: `${height}px`,
      opacity,
      visibility,
    });
  });
}
