/**
 * Custom scrollbar
 * The browser's own scrollbar is hidden (css/scrollbar.css), so the page never changes width
 * when it appears: before, lenis.stop() during the preloader hid it and lenis.start() brought it
 * back, which pushed the whole page about 15px left as the site came in. This draws a thin bar
 * of its own over the right edge instead, taking no space.
 *
 * The thumb follows Lenis's scroll (or the window's, under reduced motion, where there is no
 * Lenis), sized to the share of the page on screen. It fades in while the page scrolls and out
 * IDLE_HIDE seconds after it stops, stays while the pointer is over the track or dragging, and is
 * hidden while scrolling is stopped (the preloader, a locked page) or the page doesn't scroll.
 * Dragging the thumb scrolls with it; clicking the track glides there.
 * Wheel, keyboard and touch scrolling are the browser's own and untouched.
 * It follows whichever scroller is in use (core/setup.js activeScroller): the page, or the layer a
 * case study scrolls in while it is open over the index (core/router.js).
 *
 * No-ops if it has already been made.
 */

import { gsap, activeScroller } from '../core/setup.js';

const MIN_THUMB = 40; // px: the thumb never gets shorter than this on a long page
const IDLE_HIDE = 1; // seconds after the last scroll before the bar fades out

export function init() {
  if (document.querySelector('.scrollbar')) return;

  const bar = document.createElement('div');
  bar.className = 'scrollbar';
  bar.setAttribute('aria-hidden', 'true'); // a visual aid: scrolling itself stays native
  bar.setAttribute('data-cursor', 'hidden'); // the cursor circle steps aside over it
  bar.setAttribute('data-hero-ignore', ''); // the hero's head and glitch drives ignore the pointer here
  bar.innerHTML = '<div class="scrollbar__thumb"></div>';
  document.body.appendChild(bar);
  const thumb = bar.querySelector('.scrollbar__thumb');

  const root = document.documentElement;
  const onWindow = () => activeScroller.element === window;
  const position = () => {
    const { lenis, element } = activeScroller;
    if (lenis) return lenis.scroll;
    return onWindow() ? window.scrollY : element.scrollTop;
  };
  const limit = () => {
    const { lenis, element } = activeScroller;
    if (lenis) return lenis.limit;
    return onWindow() ? Math.max(0, root.scrollHeight - window.innerHeight) : Math.max(0, element.scrollHeight - element.clientHeight);
  };
  const stopped = () => Boolean(activeScroller.lenis?.isStopped);
  const scrollTo = (y, immediate) => {
    const { lenis, element } = activeScroller;
    if (lenis) lenis.scrollTo(y, { immediate, force: true });
    else (onWindow() ? window : element).scrollTo({ top: y, behavior: immediate ? 'auto' : 'smooth' });
  };

  let thumbHeight = MIN_THUMB;
  const layout = () => {
    const track = bar.clientHeight;
    const max = limit();
    thumbHeight = max > 0 ? Math.max(MIN_THUMB, (track * track) / (track + max)) : track;
    thumb.style.height = `${thumbHeight}px`;
    const progress = max > 0 ? Math.min(Math.max(position() / max, 0), 1) : 0;
    thumb.style.transform = `translateY(${progress * (track - thumbHeight)}px)`;
    bar.classList.toggle('is-off', max <= 0 || stopped());
  };

  // Shown while scrolling, then faded out once it has been still for IDLE_HIDE seconds.
  const hide = gsap.delayedCall(IDLE_HIDE, () => bar.classList.remove('is-active')).pause();
  const wake = () => {
    bar.classList.add('is-active');
    hide.restart(true);
  };

  const onScroll = () => {
    layout();
    wake();
  };
  // Listens to the scroller in use, and moves to the new one when it changes.
  const sizes = new ResizeObserver(layout);
  let unlisten = () => {};
  const listen = () => {
    unlisten();
    const { lenis, element } = activeScroller;
    const target = onWindow() ? window : element;
    if (lenis) unlisten = lenis.on('scroll', onScroll);
    else {
      target.addEventListener('scroll', onScroll, { passive: true });
      unlisten = () => target.removeEventListener('scroll', onScroll);
    }
    // The page's height changes as pins, images and fonts settle; the window's on resize.
    sizes.disconnect();
    sizes.observe(onWindow() ? document.body : element.firstElementChild || element);
    layout();
  };
  listen();
  document.addEventListener('site:scroller', listen);
  window.addEventListener('resize', layout);

  // Lenis says nothing when it stops or starts, so watch for it.
  let wasStopped = stopped();
  gsap.ticker.add(() => {
    const now = stopped();
    if (now !== wasStopped) {
      wasStopped = now;
      layout();
    }
  });

  // Dragging the thumb: the page follows the pointer, keeping the grab point under it.
  let grab = null;
  thumb.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    grab = { y: event.clientY, scroll: position() };
    thumb.setPointerCapture(event.pointerId);
    bar.classList.add('is-dragging');
  });
  thumb.addEventListener('pointermove', (event) => {
    if (!grab) return;
    const travel = bar.clientHeight - thumbHeight;
    if (travel <= 0) return;
    scrollTo(grab.scroll + ((event.clientY - grab.y) / travel) * limit(), true);
  });
  const release = () => {
    grab = null;
    bar.classList.remove('is-dragging');
    wake();
  };
  thumb.addEventListener('pointerup', release);
  thumb.addEventListener('pointercancel', release);

  // Clicking the track: the thumb's centre glides to the click.
  bar.addEventListener('pointerdown', (event) => {
    if (event.target !== bar || event.button !== 0) return;
    const box = bar.getBoundingClientRect();
    const travel = box.height - thumbHeight;
    if (travel <= 0) return;
    const share = Math.min(Math.max((event.clientY - box.top - thumbHeight / 2) / travel, 0), 1);
    scrollTo(share * limit(), false);
  });

  layout();
}
