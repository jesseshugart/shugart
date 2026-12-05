/**
 * The gallery case study template (css/gallery-case.css; 2026-11-30, Jesse, after
 * camillemormal.com/activia). Any page whose main is a .glc runs this; first national-vision.html.
 * Runs the same over the index (core/router.js) or loaded directly: mount(main, { scroller,
 * entered }) returns { unmount, leave }.
 *
 * - The entrance waits for `entered`: the picture rises into the screen (PICTURE: 1.29 s, the
 *   'handoff' ease, the reference's page transition curve), its image moving against it; from
 *   TEXT_AT the title's lines, the role, the description and credits by line, and Scroll down rise
 *   from masks (1.5 s expo.out, 0.07 s apart, the reference's), the button's ring draws round
 *   (1.6 s power4.inOut) and its arrow drops in.
 * - A picture marked data-scroll-shade gets a shade over it, behind the text (.glc__shade): a
 *   gradient rising from below the picture as the page scrolls (yPercent SHADE_FROM to SHADE_TO of
 *   its own height, scrubbed over SHADE of the screen's height of scroll; 2026-12-02, Jesse: the
 *   text growing more legible as the page scrolls down, rising from below).
 * - Scrolling, the picture drifts down against the page (DRIFT of the screen's height by the time
 *   it has gone), and the line along the left edge fills with the page's progress.
 * - Scroll down (the label or the round button) glides to the first image, its top at TOP (or to
 *   an element marked data-scroll-target, as the project's details heading the images).
 * - Text marked data-reveal-lines (below the opening screen: the details heading the images)
 *   rises from its masks line by line as its section comes into view, as the opening text does.
 * - The ending is the next project (next-project.js).
 * - Leaving (Back with the browser): the page's content fades out (0.5 s power2.in).
 * Reduced motion: everything shows at once, no drift.
 *
 * - The minimap (step 2, MINIMAP): on the right, the gallery drawn small (every image and gap
 *   scaled by the same factor, thumbnails of the same pictures), made from the gallery's markup.
 *   It comes up with the gallery, holds TOP from the top of the screen while the gallery is
 *   scrolled through (if it is taller than the screen allows, it drifts up over that hold so its
 *   end shows), then leaves with the gallery's end. A frame (1 px, white at 50%) marks the part of
 *   the gallery on screen. As the reference (camillemormal.com's Preview class), with the hold
 *   below the header instead of 40 px from the top (the header's buttons sit there).
 * - Clicking a thumbnail glides to its image, its top at TOP: 0.1 to 0.4 s by distance (full at
 *   3000 px), sine.inOut, the reference's.
 *   Phones (under 760 px wide) get no minimap.
 * - Polish (step 3): the thumbnails sit at DIM and brighten under the pointer (css); the frame
 *   trails the scroll (FRAME_LAG, frame-rate independent) so it glides rather than ticks; over the
 *   minimap the site's cursor circle steps aside (data-cursor="hidden"), leaving the thumbnails
 *   uncovered.
 */

import { gsap, ScrollTrigger, SplitText, reducedMotion, activeScroller } from '../core/setup.js';
import { mountNextProject } from '../modules/next-project.js';

const PICTURE = { duration: 1.29, ease: 'handoff', from: 100, image: -50 }; // yPercent of the box, and its image
const TEXT_AT = 0.45; // seconds into the picture's rise that the text starts
const RISE = { duration: 1.5, ease: 'expo.out', stagger: 0.07 };
const RING = { duration: 1.6, ease: 'power4.inOut' };
const SHADE = 0.7; // share of the screen's height of scroll over which the shade rises
const SHADE_FROM = 50; // yPercent: the shade (twice the picture's height) just below the picture
const SHADE_TO = -45; // and where it ends: its top 90% of the picture's height above the picture, so the picture shows the shade from 45% to 95% (its darkest stops at the bottom)
const DRIFT = 0.3; // share of the screen's height the picture drifts by as the opening screen leaves
const SCROLL_TO = { duration: 1.2 }; // seconds, Scroll down's glide
const TOP = 104; // px from the screen's top: the minimap's hold, and where a chosen image lands (below the header)
const MINIMAP = {
  width: 60, // px, at 1600 wide (3.75vw), never under MIN_WIDTH
  minWidth: 44,
  right: 40, // px from the screen's right edge, at 1600 wide (2.5vw)
  bottom: 40, // px kept below it while it holds
  pad: { x: 7, y: 4 }, // the frame's reach past the minimap's sides, and past the screen's mapped edges
  frameLag: 0.2, // share of the way the frame closes on its place each 60th of a second
  jump: { min: 0.1, max: 0.4, far: 3000, ease: 'sine.inOut' }, // a click's glide
};

