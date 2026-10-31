/**
 * Nav expand
 * Widens the nav pill while the menu is open and shrinks it back when it closes,
 * following the `menu:toggle` event from menu-toggle.js. The open width comes from
 * `--nav-open-width` on .navbar-container (nav.css); the closed width is whatever
 * the content needs, measured at the moment of closing.
 * Opening uses `unfurl` (most of the distance at once, then a long glide);
 * closing uses `hop`. A toggle mid-move starts from the current width.
 * The toggle's four dots take up to SPIN_STEPS hover steps over the pill's move
 * (fewer when it's too short for each to take STEP_TIME):
 * clockwise on opening, counterclockwise on closing. The steps are spread evenly
 * over `spin` seconds (the pill's duration when not given), each easing in and
 * out of its corner; on the pill's ease they'd all be spent in the first half
 * second. Closing spins for the whole move, so its last step lands as the pill
 * stops; opening spins faster and finishes during the pill's long glide.
 * No-ops when the nav isn't on the page.
 */

import { gsap, reducedMotion } from '../core/setup.js';

const OPEN = { duration: 1.4, ease: 'unfurl', spin: 0.9 };
const CLOSE = { duration: 0.8, ease: 'hop' };
const SPIN_STEPS = 2; // most dot steps per open or close
const STEP_TIME = 0.4; // shortest time a step may take (the hover's pace); shorter moves get fewer steps

/* The four dot slots, clockwise from top left, and each dot's home slot in DOM
   order (the grid fills TL, TR, BL, BR). nav.css's hover moves every dot to the
   next slot clockwise. */
const SLOTS = [[0, 0], [1, 0], [1, 1], [0, 1]];
const HOME = [0, 1, 3, 2];

export function init() {
  const bar = document.querySelector('.navbar-container');
  if (!bar) return;

  const toggle = bar.querySelector('.menu-toggle');
  const dots = toggle ? [...toggle.querySelectorAll('span')] : [];

  let tween;
  let spin;
  let spinEnd = 0; // slot shift, from home, that the running spin ends on

  // dir 1 steps clockwise, -1 counterclockwise; timing is OPEN or CLOSE so the dots
  // stop with the pill.
  function spinDots(dir, timing) {
    if (dots.length !== 4 || reducedMotion) return;

    const style = getComputedStyle(toggle);
    const stepX = parseFloat(style.getPropertyValue('--step-x'));
    const stepY = parseFloat(style.getPropertyValue('--step-y'));
    const offset = (i, shift) => {
      const home = SLOTS[HOME[i]];
      const [col, row] = SLOTS[(HOME[i] + shift + 400) % 4];
      return [(col - home[0]) * stepX, (row - home[1]) * stepY];
    };

    // A toggle mid-spin carries on from where the dots are, stepping from the slots
    // the interrupted spin was heading for. Otherwise start from the CSS state: the
    // hover has already moved every dot one step clockwise.
    const interrupted = spin?.isActive();
    spin?.kill();
    const base = interrupted ? spinEnd : toggle.matches(':hover') ? 1 : 0;
    const steps = Math.max(1, Math.min(SPIN_STEPS, Math.floor(timing.duration / STEP_TIME)));
    spinEnd = base + dir * steps;

    toggle.classList.add('is-spinning');
    spin = gsap.timeline({
      onComplete: () => {
        // Every slot is filled at rest whichever dot sits where, so handing the
        // transforms back to CSS changes nothing on screen. Flush that style
        // before transitions return, or they'd animate the hand-back.
        gsap.set(dots, { clearProps: 'transform' });
        getComputedStyle(dots[0]).transform;
        toggle.classList.remove('is-spinning');
      },
    });

    dots.forEach((dot, i) => {
      const path = Array.from({ length: steps }, (_, step) => offset(i, base + dir * (step + 1)));
      path.unshift(interrupted ? [gsap.getProperty(dot, 'x'), gsap.getProperty(dot, 'y')] : offset(i, base));
      spin.to(dot, {
        keyframes: { x: path.map(([x]) => x), y: path.map(([, y]) => y), easeEach: 'sine.inOut' },
        duration: timing.spin ?? timing.duration,
        ease: 'none',
      }, 0);
    });
  }

  document.addEventListener('menu:toggle', ({ detail: { open } }) => {
    const from = bar.offsetWidth;
    tween?.kill();

    let to;
    if (open) {
      to = parseFloat(getComputedStyle(bar).getPropertyValue('--nav-open-width'));
      if (!to) return;
      spinDots(1, OPEN);
    } else {
      // Measure the natural width; the fromTo below restores `from` before the next paint.
      bar.style.width = '';
      to = bar.offsetWidth;
      spinDots(-1, CLOSE);
    }

    const { duration, ease } = open ? OPEN : CLOSE;
    tween = gsap.fromTo(bar, { width: from }, {
      width: to,
      duration: reducedMotion ? 0 : duration,
      ease,
      // Once closed, hand the width back to the content so it can change later.
      clearProps: open ? '' : 'width',
    });
  });
}
