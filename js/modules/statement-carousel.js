/**
 * Statement carousel (prototype, slide-one-test.html)
 *
 * A full-screen carousel pinned while scrolling: one stretch of scroll per slide, a
 * segmented progress bar per slide, and a clip-path wipe when the scroll crosses into the
 * next slide. Rebuilt from the behaviour of Arc's Wide Display Scroll Carousel
 * (eagency-scroll-carousel): its 3 viewport heights per slide (15 for 5) and its 1 s
 * power4.inOut wipe. Its images, parallax, marquee titles, tags and nav are left out.
 *
 * Each bar shows where the visitor is in its slide's stretch. A slide's animation doesn't
 * follow the scroll: it is triggered at the stretch's halfway mark, played forward when the
 * scroll crosses it going down and backward when it crosses it going up. A slide's content
 * subscribes through the `half` option (called with true past the mark, false before it);
 * `progress` (0 to 1 through the stretch) is there too, for anything that does need it.
 * Nothing in a slide has its own ScrollTrigger.
 *
 *   init({ half: { 0: (past) => scene.setCalm(past) } })
 *
 * Markup:
 *   <section class="statement-carousel">
 *     <div class="statement-carousel__slide">…</div>   (one per slide, in order)
 *     <div class="statement-carousel__progress"></div> (bars are added here)
 */

import { gsap, ScrollTrigger, MOTION } from '../core/setup.js';

export const TRIGGER_AT = 0.5;       // share of a slide's stretch where its animation plays (back: reverses)
/* The pace (2026-11-30, Jesse: controls to speed up the slides; the Field panel's "The carousel
   (pace)" group, saved with the field's settings as carouselSlide, carouselWipe, carouselWipeEase):
     slide  viewport heights of scrolling per slide (Arc: pinLength 15 over 5 slides, so 3)
     wipe   seconds a slide change takes (Arc: duration 1)
     ease   its ease
   Everything placed in the carousel (the field's keyframes, the statement text's fill) goes by
   each slide's progress, so it keeps in step at any pace. */
export const PACE_DEFAULTS = { slide: 3, wipe: 1, ease: 'power4.inOut' };

const SHOWN = 'inset(0% 0% 0% 0%)';
const BELOW = 'inset(100% 0% 0% 0%)';  // collapsed onto the bottom edge
const ABOVE = 'inset(0% 0% 100% 0%)';  // collapsed onto the top edge

