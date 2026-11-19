/**
 * Statement scenes: the imagery behind each statement line (placeholders)
 *
 * One scene per line, inside .statement__imagery. statement.js drives each scene through the
 * interface below; the stand-ins here only show the timing. When the artwork and the WebGL
 * backgrounds exist, they replace createScene() and keep the same interface.
 *
 *   setPresence(v)   0 to 1, scrubbed. The whole scene, background and illustration together;
 *                    the outgoing scene leaves with it while the next comes in. Placeholder: crossfade.
 *   setEntrance(v)   0 to 1, scrubbed. The illustration comes in over its settled background.
 *   setChanged(on)   true plays the illustration's before to after change at its own speed;
 *                    false plays it back. Calling it again with the same value does nothing.
 *   setOnScreen(on)  false pauses the scene's running animation (the section is off screen).
 *   showFinal()      reduced motion: fully shown, after state, no running animation.
 *   reset()          back to hidden, before state.
 *
 * Markup, per scene:
 *   <div class="statement__scene">
 *     <div class="statement__scene-bg"></div>
 *     <div class="statement__illustration"><span class="statement__shape"></span></div>
 *   </div>
 */

import { gsap } from '../core/setup.js';

const CHANGE_DURATION = 0.8; // seconds, ease 'settle'
const LOOP_DURATION = 24;    // seconds per turn of the placeholder's running animation

export function createScene(el) {
  const illustration = el.querySelector('.statement__illustration');
  const shape = el.querySelector('.statement__shape');
  const after = getComputedStyle(el).getPropertyValue('--scene-after').trim();

  // The illustration's running animation: on whenever it can be seen.
  const loop = gsap.to(shape, { rotation: 360, duration: LOOP_DURATION, ease: 'none', repeat: -1, paused: true });

  // Before to after, played rather than scrubbed.
  const change = gsap.timeline({ paused: true })
    .to(shape, { scale: 1.35, borderRadius: '50%', backgroundColor: after, duration: CHANGE_DURATION, ease: 'settle' });

  let presence = 0;
  let entrance = 0;
  let changed = false;
  let onScreen = true;

  const updateLoop = () => loop.paused(!(onScreen && presence > 0 && entrance > 0));

  return {
    setPresence(v) {
      presence = v;
      gsap.set(el, { autoAlpha: v });
      updateLoop();
    },
    setEntrance(v) {
      entrance = v;
      gsap.set(illustration, { autoAlpha: v });
      updateLoop();
    },
    setChanged(on) {
      if (on === changed) return;
      changed = on;
      if (on) change.play(); else change.reverse();
    },
    setOnScreen(on) {
      onScreen = on;
      updateLoop();
    },
    showFinal() {
      presence = entrance = 1;
      changed = true;
      gsap.set([el, illustration], { autoAlpha: 1 });
      change.progress(1).pause();
      loop.pause();
    },
    reset() {
      presence = entrance = 0;
      changed = false;
      gsap.set([el, illustration], { autoAlpha: 0 });
      change.progress(0).pause();
      loop.pause();
    },
  };
}
