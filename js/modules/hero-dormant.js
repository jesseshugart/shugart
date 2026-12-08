/**
 * Hero dormant state (2026-12-07, Jesse: before the Awaken, she waits as the tall still,
 * answering the cursor with depth, tilt and light as amaterasu.ai's hero does, until she is woken).
 *
 * A fixed layer over the whole window (`.hero-dormant`, over the hero and the section beneath it,
 * under the side lines, the scroll indicator and the header) draws the still through
 * modules/depth-still.js. The video waits on its first frame under it: hero-video.js starts the
 * Awaken only once `whenWoken()` resolves, and hero-intro.js holds the title and tagline until then.
 *
 * She never scales (Jesse). The still is drawn at the video's scale (the video's first frame is
 * the band `bandTop` px down the still, `bandHeight` tall, at 1:1; measured 2026-12-07, outlines
 * within 1 to 2 px), starting `startDrop` window heights below that place. The rise (after
 * amaterasu's scroll, where she moves up at about 0.64 of the page's speed): she moves up to the
 * video's first frame, the layer's bottom edge rising from the window's bottom to the hero's as
 * the black section beneath does, the cursor's effect fading out on the way, and her colour
 * graded into the hero's own look (`gradeFrom` to `gradeTo` of the rise; depth-still.js reads the
 * hero's canvas each frame, asking hero-glitch.js to draw while she rises), so on landing the
 * still and the video are the same picture. She lands on the frame, the Awaken starts and the
 * layer fades (`fadeTime`); the page scrolls on from there.
 *
 * Two ways to drive the rise, each switchable, since the trigger isn't chosen yet (Jesse):
 *   - scroll (`wakeOnScroll`): wheel, swipe and scroll keys move it, `riseRate` px of her travel
 *     per px of scroll (the page itself is held at the top meanwhile), eased like the page's own
 *     scroll (`riseLerp`); scrolling back up lowers her again until she lands;
 *   - click (`wakeOnClick`): a click or tap on the layer, or Enter, plays the rest of it
 *     (`playTime`, `playEase`).
 *
 * Her look before the rise: `gradeStart` (0 her own colour, 1 the video's black and white look
 * exactly; the rise grades the rest). The cursor's lights and depth play over either.
 *
 * The effects timeline's Intro tab (sequence 'intro' in hero-video.js): while she is dormant the
 * timeline's clock is the rise, 0 to 1, so keys sit at points of it (like the Scroll tab's at
 * places on the page); this module's settings and the depth still's (`dormant`, `depthStill` in
 * param-timeline.js) can be keyed there. Its preview scrubs the rise (she is held short of landing);
 * it only works while she is dormant (reload the page).
 *
 * wakeHero(source) plays it from code. `hero:wake` fires on document ({ source }) as she lands.
 * Anything that moves the page off the top while she is dormant (the Portfolio link, a link to
 * #menu, the scrollbar) ends the state at once.
 */

import { gsap } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';
import { site, onSitePause } from '../core/site.js';
import { HERO_MAX_HEIGHT, requestDraw, params as glitch } from './hero-glitch.js';
import { sequence, registerSequence } from './hero-video.js';
import { init as initStill } from './depth-still.js';

export const params = {
  dormantOn: true, // off: the Awaken plays after the preloader, as before
  wakeOnClick: false, // off (Jesse 2026-12-08: only the scroll takes her up)
  wakeOnScroll: true,
  presenceIn: 2, // seconds the cursor's effect takes to come in after the preloader
  presenceEase: 'power2.inOut',
  figureIn: 0.8, // seconds she fades in once her pictures have loaded
  startDrop: 0.11, // how far below the video's first frame she starts, window heights
  riseRate: 0.64, // px she rises per px of scroll (amaterasu's, measured from Jesse's screenshots)
  riseLerp: 0.14, // share of the gap to the scroll closed per 60th of a second (the page's Lenis lerp)
  fadeOut: 0.5, // the cursor's effect is gone by this share of the rise
  gradeStart: 0, // her grade before the rise: 0 her own colour, 1 the video's look exactly
  gradeFrom: 0, // the rest of the grade comes in from this share of the rise
  gradeTo: 1, // to this (1: complete as she lands, so the hand-off matches)
  playTime: 1.4, // a click: seconds for a whole rise (less for what's left)
  playEase: 'power2.inOut',
  fadeTime: 0.6, // once landed, the layer fades over the video
  fadeEase: 'power2.inOut',
  // The video's first frame inside the still (2400 x 2037): rows bandTop to bandTop + bandHeight
  bandTop: 500,
  bandHeight: 1080,
};

