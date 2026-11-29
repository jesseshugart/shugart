/**
 * The field carousel (FIELD-BRIEF.md), on index.html after the statement and on slide-one-test.html.
 * Runs alongside main.js, which loads the setup and the hero. This sets up the carousel and the
 * field, one layer behind all five slides (the fifth is the project menu), and the choreography
 * that moves the field between its keyframes as the carousel is scrolled (field-choreo.js).
 * Does nothing where the page has no .statement-carousel.
 */

import { init as initCarousel, TRIGGER_AT } from './modules/statement-carousel.js';
import { createField } from './modules/field.js';
import { createChoreo } from './modules/field-choreo.js';
import { init as initProjectMenu } from './modules/project-menu.js';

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
const section = document.querySelector('.statement-carousel');
const carousel = initCarousel({
  onProgress: (value) => choreo?.update(value),
  onState: ({ started, index }) => {
    const onMenu = started && index === slides - 1;
    section?.classList.toggle('is-menu', onMenu);
    menu?.show(onMenu);
    field?.hideLines(onMenu); // no lines behind the project menu (Jesse); the glyphs can still show
  },
});

/* Local-only control panel and timeline (gitignored). Where the file doesn't exist, the failed
   import is ignored and the page has the field and its keyframes alone. */
if (field) import('./modules/field-panel.js').then(({ init }) => init(field, choreo, carousel, saved), () => {});
