/**
 * Cursor
 * A circle that trails the pointer: it eases toward it, shrinks while it lags behind,
 * fades in on the first mouse move, and fades out when the pointer leaves the window.
 * Elements with data-cursor="scroll" switch it to a larger labelled lens while hovered;
 * data-cursor="hidden" fades it out and shrinks it while over that element (the nav bar).
 * data-cursor="fill" (2026-11-30, Jesse: the resume's Download PDF) makes the circle fill that
 * element: it takes the element's size and corner rounding and holds on its centre (through any
 * scroll) until the pointer leaves, then eases back to the circle and follows again (FILL).
 * Over a link in the header (HEADER_LINKS) the circle shrinks to 20% of its size (2026-12-28, Jesse;
 * data-mode="link" in cursor.css).
 * Carousel (2026-12-07, Jesse: in place of the statement carousel's progress bars): while the
 * carousel is pinned (`carousel:progress` from statement-carousel.js) the circle opens into a ring
 * (RING): a faint track, a white arc filling clockwise from the top with the slide's progress, and
 * the slide's number in the centre, which rolls to the next on a slide change.
 * Touch: while the menu breathes and the pointer is on her face (`hero:face-touch`, from
 * hero-glitch.js) it eases into a lighter touch: larger, its dot faded, over a blur lens.
 *
 * The system pointer is hidden (cursor.css, `has-cursor-circle`), except where the circle steps
 * aside and over the tuning panels. Only runs for fine pointers (mouse, pen): on touch
 * screens nothing is created. Under prefers-reduced-motion it tracks without easing.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { site, onSitePause } from '../core/site.js';

const FOLLOW = { duration: 0.3, ease: 'power3.out' }; // old build: 20% of the gap per frame
// data-cursor="fill": the circle taking an element's shape, and giving it back.
const FILL = { duration: 0.45, ease: 'power3.out' };
const HEADER_LINKS = ':is(header, .site-head) a[href]'; // the links the circle shrinks over
const MIN_SCALE = 0.4; // how small the dot gets when the circle is far behind the pointer
const SCALE_FALLOFF = 200; // pixels of lag at which the dot would reach zero (before the floor)
const TOUCH_EASE = 'power3.out';
// The carousel's ring: its size (px), the ease into and out of it, and the number's roll.
const RING = { size: 100, duration: 0.6, ease: 'power3.out', roll: 0.5, rollEase: 'power3.out' };

/* The touch look's settings (the tuning panel: Page elements > Cursor). Colors are #rrggbb or
   #rrggbbaa (the last two digits the opacity). */
export const params = {
  touchOn: true, // the touch look at all (off: the circle stays as it is on her face)
  touchSize: 57, // the circle's size on her face, px (50 normally; 81 until 2026-12-02, Jesse: 30% smaller across her whole face)
  touchDot: 0.04, // the white dot's opacity (it still shrinks while trailing, a circle inside the circle)
  touchDuration: 0.8, // seconds to ease in and out
  touchPreview: false, // show the touch look everywhere, for tuning (leave off)
  lensBlurOn: true, // backdrop filter behind the lens
  lensBlur: 8.5, // its blur, px
  lensGradient: true, // radial gradient from the centre color to the edge color; off: the centre color, flat
  lensCenter: '#ffffff17', // centre color (20% white)
  lensEdge: '#ffffff14', // edge color (8% white)
  lensFrom: 40, // where the gradient starts, % of the radius
  lensTo: 52, // where it reaches the edge color, % of the radius
  lensAmount: 0.17, // the fill's opacity overall (the gradient's strength)
  shadowOn: true, // drop shadow under the lens
  shadowColor: '#29292966',
  shadowX: 0, // px
  shadowY: 19, // px
  shadowBlur: 37, // px
  shadowSpread: -13, // px
  shadowInset: false, // inside the lens instead of under it
};

// Set once the cursor exists (fine pointers only).
let refresh = () => {};

/* Re-applies `params`. */
export function update() {
  refresh();
}

// '#rrggbb' or '#rrggbbaa' as rgba(), its alpha times `amount`.
const rgba = (hex, amount = 1) => {
  const h = String(hex || '#ffffff').replace('#', '');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  const a = h.length >= 8 ? n(6) / 255 : 1;
  return `rgba(${n(0)}, ${n(2)}, ${n(4)}, ${+Math.min(1, a * amount).toFixed(4)})`;
};

