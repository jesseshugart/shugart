/**
 * Hero video (experiment)
 * The video never plays; the playhead is driven by code. Once the preloader hands
 * over, it eases from the first frame to the `rest` frame (the "awaken" segment),
 * coming to rest there. Then it follows a target time set by hero-gaze.js (see
 * setGazeTarget): it trails the target with a little lag and a top speed, so the subject
 * seems to track the cursor. The first target is the idle drift's first look, so the
 * playhead eases out of the awaken's peak and reverses back into the idle range.
 * Reverse needs a keyframe on every frame, so the file is an all-keyframe encode.
 *
 * Opening the menu (the `menu:toggle` event) plays the video back to the first frame
 * from wherever it is and holds there; closing it replays the awaken segment.
 * Hovering the scroll indicator plays to the `hoverTo` frame, then steps a few
 * frames ahead and back (see stepAround) and holds there; moving off it plays back to
 * the `hoverBackTo` frame and following resumes. If the mouse is
 * still on the indicator for the gaze module's `idleAfter`, the hover lets go the same way.
 * `hoverTriggerOn` switches it off.
 *
 * Under prefers-reduced-motion the video holds the `still` frame.
 * No-ops when the video isn't on the page.
 *
 * `params` holds the live values; call `update()` after changing them (it restarts
 * the awaken segment if that is what is playing).
 */

import { setHeroCovered } from '../core/hero-visibility.js';
import { site, onSitePause } from '../core/site.js';
import { gsap, ScrollTrigger, MOTION, lenis } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';
import { whenWoken } from './hero-dormant.js';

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

/* Footage is named by frame number (Jesse), counted from 0. Returns the time, in seconds, of
   the middle of that frame, so a seek there shows that frame. Also reads an older timecode
   string (h:mm:ss:ff). Null if the value is neither. */
export function parseTimecode(timecode) {
  if (typeof timecode === 'number' || /^\s*\d+(\.\d+)?\s*$/.test(String(timecode))) {
    const frame = Number(timecode);
    return Number.isFinite(frame) && frame >= 0 ? (frame + 0.5) / FPS : null;
  }
  const match = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(String(timecode).trim());
  if (!match) return null;

  const [hours, minutes, seconds, frames] = match.slice(1).map(Number);
  if (minutes > 59 || seconds > 59 || frames >= Math.round(FPS)) return null;
  return hours * 3600 + minutes * 60 + seconds + frames / FPS;
}

