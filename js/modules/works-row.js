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
 * The click into a case study (2026-12-19, Jesse; the site's "home to work" transition, its
 * values unchanged): an item that is a link opens its page. The clicked item settles (1.27 s);
 * the other items shrink to 0.7 around 50% 40% (0.864 on phones) while their pictures zoom to
 * 1.4 (1.3), their pictures close from the bottom up and their names drop, starting 0, 0.33,
 * 0.56 s, then 0.23 s apart (at most 1.07 s), all ending at 1.27 s (ease 0.9, 0, 0.58, 1); the
 * clicked item's name drops over the same 1.27 s, and the section's header (.works__inner) fades
 * out over it too, while the section's background changes to the case page's (2026-12-22, Jesse;
 * neither is on the site). A copy of its picture, lifted over the page,
 * then flies into the case study's cover (.cst__image; 1.26 s, ease 0.46, 0, 0.09, 1), its image
 * settling to the cover image's scale. Then the case study shows and the copy goes. Here the
 * case study opens in the page layer over the index (core/router.js, a hand-off), hidden until
 * the copy lands; the row is put back as it was under it, for the way back (plain Back).
 *
 * The way back (2026-12-21, Jesse: the way in reversed): Back, or the browser's Back, with a case
 * study open over the index. The item of the case study showing (which may be a later one, opened
 * by next case) is brought to the middle of the row if it isn't wholly on screen; the case study
 * goes at once; a copy of the item's picture flies from the cover back into the item (the flight
 * reversed), then the other items come back (their going out reversed). A case study loaded on
 * its own goes back to index.html#menu: once the preloader is done the page is put on the gallery
 * section and the #menu taken off the address.
 *
 * Not ported: the site's page-load intro and its videos.
 * One addition the site doesn't need: while the wheel moves the row, the row is marked
 * data-lenis-prevent-wheel so this page's Lenis doesn't scroll the page at the same time.
 * And (2026-12-18, Jesse): the wheel over the row only moves it once the page has scrolled to
 * the bottom of the section; until then the wheel scrolls the page. To go back up the page,
 * wheel with the pointer outside the row.
 */

import { gsap, Observer, ScrollTrigger, lenis } from '../core/setup.js';
import { openPage, prefetch } from '../core/router.js';
import { whenPreloaded } from '../core/utils.js';
import { headColour } from './site-head.js';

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

