/**
 * Core setup
 * Runs once per page, before any module. Everything shared lives here so
 * nothing else registers plugins, defines eases, or starts its own scroll loop.
 *
 * Expects these globals from the CDN scripts in the page:
 * gsap, ScrollTrigger, SplitText, CustomEase, Lenis
 */

const { gsap, ScrollTrigger, SplitText, CustomEase, Lenis, Observer } = window;

/* Plugins
   Add a plugin here only when a ported module needs it (SplitText, Draggable, etc.),
   and add its CDN script to the page at the same version. */
gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
// Observer only where the page loads it (index.html: the Selected Works row)
if (Observer) gsap.registerPlugin(Observer);

/* Motion tokens: custom eases carried over from the old build */
CustomEase.create('hop', '.87,0,.13,1');
CustomEase.create('hop2', 'M0,0 C0.078,0.617 0.114,0.716 0.255,0.828 0.373,0.922 0.561,1 1,1');
CustomEase.create('settle', '.16,1,.3,1'); // launches fast, then spends over half the time gliding into the last few percent
CustomEase.create('unfurl', '.05,.85,.1,1'); // a more extreme settle: covers most of the distance at once, then a long, slow glide home
CustomEase.create('handoff', '.64,0,.12,1'); // the next project's picture leaving (camillemormal.com's page transition curve)
CustomEase.create('dockIn', '.32,.72,0,1'); // the menu dock opening and the page receding (unanim.studio's curve)
CustomEase.create('dockOut', '.65,0,.35,1'); // the page coming back as the menu dock closes
CustomEase.create('h2wSlowStart', '0.9, 0, 0.58, 1'); // brandonyasin.com's home to case study: the other items going out (works-row.js)
CustomEase.create('h2wMorph', '0.46, 0, 0.09, 1'); // and the clicked picture flying into the case study's cover
CustomEase.create('pageSpread', '0.46, 0, 0.09, 0.99'); // the archive's picture growing on a click

/* Reduced motion
   TESTING: while false, the visitor's OS/browser reduced-motion setting is ignored
   everywhere (JS and CSS) so every tester sees the full animation. Set to true before
   launch; leaving it false overrides a real accessibility preference.
   Modules read `reducedMotion` for a yes/no, or pass `MOTION.reduce` / `MOTION.allow`
   to gsap.matchMedia() instead of writing the media query themselves. */
const RESPECT_REDUCED_MOTION = false;

const reducedMotion = RESPECT_REDUCED_MOTION && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MOTION = RESPECT_REDUCED_MOTION
  ? { reduce: '(prefers-reduced-motion: reduce)', allow: '(prefers-reduced-motion: no-preference)' }
  : { reduce: 'not all', allow: 'all' }; // 'not all' never matches; 'all' always does

// base.css only applies its reduced-motion rule when this attribute is present.
document.documentElement.toggleAttribute('data-respect-reduced-motion', RESPECT_REDUCED_MOTION);

/* Smooth scroll
   Lenis is driven by GSAP's ticker so scrolling and ScrollTrigger share one frame loop. */
// lerp: the share of the way to the wheel's target covered each frame (Lenis's default 0.1; 2026-12-04,
// Jesse: a little tighter, so the page trails the wheel less). For the page and every page layer.
const LENIS = { lerp: 0.14 };
const lenis = reducedMotion ? null : new Lenis(LENIS);

if (lenis) {
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

/* Scrollbar changes
   lenis.stop() hides the page's scrollbar (overflow: clip) and lenis.start() brings it back,
   which changes the page width by the scrollbar's width without a window resize, so
   ScrollTrigger doesn't re-measure. A pin measured without the scrollbar (during the
   preloader) then stays that much too wide and the page scrolls sideways. Refresh when the
   page width changes but the window's doesn't; real resizes ScrollTrigger handles itself. */
let pageWidth = document.documentElement.clientWidth;
let windowWidth = window.innerWidth;

new ResizeObserver(() => {
  const page = document.documentElement.clientWidth;
  const changedByScrollbar = page !== pageWidth && window.innerWidth === windowWidth;
  pageWidth = page;
  windowWidth = window.innerWidth;
  if (changedByScrollbar) ScrollTrigger.refresh();
}).observe(document.documentElement);

/* Page scrollers
   The window is the page's scroller. A case study opened over the index (core/router.js) scrolls
   in a layer of its own instead, so the index's scroll never moves underneath it: that layer gets
   its own Lenis, on the same ticker and feeding ScrollTrigger the same way. `activeScroller` is
   whichever is in use (the custom scrollbar follows it); `useScroller` switches it and fires
   `site:scroller` on document. Wheel and touch anywhere on the window go to the layer's Lenis
   (eventsTarget), while the page's own Lenis is stopped. */
const activeScroller = { lenis, element: window };

function createScroller(wrapper, content) {
  if (reducedMotion) return { lenis: null, element: wrapper, destroy() {} };
  const own = new Lenis({ ...LENIS, wrapper, content, eventsTarget: window });
  const offScroll = own.on('scroll', ScrollTrigger.update);
  const raf = (time) => own.raf(time * 1000);
  gsap.ticker.add(raf);
  return {
    lenis: own,
    element: wrapper,
    destroy() {
      gsap.ticker.remove(raf);
      offScroll();
      own.destroy();
    },
  };
}

// `scroller` from createScroller, or nothing for the window again.
function useScroller(scroller) {
  activeScroller.lenis = scroller ? scroller.lenis : lenis;
  activeScroller.element = scroller ? scroller.element : window;
  document.dispatchEvent(new CustomEvent('site:scroller'));
}

export { gsap, ScrollTrigger, SplitText, Observer, lenis, reducedMotion, MOTION, activeScroller, createScroller, useScroller };