export const params = {
  hoverTriggerOn: false, // false switches off the scroll indicator hover trigger (the settings below are kept)
  hoverBackTo: 113, // frame the playhead plays back to when the pointer leaves the indicator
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
  breatheTo: 22, // frame of the far end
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
  hoverTo: 250, // frame the playhead plays to while the scroll indicator is hovered
  stepOn: false, // master switch for frame stepping: off, the head just holds whatever frame it stops on
  stepCursorOn: false, // step when the playhead comes to rest while following the cursor
  stepIdleOn: false, // step when it comes to rest on an idle drift look
  stepHoverOn: false, // step once the scroll indicator hover reaches its frame
  stepCount: 8, // frames to step ahead of the frame it stopped on, then back again
  stepDelay: 0.5, // seconds before the first step
  stepGrow: 0, // seconds added to the wait before each further step; stepping back mirrors it
  rest: 265, // frame where the awaken segment peaks; it then eases and reverses into the idle drift
  still: 80, // frame held under prefers-reduced-motion
  awakenSpeed: 1.05, // speed of the awaken's body, in seconds of video per second (1 = natural)
  awakenAccelTime: 0.8, // seconds the awaken takes to speed up from standstill to body speed; 0 starts at full speed
  replayAccelTime: 0.25, // the awaken replayed after the menu closes: its own, shorter speed-up, so she leaves frame 1
  // promptly (the first awaken's start is hidden by the preloader; after the menu a long one reads as a hang)
  settleTime: 3, // seconds the steady braking at the very end takes; longer is a gentler glide into the last frame
  lag: 0.55, // roughly how long a short move takes to glide to rest; higher settles softer and later
  maxSpeed: 1.6, // fastest the head may turn, in seconds of video per second
  idleLag: 3, // the same two, used while the idle drift is steering: slower and softer
  idleMaxSpeed: 3,
  // Scroll (Jesse, after the old build's ScrollyVideo: trackScroll, transitionSpeed 8, frameThreshold
  // 0.001): as the hero scrolls away, the scroll scrubs the playhead from wherever it was when the
  // scroll began to `scrollTo` (her turning to face the camera, then looking down, holding eye
  // contact as she leaves the screen). Forward only (Jesse): scrolling back up holds her where she
  // is, scrolling down again plays on once past the furthest point reached, and back at the top
  // following resumes. Smoothed in two layers on top of Lenis, as the old build was: the scroll's
  // progress is eased like ScrollTrigger's scrub (`scrollScrub`), and the playhead chases it the
  // way ScrollyVideo played its video: at a speed that grows with the distance left (`scrollGain`),
  // never under natural speed (`scrollMinSpeed`, its playbackRate floor of 1) nor over
  // `scrollMaxSpeed` (its transitionSpeed, 8), with speed changes eased over `scrollAccel`.
  scrollOn: true,
  scrollTo: 309, // the last frame
  // The hero is pinned while the first part plays (Jesse: time it so her eyes stay on screen
  // until the very last moment), then scrolls away while the rest plays.
  scrollPin: 1, // viewport heights of scroll the hero stays pinned for (0: no pin)
  scrollOut: 0.25, // after the pin, share of the hero's height scrolled away before the last frame (her eyes near the top edge)
  // Plays on into the parallax (Jesse: her last look, turning to the camera and looking down,
  // should pair with the scroll, not get ahead of it): with a hold, the footage's scroll range
  // runs past the hold's end by this share of the hero's height scrolled (0.5: the last frame as
  // the cover line is halfway up the hero), the whole range mapped through scrollEase.
  scrollIntoParallax: 0.5,
  // Parallax, Jesse's case study header (old app.js, .imgDisplay): the hero box scrolls with the
  // page and the picture inside it moves down: yPercent 40 of a picture 130% of the box's height,
  // from the box's top at the screen's bottom to its bottom at the screen's top, ease none, scrub
  // true. Here only the part after the pin runs (the hero starts at the top), at the same rate.
  parallaxOn: true,
  parallaxYPercent: 96, // how far the picture moves over that range, % of its own height (old: 40)
  parallaxPicture: 1.3, // the picture's height as a share of the box's (old: 130%)
  // The black section's crawl (Jesse): during the hold it creeps up at this share of the scroll's
  // speed (0 waits still), over the picture's bottom; after the hold it rises at nearly full speed,
  // taking back the head start by the time it covers her, so it never jumps.
  holdCrawl: 0.06,
  // The release (Jesse: smooth, not an instant let go): from the crawl the cover speeds up to the
  // page's speed along a smoothstep over this much scroll (viewport heights), reaching it exactly
  // where it meets its own place, so there is neither a jolt nor a catch-up after.
  holdRelease: 0.5,
  // The release's speed curve (2026-12-10, Jesse: controls for the cover's timing and easing):
  // how the speed climbs from the crawl to the page's over the release ('smooth' is the
  // smoothstep it always was; any GSAP ease, e.g. power2.out climbs early, power3.in late). The
  // picture, title and foreground release along the same curve, so they stay in step.
  holdReleaseEase: 'smooth',
  // The crawl's start: the cover waits still for this share of the hold before crawling
  // (holdCrawlDelay), then eases up to the crawl's speed over this share (holdCrawlIn; 0 at once).
  holdCrawlDelay: 0,
  holdCrawlIn: 0,
  // At rest the cover's edge sits this far above the picture's bottom (share of the hero's height;
  // 0 on its bottom edge), easing back out over the release so it still meets its layout place.
  coverOverlap: 0,
  // The foreground (title, tagline, indicator, side lines; its own layer above the cover): after
  // the release it moves at the picture's parallax speed (Jesse: so the cover rises beneath it and
  // it sits on the black), or, off, at frontSpeed of the page's speed.
  frontWithPicture: true,
  // The title and tagline on layers of their own (2026-11-29, Jesse: they moved with the picture,
  // which isn't parallax): after the release the name moves at titleSpeed and the tagline at
  // taglineSpeed of the page's speed (along the same smooth release; the picture moves at its parallax
  // speed, about 0.45 at 1600 x 900, the cover at 1), so they separate from the picture and each other. titleLayersOn
  // off: both move with the foreground as before.
  titleLayersOn: true,
  titleSpeed: 0.9,
  taglineSpeed: 0.84,
  // Back to the top (Jesse): scrolling up, once the cover edge has passed this share of the scroll
  // indicator on its way down, the page takes over and glides the rest of the way to the top
  // (topGlide seconds, topGlideEase), the scroll locked meanwhile.
  topTakeoverOn: true,
  topTakeoverAt: 0, // Jesse: as the cover line first touches the indicator
  topGlide: 1.25,
  topGlideEase: 'power1.inOut',
  // On the way up (Jesse: the sweep should play back as she comes into view, not stay up until
  // the hold): the sweeps scrub back with the cover line, from all of her while she is covered to
  // sweepReturnLeft of the sweep left on her as the line reaches the takeover mark; from there they
  // follow the hold's own scrub, the glide included.
  sweepReturnOn: true,
  sweepReturnLeft: 0.3,
  frontSpeed: 1,
  scrollEase: 'none', // how the scroll's progress maps onto the footage
  scrollScrub: 0.6, // seconds the eased progress takes to catch up with the scroll (ScrollTrigger scrub; 0 none)
  scrollGain: 4, // playback speed per second of footage still to go (ScrollyVideo: distance x 4)
  scrollMinSpeed: 1, // slowest it plays while catching up, video seconds per second (1 natural speed)
  scrollMaxSpeed: 8, // top speed, video seconds per second
  scrollAccel: 0.12, // seconds the playback speed takes to ease to a new speed (0 changes at once)
  // Scrolling back up (Jesse): she plays in reverse with the scroll, easing in from the frame
  // she's on, see scrollFaceFrom below. Scrolling down again hands her back to the scroll from
  // the frame she's on. Back at the top by a jump, she plays home by herself (`scrollHomeSpeed`).
  scrollReturnAt: 0.8, // share of the hero's height in view where the scroll lets go
  // The way up (2026-11-27, Jesse): while the hero is still covered she is put on scrollFaceFrom
  // (unseen), and from scrollFaceLead hero heights of scroll before she comes into view the scroll
  // scrubs her forward, so she is already moving as she appears and turns to face the viewer,
  // reaching scrollFaceTo as scrollReturnAt of the hero shows. Turning around with her partly in
  // view scrubs from the frame on screen instead (no jump).
  // In sync to the top (2026-11-28, Jesse: no jump back and no play out; the whole transition
  // scrubbed with the scroll, so she is looking straight at the viewer when the page is all the
  // way up): scrollFaceAtTop runs the scrub until the page's top (the glide to the top included),
  // instead of letting go at scrollReturnAt; scrollFaceJump false starts from the frame she is on
  // instead of putting her on scrollFaceFrom while covered.
  scrollFaceAtTop: true,
  scrollFaceJump: true, // Jesse: from scrollFaceFrom (looking to her side), so the way up captures her whole turn to the camera
  scrollFaceFrom: 120, // frame she starts from, hidden (scrollFaceJump only)
  scrollFaceTo: 274, // frame she reaches (facing the viewer) as the scroll lets go
  scrollFaceLead: 0.07, // hero heights of scroll before she comes into view where the scrub starts (about 10 frames)
  scrollFaceEase: 'power1.out', // how the reveal maps onto those frames
  scrollFaceHold: 0.1, // seconds she holds facing the viewer before turning away (Jesse; was 1.4, then 1, then 0)
  // Then she turns away (2026-11-29, Jesse): from facing the viewer back to her side profile,
  // scrollFaceAwayTo, at scrollFaceAwaySpeed (1 natural speed), with nothing the cursor does able
  // to interrupt it; scrolling still takes her over from the frame she is on. At that frame the
  // idle drift takes over at once (and the cursor, as before). Off: the idle drift after the hold.
  scrollFaceAwayOn: true,
  scrollFaceAwayTo: 120,
  scrollFaceAwaySpeed: 1.25,
  scrollBackAccel: 0.52, // seconds the playback takes to ease in from a standstill on the way up
  // Easing into the facing frame (2026-11-29, Jesse: she came to an abrupt halt on scrollFaceTo):
  // on the way up her speed is the distance still to go over scrollBackSettle seconds, with no
  // floor (scrollMinSpeed kept her at natural speed until she arrived), so she slows to a stop;
  // at the top the release carries her speed into its ease out. 0: the old behaviour.
  scrollBackSettle: 0.95,
  scrollHomeSpeed: 1, // after letting go, average speed back to where she was before the scroll (video s per s)
  scrollHomeEase: 'power2.out', // its ease (she is already moving backward when it starts)
};

let rebuild = () => {};
let gazeTarget = null; // seconds into the video the playhead should follow; null holds still
let gazeRelaxed = false; // true while the idle drift is steering (uses idleLag and idleMaxSpeed)

/* The current move, for effects timed to its ends (the Start frame and End frame drives in
   hero-glitch.js): the time in seconds the playhead set off from, and the time it is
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
// 2026-12-11 (Jesse): only the simplified hero's tabs; the Awaken and the menu, hover, following
// and scroll sequences went with the experiments to the branch archive/awaken-experiments.
export const SEQUENCES = [
  // The whole landing page (2026-12-12, Jesse: the timeline captures everything on it, not just
  // the intro): always playing on the index, its clock the page's scroll in window heights from
  // the top (the rise, her turn, the cover, the carousel, the projects); its preview scrolls the
  // page. Replaces the Intro tab, whose clock was the rise alone.
  { value: 'page', label: 'Landing page (clock: window heights of scroll)' },
  // Not the hero's: the Portfolio transition from a case study to the menu (page-exit.js), on
  // its own clock while it plays; registered with registerSequence.
  { value: 'portfolio', label: 'Portfolio (case study to menu)' },
];

/* Sequences other modules run (page-exit.js): their preview goes to them, not to the playhead.
   `api` is { start() -> { duration } or null, seek(time), end() }. */
