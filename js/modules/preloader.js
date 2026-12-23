/**
 * Preloader
 * The logo animates in; if loading is still going a moment later, a minimal progress bar
 * beneath it grows from the center outward (lerped on the GSAP ticker). Loading is the hero
 * video's buffering and the WebGL shaders compiling in the background (core/gl-programs.js),
 * half each. Once the bar is full and the fonts are ready, the panel slides up and fires
 * `preloader:complete` so the hero can start. 8s hard cap on slow connections or drivers.
 */

import { gsap, lenis, reducedMotion } from '../core/setup.js';
import { halvesIntro, markIntro } from './preloader-logos.js';
import { shaderProgress } from '../core/gl-programs.js';

const VIDEO_TIMEOUT = 8000;
const BAR_LERP = 0.08;
const BAR_DELAY = 1.2; // seconds into the intro; the bar only appears if the video still isn't ready
const STEADY_FRAMES = 3; // frames in a row under two frames' time before the logo starts
// The bar's fill (2026-11-30, Jesse: the thin line didn't animate). Loading is measured in pieces
// (each shader program counts the same), so it read about 97% within a second while the hero's
// main shader, the one slow program, still compiled for seconds; the fill tracked that while
// hidden, so the bar faded in already full and sat still. Now the fill starts at 0 when the bar
// appears and grows from the centre toward CREEP_MAX (easing out over CREEP_TIME seconds, never
// past the measured value), then to full once loading is done.
const CREEP_MAX = 0.85;
const CREEP_TIME = 1.6;

function announce(preloader) {
  preloader.dataset.done = '';
  document.dispatchEvent(new CustomEvent('preloader:complete'));
}

/* Tracks loading as a 0 to 1 value: the video's buffering and the shaders compiling, half each.
   With no video only the shaders count. The modules start their shaders before this runs. */
function trackLoad() {
  const video = document.querySelector('#myVideo');
  let buffered = video ? 0 : 1;
  let capped = false;
  const state = {
    get value() {
      return capped ? 1 : (buffered + shaderProgress()) / 2;
    },
  };

  setTimeout(() => { capped = true; }, VIDEO_TIMEOUT);
  if (!video) return state;

  const update = () => {
    if (video.readyState >= 4) {
      buffered = 1;
      return;
    }

    const { buffered: ranges, duration } = video;
    if (duration && ranges.length) {
      buffered = Math.min(ranges.end(ranges.length - 1) / duration, 1);
    }
  };

  // A source switch (hero-glitch.js picks the file) starts buffering again.
  ['loadedmetadata', 'progress', 'canplaythrough', 'emptied'].forEach((type) => video.addEventListener(type, update));
  update();

  return state;
}

export function init() {
  const preloader = document.querySelector('.preloader');
  if (!preloader) return;

  // Logo animation: `?logo=mark` in the URL wins, then data-logo on the preloader, then "halves".
  const variant = new URLSearchParams(window.location.search).get('logo') || preloader.dataset.logo;
  const useMark = variant === 'mark';
  preloader.querySelector(useMark ? '.preloader__logo--halves' : '.preloader__logo--mark').remove();

  // Arriving on #menu (the way back to Selected Works from a page loaded on its own: the logo, or
  // the menu's Works card; 2026-12-22, Jesse): no intro. The panel takes Selected Works's colour,
  // its logo and bar hidden, until the page has loaded and works-row.js has put it on Selected
  // Works (on preloader:complete); then it goes at once.
  if (location.hash === '#menu') {
    const works = document.querySelector('section.works');
    if (works) preloader.style.background = getComputedStyle(works).backgroundColor;
    preloader.querySelectorAll('.preloader__logo, .preloader__bar').forEach((el) => { el.style.visibility = 'hidden'; });
    const loaded = document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
    Promise.all([loaded, document.fonts.ready]).then(() => {
      announce(preloader);
      requestAnimationFrame(() => requestAnimationFrame(() => preloader.remove()));
    });
    return;
  }

  const load = trackLoad();

  if (reducedMotion) {
    const check = () => {
      if (load.value < 1) return;
      gsap.ticker.remove(check);
      document.fonts.ready.then(() => {
        announce(preloader);
        preloader.remove();
      });
    };
    gsap.ticker.add(check);
    return;
  }

  const logo = preloader.querySelector('.preloader__logo');
  const bar = preloader.querySelector('.preloader__bar');
  const fill = preloader.querySelector('.preloader__bar-fill');

  if (lenis) lenis.stop();

  const setProgress = gsap.quickSetter(fill, 'scaleX');
  setProgress(0);

  // Paused until the frames are steady: the hero's WebGL setup (shader linking) can block the
  // page for a second or more just before this runs, longest with no shader cache (incognito, a
  // first visit). With lagSmoothing(0) GSAP then jumps every timeline ahead by the lost time, so
  // started at once the logo would skip most of its motion.
  const intro = gsap.timeline({ paused: true });
  let steady = 0;
  const waitForSteady = () => {
    steady = gsap.ticker.deltaRatio() < 2 ? steady + 1 : 0;
    if (steady < STEADY_FRAMES) return;
    gsap.ticker.remove(waitForSteady);
    intro.play(0);
  };
  gsap.ticker.add(waitForSteady);

  intro
    .add(useMark ? markIntro(logo) : halvesIntro(logo), 0)
    .call(() => {
      // Only show the bar when loading is actually taking a while.
      if (load.value >= 1) return;
      barShownAt = gsap.ticker.time;
      gsap.to(bar, { autoAlpha: 1, duration: 0.8, ease: 'power2.out' });
    }, null, BAR_DELAY);

  let barShownAt = null;
  const barFilled = new Promise((resolve) => {
    let shown = 0;

    const tick = () => {
      const loaded = load.value >= 1;
      // No bar (loading finished before its moment): done once loading is.
      if (barShownAt === null) {
        if (!loaded) return;
        gsap.ticker.remove(tick);
        resolve();
        return;
      }
      const elapsed = gsap.ticker.time - barShownAt;
      const target = loaded ? 1 : Math.min(load.value, CREEP_MAX * (1 - Math.exp(-elapsed / CREEP_TIME)));
      shown += (target - shown) * (1 - Math.pow(1 - BAR_LERP, gsap.ticker.deltaRatio()));
      setProgress(shown);

      if (loaded && shown >= 0.995) {
        setProgress(1);
        gsap.ticker.remove(tick);
        resolve();
      }
    };

    gsap.ticker.add(tick);
  });

  Promise.all([barFilled, document.fonts.ready, intro.then()]).then(() => {
    const exit = gsap.timeline({
      onComplete: () => {
        if (lenis) lenis.start();
        preloader.remove();
      },
    });

    // No slide: the logo and bar fade, preloader:complete fires, and the black panel fades away
    // over the dormant still (hero-dormant.js). The light-up reveal it once faded over (the
    // Awaken tab's light keys) was removed 2026-12-07, Jesse: the still covers the start now.
    exit
      .to([logo, bar], { scale: 0.92, autoAlpha: 0, duration: 0.7, ease: 'power2.inOut' })
      .call(() => announce(preloader), null, 0.7)
      .to(preloader, { autoAlpha: 0, duration: 0.5, ease: 'power1.inOut' }, 1.0);
  });
}
