/**
 * Archive (archive.html, css/archive.css), built like brandonyasin.com/archive. Its movement,
 * from the site's own script:
 *
 * - Opening: the title's lines rise from masks (1.1 s, power2.out, 0.2 s apart), then the line's
 *   (0.1 s apart, from 0.5 s before the title ends). leave() plays it backward at 2.5x.
 *   Opened from the menu, whose card already shows the title, the title is simply there and only
 *   the line rises, at once (2026-12-23, Jesse).
 * - Below 1025 px: once the pictures scroll up to the line's bottom, its lines drop out of view
 *   (1.1 s, power2.inOut, 0.05 s apart, from the last), and come back scrolling up.
 * - From 1025 px, the row: the wheel moves it twice its distance, a drag one to one, a release
 *   adds 0.3 of its speed; it eases toward that place (0.945 a frame) and stops at both ends.
 *   While it moves, the pictures on screen shrink with its speed (to about 0.77), easing back.
 * - From 1025 px, a click grows a picture to 596 px tall (41.45vw from 1438 px) over 1 s
 *   ('pageSpread'); clicking it again, another or outside the row shrinks it back to 270 px
 *   (18.78vw). A drag never counts as a click.
 *
 * Runs over the index (core/router.js) or loaded directly: mount(main, { scroller, entered })
 * returns { unmount, leave }. Added for this site: it waits for the fonts before splitting lines.
 * Not ported: the site's video playback (the placeholders have none) and its menu preview.
 */

import { gsap, ScrollTrigger, SplitText, Observer } from '../core/setup.js';

const DESKTOP = '(min-width: 1025px)';
const BELOW_DESKTOP = '(max-width: 1024px)';
const WIDE = 1438;               // px: sizes follow the window's width from here

// Opening
const RISE_TIME = 1.1;
const RISE_EASE = 'power2.out';
const TITLE_STAGGER = 0.2;
const DESC_STAGGER = 0.1;
const DESC_OVERLAP = 0.5;        // s: the line starts this long before the title ends
const LEAVE_SPEED = 2.5;
const DROP_STAGGER = 0.05;       // below 1025 px: the line's lines dropping

// The row
const WHEEL_GAIN = 2;
const THROW = 0.3;               // a release adds this share of its speed
const FOLLOW = 0.945;            // per 60th of a second: the share of the way still to go
const SNAP = 0.01;               // px
const SHRINK = -0.0033;          // scale per px a frame of speed
const SHRINK_MAX = 70;           // px a frame
const SHRINK_EASE = 0.94;        // per 60th of a second
const SCALE_SNAP = 1e-4;
const ON_SCREEN = 32;            // px past the window's edges counted as on screen
const FRAME = 1000 / 60;