// The click into a case study (the site's values)
const OUT_TIME = 1.27;          // s: the other items going out; the flight starts here
const OUT_STARTS = [0, 0.33, 0.56]; // s: the first other items' starts
const OUT_STEP = 0.23;          // s: between the next ones' starts
const OUT_LATEST = 1.07;        // s: no start later than this
const OUT_SCALE = 0.7;          // the other items (phones: OUT_SCALE_PHONE)
const OUT_IMAGE = 1.4;          // their pictures' images (phones: OUT_IMAGE_PHONE)
const OUT_SCALE_PHONE = 0.864;
const OUT_IMAGE_PHONE = 1.3;
const OUT_ORIGIN = '50% 40%';
const OUT_EASE = 'h2wSlowStart';
const FLIGHT_TIME = 1.26;       // s
const FLIGHT_EASE = 'h2wMorph';
const PHONE = '(max-width: 767px)';
const CLIP_OPEN = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)';
const CLIP_SHUT = 'polygon(0% 0%, 100% 0%, 100% 0%, 0% 0%)';
const outStart = (i) => Math.min(OUT_LATEST, i < OUT_STARTS.length
  ? OUT_STARTS[i]
  : OUT_STARTS[OUT_STARTS.length - 1] + OUT_STEP * (i - OUT_STARTS.length + 1));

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
    // The page has scrolled to the bottom of the section (within 1 px)
    const section = row.closest('section') || row;
    const atBottom = () => section.getBoundingClientRect().bottom <= window.innerHeight + 1;

    // Runs before Lenis reads the event: until the section's bottom is reached the wheel
    // scrolls the page; from then on it moves the row and the page stays put.
    const gate = (e) => {
      if (atBottom()) {
        row.setAttribute('data-lenis-prevent-wheel', '');
        e.preventDefault();
      } else {
        row.removeAttribute('data-lenis-prevent-wheel');
      }
    };
    row.addEventListener('wheel', gate, { passive: false });

    const wheel = Observer.create({
      target: row,
      type: 'wheel',
      onWheel: (self) => {
        if (!atBottom()) return;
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
      row.removeEventListener('wheel', gate);
      row.removeAttribute('data-lenis-prevent-wheel');
      off.forEach((fn) => fn());
      timelines.forEach((tl) => tl.kill());
    };
  });

  // The click into a case study (see the header)
  let flying = false;
  const section = row.closest('section');
  const header = section?.querySelector('.works__inner');

  // The other items going out and the item's name dropping, on one timeline (the way in plays
  // it, the way back plays it reversed). With bg, the section's background also changes to bg
  // (the way back; on the way in the colour is only known once the page arrives, see open()).
  function goingOut(item, phone, bg) {
    const name = item.querySelector('.works-row__name');
    const others = items.filter((el) => el !== item);
    const out = gsap.timeline({ paused: true });
    others.forEach((el, i) => {
      const pic = el.querySelector('.works-row__picture');
      const image = el.querySelector('.works-row__picture > *');
      const label = el.querySelector('.works-row__name');
      const at = outStart(i);
      gsap.killTweensOf([el, pic, image, label].filter(Boolean));
      gsap.set(el, { transformOrigin: OUT_ORIGIN });
      out.to(el, { scale: phone ? OUT_SCALE_PHONE : OUT_SCALE, y: 0, duration: OUT_TIME, ease: OUT_EASE, overwrite: 'auto' }, 0);
      if (image) out.to(image, { scale: phone ? OUT_IMAGE_PHONE : OUT_IMAGE, y: 0, duration: OUT_TIME, ease: OUT_EASE, overwrite: 'auto' }, 0);
      if (pic) {
        gsap.set(pic, { clipPath: CLIP_OPEN });
        out.to(pic, { clipPath: CLIP_SHUT, duration: OUT_TIME - at, ease: OUT_EASE, overwrite: 'auto' }, at);
      }
      if (label) out.to(label, { yPercent: 100, duration: OUT_TIME - at, ease: OUT_EASE, overwrite: 'auto' }, at);
    });
    if (name) {
      gsap.killTweensOf(name);
      out.to(name, { yPercent: 100, duration: OUT_TIME, ease: OUT_EASE, overwrite: 'auto' }, 0);
    }
    // The section's header (title, years, filters, switch) fades out with them
    if (header) {
      gsap.killTweensOf(header);
      out.to(header, { opacity: 0, duration: OUT_TIME, ease: OUT_EASE, overwrite: 'auto' }, 0);
    }
    if (bg && section) {
      gsap.killTweensOf(section);
      out.fromTo(section, { backgroundColor: getComputedStyle(section).backgroundColor },
        { backgroundColor: bg, duration: OUT_TIME, ease: OUT_EASE }, 0);
    }
    return out;
  }

  // The flight of the copy from the item's picture into the cover
  function flightTo(copy, cover) {
    const to = cover.getBoundingClientRect();
    const coverImage = cover.querySelector('img, .cst__fill');
    const flight = gsap.timeline({ paused: true });
    flight.to(copy, { top: to.top, left: to.left, width: to.width, height: to.height, duration: FLIGHT_TIME, ease: FLIGHT_EASE }, 0);
    const copyImage = copy.querySelector('img, .works-row__fill');
    if (copyImage) {
      const scale = coverImage ? gsap.getProperty(coverImage, 'scale') : 1;
      flight.to(copyImage, { scale, y: 0, duration: FLIGHT_TIME, ease: FLIGHT_EASE }, 0);
    }
    return flight;
  }

  // A copy of the item's picture, lifted over the page where the picture is
  function liftCopy(picture) {
    const from = picture.getBoundingClientRect();
    const copy = picture.cloneNode(true);
    gsap.set(copy, {
      position: 'fixed', top: from.top, left: from.left, width: from.width, height: from.height,
      zIndex: 100, margin: 0,
    });
    document.body.appendChild(copy);
    return copy;
  }

  // Puts the row back as it was
  function restore(out) {
    out?.kill();
    gsap.set(items, { scale: 1, y: 0 });
    items.forEach((el) => {
      const pic = el.querySelector('.works-row__picture');
      gsap.set(pic, { clearProps: 'clipPath,visibility' });
      gsap.set(el.querySelectorAll('.works-row__picture > *, .works-row__name'), { clearProps: 'transform' });
    });
    if (header) gsap.set(header, { clearProps: 'opacity' });
    if (section) { gsap.killTweensOf(section); gsap.set(section, { clearProps: 'backgroundColor' }); }
    row.style.pointerEvents = '';
    flying = false;
  }

  // The item linking to a page (by its address, without hash or query)
  const pathOf = (url) => new URL(url, location.href).pathname;
  const itemFor = (url) => items.find((el) => el.tagName === 'A' && el.href && pathOf(el.href) === pathOf(url));

  // Moves the row at once so the item is in its middle, if it isn't wholly on screen
  function bringIntoView(item) {
    const i = items.indexOf(item);
    const left = padLeft + wrap(i * step - current);
    if (left >= 0 && left + itemW <= rowW) return;
    current = target = i * step - ((rowW - itemW) / 2 - padLeft);
    last = current;
    place('jump');
  }

  // The way back (see the header)
  async function back({ main, layer, url }) {
    const item = itemFor(url);
    const cover = main?.querySelector('.cst__image');
    const picture = item?.querySelector('.works-row__picture');
    if (!item || !cover || !picture) return;
    flying = true;
    hovered = null;
    row.style.pointerEvents = 'none';
    bringIntoView(item);
    gsap.killTweensOf([item, picture.firstElementChild].filter(Boolean));
    gsap.set(item, { y: 0 });
    gsap.set(picture.firstElementChild, { y: 0 });

    // The items as they were when the flight began: the others gone, the item's name down
    const out = goingOut(item, window.matchMedia(PHONE).matches, main && getComputedStyle(main).backgroundColor);
    out.progress(1);

    // The copy, at the cover; the case study gone, the item's own picture hidden
    const copy = liftCopy(picture);
    const flight = flightTo(copy, cover);
    flight.progress(1);
    layer.style.visibility = 'hidden';
    gsap.set(picture, { visibility: 'hidden' });

    await flight.reverse();
    gsap.set(picture, { clearProps: 'visibility' });
    copy.remove();
    const outEase = gsap.parseEase(OUT_EASE);
    headColour(null, { duration: OUT_TIME, ease: (p) => 1 - outEase(1 - p) }); // with the background
    await out.reverse();
    restore(out);
  }

  function open(item, url) {
    const ownBg = section && getComputedStyle(section).backgroundColor;
    flying = true;
    hovered = null;
    const phone = window.matchMedia(PHONE).matches;
    const picture = item.querySelector('.works-row__picture');

    // The copy of its picture, lifted over the page; the picture itself hidden
    const copy = liftCopy(picture);
    gsap.set(picture, { visibility: 'hidden' });
    row.style.pointerEvents = 'none';
    document.documentElement.classList.add('works-flight'); // keeps the page layer hidden (works.css)

    // The clicked item settles; the others go out; its name drops
    gsap.to(item, { y: 0, duration: OUT_TIME, ease: OUT_EASE, overwrite: 'auto' });
    const out = goingOut(item, phone);
    const outDone = new Promise((resolve) => out.call(resolve, null, OUT_TIME));
    out.play();

    openPage(url, {
      back,
      handoff: async ({ main }) => {
        // The section's background changes to the case page's, on the same timeline from 0, so it
        // keeps in step with the header however late the page arrives
        if (section) {
          out.fromTo(section, { backgroundColor: ownBg },
            { backgroundColor: getComputedStyle(main).backgroundColor, duration: OUT_TIME, ease: OUT_EASE }, 0);
        }
        // The site header's colour with it
        headColour(main, { duration: Math.max(0, OUT_TIME - out.time()), ease: OUT_EASE });
        await outDone;
        const cover = main.querySelector('.cst__image');
        if (cover) await flightTo(copy, cover).play();
        document.documentElement.classList.remove('works-flight');
        copy.remove();
        restore(out); // the row put back under the case study, for the way back
      },
    });
  }

  // From a case study loaded on its own (index.html#menu): onto the gallery once the preloader
  // is done, the #menu taken off the address so a reload starts at the top
  if (location.hash === '#menu') {
    whenPreloaded().then(() => {
      const section = row.closest('section') || row;
      ScrollTrigger.refresh();
      const y = section.getBoundingClientRect().top + window.scrollY;
      // Lenis's own measure of the page can still predate the pins (arriving with no preloader,
      // it caps the scroll short of the section): measured again first
      lenis?.resize();
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
      history.replaceState(history.state, '', location.pathname + location.search);
    });
  }

  items.forEach((item) => {
    if (item.tagName !== 'A' || !item.href) return;
    item.addEventListener('pointerenter', () => prefetch(item.href));
    item.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (!flying) open(item, item.href);
    });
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
