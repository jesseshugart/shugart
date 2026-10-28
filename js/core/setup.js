/**
 * Core setup
 * Runs once per page, before any module. Everything shared lives here so
 * nothing else registers plugins, defines eases, or starts its own scroll loop.
 *
 * Expects these globals from the CDN scripts in the page:
 * gsap, ScrollTrigger, SplitText, CustomEase, Lenis
 */

const { gsap, ScrollTrigger, SplitText, CustomEase, Lenis } = window;

/* Plugins
   Add a plugin here only when a ported module needs it (SplitText, Draggable, etc.),
   and add its CDN script to the page at the same version. */
gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);

/* Motion tokens: custom eases carried over from the old build */
CustomEase.create('hop', '.87,0,.13,1');
CustomEase.create('hop2', 'M0,0 C0.078,0.617 0.114,0.716 0.255,0.828 0.373,0.922 0.561,1 1,1');

/* Reduced motion
   Smooth scroll is skipped entirely; modules can read this flag to shorten or skip animation. */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Smooth scroll
   Lenis is driven by GSAP's ticker so scrolling and ScrollTrigger share one frame loop. */
const lenis = reducedMotion ? null : new Lenis();

if (lenis) {
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

export { gsap, ScrollTrigger, SplitText, lenis, reducedMotion };