export function init() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const circle = document.createElement('div');
  circle.className = 'cursor-circle';
  circle.setAttribute('aria-hidden', 'true');
  circle.innerHTML = '<span class="cursor-circle__dot"></span><span class="cursor-circle__label"></span>'
    + '<svg class="cursor-circle__ring" viewBox="0 0 100 100"><circle class="cursor-circle__track" cx="50" cy="50" r="49"/>'
    + '<circle class="cursor-circle__arc" cx="50" cy="50" r="49" pathLength="1"/></svg>'
    + '<span class="cursor-circle__count"><span class="cursor-circle__number"></span></span>';
  document.body.appendChild(circle);
  document.documentElement.classList.add('has-cursor-circle'); // hides the system pointer (cursor.css)

  const dot = circle.querySelector('.cursor-circle__dot');
  const label = circle.querySelector('.cursor-circle__label');
  const ring = circle.querySelector('.cursor-circle__ring');
  const arc = circle.querySelector('.cursor-circle__arc');
  const count = circle.querySelector('.cursor-circle__count');
  const number = circle.querySelector('.cursor-circle__number');
  gsap.set([ring, count], { opacity: 0 });

  // The touch look's blur, under the circle (see .cursor-lens in cursor.css).
  const lens = document.createElement('div');
  lens.className = 'cursor-lens';
  lens.setAttribute('aria-hidden', 'true');
  document.body.appendChild(lens);
  gsap.set(lens, { xPercent: -50, yPercent: -50, scale: 50 / params.touchSize });

  // The lens's look from `params`: its fill, blur and shadow (opacity and scale are GSAP's).
  const style = () => {
    const p = params;
    const amount = Math.max(0, p.lensAmount);
    const from = Math.max(0, Math.min(100, p.lensFrom));
    const to = Math.max(from, Math.min(100, p.lensTo));
    lens.style.width = lens.style.height = `${p.touchSize}px`;
    lens.style.background = p.lensGradient
      ? `radial-gradient(circle closest-side, ${rgba(p.lensCenter, amount)} ${from}%, ${rgba(p.lensEdge, amount)} ${to}%)`
      : rgba(p.lensCenter, amount);
    const blur = p.lensBlurOn && p.lensBlur > 0 ? `blur(${p.lensBlur}px)` : 'none';
    lens.style.backdropFilter = blur;
    lens.style.webkitBackdropFilter = blur;
    lens.style.boxShadow = p.shadowOn
      ? `${p.shadowInset ? 'inset ' : ''}${p.shadowX}px ${p.shadowY}px ${p.shadowBlur}px ${p.shadowSpread}px ${rgba(p.shadowColor)}`
      : 'none';
  };

  gsap.set(circle, { xPercent: -50, yPercent: -50 });

  // data-cursor="fill": the element the circle is filling, or null.
  let filling = null;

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
      applyTouch();
      return;
    }

    if (filling) return; // held on the element it fills
    moveX(pointer.x);
    moveY(pointer.y);
  };

  // Filling an element: on its centre, the dot whole.
  const holdOnFill = () => {
    const r = filling.getBoundingClientRect();
    moveX(r.left + r.width / 2);
    moveY(r.top + r.height / 2);
    setDotScaleX(1);
    setDotScaleY(1);
    gsap.set(lens, { x: gsap.getProperty(circle, 'x'), y: gsap.getProperty(circle, 'y') });
  };

  // The farther the circle trails the pointer, the smaller the dot.
  const shrinkWithLag = () => {
    if (!seen) return;
    if (filling) { holdOnFill(); return; }
    const lag = Math.hypot(pointer.x - gsap.getProperty(circle, 'x'), pointer.y - gsap.getProperty(circle, 'y'));
    const scale = Math.max(MIN_SCALE, 1 - lag / SCALE_FALLOFF);
    setDotScaleX(scale);
    setDotScaleY(scale);
    // The lens sits exactly on the circle and shrinks with it.
    gsap.set(lens, { x: gsap.getProperty(circle, 'x'), y: gsap.getProperty(circle, 'y') });
  };

  // Touch: eases between the plain circle and the lighter touch on her face. `wanted` is what the
  // hero asks for; a hover mode (the nav's hidden, scroll) holds it off, and it applies once the
  // mode ends, so a signal that arrives during one isn't lost.
  let touching = false;
  let wanted = false;
  const setTouch = (on, force = false) => {
    if (on === touching && !force) return;
    touching = on;
    const ease = { duration: reducedMotion ? 0 : params.touchDuration, ease: TOUCH_EASE, overwrite: 'auto' };
    const size = on ? params.touchSize : 50;
    // Back to normal, the inline size is cleared so the stylesheet's sizes (the hover modes) apply again.
    gsap.to(circle, { width: size, height: size, ...ease, onComplete: on ? undefined : () => gsap.set(circle, { clearProps: 'width,height' }) });
    gsap.to(dot, { opacity: on ? params.touchDot : 1, ...ease });
    gsap.to(lens, { opacity: on ? 1 : 0, scale: (on ? size : 50) / params.touchSize, ...ease });
  };
  // Preview shows the look everywhere, except in a hover mode or with the pointer out of the window.
  const applyTouch = (force = false) => setTouch(params.touchOn !== false && (wanted || params.touchPreview) && !circle.dataset.mode && !left && !ringOn, force);
  style();
  refresh = () => {
    style();
    applyTouch(true);
  };
  document.addEventListener('hero:face-touch', (event) => {
    wanted = Boolean(event.detail?.on);
    applyTouch();
  });

  // The carousel's ring. `carousel` is the last state the carousel announced; the ring shows while
  // it is pinned and no page is open over the index.
  let ringOn = false;
  const carousel = { on: false, index: -1, progress: 0 };
  const pad = (i) => String(i + 1).padStart(2, '0');
  const setRing = (on) => {
    if (on === ringOn || filling) return;
    ringOn = on;
    if (on) setTouch(false);
    const ease = { duration: reducedMotion ? 0 : RING.duration, ease: RING.ease, overwrite: 'auto' };
    const size = on ? RING.size : 50;
    circle.style.transition = 'none'; // the stylesheet's size transition would fight the tween
    gsap.to(circle, {
      width: size, height: size, ...ease,
      onComplete: on ? undefined : () => {
        gsap.set(circle, { clearProps: 'width,height' });
        circle.style.transition = '';
        applyTouch();
      },
    });
    gsap.to(dot, { opacity: on ? 0 : 1, ...ease });
    gsap.to([ring, count], { opacity: on ? 1 : 0, ...ease });
  };
  // The number rolls up to the next slide (down going back), out of the count's mask.
  const setNumber = (index) => {
    const from = carousel.index;
    carousel.index = index;
    gsap.killTweensOf(number);
    if (from < 0 || reducedMotion || !ringOn) {
      number.textContent = pad(index);
      gsap.set(number, { yPercent: 0 });
      return;
    }
    const dir = index > from ? 1 : -1;
    gsap.to(number, {
      yPercent: -100 * dir, duration: RING.roll / 2, ease: 'power2.in',
      onComplete: () => {
        number.textContent = pad(index);
        gsap.fromTo(number, { yPercent: 100 * dir }, { yPercent: 0, duration: RING.roll / 2, ease: RING.rollEase });
      },
    });
  };
  const applyRing = () => setRing(carousel.on && !site.paused);
  document.addEventListener('carousel:progress', (event) => {
    const { on, index, progress } = event.detail || {};
    carousel.on = Boolean(on);
    carousel.progress = progress || 0;
    if (index !== carousel.index) setNumber(index);
    arc.style.strokeDashoffset = String(1 - carousel.progress);
    arc.style.visibility = carousel.progress > 0.002 ? "" : "hidden"; // a round end would show a dot at 0
    applyRing();
  });
  onSitePause(applyRing);

  const hide = () => {
    gsap.to(circle, { opacity: 0, scale: 0.5, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
    setTouch(false);
  };
  const show = () => {
    if (seen) gsap.to(circle, { opacity: 1, scale: 1, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
    applyTouch();
  };

  // data-cursor="hidden" fades the whole circle out and shrinks it, the same animation as
  // leaving the window, and brings it back on leaving the element. It keeps following
  // underneath, so it is already in place when it returns.
  let hiddenByMode = false;

  // data-cursor="fill": the circle becomes the element's shape and holds on it; leaving it, back to
  // the circle, following the pointer. The stylesheet's size transition is off meanwhile, so the
  // shape follows the tween exactly.
  const setFill = (el) => {
    if (el === filling) return;
    filling = el;
    const ease = { duration: reducedMotion ? 0 : FILL.duration, ease: FILL.ease, overwrite: 'auto' };
    if (el) {
      const r = el.getBoundingClientRect();
      const radius = getComputedStyle(el).borderRadius || '0px';
      circle.style.transition = 'none';
      gsap.to(circle, { width: r.width, height: r.height, borderRadius: radius, ...ease });
      gsap.to(dot, { borderRadius: radius, ...ease });
      holdOnFill();
    } else {
      gsap.to(circle, {
        width: 50, height: 50, borderRadius: '50%', ...ease,
        onComplete: () => {
          gsap.set(circle, { clearProps: 'width,height,borderRadius' });
          circle.style.transition = '';
          applyTouch(true);
        },
      });
      gsap.to(dot, { borderRadius: '50%', ...ease, onComplete: () => gsap.set(dot, { clearProps: 'borderRadius' }) });
      moveX(pointer.x);
      moveY(pointer.y);
    }
    applyRing();
  };

  const onOver = (event) => {
    const target = event.target.closest('[data-cursor]');
    setFill(target?.dataset.cursor === 'fill' ? target : null);
    if (target) {
      circle.dataset.mode = target.dataset.cursor;
      label.textContent = target.dataset.cursorLabel || '';
    } else if (event.target.closest(HEADER_LINKS)) {
      circle.dataset.mode = 'link';
      label.textContent = '';
    } else {
      delete circle.dataset.mode;
      label.textContent = '';
    }

    applyTouch();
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
    setFill(null);
    hide();
  });
  document.addEventListener('mouseenter', show);
  if (!reducedMotion) gsap.ticker.add(shrinkWithLag);
  else gsap.ticker.add(() => gsap.set(lens, { x: gsap.getProperty(circle, 'x'), y: gsap.getProperty(circle, 'y') }));
}
