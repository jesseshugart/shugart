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
 * The rise is the first stretch of the page's own scroll (2026-12-11, Jesse: one continuous
 * scroll from the rise into the video and back, no threshold, no wait): `riseRange()` px, her
 * travel `startDrop` window heights at `riseRate` of the scroll's speed; the hero is pinned over it
 * (hero-turn.js), and her turn starts where the rise ends. Past the landing the still fades out
 * over `fadeScroll` px as the turn begins; scrolling back up brings it back. A click or Enter
 * (`wakeOnClick`) scrolls the page on to the landing (`playTime`, `playEase`).
 *
 * Her look before the rise: `gradeStart` (0 her own colour, 1 the video's black and white look
 * exactly; the rise grades the rest). The cursor's lights and depth play over either.
 *
 * The effects timeline's Landing page tab (sequence 'page' in hero-video.js; 2026-12-12 it replaced
 * the Intro tab, whose clock was the rise 0 to 1): its clock is the page's scroll in window heights,
 * and the rise is its first startDrop / riseRate of them (about 0.17), so keys for the rise sit
 * there. This module's settings and the depth still's (`dormant`, `depthStill` in param-timeline.js)
 * can be keyed on it.
 *
 * wakeHero(source) plays it from code. `hero:wake` fires on document ({ source }) as she lands.
 * Anything that moves the page off the top while she is dormant (the Portfolio link, a link to
 * #menu, the scrollbar) ends the state at once.
 */

import { gsap, lenis } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';
import { site, onSitePause } from '../core/site.js';
import { heroMaxHeight } from './hero-glitch.js';
import { init as initStill } from './depth-still.js';
import { heroTurn, params as turn, videoFrameBottom } from './hero-turn.js';

export const params = {
  dormantOn: true, // off: the Awaken plays after the preloader, as before
  wakeOnClick: true, // off (Jesse 2026-12-08: only the scroll takes her up)
  wakeOnScroll: true, // unused since the rise is the page's own scroll (2026-12-11)
  figureIn: 0.8, // seconds she fades in once her pictures have loaded
  startDrop: 0.11, // how far below the video's first frame she starts, window heights
  startScale: 0.85, // her size at the start, grown to 1 (the video's) as she lands (Jesse 2026-12-08)
  scaleBy: 0.6, // she is full size by this share of the rise, well before landing (Jesse)
  scaleEase: 'none', // the growth along the rise
  scalePivotX: 0.5, // the point of her that holds still as she grows, shares of the still across
  scalePivotY: 0.4, // and down (0.4: about her face)
  // Keyable on the effects timeline's Landing page tab (was the Intro tab, its clock the rise 0 to 1; Jesse 2026-12-08:
  // curate the rise, the growth and the hand-off with keyframes). At their neutral values they
  // change nothing; bring them back to neutral by the landing (1), or she jumps as the video shows.
  growOn: false, // the growth from Start scale; off: her size is Size alone (2026-12-11, Jesse: off; key Size on the timeline instead)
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
  riseRate: 0.1, // px she rises per px of scroll (amaterasu's, measured from Jesse's screenshots)
  riseLerp: 0.14, // unused since the rise is the page's own scroll, eased by Lenis (2026-12-11)
  fadeOut: 0.5, // the cursor's effect is gone by this share of the rise
  gradeStart: 0, // her grade before the rise: 0 her own colour, 1 the video's look exactly
  gradeFrom: 0, // the rest of the grade comes in from this share of the rise
  gradeTo: 1, // to this (1: complete as she lands, so the hand-off matches)
  playTime: 1.4, // a click: seconds for a whole rise (less for what's left)
  playEase: 'power2.inOut',
  fadeTime: 0.6, // unused since the rise is the page's scroll (2026-12-11; see fadeScroll)
  fadeScroll: 40, // px of the turn's scroll (as the video shows it) over which the still fades into the video
  fadeEase: 'power2.inOut',
  // The video's first frame inside the still (2400 x 2037): rows bandTop to bandTop + bandHeight
  bandTop: 500,
  bandHeight: 1080,
  // Her size where she lands, and the video's with her (2026-12-11, Jesse: both at 85%), around
  // the pivot (Scale pivot across / down); hero-turn.js places the video from this, so the hand-off
  // stays exact at any value. 1: the size she always landed at.
  landScale: 0.8,
};

// Whether a setting is keyed in the sequence playing; param-timeline.js fills it in (it imports this
// module, so importing it back here would be circular).
export const keyed = { animated: (key) => false };

const STILL_HEIGHT = 2037; // the still's height at the video's 2400 wide scale
const STILL_ASPECT = 2400 / STILL_HEIGHT;
const PANE = [1600, 720]; // the old video's colour pane, as heroFit fitted it

/* Where the still lands, in css px, for the hero picture's box `r`: its centre across, its top,
   its height, and css px per still px. As it always has (the old video's first frame was the
   band bandTop px down the still, bandHeight tall, at 1:1). */
export function stillLanding(r) {
  const scale = Math.min(Math.max(r.width / PANE[0], r.height / PANE[1]), heroMaxHeight() / PANE[1]);
  const paneHeight = PANE[1] * scale;
  const perPx0 = paneHeight / params.bandHeight;
  const cx0 = r.left + r.width / 2;
  const top0 = r.top + r.height / 2 - paneHeight / 2 - params.bandTop * perPx0;
  // Scaled by landScale around the pivot (a point of her: shares of the still across and down).
  const k = Math.max(Number(params.landScale) || 1, 0.05);
  const w0 = 2400 * perPx0;
  const h0 = STILL_HEIGHT * perPx0;
  const px = cx0 - w0 / 2 + params.scalePivotX * w0;
  const py = top0 + params.scalePivotY * h0;
  return {
    cx: px + (0.5 - params.scalePivotX) * w0 * k,
    top: py - params.scalePivotY * h0 * k,
    height: h0 * k,
    perPx: perPx0 * k,
  };
}

// still: the depth still's state (lock, presence, figure) while dormant; rise: 0 to 1 (landed).
export const dormant = { used: false, active: false, woken: false, source: null, still: null, rise: 0 };

let resolveWoken;
const woken = new Promise((resolve) => { resolveWoken = resolve; });

/* The rise's length in px of page scroll (0 where the dormant state isn't used): she travels
   `startDrop` window heights at `riseRate` of the scroll's speed. hero-turn.js starts her turn
   where it ends, so the two are one continuous stretch of scroll. */
let riseApi = () => 0;
export function riseRange() {
  return riseApi();
}

/* Moves the page to a point of the rise, 0 to 1 (1: landed). The scene ruler (field-panel.js)
   and the panel use it. Returns false where the dormant state isn't used. */
let scrubApi = () => false;
export function scrubRise(progress) {
  return scrubApi(progress);
}

/* The page to the top, the still back at the start of the rise (the start of the Landing page tab). */
export function reopenIntro() {
  return scrubApi(0);
}

/* Resolves once she has first landed (or at once after the preloader if the dormant state is off). */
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

const scrollNow = () => (lenis ? lenis.scroll : window.scrollY);
const scrollPage = (y, options = {}) => {
  if (lenis) lenis.scrollTo(y, { force: true, ...options });
  else window.scrollTo(0, y);
};

export function init() {
  const hero = document.querySelector('.landing-container');
  const picture = document.querySelector('.intro-video-container');
  const cover = document.querySelector('.statement'); // the section that rises over the hero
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
  dormant.rise = 0;
  document.documentElement.classList.add('hero-is-dormant');

  const layer = document.createElement('div');
  layer.className = 'hero-dormant';
  layer.setAttribute('aria-hidden', 'true');
  hero.before(layer);

  // The rise is the first stretch of the page's own scroll (2026-12-11, Jesse: scroll on from the
  // rise into the hero and back, with no threshold): her travel is the drop, at riseRate of the
  // scroll's speed, and the hero holds in place over it (hero-turn.js pins it from the top).
  const drop = () => params.startDrop * window.innerHeight;
  const range = () => Math.max(1, drop() / Math.max(params.riseRate, 0.01));
  riseApi = range;
  let p = 0; // the rise, 0 to 1, read from the scroll each frame
  const progress = () => p;

  const placeRect = () => {
    const { cx, top, height } = stillLanding(picture.getBoundingClientRect());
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

  const still = initStill(layer, {}, {
    manual: true,
    placeRect,
    onLoad: () => gsap.to(still.state, { figure: 1, duration: params.figureIn, ease: 'power2.out' }),
  });
  stillApi = still;
  still.state.figure = 0;
  still.state.paused = site.paused;
  dormant.still = still.state;
  onSitePause((paused) => { still.state.paused = paused; });

  let ready = false; // the preloader has gone; a click before that is ignored
  whenPreloaded().then(() => { ready = true; });

  // A click (or wakeHero): the page scrolls on to the landing.
  const play = (source) => {
    if (!ready || p >= 1) return;
    dormant.source = source;
    const ease = gsap.parseEase(params.playEase || 'power2.inOut');
    scrollPage(range(), { duration: Math.max(0.2, params.playTime * (1 - p)), easing: (t) => ease(t) });
  };
  wakeApi = play;
  scrubApi = (value) => {
    const v = Math.min(Math.max(Number(value) || 0, 0), 1);
    scrollPage(v * range(), { immediate: true });
    return true;
  };
  layer.addEventListener('click', () => { if (params.wakeOnClick) play('click'); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !params.wakeOnClick || p >= 1 || site.paused) return;
    if (event.target.closest?.('a, button, input, textarea, select, [contenteditable], [data-hero-ignore]')) return;
    play('click');
  });

  // Each frame: the rise from the scroll, her place, the crop and the cursor's effect. Past the
  // landing the still fades over `fadeScroll` px of scroll as the turn begins, and stops drawing.
  const tick = () => {
    if (site.paused || site.frozen) return;
    const now = performance.now();
    const y = scrollNow();
    p = Math.min(Math.max(y / range(), 0), 1);
    dormant.rise = p;
    dormant.active = p < 1;
    still.state.rise = p; // the ASCII layers' sweeps can follow the rise

    if (p >= 1 && !dormant.woken) {
      dormant.woken = true;
      if (!dormant.source) dormant.source = 'scroll';
      document.dispatchEvent(new CustomEvent('hero:wake', { detail: { source: dormant.source } }));
      resolveWoken();
    }

    // Measured on the turn as the video shows it (its progress trails the scroll by the scrub's
    // smoothing), so the still and the video meet on the first frame both ways.
    const fadeScroll = Math.max(0, Number(params.fadeScroll) || 0);
    const past = heroTurn.progress * Math.max(0, Number(turn.scrubLength) || 0) * window.innerHeight;
    // With her cut out of the video (hero-turn.js matteOn, 2026-12-12, Jesse: the intro's
    // background behind her throughout): once she has landed the layer goes under the hero
    // (css/hero.css .is-behind) and draws its background alone, her hidden, so the video's
    // cut-out of her sits on it. It stops drawing once the cover has reached the window's top.
    // Without the matte the whole layer fades over the turn's first fadeScroll px, as before.
    const behind = p >= 1 && turn.matteOn !== false;
    const covered = behind && cover && cover.getBoundingClientRect().top <= 0;
    layer.classList.toggle('is-behind', behind);
    still.state.backgroundOnly = behind;
    const fade = behind ? (covered ? 0 : 1)
      : p < 1 ? 1 : fadeScroll > 0 ? Math.max(0, 1 - past / fadeScroll) : (past > 0.5 ? 0 : 1);
    const opacity = Math.min(Math.max(Number(params.stillOpacity) ?? 1, 0), 1) * fade;
    layer.style.opacity = String(opacity);
    layer.style.visibility = opacity > 0 ? '' : 'hidden';
    // The title stays in front of the still for as long as the still is over the hero (css/hero.css).
    document.documentElement.classList.toggle('hero-is-dormant', opacity > 0 && !behind);
    if (opacity <= 0) return;

    still.state.lock = (params.effectKeyOn || keyed.animated('effect'))
      ? 1 - Math.min(Math.max(Number(params.effect) || 0, 0), 1)
      : Math.min(1, p / Math.max(params.fadeOut, 0.01));
    // The crop: the layer's bottom edge from the window's bottom to the video frame's bottom
    // (2026-12-12, Jesse: where the cover starts, so the crop, the video and the cover meet).
    const pictureBox = picture.getBoundingClientRect();
    const below = Math.max(0, window.innerHeight - (pictureBox.top + videoFrameBottom(pictureBox)));
    const cp = Math.min(Math.max((p - params.cropFrom) / Math.max(params.cropTo - params.cropFrom, 0.001), 0), 1);
    const crop = keyed.animated('crop')
      ? Math.min(Math.max(Number(params.crop) || 0, 0), 1)
      : gsap.parseEase(params.cropEase || 'none')(cp);
    layer.style.clipPath = crop > 0 ? `inset(0px 0px ${(below * crop).toFixed(1)}px 0px)` : '';
    // No grade (2026-12-11): the video is in colour, as the still is, so she keeps her own.
    still.state.grade = 0;
    still.render(now, false);
  };

  gsap.ticker.add(tick);
}
