/**
 * Hero video (experiment)
 * The video never plays; a GSAP tween drives its playhead. Once the preloader hands
 * over, the playhead eases from the start to the rest frame and back, forever.
 * Reverse needs a keyframe on every frame, so the file is an all-keyframe encode.
 *
 * Under prefers-reduced-motion the video holds the rest frame.
 * No-ops when the video isn't on the page.
 *
 * `params` holds the live values; call `update()` after changing them (it restarts
 * the loop from the first frame).
 */

import { gsap } from '../core/setup.js';
import { whenPreloaded } from '../core/utils.js';

const FPS = 30000 / 1001;

/* Timecode (h:mm:ss:ff) to seconds, or null if it isn't a valid timecode. */
export function parseTimecode(timecode) {
  const match = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(String(timecode).trim());
  if (!match) return null;

  const [hours, minutes, seconds, frames] = match.slice(1).map(Number);
  if (minutes > 59 || seconds > 59 || frames >= Math.round(FPS)) return null;
  return hours * 3600 + minutes * 60 + seconds + frames / FPS;
}

export const params = {
  rest: '0:00:04:08', // timecode (h:mm:ss:ff) the playhead runs up to, then turns around
  duration: 4.3, // seconds for each pass (out, then back)
  ease: 'power1.inOut', // gentler than power2.inOut: lower peak speed, softer turnarounds
  hold: 0, // seconds to rest at each end
};

let rebuild = () => {};

/* Restarts the loop with the current `params`. */
export function update() {
  rebuild();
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

  mm.add('(prefers-reduced-motion: reduce)', () => {
    metadata.then(() => { video.currentTime = restTime(); });
  });

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    let tween;
    let started = false;

    const build = () => {
      if (tween) tween.kill();
      tween = gsap.fromTo(
        playhead,
        { time: 0 },
        {
          time: restTime(),
          duration: params.duration,
          ease: params.ease,
          repeat: -1,
          yoyo: true,
          repeatDelay: params.hold,
          onUpdate: () => { video.currentTime = playhead.time; },
        },
      );
    };

    rebuild = () => { if (started) build(); };

    Promise.all([metadata, whenPreloaded()]).then(() => {
      started = true;
      build();
    });

    return () => {
      if (tween) tween.kill();
      rebuild = () => {};
    };
  });
}
