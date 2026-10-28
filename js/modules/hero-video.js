/**
 * Hero video
 * Starts the looping background video once the preloader hands over.
 * No-ops when the video isn't on the page.
 */

import { whenPreloaded } from '../core/utils.js';

export function init() {
  const video = document.querySelector('#myVideo');
  if (!video) return;

  whenPreloaded().then(() => video.play().catch(() => {}));
}
