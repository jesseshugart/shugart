/**
 * Menu dock
 * The menu bar docked at the bottom centre of the page, after unanim.studio's menu. Its
 * button (the four dots and the chip) opens the panel above it and closes it again; so do
 * Escape, a click anywhere outside the menu, and a click on any of the panel's links.
 *
 * The look and every timing live in nav.css ("Menu dock"). This file only:
 *   - switches `is-open` on the container,
 *   - keeps the button's aria in step,
 *   - makes the panel unreachable while it's closed (inert),
 *   - locks the page's scroll while it's open (lockScroll, below),
 *   - shrinks the page while it's open (the hero faked: her and the name only) and sets the
 *     top bar's height (recede, below),
 *   - numbers the panel's lines (--i) in reading order, which nav.css turns into their
 *     one-after-another delays.
 * Each change is announced with `menu:toggle` (detail: { open }), as menu-toggle.js did.
 * Links to "#" are placeholders for pages still to come: they close the menu and go nowhere.
 * No-ops when the dock isn't on the page.
 */

import { activeScroller } from '../core/setup.js';
import { videoBox } from './hero-turn.js';

/* Scroll lock: while the menu is open, the scroller in use (the page's Lenis, or the layer's
   when a case study is open over the index) is stopped, as the preloader and the router stop
   it. On closing it starts again only if the menu was what stopped it, so a transition that
   stopped it meanwhile keeps it stopped. Without Lenis (reduced motion) the scroller's
   overflow is hidden instead. */
let locked = null; // { lenis } or { element }, whatever lockScroll(true) stopped

function lockScroll(on) {
  if (on) {
    const { lenis, element } = activeScroller;
    if (lenis) {
      locked = lenis.isStopped ? null : { lenis };
      lenis.stop();
    } else {
      const target = element === window ? document.documentElement : element;
      locked = { element: target };
      target.style.overflow = 'hidden';
    }
  } else if (locked) {
    if (locked.lenis) locked.lenis.start();
    else locked.element.style.overflow = '';
    locked = null;
  }
}

/* The page receding (nav.css, "The page receding"): while the menu is open the page shrinks by
   --recede-scale (at most --recede-side-max off each side) behind the dim and the black bars,
   around the middle of the screen. Every layer that shrinks gets the screen's middle as its
   transform-origin, measured from its own box when the menu opens, so all of them shrink
   together as one page. The layers are looked up each time the menu opens.

   The hero is faked: only her and the name shrink, not the background behind her. The still
   counts only while it's in front (before she has landed it draws her; after, it goes behind
   and draws only the background). */
const HERO_LAYERS = [
  '.hero-dormant:not(.is-behind)', // her during the rise (the still)
  '.intro-video-container',        // her once she has landed (the video, cut out)
  '.title-container',              // the name and tagline
];

/* Everything else on the page shrinks for real: each of .page-wrapper's children but these
   (the menu and its overlay, the header, and the hero, done above). */
const PAGE_SKIP = [
  '.menu-recede',
  '.navbar-container',
  '.navbar-backdrop',
  'header',
  '.site-head',
  'script',
  '.hero-dormant',
  '.hero-title-layer',
  '.hero-front',
];

/* The page's own layers. A section shrinks whole, unless it holds something ScrollTrigger has
   pinned (a .pin-spacer): a pinned element is fixed to the window, and shrinking anything around
   it would make that element the frame instead, so it jumps. There the pinned element itself
   shrinks, and the rest of the section piece by piece. A case study open over the index
   (core/router.js's .page-layer) shrinks as one layer. */
function pageLayers() {
  const layers = [];
  const visit = (element) => {
    if (element.classList.contains('pin-spacer') || element.querySelector('.pin-spacer')) {
      [...element.children].forEach(visit);
    } else {
      layers.push(element);
    }
  };
  const wrapper = document.querySelector('.page-wrapper');
  [...(wrapper?.children || [])].forEach((child) => {
    if (PAGE_SKIP.some((selector) => child.matches(selector))) return;
    if (child.querySelector('.landing-container')) return; // the hero's pin, done in HERO_LAYERS
    visit(child);
  });
  const caseStudy = document.querySelector('.page-layer');
  if (caseStudy) layers.push(caseStudy);
  return layers;
}

/* The transform-origin that makes `layer` shrink around the screen point (x, y). It's measured
   from the layer's own box; a translation in its `transform` (hero-turn.js moves the section
   beneath the hero that way) is taken back out, since `scale` applies before it. A `translate`
   applies after `scale`, so the measured box is already right for it. */
function originFor(layer, x, y) {
  const box = layer.getBoundingClientRect();
  const transform = getComputedStyle(layer).transform;
  const moved = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : { m41: 0, m42: 0 };
  return `${x - box.left + moved.m41}px ${y - box.top + moved.m42}px`;
}

/* Her picture's top edge on screen: the video frame's top (hero-turn.js videoBox(), measured
   from the hero box, then moved with the video container), but never above the hero box, which
   crops it. */
function videoFrameTop(container) {
  const hero = document.querySelector('.landing-container');
  if (!hero) return container.getBoundingClientRect().top;
  const heroBox = hero.getBoundingClientRect();
  const frameTop = container.getBoundingClientRect().top + (videoBox(heroBox).top - heroBox.top);
  return Math.max(frameTop, heroBox.top);
}

