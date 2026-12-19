/**
 * Selected Works row (2026-12-18, Jesse: built exactly like brandonyasin.com's home gallery,
 * with grey placeholders). Ported from that site's code; values unchanged.
 *
 * The row loops endlessly. Dragging (touch, mouse) moves it with the pointer; letting go
 * carries it on by 0.3 times the release speed. On windows 1025 px and up the wheel over
 * the row moves it (2 times the wheel's distance). The row eases toward where it's sent
 * (0.06 a frame), and while it moves every item shrinks with speed, down to 0.8.
 * On windows 1025 px and up, hovering an item rolls its title up, lifts it 8 px and
 * moves its picture down 4 px.
 *
 * Not ported: the site's page-load intro, its videos, and the click into a case study.
 * One addition the site doesn't need: while the wheel moves the row, the row is marked
 * data-lenis-prevent-wheel so this page's Lenis doesn't scroll the page at the same time.
 */

import { gsap, Observer } from '../core/setup.js';

// The site's values
const EASE = 0.06;              // how far the row moves toward its target each frame
const SHRINK = -0.002;          // scale per px a frame of movement
const SHRINK_MAX_SPEED = 100;   // px a frame where the shrink stops growing (scale 0.8)
const SHRINK_EASE = 0.06;       // how fast the scale follows
const FRAME = 1000 / 60;        // one frame at 60 a second (ms)
const MAX_FRAMES = 4;           // the most frames one tick may count as
const SNAP = 0.01;              // px: the row lands on its target within this
const SCALE_SNAP = 0.0001;
const RELEASE = 0.3;            // drag release: velocity times this is added to the target
const WHEEL = 2;                // wheel distance times this
const DESKTOP = '(min-width: 1025px)';
const MOTION_OK = '(prefers-reduced-motion: no-preference)';

// Hover (desktop)
const HOVER_EASE = 'power2.out';
const TITLE_ROLL = 0.4;         // s
const LIFT = -8;                // px, the item
const PICTURE_DROP = 4;         // px, the picture
const HOVER_MOVE = 0.6;         // s

// On iPhone and iPad the shrink is turned off while frames are slow (the site's check)
const FPS_WARMUP = 1000;        // ms before counting
const FPS_SAMPLE = 24;          // frames per sample
const SLOW_FRAME = 27;          // ms
const FAST_FRAME = 22;          // ms
const FPS_SHARE = 0.8;          // share of a sample's frames that must be slow (or fast)
const SLOW_SAMPLES = 2;         // slow samples in a row to turn the shrink off
const FAST_SAMPLES = 3;         // fast samples in a row to turn it back on
const FPS_GAP = 100;            // ms: a longer frame resets the count

