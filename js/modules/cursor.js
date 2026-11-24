/**
 * Cursor
 * A circle that trails the pointer: it eases toward it, shrinks while it lags behind,
 * fades in on the first mouse move, and fades out when the pointer leaves the window.
 * Elements with data-cursor="scroll" switch it to a larger labelled lens while hovered;
 * data-cursor="hidden" fades it out and shrinks it while over that element (the nav bar).
 *
 * The system cursor stays visible. Only runs for fine pointers (mouse, pen): on touch
 * screens nothing is created. Under prefers-reduced-motion it tracks without easing.
 */

import { gsap, reducedMotion } from '../core/setup.js';

const FOLLOW = { duration: 0.3, ease: 'power3.out' }; // old build: 20% of the gap per frame
const MIN_SCALE = 0.4; // how small the dot gets when the circle is far behind the pointer
const SCALE_FALLOFF = 200; // pixels of lag at which the dot would reach zero (before the floor)

export function init() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const circle = document.createElement('div');
  circle.className = 'cursor-circle';
  circle.setAttribute('aria-hidden', 'true');
  circle.innerHTML = '<span class="cursor-circle__dot"></span><span class="cursor-circle__label"></span>';
  document.body.appendChild(circle);

  const dot = circle.querySelector('.cursor-circle__dot');
  const label = circle.querySelector('.cursor-circle__label');

  gsap.set(circle, { xPercent: -50, yPercent: -50 });

  const follow = reducedMotion ? { duration: 0 } : FOLLOW;
  const moveX = gsap.quickTo(circle, 'x', follow);
  const moveY = gsap.quickTo(circle, 'y', follow);
  // quickSetter ignores the `scale` shorthand; it needs the two axes separately.
  const setDotScaleX = gsap.quickSetter(dot, 'scaleX');
  const setDotScaleY = gsap.quickSetter(dot, 'scaleY');

  const pointer = { x: 0, y: 0 };
  let seen = false; // has the mouse moved yet; until then the circle stays hidden
  let left = false; // the pointer has left the window; its next move puts the circle there at once

  const onMove = (event) => {
    if (event.pointerType === 'touch') return;

    pointer.x = event.clientX;
    pointer.y = event.clientY;

    // First move: put the circle under the pointer, then fade it in.
    if (!seen) {
      seen = true;
      gsap.set(circle, { x: pointer.x, y: pointer.y });
      gsap.to(circle, { opacity: 1, duration: 0.2, ease: 'power2.out' });
    }

    // Back in the window: start from where the pointer enters, not glide from where it left.
    if (left) {
      left = false;
      moveX(pointer.x, pointer.x);
      moveY(pointer.y, pointer.y);
      return;
    }

    moveX(pointer.x);
    moveY(pointer.y);
  };

  // The farther the circle trails the pointer, the smaller the dot.
  const shrinkWithLag = () => {
    if (!seen) return;
    const lag = Math.hypot(pointer.x - gsap.getProperty(circle, 'x'), pointer.y - gsap.getProperty(circle, 'y'));
    const scale = Math.max(MIN_SCALE, 1 - lag / SCALE_FALLOFF);
    setDotScaleX(scale);
    setDotScaleY(scale);
  };

  const hide = () => gsap.to(circle, { opacity: 0, scale: 0.5, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
  const show = () => {
    if (seen) gsap.to(circle, { opacity: 1, scale: 1, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
  };

  // data-cursor="hidden" fades the whole circle out and shrinks it, the same animation as
  // leaving the window, and brings it back on leaving the element. It keeps following
  // underneath, so it is already in place when it returns.
  let hiddenByMode = false;

  const onOver = (event) => {
    const target = event.target.closest('[data-cursor]');
    if (target) {
      circle.dataset.mode = target.dataset.cursor;
      label.textContent = target.dataset.cursorLabel || '';
    } else {
      delete circle.dataset.mode;
      label.textContent = '';
    }

    const shouldHide = target?.dataset.cursor === 'hidden';
    if (shouldHide === hiddenByMode) return;
    hiddenByMode = shouldHide;
    if (shouldHide) hide();
    else show();
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerover', onOver);
  document.addEventListener('mouseleave', () => {
    left = true;
    hide();
  });
  document.addEventListener('mouseenter', show);
  if (!reducedMotion) gsap.ticker.add(shrinkWithLag);
}
