/**
 * The field carousel (FIELD-BRIEF.md), on index.html after the statement and on slide-one-test.html.
 * Runs alongside main.js, which loads the setup and the hero. This sets up the carousel and the
 * field, one layer behind all four slides, and the choreography
 * that moves the field between its keyframes as the carousel is scrolled (field-choreo.js).
 * Does nothing where the page has no .statement-carousel. On index, the project gallery follows the
 * carousel (2026-12-02, in place of the project menu, which was its fifth slide; retired the same
 * day).
 */

import { init as initCarousel, TRIGGER_AT } from './modules/statement-carousel.js';
import { createField } from './modules/field.js';
import { createChoreo } from './modules/field-choreo.js';
import { createCarouselStatement } from './modules/carousel-statement.js';
import { createPageFade } from './modules/page-fade.js';
import { createMenuWipe } from './modules/menu-wipe.js';
import { init as initGallery } from './modules/project-gallery.js';
import './modules/page-exit-timeline.js'; // the Portfolio transition on the effects timeline
import { ScrollTrigger } from './core/setup.js';

// The saved settings and keyframes (the panel's Save settings writes this file).
const saved = await fetch(new URL('./modules/field-settings.json', import.meta.url))
  .then((r) => (r.ok ? r.json() : {}), () => ({}));

const container = document.querySelector('.statement-carousel__field');
const field = container ? createField(container, saved.settings) : null;
field?.loadPictures(saved.pictures); // glyph settings per project picture
// Projects with a video background (data-video; data-bg stays its poster and its key).
document.querySelectorAll('[data-video][data-bg]').forEach((el) => field?.setVideo(el.dataset.bg, el.dataset.video));
const slides = document.querySelectorAll('.statement-carousel__slide').length;
const choreo = field ? createChoreo(field, { keyframes: saved.keyframes, slides, triggerAt: TRIGGER_AT }) : null;

// The header's "2026 resume" (and the gallery's projects under reduced motion) fade in over the
// index and back (page-fade.js; core/router.js).
createPageFade();
const section = document.querySelector('.statement-carousel');
// The statement's text over the first four slides (index.html; the test page keeps its own lines).
const statement = createCarouselStatement();

// The project gallery: a section of its own after the carousel (on index since 2026-12-04), or a
// horizontal strip in a slide of it (data-layout="strip", the 2026-12-02 experiment). Its click opens the case study (core/router.js
// runs on index).
const gallery = document.querySelector('[data-project-gallery]');
const galleryApi = initGallery(gallery, { click: true });
const allSlides = [...document.querySelectorAll('.statement-carousel__slide')];
const stripSlide = gallery?.dataset.layout === 'strip' ? allSlides.findIndex((slide) => slide.contains(gallery)) : -1;

const carousel = initCarousel({
  // The pace, from the saved field settings (the Field panel tunes it).
  pace: field ? { slide: field.state.carouselSlide, wipe: field.state.carouselWipe, ease: field.state.carouselWipeEase } : {},
  progress: {
    ...(statement?.progress ?? {}),
    ...(stripSlide >= 0 ? { [stripSlide]: (p) => galleryApi?.setStrip(p) } : {}),
  },
  onProgress: (value) => choreo?.update(value),
  // The strip's slide is as long as its travel: one pixel of scroll moves it one pixel sideways.
  lengths: (i) => (i === stripSlide ? galleryApi?.stripScreens?.() : null),
  onState: (state) => {
    statement?.state(state);
    if (section) section.dataset.slide = state.started ? String(state.index) : '';
    if (stripSlide >= 0) galleryApi?.setActive(state.started && state.index === stripSlide);
  },
});
// Measured again with everything in place: the carousel is created after its settings load, and on
// index it sits in the statement section, which hero-video.js lifts with a transform during the
// hold; a refresh measures with the lift off, so the pin starts at its layout place.
if (section) ScrollTrigger.refresh();

// The header's Portfolio: the screen fades to black and the page moves to the gallery (menu-wipe.js;
// a case study over the index closes as usual).
// In the strip, it lands at the start of the gallery's slide, just past its wipe (a quarter of a
// screen of scroll in, before the strip starts moving).
const stripStart = () => {
  const y = carousel?.scrollFor?.(stripSlide);
  return y == null ? null : y + window.innerHeight * 0.25;
};
if (gallery) createMenuWipe(stripSlide >= 0 ? { gallery, target: stripStart, inside: () => section.dataset.slide === String(stripSlide) } : { gallery });

/* Local-only control panel and timeline (gitignored). Where the file doesn't exist, the failed
   import is ignored and the page has the field and its keyframes alone. */
if (field) import('./modules/field-panel.js').then(({ init }) => init(field, choreo, carousel, saved), () => {});
