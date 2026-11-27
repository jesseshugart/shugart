/**
 * Hero video (experiment)
 * The video never plays; the playhead is driven by code. Once the preloader hands
 * over, it eases from the first frame to the `rest` timecode (the "awaken" segment),
 * coming to rest there. Then it follows a target time set by hero-gaze.js (see
 * setGazeTarget): it trails the target with a little lag and a top speed, so the subject
 * seems to track the cursor. The first target is the idle drift's first look, so the
 * playhead eases out of the awaken's peak and reverses back into the idle range.
 * Reverse needs a keyframe on every frame, so the file is an all-keyframe encode.
 *
 * Opening the menu (the `menu:toggle` event) plays the video back to the first frame
 * from wherever it is and holds there; closing it replays the awaken segment.
 * Hovering the scroll indicator plays to the `hoverTo` timecode, then steps a few
 * frames ahead and back (see stepAround) and holds there; moving off it plays back to
 * the `hoverBackTo` timecode (frame 1 by default) and following resumes. If the mouse is
 * still on the indicator for the gaze module's `idleAfter`, the hover lets go the same way.
 * `hoverTriggerOn` switches it off.
 *
 * Under prefers-reduced-motion the video holds the `still` frame.
 * No-ops when the video isn't on the page.
 *
 * `params` holds the live values; call `update()` after changing them (it restarts
 * the awaken segment if that is what is playing).
 */

import { gsap, MOTION } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';

export const FPS = 30000 / 1001;

/* How far past a frame's edge, as a share of a frame, the playhead must go before the picture
   changes to the next one. Under 0.5, so every target frame is still reached (the follow aims
   for the middle of its frame, half a frame in). */
const FRAME_HYSTERESIS = 0.3;

/* A move at constant speed with a steady brake at the end, as a tween duration and ease. The
   body runs at `speed` (seconds of video per second; 1 is natural); over the last `brakeTime`
   seconds it slows in a straight line from that same speed to a stop, so there is no jolt where
   the two meet. A brake that starts at speed v and lasts T seconds covers exactly v * T / 2 of
   video, which fixes where the body must end, and the total time follows from that. With
   `easeOn` false there is no brake: the body runs straight to the end and stops dead.
   An optional `accelTime` adds a smooth start: over those first seconds the speed rises from
   standstill to the body's speed along a half cosine, so it leaves rest gently and meets the
   body with no change of pace. That ramp also covers v * A / 2. If the move is too short to
   fit both ramps at full speed, the speed is lowered until they meet with no body between.
   Direction doesn't matter: pass the distance, and tween from the start to the end with it. */
function steadyMove(distance, speed, brakeTime, easeOn, accelTime = 0) {
  const headTime = Math.max(accelTime, 0);
  const tailTime = easeOn ? Math.max(brakeTime, 0.1) : 0;
  const rampTime = headTime + tailTime;
  const v = Math.min(Math.max(speed, 0.1), rampTime ? (2 * distance) / rampTime : Infinity);
  const headDistance = (v * headTime) / 2;
  const tailDistance = (v * tailTime) / 2;
  const bodyDistance = Math.max(distance - headDistance - tailDistance, 0);
  const bodyTime = bodyDistance / v;

  const shape = (progress) => {
    const t = progress * (headTime + bodyTime + tailTime);
    let covered;
    if (t < headTime) {
      covered = (v / 2) * (t - (headTime / Math.PI) * Math.sin((Math.PI * t) / headTime));
    } else if (t <= headTime + bodyTime || !tailTime) {
      covered = headDistance + v * (t - headTime);
    } else {
      const u = (t - headTime - bodyTime) / tailTime;
      covered = headDistance + bodyDistance + tailDistance * (1 - (1 - u) * (1 - u));
    }
    return Math.min(covered / distance, 1);
  };

  return { duration: headTime + bodyTime + tailTime, shape };
}

/* Gives any ease a smooth start, as a tween duration and ease. The ease's own clock is slowed
   at the start: over the first `accelTime` seconds it speeds up from standing still to its
   normal rate along a half cosine, so the move leaves rest gently and then follows the ease
   unchanged. Those seconds cover only half their length of the ease, so the move takes
   accelTime / 2 longer than `easeTime`. With accelTime 0 the ease is returned as it is. */
function withSpeedUp(ease, easeTime, accelTime) {
  const easeFn = gsap.parseEase(ease);
  const A = Math.max(accelTime, 0);
  if (!A) return { duration: easeTime, ease: easeFn };

  const duration = easeTime + A / 2;
  const shape = (progress) => {
    const t = progress * duration;
    const easeClock = t < A ? (t - (A / Math.PI) * Math.sin((Math.PI * t) / A)) / 2 : t - A / 2;
    return easeFn(Math.min(easeClock / easeTime, 1));
  };
  return { duration, ease: shape };
}

/* Timecode (h:mm:ss:ff) to seconds, or null if it isn't a valid timecode. */
export function parseTimecode(timecode) {
  const match = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(String(timecode).trim());
  if (!match) return null;

  const [hours, minutes, seconds, frames] = match.slice(1).map(Number);
  if (minutes > 59 || seconds > 59 || frames >= Math.round(FPS)) return null;
  return hours * 3600 + minutes * 60 + seconds + frames / FPS;
}

