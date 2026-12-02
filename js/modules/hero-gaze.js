/**
 * Hero gaze
 * Decides where the subject looks, and hands hero-video.js a target time to follow.
 *
 * Two things can steer, and the cursor wins. `cursorGazeOn` (off by default, VISOR-BRIEF.md:
 * she never follows the cursor with her gaze) switches the cursor out, so the idle drift always
 * leads; the poses beyond `idleMax` are then only reached by the scroll indicator hover:
 *  - Idle drift ("consciousness random"): from the moment the awaken segment ends, the
 *    subject keeps glancing around at random: sometimes at a pose (with a few frames of
 *    random offset), sometimes at a free time in between. The look picker (see
 *    core/look-picker.js) keeps it from bobbing back and forth or repeating patterns. It
 *    runs the whole time, cursor or not (and on touch screens, which have no cursor), in
 *    a slower, softer glide. It never looks past the `idleMax` frame; only the cursor
 *    can reach beyond it.
 *  - Cursor: while the mouse is moving, the subject follows it. Each pose is a frame
 *    pinned to a point on the video (x, y as a percentage of the visible video area), and
 *    the cursor is blended toward whichever points are nearest. Once the mouse has been
 *    still for `idleAfter` seconds, or leaves the window, steering returns to the idle
 *    drift, which never stopped, so the subject glides on to whatever it is looking at.
 *    The cursor is ignored until following begins: during the awaken scene it has no
 *    effect, and it takes no part in the handover to the idle drift.
 *
 * Nothing assumes the poses lie on a line: drag them anywhere. `sharpness` sets how
 * strongly the nearest pose wins: high snaps to it, low blends between poses.
 *
 * Does nothing under prefers-reduced-motion, or when the video isn't on the page.
 *
 * `params` holds the live values; call `update()` after changing them.
 */

import { gsap, MOTION } from '../core/setup.js';
import { chooseLook } from '../core/look-picker.js';
import { site, onSitePause } from '../core/site.js';
import { FPS, parseTimecode, setGazeTarget } from './hero-video.js';

/* Pose order, as shown in the tuning panel. Each pose `id` has params `id` (frame number),
   `idX` and `idY` (position, % of the visible video area), `idOn` (false switches the
   pose off: the cursor blend and the idle drift both ignore it), and `idClean` (the glitch
   effects to keep off this pose, comma-separated names from EFFECTS in hero-glitch.js such as
   'tear, rgb'; hero-glitch.js fades them out as the playhead nears the pose's frame, whether
   or not the pose is on). The panel can add,
   duplicate, rename and delete poses; its Save rewrites this list and the pose lines. */
export const POSES = [
  { id: 'down', label: 'Down_angle' },
  { id: 'pose7', label: 'Down copy' },
  { id: 'straight', label: 'Straight' },
  { id: 'up', label: 'Up' },
  { id: 'angle', label: 'Left angle' },
  { id: 'turn', label: 'Left' },
  { id: 'pose6', label: 'DOWN' },
];

export const params = {
  cursorGazeOn: true, // false: the cursor never steers her gaze and the idle drift always leads (the follow code and pose positions are kept)
  cursorInVideo: true, // the cursor only steers her while it is over the video's box (2026-11-30, Jesse); outside it, as if it had left
  sharpness: 2, // 1 blends broadly between poses; higher snaps to the nearest one
  idleAfter: 1.5, // seconds the mouse must be still before the idle drift takes the lead back
  dwellMin: 1.9, // idle: shortest time the subject holds a look before choosing the next
  dwellMax: 5.1, // idle: longest
  wander: 4, // idle: frames of random offset around each pose, so no look repeats exactly
  idleMax: 210, // idle: the latest frame it may look at; poses past it are skipped
  poseBias: 0.6, // idle: chance a look is one of the poses; otherwise a free time within the range
  minTravel: 0.9, // idle: the smallest move between looks, in seconds of video
  down: 46, downX: 13.5, downY: 87.8, downOn: true, downClean: '',
  pose7: 42, pose7X: 27.6, pose7Y: 91.5, pose7On: false, pose7Clean: '',
  straight: 73, straightX: 7.2, straightY: 41.4, straightOn: true, straightClean: '',
  up: 128, upX: 9, upY: 12, upOn: true, upClean: '',
  angle: 260, angleX: 82.5, angleY: 99.7, angleOn: true, angleClean: '',
  turn: 264, turnX: 83, turnY: 10.8, turnOn: true, turnClean: '',
  pose6: 278, pose6X: 50, pose6Y: 96.4, pose6On: true, pose6Clean: '',
};

