/**
 * About (about.html), a PLACEHOLDER page (2026-12-22, Jesse). Its title rises from a mask when the
 * page's entrance starts (the archive's timing: 1.1 s, power2.out), so it comes in as the
 * archive's does after the menu's card has grown into it.
 * mount(main, { entered }) returns { unmount, leave }.
 */

import { gsap, SplitText } from '../core/setup.js';

const RISE_TIME = 1.1;
const RISE_EASE = 'power2.out';
const LEAVE_SPEED = 2.5;

export function mount(main, { entered = Promise.resolve() } = {}) {
  const title = main.querySelector('.abt__title');
  if (!title) return () => {};
  let gone = false;
  let split = null;
  let opening = null;
  gsap.set(title, { autoAlpha: 0 });

  const fonts = document.fonts?.ready ?? Promise.resolve();
  Promise.all([entered, fonts]).then(() => {
    if (gone) return;
    gsap.set(title, { autoAlpha: 1 });
    split = SplitText.create(title, { type: 'lines', mask: 'lines' });
    opening = gsap.from(split.lines, { yPercent: 100, duration: RISE_TIME, ease: RISE_EASE });
  });

  const leave = () => new Promise((resolve) => {
    if (!opening) return resolve();
    opening.timeScale(LEAVE_SPEED);
    opening.eventCallback('onReverseComplete', resolve);
    opening.reverse();
  });

  const unmount = () => {
    gone = true;
    opening?.kill();
    split?.revert();
  };

  return { unmount, leave };
}