export const params = {
  hoverTriggerOn: false, // false switches off the scroll indicator hover trigger (the settings below are kept)
  hoverBackTo: '0:00:03:23', // timecode (h:mm:ss:ff) the playhead plays back to when the pointer leaves the indicator; frame 1 by default
  hoverSpeed: 1.4, // speed of the move to hoverTo, in seconds of video per second (1 = natural)
  hoverBackSpeed: 1, // speed of the play back to hoverBackTo (1 = natural)
  hoverEaseOn: true, // false: both hover moves run at constant speed and stop dead (no braking)
  hoverBrakeTime: 1.2, // seconds the steady braking at the end of each hover move takes
  awakenEaseOn: true, // false: the awaken plays at body speed to the end and stops dead (no final ease)
  jumpEaseOn: true, // false: moves onto a held frame (menu rewind) run at a constant speed, no ease
  followEaseOn: true, // false: following the cursor moves at a constant speed, no glide at either end
  idleEaseOn: true, // false: the idle drift moves at a constant speed, no glide at either end
  rewindSpeed: 1.55, // average speed of the menu rewind to frame 1, in seconds of video per second (1 = natural)
  jumpEase: 'power2.out', // starts at speed, then glides a long way into the held frame
  rewindSteadyOn: true, // the menu rewind runs at a steady speed, then brakes evenly onto frame 1 (as the awaken and hover do);
  // false uses the ease below, whose long glide crawls through the last frames so each visibly hangs
  rewindBrakeTime: 0.4, // seconds of the steady rewind's final brake
  // Menu breathe: once the rewind lands on frame 0, the playhead eases to `breatheTo` and back,
  // over and over, resting `breathePause` at each end, until the menu closes. The face rig and touch
  // work throughout (its masks follow her, rigFrames in hero-glitch.js). Off: holds frame 0.
  breatheOn: true,
  breatheTo: '0:00:00:22', // timecode (h:mm:ss:ff) of the far end
  breatheTime: 2.4, // seconds each way
  breathePause: 0.6, // seconds of rest at each end
  breatheEase: 'sine.inOut',
  // Touch steering, during the breathe: while the cursor touches her face (inside a face rig area,
  // hero-glitch.js) and moves, its vertical travel scrubs the head within the breathe's frames:
  // up toward frame 0 (tilted back, looking up), down toward the far end. The frame when the
  // touch begins is the anchor, so nothing jumps; the playhead eases after the target. Once the
  // cursor rests or leaves her for `steerRelease`, the breathe carries on from where she is.
  steerOn: true,
  steerGain: 100, // frames per picture height of cursor travel (about a fifth of the picture's height spans 0 to 22)
  steerInvert: false, // true: up steers toward the far end instead
  steerLag: 0.55, // roughly how long the head takes to catch up with the cursor, so it trails and settles after it (s)
  steerTrail: 0.15, // seconds the head's response comes after the cursor's (it follows where the cursor was then)
  steerMaxSpeed: 2.5, // top speed, video seconds per second
  steerRelease: 0.8, // seconds of a resting cursor (or off her face) before the breathe resumes
  steerDelay: 0.4, // seconds the cursor must stay on her face, once on entering it, before the head starts to follow (a pass over her is ignored)
  rewindAccelTime: 0.4, // seconds the menu rewind takes to speed up from standing still into its ease; 0 starts at full speed
  hoverTo: '0:00:08:10', // timecode (h:mm:ss:ff) the playhead plays to while the scroll indicator is hovered
  stepOn: false, // master switch for frame stepping: off, the head just holds whatever frame it stops on
  stepCursorOn: false, // step when the playhead comes to rest while following the cursor
  stepIdleOn: false, // step when it comes to rest on an idle drift look
  stepHoverOn: false, // step once the scroll indicator hover reaches its frame
  stepCount: 8, // frames to step ahead of the frame it stopped on, then back again
  stepDelay: 0.5, // seconds before the first step
  stepGrow: 0, // seconds added to the wait before each further step; stepping back mirrors it
  rest: '0:00:08:25', // timecode (h:mm:ss:ff) where the awaken segment peaks; it then eases and reverses into the idle drift
  still: '0:00:02:20', // timecode (h:mm:ss:ff) of the single frame held under prefers-reduced-motion
  awakenSpeed: 1.05, // speed of the awaken's body, in seconds of video per second (1 = natural)
  awakenAccelTime: 0.8, // seconds the awaken takes to speed up from standstill to body speed; 0 starts at full speed
  replayAccelTime: 0.25, // the awaken replayed after the menu closes: its own, shorter speed-up, so she leaves frame 1
  // promptly (the first awaken's start is hidden by the preloader; after the menu a long one reads as a hang)
  settleTime: 3, // seconds the steady braking at the very end takes; longer is a gentler glide into the last frame
  lag: 0.55, // roughly how long a short move takes to glide to rest; higher settles softer and later
  maxSpeed: 1.6, // fastest the head may turn, in seconds of video per second
  idleLag: 3, // the same two, used while the idle drift is steering: slower and softer
  idleMaxSpeed: 3,
};

let rebuild = () => {};
let gazeTarget = null; // seconds into the video the playhead should follow; null holds still
let gazeRelaxed = false; // true while the idle drift is steering (uses idleLag and idleMaxSpeed)

/* The current move, for effects timed to its ends (the Start frame and End frame drives in
   hero-glitch.js): the time in seconds the playhead set off from, and the timecode it is
   heading to. `to` is null until the first move. */
export const move = { from: 0, to: null };
const beginMove = (from, to) => {
  move.from = from;
  move.to = to;
};

/* The named stretches the playhead plays, for the effects timeline in hero-glitch.js. Each
   has its own clock from its start: the awaken after the preloader, the menu rewind to frame 1,
   the hold there while the menu stays open, the awaken replayed after the menu closes, the
   scroll indicator hover and the play back from it, and following (the idle drift or the
   cursor) once a move hands over. */