const framesIn = (ms) => Math.min(MAX_FRAMES, Math.max(0.25, (Number.isFinite(ms) && ms > 0 ? ms : FRAME) / FRAME));
const ease = (k, frames) => 1 - (1 - k) ** frames;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function init() {
  const row = document.querySelector('[data-works-row]');
  if (!row || !Observer) return;

  const items = [...row.querySelectorAll('.works-row__item')];
  const wrappers = [...row.querySelectorAll('.works-row__wrapper')];
  if (!items.length) return;

  const setX = items.map((el) => gsap.quickSetter(el, 'x', 'px'));
  const shown = new Array(items.length);
  const scales = new Array(wrappers.length).fill(1);

  let itemW = 0;      // one item's width
  let step = 0;       // item plus gap
  let total = 0;      // the whole set
  let rowW = 0;
  let padLeft = 0;
  let margin = 0;     // px past the edges that still counts as shown
  let wrap = null;

  let target = 0;
  let current = 0;
  let last = 0;
  let scale = 1;
  let dragged = false;
  let canShrink = false;
  let slow = false;

  // Frame-rate check (iOS only)
  const watchFps = isIOS();
  let warmup = FPS_WARMUP, count = 0, slowCount = 0, fastCount = 0, slowRuns = 0, fastRuns = 0;
  const resetSample = () => { count = 0; slowCount = 0; fastCount = 0; };
  const resetFps = () => { warmup = FPS_WARMUP; resetSample(); slowRuns = 0; fastRuns = 0; };

  function measure() {
    const style = getComputedStyle(row);
    const gap = parseFloat(style.columnGap) || 0;
    const width = parseFloat(style.width);
    const w = parseFloat(getComputedStyle(items[0]).width);
    itemW = Number.isFinite(w) ? w : items[0].offsetWidth;
    step = itemW + gap;
    total = step * items.length;
    rowW = Number.isFinite(width) ? width : row.clientWidth;
    padLeft = parseFloat(style.paddingLeft) || 0;
    margin = Math.max(2, gap);
    wrap = gsap.utils.wrap(-step, total - step);
  }

  function setScale(i, s) {
    if (scales[i] === s) return;
    if (s === 1) wrappers[i].style.removeProperty('transform');
    else wrappers[i].style.transform = `scale(${s})`;
    scales[i] = s;
  }

  function clearScales() {
    for (let i = 0; i < wrappers.length; i++) {
      wrappers[i].style.removeProperty('transform');
      scales[i] = 1;
    }
  }

  function place(reason) {
    for (let i = 0; i < items.length; i++) {
      const home = i * step;
      const at = wrap(home - current);
      const left = padLeft + at;
      const visible = left < rowW + margin && left + itemW > -margin;
      if (reason !== 'move' || visible || shown[i]) setX[i](at - home);
      shown[i] = visible;
      if (visible) setScale(i, scale);
    }
  }

  function setSlow(on) {
    if (slow === on) return;
    slow = on;
    resetFps();
    if (on) { scale = 1; clearScales(); }
  }

  function checkFps(ms) {
    if (!watchFps) return;
    if (document.hidden || !Number.isFinite(ms) || ms <= 0 || ms > FPS_GAP) { resetFps(); return; }
    if (warmup > 0) { warmup -= ms; return; }
    count += 1;
    if (ms >= SLOW_FRAME) slowCount += 1;
    if (ms <= FAST_FRAME) fastCount += 1;
    if (count < FPS_SAMPLE) return;
    const slowShare = slowCount / count;
    const fastShare = fastCount / count;
    resetSample();
    if (slowShare >= FPS_SHARE) {
      slowRuns = Math.min(slowRuns + 1, SLOW_SAMPLES);
      fastRuns = 0;
      if (!slow && slowRuns >= SLOW_SAMPLES) setSlow(true);
    } else if (fastShare >= FPS_SHARE) {
      fastRuns = Math.min(fastRuns + 1, FAST_SAMPLES);
      slowRuns = 0;
      if (slow && fastRuns >= FAST_SAMPLES) setSlow(false);
    } else {
      slowRuns = 0;
      fastRuns = 0;
    }
  }

  function tick(time, deltaMs) {
    checkFps(deltaMs);
    const frames = framesIn(deltaMs);

    const gapToTarget = target - current;
    if (Math.abs(gapToTarget) <= SNAP) current = target;
    else current += gapToTarget * ease(EASE, frames);

    const moved = current - last;
    const moving = current !== last;
    last = current;

    const before = scale;
    if (canShrink && !slow && (moving || scale !== 1)) {
      const perFrame = moved / frames;
      const want = 1 + Math.min(SHRINK_MAX_SPEED, Math.abs(perFrame)) * SHRINK;
      scale += (want - scale) * ease(SHRINK_EASE, frames);
      if (want === 1 && Math.abs(1 - scale) <= SCALE_SNAP) scale = 1;
    }

    if (moving) place('move');
    else if (scale !== before) for (let i = 0; i < wrappers.length; i++) if (shown[i]) setScale(i, scale);
  }

  // Hover (desktop): the title rolls up, the item lifts, its picture drops
  let hovered = null;
  const settle = (item) => {
    const picture = item.querySelector('.works-row__picture > *');
    gsap.to(item, { y: 0, duration: HOVER_MOVE, ease: HOVER_EASE, overwrite: 'auto' });
    if (picture) gsap.to(picture, { y: 0, duration: HOVER_MOVE, ease: HOVER_EASE, overwrite: 'auto' });
  };
  // Dragging or the wheel lets the hovered item settle
  const onScrub = () => {
    if (!hovered) return;
    const item = hovered;
    hovered = null;
    settle(item);
  };

  measure();
  place('initial');

  row.addEventListener('dragstart', (e) => e.preventDefault());
  row.addEventListener('click', (e) => {
    if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; }
  }, true);

  const drag = Observer.create({
    target: row,
    type: 'touch,pointer',
    preventDefault: true,
    dragMinimum: 3,
    onPress: () => { dragged = false; },
    onDrag: (self) => {
      dragged = true;
      onScrub();
      const d = -self.deltaX;
      target += d;
      current += d;
    },
    onDragEnd: (self) => { target += -self.velocityX * RELEASE; },
  });

  const mm = gsap.matchMedia();
  mm.add(MOTION_OK, () => {
    canShrink = true;
    return () => { canShrink = false; scale = 1; clearScales(); };
  });
  mm.add(DESKTOP, () => {
    row.setAttribute('data-lenis-prevent-wheel', '');
    const wheel = Observer.create({
      target: row,
      type: 'wheel',
      preventDefault: true,
      onWheel: (self) => {
        onScrub();
        const { deltaX, deltaY } = self;
        target += (Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY) * WHEEL;
      },
    });

    const timelines = [];
    const off = [];
    items.forEach((item) => {
      const title = item.querySelectorAll('.works-row__name > span');
      const picture = item.querySelector('.works-row__picture > *');
      const roll = gsap.timeline({ paused: true });
      roll.to(title, { yPercent: -100, duration: TITLE_ROLL, ease: HOVER_EASE });
      const enter = () => {
        hovered = item;
        if (roll.progress() === 1) roll.restart(); else roll.play();
        gsap.to(item, { y: LIFT, duration: HOVER_MOVE, ease: HOVER_EASE, overwrite: 'auto' });
        if (picture) gsap.to(picture, { y: PICTURE_DROP, duration: HOVER_MOVE, ease: HOVER_EASE, overwrite: 'auto' });
      };
      const leave = () => {
        if (hovered === item) hovered = null;
        settle(item);
      };
      item.addEventListener('mouseenter', enter);
      item.addEventListener('mouseleave', leave);
      timelines.push(roll);
      off.push(() => {
        item.removeEventListener('mouseenter', enter);
        item.removeEventListener('mouseleave', leave);
      });
    });

    return () => {
      wheel.kill();
      row.removeAttribute('data-lenis-prevent-wheel');
      off.forEach((fn) => fn());
      timelines.forEach((tl) => tl.kill());
    };
  });

  if (watchFps) resetFps();
  gsap.ticker.add(tick);

  const resize = new ResizeObserver(() => { measure(); place('resize'); });
  resize.observe(row);

  return function destroy() {
    gsap.ticker.remove(tick);
    drag.kill();
    mm.revert();
    resize.disconnect();
  };
}
