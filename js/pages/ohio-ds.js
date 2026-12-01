/**
 * The State of Ohio Design System case study (ohio-ds.html), carried over from the old build
 * (portfolio_old/ohio-ds.html with js/slideshow.js, the intro text of js/transition.js and the
 * scroll effects of js/app.js), timings kept. Runs the same over the index (core/router.js) or
 * loaded directly: mount(main, { scroller, entered }) returns { unmount, leave }.
 *
 * - The entrance waits for `entered` (as xstreamsoft.js): the title rises by character (0.6 s,
 *   0.01 s apart, power2.out), the case study line and details by line (0.6 s, 0.1 s apart, from
 *   0.3 s).
 * - The picture under the intro: shown at its own size, it drifts down inside its frame as the page
 *   scrolls past (yPercent 40, scrubbed, from its top entering to its bottom leaving), and settles
 *   from 1.1 to its size as it comes into view (2 s hop2).
 * - The lead paragraph rises line by line as it comes into view (0.5 s sine.out, 0.1 s apart).
 * - Two slideshows with thumbnails: a slide pushes the last out sideways while the pictures inside
 *   move against them (1.5 s power4.inOut). Changed from the old page: both slideshows work (they
 *   shared one id, so only the first had thumbnails), the arrow and number keys work only while a
 *   slideshow's thumbnails have the focus (the old page took them on the whole page), and a swipe
 *   on either slideshow changes it.
 * - The first slideshow is a pinned strip (2026-11-30, Jesse, to compare): it holds on screen while
 *   the scroll moves its six pictures across (scrub 1, as xStreamSoft's strip), then the page
 *   carries on; a sticky stage in a track as tall as the travel, as on xStreamSoft. (A
 *   horizontal parallax inside the frames was tried and taken out, Jesse: an effect from Arc to
 *   come instead.)
 * - The ending: the next project's picture grows to fill the screen (modules/next-project.js).
 * - Leaving (the menu transition's way back, menu-to-page.js): the page's content fades out
 *   (0.5 s power2.in).
 */

import { gsap, ScrollTrigger, SplitText } from '../core/setup.js';
import { mountNextProject } from '../modules/next-project.js';

const ENTRANCE = {
  chars: 0, // the title
  lines: 0.3, // the case study line and the details
};

function createSlideshow(root) {
  const slides = [...root.querySelectorAll('.ods__slide')];
  const pictures = slides.map((slide) => slide.querySelector('.ods__slide-img'));
  const bar = root.querySelector('[data-thumbnails]');
  let current = 0;
  let busy = false;
  slides[0]?.classList.add('is-current');

  const thumbs = slides.map((slide, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ods__thumbnail';
    button.setAttribute('aria-label', `Slide ${index + 1} of ${slides.length}`);
    const source = pictures[index];
    if (source) {
      const img = document.createElement('img');
      img.src = source.getAttribute('src');
      img.alt = '';
      img.loading = 'lazy';
      button.append(img);
    }
    button.addEventListener('click', () => go(index));
    bar?.append(button);
    return button;
  });
  const mark = () => thumbs.forEach((thumb, index) => {
    thumb.classList.toggle('is-active', index === current);
    thumb.setAttribute('aria-current', index === current ? 'true' : 'false');
  });
  mark();

  function show(from, direction) {
    busy = true;
    gsap.timeline({
      defaults: { duration: 1.5, ease: 'power4.inOut' },
      onStart: () => { slides[current].classList.add('is-current'); mark(); },
      onComplete: () => { slides[from].classList.remove('is-current'); busy = false; },
    })
      .to(slides[from], { xPercent: -direction * 100 }, 0)
      .to(pictures[from], { xPercent: direction * 30 }, 0)
      .fromTo(slides[current], { xPercent: direction * 100 }, { xPercent: 0 }, 0)
      .fromTo(pictures[current], { xPercent: -direction * 30 }, { xPercent: 0 }, 0);
  }
  function go(index) {
    if (busy || index === current || index < 0 || index >= slides.length) return;
    const from = current;
    const direction = index > current ? 1 : -1;
    current = index;
    show(from, direction);
  }
  function step(direction) {
    if (busy) return;
    go((current + direction + slides.length) % slides.length);
  }

  // Keys, only while its thumbnails have the focus.
  const onKey = (event) => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
    else if (/^[1-9]$/.test(event.key) && Number(event.key) <= slides.length) { event.preventDefault(); go(Number(event.key) - 1); }
  };
  bar?.addEventListener('keydown', onKey);
  // Swipe.
  let startX = 0;
  const onStart = (event) => { startX = event.changedTouches[0].screenX; };
  const onEnd = (event) => {
    const dx = startX - event.changedTouches[0].screenX;
    if (Math.abs(dx) > 50) step(dx > 0 ? 1 : -1);
  };
  root.addEventListener('touchstart', onStart, { passive: true });
  root.addEventListener('touchend', onEnd, { passive: true });

  return () => {
    bar?.removeEventListener('keydown', onKey);
    root.removeEventListener('touchstart', onStart);
    root.removeEventListener('touchend', onEnd);
    thumbs.forEach((thumb) => thumb.remove());
  };
}

