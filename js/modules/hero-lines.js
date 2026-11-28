/*
 * The hero's side lines sit on their own fixed layer (.hero-lines), above the section that
 * rises over the hero, so it never covers them. Each frame the layer is moved onto the hero's
 * box, so the lines keep up with the pin, the parallax and the scroll.
 */
import { gsap } from '../core/setup.js';

export function init() {
  const layer = document.querySelector('.hero-lines');
  const hero = document.querySelector('.landing-container');
  if (!layer || !hero) return;

  let shown = null;
  gsap.ticker.add(() => {
    const top = Math.round(hero.getBoundingClientRect().top * 100) / 100;
    if (top === shown) return;
    shown = top;
    layer.style.transform = `translate3d(0, ${top}px, 0)`;
    // Off the top of the screen with the hero: nothing to show.
    layer.style.visibility = top + hero.offsetHeight < -window.innerHeight * 0.5 ? 'hidden' : '';
  });
}