/* The minimap: the gallery drawn small on the right, with a frame for what's on screen. */
function mountMinimap(main, gallery, scroller) {
  const shots = [...gallery.querySelectorAll('.glc__shot')];
  if (!shots.length) return () => {};
  const map = document.createElement('div');
  map.className = 'glc__minimap';
  map.setAttribute('aria-label', 'Images');
  map.dataset.cursor = 'hidden';
  const thumbs = shots.map((shot, index) => {
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = 'glc__thumb';
    thumb.setAttribute('aria-label', `Image ${index + 1}`);
    const img = shot.querySelector('img');
    if (img) {
      const copy = document.createElement('img');
      // The small copy in thumbs/ beside the picture (tools/convert-images.mjs makes it), else the
      // picture itself: drawn at 60 px, nine full-size pictures were most of the page's graphics
      // work while scrolling.
      const full = img.currentSrc || img.src;
      copy.src = full.replace(/\/([^/?#]+)$/, '/thumbs/$1');
      copy.addEventListener('error', () => { copy.src = full; }, { once: true });
      copy.alt = '';
      copy.decoding = 'async';
      thumb.append(copy);
    }
    map.append(thumb);
    return thumb;
  });
  const frame = document.createElement('div');
  frame.className = 'glc__frame';
  frame.setAttribute('aria-hidden', 'true');
  map.append(frame);
  main.append(map);

  const viewHeight = () => (scroller === window ? window.innerHeight : scroller.clientHeight);
  const scrollerTop = () => (scroller === window ? 0 : scroller.getBoundingClientRect().top);

  // Layout: each thumbnail at its image's place, scaled.
  let k = 1;
  let height = 0;
  const layout = () => {
    const vw = document.documentElement.clientWidth;
    const width = Math.max(MINIMAP.minWidth, (MINIMAP.width / 1600) * vw);
    map.style.width = `${width}px`;
    map.style.right = `${(MINIMAP.right / 1600) * vw}px`;
    k = width / gallery.offsetWidth;
    const top = gallery.getBoundingClientRect().top;
    shots.forEach((shot, i) => {
      const box = shot.getBoundingClientRect();
      thumbs[i].style.top = `${(box.top - top) * k}px`;
      thumbs[i].style.height = `${box.height * k}px`;
    });
    height = gallery.offsetHeight * k;
    map.style.height = `${height}px`;
  };

  // Each frame: the minimap's place on screen (with the gallery, holding, leaving with it) and
  // the frame's on it.
  let frameShown = null; // the frame's place as drawn, trailing its target
  const place = () => {
    const view = viewHeight();
    const g = gallery.getBoundingClientRect().top - scrollerTop(); // the gallery's top on screen
    const r = gallery.offsetHeight;
    const over = Math.max(0, height + TOP + MINIMAP.bottom - view); // too tall to show whole while holding
    const hold = r - height + over; // the scroll the hold lasts
    const into = TOP - g; // scroll past the hold's start
    let y;
    if (into <= 0) y = g;
    else if (into <= hold) y = TOP - (hold > 0 ? over * (into / hold) : 0);
    else y = TOP - over - (into - hold);
    map.style.transform = `translate3d(0, ${y}px, 0)`;
    // The frame: the screen mapped onto the minimap, kept within it.
    const frameHeight = Math.min(height, view * k);
    const frameTop = gsap.utils.clamp(0, Math.max(0, height - frameHeight), -g * k);
    if (frameShown === null || reducedMotion) frameShown = frameTop;
    else frameShown += (frameTop - frameShown) * (1 - Math.pow(1 - MINIMAP.frameLag, gsap.ticker.deltaRatio()));
    if (Math.abs(frameTop - frameShown) < 0.05) frameShown = frameTop;
    frame.style.transform = `translate3d(0, ${frameShown - MINIMAP.pad.y}px, 0)`;
    frame.style.height = `${frameHeight + 2 * MINIMAP.pad.y}px`;
  };

  // A click: glide to the image.
  const jump = (index) => {
    const lenis = activeScroller.lenis;
    const box = scroller === window ? document.scrollingElement : scroller;
    const current = lenis ? lenis.scroll : box.scrollTop;
    const target = current + shots[index].getBoundingClientRect().top - scrollerTop() - TOP;
    const distance = Math.abs(target - current);
    const { min, max, far, ease } = MINIMAP.jump;
    const duration = distance ? gsap.utils.interpolate(min, max, Math.min(1, distance / far)) : 0;
    if (lenis) lenis.scrollTo(target, { duration, easing: gsap.parseEase(ease) });
    else box.scrollTo({ top: target, behavior: reducedMotion ? 'auto' : 'smooth' });
  };
  const onClick = (event) => {
    const index = thumbs.indexOf(event.target.closest('.glc__thumb'));
    if (index >= 0) jump(index);
  };
  map.addEventListener('click', onClick);

  layout();
  place();
  gsap.ticker.add(place);
  const onRefresh = () => { layout(); place(); };
  ScrollTrigger.addEventListener('refresh', onRefresh);
  window.addEventListener('resize', onRefresh);
  // Pictures loading change the gallery's measures.
  const pending = shots.flatMap((shot) => [...shot.querySelectorAll('img')]).filter((img) => !img.complete);
  pending.forEach((img) => img.addEventListener('load', onRefresh, { once: true }));

  return () => {
    gsap.ticker.remove(place);
    ScrollTrigger.removeEventListener('refresh', onRefresh);
    window.removeEventListener('resize', onRefresh);
    pending.forEach((img) => img.removeEventListener('load', onRefresh));
    map.removeEventListener('click', onClick);
    map.remove();
  };
}

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const splits = [];
  const revealSplits = [];
  const hero = main.querySelector('.glc__hero');
  const picture = main.querySelector('[data-picture]');
  const image = picture?.querySelector('img');
  const gallery = main.querySelector('.glc__gallery');
  const fill = main.querySelector('.glc__progress-fill');
  const ring = main.querySelector('.glc__ring');
  const arrow = main.querySelector('.glc__arrow');

  const ctx = gsap.context(() => {
    // Scroll progress along the left edge.
    if (fill) {
      // In yPercent only (the stylesheet's own translateY(-100%), read by GSAP as px, is cleared).
      gsap.set(fill, { y: 0, yPercent: -100 });
      ScrollTrigger.create({
        trigger: main,
        scroller,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => gsap.set(fill, { yPercent: -100 + 100 * self.progress }),
      });
    }

    // The shade over the picture, rising from below with the scroll (in place under reduced motion).
    if (hero && picture?.hasAttribute('data-scroll-shade')) {
      const shade = document.createElement('div');
      shade.className = 'glc__shade';
      shade.setAttribute('aria-hidden', 'true');
      picture.append(shade);
      if (reducedMotion) gsap.set(shade, { yPercent: SHADE_TO });
      else {
        gsap.fromTo(shade, { yPercent: SHADE_FROM }, {
          yPercent: SHADE_TO,
          ease: 'none',
          scrollTrigger: { trigger: hero, scroller, start: 'top top', end: () => `+=${window.innerHeight * SHADE}`, scrub: true, invalidateOnRefresh: true },
        });
      }
    }

    if (reducedMotion) return;

    // Text further down: its lines rise from their masks as its section comes into view.
    const reveal = [...main.querySelectorAll('[data-reveal-lines]')];
    if (reveal.length) {
      gsap.set(reveal, { visibility: 'hidden' });
      const sections = [...new Set(reveal.map((el) => el.closest('section') || el))];
      sections.forEach((section) => {
        let shown = false;
        // A frame later: when the page is already past the section, this is called while the
        // context is still being made, before `ctx` exists.
        const show = () => requestAnimationFrame(() => ctx.add(() => {
          if (shown) return;
          shown = true;
          const own = reveal.filter((el) => section.contains(el));
          gsap.set(own, { visibility: 'visible' });
          const masked = own.flatMap((el) => {
            const split = SplitText.create(el, { type: 'lines', mask: 'lines' });
            revealSplits.push(split); // apart from the entrance's, which it reverts when it ends
            return split.lines;
          });
          // Reading order: row by row, left to right.
          const at = new Map(masked.map((line) => [line, line.getBoundingClientRect()]));
          masked.sort((x, y) => (Math.round(at.get(x).top) - Math.round(at.get(y).top)) || (at.get(x).left - at.get(y).left));
          gsap.from(masked, { yPercent: 110, duration: RISE.duration, ease: RISE.ease, stagger: RISE.stagger });
        }));
        // Coming into view either way; and at once if the page is already past it (a reload lands
        // the page where it was, below the section, so it never enters).
        const trigger = ScrollTrigger.create({ trigger: section, scroller, start: 'top 85%', onEnter: show, onEnterBack: show, onLeave: show });
        if (trigger.progress > 0) show();
      });
    }

    // The picture drifting down against the page as the opening screen leaves.
    if (hero && image) {
      gsap.to(image, {
        y: () => window.innerHeight * DRIFT,
        ease: 'none',
        scrollTrigger: { trigger: hero, scroller, start: 'top top', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
      });
    }

    // Hidden until the entrance.
    const title = [...main.querySelectorAll('.glc__line')];
    const rise = [...main.querySelectorAll('[data-rise]')];
    const lines = [...main.querySelectorAll('[data-lines]')];
    if (picture) gsap.set(picture, { yPercent: PICTURE.from });
    if (image) gsap.set(image, { yPercent: PICTURE.image });
    gsap.set([...title, ...rise, ...lines], { visibility: 'hidden' });
    let ringLength = 0;
    if (ring) {
      ringLength = ring.getTotalLength();
      gsap.set(ring, { strokeDasharray: ringLength, strokeDashoffset: ringLength });
    }
    if (arrow) gsap.set(arrow, { autoAlpha: 0, y: -14 });

    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      const tl = gsap.timeline();
      if (picture) tl.to(picture, { yPercent: 0, duration: PICTURE.duration, ease: PICTURE.ease }, 0);
      if (image) tl.to(image, { yPercent: 0, duration: PICTURE.duration, ease: PICTURE.ease }, 0);

      // Each piece of text rises from its own mask, in reading order.
      gsap.set([...title, ...rise, ...lines], { visibility: 'visible' });
      const masked = [];
      title.concat(rise).forEach((element) => {
        const split = SplitText.create(element, { type: 'lines', mask: 'lines' });
        splits.push(split);
        masked.push(...split.lines);
      });
      lines.forEach((element) => {
        const split = SplitText.create(element.children.length ? element.children : element, { type: 'lines', mask: 'lines' });
        splits.push(split);
        masked.push(...split.lines);
      });
      // Reading order: by place on the page, top to bottom.
      masked.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      tl.from(masked, { yPercent: 110, duration: RISE.duration, ease: RISE.ease, stagger: RISE.stagger }, TEXT_AT);
      // Once drawn, the dash is cleared: a dashed stroke is drawn as a different (less even) shape,
      // with a seam where the dash starts.
      if (ring) tl.to(ring, { strokeDashoffset: 0, duration: RING.duration, ease: RING.ease, onComplete: () => gsap.set(ring, { clearProps: 'strokeDasharray,strokeDashoffset' }) }, TEXT_AT);
      if (arrow) tl.to(arrow, { autoAlpha: 1, y: 0, duration: RISE.duration, ease: RISE.ease }, TEXT_AT + 0.3);
      tl.call(() => splits.forEach((split) => split.revert()));
    }));
  }, main);

  // Scroll down: a glide to the first image.
  const onScrollDown = (event) => {
    event.preventDefault();
    if (!gallery) return;
    const target = main.querySelector('[data-scroll-target]') || gallery;
    const lenis = activeScroller.lenis;
    if (lenis) {
      lenis.scrollTo(target, { offset: -TOP, duration: SCROLL_TO.duration, easing: (t) => 1 - Math.pow(1 - t, 4) });
    } else {
      const box = scroller === window ? document.scrollingElement : scroller;
      const top = target.getBoundingClientRect().top - (scroller === window ? 0 : scroller.getBoundingClientRect().top) + box.scrollTop;
      box.scrollTo({ top: top - TOP, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  };
  const scrollLinks = [...main.querySelectorAll('[data-scroll-down]')];
  scrollLinks.forEach((link) => link.addEventListener('click', onScrollDown));

  // The ending: the next project.
  const removeNext = mountNextProject(main, { scroller });

  // The minimap (not on phones).
  const removeMinimap = gallery && window.matchMedia('(min-width: 761px)').matches
    ? mountMinimap(main, gallery, scroller)
    : () => {};

  // Pictures change the page's length as they load.
  const refresh = () => ScrollTrigger.refresh();
  const images = [...main.querySelectorAll('img')].filter((img) => !img.complete);
  images.forEach((img) => img.addEventListener('load', refresh, { once: true }));

  function leave() {
    return gsap.to([...main.children], { autoAlpha: 0, duration: 0.5, ease: 'power2.in' }).then();
  }

  return {
    leave,
    unmount() {
      images.forEach((img) => img.removeEventListener('load', refresh));
      scrollLinks.forEach((link) => link.removeEventListener('click', onScrollDown));
      removeNext();
      removeMinimap();
      splits.forEach((split) => split.revert());
      revealSplits.forEach((split) => split.revert());
      ctx.revert();
      gsap.killTweensOf([...main.children]);
    },
  };
}
