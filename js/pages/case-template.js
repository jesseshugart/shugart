/**
 * Case study template (case-template.html, css/case-template.css), built like
 * brandonyasin.com/cases/copenhagen-fashion-week. Its movement, from the site's own script:
 *
 * - Opening: the title's lines rise from masks (1 s, power2.out, 0.1 s apart), the client and year
 *   from 0.15 s, the category at 0.15 s, the tags at 0.25 s. Below 1025 px the title under the
 *   picture rises with it (0.08 s apart) and its details rise once they are 90% down the screen.
 * - Description: its lines rise from masks (0.05 s apart) once it is 75% down the screen.
 * - Gallery: each picture opens top to bottom by clip-path (1.3 s; the first 1.95 s), items 5 and 12
 *   0.15 s late, a group's pictures 0.15 s apart; the caption's lines rise 0.7 s in (0.8 s). From
 *   1025 px it starts 75% down the screen; below it, 85% down and at twice the speed.
 * - Next case: "next case" and the name's lines rise and the picture opens, 85% down the screen;
 *   from 1025 px, hovering lifts the picture 8 px and moves its image 4 px down (0.6 s); a click
 *   settles both (1.2 s power2.inOut).
 *
 * Runs over the index (core/router.js) or loaded directly: mount(main, { scroller, entered })
 * returns its unmount. Added for this site: it waits for the fonts before splitting lines.
 */

import { gsap, ScrollTrigger, SplitText } from '../core/setup.js';

const DURATION = 1;
const EASE = 'power2.out';
const DESKTOP = '(min-width: 1025px)';

const PICTURE_TIME = 1.3; // a gallery picture's opening
const FIRST_LONGER = 1.5; // the first picture's opening, times PICTURE_TIME
const LONGER_ITEMS = [1];
const LATE_ITEMS = [5, 12]; // items that start LATE later
const LATE = 0.15;
const GROUP_STAGGER = 0.15; // between a group's pictures
const NAME_AT = 0.7; // the caption, after the item's start
const NAME_TIME = 0.8;
const MOBILE_SPEED = 0.5; // below 1025 px the gallery plays at 1 / this speed
const MOBILE_START = 'top 85%';
const DESKTOP_START = 'top 75%';

const CLOSED = 'polygon(0% 0%, 100% 0%, 100% 0%, 0% 0%)';
const OPEN = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)';

const HOVER_TIME = 0.6;
const LIFT = -8;
const IMAGE_DROP = 4;
const CLICK_TIME = 1.2;

