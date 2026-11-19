/**
 * Entry for slide-one-test.html (SLIDE-ONE-PROTOTYPE-BRIEF.md)
 * Runs alongside main.js, which loads the setup and the hero; the statement module finds no
 * .statement on this page and does nothing. This wires the carousel to slide one's plane.
 */

import { init as initCarousel } from './modules/statement-carousel.js';
import { createSlideOnePlane } from './modules/slide-one-plane.js';

const container = document.querySelector('.statement-carousel__visual[data-visual="plane"]');
const plane = container ? createSlideOnePlane(container) : null;

// The plane's calm plays when the scroll passes slide one's halfway mark, and plays back when
// it returns above it.
initCarousel({
  half: {
    0: (past) => plane?.setCalm(past),
  },
});