const externalSequences = {};
export function registerSequence(name, api) {
  externalSequences[name] = api;
}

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
   moves between their frames, the rewind from where the last real rewind set off, else
   `rest`; the hold sits on frame 1); following has no fixed path, so its preview moves only the
   clock. While a preview runs, `sequence.preview` is the time on that clock, `previewMotion`
   holds the head's speed at that moment (video seconds per second, from the move's own curve, so
   a paused scrub still shows the effects as they are in motion), and the playhead, the hover
   trigger and the idle drift wait. The menu button ends it. */
export const previewMotion = { active: false, velocity: 0 };
/* The clock the effects timeline reads for the sequence playing (2026-11-29, Jesse: keys that
   follow the scroll): a preview's own time; for 'scroll', the scroll distance from the hold's
   start in screen heights (so keys on the Scroll tab sit at places on the page, not moments);
   otherwise seconds since the sequence began. */
export function sequenceTime(now = gsap.ticker.time) {
  if (sequence.preview !== null && sequence.preview !== undefined) return sequence.preview;
  if (sequence.name === 'scroll') return scrollClock();
  if (sequence.name === 'page') return pageClock();
  return now - sequence.start;
}
export function scrollClock() {
  return (window.scrollY - heroHold.start) / Math.max(1, window.innerHeight);
}
/* The Landing page tab's clock: window heights of scroll from the page's top. */
export function pageClock() {
  return window.scrollY / Math.max(1, window.innerHeight);
}
/* The page's whole scroll, in the same units (the tab's default length). */
export function pageLength() {
  return Math.max(0.5, (document.documentElement.scrollHeight - window.innerHeight) / Math.max(1, window.innerHeight));
}
/* Its preview scrolls the page itself, so everything on it plays as it does; the clock stays live. */
registerSequence('page', {
  start() {
    sequence.name = 'page';
    sequence.duration = pageLength();
    sequence.preview = null;
    return { duration: sequence.duration };
  },
  seek(time) {
    const y = Math.max(0, time) * window.innerHeight;
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
    else window.scrollTo(0, y);
  },
  end() {},
});
/* Puts the timeline on the Landing page (main.js, on the index). */
export function startPageSequence() {
  sequence.name = 'page';
  sequence.start = gsap.ticker.time;
  sequence.duration = null;
  sequence.preview = null;
}
export function startPreview(name) { return previewApi.start(name); }
export function seekPreview(time) { previewApi.seek(time); }
export function endPreview() { previewApi.end(); }
// Before (or without) init (2026-12-12: the simplified hero never starts this module), previews
// still reach the sequences other modules registered (the Intro and Portfolio tabs); else the
// effects timeline couldn't scrub at all.
const externalPreview = () => {
  let external = null;
  return {
    start(name) {
      if (external) { external.end(); external = null; }
      const api = externalSequences[name];
      const result = api ? api.start() : null;
      if (!result) return null;
      external = api;
      return { duration: result.duration ?? null, video: false };
    },
    seek(time) { if (external) external.seek(time); },
    end() { if (external) { external.end(); external = null; } },
  };
};
let previewApi = externalPreview();

/* Frame lock, for the tuning panel: holds her on one frame (counted from 0) until released, so
   effects can be edited against a still picture. While locked nothing else moves the playhead
   (menu, hover, awaken, following); releasing hands it back as the page wants it. */
// The hold (the hero's pin, see scrollPin): `progress` 0 to 1 through it, 1 once past. Also sent
// as `hero:hold` on document ({ progress }) whenever it changes, for the foreground effects that
// play while she turns her head.
// `start` and `length` are the hold's place in the page's scroll, px (for the sweeps' scroll
// distance, which can run on past the hold).
export const heroHold = { progress: 0, start: 0, length: 0 };

// The hero's foreground (title and tagline in the hero; scroll indicator and side lines on their
// own layer above the cover) is let go by the hold as
// gradually as the picture and the cover: `shift` is how far below the hero box's own place it is
// drawn, px (hero-lines.js adds it to the foreground's layer, .hero-front).
export const heroFront = { shift: 0 };
// The title's parallax against the picture (2026-11-29): `relative` is how far the name has moved
// on screen relative to the picture, px (negative: up), 0 at rest; hero-glitch.js moves the
// visor reflection with it (reflectFollow).
export const heroTitleMotion = { relative: 0 };

// Her turn on the way up (see scrollFaceAtTop): `active` while she turns from scrollFaceFrom (or
// the frame she started from) to the facing frame, `progress` 0 to 1 through it, by frame;
// ascii-sweep.js ties its front to it (turnSweepOn).
export const heroTurn = { active: false, progress: 0 };

// The sweeps on the way up (see sweepReturnOn); ascii-sweep.js and pixel-sweep.js read it each tick.
export const heroReturn = {
  returning: false, // the page last scrolled up
  reveal: 0, // 0 while she is covered, 1 with the cover line at the mark (on the way up)
  // The most of the sweep that may still show on the way up (1 all of it).
  get returnProgress() {
    if (!this.returning || params.sweepReturnOn === false) return 1;
    const left = Math.min(1, Math.max(0, Number(params.sweepReturnLeft) || 0));
    return 1 - this.reveal * (1 - left);
  },
};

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