// Growing a picture
const GROW_TIME = 1;
const GROW_EASE = 'pageSpread';
const grownHeight = () => (window.innerWidth >= WIDE ? window.innerWidth * (596 / WIDE) : 596);
const restHeight = () => (window.innerWidth >= WIDE ? window.innerWidth * (270 / WIDE) : 270);

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const header = main.querySelector('.arc__header');
  const title = main.querySelector('.arc__title');
  const desc = main.querySelector('.arc__desc');
  const gallery = main.querySelector('.arc__gallery');
  const track = main.querySelector('.arc__track');
  if (!header || !title || !desc || !gallery || !track) return () => {};

  let gone = false;
  let opening = null;
  let mm = null;
  const splits = [];

  // ---- The row (from 1025 px) ----
  function row() {
    const items = [...track.querySelectorAll('.arc__item')];
    const pictures = (item) => [...item.querySelectorAll('.arc__ph')];
    const growing = new Map();
    let lefts = [];
    let scales = items.map(() => 1);
    let max = 0;
    let from = 0;
    let to = 0;
    let dirty = true;
    let target = 0;     // where the row heads
    let current = 0;    // where it is
    let previous = 0;
    let scale = 1;
    let dragged = false;
    let open = -1;      // the grown picture

    const setX = gsap.quickSetter(track, 'x', 'px');

    function measure() {
      max = Math.max(0, track.scrollWidth - gallery.offsetWidth);
      const left = gallery.getBoundingClientRect().left;
      from = -left - ON_SCREEN;
      to = window.innerWidth - left + ON_SCREEN;
      const first = items[0].offsetLeft;
      lefts = items.map((item) => ({ left: item.offsetLeft - first, width: item.offsetWidth }));
      dirty = false;
    }

    const clamp = (value) => gsap.utils.clamp(0, max, value);

    function grow(item, height, clear = false) {
      const els = pictures(item);
      growing.get(item)?.kill();
      growing.set(item, gsap.to(els, {
        height,
        duration: GROW_TIME,
        ease: GROW_EASE,
        onUpdate: () => { dirty = true; },
        onComplete: () => {
          if (clear) els.forEach((el) => { el.style.height = ''; });
          growing.delete(item);
          dirty = true;
        },
      }));
    }

    function toggle(index) {
      const item = items[index];
      if (open === index) {
        grow(item, restHeight(), true);
        open = -1;
      } else {
        if (open >= 0) grow(items[open], restHeight(), true);
        grow(item, grownHeight());
        open = index;
      }
    }

    function closeOpen() {
      if (open < 0) return;
      grow(items[open], restHeight(), true);
      open = -1;
    }

    function setScale(index, value) {
      if (scales[index] === value) return;
      if (value === 1) items[index].style.removeProperty('transform');
      else items[index].style.transform = `scale(${value})`;
      scales[index] = value;
    }

    function tick(time, delta = 0) {
      const remeasured = dirty;
      if (dirty) measure();
      const r = Math.min(4, Math.max(0.25, (Number.isFinite(delta) && delta > 0 ? delta : FRAME) / FRAME));
      target = clamp(target);
      if (remeasured) { current = clamp(current); previous = clamp(previous); }
      const gap = target - current;
      if (Math.abs(gap) <= SNAP) current = target;
      else current += gap * (1 - FOLLOW ** r);
      const moved = current !== previous;
      const before = scale;
      if (moved || scale !== 1) {
        const speed = (current - previous) / r;
        const aim = 1 + Math.min(SHRINK_MAX, Math.abs(speed)) * SHRINK;
        scale += (aim - scale) * (1 - SHRINK_EASE ** r);
        if (aim === 1 && Math.abs(1 - scale) <= SCALE_SNAP) scale = 1;
      }
      previous = current;
      setX(-current);
      if (remeasured || moved || scale !== before) {
        lefts.forEach((box, i) => {
          const left = box.left - current;
          setScale(i, left < to && left + box.width > from ? scale : 1);
        });
      }
    }

    const clicks = items.map((item, i) => {
      const fn = () => toggle(i);
      item.addEventListener('click', fn);
      return [item, fn];
    });
    const swallow = (event) => {
      if (!dragged) return;
      event.preventDefault();
      event.stopPropagation();
      dragged = false;
    };
    const noDrag = (event) => event.preventDefault();
    const outside = (event) => {
      if (open >= 0 && !event.target.closest('.arc__item')) closeOpen();
    };
    gallery.addEventListener('click', swallow, true);
    gallery.addEventListener('dragstart', noDrag);
    document.addEventListener('click', outside);

    const observer = Observer.create({
      target: gallery,
      type: 'wheel,touch,pointer',
      preventDefault: true,
      dragMinimum: 3,
      onPress: () => { dragged = false; },
      onDrag: (self) => {
        dragged = true;
        const step = -self.deltaX;
        target += step;
        current += step;
      },
      onDragEnd: (self) => { target += -self.velocityX * THROW; },
      onWheel: (self) => {
        const { deltaX, deltaY } = self;
        target += (Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY) * WHEEL_GAIN;
      },
    });

    const resize = new ResizeObserver(() => { dirty = true; });
    resize.observe(gallery);
    gsap.ticker.add(tick);
    tick();

    return () => {
      gsap.ticker.remove(tick);
      observer.kill();
      resize.disconnect();
      growing.forEach((tween) => tween.kill());
      clicks.forEach(([item, fn]) => item.removeEventListener('click', fn));
      gallery.removeEventListener('click', swallow, true);
      gallery.removeEventListener('dragstart', noDrag);
      document.removeEventListener('click', outside);
      items.forEach((item) => {
        item.style.removeProperty('transform');
        pictures(item).forEach((el) => el.style.removeProperty('height'));
      });
      gsap.set(track, { clearProps: 'x' });
    };
  }

  // ---- The opening ----
  function open(titleShown) {
    gsap.set([title, desc], { autoAlpha: 1 });
    opening = gsap.timeline({ onComplete: dropOnScroll });
    if (!titleShown) {
      const titleSplit = SplitText.create(title, { type: 'lines', mask: 'lines' });
      splits.push(titleSplit);
      opening.from(titleSplit.lines, { yPercent: 100, duration: RISE_TIME, ease: RISE_EASE, stagger: TITLE_STAGGER });
    }
    const descSplit = SplitText.create(desc, { type: 'lines', mask: 'lines' });
    splits.push(descSplit);
    opening.from(descSplit.lines, { yPercent: 100, duration: RISE_TIME, ease: RISE_EASE, stagger: DESC_STAGGER }, titleShown ? 0 : `>-${DESC_OVERLAP}`);

    // Below 1025 px: the line's lines drop away once the pictures reach its bottom.
    function dropOnScroll() {
      const lines = descSplit.lines;
      mm.add(BELOW_DESKTOP, () => {
        const at = () => (parseFloat(getComputedStyle(header).top) || 0)
          + (desc.getBoundingClientRect().bottom - header.getBoundingClientRect().top);
        const first = gallery.querySelector('.arc__item');
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: first || gallery,
            scroller,
            start: () => `top ${at()}px`,
            invalidateOnRefresh: true,
            toggleActions: 'play none none reverse',
          },
        });
        tl.to(lines, { yPercent: 100, duration: RISE_TIME, ease: 'power2.inOut', stagger: { each: DROP_STAGGER, from: 'end' } });
        return () => {
          tl.scrollTrigger?.kill();
          tl.kill();
          gsap.set(lines, { yPercent: 0 });
        };
      });
    }
  }

  mm = gsap.matchMedia();
  mm.add(DESKTOP, () => row());

  const fonts = document.fonts?.ready ?? Promise.resolve();
  entered.then(async (how) => {
    if (gone) return;
    const titleShown = Boolean(how?.titleShown);
    if (titleShown) gsap.set(title, { autoAlpha: 1 }); // at once, as the card goes
    await fonts;
    if (gone) return;
    open(titleShown);
    ScrollTrigger.refresh();
  });

  const leave = () => new Promise((resolve) => {
    if (!opening) return resolve();
    opening.timeScale(LEAVE_SPEED);
    opening.eventCallback('onReverseComplete', resolve);
    opening.reverse();
  });

  const unmount = () => {
    gone = true;
    mm?.revert();
    opening?.kill();
    splits.forEach((s) => s.revert());
  };

  return { unmount, leave };
}
