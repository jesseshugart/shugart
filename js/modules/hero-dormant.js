/**
 * Hero dormant state (2026-12-07, Jesse: before the Awaken, she waits as the tall still,
 * answering the cursor with depth, tilt and light as amaterasu.ai's hero does, until she is woken).
 *
 * A fixed layer over the whole window (`.hero-dormant`, over the hero and the section beneath it,
 * under the side lines, the scroll indicator and the header) draws the still through
 * modules/depth-still.js. The video waits on its first frame under it: hero-video.js starts the
 * Awaken only once `whenWoken()` resolves, and hero-intro.js holds the title and tagline until then.
 *
 * Her scale: she starts at `startScale` and grows to the video's scale as she rises, around
 * `scalePivotX` / `scalePivotY` (2026-12-08, Jesse: show more of her shoulder; she earlier never
 * scaled). At landing the still is drawn at the video's scale (the video's first frame is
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

import { gsap, lenis } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';
import { site, onSitePause } from '../core/site.js';
import { heroMaxHeight, requestDraw, params as glitch } from './hero-glitch.js';
import { sequence, registerSequence, lockFrame, releaseFrame, playSequence } from './hero-video.js';
import { init as initStill } from './depth-still.js';

export const params = {
  dormantOn: true, // off: the Awaken plays after the preloader, as before
  wakeOnClick: true, // off (Jesse 2026-12-08: only the scroll takes her up)
  wakeOnScroll: false,
  figureIn: 0.8, // seconds she fades in once her pictures have loaded
  startDrop: 0.11, // how far below the video's first frame she starts, window heights
  startScale: 0.85, // her size at the start, grown to 1 (the video's) as she lands (Jesse 2026-12-08)
  scaleBy: 0.6, // she is full size by this share of the rise, well before landing (Jesse)
  scaleEase: 'none', // the growth along the rise
  scalePivotX: 0.5, // the point of her that holds still as she grows, shares of the still across
  scalePivotY: 0.4, // and down (0.4: about her face)
  // Keyable on the effects timeline's Intro tab (its clock is the rise, 0 to 1; Jesse 2026-12-08:
  // curate the rise, the growth and the hand-off with keyframes). At their neutral values they
  // change nothing; bring them back to neutral by the landing (1), or she jumps as the video shows.
  growOn: true, // the growth from Start scale; off: her size is Size alone
  size: 1, // her size, times the growth (1 the video's), around the pivot
  offsetX: 0, // her place, window heights across (+ right)
  offsetY: 0, // and down (+ down)
  stillOpacity: 1, // the whole still over the video beneath (lower to crossfade into it before landing)
  gradeKeyOn: false, // the grade from Grade (below) in place of Grade from / Grade to
  grade: 0, // 0 her own colour, 1 the video's look
  effectKeyOn: false, // the cursor's effect from Cursor effect (below) in place of Effect gone by
  effect: 1, // the cursor's effect (lean, tilt, lights): 1 full, 0 the flat picture
  crop: 0, // keyed: the crop, 0 the whole window, 1 the layer's bottom at the hero's (replaces Crop from / to)
  // The crop's timing (Jesse 2026-12-08): the layer's bottom edge rises from the window's bottom to
  // the hero picture's between these shares of the rise, along cropEase.
  cropFrom: 0,
  cropTo: 1,
  cropEase: 'none',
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

// Whether a setting is keyed in the sequence playing; param-timeline.js fills it in (it imports this
// module, so importing it back here would be circular).
export const keyed = { animated: (key) => false };

const STILL_HEIGHT = 2037; // the still's height at the video's 2400 wide scale
const STILL_ASPECT = 2400 / STILL_HEIGHT;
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
  // Back before the landing once she has landed: the still comes back first (Jesse).
  if (!dormant.active && Number(progress) < 1) reopenIntro();
  return scrubApi(progress);
}

/* Brings the still back after she has landed, for working on the Intro (Jesse 2026-12-09: the
   Intro tab couldn't go back to it): the page to the top, the video held on its first frame under
   the still, the rise from 0. Landing again releases the video and replays the Awaken, as the
   first time. Returns false if the dormant state isn't used on this page. */
