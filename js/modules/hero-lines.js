/*
 * The hero's foreground (title, tagline, scroll indicator, side lines) sits on its own fixed layer
 * (.hero-front), above the section that
 * rises over the hero, so it never covers them. Each frame the layer is moved onto the hero's
 * box (plus the foreground's gradual release, heroFront), so the lines keep up with the pin, the
 * release and the scroll.
 */
import { gsap } from '../core/setup.js';
import { heroFront } from './hero-video.js';

export function init() {
  const layer = document.querySelector('.hero-front');
  const hero = document.querySelector('.landing-container');
  if (!layer || !hero) return;

  let shown = null;
  gsap.ticker.add(() => {
    // The hero box's place plus the foreground's release shift (hero-video.js).
    const top = Math.round((hero.getBoundingClientRect().top + heroFront.shift) * 100) / 100;
    if (top === shown) return;
    shown = top;
    layer.style.transform = `translate3d(0, ${top}px, 0)`;
    // Off the top of the screen with the hero: nothing to show.
    layer.style.visibility = top + hero.offsetHeight < -window.innerHeight * 0.5 ? 'hidden' : '';
  });
}