// onState({ started, index, past }) is called whenever any part changes: whether the carousel
// has pinned, which slide is on, and whether the scroll is past that slide's halfway mark.
// onProgress(value) is called on every scroll update with the whole carousel's progress, 0 to 1,
// and before the pin with -1 to 0 over the last screen of scroll as the carousel comes into view
// (the field's keyframes, which can sit anywhere in a slide or in that intro, use it).
// `lengths(i)` (optional) gives a slide its own stretch of scroll, in screen heights, instead of the
// pace's (2026-12-02: the project strip's slide is as long as the strip's travel). Progress still
// counts each slide as an equal share (the field's keyframes and the statement's fill go by it);
// only the scroll it takes changes. `scrollFor(pos)` and `posFor(y)` convert between slide units
// (0 to the slide count) and the page's scroll.
export function init({ progress = {}, half = {}, onState, onProgress, pace: startPace = {}, lengths = null } = {}) {
  const pace = { ...PACE_DEFAULTS };
  const setPace = (values = {}) => {
    const slide = Number(values.slide);
    const wipe = Number(values.wipe);
    if (Number.isFinite(slide) && slide > 0) pace.slide = slide;
    if (Number.isFinite(wipe) && wipe >= 0) pace.wipe = wipe;
    if (typeof values.ease === 'string' && values.ease) pace.ease = values.ease;
  };
  setPace(startPace);
  const section = document.querySelector('.statement-carousel');
  if (!section) return;

  const slides = [...section.querySelectorAll('.statement-carousel__slide')];
  const track = section.querySelector('.statement-carousel__progress');
  if (!slides.length || !track) return;

  const bars = slides.map(() => {
    const bar = document.createElement('div');
    bar.className = 'statement-carousel__bar';
    track.append(bar);
    return bar;
  });

  const total = slides.length;
  let active = 0;
  // Each slide's stretch, in screen heights, and where each starts (cumulative).
  const lengthOf = (i) => {
    const own = Number(lengths?.(i));
    return Number.isFinite(own) && own > 0 ? own : pace.slide;
  };
  const stretches = () => {
    const list = slides.map((_, i) => lengthOf(i));
    const starts = [];
    list.reduce((sum, len, i) => { starts[i] = sum; return sum + len; }, 0);
    return { list, starts, sum: list.reduce((a, b) => a + b, 0) };
  };
  let measured = stretches();
  // The pin's raw progress (0 to 1 over its scroll) to slide units / total (each slide an equal share).
  function toValue(raw) {
    const at = raw * measured.sum;
    for (let i = 0; i < total; i++) {
      const start = measured.starts[i];
      const len = measured.list[i];
      if (at < start + len || i === total - 1) return gsap.utils.clamp(0, 1, (i + gsap.utils.clamp(0, 1, (at - start) / len)) / total);
    }
    return 1;
  }
  const past = slides.map(() => false); // per slide: is the scroll past its halfway mark?

  // Hands each slide its own progress (its bar, and its subscriber if any), and tells a slide's
  // `half` subscriber only when the scroll crosses its halfway mark, in either direction.
  function report(value) {
    bars.forEach((bar, i) => {
      const p = gsap.utils.clamp(0, 1, value * total - i);
      bar.style.setProperty('--progress', p);
      progress[i]?.(p);
      const isPast = p >= TRIGGER_AT;
      if (isPast !== past[i]) {
        past[i] = isPast;
        half[i]?.(isPast);
      }
    });
  }

  let pin = null; // the pinning ScrollTrigger, while it exists
  let intro = null; // the intro's ScrollTrigger (the screen before the pin)
  // One progress for onProgress, from wherever the page is: the pin's 0 to 1 once it has
  // started, else -1 to 0 through the intro.
  let emitted = null;
  function emit() {
    if (!onProgress || !pin) return;
    const value = pin.progress > 0
      ? toValue(pin.progress)
      : gsap.utils.clamp(0, 1, (window.scrollY - (pin.start - window.innerHeight)) / window.innerHeight) - 1;
    if (value === emitted) return;
    emitted = value;
    onProgress(value);
  }
  let told = '';
  function tellState(value) {
    if (!onState) return;
    const index = Math.min(total - 1, Math.floor(value * total));
    const state = { started: value > 0, index, past: gsap.utils.clamp(0, 1, value * total - index) >= TRIGGER_AT };
    const key = `${state.started}|${state.index}|${state.past}`;
    if (key === told) return;
    told = key;
    onState(state);
  }

  // `carousel:progress` on document (2026-12-07, Jesse: the cursor shows the slide's progress and
  // number in place of the bars): { on (pinned), index, total, progress (0 to 1 within the slide) }.
  let announced = '';
  function announce(on, value) {
    const index = Math.min(total - 1, Math.floor(value * total));
    const within = gsap.utils.clamp(0, 1, value * total - index);
    const key = `${on}|${index}|${within.toFixed(4)}`;
    if (key === announced) return;
    announced = key;
    document.dispatchEvent(new CustomEvent('carousel:progress', { detail: { on, index, total, progress: within } }));
  }

  // The next slide wipes up from the bottom over the current one, which wipes away upwards;
  // going back, the reverse. A new change mid-wipe takes over from wherever the wipe is.
  function show(index) {
    if (index === active) return;
    const forward = index > active;
    const from = slides[active];
    const to = slides[index];

    gsap.killTweensOf(slides);
    slides.forEach((slide) => {
      if (slide !== from && slide !== to) gsap.set(slide, { clipPath: BELOW, zIndex: 0 });
    });
    gsap.set(from, { zIndex: 1 });
    gsap.set(to, { zIndex: 2 });

    gsap.fromTo(to, { clipPath: forward ? BELOW : ABOVE }, { clipPath: SHOWN, duration: pace.wipe, ease: pace.ease });
    gsap.to(from, { clipPath: forward ? ABOVE : BELOW, duration: pace.wipe, ease: pace.ease });
    active = index;
  }

  const mm = gsap.matchMedia();

  mm.add(MOTION.allow, () => {
    active = 0;
    slides.forEach((slide, i) => gsap.set(slide, { clipPath: i === 0 ? SHOWN : BELOW, zIndex: i === 0 ? 1 : 0 }));

    pin = ScrollTrigger.create({
      trigger: section,
      start: 'top top',
      end: () => {
        measured = stretches();
        return `+=${window.innerHeight * measured.sum}`;
      },
      pin: true,
      invalidateOnRefresh: true,
      onUpdate: (self) => {
        const value = toValue(self.progress);
        report(value);
        show(Math.min(total - 1, Math.floor(value * total)));
        tellState(value);
        emit();
        announce(self.isActive, value);
      },
      onToggle: (self) => announce(self.isActive, toValue(self.progress)),
    });
    // The intro: the screen of scroll before the pin, as the carousel scrolls up into view.
    intro = ScrollTrigger.create({
      start: () => pin.start - window.innerHeight,
      end: () => pin.start,
      invalidateOnRefresh: true,
      // Measured after the pin (2026-12-01): ScrollTrigger refreshes in order of start, and this
      // one starts first, so after a resize it read the pin's old start.
      refreshPriority: -1,
      onUpdate: emit,
    });
    report(0);
    tellState(0);
    emit();

    return () => {
      gsap.killTweensOf(slides);
      intro?.kill();
      announce(false, 0);
      pin = null;
      intro = null;
    };
  });

  // Reduced motion: no pin and no wipes; the slides stack as plain screens, each complete.
  mm.add(MOTION.reduce, () => {
    section.classList.add('is-static');
    bars.forEach((bar) => bar.style.setProperty('--progress', 1));
    slides.forEach((slide, i) => {
      progress[i]?.(1);
      half[i]?.(true);
    });
    onState?.({ started: true, index: total - 1, past: true });
    onProgress?.(1);
    return () => section.classList.remove('is-static');
  });

  return {
    slides: total,
    triggerAt: TRIGGER_AT,
    // The page scroll where the pin starts and ends (null while there's no pin), for tools such as
    // the field panel's timeline.
    range: () => (pin ? { start: pin.start, end: pin.end } : null),
    // Slide units (0 to the slide count, fractions within a slide) to the page's scroll, and back.
    scrollFor(pos) {
      if (!pin) return null;
      const i = Math.min(total - 1, Math.max(0, Math.floor(pos)));
      const within = gsap.utils.clamp(0, 1, pos - i);
      return pin.start + (measured.starts[i] + within * measured.list[i]) * window.innerHeight;
    },
    posFor(y) {
      if (!pin) return null;
      return toValue(gsap.utils.clamp(0, 1, (y - pin.start) / Math.max(1, pin.end - pin.start))) * total;
    },
    // The pace (see PACE_DEFAULTS): a new scroll length re-measures the page, so the pin and
    // everything after it move.
    get pace() { return { ...pace }; },
    setPace(values) {
      const before = pace.slide;
      setPace(values);
      if (pace.slide !== before && pin) ScrollTrigger.refresh();
    },
  };
}
