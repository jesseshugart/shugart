/**
 * Hero video (experiment)
 * The video never plays; the playhead is driven by code. Once the preloader hands
 * over, it eases from the first frame to the `rest` timecode (the "awaken" segment),
 * then follows a target time set by hero-gaze.js (see setGazeTarget): it trails the
 * target with a little lag and a top speed, so the subject seems to track the cursor.
 * Reverse needs a keyframe on every frame, so the file is an all-keyframe encode.
 *
 * Opening the menu (the `menu:toggle` event) plays the video back to the first frame
 * from wherever it is and holds there; closing it replays the awaken segment.
 * Hovering the scroll indicator plays to the `hoverTo` timecode, then steps a few
 * frames ahead and back (see stepAround) and holds there; moving off it returns to the
 * first frame and holds. Currently switched off by HOVER_TRIGGER_ENABLED.
 *
 * Under prefers-reduced-motion the video holds the rest frame.
 * No-ops when the video isn't on the page.
 *
 * `params` holds the live values; call `update()` after changing them (it restarts
 * the awaken segment if that is what is playing).
 */

import { gsap, MOTION } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';

export const FPS = 30000 / 1001;

/* Switch for the scroll indicator hover trigger (play to `hoverTo`, step, return).
   Off for now: the code and its settings stay in place, so turning it on is this flag. */
const HOVER_TRIGGER_ENABLED = false;

/* Timecode (h:mm:ss:ff) to seconds, or null if it isn't a valid timecode. */
export function parseTimecode(timecode) {
  const match = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(String(timecode).trim());
  if (!match) return null;

  const [hours, minutes, seconds, frames] = match.slice(1).map(Number);
  if (minutes > 59 || seconds > 59 || frames >= Math.round(FPS)) return null;
  return hours * 3600 + minutes * 60 + seconds + frames / FPS;
}

export const params = {
  jumpPace: 0.5, // seconds of travel per second of video when going to a frame (menu open); lower is faster
  jumpEase: 'settle', // starts at speed, then glides a long way into the held frame
  hoverTo: '0:00:08:10', // timecode (h:mm:ss:ff) the playhead plays to while the scroll indicator is hovered
  stepCount: 4, // frames to step ahead of the hover frame once it is reached, then back again
  stepDelay: 0.05, // seconds before the first step
  stepGrow: 0, // seconds added to the wait before each further step; stepping back mirrors it
  rest: '0:00:06:04', // timecode (h:mm:ss:ff) where the awaken segment ends and following begins
  duration: 4.3, // seconds the awaken segment takes
  ease: 'power2.inOut', // gentler than power2.inOut: lower peak speed, softer ends
  lag: 1.2, // roughly how long a short move takes to glide to rest; higher settles softer and later
  maxSpeed: 2.25, // fastest the head may turn, in seconds of video per second
  idleLag: 1.1, // the same two, used while the idle drift is steering: slower and softer
  idleMaxSpeed: 0.8,
};

let rebuild = () => {};
let gazeTarget = null; // seconds into the video the playhead should follow; null holds still
let gazeRelaxed = false; // true while the idle drift is steering (uses idleLag and idleMaxSpeed)

/* Restarts the awaken segment with the current `params`, if that is what is playing. */
export function update() {
  rebuild();
}

/* Where the playhead should follow to, in seconds; null holds still. Used by hero-gaze.js. */
export function setGazeTarget(seconds, relaxed = false) {
  gazeTarget = seconds;
  gazeRelaxed = relaxed;
}

