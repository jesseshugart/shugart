/**
 * Entry for slide-one-test.html (FIELD-BRIEF.md)
 * Runs alongside main.js, which loads the setup and the hero; the statement module finds no
 * .statement on this page and does nothing. This sets up the carousel and the field, one
 * layer behind all four slides, and the choreography that moves the field between its
 * keyframes as the carousel is scrolled (field-choreo.js).
 */

import { init as initCarousel, TRIGGER_AT } from './modules/statement-carousel.js';
import { createField } from './modules/field.js';
import { createChoreo } from './modules/field-choreo.js';

// The saved settings and keyframes (the panel's Save settings writes this file).
const saved = await fetch(new URL('./modules/field-settings.json', import.meta.url))
  .then((r) => (r.ok ? r.json() : {}), () => ({}));

const container = document.querySelector('.statement-carousel__field');
const field = container ? createField(container, saved.settings) : null;
const slides = document.querySelectorAll('.statement-carousel__slide').length;
const choreo = field ? createChoreo(field, { keyframes: saved.keyframes, slides, triggerAt: TRIGGER_AT }) : null;

const carousel = initCarousel({ onProgress: (value) => choreo?.update(value) });

/* Local-only control panel and timeline (gitignored). Where the file doesn't exist, the failed
   import is ignored and the page has the field and its keyframes alone. */
if (field) import('./modules/field-panel.js').then(({ init }) => init(field, choreo, carousel, saved), () => {});