/* Live readout for the tuning panel: cursor in window pixels, who is steering ('cursor',
   'idle', or 'none' while the video isn't following: awakening, or held by the menu), and
   the target in seconds. */
export const state = { x: null, y: null, mode: 'none', target: null };

/* A pose counts unless it has been switched off. */
const isOn = (id) => params[`${id}On`] !== false;

/* Inverse-distance blend of the pose times: a pose's pull falls off with distance, to the
   power `sharpness`. Distances are in pixels so the blend isn't stretched by the window shape. */
function targetFor(xPct, yPct, rect) {
  let total = 0;
  let weighted = 0;

  POSES.forEach(({ id }) => {
    const time = parseTimecode(params[id]);
    if (time === null || !isOn(id)) return;

    const dx = ((xPct - params[`${id}X`]) * rect.width) / 100;
    const dy = ((yPct - params[`${id}Y`]) * rect.height) / 100;
    const weight = 1 / Math.pow(Math.max(Math.hypot(dx, dy), 1), params.sharpness);

    total += weight;
    weighted += weight * time;
  });

  return total ? weighted / total : null;
}

let refresh = () => {};

/* Recomputes the cursor's target from its last position (after `params` change). */
export function update() {
  refresh();
}

export function init() {
  const video = document.querySelector('#myVideo');
  if (!video) return;

  const mm = gsap.matchMedia();

  mm.add(MOTION.allow, () => {
    let cursorTarget = null; // from the cursor's position; null until the mouse has moved
    let following = false; // the playhead is free to chase targets (not awakening, not held by the menu)
    let cursorActive = false; // the mouse moved recently and is inside the window
    let idleTarget = null; // the idle drift's current look
    let idleCall = null; // delayed call: choose the next look
    let quietCall = null; // delayed call: the mouse has been still long enough
    const history = []; // the last few idle looks, oldest first, for the look picker

    // The cursor wins while it is active (and cursor gaze is on); otherwise the idle drift steers.
    const steer = () => {
      if (params.cursorGazeOn && cursorActive && cursorTarget !== null) {
        state.mode = 'cursor';
        state.target = cursorTarget;
        setGazeTarget(cursorTarget, false);
      } else if (idleTarget !== null) {
        state.mode = 'idle';
        state.target = idleTarget;
        setGazeTarget(idleTarget, true);
      }
    };

    // Choose the next look with the look picker, which keeps the head from settling into
    // back-and-forth patterns, then hold it for a while. Nothing past `idleMax` is ever
    // chosen: poses beyond it are skipped and free looks stay under it. (The cursor is not
    // limited by it.)
    const lookSomewhere = () => {
      const cap = parseTimecode(params.idleMax) ?? Infinity;
      const allPoses = POSES.filter(({ id }) => isOn(id))
        .map(({ id }) => parseTimecode(params[id]))
        .filter((time) => time !== null);
      const poseTimes = allPoses.filter((time) => time <= cap);
      const high = Math.min(cap, Math.max(...allPoses, 0));
      const low = poseTimes.length ? Math.min(...poseTimes) : 0;

      // With a single pose on there is no range to roam, only that pose to hold.
      if (high > low || poseTimes.length) {
        idleTarget = chooseLook(history, {
          poseTimes,
          low,
          high: Math.max(high, low),
          wander: params.wander / FPS,
          poseBias: params.poseBias,
          minTravel: params.minTravel,
        }, gsap.utils.random);
        history.push(idleTarget);
        if (history.length > 3) history.shift();
        steer();
      }
      idleCall = gsap.delayedCall(gsap.utils.random(params.dwellMin, params.dwellMax), lookSomewhere);
    };

    // The video's box on screen (the hero, which scrolls and parallaxes with the page).
    const area = document.querySelector('.landing-container');
    const overVideo = () => {
      if (params.cursorInVideo === false || state.x === null) return true;
      const box = (area || video).getBoundingClientRect();
      return state.x >= box.left && state.x <= box.right && state.y >= box.top && state.y <= box.bottom;
    };
    // The cursor lets go of her (the idle drift leads) without forgetting where it is.
    const release = () => {
      cursorTarget = null;
      cursorActive = false;
      if (quietCall) quietCall.kill();
      steer();
    };

    refresh = () => {
      if (state.x === null) return;
      // A scroll can carry the video out from under a still pointer.
      if (!overVideo()) {
        if (cursorActive || cursorTarget !== null) release();
        return;
      }

      const rect = video.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const clamp = (n) => Math.min(Math.max(n, 0), 100);
      const xPct = clamp(((state.x - rect.left) / rect.width) * 100);
      const yPct = clamp(((state.y - rect.top) / rect.height) * 100);

      cursorTarget = targetFor(xPct, yPct, rect);
      steer();
    };

    // The scroll indicator hover has the same "mouse still" rule as the pose nodes: once the
    // head has reached the hover frame, a mouse that stays still for `idleAfter` seconds
    // lets go (hero-video.js ends the hover and following resumes), so the video never sits
    // frozen under a motionless mouse. Any movement starts that wait over.
    let hoverActive = false;
    let hoverArrived = false;
    let hoverStillCall = null;

    const armHoverStill = () => {
      if (hoverStillCall) hoverStillCall.kill();
      hoverStillCall = gsap.delayedCall(params.idleAfter, () => {
        document.dispatchEvent(new CustomEvent('hero:hover-release'));
      });
    };

    const onHover = (event) => {
      hoverActive = event.detail.state !== 'end';
      hoverArrived = event.detail.state === 'arrived';
      if (hoverStillCall) hoverStillCall.kill();
      if (hoverArrived) armHoverStill();
    };

    const onMove = (event) => {
      if (event.pointerType === 'touch') return;
      // Over an element marked data-hero-ignore (the tuning panel), or with a page open over the
      // index (core/site.js), the pointer counts as gone.
      if (site.paused || (event.target instanceof Element && event.target.closest('[data-hero-ignore]'))) {
        if (state.x !== null) onLeave();
        return;
      }
      state.x = event.clientX;
      state.y = event.clientY;

      // Outside the video's box (the page below it, the rest of the window): as if the pointer had
      // left, so the idle drift leads. The position is kept, so the scroll can bring it back in.
      if (!overVideo()) {
        if (cursorActive || cursorTarget !== null) release();
        return;
      }

      if (hoverActive) {
        if (hoverArrived) armHoverStill();
        return;
      }

      // The cursor only counts once following has begun: during the awaken scene (or while
      // the menu holds the video) moving the mouse changes nothing, now or at the handover.
      if (!following) return;

      // With cursor gaze off the position is still tracked (the panel's readout, the hover
      // trigger), but the cursor never takes the lead from the idle drift.
      if (!params.cursorGazeOn) {
        if (cursorActive) {
          cursorActive = false;
          steer();
        }
        return;
      }

      cursorActive = true;
      refresh();

      if (quietCall) quietCall.kill();
      quietCall = gsap.delayedCall(params.idleAfter, () => {
        cursorActive = false;
        steer();
      });
    };

    // Leaving the window hands steering straight back to the idle drift.
    const onLeave = () => {
      state.x = null;
      state.y = null;
      cursorTarget = null;
      cursorActive = false;
      if (quietCall) quietCall.kill();
      steer();
    };

    // hero-video.js says when the playhead is free to chase targets: the idle drift runs
    // for exactly that long, starting the moment the awaken segment ends.
    // Every start or stop begins from a clean slate: the cursor has to move again, after
    // following begins, before it can take the lead from the idle drift.
    const onFollow = (event) => {
      following = event.detail.active;
      cursorActive = false;
      if (quietCall) quietCall.kill();
      if (idleCall) idleCall.kill();

      if (following) {
        lookSomewhere();
      } else {
        state.mode = 'none';
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    onSitePause((paused) => { if (paused && state.x !== null) onLeave(); });
    window.addEventListener('scroll', refresh, { passive: true });
    document.addEventListener('mouseleave', onLeave);
    document.addEventListener('hero:follow', onFollow);
    document.addEventListener('hero:hover', onHover);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', refresh);
      document.removeEventListener('mouseleave', onLeave);
      document.removeEventListener('hero:follow', onFollow);
      document.removeEventListener('hero:hover', onHover);
      if (idleCall) idleCall.kill();
      if (quietCall) quietCall.kill();
      if (hoverStillCall) hoverStillCall.kill();
      refresh = () => {};
      onLeave();
      setGazeTarget(null);
    };
  });
}