export const SEQUENCES = [
  { value: 'awaken', label: 'Awaken' },
  { value: 'rewind', label: 'Menu rewind' },
  { value: 'hold', label: 'Menu hold' },
  { value: 'breathe', label: 'Menu breathe' },
  { value: 'steer', label: 'Menu touch steer' },
  { value: 'replay', label: 'Replay after the menu' },
  { value: 'hover', label: 'Hover' },
  { value: 'hoverBack', label: 'Hover back' },
  { value: 'follow', label: 'Following' },
];

/* The sequence playing now: its name (a SEQUENCES value, null before the first), when it began
   (gsap.ticker.time, seconds) and its planned length in seconds (null for the open-ended hold and
   following). `hero:sequence` (detail: a copy of this) fires at each start. */
export const sequence = { name: null, start: 0, duration: null, preview: null };
const beginSequence = (name, duration = null) => {
  sequence.name = name;
  sequence.start = gsap.ticker.time;
  sequence.duration = duration;
  sequence.preview = null;
  document.dispatchEvent(new CustomEvent('hero:sequence', { detail: { ...sequence } }));
};

/* Preview, for the effects timeline: a sequence held at any moment of its own clock, so the
   footage and the effects can be scrubbed and played back together. The move is rebuilt from
   the same settings the real one uses (the awaken and replay from their first frame, the hover
   moves between their timecodes, the rewind from where the last real rewind set off, else
   `rest`; the hold sits on frame 1); following has no fixed path, so its preview moves only the
   clock. While a preview runs, `sequence.preview` is the time on that clock, `previewMotion`
   holds the head's speed at that moment (video seconds per second, from the move's own curve, so
   a paused scrub still shows the effects as they are in motion), and the playhead, the hover
   trigger and the idle drift wait. The menu button ends it. */
export const previewMotion = { active: false, velocity: 0 };
export function startPreview(name) { return previewApi.start(name); }
export function seekPreview(time) { previewApi.seek(time); }
export function endPreview() { previewApi.end(); }
let previewApi = { start: () => null, seek: () => {}, end: () => {} };

/* Frame lock, for the tuning panel: holds her on one frame (counted from 0) until released, so
   effects can be edited against a still picture. While locked nothing else moves the playhead
   (menu, hover, awaken, following); releasing hands it back as the page wants it. */
export const frameLock = { frame: null, total: 0 };
export function lockFrame(frame) { lockApi.lock(frame); }
export function releaseFrame() { lockApi.release(); }
let lockApi = { lock: () => {}, release: () => {} };

/* Touch steering (see steerOn): hero-glitch.js reports each tick whether the cursor is touching a
   face area, and where (picture height units, y up). `steering` is readable for the effects. */
export const steering = { active: false, target: null };
export function steerTouch(touching, y) { steerApi.touch(touching, y); }
let steerApi = { touch: () => {} };

/* Plays a sequence again, for previewing it from the tuning panel: 'awaken' and 'replay' replay
   the awaken (as after the preloader or after the menu, menu closed); 'rewind' and 'hold' open
   the menu and 'replay' closes it, through the menu button so the nav follows. Others do nothing. */