let enterApi = null;
export function reopenIntro() {
  if (dormant.active) return true;
  if (!enterApi) return false;
  if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
  else window.scrollTo(0, 0);
  enterApi(true);
  return true;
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

  enterApi = enter;
  enter(false);

  // revisit: back from the Intro tab after she has landed (see reopenIntro).
  function enter(revisit) {
    dormant.used = true;
    dormant.active = true;
    dormant.rise = 0;
    document.documentElement.classList.add('hero-is-dormant');
    if (revisit) lockFrame(0);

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
      const scale = Math.min(Math.max(r.width / PANE[0], r.height / PANE[1]), heroMaxHeight() / PANE[1]);
      const paneHeight = PANE[1] * scale;
      const perPx = paneHeight / params.bandHeight; // css px per still px
      const top = r.top + r.height / 2 - paneHeight / 2 - params.bandTop * perPx;
      const height = STILL_HEIGHT * perPx;
      const cx = r.left + r.width / 2;
      const cy = top + height / 2 + drop() * (1 - progress());
      // Grown from startScale to 1 by landing, around the pivot (Jesse: start smaller, showing more
      // of her shoulder; landing still exact).
      const p = gsap.parseEase(params.scaleEase || 'none')(
        Math.min(progress() / Math.max(Number(params.scaleBy) || 1, 0.01), 1));
      const from = params.growOn ? (Number(params.startScale) || 1) : 1;
      const s = (from + (1 - from) * p) * Math.max(Number(params.size) || 0, 0.01);
      const width = height * STILL_ASPECT;
      const px = cx - width / 2 + params.scalePivotX * width;
      const py = cy - height / 2 + params.scalePivotY * height;
      return {
        cx: px + (0.5 - params.scalePivotX) * width * s + (Number(params.offsetX) || 0) * window.innerHeight,
        cy: py + (0.5 - params.scalePivotY) * height * s + (Number(params.offsetY) || 0) * window.innerHeight,
        height: height * s,
        landed: { cx, cy: top + height / 2, height },
      };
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
    still.state.figure = 0;
    still.state.paused = site.paused;
    dormant.still = still.state;
    onSitePause((paused) => { still.state.paused = paused; });

    let ready = false; // the preloader has gone; input before that is ignored
    let playing = null; // a click's tween
    let landed = false;
    whenPreloaded().then(() => {
      ready = true;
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
      still.state.lock = (params.effectKeyOn || keyed.animated('effect'))
        ? 1 - Math.min(Math.max(Number(params.effect) || 0, 0), 1)
        : Math.min(1, p / Math.max(params.fadeOut, 0.01));
      if (!landed) layer.style.opacity = String(Math.min(Math.max(Number(params.stillOpacity) ?? 1, 0), 1));
      // The crop: the layer's bottom edge from the window's bottom to the hero picture's.
      const below = Math.max(0, window.innerHeight - picture.getBoundingClientRect().bottom);
      const cp = Math.min(Math.max((p - params.cropFrom) / Math.max(params.cropTo - params.cropFrom, 0.001), 0), 1);
      const crop = keyed.animated('crop')
        ? Math.min(Math.max(Number(params.crop) || 0, 0), 1)
        : gsap.parseEase(params.cropEase || 'none')(cp);
      layer.style.clipPath = crop > 0 ? `inset(0px 0px ${(below * crop).toFixed(1)}px 0px)` : '';
      // The grade, eased in over its share of the rise; while it shows, the hero draws every frame
      // so its canvas is fresh to read (the read waits a frame after the first request).
      const g = Math.min(Math.max((p - params.gradeFrom) / Math.max(params.gradeTo - params.gradeFrom, 0.001), 0), 1);
      const start = Math.min(Math.max(Number(params.gradeStart) || 0, 0), 1);
      still.state.grade = (params.gradeKeyOn || keyed.animated('grade'))
        ? Math.min(Math.max(Number(params.grade) || 0, 0), 1)
        : start + (1 - start) * g * g * (3 - 2 * g);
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
      if (revisit) {
        // Again: the video was held on its first frame; the Awaken plays from it as the first time.
        document.documentElement.classList.remove('hero-is-dormant');
        releaseFrame();
        playSequence('awaken');
      } else {
        document.dispatchEvent(new CustomEvent('hero:wake', { detail: { source: dormant.source } }));
      }
      wakeVideo();
      releaseInput();
      gsap.to(layer, { autoAlpha: 0, duration: params.fadeTime, ease: params.fadeEase, onComplete: () => finish(false) });
    }

    function wakeVideo() {
      document.documentElement.classList.remove('hero-is-dormant');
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
      if (revisit && !landed) releaseFrame(); // left by a scroll: hand the video back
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
}
