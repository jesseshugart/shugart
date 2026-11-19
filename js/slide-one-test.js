/**
 * Entry for slide-one-test.html (FIELD-BRIEF.md)
 * Runs alongside main.js, which loads the setup and the hero; the statement module finds no
 * .statement on this page and does nothing. This sets up the carousel and the field, one
 * layer behind all four slides.
 *
 * Step one of the field brief: the field and its control panel, no keyframes yet, so the
 * carousel doesn't drive the field.
 */

import { init as initCarousel } from './modules/statement-carousel.js';
import { createField } from './modules/field.js';

const container = document.querySelector('.statement-carousel__field');
const field = container ? createField(container) : null;

initCarousel();

/* Local-only control panel (gitignored). Where the file doesn't exist, the failed import is
   ignored and the page has the field alone. */
if (field) import('./modules/field-panel.js').then(({ init }) => init(field), () => {});
