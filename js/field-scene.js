/**
 * The field carousel (FIELD-BRIEF.md), on index.html after the statement and on slide-one-test.html.
 * Runs alongside main.js, which loads the setup and the hero. This sets up the carousel and the
 * field, one layer behind all four slides, and the choreography
 * that moves the field between its keyframes as the carousel is scrolled (field-choreo.js).
 * Does nothing where the page has no .statement-carousel. On index, the project gallery follows the
 * carousel (2026-12-02, in place of the project menu, which was its fifth slide; slide-one-test.html
 * still has the menu).
 */

import { init as initCarousel, TRIGGER_AT } from './modules/statement-carousel.js';
import { createField } from './modules/field.js';
import { createChoreo } from './modules/field-choreo.js';
import { init as initProjectMenu } from './modules/project-menu.js';
import { createCarouselStatement } from './modules/carousel-statement.js';
import { createMenuTransition } from './modules/menu-transition.js';
import { createMenuToPage } from './modules/menu-to-page.js';
import { createMenuWipe } from './modules/menu-wipe.js';
import { init as initGallery } from './modules/project-gallery.js';
import './modules/page-exit-timeline.js'; // the Portfolio transition on the effects timeline
import { gsap, ScrollTrigger } from './core/setup.js';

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

// The project menu is the carousel's last slide: its titles unfold when the carousel arrives
// there and fold back when it leaves, and the field's lines fade out while it shows.
const menu = initProjectMenu();
// The hovered project's background is redrawn by the field (the Image contours pattern, where a
// keyframe has it in); leaving the list clears it.
document.addEventListener('project-menu:hover', ({ detail }) => field?.setImage(detail.bg));
// Clicking a project: the menu goes out, its black fades to the case study's background, then the
// case study's entrance plays (menu-to-page.js; core/router.js).
createMenuToPage({ menu });
// The earlier click-through (the glyphs resolving into the picture, the title flying to the
// heading), switched off (2026-11-29, Jesse): kept in case any of it is wanted later.
const MENU_TRANSITION = false;
if (MENU_TRANSITION) createMenuTransition({ field, menu });
const section = document.querySelector('.statement-carousel');
// The statement's text over the first four slides (index.html; the test page keeps its own lines).
const statement = createCarouselStatement();
const carousel = initCarousel({
  // The pace, from the saved field settings (the Field panel tunes it).
  pace: field ? { slide: field.state.carouselSlide, wipe: field.state.carouselWipe, ease: field.state.carouselWipeEase } : {},
  progress: statement?.progress ?? {},
  onProgress: (value) => choreo?.update(value),
  onState: (state) => {
    statement?.state(state);
    const { started, index } = state;
    // The menu slide, where a page still has one (slide-one-test.html).
    const onMenu = Boolean(menu) && started && index === slides - 1;
    section?.classList.toggle('is-menu', onMenu);
    menu?.show(onMenu);
    field?.hideLines(onMenu); // no lines behind the project menu (Jesse); the glyphs can still show
  },
});
// The menu's scrim follows its settings (saved with the field's; the Field panel tunes them), set
// inline on the element whenever one changes.
if (field) {
  let scrimKey = '';
  gsap.ticker.add(() => {
    const scrim = document.querySelector('.project-menu__scrim');
    const s = field.state;
    const key = scrim && [s.scrimOn, s.scrimColor, s.scrimAngle, s.scrimAlpha1, s.scrimAlpha2, s.scrimMidAt, s.scrimEndAt, s.scrimFade].join('|');
    if (!scrim || key === scrimKey) return;
    scrimKey = key;
    const hex = String(s.scrimColor || '#0b0b0b').replace('#', '');
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0).join(', ');
    const end = Number(s.scrimEndAt);
    const mid = Math.min(Number(s.scrimMidAt), end);
    scrim.style.background = `linear-gradient(${Number(s.scrimAngle)}deg, rgba(${rgb}, ${s.scrimAlpha1}) 0%, rgba(${rgb}, ${s.scrimAlpha2}) ${mid}%, rgba(${rgb}, 0) ${end}%)`;
    scrim.style.transitionDuration = `${Math.max(0, Number(s.scrimFade) || 0)}s`;
    scrim.style.display = s.scrimOn === false ? 'none' : '';
  });
}

// Measured again with everything in place: the carousel is created after its settings load, and on
// index it sits in the statement section, which hero-video.js lifts with a transform during the
// hold; a refresh measures with the lift off, so the pin starts at its layout place.
if (section) ScrollTrigger.refresh();

// The project gallery, after the carousel (index).
const gallery = document.querySelector('[data-project-gallery]');
initGallery(gallery);

// The header's Portfolio: the screen fades to black and the page moves to the gallery (or the menu
// where a page still has one; menu-wipe.js; a case study over the index closes as usual).
if (section && document.querySelector('.statement')) createMenuWipe({ carousel, section, menu, gallery });

/* Local-only control panel and timeline (gitignored). Where the file doesn't exist, the failed
   import is ignored and the page has the field and its keyframes alone. */
if (field) import('./modules/field-panel.js').then(({ init }) => init(field, choreo, carousel, saved), () => {});