export function playSequence(name) {
  replaySequence(name);
}
let replaySequence = () => {};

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
  const stillTime = () => Math.min(parseTimecode(params.still) ?? 0, video.duration - 1 / FPS);

  const playhead = { time: 0 };
  const mm = gsap.matchMedia();

  // Seeks are never interrupted. Setting currentTime while a seek is running cancels it, and
  // when decoding takes longer than a tick (a big, sharp screen keeps the GPU busy with the
  // effects) nearly every seek was cancelled before showing a frame: the picture moved in
  // bursts, several hundred ms apart. Now a time asked for mid-seek waits, only the newest is
  // kept, and it is sought the moment the running seek finishes.
  let pendingTime = null;
  const seekTo = (time) => {
    if (!Number.isFinite(time)) return;
    if (video.seeking) {
      pendingTime = time;
      return;
    }
    pendingTime = null;
    if (Math.abs(video.currentTime - time) < 1e-4) return;
    video.currentTime = time;
  };
  // After every other seeked listener has run (hero-glitch.js and the overlay layers copy the
  // frame there, and skip it if the video is seeking again), so a task, not a microtask.
  video.addEventListener('seeked', () => {
    if (pendingTime === null) return;
    setTimeout(() => {
      if (pendingTime === null || video.seeking) return;
      const time = pendingTime;
      pendingTime = null;
      seekTo(time);
    }, 0);
  });
  // A new source (hero-glitch.js switching files) drops a pending time; the file's own
  // loadedmetadata handler restores the playhead.
  video.addEventListener('emptied', () => { pendingTime = null; });

  mm.add(MOTION.reduce, () => {
    metadata.then(() => seekTo(stillTime()));
  });

  mm.add(MOTION.allow, () => {
    let tween;
    let started = false;
    let menuOpen = false;
    let mode = 'idle'; // what drives the playhead: 'awaken', 'follow' or 'held'

    const seek = () => seekTo(playhead.time);

    // Follow: a critically damped spring (the "smooth damp" used for game cameras). It
    // keeps its speed from one frame to the next, so it eases out of a start and glides
    // into a stop instead of snapping to either, and `maxSpeed` caps how fast the head
    // can turn. `lag` is roughly how long a short move takes to settle.
    let velocity = 0; // video seconds per second
    let shownFrame = -1; // frame the video is currently showing
    let followLastTime = null; // playhead time one follow tick ago, to tell a move from rest
    const lastFrame = () => Math.floor((video.duration - 1 / FPS) * FPS);

    // Frame stepping: once the head stops on a frame, it steps ahead one frame at a time with
    // growing pauses (`stepDelay`, then `stepGrow` more each time), then steps back with the
    // same pauses in reverse, ending on the frame it stopped on. Shared by the follow (cursor
    // and idle drift) and the scroll indicator hover, each with its own switch.
    const stepTimeline = (show, onComplete) => {
      const gaps = Array.from({ length: params.stepCount }, (_, i) => params.stepDelay + i * params.stepGrow);
      const timeline = gsap.timeline({ onComplete });
      gaps.forEach((gap, i) => timeline.call(() => show(i + 1), null, `+=${gap}`));
      [...gaps].reverse().forEach((gap, i) => timeline.call(() => show(gaps.length - 1 - i), null, `+=${gap}`));
      return timeline;
    };
    const stepsWanted = (switchKey) => params.stepOn !== false && params.stepCount >= 1 && params[switchKey] !== false;

    // Stepping while following. It runs once per stop: `stepBase` is the frame it stopped on,
    // and only a new target frame clears it. A new target mid-steps cancels them, and the
    // follow carries on from the frame on screen, so nothing jumps.
    let steps = null;
    let stepBase = -1;
    let stepShown = 0; // frames ahead of stepBase on screen

    const stopSteps = () => {
      if (steps) steps.kill();
      steps = null;
    };

    const startSteps = (frame) => {
      stepBase = frame;
      stepShown = 0;
      steps = stepTimeline((n) => {
        stepShown = n;
        shownFrame = Math.min(frame + n, lastFrame());
        if (Number.isFinite(shownFrame)) seekTo((shownFrame + 0.5) / FPS);
      }, () => { steps = null; });
    };

    const followTick = (time, deltaTime) => {
      if (gazeTarget === null) return;
      // While hero-glitch.js switches files (stacked or live) the video has no length for a
      // moment; hold until the new file's metadata arrives.
      if (!Number.isFinite(video.duration)) return;

      const dt = Math.min(deltaTime / 1000, 0.1);
      if (dt <= 0) return;

      // Aim for the middle of the target frame, not its exact time. A time near a frame's
      // edge would have the playhead creep almost all the way in before the picture changes,
      // which reads as a long hang and then a click; from the middle it crosses into the
      // frame while still moving, and the settling that follows can't be seen.
      const targetFrame = Math.min(Math.max(Math.floor(gazeTarget * FPS), 0), lastFrame());
      const target = (targetFrame + 0.5) / FPS;

      if (targetFrame !== stepBase) {
        if (steps) {
          stopSteps();
          playhead.time = (Math.min(stepBase + stepShown, lastFrame()) + 0.5) / FPS;
          velocity = 0;
        }
        stepBase = -1;
      } else if (steps) {
        return; // the steps drive the picture until they finish
      }
      // Following is one long chase whose target can change every tick. A new move begins when
      // the head turns back, or when the destination changes while the head is at rest or
      // crawling (under 0.1 video seconds per second), or with each new idle-drift look (it often
      // turns before fully stopping). Otherwise, as the cursor moves, only the destination
      // updates; and crawling into the same destination is still the same move.
      const heading = Math.sign(target - playhead.time);
      const before = move.to === null ? 0 : Math.sign(move.to - move.from);
      const turnedBack = heading !== 0 && before !== 0 && heading !== before;
      const newTarget = move.to === null || Math.abs(target - move.to) > 0.5 / FPS;
      const crawling = followLastTime === null || Math.abs(playhead.time - followLastTime) / dt < 0.1;
      if (turnedBack || (newTarget && (crawling || gazeRelaxed))) beginMove(playhead.time, target);
      else move.to = target;

      const topSpeed = gazeRelaxed ? params.idleMaxSpeed : params.maxSpeed;
      const easeOn = gazeRelaxed ? params.idleEaseOn !== false : params.followEaseOn !== false;
      let next;

      if (easeOn) {
        const smooth = Math.max(gazeRelaxed ? params.idleLag : params.lag, 0.02);
        const omega = 2 / smooth;
        const x = omega * dt;
        const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

        // A target further away than maxSpeed allows is treated as nearer, which caps the speed.
        const reach = topSpeed * smooth;
        const change = Math.min(Math.max(playhead.time - target, -reach), reach);
        const pull = (velocity + omega * change) * dt;
        velocity = (velocity - omega * pull) * decay;
        next = playhead.time - change + (change + pull) * decay;

        // Never overshoot; and once it has all but stopped on the target, rest exactly there.
        if ((target - playhead.time > 0) === (next > target)) {
          next = target;
          velocity = 0;
        } else if (Math.abs(target - next) < 0.001 && Math.abs(velocity) < 0.001) {
          next = target;
          velocity = 0;
        }
      } else {
        // Easing off: straight to the target at top speed, stopping dead on arrival.
        const limit = topSpeed * dt;
        next = playhead.time + Math.min(Math.max(target - playhead.time, -limit), limit);
        velocity = 0;
      }
      followLastTime = playhead.time;
      playhead.time = next;

      // Seek only when the picture changes. A seek to the frame already showing is wasted,
      // and a new seek can cancel the one still in flight, which shows up as stutter.
      //
      // The picture also has a dead band of FRAME_HYSTERESIS on each side of the frame being
      // shown. While the head crawls (each frame held for a fifth of a second or more), a
      // brief reversal of under a frame would otherwise show a one-frame tick and straight
      // back; inside the band it is absorbed. Only a clear move past the edge changes it.
      const position = next * FPS;
      const inBand = shownFrame >= 0 && position >= shownFrame - FRAME_HYSTERESIS && position < shownFrame + 1 + FRAME_HYSTERESIS;
      if (!inBand) {
        shownFrame = Math.floor(position);
        seek();
      }

      // Stopped: the target frame is on screen and the head is all but still (under two
      // frames a second). The glide's last creep inside the frame can't be seen, so the steps
      // start now rather than after it. Once per stop.
      if (shownFrame === targetFrame && Math.abs(velocity) < 2 / FPS && stepBase === -1
        && stepsWanted(gazeRelaxed ? 'stepIdleOn' : 'stepCursorOn')) {
        startSteps(targetFrame);
      }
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
      stopSteps();
      stepBase = -1;
      if (following) announce(false);
    };

    const startFollow = () => {
      if (frameLock.frame !== null) return;
      tween = null;
      mode = 'follow';
      velocity = 0;
      shownFrame = -1;
      followLastTime = null;
      gsap.ticker.add(followTick);
      announce(true);
      beginSequence('follow');
    };

    // The awaken segment: first frame to `rest`, once, then hand over to following.
    // Its parts join without a change of speed: an optional smooth speed-up from standstill
    // over `awakenAccelTime`, a body at constant speed (`awakenSpeed`), then a brake over the last `settleTime` seconds
    // that starts at that same speed and slows steadily to a stop. A brake of that kind that
    // starts at speed v and lasts T seconds covers exactly v * T / 2 of video, which fixes
    // where the body must end; the total time follows from that, so there is no Length setting.
    // replay: after the menu closes. It speeds up over `replayAccelTime` instead, and starts on
    // frame 1 rather than 0: the stacked file's frame 1 repeats frame 0, so starting on 0 held
    // the same picture for two frames before anything moved.
    const awaken = (replay = false) => {
      if (frameLock.frame !== null) return;
      if (tween) tween.kill();
      stopFollow();
      mode = 'awaken';

      const total = restTime();
      const start = replay ? Math.min(1 / FPS, total) : 0;
      beginMove(start, total);
      const { duration, shape } = steadyMove(
        total - start,
        params.awakenSpeed,
        params.settleTime,
        params.awakenEaseOn !== false,
        replay ? params.replayAccelTime : params.awakenAccelTime,
      );
      beginSequence(replay ? 'replay' : 'awaken', duration);

      tween = gsap.fromTo(
        playhead,
        { time: start },
        {
          time: total,
          duration,
          ease: shape,
          // Done the moment the last frame appears. Whatever creeping is left inside that frame
          // can't be seen, and waiting for it reads as the picture freezing before the handover.
          onUpdate: () => {
            seek();
            if (Math.floor(playhead.time * FPS) < Math.floor(total * FPS)) return;
            tween.kill();
            playhead.time = total;
            seek();
            startFollow();
          },
        },
      );
    };

    // Travels from wherever the playhead is to `time`; the duration follows the distance.
    // `name`, when given, starts that sequence with the move (the menu rewind); without it the
    // sequence playing carries on (closing the menu mid-rewind finishes the rewind's way back).
    // The menu rewind's timing over a distance. Steady: rewindSpeed throughout, a short even brake
    // at the end (steadyMove), so the last frames pass at a visible pace instead of hanging one by
    // one. Otherwise the ease, timed so rewindSpeed is its average.
    const rewindTiming = (distance) => (params.rewindSteadyOn !== false
      ? (({ duration, shape }) => ({ duration, ease: shape }))(steadyMove(
        distance, params.rewindSpeed, params.rewindBrakeTime, params.jumpEaseOn !== false, params.rewindAccelTime))
      : withSpeedUp(
        params.jumpEaseOn === false ? 'none' : params.jumpEase,
        Math.max(distance / params.rewindSpeed, 0.4),
        params.rewindAccelTime,
      ));
    let lastRewindFrom = null; // where the last real menu rewind set off, for its preview

    const goTo = (time, onComplete, name) => {
      if (frameLock.frame !== null) return;
      endSteer();
      if (tween) tween.kill();
      stopFollow();
      mode = 'held';

      const distance = Math.abs(playhead.time - time);
      if (distance === 0) {
        if (onComplete) onComplete();
        return;
      }
      beginMove(playhead.time, time);
      if (name === 'rewind') lastRewindFrom = playhead.time;

      // The ease's tail creeps through the last fraction of a frame, which can't be seen.
      // Treat half a frame away as arrived so whatever follows starts when the frame
      // actually appears, not when the tail finishes.
      const { duration, ease } = rewindTiming(distance);
      if (name) beginSequence(name, duration);
      tween = gsap.to(playhead, {
        time,
        duration,
        ease,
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
      if (previewMotion.active) endPreview(); // the menu takes the playhead back
      goTo(0, menuOpen ? hold : () => awaken(true), menuOpen ? 'rewind' : undefined);
    };

    // The menu's idle: breathe between frame 0 and breatheTo (see params), or hold frame 0.
    // Each cycle restarts the sequence's clock, so effects keyed to it repeat with every breath.
    const breatheEnd = () => Math.min(lastFrame() / FPS, (parseTimecode(params.breatheTo) ?? 22 / FPS) + 0.5 / FPS);
    const breatheCycle = () => 2 * (Math.max(0.1, params.breatheTime) + Math.max(0, params.breathePause));
    // `from` (seconds of video): pick the loop up there, on its way back to frame 0, so a steer
    // hands back without a jump; omitted, it starts at frame 0 with a rest.
    let jumping = false;
    const breatheSeek = () => { if (!jumping) seek(); };
    const hold = (from) => {
      if (frameLock.frame !== null) return;
      if (params.breatheOn === false) { beginSequence('hold'); return; }
      if (tween) tween.kill();
      stopFollow();
      endSteer();
      mode = 'held';
      const end = breatheEnd();
      const time = Math.max(0.1, params.breatheTime);
      const pause = Math.max(0, params.breathePause);
      const ease = params.breatheEase || 'sine.inOut';
      beginSequence('breathe', breatheCycle());
      tween = gsap.timeline({ repeat: -1, onRepeat: () => beginSequence('breathe', breatheCycle()) })
        .fromTo(playhead, { time: 0 }, { time: end, duration: time, ease, immediateRender: false, onStart: () => beginMove(0, end), onUpdate: breatheSeek }, pause)
        .fromTo(playhead, { time: end }, { time: 0, duration: time, ease, immediateRender: false, onStart: () => beginMove(end, 0), onUpdate: breatheSeek }, `+=${pause}`);
      if (Number.isFinite(from) && from > 0.5 / FPS) {
        // Where on the way back the playhead is at `from`: the ease inverted by halving.
        const curve = gsap.parseEase(ease);
        const share = Math.min(1, from / end);
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 30; i++) {
          const mid = (lo + hi) / 2;
          if (1 - curve(mid) > share) lo = mid; else hi = mid;
        }
        // Jumping there renders the way out at its end (frame 22) on the way: no seeks until it lands.
        jumping = true;
        tween.time(2 * pause + time + lo * time, true);
        jumping = false;
        seek();
        beginMove(from, 0);
      }
    };
    // Touch steering (see steerOn). The breathe stops while the cursor drags her; the playhead
    // follows the target on a critically damped spring, capped at steerMaxSpeed.
    const steer = { anchorY: 0, anchorTime: 0, target: null, velocity: 0, lastTouch: 0, since: null, lastOn: 0, history: [] };
    // The target as it was steerTrail ago (the newest one older than that), so the head reacts
    // just after the cursor rather than with it.
    const trailedTarget = () => {
      const delay = Math.max(0, params.steerTrail ?? 0.15);
      const now = gsap.ticker.time;
      const h = steer.history;
      while (h.length > 1 && now - h[1].t >= delay) h.shift();
      return h.length && now - h[0].t >= delay ? h[0].target : (h.length ? h[0].from : steer.target);
    };
    const endSteer = () => {
      if (!steering.active) return;
      steering.active = false;
      steering.target = null;
      steer.target = null;
      gsap.ticker.remove(steerTick);
    };
    const steerTick = (time, deltaMs) => {
      if (!steering.active) return;
      const dt = Math.min(0.1, deltaMs / 1000);
      // Let go: the cursor rested or left her face long enough; the breathe carries on from here.
      if (gsap.ticker.time - steer.lastTouch > Math.max(0.05, params.steerRelease)) {
        const at = playhead.time;
        endSteer();
        hold(at);
        return;
      }
      const lag = Math.max(0.05, params.steerLag);
      const omega = 2 / lag;
      const x = omega * dt;
      const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      const goal = trailedTarget();
      const change = playhead.time - goal;
      const temp = (steer.velocity + omega * change) * dt;
      steer.velocity = (steer.velocity - omega * temp) * decay;
      let next = goal + (change + temp) * decay;
      const top = Math.max(0.05, params.steerMaxSpeed);
      if (Math.abs(next - playhead.time) > top * dt) {
        next = playhead.time + Math.sign(next - playhead.time) * top * dt;
        steer.velocity = Math.sign(steer.velocity) * Math.min(Math.abs(steer.velocity), top);
      }
      playhead.time = Math.max(0, Math.min(breatheEnd(), next));
      seek();
    };
    steerApi = {
      touch(touching, y) {
        const live = started && menuOpen && params.steerOn !== false && frameLock.frame === null
          && mode !== 'preview' && (steering.active || sequence.name === 'breathe');
        if (!live) { if (steering.active && !menuOpen) endSteer(); return; }
        // Off her face: the release timer runs out; the entry wait resets only once she has been
        // left for a moment (so skimming her edge doesn't restart it).
        if (!touching || !Number.isFinite(y)) {
          if (gsap.ticker.time - steer.lastOn > 0.2) steer.since = null;
          return;
        }
        steer.lastOn = gsap.ticker.time;
        const end = breatheEnd();
        if (!steering.active) {
          // Only once the cursor has stayed on her face for steerDelay: a pass over her is ignored,
          // and the travel during the wait doesn't count (the anchor is where the cursor is then).
          if (steer.since === null) steer.since = gsap.ticker.time;
          if (gsap.ticker.time - steer.since < Math.max(0, params.steerDelay ?? 0.4)) { steer.lastY = y; return; }
          // Take over from the breathe at the frame on screen, anchored at the cursor.
          if (Math.abs(y - (steer.lastY ?? y)) < 1e-4) { steer.lastY = y; return; } // only once it moves
          if (tween) tween.kill();
          tween = null;
          mode = 'held';
          steering.active = true;
          steer.anchorY = y;
          steer.anchorTime = playhead.time;
          steer.target = playhead.time;
          steer.velocity = 0;
          steer.history = [];
          beginSequence('steer');
          gsap.ticker.add(steerTick);
        }
        if (Math.abs(y - (steer.lastY ?? y)) > 1e-5) steer.lastTouch = gsap.ticker.time;
        steer.lastY = y;
        const sign = params.steerInvert ? 1 : -1; // y is up the picture: up steers toward frame 0
        let target = steer.anchorTime + (sign * (y - steer.anchorY) * Math.max(0, params.steerGain)) / FPS;
        // Past an end, the anchor slides along, so turning back responds at once.
        if (target < 0 || target > end) {
          const clamped = Math.max(0, Math.min(end, target));
          steer.anchorTime = clamped;
          steer.anchorY = y;
          target = clamped;
        }
        if (target !== steer.target) beginMove(playhead.time, target);
        // Kept with its time for the trail (from: where it was before, for the first moments).
        steer.history.push({ t: gsap.ticker.time, target, from: steer.history.length ? steer.history[steer.history.length - 1].target : playhead.time });
        if (steer.history.length > 240) steer.history.shift();
        steer.target = target;
        steering.target = target;
      },
    };
    const menuButton = document.querySelector('.menu-toggle');
    replaySequence = (name) => {
      if (!started) return;
      if (name === 'rewind' || name === 'hold' || name === 'breathe') {
        if (!menuOpen) menuButton?.click();
      } else if (name === 'replay') {
        if (menuOpen) menuButton?.click();
        else awaken(true);
      } else if (name === 'awaken' && !menuOpen) {
        awaken();
      }
    };

    document.addEventListener('menu:toggle', onMenuToggle);
    rebuild = () => { if (started && mode === 'awaken') awaken(); };

    // Hovering the scroll indicator plays to `hoverTo`, steps a few frames, and holds; moving
    // off plays back to `hoverBackTo`, and following resumes so the subject comes back to
    // life. Switch it off with `hoverTriggerOn`. It does nothing on touch screens (no real
    // hover), during the awaken scene, or while the menu is open and owns the playhead.
    const indicator = document.querySelector('.scroll-indicator');
    const canHover = window.matchMedia('(hover: hover)').matches;
    const hoverTime = () => Math.min(parseTimecode(params.hoverTo) ?? 0, video.duration - 1 / FPS);
    const hoverBackTime = () => Math.min(parseTimecode(params.hoverBackTo) ?? 0, video.duration - 1 / FPS);
    // Once on the hover frame, step around it (see stepTimeline). The timeline lives in
    // `tween`, so mouse out, the menu or a loop restart all cancel it.
    // `done` runs once the stepping has finished (at once if stepping is off), which is when the
    // mouse-still wait for the hover begins, so the steps always play out in full first.
    const stepAround = (done) => {
      if (!stepsWanted('stepHoverOn')) {
        done();
        return;
      }

      const base = playhead.time;
      tween = stepTimeline((n) => {
        playhead.time = Math.min(base + n / FPS, video.duration - 1 / FPS);
        seek();
      }, done);
    };

    // `hero:hover` (detail: { state: 'start' | 'arrived' | 'end' }) lets hero-gaze.js time how
    // long the mouse has been still on the indicator, with the same "mouse still for" setting
    // the pose nodes use. When that runs out it sends `hero:hover-release`, and the hover ends
    // as if the pointer had left: otherwise the video would sit frozen for as long as the
    // mouse stays on the indicator.
    const announceHover = (state) => document.dispatchEvent(new CustomEvent('hero:hover', { detail: { state } }));

    // Only a hover that actually started the trigger gets a return; one that was ignored
    // (trigger off, awakening, menu open) must not move the playhead on leaving.
    let hovering = false;
    let pointerOver = false; // the pointer is on the indicator, whether or not a hover is running
    const hoverAllowed = () => params.hoverTriggerOn !== false && started && !menuOpen && mode !== 'awaken' && mode !== 'preview';

    // The hover's own moves: constant natural speed with a steady brake (see steadyMove), at the
    // hover speeds, not the menu rewind's faster, launch-fast jump. Ends when the target frame
    // appears, then `onComplete` runs.
    const hoverMove = (to, speed, onComplete, name) => {
      if (tween) tween.kill();
      stopFollow();
      mode = 'held';

      const from = playhead.time;
      const distance = Math.abs(to - from);
      if (distance < 0.5 / FPS) {
        beginSequence(name, 0);
        if (onComplete) onComplete();
        return;
      }
      beginMove(from, to);

      const { duration, shape } = steadyMove(distance, speed, params.hoverBrakeTime, params.hoverEaseOn !== false);
      beginSequence(name, duration);
      tween = gsap.to(playhead, {
        time: to,
        duration,
        ease: shape,
        onUpdate: () => {
          seek();
          if (Math.abs(playhead.time - to) >= 0.5 / FPS) return;

          tween.kill();
          playhead.time = to;
          seek();
          if (onComplete) onComplete();
        },
      });
    };

    const startHover = () => {
      if (!hoverAllowed()) return;
      hovering = true;
      announceHover('start');
      hoverMove(hoverTime(), params.hoverSpeed, () => stepAround(() => announceHover('arrived')), 'hover');
    };

    const endHover = () => {
      if (!hovering) return;
      hovering = false;
      announceHover('end');
      if (started && !menuOpen) hoverMove(hoverBackTime(), params.hoverBackSpeed, startFollow, 'hoverBack');
    };

    const onHoverIn = () => {
      pointerOver = true;
      if (frameLock.frame !== null) return;
      startHover();
    };

    const onHoverOut = () => {
      pointerOver = false;
      endHover();
    };

    // After a mouse-still release the pointer may still be on the indicator. Moving it again
    // starts the hover again, as moving the mouse again takes steering back from the idle drift.
    const onHoverMove = () => {
      if (pointerOver && !hovering) startHover();
    };

    document.addEventListener('hero:hover-release', endHover);
    if (indicator && canHover) {
      indicator.addEventListener('pointerenter', onHoverIn);
      indicator.addEventListener('pointerleave', onHoverOut);
      indicator.addEventListener('pointermove', onHoverMove);
    }

    // Preview (see startPreview): each sequence's move as a path from its timing settings.
    // { from, to, duration, shape } with shape(progress) 0 to 1; null for following.
    const planOf = (name) => {
      const ease = (fn) => (typeof fn === 'function' ? fn : gsap.parseEase(fn));
      if (name === 'awaken' || name === 'replay') {
        const total = restTime();
        const from = name === 'replay' ? Math.min(1 / FPS, total) : 0;
        const { duration, shape } = steadyMove(total - from, params.awakenSpeed, params.settleTime,
          params.awakenEaseOn !== false, name === 'replay' ? params.replayAccelTime : params.awakenAccelTime);
        return { from, to: total, duration, shape };
      }
      if (name === 'rewind') {
        const from = lastRewindFrom ?? restTime();
        const { duration, ease: shape } = rewindTiming(Math.max(from, 1 / FPS));
        return { from, to: 0, duration, shape: ease(shape) };
      }
      if (name === 'hold') return { from: 0, to: 0, duration: 4, shape: () => 0 };
      if (name === 'breathe') {
        const time = Math.max(0.1, params.breatheTime);
        const pause = Math.max(0, params.breathePause);
        const curve = ease(params.breatheEase || 'sine.inOut');
        const duration = breatheCycle();
        const shape = (progress) => {
          const t = progress * duration;
          if (t < pause) return 0;
          if (t < pause + time) return curve((t - pause) / time);
          if (t < 2 * pause + time) return 1;
          return 1 - curve(Math.min(1, (t - 2 * pause - time) / time));
        };
        return { from: 0, to: breatheEnd(), duration, shape };
      }
      if (name === 'hover' || name === 'hoverBack') {
        const there = name === 'hover';
        const from = there ? hoverBackTime() : hoverTime();
        const to = there ? hoverTime() : hoverBackTime();
        const { duration, shape } = steadyMove(Math.max(Math.abs(to - from), 1 / FPS),
          there ? params.hoverSpeed : params.hoverBackSpeed, params.hoverBrakeTime, params.hoverEaseOn !== false);
        return { from, to, duration, shape };
      }
      return null;
    };
    let plan = null;
    const placeAt = (time) => {
      const at = (t) => {
        const progress = plan.duration > 0 ? Math.min(Math.max(t / plan.duration, 0), 1) : 1;
        return plan.from + (plan.to - plan.from) * plan.shape(progress);
      };
      playhead.time = at(time);
      seek();
      const h = 1 / 60;
      previewMotion.velocity = (at(time + h) - at(time - h)) / (2 * h);
    };
    lockApi = {
      lock(frame) {
        if (!started) return;
        if (previewMotion.active) previewApi.end();
        if (tween) tween.kill();
        tween = null;
        stopFollow();
        const total = Math.max(1, Math.floor((video.duration || 0) * FPS) - 1);
        frameLock.total = total;
        frameLock.frame = Math.max(0, Math.min(total, Math.round(Number(frame) || 0)));
        mode = 'held';
        playhead.time = (frameLock.frame + 0.5) / FPS;
        seek();
      },
      release() {
        if (frameLock.frame === null) return;
        frameLock.frame = null;
        mode = 'held';
        if (menuOpen) goTo(0, hold, 'rewind');
        else startFollow();
      },
    };
    previewApi = {
      start(name) {
        if (!started || !SEQUENCES.some(({ value }) => value === name)) return null;
        if (tween) tween.kill();
        tween = null;
        stopFollow();
        mode = 'preview';
        plan = planOf(name);
        previewMotion.active = true;
        previewMotion.velocity = 0;
        sequence.name = name;
        sequence.duration = plan ? plan.duration : null;
        if (plan) beginMove(plan.from, plan.to);
        this.seek(0);
        return { duration: plan ? plan.duration : null, video: Boolean(plan) };
      },
      seek(time) {
        if (!previewMotion.active) return;
        sequence.preview = Math.max(0, time);
        if (plan) placeAt(sequence.preview);
      },
      end() {
        if (!previewMotion.active) return;
        previewMotion.active = false;
        previewMotion.velocity = 0;
        plan = null;
        sequence.preview = null;
        mode = 'held';
        // Back to what the page wants: frame 1 under an open menu, else following.
        if (menuOpen) goTo(0, hold, 'rewind');
        else startFollow();
      },
    };

    Promise.all([metadata, whenPreloaded()]).then(() => {
      started = true;
      if (menuOpen) goTo(0, hold, 'rewind');
      else awaken();
    });

    return () => {
      if (tween) tween.kill();
      stopFollow();
      document.removeEventListener('menu:toggle', onMenuToggle);
      document.removeEventListener('hero:hover-release', endHover);
      if (indicator) {
        indicator.removeEventListener('pointerenter', onHoverIn);
        indicator.removeEventListener('pointerleave', onHoverOut);
        indicator.removeEventListener('pointermove', onHoverMove);
      }
      rebuild = () => {};
      replaySequence = () => {};
      previewApi = { start: () => null, seek: () => {}, end: () => {} };
      lockApi = { lock: () => {}, release: () => {} };
      frameLock.frame = null;
      previewMotion.active = false;
    };
  });
}