/* The movement: one GSAP tween of `recede.p` (0 closed, 1 open), applied every frame to the
   overlay (--recede-p, which nav.css turns into the dim and the bars' slide) and to each layer's
   CSS `scale`. Driven here rather than by CSS transitions (2026-12-16, Jesse: an occasional
   one-frame flash on toggling): the browser runs CSS transitions of transform, scale and
   background-color on the compositor, and as one finishes it can show the start value for a
   frame if the main thread is late, which the WebGL hero often makes it. GSAP writes the actual
   value each frame, so there is nothing stale to fall back to. Closing or opening part way
   carries on from where it is. */
const RECEDE = {
  inTime: 0.8, inEase: 'dockIn',     // opening (unanim's: 0.8s cubic-bezier(.32,.72,0,1))
  outTime: 0.52, outEase: 'dockOut', // closing (unanim's: 0.52s cubic-bezier(.65,0,.35,1))
};
const recedeState = { p: 0, scale: 1 };
let recedeTween = null;

let receded = []; // the layers the last opening shrank, so closing grows the same ones back

function applyRecede(overlay) {
  const { p, scale } = recedeState;
  overlay?.style.setProperty('--recede-p', p.toFixed(4));
  const s = 1 + (scale - 1) * p;
  receded.forEach((layer) => { layer.style.scale = p > 0 ? s.toFixed(5) : ''; });
}

function recede(overlay, on) {
  if (on) {
    // Opening again before the last close has finished: let go of those layers first, so they
    // are measured at full size.
    receded.forEach((layer) => { layer.style.scale = ''; });
    // The scale: --recede-scale, unless that would pull each side in by more than
    // --recede-side-max; then the scale that pulls in exactly that much.
    const root = document.documentElement;
    const wanted = parseFloat(getComputedStyle(root).getPropertyValue('--recede-scale')) || 1;
    const sideMax = parseFloat(getComputedStyle(root).getPropertyValue('--recede-side-max')) || 0;
    const scale = Math.max(wanted, 1 - (2 * sideMax) / innerWidth);
    root.style.setProperty('--recede-scale-now', String(scale));
    const middleX = innerWidth / 2;
    const middleY = innerHeight / 2;

    const hero = HERO_LAYERS.map((selector) => document.querySelector(selector)).filter(Boolean);
    receded = [...hero, ...pageLayers()];
    receded.forEach((layer) => {
      layer.style.transformOrigin = originFor(layer, middleX, middleY);
    });
    recedeState.scale = scale;

    // The top bar. When her picture starts at the screen's top (or above it), shrinking it
    // around the middle of the screen brings its top edge down to scale x top + (1 - scale) x
    // middleY, opening a gap there, as a whole page would at its top. The bar covers that gap.
    const tops = [];
    hero.forEach((layer) => {
      if (layer.matches('.hero-dormant')) tops.push(0); // the still is fixed at the screen's top
      if (layer.matches('.intro-video-container')) tops.push(videoFrameTop(layer));
    });
    // That gap is smaller than the sides' (the middle is nearer the top than the sides), so
    // the bar is as tall as the side bars are wide, for an even frame; never less than the gap.
    const gaps = tops.filter((top) => top <= 1).map((top) => scale * top + (1 - scale) * middleY);
    const gap = Math.max(0, ...gaps);
    const side = (1 - scale) * middleX;
    overlay?.style.setProperty('--recede-top', `${gap > 0 ? Math.max(gap, side) : 0}px`);

    // The bottom bar, the same way: when the page's end is on screen, shrinking lifts it to
    // scale x bottom + (1 - scale) x middleY, opening a gap below it.
    const ends = receded.filter((layer) => !hero.includes(layer)).map((layer) => layer.getBoundingClientRect().bottom);
    const end = ends.length ? Math.max(...ends) : Infinity;
    const gapBelow = end <= innerHeight + 1 ? innerHeight - (scale * end + (1 - scale) * middleY) : 0;
    overlay?.style.setProperty('--recede-bottom', `${gapBelow > 0 ? Math.max(gapBelow, side) : 0}px`);
  }

  recedeTween?.kill();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  recedeTween = gsap.to(recedeState, {
    p: on ? 1 : 0,
    duration: still ? 0 : (on ? RECEDE.inTime : RECEDE.outTime),
    ease: on ? RECEDE.inEase : RECEDE.outEase,
    onUpdate: () => applyRecede(overlay),
  });
  if (still) applyRecede(overlay);
}

export function init() {
  const dock = document.querySelector('.navbar-container--dock');
  if (!dock) return;

  const button = dock.querySelector('.menu-bar'); // the whole bar is the button
  const panel = dock.querySelector('.menu-panel');
  if (!button || !panel) return;
  const overlay = document.querySelector('.menu-recede'); // the dim and the black bars

  // Number the lines in reading order; nav.css delays each by its --i.
  panel.querySelectorAll('.menu-panel__rise, .menu-panel__rule').forEach((line, i) => {
    line.style.setProperty('--i', i);
  });

  let open = false;

  function setOpen(next) {
    if (next === open) return;
    open = next;

    // Closing while focus is inside the panel: inert would drop it, so put it on the button.
    if (!open && panel.contains(document.activeElement)) button.focus();

    dock.classList.toggle('is-open', open);
    overlay?.classList.toggle('is-open', open);
    panel.inert = !open;
    lockScroll(open);
    recede(overlay, open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.dispatchEvent(new CustomEvent('menu:toggle', { detail: { open } }));
  }

  button.addEventListener('click', () => setOpen(!open));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });

  document.addEventListener('pointerdown', (event) => {
    if (!dock.contains(event.target)) setOpen(false);
  });

  panel.addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link) return;
    if (link.getAttribute('href') === '#') event.preventDefault();
    setOpen(false);
  });
}
