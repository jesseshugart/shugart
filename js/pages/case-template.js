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
 *   settles both (1.2 s power2.inOut). Its picture is not in the page's markup: it is the gallery
 *   picture of the case the link points to, read from the works row in index.html (galleryPicture).
 * - The click into the next case (2026-12-19, Jesse; the site's "work to work" transition, its
 *   values unchanged, ease 0.46, 0, 0.09, 1 unless named): this page is held still as it is (a
 *   copy of it over the screen) while the next page opens under it, hidden. The opening screen
 *   fades out (0.6 s, from 0, power1.out); the last two gallery items' pictures close from the
 *   bottom up and their captions drop (1.2 s, from 0). From 1025 px: "next case" slides up out
 *   of view (1.2 s, from 0.2 s); the name flies to the new page's title, lowercase (1.18 s, from
 *   1.38 s); the details fly to its details (0.89 s, from 1.61 s). Below 1025 px "next case" and
 *   the name's lines slide up out of view instead (1.2 s, 0.06 s apart, from 0). The picture
 *   flies into the new page's cover (1.3 s, from 1.2 s), its image settling to the cover image's
 *   scale. With it, the background changes to the new page's colour (2026-12-28, Jesse; not the
 *   site's). Then the new page shows at its top; from 1025 px its title and details are already in
 *   place, so they skip their rise.
 *
 * - Picture rows (case-template-2.html, after the site's Mall of the Emirates page): from 1025 px
 *   the section stays on screen while the scroll slides each row to the left until its last
 *   picture reaches the right edge (scrubbed; each row speeds up over the first 12.3% and slows
 *   down over the last 12.3%, the site's curve). The scroll runs from the section's top less its
 *   sticky top and 7% of the section's extra height to its bottom, the same either side. On
 *   mouse devices the rows also dip a quarter of that 7% and back at the start and rise and back
 *   at the end. Below 1025 px they swipe sideways (CSS only).
 * - A page can set its own gallery timing on its <main>: data-longer-items and data-late-items,
 *   item numbers separated by commas (empty for none). Without them, Copenhagen's: 1 and 5, 12.
 *
 * - Videos (2026-12-28, Jesse): every video on the page plays only while part of it is on screen,
 *   and pauses where it is once it is off (playOnScreen).
 *
 * Runs over the index (core/router.js) or loaded directly: mount(main, { scroller, entered })
 * returns its unmount. Added for this site: it waits for the fonts before splitting lines.
 */

import { gsap, ScrollTrigger, SplitText } from '../core/setup.js';
import { openPage, prefetch } from '../core/router.js';
import { headColour } from '../modules/site-head.js';

const DURATION = 1;
const EASE = 'power2.out';
const DESKTOP = '(min-width: 1025px)';

const PICTURE_TIME = 1.3; // a gallery picture's opening
const FIRST_LONGER = 1.5; // the first picture's opening, times PICTURE_TIME
const LONGER_ITEMS = [1]; // unless the page's <main> has data-longer-items
const LATE_ITEMS = [5, 12]; // items that start LATE later, unless it has data-late-items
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

// Item numbers from a data attribute ('4' or '5, 12'; empty for none), else the defaults
function itemList(value, defaults) {
  if (value === undefined) return defaults;
  return value.split(',').map((n) => parseInt(n, 10)).filter((n) => n > 0);
}

// Picture rows (the site's values)
const ROWS_K = 0.07; // share of the section's extra height taken off each end of the scroll
const ROWS_ACCEL = 1.14; // the rows' top speed, against an even slide
const ROWS_RAMP = (2 * ROWS_K) / ROWS_ACCEL; // share of the scroll spent speeding up (and slowing down)
const ROWS_SLOW_FROM = 1 - ROWS_RAMP;
// Even acceleration, steady speed, even deceleration
const rowsEase = (p) => {
  if (p < ROWS_RAMP) return (ROWS_ACCEL * p * p) / (2 * ROWS_RAMP);
  if (p > ROWS_SLOW_FROM) return 1 - (ROWS_ACCEL * (1 - p) * (1 - p)) / (2 * ROWS_RAMP);
  return ROWS_ACCEL * (p - ROWS_RAMP / 2);
};
// Mouse devices only: a hover and no touch
const rowsHover = () => window.matchMedia('(hover: hover)').matches && !window.matchMedia('(any-pointer: coarse)').matches;

// The click into the next case (the site's values)
const FLIGHT_EASE = 'h2wMorph';  // the site's workSingleFlight: the same curve
const OUT_TIME = 1.2;            // s: the last gallery items closing, their captions dropping
const FADE_TIME = 0.6;           // s: the opening screen fading out
const LABEL_AT = 0.2;            // s: "next case" sliding up (from 1025 px)
const LABEL_TIME = 1.2;
const LINES_STAGGER = 0.06;      // s: below 1025 px, between "next case" and the name's lines
const PICTURE_AT = 1.2;          // s: the picture's flight
const PICTURE_FLIGHT = 1.3;
const COLOUR_AT = 1.2;           // s: the background's change to the next page's colour, with the picture
const COLOUR_TIME = 1.3;
const NAME_AT_FLIGHT = 1.38;     // s: the name's flight (from 1025 px)
const NAME_FLIGHT = 1.18;
const DETAILS_AT = 1.61;         // s: the details' flight (from 1025 px)
const DETAILS_FLIGHT = 0.89;

// Set by the click into the next case, read by the next page's mount: its title and details
// are already in place, so they skip their rise.
let arriving = false;

// The next case's picture: the one its item has in the gallery (index.html, [data-works-row]),
// found by the link's address. A case page opened over the index reads the row on the page; one
// loaded on its own fetches index.html for it. Null while that item has no picture.
let gallery = null;
async function galleryPicture(href) {
  gallery ??= document.querySelector('[data-works-row]')
    ?? fetch('./index.html')
      .then((response) => response.text())
      .then((html) => new DOMParser().parseFromString(html, 'text/html').querySelector('[data-works-row]'));
  const row = await gallery;
  const path = new URL(href, location.href).pathname;
  const item = [...row.querySelectorAll('a[href]')]
    .find((a) => new URL(a.getAttribute('href'), location.href).pathname === path);
  const picture = item?.querySelector('img.works-row__fill, video.works-row__fill');
  if (!picture) return null;
  const copy = picture.cloneNode(true);
  copy.classList.replace('works-row__fill', 'cst__fill');
  copy.removeAttribute('style');
  return copy;
}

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
  const flewIn = arriving; // opened by the click into the next case
  arriving = false;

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
    const longer = itemList(main.dataset.longerItems, LONGER_ITEMS);
    const late = itemList(main.dataset.lateItems, LATE_ITEMS);
    main.querySelectorAll('.cst__item').forEach((item, i) => {
      const n = i + 1;
      const delay = late.includes(n) ? LATE : 0;
      const time = longer.includes(n) ? PICTURE_TIME * FIRST_LONGER : PICTURE_TIME;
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

  // Picture rows: from 1025 px the scroll slides each row sideways (see the header).
  let rowsMedia = null;
  function rows() {
    const section = main.querySelector('.cst__rows');
    if (!section) return;
    const sticky = section.querySelector('.cst__rows-sticky');
    const rowEls = section.querySelectorAll('.cst__rows-row');
    rowsMedia = gsap.matchMedia();
    rowsMedia.add(DESKTOP, () => {
      const top = () => parseFloat(getComputedStyle(sticky).top) || 0;
      const inset = () => ROWS_K * (section.offsetHeight - sticky.offsetHeight);
      const trigger = () => ({
        trigger: section,
        scroller,
        start: () => `top top+=${top() + inset()}`,
        end: () => `bottom bottom+=${top() - inset()}`,
        scrub: true,
        invalidateOnRefresh: true,
      });
      rowEls.forEach((row) => {
        gsap.to(row, {
          // Until the row's last picture reaches the row's right edge
          x: () => {
            const last = row.lastElementChild;
            if (!last) return 0;
            const box = row.getBoundingClientRect();
            const right = last.getBoundingClientRect().right - box.left;
            return Math.min(0, box.width - right);
          },
          ease: rowsEase,
          scrollTrigger: trigger(),
        });
      });
      if (rowsHover()) {
        const dip = () => inset() / 4;
        const half = ROWS_RAMP / 2;
        gsap.timeline({ defaults: { force3D: true }, scrollTrigger: trigger() })
          .to(sticky, { y: dip, ease: (p) => p * p, duration: half }, 0)
          .to(sticky, { y: 0, ease: (p) => 1 - (1 - p) * (1 - p), duration: half }, half)
          .to(sticky, { y: () => -dip(), ease: (p) => p * p, duration: half }, ROWS_SLOW_FROM)
          .to(sticky, { y: 0, ease: (p) => 1 - (1 - p) * (1 - p), duration: half }, ROWS_SLOW_FROM + half);
      }
    });
    // Measure again as each picture loads
    section.querySelectorAll('img').forEach((img) => {
      if (img.complete) return;
      const refresh = () => ScrollTrigger.refresh();
      img.addEventListener('load', refresh, { once: true });
      listeners.push([img, 'load', refresh]);
    });
  }

  // Opening: the title and details rise.
  function hero() {
    const tl = gsap.timeline();

    const title = main.querySelector('.cst__left .cst__title');
    if (title && flewIn && isDesktop()) {
      // Opened by the click into the next case: the title and details flew into place. The
      // title is still split into lines (as the site does), since split lines sit closer together.
      gsap.set(main.querySelectorAll('.cst__left .cst__title, .cst__left .cst__meta, .cst__left .cst__cat > span, .cst__left .cst__tags-inner'), { autoAlpha: 1 });
      split(title);
    } else if (title) {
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

  // Videos: each plays while any part of it is on screen and pauses off it.
  const onScreen = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      if (isIntersecting) target.play().catch(() => {}); // refused if the video isn't muted
      else target.pause();
    });
  });
  const playOnScreen = (video) => {
    video.pause(); // stops its autoplay; the observer starts it
    onScreen.observe(video);
  };
  main.querySelectorAll('video').forEach(playOnScreen);

  // Next case: its picture, from the gallery. The grey placeholder stays if there is none.
  async function nextPicture() {
    const link = main.querySelector('.cst__next-link');
    const fill = main.querySelector('.cst__next-img .cst__fill');
    if (!link || !fill || link.getAttribute('href') === '#') return;
    const picture = await galleryPicture(link.href).catch(() => null);
    if (!picture || gone) return;
    fill.replaceWith(picture);
    if (picture.matches('video')) playOnScreen(picture);
  }
  nextPicture();

  // Next case: rises as it comes into view; hover and click on its link.
  function next() {
    const section = main.querySelector('.cst__next');
    if (!section) return;
    const link = section.querySelector('.cst__next-link');
    const title = section.querySelector('.cst__next-title');
    const first = section.querySelector('.cst__next-line > span:first-child');
    const name = section.querySelector('.cst__next-name');
    const frame = section.querySelector('.cst__next-img');
    const image = () => frame.querySelector('.cst__fill'); // looked up each time: nextPicture() replaces it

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
      gsap.to(image(), { y: IMAGE_DROP, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
    };
    const leave = () => {
      if (frame.dataset.clicked === '1') return;
      gsap.to(frame, { y: 0, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
      gsap.to(image(), { y: 0, duration: HOVER_TIME, ease: EASE, overwrite: 'auto' });
    };
    const click = (e) => {
      frame.dataset.clicked = '1';
      gsap.to(frame, { y: 0, duration: CLICK_TIME, ease: 'power2.inOut', overwrite: 'auto' });
      gsap.to(image(), { y: 0, duration: CLICK_TIME, ease: 'power2.inOut', overwrite: 'auto' });
      // The click into the next case (plain clicks on a real link)
      const href = link.getAttribute('href');
      if (!href || href === '#' || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      toNext(link.href);
    };
    const preload = () => { if (link.getAttribute('href') !== '#') prefetch(link.href); };
    for (const [type, fn] of [['mouseenter', enter], ['mouseleave', leave], ['click', click], ['pointerenter', preload]]) {
      link.addEventListener(type, fn);
      listeners.push([link, type, fn]);
    }
  }

  // The click into the next case (see the header).
  let leaving = false;
  function toNext(url) {
    if (leaving) return;
    leaving = true;
    const desktop = isDesktop();

    // This page held still: a copy of it over the screen, where it is scrolled to, while the
    // router replaces it with the next page underneath. Over the page layer (40), under the
    // site header (45), which stays in view.
    const scrolled = scroller === window ? window.scrollY : scroller.scrollTop;
    const still = document.createElement('div');
    still.setAttribute('aria-hidden', 'true');
    still.inert = true;
    Object.assign(still.style, { position: 'fixed', inset: '0', overflow: 'hidden', zIndex: '44', pointerEvents: 'none' });
    const old = main.cloneNode(true);
    old.removeAttribute('data-page');
    old.style.backgroundColor = getComputedStyle(main).backgroundColor; // a page's own colour hangs on data-page
    Object.assign(old.style, { position: 'absolute', top: `${-scrolled}px`, left: '0', width: '100%' });
    still.appendChild(old);
    document.body.appendChild(still);

    // The flying copies, over everything, in a .cst box so they keep the page's styles.
    const flights = document.createElement('div');
    flights.className = 'cst';
    flights.setAttribute('aria-hidden', 'true');
    Object.assign(flights.style, {
      position: 'fixed', inset: '0', minHeight: '0', padding: '0', background: 'none',
      overflow: 'visible', zIndex: '100', pointerEvents: 'none',
    });
    document.body.appendChild(flights);

    // A copy of an element of the held page, fixed where it is, the element itself hidden.
    const lift = (el, width) => {
      const r = el.getBoundingClientRect();
      const copy = el.cloneNode(true);
      gsap.set(copy, { position: 'fixed', top: r.top, left: r.left, width: width ?? r.width, height: r.height, margin: 0, zIndex: 100 });
      flights.appendChild(copy);
      gsap.set(el, { visibility: 'hidden' });
      return copy;
    };

    arriving = true;
    openPage(url, {
      handoff: async ({ main: next, enter }) => {
        gsap.set(next, { visibility: 'hidden' });
        const cover = next.querySelector('.cst__image');
        const coverImage = cover?.querySelector('img, .cst__fill');
        const coverScale = coverImage ? gsap.getProperty(coverImage, 'scale') : 1;
        const to = cover?.getBoundingClientRect();

        const tl = gsap.timeline();
        // The opening screen fades
        tl.to(old.querySelectorAll('.cst__hero'), { autoAlpha: 0, duration: FADE_TIME }, 0);

        // The background changes to the new page's colour
        tl.to(old, { backgroundColor: getComputedStyle(next).backgroundColor, duration: COLOUR_TIME, ease: FLIGHT_EASE }, COLOUR_AT);
        // and the site header's colour with it
        tl.call(() => headColour(next, { duration: COLOUR_TIME, ease: FLIGHT_EASE }), null, COLOUR_AT);

        // The last two gallery items close, their captions drop
        const lastTwo = [...old.querySelectorAll('.cst__item')].slice(-2);
        const pictures = lastTwo.flatMap((el) => [...el.querySelectorAll('.cst__img-wrap')]);
        const captions = lastTwo.flatMap((el) => [...el.querySelectorAll('.cst__item-name > div')]);
        if (pictures.length) {
          gsap.set(pictures, { clipPath: OPEN });
          tl.to(pictures, { clipPath: CLOSED, duration: OUT_TIME, ease: FLIGHT_EASE }, 0);
        }
        if (captions.length) tl.to(captions, { yPercent: 100, duration: OUT_TIME, ease: FLIGHT_EASE }, 0);

        const label = old.querySelector('.cst__next-line > span:first-child');
        const name = old.querySelector('.cst__next-name');
        const title = next.querySelector('.cst__left .cst__title');
        if (desktop && name && title) {
          // "next case" slides up; the name and the details fly into place
          if (label) tl.to(label, { yPercent: -100, duration: LABEL_TIME, ease: FLIGHT_EASE }, LABEL_AT);
          // Measured split into lines, as the new page will show it (split lines sit closer)
          const measure = SplitText.create(title, { type: 'lines', mask: 'lines' });
          const t = title.getBoundingClientRect();
          const ts = getComputedStyle(title);
          measure.revert();
          const nameCopy = lift(name);
          gsap.set(nameCopy, { height: 'auto', textTransform: 'lowercase' });
          tl.to(nameCopy, {
            top: t.top + (parseFloat(ts.paddingTop) || 0),
            left: t.left + (parseFloat(ts.paddingLeft) || 0),
            duration: NAME_FLIGHT, ease: FLIGHT_EASE,
          }, NAME_AT_FLIGHT);
          const details = old.querySelector('.cst__next .cst__content');
          const target = next.querySelector('.cst__left .cst__content');
          if (details && target) {
            const d = target.getBoundingClientRect();
            const detailsCopy = lift(details, d.width);
            gsap.set(detailsCopy, { height: 'auto' });
            tl.to(detailsCopy, { top: d.top, left: d.left, duration: DETAILS_FLIGHT, ease: FLIGHT_EASE }, DETAILS_AT);
          }
        } else {
          // Below 1025 px: "next case" and the name's lines slide up out of view
          const lines = [label, ...(name ? name.querySelectorAll(':scope > div > div') : [])].filter(Boolean);
          if (lines.length) tl.to(lines, { yPercent: -100, duration: LABEL_TIME, ease: FLIGHT_EASE, stagger: LINES_STAGGER }, 0);
        }

        // The picture flies into the cover
        const frameOld = old.querySelector('.cst__next-img');
        if (frameOld && to) {
          gsap.killTweensOf(frameOld);
          const pictureCopy = lift(frameOld);
          const inner = pictureCopy.querySelector('img, .cst__fill');
          gsap.set(pictureCopy, { y: 0, scale: 1 });
          tl.to(pictureCopy, {
            top: to.top, left: to.left, width: to.width, height: to.height,
            duration: PICTURE_FLIGHT, ease: FLIGHT_EASE,
            onComplete: () => {
              const r = cover.getBoundingClientRect();
              gsap.set(pictureCopy, { top: r.top, left: r.left, width: r.width, height: r.height });
            },
          }, PICTURE_AT);
          if (inner) tl.to(inner, { scale: coverScale, x: 0, y: 0, duration: PICTURE_FLIGHT, ease: FLIGHT_EASE }, PICTURE_AT);
        }

        await tl;

        // The new page shows; its entrance starts (title and details already in place)
        gsap.set(next, { clearProps: 'visibility' });
        enter();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        still.remove();
        flights.remove();
      },
    });
  }

  const fonts = document.fonts?.ready ?? Promise.resolve();
  Promise.all([entered, fonts]).then(() => {
    if (gone) return;
    ctx = gsap.context(() => {
      description();
      rows();
      gallery();
      hero();
      next();
    }, main);
    ScrollTrigger.refresh();
  });

  return () => {
    gone = true;
    onScreen.disconnect();
    main.querySelectorAll('video').forEach((video) => video.pause());
    for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
    rowsMedia?.revert();
    ctx?.revert();
    splits.forEach((s) => s.revert());
  };
}