/* Seconds to h:mm:ss:ff, for readouts. */
export function formatTimecode(seconds) {
  const whole = Math.floor(seconds);
  const frames = Math.min(Math.round((seconds - whole) * FPS), Math.round(FPS) - 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${Math.floor(whole / 3600)}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}:${pad(frames)}`;
}

export function init() {
  const video = document.querySelector('#myVideo');
  if (!video) return;

  const metadata = new Promise((resolve) => {
    if (video.readyState >= 1) resolve();
    else video.addEventListener('loadedmetadata', resolve, { once: true });
  });

  // Only call once metadata has loaded; the timecode is held inside the video's length.
  const restTime = () => Math.min(parseTimecode(params.rest) ?? 0, video.duration - 1 / FPS);

  const playhead = { time: 0 };
  const mm = gsap.matchMedia();

  mm.add(MOTION.reduce, () => {
    metadata.then(() => { video.currentTime = restTime(); });
  });

  mm.add(MOTION.allow, () => {
    let tween;
    let started = false;
    let menuOpen = false;
    let mode = 'idle'; // what drives the playhead: 'awaken', 'follow' or 'held'

    const seek = () => { video.currentTime = playhead.time; };

    // Follow: a critically damped spring (the "smooth damp" used for game cameras). It
    // keeps its speed from one frame to the next, so it eases out of a start and glides
    // into a stop instead of snapping to either, and `maxSpeed` caps how fast the head
    // can turn. `lag` is roughly how long a short move takes to settle.
    let velocity = 0; // video seconds per second
    let shownFrame = -1; // frame the video is currently showing

    const followTick = (time, deltaTime) => {
      if (gazeTarget === null) return;

      const dt = Math.min(deltaTime / 1000, 0.1);
      if (dt <= 0) return;

      // Aim for the middle of the target frame, not its exact time. A time near a frame's
      // edge would have the playhead creep almost all the way in before the picture changes,
      // which reads as a long hang and then a click; from the middle it crosses into the
      // frame while still moving, and the settling that follows can't be seen.
      const lastFrame = Math.floor((video.duration - 1 / FPS) * FPS);
      const targetFrame = Math.min(Math.max(Math.floor(gazeTarget * FPS), 0), lastFrame);
      const target = (targetFrame + 0.5) / FPS;
      const smooth = Math.max(gazeRelaxed ? params.idleLag : params.lag, 0.02);
      const omega = 2 / smooth;
      const x = omega * dt;
      const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

      // A target further away than maxSpeed allows is treated as nearer, which caps the speed.
      const reach = (gazeRelaxed ? params.idleMaxSpeed : params.maxSpeed) * smooth;
      const change = Math.min(Math.max(playhead.time - target, -reach), reach);
      const pull = (velocity + omega * change) * dt;
      velocity = (velocity - omega * pull) * decay;
      let next = playhead.time - change + (change + pull) * decay;

      // Never overshoot; and once it has all but stopped on the target, rest exactly there.
      if ((target - playhead.time > 0) === (next > target)) {
        next = target;
        velocity = 0;
      } else if (Math.abs(target - next) < 0.001 && Math.abs(velocity) < 0.001) {
        next = target;
        velocity = 0;
      }
      playhead.time = next;

      // Seek only when the picture changes. A seek to the frame already showing is wasted,
      // and a new seek can cancel the one still in flight, which shows up as stutter.
      const frame = Math.floor(next * FPS);
      if (frame === shownFrame) return;
      shownFrame = frame;
      seek();
    };

    // `hero:follow` (detail: { active }) tells hero-gaze.js when the playhead is free to
    // chase targets: not during the awaken segment, nor while the menu holds it.
    let following = false;
    const announce = (active) => {
      following = active;
      document.dispatchEvent(new CustomEvent('hero:follow', { detail: { active } }));
    };

    const stopFollow = () => {
      gsap.ticker.remove(followTick);
      if (following) announce(false);
    };

    const startFollow = () => {
      tween = null;
      mode = 'follow';
      velocity = 0;
      shownFrame = -1;
      gsap.ticker.add(followTick);
      announce(true);
    };

    // The awaken segment: first frame to `rest`, once, then hand over to following.
    const awaken = () => {
      if (tween) tween.kill();
      stopFollow();
      mode = 'awaken';
      tween = gsap.fromTo(
        playhead,
        { time: 0 },
        {
          time: restTime(),
          duration: params.duration,
          ease: params.ease,
          onUpdate: seek,
          onComplete: startFollow,
        },
      );
    };

    // Travels from wherever the playhead is to `time`; the duration follows the distance.
    const goTo = (time, onComplete) => {
      if (tween) tween.kill();
      stopFollow();
      mode = 'held';

      const distance = Math.abs(playhead.time - time);
      if (distance === 0) {
        if (onComplete) onComplete();
        return;
      }

      // The ease's tail creeps through the last fraction of a frame, which can't be seen.
      // Treat half a frame away as arrived so whatever follows starts when the frame
      // actually appears, not when the tail finishes.
      tween = gsap.to(playhead, {
        time,
        duration: Math.max(distance * params.jumpPace, 0.4),
        ease: params.jumpEase,
        onUpdate: () => {
          seek();
          if (Math.abs(playhead.time - time) >= 0.5 / FPS) return;

          tween.kill();
          playhead.time = time;
          seek();
          if (onComplete) onComplete();
        },
      });
    };

    // Menu open: play back to the first frame and wait there. Closed: finish getting
    // there if still on the way, then replay the awaken segment.
    const onMenuToggle = (event) => {
      menuOpen = event.detail.open;
      if (!started) return;
      goTo(0, menuOpen ? undefined : awaken);
    };

    document.addEventListener('menu:toggle', onMenuToggle);
    rebuild = () => { if (started && mode === 'awaken') awaken(); };

    // Hovering the scroll indicator plays to `hoverTo` and holds; leaving goes back to
    // the first frame and holds. Skipped on touch screens (no real hover) and while the
    // menu is open, which owns the playhead.
    const indicator = document.querySelector('.scroll-indicator');
    const canHover = window.matchMedia('(hover: hover)').matches;
    const hoverTime = () => Math.min(parseTimecode(params.hoverTo) ?? 0, video.duration - 1 / FPS);
    // Once on the hover frame, step ahead one frame at a time with growing pauses, then
    // step back with the same pauses in reverse, ending on the hover frame. The timeline
    // lives in `tween`, so mouse out, the menu or a loop restart all cancel it.
    const stepAround = () => {
      const base = playhead.time;
      const gaps = Array.from({ length: params.stepCount }, (_, i) => params.stepDelay + i * params.stepGrow);
      const showFrame = (n) => () => {
        playhead.time = Math.min(base + n / FPS, video.duration - 1 / FPS);
        seek();
      };

      tween = gsap.timeline();
      gaps.forEach((gap, i) => tween.call(showFrame(i + 1), null, `+=${gap}`));
      [...gaps].reverse().forEach((gap, i) => tween.call(showFrame(gaps.length - 1 - i), null, `+=${gap}`));
    };

    const onHoverIn = () => { if (started && !menuOpen) goTo(hoverTime(), stepAround); };
    const onHoverOut = () => { if (started && !menuOpen) goTo(0); };

    if (HOVER_TRIGGER_ENABLED && indicator && canHover) {
      indicator.addEventListener('pointerenter', onHoverIn);
      indicator.addEventListener('pointerleave', onHoverOut);
    }

    Promise.all([metadata, whenPreloaded()]).then(() => {
      started = true;
      if (menuOpen) goTo(0);
      else awaken();
    });

    return () => {
      if (tween) tween.kill();
      stopFollow();
      document.removeEventListener('menu:toggle', onMenuToggle);
      if (indicator) {
        indicator.removeEventListener('pointerenter', onHoverIn);
        indicator.removeEventListener('pointerleave', onHoverOut);
      }
      rebuild = () => {};
    };
  });
}
