/**
 * The xStreamSoft case study (xstreamsoft.html), carried over from the old build
 * (portfolio_old/xstreamsoft.html with js/timeline.js and the intro text of js/transition.js),
 * timings kept. Runs the same over the index (core/router.js) or loaded directly:
 * mount(main, { scroller }) returns its unmount.
 *
 * - The vertical scroll moves the strip of panels sideways (scrub 1, as before). The old page
 *   pinned itself with ScrollTrigger; here a sticky stage in a track as tall as the strip's travel
 *   does the same, which also works inside the layer over the index.
 * - The entrance waits for `entered` (core/router.js: at once, or when the menu's transition has
 *   faded the background in), then plays in order (ENTRANCE, seconds from then): the intro text
 *   rises from below, the title and subtitle by character (0.6 s, 0.01 s apart, power2.out), the
 *   details by line (0.6 s, 0.1 s apart); then everything else: the timeline's 50 markers stand
 *   up from lying flat (0.8 s power4.out, spread over 1 s with power2.inOut) and the [ Scroll ]
 *   tag fades in. (The old page ran the markers from 0.5 s, before the text.)
 * - The [ Scroll ] tag rides along the timeline with the strip.
 * - Leaving (the menu transition's way back, menu-to-page.js) mirrors the entrance: everything
 *   else goes first (the markers lie back down from the right end, 0.5 s power3.in spread over
 *   0.4 s, the tag fades), then the panels showing fade out (0.5 s power2.in from 0.3 s).
 */

import { gsap, ScrollTrigger, SplitText } from '../core/setup.js';
import { mountNextProject, STEP as NEXT_STEP } from '../modules/next-project.js';

const MARKERS = 50;
const ENTRANCE = {
  chars: 0, // the title and subtitle
  lines: 0.3, // the details
  rest: 1, // the timeline's markers and tag
};

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const track = main.querySelector('.xss__track');
  const strip = main.querySelector('.xss__strip');
  const timeline = main.querySelector('.xss__timeline');
  const tag = main.querySelector('.xss__scroller');
  if (!track || !strip) return () => {};
  const viewWidth = () => document.documentElement.clientWidth;
  const travel = () => Math.max(0, strip.scrollWidth - viewWidth());
  const splits = [];

  const ctx = gsap.context(() => {
    // The track's height is the strip's travel plus a screen, so the stage stays for exactly that,
    // plus the next project ending's growth (NEXT_STEP screens), the strip held at its end.
    const size = () => { track.style.height = `${window.innerHeight * (1 + NEXT_STEP) + travel()}px`; };
    size();

    // The timeline's markers.
    const markers = [];
    for (let i = 0; i < MARKERS; i++) {
      const marker = document.createElement('div');
      marker.className = 'xss__marker';
      timeline.appendChild(marker);
      markers.push(marker);
    }
    gsap.set(markers, { opacity: 0, scaleX: 0, rotation: 90 });
    gsap.set(tag, { autoAlpha: 0 });

    // The tag along the timeline: from one gap in from the left to one gap in from the right.
    const gap = parseFloat(getComputedStyle(document.body).fontSize) || 16;
    const placeTag = (progress) => {
      const room = timeline.offsetWidth - tag.offsetWidth - 2 * gap;
      gsap.set(tag, { x: gap + Math.max(0, room) * progress });
    };
    placeTag(0);

    // The tag follows the strip as drawn (the scrub glides on after the scroll stops; placed from
    // the trigger's updates it froze where the strip was at the last scroll event).
    const slide = gsap.to(strip, {
      x: () => -travel(),
      ease: 'none',
      onUpdate: () => placeTag(travel() ? -gsap.getProperty(strip, 'x') / travel() : 0),
    });
    ScrollTrigger.create({
      trigger: track,
      scroller,
      start: 'top top',
      end: () => `+=${travel()}`,
      animation: slide,
      scrub: 1,
      invalidateOnRefresh: true,
      onRefreshInit: size,
    });

    // The intro text, rising from below inside masks.
    const reveal = (selector, type, options) => {
      const targets = main.querySelectorAll(selector);
      if (!targets.length) return;
      gsap.set(targets, { visibility: 'visible' });
      const split = SplitText.create(targets, { type, mask: type });
      splits.push(split);
      gsap.from(split[type], {
        y: '1.2em',
        autoAlpha: 0,
        duration: 0.6,
        ease: 'power2.out',
        ...options,
        onComplete: () => split.revert(),
      });
    };
    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      reveal('[data-chars]', 'chars', { stagger: 0.01, delay: ENTRANCE.chars });
      reveal('[data-lines]', 'lines', { stagger: 0.1, delay: ENTRANCE.lines });
      gsap.to(markers, {
        opacity: 1,
        scaleX: 1,
        rotation: 0,
        transformOrigin: '0% 100%',
        duration: 0.8,
        ease: 'power4.out',
        stagger: { amount: 1, from: 'start', ease: 'power2.inOut' },
        delay: ENTRANCE.rest,
      });
      gsap.to(tag, { autoAlpha: 1, duration: 0.6, ease: 'power2.out', delay: ENTRANCE.rest });
    }));
  }, main);

  // The ending: the next project, the strip's last panel (2026-11-30, Jesse: inside the sideways
  // scroll); the timeline fades as the card grows over it.
  const removeNext = mountNextProject(main, {
    scroller,
    inline: {
      into: main.querySelector('.xss__panel--next'),
      trigger: track,
      start: () => `top top-=${travel()}`,
      end: 'bottom bottom',
      onExpand: (expand) => { timeline.style.opacity = String(1 - Math.min(1, expand * 3)); },
    },
  });

  // Images change the strip's length as they load.
  const refresh = () => ScrollTrigger.refresh();
  const images = [...main.querySelectorAll('img')].filter((img) => !img.complete);
  images.forEach((img) => img.addEventListener('load', refresh, { once: true }));

  function leave() {
    const markers = main.querySelectorAll('.xss__marker');
    const tl = gsap.timeline();
    tl.to(markers, {
      opacity: 0,
      scaleX: 0,
      rotation: 90,
      transformOrigin: '0% 100%',
      duration: 0.5,
      ease: 'power3.in',
      stagger: { amount: 0.4, from: 'end' },
      overwrite: true,
    }, 0);
    tl.to(tag, { autoAlpha: 0, duration: 0.4, ease: 'power2.in', overwrite: true }, 0);
    tl.to(strip, { autoAlpha: 0, duration: 0.5, ease: 'power2.in' }, 0.3);
    return tl.then();
  }

  return {
    leave,
    unmount() {
      images.forEach((img) => img.removeEventListener('load', refresh));
      removeNext();
      splits.forEach((split) => split.revert());
      ctx.revert();
      gsap.killTweensOf([strip, tag, ...main.querySelectorAll('.xss__marker')]);
      main.querySelectorAll('.xss__marker').forEach((marker) => marker.remove());
    },
  };
}
