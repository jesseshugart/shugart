/**
 * Preloader
 * The logo animates in; if the hero video is still buffering a moment later, a minimal
 * progress bar beneath it grows from the center outward (lerped on the GSAP ticker).
 * Once the bar is full and the fonts are ready, the panel slides up and fires
 * `preloader:complete` so the hero can start. 8s hard cap on slow connections.
 */

import { gsap, lenis, reducedMotion } from '../core/setup.js';
import { halvesIntro, markIntro } from './preloader-logos.js';

const VIDEO_TIMEOUT = 8000;
const BAR_LERP = 0.08;
const BAR_DELAY = 1.2; // seconds into the intro; the bar only appears if the video still isn't ready

function announce(preloader) {
  preloader.dataset.done = '';
  document.dispatchEvent(new CustomEvent('preloader:complete'));
}

/* Tracks video buffering as a 0 to 1 value. With no video there is nothing to wait on. */
function trackLoad() {
  const video = document.querySelector('#myVideo');
  const state = { value: video ? 0 : 1 };

  if (!video) return state;

  const update = () => {
    if (video.readyState >= 4) {
      state.value = 1;
      return;
    }

    const { buffered, duration } = video;
    if (duration && buffered.length) {
      state.value = Math.min(buffered.end(buffered.length - 1) / duration, 1);
    }
  };

  ['loadedmetadata', 'progress', 'canplaythrough'].forEach((type) => video.addEventListener(type, update));
  update();

  setTimeout(() => { state.value = 1; }, VIDEO_TIMEOUT);

  return state;
}

export function init() {
  const preloader = document.querySelector('.preloader');
  if (!preloader) return;

  // Logo animation: `?logo=mark` in the URL wins, then data-logo on the preloader, then "halves".
  const variant = new URLSearchParams(window.location.search).get('logo') || preloader.dataset.logo;
  const useMark = variant === 'mark';
  preloader.querySelector(useMark ? '.preloader__logo--halves' : '.preloader__logo--mark').remove();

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

  const intro = gsap.timeline();

  intro
    .add(useMark ? markIntro(logo) : halvesIntro(logo), 0)
    .call(() => {
      // Only show the bar when loading is actually taking a while.
      if (load.value < 1) gsap.to(bar, { autoAlpha: 1, duration: 0.8, ease: 'power2.out' });
    }, null, BAR_DELAY);

  const barFilled = new Promise((resolve) => {
    let shown = 0;

    const tick = () => {
      shown += (load.value - shown) * (1 - Math.pow(1 - BAR_LERP, gsap.ticker.deltaRatio()));
      setProgress(shown);

      if (shown >= 0.995) {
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

    exit
      .to([logo, bar], { scale: 0.92, autoAlpha: 0, duration: 0.7, ease: 'power2.inOut' })
      .to(preloader, { yPercent: -100, duration: 1.1, ease: 'hop' }, 0.5)
      .call(() => announce(preloader), null, 0.7);
  });
}