const STILL_HEIGHT = 2037; // the still's height at the video's 2400 wide scale
const PANE = [1600, 720]; // the video's colour pane, as heroFit fits it

// still: the depth still's state (lock, presence, figure) while dormant; rise: 0 to 1 (landed).
export const dormant = { used: false, active: false, woken: false, source: null, still: null, rise: 0 };

let resolveWoken;
const woken = new Promise((resolve) => { resolveWoken = resolve; });
/* Resolves once she is woken (or at once after the preloader if the dormant state is off). */
/* The scene ruler (field-panel.js) scrubs the rise: 0 to 1 holds her there (short of landing);
   past 1 she lands at once. Returns false once she has landed (the still is gone until a reload). */
let scrubApi = () => false;
export function scrubRise(progress) {
  return scrubApi(progress);
}

export function whenWoken() {
  return woken;
}

let wakeApi = () => {};
let stillApi = null;
/* After a change to the depth still's settings that moves the camera or the canvas (the panel). */
export function updateStill() {
  stillApi?.update();
}
export function wakeHero(source = 'code') {
  wakeApi(source);
}

const LINE = 80; // px of scroll for an arrow key
const PAGE = 0.85; // window heights for Page Down and Space

export function init() {
  const hero = document.querySelector('.landing-container');
  const picture = document.querySelector('.intro-video-container');
  const skip = !params.dormantOn || !hero || !picture || window.location.hash === '#menu';
  if (skip) {
    whenPreloaded().then(() => {
      dormant.woken = true;
      resolveWoken();
    });
    return;
  }

  dormant.used = true;
  dormant.active = true;
  document.documentElement.classList.add('hero-is-dormant');

  const layer = document.createElement('div');
  layer.className = 'hero-dormant';
  layer.setAttribute('aria-hidden', 'true');
  hero.before(layer);

  // The rise in px of scroll: `current` eases toward `target`; her travel is the drop.
  const drop = () => params.startDrop * window.innerHeight;
  const range = () => Math.max(1, drop() / Math.max(params.riseRate, 0.01));
  const scroll = { target: 0, current: 0 };
  const progress = () => Math.min(Math.max(scroll.current / range(), 0), 1);

  // Where the video's first frame shows: the hero picture's box, the pane fitted as heroFit does
  // (cover, never taller than the cap, centred), and the still placed so its band covers it;
  // lowered by what is left of the rise.
  const placeRect = () => {
    const r = picture.getBoundingClientRect();
    const scale = Math.min(Math.max(r.width / PANE[0], r.height / PANE[1]), HERO_MAX_HEIGHT / PANE[1]);
    const paneHeight = PANE[1] * scale;
    const perPx = paneHeight / params.bandHeight; // css px per still px
    const top = r.top + r.height / 2 - paneHeight / 2 - params.bandTop * perPx;
    const height = STILL_HEIGHT * perPx;
    return { cx: r.left + r.width / 2, cy: top + height / 2 + drop() * (1 - progress()), height };
  };

  // The page's darken overlay over the hero, when it is one the still can match (a solid fill,
  // normal or darken blend).
  const darken = () => (glitch.bgDarkenFill === 'solid' && ['normal', 'darken'].includes(glitch.bgDarkenBlend)
    ? { color: glitch.bgDarkenColor, opacity: Number(glitch.bgDarkenOpacity) || 0, mode: glitch.bgDarkenBlend }
    : null);
  const heroCanvas = () => picture.querySelector(':scope > canvas');

  const still = initStill(layer, {}, {
    manual: true,
    placeRect,
    heroCanvas,
    gradeRect: () => {
      const canvas = heroCanvas();
      return canvas ? { rect: canvas.getBoundingClientRect(), drop: drop() * (1 - progress()), darken: darken() } : null;
    },
    onLoad: () => gsap.to(still.state, { figure: 1, duration: params.figureIn, ease: 'power2.out' }),
  });
  stillApi = still;
  still.state.presence = 0;
  still.state.figure = 0;
  still.state.paused = site.paused;
  dormant.still = still.state;
  onSitePause((paused) => { still.state.paused = paused; });

  let ready = false; // the preloader has gone; input before that is ignored
  let playing = null; // a click's tween
  let landed = false;
  whenPreloaded().then(() => {
    ready = true;
    gsap.to(still.state, { presence: 1, duration: params.presenceIn, ease: params.presenceEase });
  });

  let previewing = false; // the Intro tab's preview holds the rise
  const push = (delta, source) => {
    if (!ready || landed || previewing || !params.wakeOnScroll) return;
    if (playing) return; // a click's rise plays to the end
    dormant.source = source;
    scroll.target = Math.min(Math.max(scroll.target + delta, 0), range());
  };

  // The page holds still while she is dormant: wheel, touch and scroll keys are taken here, in
  // the capture phase, ahead of Lenis (which listens on window). A page open over the index (the
  // resume, a case study) scrolls as usual.
  let touchY = null;
  const onWheel = (event) => {
    if (site.paused || event.target.closest?.('[data-hero-ignore]')) return; // the tuning panels scroll
    event.preventDefault();
    event.stopPropagation();
    const unit = event.deltaMode === 1 ? LINE / 3 : event.deltaMode === 2 ? window.innerHeight : 1;
    push(event.deltaY * unit, 'scroll');
  };
  const onTouchStart = (event) => { touchY = event.touches[0]?.clientY ?? null; };
  const onTouchMove = (event) => {
    if (site.paused) return;
    if (event.target.closest?.('[data-hero-ignore]')) return;
    event.preventDefault();
    event.stopPropagation();
    const y = event.touches[0]?.clientY;
    if (touchY === null || y === undefined) return;
    push((touchY - y) * 1.5, 'scroll');
    touchY = y;
  };
  const KEYS = {
    ArrowDown: () => LINE, ArrowUp: () => -LINE,
    PageDown: () => PAGE * window.innerHeight, PageUp: () => -PAGE * window.innerHeight,
    ' ': () => PAGE * window.innerHeight, Spacebar: () => PAGE * window.innerHeight,
    End: () => range(), Home: () => -range(),
  };
  const onKey = (event) => {
    if (site.paused) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable], [data-hero-ignore]')) return;
    if (event.key === 'Enter' && params.wakeOnClick && !event.target.closest?.('a, button')) {
      play('click');
      return;
    }
    const step = KEYS[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    push((event.shiftKey && event.key === ' ' ? -1 : 1) * step(), 'scroll');
  };
  const onClick = () => { if (params.wakeOnClick && !previewing) play('click'); };
  // Something moved the page anyway (a link's own scroll, the scrollbar): end at once.
  const onScroll = () => { if (!site.paused && window.scrollY > 2) finish(true); };

  document.addEventListener('wheel', onWheel, { capture: true, passive: false });
  document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  document.addEventListener('keydown', onKey, { capture: true });
  layer.addEventListener('click', onClick);
  window.addEventListener('scroll', onScroll, { passive: true });

  // A click (or wakeHero): the rest of the rise, played.
  function play(source) {
    if (!ready || landed || playing || previewing) return;
    dormant.source = source;
    const left = 1 - progress();
    playing = gsap.to(scroll, {
      current: range(),
      target: range(),
      duration: Math.max(0.2, params.playTime * left),
      ease: params.playEase,
    });
  }
  wakeApi = play;
  scrubApi = (value) => {
    if (!dormant.active || landed) return false;
    if (playing) { playing.kill(); playing = null; }
    const v = Math.max(0, Number(value) || 0);
    scroll.current = scroll.target = (v >= 1 ? 1 : Math.min(v, 0.999)) * range();
    return true;
  };

  // Each frame: the scroll eased toward its target, then her place, the crop and the effect.
  let last = performance.now();
  const tick = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!playing && !previewing) {
      const k = 1 - Math.pow(1 - Math.min(Math.max(params.riseLerp, 0.001), 1), dt * 60);
      scroll.current += (scroll.target - scroll.current) * k;
      if (Math.abs(scroll.target - scroll.current) < 0.5) scroll.current = scroll.target;
    }
    const p = progress();
    dormant.rise = p;
    still.state.rise = p; // the ASCII layers' sweeps can follow the rise
    still.state.lock = Math.min(1, p / Math.max(params.fadeOut, 0.01));
    // The crop: the layer's bottom edge from the window's bottom to the hero picture's.
    const below = Math.max(0, window.innerHeight - picture.getBoundingClientRect().bottom);
    layer.style.clipPath = p > 0 ? `inset(0px 0px ${(below * p).toFixed(1)}px 0px)` : '';
    // The grade, eased in over its share of the rise; while it shows, the hero draws every frame
    // so its canvas is fresh to read (the read waits a frame after the first request).
    const g = Math.min(Math.max((p - params.gradeFrom) / Math.max(params.gradeTo - params.gradeFrom, 0.001), 0), 1);
    const start = Math.min(Math.max(Number(params.gradeStart) || 0, 0), 1);
    still.state.grade = start + (1 - start) * g * g * (3 - 2 * g);
    const fresh = drawing;
    drawing = still.state.grade > 0;
    if (drawing) requestDraw();
    still.render(now, fresh);
    // The effects timeline's clock while she is dormant: the rise (the preview sets its own).
    if (!previewing && sequence.name === 'intro') sequence.preview = p;
    if (p >= 1 && !landed && !previewing) land();
  };
  let drawing = false;
  // The Intro tab: the timeline's sequence while she is dormant, until the Awaken begins.
  sequence.name = 'intro';
  sequence.start = gsap.ticker.time;
  sequence.duration = 1;
  sequence.preview = 0;
  registerSequence('intro', {
    start() {
      if (!dormant.active || landed) return null;
      if (playing) { playing.kill(); playing = null; }
      previewing = true;
      sequence.name = 'intro';
      sequence.duration = 1;
      return { duration: 1 };
    },
    seek(time) {
      if (!previewing) return;
      const t = Math.min(Math.max(time, 0), 0.999); // held short of landing
      scroll.current = scroll.target = t * range();
      sequence.preview = t;
    },
    end() {
      if (!previewing) return;
      previewing = false;
      scroll.current = scroll.target = 0;
      sequence.preview = 0;
    },
  });

  gsap.ticker.add(tick);
  // After the hero's own tick, which may only start once its shaders are ready: moved to the end
  // of the ticker once the preloader has gone, so the still is drawn after the hero each frame.
  whenPreloaded().then(() => {
    gsap.ticker.remove(tick);
    gsap.ticker.add(tick);
  });

  // She is on the video's first frame: the Awaken starts and the layer fades over it.
  function land() {
    landed = true;
    if (!dormant.source) dormant.source = 'scroll';
    document.dispatchEvent(new CustomEvent('hero:wake', { detail: { source: dormant.source } }));
    wakeVideo();
    releaseInput();
    gsap.to(layer, { autoAlpha: 0, duration: params.fadeTime, ease: params.fadeEase, onComplete: () => finish(false) });
  }

  function wakeVideo() {
    if (dormant.woken) return;
    dormant.woken = true;
    document.documentElement.classList.remove('hero-is-dormant');
    resolveWoken();
  }

  let released = false;
  function releaseInput() {
    if (released) return;
    released = true;
    document.removeEventListener('wheel', onWheel, { capture: true });
    document.removeEventListener('touchstart', onTouchStart, { capture: true });
    document.removeEventListener('touchmove', onTouchMove, { capture: true });
    document.removeEventListener('keydown', onKey, { capture: true });
    window.removeEventListener('scroll', onScroll);
  }

  function finish(skipped) {
    if (!dormant.active) return;
    dormant.active = false;
    if (skipped && !dormant.source) dormant.source = 'skipped';
    if (playing) playing.kill();
    gsap.ticker.remove(tick);
    gsap.killTweensOf(layer);
    wakeVideo();
    releaseInput();
    wakeApi = () => {};
    scrubApi = () => false;
    stillApi = null;
    previewing = false;
    still.destroy();
    dormant.still = null;
    layer.remove();
  }
}