const isDesktop = () => window.matchMedia(DESKTOP).matches;

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const splits = [];
  const split = (el) => {
    const s = SplitText.create(el, { type: 'lines', mask: 'lines' });
    splits.push(s);
    return s;
  };
  let ctx = null;
  let gone = false;
  const listeners = [];

  // Description: line by line, once it is 75% down the screen.
  function description() {
    main.querySelectorAll('.cst__desc-text').forEach((el) => {
      gsap.set(el, { autoAlpha: 1 });
      const s = split(el);
      gsap.from(s.lines, {
        yPercent: 100,
        duration: DURATION,
        ease: EASE,
        stagger: 0.05,
        scrollTrigger: { trigger: el, scroller, start: 'top 75%', once: true },
      });
    });
  }

  // Gallery: each picture opens by clip-path, then its caption rises.
  function gallery() {
    const desktop = isDesktop();
    main.querySelectorAll('.cst__item').forEach((item, i) => {
      const n = i + 1;
      const delay = LATE_ITEMS.includes(n) ? LATE : 0;
      const time = LONGER_ITEMS.includes(n) ? PICTURE_TIME * FIRST_LONGER : PICTURE_TIME;
      const pictures = item.querySelectorAll('.cst__img-wrap');
      const name = item.querySelector('.cst__item-name');

      pictures.forEach((p) => gsap.set(p, { clipPath: CLOSED }));
      gsap.set(name, { autoAlpha: 1 });
      const s = split(name);
      gsap.set(s.lines, { yPercent: 100 });

      const tl = gsap.timeline({
        scrollTrigger: { trigger: item, scroller, start: desktop ? DESKTOP_START : MOBILE_START, once: true },
      });
      if (!desktop) tl.timeScale(1 / MOBILE_SPEED);
      pictures.forEach((p, j) => {
        tl.to(p, { clipPath: OPEN, duration: time, ease: EASE }, delay + j * GROUP_STAGGER);
      });
      tl.to(s.lines, { yPercent: 0, duration: NAME_TIME, ease: EASE, stagger: 0.05 }, delay + NAME_AT);
    });
  }

  // Opening: the title and details rise.
  function hero() {
    const tl = gsap.timeline();

    const title = main.querySelector('.cst__left .cst__title');
    if (title) {
      const meta = main.querySelector('.cst__left .cst__meta');
      const tags = main.querySelector('.cst__left .cst__tags-inner');
      const cat = main.querySelector('.cst__left .cst__cat > span');
      gsap.set([cat, tags], { autoAlpha: 1, yPercent: 100 });
      gsap.set([title, meta], { autoAlpha: 1 });
      const metaLines = split(meta);
      gsap.set(metaLines.lines, { yPercent: 100 });
      const titleLines = split(title);
      gsap.set(titleLines.lines, { yPercent: 100 });
      tl.to(titleLines.lines, { yPercent: 0, duration: DURATION, ease: EASE, stagger: 0.1 }, 0)
        .to(metaLines.lines, { yPercent: 0, duration: DURATION, ease: EASE, stagger: 0.1 }, 0.15)
        .to(cat, { yPercent: 0, duration: DURATION, ease: EASE }, 0.15)
        .to(tags, { yPercent: 0, duration: DURATION, ease: EASE }, 0.25);
    }

    // Below 1025 px: the title and details under the picture.
    const mobTitle = main.querySelector('.cst__mob .cst__title');
    if (mobTitle) {
      const meta = main.querySelector('.cst__mob .cst__meta');
      const tags = main.querySelector('.cst__mob .cst__tags-inner');
      const cat = main.querySelector('.cst__mob .cst__cat > span');
      gsap.set([mobTitle, meta], { autoAlpha: 1 });
      gsap.set([cat, tags], { autoAlpha: 1, yPercent: 100 });
      const titleLines = split(mobTitle);
      const metaLines = split(meta);
      gsap.set(titleLines.lines, { yPercent: 100 });
      gsap.set(metaLines.lines, { yPercent: 100 });
      tl.to(titleLines.lines, { yPercent: 0, duration: DURATION, ease: EASE, stagger: 0.08 }, 0);
      gsap.timeline({ scrollTrigger: { trigger: meta, scroller, start: 'top 90%', once: true } })
        .to(metaLines.lines, { yPercent: 0, duration: DURATION, ease: EASE, stagger: 0.05 }, 0.15)
        .to(cat, { yPercent: 0, duration: DURATION, ease: EASE }, 0.15)
        .to(tags, { yPercent: 0, duration: DURATION, ease: EASE }, 0.25);
    }
  }

  // Next case: rises as it comes into view; hover and click on its link.
  function next() {
    const section = main.querySelector('.cst__next');
    if (!section) return;
    const link = section.querySelector('.cst__next-link');
    const title = section.querySelector('.cst__next-title');
    const first = section.querySelector('.cst__next-line > span:first-child');
    const name = section.querySelector('.cst__next-name');
    const frame = section.querySelector('.cst__next-img');
    const image = frame?.querySelector('.cst__fill');

    gsap.set(title, { autoAlpha: 1 });
    gsap.set(first, { yPercent: 100 });
    const nameLines = name ? split(name) : null;
    if (nameLines) gsap.set(nameLines.lines, { yPercent: 100 });

    const tl = gsap.timeline({ scrollTrigger: { trigger: title, scroller, start: 'top 85%', once: true } });
    tl.to(first, { yPercent: 0, duration: DURATION, ease: EASE });
    if (nameLines) tl.to(nameLines.lines, { yPercent: 0, duration: DURATION, ease: EASE, stagger: 0.08 }, 0.08);
    if (frame) {
      gsap.set(frame, { clipPath: CLOSED });
      tl.to(frame, { clipPath: OPEN, duration: DURATION, ease: EASE }, 0.15);
    }

    if (!link || !frame) return;
    const enter = () => {
      if (!isDesktop() || frame.dataset.clicked === '1') return;
      gsap.to(frame, { y: LIFT, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
      if (image) gsap.to(image, { y: IMAGE_DROP, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
    };
    const leave = () => {
      if (frame.dataset.clicked === '1') return;
      gsap.to(frame, { y: 0, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
      if (image) gsap.to(image, { y: 0, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
    };
    const click = () => {
      frame.dataset.clicked = '1';
      gsap.to(frame, { y: 0, duration: CLICK_TIME, ease: 'power2.inOut', overwrite: 'auto' });
      if (image) gsap.to(image, { y: 0, duration: CLICK_TIME, ease: 'power2.inOut', overwrite: 'auto' });
    };
    for (const [type, fn] of [['mouseenter', enter], ['mouseleave', leave], ['click', click]]) {
      link.addEventListener(type, fn);
      listeners.push([link, type, fn]);
    }
  }

  const fonts = document.fonts?.ready ?? Promise.resolve();
  Promise.all([entered, fonts]).then(() => {
    if (gone) return;
    ctx = gsap.context(() => {
      description();
      gallery();
      hero();
      next();
    }, main);
    ScrollTrigger.refresh();
  });

  return () => {
    gone = true;
    for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
    ctx?.revert();
    splits.forEach((s) => s.revert());
  };
}