export function init() {
  const video = document.querySelector('#myVideo');
  if (!video) return;

  const metadata = new Promise((resolve) => {
    if (video.readyState >= 1) resolve();
    else video.addEventListener('loadedmetadata', resolve, { once: true });
  });

  // Only call once metadata has loaded; the frame is held inside the video's length.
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
  // While a page is open over the index (core/site.js) nothing is sought: the motion logic runs
  // on (cheap), and the newest time asked for is sought once the index shows again.
  let heldTime = null;
  onSitePause((paused) => {
    if (paused || heldTime === null) return;
    const time = heldTime;
    heldTime = null;
    seekTo(time);
  });
  const seekTo = (time) => {
    if (!Number.isFinite(time)) return;
    if (site.paused) {
      heldTime = time;
      return;
    }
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

    // Scroll (see scrollOn): `scrollProgress` is the hero's ScrollTrigger progress, 0 at the top.
    // While the hero is scrolled, the scroll owns the playhead. Scrolling down plays it forward
    // from `anchor` (where it was when that began, at progress `start`) toward scrollTo; `eased`
    // is the progress after the scrub and `reached` the furthest so far (scrolling down never
    // plays her backward). Scrolling up scrubs her forward as the hero comes back into view
    // (`back`: from scrollFaceFrom, or the frame on screen, forward to scrollFaceTo at
    // scrollReturnAt shown), then lets go: she finishes the turn, holds, and the idle drift takes over.
    // `speed` is the signed playback speed; `returned` stays set after letting go until the page
    // scrolls down again.
    let scrollProgress = 0;
    let turningAway = false; // the way up's turn away is playing (see scrollFaceAwayOn): the cursor can't interrupt it
    const scroll = { active: false, anchor: 0, velocity: 0, eased: 0, reached: 0, speed: 0, start: 0, back: null, returned: false };
    const scrollEndTime = () => Math.min(parseTimecode(params.scrollTo) ?? Infinity, (lastFrame() + 0.5) / FPS);
    const scrollWanted = () => params.scrollOn !== false && scrollProgress > 0.0005 && started && !menuOpen
      && frameLock.frame === null && mode !== 'preview' && !scroll.returned;
    const returnAt = () => Math.min(1, Math.max(0, Number(params.scrollReturnAt ?? 0.8)));
    const faceLead = () => Math.min(1, Math.max(0, Number(params.scrollFaceLead) || 0));
    // How far the hero has come back into view, from the scroll position: 0 as the section over
    // it starts to uncover it, 1 when it's fully back; below 0 while still covered (in hero
    // heights). From the page's own position, since a covered hero has no visible share to read.
    const heroReveal = () => {
      const height = hero ? hero.offsetHeight : 0;
      if (!returnTrigger || height <= 0) return heroShown();
      // The section starts under the hero plus the pin's length (the hold).
      const pin = pinTrigger ? Math.max(0, Number(params.scrollPin) || 0) * window.innerHeight : 0;
      return (returnTrigger.start + pin + height - window.scrollY) / height;
    };
    // The way up's end on the reveal measure: the page's top (scrollFaceAtTop), else returnAt.
    const atTop = () => params.scrollFaceAtTop !== false;
    const backEnd = () => {
      if (!atTop()) return returnAt();
      const height = hero ? hero.offsetHeight : 0;
      if (!returnTrigger || height <= 0) return returnAt();
      const pin = pinTrigger ? Math.max(0, Number(params.scrollPin) || 0) * window.innerHeight : 0;
      return (returnTrigger.start + pin + height) / height; // heroReveal() with the page at 0
    };
    const scrollTarget = () => {
      let ease = gsap.parseEase(params.scrollEase || 'none');
      if (typeof ease !== 'function') ease = (p) => p;
      if (scroll.back) {
        // The way up: from b.from (scrollFaceFrom, or the frame on screen) at reveal b.shown to
        // scrollFaceTo as the hero comes back to returnAt.
        const b = scroll.back;
        let faceEase = gsap.parseEase(params.scrollFaceEase || 'none');
        if (typeof faceEase !== 'function') faceEase = (p) => p;
        const span = backEnd() - b.shown;
        const p = span < 0.001 ? 1 : (b.eased - b.shown) / span;
        return b.from + (b.to - b.from) * faceEase(Math.min(1, Math.max(0, p)));
      }
      const end = scrollEndTime();
      if (end <= scroll.anchor) return scroll.anchor; // already past the end: hold
      // Taken over near the end of the range (scrolling down from below it): play out to the end.
      const span = 1 - scroll.start;
      const p = span < 0.001 ? 1 : (scroll.reached - scroll.start) / span;
      return scroll.anchor + (end - scroll.anchor) * ease(Math.min(1, Math.max(0, p)));
    };
    const scrollTick = (time, deltaMs) => {
      if (!scroll.active || !Number.isFinite(video.duration)) return;
      const dt = Math.min(0.1, deltaMs / 1000);
      if (dt <= 0) return;
      // Back at the top: let go (on the way up in sync, she settles onto the facing frame and holds;
      // otherwise, a jump the way up didn't catch, she plays home).
      if (scrollProgress <= 0.0005) {
        releaseScroll(scroll.back && atTop() ? 'face' : true);
        return;
      }
      // The scrub: the eased value chases the scroll's.
      const scrub = Math.max(0, Number(params.scrollScrub) || 0);
      const k = scrub > 0 ? 1 - Math.exp(-dt / scrub) : 1;
      if (scroll.back) {
        const b = scroll.back;
        b.eased += (heroReveal() - b.eased) * k;
        b.reached = Math.max(b.reached, b.eased); // the way up only ever plays one way
        b.eased = b.reached;
        // The hero back to returnAt in view (the page itself, not the eased value): let go,
        // and she finishes the turn on her own and holds. In sync to the top, only the top lets go.
        if (!atTop() && heroReveal() >= returnAt() - 0.001) {
          releaseScroll('face');
          return;
        }
      } else {
        scroll.eased += (scrollProgress - scroll.eased) * k;
        scroll.reached = Math.max(scroll.reached, scroll.eased);
      }
      const goal = scrollTarget();
      if (scroll.back) turnAt(scroll.back);
      const distance = goal - playhead.time;
      // Within ScrollyVideo's frameThreshold: rest there (its video pauses).
      if (Math.abs(distance) < 0.001) {
        scroll.speed = 0;
        scroll.velocity = 0;
        return;
      }
      // ScrollyVideo's playback rate: distance x gain, between natural speed and the top speed,
      // here eased so it never jolts from one speed to another (and eases in from a standstill,
      // gentler on the way up: scrollBackAccel).
      const top = Math.max(0.1, Number(params.scrollMaxSpeed) || 8);
      const low = Math.min(top, Math.max(0, Number(params.scrollMinSpeed ?? 1)));
      // On the way up, with a settle, she slows to a stop on the frame (no floor; see scrollBackSettle).
      const settle = scroll.back ? Math.max(0, Number(params.scrollBackSettle) || 0) : 0;
      const size = settle > 0
        ? Math.min(top, Math.abs(distance) / settle)
        : Math.min(top, Math.max(low, Math.abs(distance) * Math.max(0.1, Number(params.scrollGain) || 4)));
      const wanted = Math.sign(distance) * size;
      const accel = Math.max(0, Number(scroll.back ? params.scrollBackAccel : params.scrollAccel) || 0);
      scroll.speed += (wanted - scroll.speed) * (accel > 0 ? 1 - Math.exp(-dt / accel) : 1);
      // Never past the goal, and never the wrong way (a speed still easing out of the other direction).
      let step = scroll.speed * dt;
      if (Math.sign(step) !== Math.sign(distance)) step = 0;
      if (Math.abs(step) > Math.abs(distance)) step = distance;
      scroll.velocity = step / dt;
      playhead.time = Math.max(0, Math.min((lastFrame() + 0.5) / FPS, playhead.time + step));
      seek();
      if (scroll.back) turnAt(scroll.back);
    };
    // Her turn's progress (heroTurn), from `from` to `to` by the frame on screen.
    // Only a turn that began with her covered (from scrollFaceFrom) counts: turning around with
    // her still in view (a partial scroll) is no turn for the sweep (Jesse).
    const turnAt = ({ from, to, covered }) => {
      if (!covered) { heroTurn.active = false; return; }
      heroTurn.active = true;
      heroTurn.progress = Math.abs(to - from) < 1e-4 ? 1 : Math.min(1, Math.max(0, (playhead.time - from) / (to - from)));
    };
    const endTurn = () => { heroTurn.active = false; };
    const stopScroll = () => {
      if (!scroll.active) return;
      scroll.active = false;
      scroll.back = null;
      endTurn();
      gsap.ticker.remove(scrollTick);
    };
    // Let go of the scroll. home: she plays back on her own to `anchor`, where she was when the
    // scroll began (in the idle drift's range), at scrollHomeSpeed, then following leads;
    // otherwise following leads from where she is.
    // 'face': the way up's end; she plays on to scrollFaceTo, holds scrollFaceHold, then follows.
    const releaseScroll = (home = false) => {
      if (!scroll.active) return;
      const back = scroll.back;
      const leaving = Math.abs(scroll.velocity || 0); // her speed as the scroll lets go
      stopScroll();
      scroll.returned = scrollProgress > 0.0005; // stays let go until the page scrolls down
      if (home === 'face' && back) {
        mode = 'held';
        const to = back.to;
        const distance = Math.abs(to - playhead.time);
        const hold = Math.max(0, Number(params.scrollFaceHold) || 0);
        beginMove(playhead.time, to);
        tween = gsap.timeline({ onComplete: () => { tween = null; startFollow(); } });
        if (distance >= 0.5 / FPS) {
          // Carries on at the speed she had and eases out onto the frame (power2.out starts at twice
          // the average speed), so the hand-off at the top never restarts her.
          const settleBack = Math.max(0, Number(params.scrollBackSettle) || 0);
          const duration = settleBack > 0
            ? Math.min(4, Math.max(0.15, (2 * distance) / Math.max(leaving, 0.05)))
            : distance;
          // The turn's last part (heroTurn) carries on with her, then ends.
          tween.to(playhead, { time: to, duration, ease: 'power2.out', onUpdate: () => { seek(); turnAt({ ...back, to }); } });
          tween.call(endTurn);
        }
        tween.to({}, { duration: hold });
        // The turn away (scrollFaceAwayOn): back to her side profile, uninterrupted by the cursor.
        const away = parseTimecode(params.scrollFaceAwayTo);
        if (params.scrollFaceAwayOn !== false && away !== null && Math.abs(away - to) >= 0.5 / FPS) {
          const speed = Math.max(0.05, Number(params.scrollFaceAwaySpeed) || 1);
          tween.call(() => { turningAway = true; beginMove(to, away); });
          tween.to(playhead, { time: away, duration: Math.abs(away - to) / speed, ease: 'none', onUpdate: seek });
          tween.call(() => { turningAway = false; });
        }
        return;
      }
      const distance = Math.abs(playhead.time - scroll.anchor);
      if (!home || distance < 1.5 / FPS) { startFollow(); return; }
      mode = 'held';
      beginMove(playhead.time, scroll.anchor);
      tween = gsap.to(playhead, {
        time: scroll.anchor,
        duration: distance / Math.max(0.1, Number(params.scrollHomeSpeed) || 1),
        ease: params.scrollHomeEase || 'power2.out',
        onUpdate: seek,
        onComplete: () => { tween = null; startFollow(); },
      });
    };
    // The scroll turns: up starts the way back from the frame on screen; down starts a new way
    // forward from it, mapped from the progress at that moment to the end.
    const scrollTurn = (direction) => {
      if (!scroll.active) return;
      if (direction < 0 && !scroll.back) {
        const reveal = heroReveal();
        if (reveal >= backEnd() - 0.001) { releaseScroll(true); return; }
        const to = parseTimecode(params.scrollFaceTo) ?? playhead.time;
        if (reveal <= 0.002 && !params.scrollFaceJump) {
          // Still covered, no jump: from the frame she is on, scrubbed from the lead point.
          const start = -faceLead();
          const now = Math.max(start, reveal);
          scroll.back = { from: playhead.time, to, shown: start, eased: now, reached: now, covered: true };
        } else if (reveal <= 0.002) {
          // Still covered: put her on scrollFaceFrom, unseen, and scrub from the lead point.
          const from = Math.min(parseTimecode(params.scrollFaceFrom) ?? playhead.time, to);
          playhead.time = from;
          scroll.speed = 0;
          seek();
          const start = -faceLead();
          const now = Math.max(start, reveal);
          scroll.back = { from, to, shown: start, eased: now, reached: now, covered: true };
        } else {
          // Partly in view: from the frame on screen, no jump.
          scroll.back = { from: playhead.time, to, shown: reveal, eased: reveal, reached: reveal, covered: false };
        }
        beginMove(scroll.back.from, to);
      } else if (direction > 0 && scroll.back) {
        scroll.back = null;
        scroll.anchor = playhead.time;
        scroll.start = Math.min(1, Math.max(0, scrollProgress));
        scroll.eased = scroll.start;
        scroll.reached = scroll.start;
        beginMove(scroll.anchor, scrollEndTime());
      }
    };
    const enterScroll = () => {
      // (Not while the effects timeline previews a sequence: a scroll would take the playhead
      // and the sequence's name from it, hiding the timeline's playhead.)
      if (scroll.active || previewMotion.active || !scrollWanted()) return;
      if (tween) tween.kill();
      tween = null;
      turningAway = false; // scrolling takes her over, the turn away included
      heroTurn.active = false;
      stopFollow();
      endSteer();
      hovering = false; // a hover in progress is dropped, not played back
      mode = 'scroll';
      scroll.active = true;
      scroll.back = null;
      scroll.anchor = playhead.time;
      scroll.velocity = 0;
      scroll.start = Math.min(1, Math.max(0, scrollProgress));
      scroll.eased = scroll.start;
      scroll.reached = scroll.start;
      scroll.speed = 0;
      beginMove(scroll.anchor, scrollEndTime());
      beginSequence('scroll');
      gsap.ticker.add(scrollTick);
    };

    const startFollow = () => {
      turningAway = false;
      heroTurn.active = false;
      if (frameLock.frame !== null) return;
      if (scrollWanted()) { enterScroll(); return; }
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
      stopScroll();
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
      turningAway = false;
      heroTurn.active = false;
      stopFollow();
      stopScroll();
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
    // The nav's toggle on a page open over the index doesn't reach the video; the last state
    // asked for there is applied when the index shows again.
    let menuWhilePaused = null;
    onSitePause((paused) => {
      if (paused || !menuWhilePaused) return;
      const event = menuWhilePaused;
      menuWhilePaused = null;
      if (event.detail.open !== menuOpen) onMenuToggle(event);
    });
    const onMenuToggle = (event) => {
      if (site.paused) {
        menuWhilePaused = event;
        return;
      }
      menuOpen = event.detail.open;
      if (!started) return;
      if (previewMotion.active) endPreview(); // the menu takes the playhead back
      goTo(0, menuOpen ? hold : () => awaken(true), menuOpen ? 'rewind' : undefined);
    };

    // The menu's idle: breathe between frame 0 and breatheTo (see params), or hold frame 0.
    // Each cycle restarts the sequence's clock, so effects keyed to it repeat with every breath.
    const breatheEnd = () => Math.min(lastFrame() / FPS, parseTimecode(params.breatheTo) ?? 22.5 / FPS);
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

    // Back to the top (topTakeoverOn): on the way up, once the cover edge has come down past
    // topTakeoverAt of the scroll indicator, the page glides the rest of the way to the top. It
    // fires at the crossing (the edge going from above the mark to below it while scrolling up),
    // not merely below it: with the hero scrolled away the indicator is above the screen and the
    // pinned cover's edge is below it long before they meet.
    const indicatorEl = document.querySelector('.scroll-indicator');
    let lastScrollY = window.scrollY;
    let lastSide = 0; // the cover edge against the indicator's mark: -1 above it, 1 below
    let takingOver = false;
    const glideToTop = () => {
      takingOver = true;
      let ease = gsap.parseEase(params.topGlideEase || 'power2.inOut');
      if (typeof ease !== 'function') ease = (x) => x;
      const duration = Math.max(0.1, Number(params.topGlide) || 1.2);
      if (lenis) {
        lenis.scrollTo(0, { duration, easing: ease, lock: true, force: true, onComplete: () => { takingOver = false; } });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        gsap.delayedCall(duration, () => { takingOver = false; });
      }
    };
    const onPageScroll = () => {
      const y = window.scrollY;
      // The project gallery's loop moved the scroll back a set (site.shifting): no direction or
      // crossing (the scroll indicator is placed a frame later, so the cover's edge seemed to pass it).
      if (site.shifting) {
        lastScrollY = y;
        return;
      }
      const up = y < lastScrollY;
      const down = y > lastScrollY;
      lastScrollY = y;
      const coverEl = document.querySelector('.statement');
      if (!coverEl || !indicatorEl) return;
      const r = indicatorEl.getBoundingClientRect();
      const share = Math.min(1, Math.max(0, Number(params.topTakeoverAt) || 0));
      const side = coverEl.getBoundingClientRect().top >= r.top + r.height * share ? 1 : -1;
      const crossed = lastSide === -1 && side === 1; // the edge passing down the mark
      lastSide = side;
      // How far the cover line has come down the screen toward the mark (0 at the screen's top).
      const markY = r.top + r.height * share;
      heroReturn.reveal = markY > 1 ? Math.min(1, Math.max(0, coverEl.getBoundingClientRect().top / markY)) : 0;
      if (up) heroReturn.returning = true;
      else if (down) heroReturn.returning = false;
      if (takingOver || !up || !crossed || y <= 1 || params.topTakeoverOn === false) return;
      glideToTop();
    };
    window.addEventListener('scroll', onPageScroll, { passive: true });

    // The hold's progress, shared (heroHold) and announced (`hero:hold`) when it changes.
    // The section after the hero, which rises over it once the pin ends (see the parallax below):
    // the statement section (which holds the field carousel).
    const cover = document.querySelector('.statement');
    // During the hold the section beneath is carried along with the hero, so it stays at the
    // picture's bottom edge (Jesse: the hold must not push it down); it is moved up by the part of
    // the hold still to come, 0 once the hold is over. ScrollTrigger measures with transforms, so
    // it is taken off for every refresh (refreshInit) and put back after (refresh).
    // The cover's rise above the picture's bottom, at s px of scroll from the top: it crawls at
    // k (holdCrawl) of the scroll's speed, then from s = a speeds up along a smoothstep over L
    // (holdRelease) to the page's speed at s = b, where it meets its own layout place (its rise is
    // then s - P, P the hold's length): k b + (1 - k) L / 2 = b - P gives b = P / (1 - k) + L / 2.
    // Its lift (how far above its layout place) is P - s + rise.
    let liftLength = 0;
    // The release's speed curve (holdReleaseEase), integrated once per ease into a table: F(u) is
    // the distance covered at u of the release (speed ramping 0 to 1 along the ease), I = F(1).
    // The smoothstep gives F = u^3 - u^4 / 2, I = 1/2 (the original curve).
    const releaseCurve = { name: null, F: null, I: 0.5, N: 128 };
    const releaseTable = () => {
      const name = params.holdReleaseEase || 'smooth';
      if (releaseCurve.name === name) return releaseCurve;
      const smooth = (u) => u * u * (3 - 2 * u);
      let e = name === 'smooth' ? smooth : gsap.parseEase(name);
      if (typeof e !== 'function') e = smooth;
      const N = releaseCurve.N;
      const F = new Float32Array(N + 1);
      let acc = 0;
      for (let i = 1; i <= N; i++) {
        const u0 = (i - 1) / N;
        const u1 = i / N;
        acc += (e(u0) + 4 * e((u0 + u1) / 2) + e(u1)) / (6 * N); // Simpson
        F[i] = acc;
      }
      releaseCurve.name = name;
      releaseCurve.F = F;
      releaseCurve.I = Math.max(0.02, acc);
      return releaseCurve;
    };
    const releaseF = (u) => {
      const { F, N } = releaseTable();
      const x = Math.min(1, Math.max(0, u)) * N;
      const i = Math.floor(x);
      return i >= N ? F[N] : F[i] + (F[i + 1] - F[i]) * (x - i);
    };
    const releaseSpan = () => {
      // The hold's length from the window's height now, not liftLength (set on the pin's updates):
      // after a resize the triggers measured with the old height (2026-12-01, Jesse: resizing
      // broke things; the section's lift ran 106 px long at 1600 x 900 to 1200 x 800).
      const P = pinTrigger ? Math.max(0, Number(params.scrollPin) || 0) * window.innerHeight : 0;
      const k = Math.min(0.5, Math.max(0, Number(params.holdCrawl) || 0));
      const I = releaseTable().I;
      // The crawl's late start (holdCrawlDelay d, then a smoothstep up to speed over w): it falls
      // D = d + w / 2 behind a crawl from the top, which the release makes up.
      let d = Math.min(1, Math.max(0, Number(params.holdCrawlDelay) || 0)) * P;
      let w = Math.min(1, Math.max(0, Number(params.holdCrawlIn) || 0)) * P;
      let L = Math.max(0, Number(params.holdRelease) || 0) * window.innerHeight;
      // Meeting its layout place at b: k (b - D) + (1 - k) L I = b - P.
      const solve = () => (P - k * (d + w / 2)) / (1 - k) + L * I;
      let b = solve();
      if (b - L < 0) { L = Math.max(0, P / ((1 - k) * (1 - I))); d = 0; w = 0; b = Math.max(L, solve()); } // the ramp can't start before the top
      // The crawl must be up to speed before the release begins.
      if (d + w > b - L) {
        const fit = Math.max(0, b - L) / Math.max(1e-6, d + w);
        d *= fit; w *= fit;
        b = solve();
      }
      return { P, k, L, a: b - L, b, d, w, I };
    };
    // The crawl's distance by s (speed 0 before d, smoothstep up to 1 over w, then 1).
    const crawlDistance = (s, d, w) => {
      if (s <= d) return 0;
      if (w <= 0 || s >= d + w) return s - d - w / 2;
      const u = (s - d) / w;
      return w * (u * u * u - (u * u * u * u) / 2);
    };
    const coverRise = (s) => {
      const { P, k, L, a, b, d, w } = releaseSpan();
      const overlap = Math.max(0, Number(params.coverOverlap) || 0) * (hero ? hero.offsetHeight : 0);
      if (s >= b) return s - P;
      if (s <= a || L <= 0) return k * crawlDistance(s, d, w) + overlap;
      const u = (s - a) / L;
      const F = releaseF(u);
      return k * crawlDistance(s, d, w) + (1 - k) * L * F + overlap * (1 - F / releaseTable().I);
    };
    // Never while ScrollTrigger measures (refreshInit to refresh): a trigger refreshed after the
    // lift is put back (a pin created later, as the carousel's, or any onUpdate during the refresh)
    // would measure the lifted place instead of the layout one.
    let measuring = false;
    const liftCover = () => {
      if (!cover || measuring) return;
      const s = pinTrigger ? Math.max(0, window.scrollY - pinTrigger.start) : liftLength;
      const lift = liftLength - s + coverRise(s); // how far above its layout place, px
      cover.style.transform = lift > 0.01 ? `translate3d(0, ${(-lift).toFixed(2)}px, 0)` : '';
    };
    const unliftCover = () => { if (cover) cover.style.transform = ''; };
    ScrollTrigger.addEventListener('refreshInit', () => { measuring = true; unliftCover(); });
    ScrollTrigger.addEventListener('refresh', () => { measuring = false; liftCover(); });

    const setHold = (value) => {
      const progress = Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000;
      liftLength = pinTrigger ? Math.max(0, pinTrigger.end - pinTrigger.start) : 0;
      heroHold.start = pinTrigger ? pinTrigger.start : 0;
      heroHold.length = liftLength;
      if (progress === heroHold.progress) { liftCover(); return; }
      heroHold.progress = progress;
      liftCover();
      document.dispatchEvent(new CustomEvent('hero:hold', { detail: { progress } }));
    };

    // The hero's scroll: progress 0 at the top to 1 at scrollEnd. Leaving the top hands the
    // playhead to the scroll (see enterScroll); rebuilt when its settings change.
    const hero = document.querySelector('.landing-container');
    let scrollTrigger = null;
    let pinTrigger = null;
    let returnTrigger = null;
    let parallaxTrigger = null;
    let coverTrigger = null;
    let liftTrigger = null;
    let parallaxEl = null;
    // Share of the hero's height on screen, from the top, and not yet covered by that section.
    const heroShown = () => {
      const r = hero.getBoundingClientRect();
      if (r.height <= 0) return 0;
      const coverTop = cover ? cover.getBoundingClientRect().top : Infinity;
      return Math.max(0, Math.min(r.bottom, window.innerHeight, coverTop) - Math.max(r.top, 0)) / r.height;
    };
    // Parallax (see parallaxOn): the picture moves down inside the hero box at a steady rate per
    // pixel of scroll, the old trigger's: yPercent of the picture's height over the scroll from the
    // box's top at the screen's bottom to its bottom at the screen's top (window plus box height).
    const parallaxRate = () => {
      if (params.parallaxOn === false || !hero) return 0;
      const box = hero.offsetHeight;
      const range = window.innerHeight + box;
      const shift = (Math.max(0, Number(params.parallaxYPercent) || 0) / 100) * Math.max(0, Number(params.parallaxPicture) || 1) * box;
      return range > 0 ? Math.min(0.95, shift / range) : 0;
    };
    // Share of a hero height scrolled past the pin's end by the time the picture itself has
    // travelled `travel` hero heights (her eyes reaching the top edge), at most 1.
    const scrollForTravel = (travel) => {
      if (travel <= 0) return 0;
      return Math.min(1, travel / Math.max(0.05, 1 - parallaxRate()));
    };
    const clearParallax = () => {
      if (parallaxTrigger) parallaxTrigger.kill();
      parallaxTrigger = null;
      if (parallaxEl) parallaxEl.style.transform = '';
      parallaxEl = null;
      heroFront.shift = 0;
      heroTitleMotion.relative = 0;
      const title = hero?.querySelector('.title-container');
      if (title) title.style.translate = '';
      hero?.querySelectorAll('.intro-title-container, .secondary-title').forEach((el) => { el.style.translate = ''; });
      if (coverTrigger) coverTrigger.kill();
      if (liftTrigger) liftTrigger.kill();
      liftTrigger = null;
      liftLength = 0;
      unliftCover();
      coverTrigger = null;
      setHeroCovered(false);
    };
    let scrollKey = '';
    const makeScrollTrigger = () => {
      const key = `${params.scrollOn !== false}|${params.scrollPin}|${params.scrollOut}|${params.scrollIntoParallax}|${params.parallaxOn}|${params.parallaxYPercent}|${params.parallaxPicture}|${params.scrollFaceLead}`;
      if (key === scrollKey) return;
      const first = scrollKey === '';
      scrollKey = key;
      if (scrollTrigger) scrollTrigger.kill();
      if (pinTrigger) pinTrigger.kill();
      if (returnTrigger) returnTrigger.kill();
      clearParallax();
      scrollTrigger = null;
      pinTrigger = null;
      returnTrigger = null;
      scrollProgress = 0;
      if (!hero || params.scrollOn === false) {
        stopScroll();
        if (!first) ScrollTrigger.refresh();
        return;
      }
      const pinLength = () => Math.max(0, Number(params.scrollPin) || 0) * window.innerHeight;
      // Pinned first and with priority, so the sections below (the statement's own pin) measure
      // after the space it adds.
      if (pinLength() > 0) {
        pinTrigger = ScrollTrigger.create({
          trigger: hero,
          start: 'top top',
          end: () => `+=${pinLength()}`,
          pin: true,
          // The hold (Jesse, 2026-11-27): the page waits here while she turns her head and the
          // foreground effects play (heroHold.progress, `hero:hold`); the section beneath rises over
          // her only after it, with the parallax.
          pinSpacing: true,
          onUpdate: (self) => setHold(self.progress),
          onRefresh: (self) => setHold(self.progress),
          refreshPriority: 1,
        });
      }
      // Measured on the pin's spacer when pinned: ScrollTrigger places a trigger whose element is
      // pinned by another after that pin, so the hero itself would only start at the pin's end.
      scrollTrigger = ScrollTrigger.create({
        trigger: pinTrigger ? pinTrigger.spacer || hero.parentElement : hero,
        start: 'top top',
        // With a hold, the head turn runs over the hold and on into the parallax by
        // scrollIntoParallax of the hero's height (0: it ends as the hold does). Without one, it
        // plays on while the hero scrolls away, until the picture itself has travelled scrollOut
        // (her eyes near the top edge).
        end: () => `+=${pinLength() > 0
          ? pinLength() + Math.max(0, Number(params.scrollIntoParallax) || 0) * hero.offsetHeight
          : scrollForTravel(Math.max(0, Number(params.scrollOut) || 0)) * hero.offsetHeight}`,
        refreshPriority: 1,
        onUpdate: (self) => {
          scrollProgress = self.progress;
          if (self.direction > 0) scroll.returned = false;
          if (scrollProgress <= 0.0005) scroll.returned = false;
          if (scrollProgress > 0.0005 && !scroll.active && self.direction > 0) enterScroll();
        },
        onRefresh: (self) => { scrollProgress = self.progress; },
      });
      scrollProgress = scrollTrigger.progress;
      // From the top until the hero has fully left the screen: turns the scroll around (up plays
      // her in reverse, see scrollTurn), and takes the playhead back on the way down when the page
      // is scrolled down from below the scroll's own range.
      returnTrigger = ScrollTrigger.create({
        trigger: pinTrigger ? pinTrigger.spacer || hero.parentElement : hero,
        start: 'top top',
        // (plus the way up's lead, so it starts while the hero is still covered)
        end: () => `+=${pinLength() + hero.offsetHeight * (1 + faceLead())}`,
        onUpdate: (self) => {
          if (scroll.active) scrollTurn(self.direction);
          else if (self.direction > 0) {
            scroll.returned = false;
            if (scrollWanted()) enterScroll();
          }
        },
      });
      // Parallax (Jesse's case study header, see parallaxOn): after the hold the hero box scrolls
      // with the page and the picture inside it (the video and its canvases, clipped by the box)
      // rises on screen at v = 1 - parallaxRate() of the page's speed. The release is gradual (Jesse),
      // over the cover's release window (releaseSpan: a to b): still before a, speeding up along
      // the same smoothstep to v by b, then steady. The picture is placed against wherever the box
      // is (held by the pin, then scrolling), so the pin's own sudden let go never shows. The cover
      // speeds up at least as fast (k + (1 - k) x the curve against v x the curve), so no gap opens.
      // Transforms leave layout alone.
      const picture = hero.querySelector('.intro-video-container');
      // Rise on screen at sc px of scroll from the top, for a layer whose final speed is v of the
      // page's: still before the release window (releaseSpan: a to b), speeding up along the
      // cover's smoothstep, then steady at v.
      const riseAt = (sc, v) => {
        const { L, a, b, I } = releaseSpan();
        if (sc <= a) return 0;
        if (sc >= b || L <= 0) return v * (L * I + sc - b);
        return v * L * releaseF((sc - a) / L);
      };
      const titleEl = hero.querySelector('.title-container');
      const nameEl = hero.querySelector('.intro-title-container');
      const taglineEl = hero.querySelector('.secondary-title');
      if (pinTrigger) {
        if (picture && parallaxRate() > 0) parallaxEl = picture;
        const place = (self) => {
          const sc = Math.max(0, self.scroll() - self.start);
          const boxTop = hero.getBoundingClientRect().top;
          // The picture at its parallax speed.
          if (parallaxEl) {
            const off = -riseAt(sc, 1 - parallaxRate()) - boxTop; // against the box
            parallaxEl.style.transform = Math.abs(off) > 0.01 ? `translate3d(0, ${off.toFixed(2)}px, 0)` : '';
          }
          // The foreground at the picture's speed, or frontSpeed: its layer (.hero-front) adds this
          // to the box's place.
          const frontV = params.frontWithPicture !== false ? 1 - parallaxRate() : Math.min(1, Math.max(0, Number(params.frontSpeed) || 0));
          const shift = -riseAt(sc, frontV) - boxTop;
          heroFront.shift = Math.abs(shift) > 0.01 ? shift : 0;
          // The title and tagline, in the hero under the cover, move with the same shift.
          if (titleEl) titleEl.style.translate = heroFront.shift ? `0 ${heroFront.shift.toFixed(2)}px` : '';
          // Their own layers (titleLayersOn): each placed by the difference between its own rise and
          // the container's, so the name and tagline move at their own speeds.
          const own = (el, key) => {
            if (!el) return;
            const speed = Math.min(1.5, Math.max(0, Number(params[key])));
            const extra = params.titleLayersOn === false || !Number.isFinite(speed) ? 0 : riseAt(sc, frontV) - riseAt(sc, speed);
            el.style.translate = Math.abs(extra) > 0.01 ? `0 ${extra.toFixed(2)}px` : '';
          };
          own(nameEl, 'titleSpeed');
          own(taglineEl, 'taglineSpeed');
          // The name against the picture: its own rise less the picture's (see heroTitleMotion).
          const nameSpeed = params.titleLayersOn === false ? frontV : Math.min(1.5, Math.max(0, Number(params.titleSpeed) || 0));
          heroTitleMotion.relative = -(riseAt(sc, nameSpeed) - riseAt(sc, 1 - parallaxRate()));
        };
        parallaxTrigger = ScrollTrigger.create({
          trigger: pinTrigger.spacer || hero.parentElement,
          start: 'top top',
          end: () => `+=${Math.max(pinLength(), releaseSpan().b) + hero.offsetHeight * 2}`,
          onUpdate: place,
          onRefresh: place,
        });
      }
      // The section's lift after the hold (its crawl's head start), see liftCover.
      if (cover && pinTrigger) {
        liftTrigger = ScrollTrigger.create({
          trigger: pinTrigger.spacer || hero.parentElement,
          start: 'top top',
          end: () => `+=${Math.max(pinLength() + hero.offsetHeight, releaseSpan().b) + 2}`,
          onUpdate: liftCover,
        });
      }
      // Once the section has risen over the whole hero (its top at the screen's top), the hero's
      // canvases stop drawing (core/hero-visibility.js); they start again as it uncovers.
      if (cover) {
        coverTrigger = ScrollTrigger.create({
          trigger: cover,
          start: 'top top',
          end: 'max',
          onToggle: (self) => setHeroCovered(self.isActive),
          onRefresh: (self) => setHeroCovered(self.isActive),
        });
      }
      if (!first) ScrollTrigger.refresh();
    };
    makeScrollTrigger();
    // The cover's timing settings change where its triggers end (releaseSpan().b): re-measure.
    let releaseKey = '';
    rebuild = () => {
      const rk = `${params.holdCrawl}|${params.holdRelease}|${params.holdReleaseEase}|${params.holdCrawlDelay}|${params.holdCrawlIn}|${params.coverOverlap}`;
      if (releaseKey && rk !== releaseKey) ScrollTrigger.refresh();
      releaseKey = rk;
      makeScrollTrigger();
      if (started && mode === 'awaken') awaken();
    };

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
    const hoverAllowed = () => params.hoverTriggerOn !== false && started && !menuOpen && mode !== 'awaken' && mode !== 'preview' && mode !== 'scroll' && !turningAway;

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
        stopScroll();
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
    let scrollPreview = false;
    let external = null; // the sequence previewed, when it is another module's
    previewApi = {
      start(name) {
        if (external) { external.end(); external = null; }
        // A tab switched mid-preview starts the new one without ending the old: the Scroll tab's
        // preview must not carry over, or the next tab's scrub would scroll the page.
        scrollPreview = false;
        if (externalSequences[name]) {
          const result = externalSequences[name].start();
          if (!result) return null;
          external = externalSequences[name];
          return { duration: result.duration ?? null, video: false };
        }
        if (!started || !SEQUENCES.some(({ value }) => value === name)) return null;
        // The Scroll tab previews by scrolling the page itself (its clock is the scroll): nothing
        // is taken over, so the scroll, the parallax and every effect play as they do.
        if (name === 'scroll') {
          scrollPreview = true;
          return { duration: null, video: true, scroll: true };
        }
        if (tween) tween.kill();
        tween = null;
        stopFollow();
        stopScroll();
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
        if (external) { external.seek(time); return; }
        if (scrollPreview) {
          const y = Math.max(0, heroHold.start + time * window.innerHeight);
          if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
          else window.scrollTo(0, y);
          return;
        }
        if (!previewMotion.active) return;
        sequence.preview = Math.max(0, time);
        if (plan) placeAt(sequence.preview);
      },
      end() {
        if (external) { external.end(); external = null; return; }
        if (scrollPreview) { scrollPreview = false; return; }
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

    // whenWoken: the dormant still (hero-dormant.js) holds the Awaken until she is woken.
    Promise.all([metadata, whenPreloaded(), whenWoken()]).then(() => {
      started = true;
      if (menuOpen) goTo(0, hold, 'rewind');
      else awaken();
    });

    return () => {
      if (tween) tween.kill();
      stopFollow();
      stopScroll();
      if (scrollTrigger) scrollTrigger.kill();
      if (returnTrigger) returnTrigger.kill();
      ScrollTrigger.removeEventListener('refreshInit', unliftCover);
      ScrollTrigger.removeEventListener('refresh', liftCover);
      clearParallax();
      if (pinTrigger) pinTrigger.kill();
      document.removeEventListener('menu:toggle', onMenuToggle);
      window.removeEventListener('scroll', onPageScroll);
      document.removeEventListener('hero:hover-release', endHover);
      if (indicator) {
        indicator.removeEventListener('pointerenter', onHoverIn);
        indicator.removeEventListener('pointerleave', onHoverOut);
        indicator.removeEventListener('pointermove', onHoverMove);
      }
      rebuild = () => {};
      replaySequence = () => {};
      previewApi = externalPreview();
      lockApi = { lock: () => {}, release: () => {} };
      frameLock.frame = null;
      previewMotion.active = false;
    };
  });
}