export function mount(main, { scroller = window, entered = Promise.resolve() } = {}) {
  const splits = [];
  const cleanups = [];

  const ctx = gsap.context(() => {
    // The picture under the intro: parallax, and settling to its size as it arrives.
    main.querySelectorAll('[data-parallax]').forEach((frame) => {
      const img = frame.querySelector('img');
      if (!img) return;
      gsap.to(img, {
        yPercent: 40,
        ease: 'none',
        scrollTrigger: { trigger: frame, scroller, start: 'top bottom', end: 'bottom top', scrub: true },
      });
      gsap.to(img, {
        scale: 1,
        duration: 2,
        ease: 'hop2',
        scrollTrigger: { trigger: frame, scroller, start: 'top 97%' },
      });
    });

    main.querySelectorAll('[data-slideshow]').forEach((root) => cleanups.push(createSlideshow(root)));

    // Pinned strips: the track is the travel plus a screen, the strip slides across through it.
    main.querySelectorAll('[data-strip]').forEach((track) => {
      const strip = track.querySelector('.ods__strip');
      if (!strip) return;
      const travel = () => Math.max(0, strip.scrollWidth - document.documentElement.clientWidth);
      const size = () => { track.style.height = `${window.innerHeight + travel()}px`; };
      size();
      gsap.to(strip, {
        x: () => -travel(),
        ease: 'none',
        scrollTrigger: {
          trigger: track,
          scroller,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 1,
          invalidateOnRefresh: true,
          onRefreshInit: size,
        },
      });
    });

    document.fonts.ready.then(() => ctx.add(() => {
      if (!main.isConnected) return;
      // The lead paragraph, line by line as it comes into view.
      main.querySelectorAll('[data-rise-lines]').forEach((element) => {
        const split = SplitText.create(element, { type: 'lines', mask: 'lines' });
        splits.push(split);
        gsap.from(split.lines, {
          opacity: 0,
          yPercent: 100,
          duration: 0.5,
          ease: 'sine.out',
          stagger: 0.1,
          scrollTrigger: { trigger: element, scroller, start: 'top 90%' },
        });
      });
    }));

    // The intro text, rising from below inside masks, once the page is shown.
    const reveal = (selector, type, options) => {
      const targets = main.querySelectorAll(selector);
      if (!targets.length) return;
      gsap.set(targets, { visibility: 'visible' });
      const split = SplitText.create(targets, { type, mask: type });
      splits.push(split);
      gsap.from(split[type], {
        y: '1.2em',
        autoAlpha: 0,
        duration: 0.6,
        ease: 'power2.out',
        ...options,
        onComplete: () => split.revert(),
      });
    };
    Promise.all([entered, document.fonts.ready]).then(() => ctx.add(() => {
      if (!main.isConnected) return;
      reveal('[data-chars]', 'chars', { stagger: 0.01, delay: ENTRANCE.chars });
      reveal('[data-lines]', 'lines', { stagger: 0.1, delay: ENTRANCE.lines });
    }));
  }, main);

  // The ending: the next project (2026-11-30, Jesse).
  const removeNext = mountNextProject(main, { scroller });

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
      removeNext();
      cleanups.forEach((cleanup) => cleanup());
      splits.forEach((split) => split.revert());
      ctx.revert();
      gsap.killTweensOf([...main.children]);
    },
  };
}
