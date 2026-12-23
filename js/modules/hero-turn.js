/**
 * The simplified hero (2026-12-11, Jesse: the Awaken experiments are put aside on the branch
 * archive/awaken-experiments; the hero is now the rise still, then one video scrubbed by the scroll).
 *
 * The video (`#myVideo`, assets/video/visor-new/circuitface-turns-matte.mp4: the scrub file below
 * with her matte packed underneath, see matteOn; made from circuitface-turns-scrub.mp4, Jesse's
 * final-circuitface_woman_slowly_turns.mp4, 1424 x 640, re-encoded with a keyframe every 6 frames,
 * CRF 18, so seeking backward stays quick; 2026-12-11, Jesse: in place of the old Awaken video,
 * gaze-color/gaze-color-2400-scrub.mp4, which stays in its folder) is never played: this module sets its playhead. While
 * the dormant still is up (hero-dormant.js) it holds the first frame, which the still lands on.
 * Once she has landed, the scroll scrubs her turn from `turnFrom` to `turnTo` (frames) over
 * `scrubLength` window heights, trailing it by `scrubSmooth` seconds; scrolling back up turns her
 * back.
 *
 * The scroll after the rise (2026-12-12, Jesse: the hero's layers as parallax, the cover timed
 * with them, easy values to adjust): `coverStart` window heights after the rise the section
 * beneath starts rising from the hero's bottom edge, and it reaches the window's top
 * `coverLength` window heights later. From the same moment each of the hero's layers moves up at
 * its own speed (videoSpeed, titleSpeed, taglineSpeed, indicatorSpeed, linesSpeed). The hero box
 * itself is pinned until the cover has nearly reached the top, then lets go, so the cover carries
 * on at the page's speed with everything below it in its own place.
 *
 * The video is sized and placed (`videoBox()`) so its first frame lies under the still where she
 * lands, at her own size and place (hero-dormant.js stillLanding()); the hero crops it.
 */

import { gsap, ScrollTrigger } from '../core/setup.js';
import { site } from '../core/site.js';
import { stillLanding, riseRange } from './hero-dormant.js';
import { startProgram, whenProgramsDone } from '../core/gl-programs.js';
import { heroPixelRatio } from '../core/render-scale.js';

export const params = {
  // ---- When things happen. Window heights of scroll, counted from the end of the rise. ----
  scrubOn: true, // off: the video holds its first frame
  scrubLength: 1.5, // her turn plays over this much scroll
  scrubSmooth: 0, // seconds the turn trails the scroll (0 follows it exactly)
  scrubEase: 'none', // the turn along the scroll
  turnFrom: 0, // first frame of the turn
  turnTo: 121, // last frame of the turn (the video has 122, 0 to 121)
  coverStart: 0, // the cover (the section beneath) starts rising from the hero's bottom edge
  coverLength: 1.2, // scroll it takes the cover to reach the top of the window
  coverEase: 'none', // the cover's rise along that scroll ('none': steady)
  // The cover's content (its .content-container) waits at zero opacity and fades in once the cover
  // has risen `coverTextAt` of the way to the window's top (2026-12-16, Jesse: the text rode up at the
  // cover's slower speed, so it hides until the cover is nearly there). Played, not scrubbed; it fades
  // back out if the cover drops below that point again. Off: the content always shows.
  coverTextOn: true,
  coverTextAt: 0.4, // share of the cover's rise (0 the hero's bottom edge, 1 the window's top)
  coverTextTime: 0.8, // seconds the fade takes
  coverTextEase: 'power2.out',

  // ---- Parallax. How fast each layer moves up: 1 = with the page, 0 = held still. ----
  parallaxOn: true,
  // The text runs on its own timing, not the cover's (2026-12-12, Jesse, after exoape.com, where the
  // hero text moves with the page from the first pixel of scroll and the picture at half speed).
  textStart: 0, // window heights of scroll from the top of the page before the text starts moving
  titleSpeed: 0.25, // SHUGART
  taglineSpeed: 0.25, // Creative UX UI AI Design
  // These start moving when the cover starts rising (coverStart).
  videoSpeed: 0.3, // the video
  indicatorSpeed: 0.8, // the scroll indicator (above the cover)
  linesSpeed: 1, // the two side lines (above the cover)
  // The video rises with her during the rise (2026-12-12, Jesse: no gap above the video): it moves up
  // by the gap between its top edge and the window's top, spread evenly over the rise, so its top
  // meets the window's top as she lands (she lands that much higher). Off: the video holds still
  // until the rise ends, and the page background shows above it until videoSpeed closes the gap.
  videoLiftOn: true,
  // Her eyes held in the middle of what's visible of the hero (2026-12-12, Jesse): from the end of
  // the rise the video is placed every frame so her eyes (EYES below) sit at `eyesAt` of the visible
  // part, from the window's top down to the cover, in place of videoSpeed. It never moves down from
  // where she landed, so no gap opens above it. Off: the video moves at videoSpeed.
  videoFollowEyes: true,
  eyesAt: 0.5, // 0 the window's top, 0.5 the middle of what's visible, 1 the cover's edge

  // The video drawn through WebGL across the whole hero (2026-12-11, Jesse: redraw it with WebGL,
  // the width to 100%): the frame stays where videoBox() puts it, and past its edges its own edge
  // colours carry on to the hero's sides, so no border shows beside it.
  webglOn: true, // off: the plain <video>, with its border
  // Her cut out of the video's own background (2026-12-12, Jesse: the intro's background behind her
  // throughout). The video file carries a matte of her under the picture (Build/depth/hero_matte.py
  // makes the mattes with SAM 2, hero_matte_pack.py packs them). Outside her the drawing is
  // transparent, and the intro's background (hero-dormant.js) keeps drawing behind it.
  // Off: the video's own background, with the edge colours carried out to the sides.
  matteOn: true,
  // How soft her cut edge is (2026-12-12, Jesse: a mostly crisp edge). The matte fades over about 5
  // px at her outline, which showed as feathering; only this share of that fade is kept, centred on
  // the outline. 1: the matte as it is; 0.25: about a pixel, crisp but not jagged; 0: hard.
  matteEdge: 0.25,
  // The video's colours matched to the still's (2026-12-12, Jesse: obvious colour differences at the
  // hand-off; the still and the video were graded differently). COLOR_MATCH below does it; this is
  // how much of it: 0 the video's own colours, 1 the still's.
  colorMatch: 1,
  edgeSoft: 24, // video px: the edge colour carried outward is averaged along the edge over this much, so per-row noise doesn't streak
  edgeBlend: 12, // video px: inside the frame, the picture blends into that averaged edge over this much
  edgeTrim: 3, // video px left out at each side before the edge is carried out (the source's first two columns are darker on the late frames)
  extendY: false, // also carry the top and bottom edges up and down (off: only the sides; her helmet and suit touch those edges and smear)
};

// The video's own size and rate (final-circuitface_woman_slowly_turns.mp4: 1424 x 640, 24 a
// second, 122 frames).
export const VIDEO = { width: 1424, height: 640, fps: 24, frames: 122 };

// The file in the page (index.html, circuitface-turns-matte.mp4, made by Build/depth/hero_matte_pack.py)
// carries her matte with the picture, so the two always show the same frame: the picture on top
// (1424 x 640), the matte underneath at half size (712 x 320, at the left; white = her). Half size
// keeps seeking as quick as the video alone (a full-size matte doubled the time per seek).
export const PACKED = { width: 1424, height: 960, matteWidth: 712, matteHeight: 320 };

// Where the dormant still (2400 x 2037) sits on the video's first frame, in shares of the video:
// at 0.59296 of its size, its top left at 0.53, -297.90 video px (measured 2026-12-11 by feature
// matching, median error 0.74 video px; a 0.08 degree turn ignored): about the still's rows 502
// to 1582, as the old video's frame was.
export const STILL_IN_VIDEO = {
  left: 0.53 / VIDEO.width,
  top: -297.9 / VIDEO.height,
  width: (2400 * 0.59296) / VIDEO.width,
};




/* 
  The video's frame on screen, in css px ({ left, top, width, height, scale }, scale being css px
   per video px): sized and placed so its first frame lies exactly under the dormant still where
   she lands, which keeps her own size and place (2026-12-11, Jesse: the still must not change).
   `rect` is the hero picture's box; the frame can reach past it, and the hero crops it. */
export function videoBox(rect) {
  const still = stillLanding(rect);
  const scale = (still.perPx * 2400) / (STILL_IN_VIDEO.width * VIDEO.width);
  const left = still.cx - 1200 * still.perPx - STILL_IN_VIDEO.left * VIDEO.width * scale;
  const top = still.top - STILL_IN_VIDEO.top * VIDEO.height * scale;
  return { left, top, width: VIDEO.width * scale, height: VIDEO.height * scale, scale };
}

// The turn's progress, 0 to 1 (the scroll's, eased by the scrub).
export const heroTurn = { progress: 0 };

/* The scroll positions everything is timed from, in px of page scroll. Worked out fresh each time,
   so a resize or a changed value is picked up at once.
     turnStart, turnEnd: her turn.
     lift: how far the video rises during the rise (videoLiftOn): the gap above its frame.
     edge: the video frame's bottom edge at the hand-off, px below the hero's top (after the lift).
       The still's crop line lands on it and the cover starts from it, so the three meet on one
       line at the hand-off.
     coverStart, coverEnd: the cover rises from that edge to the window's top.
     pinEnd: the hero box lets go one hero height before coverEnd, so that from coverEnd on the
       cover is exactly in its own place on the page (nothing below it shifts). The cover can't
       reach the top before the rise has ended plus one hero height; coverEnd waits for that. */
function timing() {
  const vh = window.innerHeight;
  const rise = riseRange();
  const heroBox = document.querySelector('.landing-container');
  const heroHeight = heroBox?.offsetHeight || vh;
  const num = (value) => Math.max(0, Number(value) || 0);
  const coverStart = rise + num(params.coverStart) * vh;
  const pinEnd = Math.max(rise, coverStart + num(params.coverLength) * vh - heroHeight);
  const heroRect = heroBox?.getBoundingClientRect();
  const lift = heroRect && params.videoLiftOn ? Math.max(0, videoBox(heroRect).top - heroRect.top) : 0;
  return {
    heroHeight,
    rise,
    lift,
    edge: heroRect ? videoFrameBottom(heroRect) - lift : heroHeight,
    turnStart: rise,
    turnEnd: rise + (params.scrubOn ? num(params.scrubLength) * vh : 0),
    coverStart,
    coverEnd: pinEnd + heroHeight,
    pinEnd,
  };
}

// The video frame's bottom edge, px below the top of `rect` (the hero picture's box), never below
// the box itself. hero-dormant.js lands the still's crop line here too.
export function videoFrameBottom(rect) {
  const v = videoBox(rect);
  return Math.min(Math.max(v.top + v.height - rect.top, 0), rect.height);
}

// The same positions in window heights of scroll from the top (for the effects timeline).
export function turnMarks() {
  const vh = Math.max(1, window.innerHeight);
  const t = timing();
  return { turnStart: t.turnStart / vh, turnEnd: t.turnEnd / vh, coverStart: t.coverStart / vh, release: t.coverEnd / vh };
}

/* Her eyes' height in the video's frame (video px from its top) at some of its frames, read off the
   frames by eye on 2026-12-12 (to within about 10 px; through the visor on the first frames). In
   between, the height is read along a straight line. Used by videoFollowEyes. */
const EYES = [
  [0, 123], [20, 132], [40, 165], [60, 198], [70, 207], [80, 232], [90, 232], [100, 236], [110, 198], [121, 195],
];
function eyesAtFrame(frame) {
  if (frame <= EYES[0][0]) return EYES[0][1];
  for (let i = 1; i < EYES.length; i++) {
    const [f1, y1] = EYES[i];
    const [f0, y0] = EYES[i - 1];
    if (frame <= f1) return y0 + ((y1 - y0) * (frame - f0)) / (f1 - f0);
  }
  return EYES[EYES.length - 1][1];
}

/* The colour match: each of the video's pixels, as red, green, blue from 0 to 1, becomes
     red   = r * R[0] + g * R[1] + b * R[2] + R[3]   (and the same for green and blue).
   Fitted 2026-12-12 by least squares between the video's first frame and the still where she lands
   (both as the page shows them, 1600 x 900, blurred so only colour counts, inside her matte): the
   difference went from 5.5 to 1.9 levels of 255 on average. Refit if the video or the still changes. */
const COLOR_MATCH = {
  red:   [0.7768, 0.1714, 0.0100, 0.0279],
  green: [-0.2133, 1.3192, -0.1277, 0.0196],
  blue:  [0.0148, 0.0175, 0.9275, 0.0338],
};

const frameTime = (frame) => (Math.min(Math.max(frame, 0), VIDEO.frames - 1) + 0.5) / VIDEO.fps;

export function init() {
  const hero = document.querySelector('.landing-container');
  const video = document.querySelector('#myVideo');
  if (!hero || !video) return;

  video.muted = true;
  video.pause();
  video.addEventListener('play', () => video.pause());

  let target = frameTime(params.turnFrom);

  // A seek is never interrupted: the newest time asked for waits until the running one is done.
  const seek = () => {
    if (video.readyState < 1 || video.seeking || site.paused) return;
    if (Math.abs(video.currentTime - target) < 0.25 / VIDEO.fps) return;
    video.currentTime = target;
  };
  video.addEventListener('seeked', seek);
  video.addEventListener('loadedmetadata', seek);
  const container = video.parentElement;
  let placed = '';
  const place = () => {
    const box = container.getBoundingClientRect();
    const v = videoBox(box);
    const css = `${(v.left - box.left).toFixed(2)},${(v.top - box.top).toFixed(2)},${v.width.toFixed(2)},${v.height.toFixed(2)}`;
    if (css === placed) return;
    // (the <video> is still placed while the canvas draws: it is the fallback, and its box is the frame's)
    placed = css;
    const [x, y, w, h] = css.split(',');
    Object.assign(video.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  };
  const gl = createVideoCanvas(container, video);
  gsap.ticker.add(() => {
    if (site.frozen) return; // the menu has shrunk the page: the last frame stays
    place();
    gl?.draw(container.getBoundingClientRect());
    const from = Number(params.turnFrom) || 0;
    const to = Number(params.turnTo) || 0;
    const p = params.scrubOn ? heroTurn.progress : 0;
    target = frameTime(from + (to - from) * gsap.parseEase(params.scrubEase || 'none')(p));
    seek();
  });

  let pin = null;
  let turn = null;
  const build = () => {
    pin?.kill();
    turn?.scrollTrigger?.kill();
    turn?.kill();
    heroTurn.progress = 0;
    // The hero box, pinned from the top until timing().pinEnd. Pinned first and with priority, so
    // the sections below measure after it.
    pin = ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: () => `+=${timing().pinEnd}`,
      pin: true,
      pinSpacing: true,
      refreshPriority: 1,
    });
    // Her turn, scrubbed by the scroll. (A trigger whose element another trigger pins is placed
    // after that pin, so this one measures the pin's spacer.)
    turn = gsap.to(heroTurn, {
      progress: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: pin.spacer || hero.parentElement,
        start: () => `top top-=${timing().turnStart}`,
        end: () => `top top-=${Math.max(timing().turnEnd, timing().turnStart + 1)}`,
        scrub: Math.max(0, Number(params.scrubSmooth) || 0) || true,
        refreshPriority: 1,
      },
    });
  };
  build();
  coverAndParallax(hero);

  // A changed value from the tuning panel: rebuild and re-measure.
  let key = '';
  gsap.ticker.add(() => {
    const next = ['scrubOn', 'scrubLength', 'scrubSmooth', 'coverStart', 'coverLength'].map((name) => params[name]).join('|');
    if (next === key) return;
    const first = !key;
    key = next;
    if (first) return;
    build();
    ScrollTrigger.refresh();
  });
}

/* The cover and the hero's layers, placed every frame from the page's scroll.

   The cover (.statement) is moved with a transform from its own place on the page to where the
   timing wants it: at the video frame's bottom edge until coverStart, rising to the window's top by
   coverEnd, then (transform 0) scrolling on in its own place. The transform is taken off while
   ScrollTrigger measures, so every trigger measures the cover's own place.

   Each layer moves up by its speed times the scroll past its start (textStart for the title and
   tagline, coverStart for the rest), on screen. The video and title
   are inside the hero box, which itself scrolls away after pinEnd, so the box's own movement is
   taken back out of theirs. The tagline, indicator and lines are animated by hero-intro.js with
   transforms, so they are moved with the separate CSS `translate` property, which adds to those. */
function coverAndParallax(hero) {
  const cover = document.querySelector('.statement');
  const layers = [
    // starts: 'text' (textStart, from the top of the page) or 'cover' (coverStart)
    { element: hero.querySelector('.intro-video-container'), speed: 'videoSpeed', inHero: true, starts: 'cover' },
    { element: document.querySelector('.intro-title-container'), speed: 'titleSpeed', inHero: false, starts: 'text' },
    { element: document.querySelector('.secondary-title'), speed: 'taglineSpeed', inHero: false, starts: 'text' },
    { element: document.querySelector('.scroll-indicator'), speed: 'indicatorSpeed', inHero: false, starts: 'cover' },
    ...[...document.querySelectorAll('.hero-line')].map((element) => ({ element, speed: 'linesSpeed', inHero: false, starts: 'cover' })),
  ].filter((layer) => layer.element);

  const coverText = cover?.querySelector('.content-container');
  let textShown = null; // null until the first tick, which sets it without a fade

  let measuring = false;
  let coverPlace = 0; // the cover's top on the page, without the transform (read on each refresh)
  const readCover = () => { if (cover) coverPlace = cover.getBoundingClientRect().top + window.scrollY; };
  ScrollTrigger.addEventListener('refreshInit', () => { measuring = true; if (cover) cover.style.transform = ''; });
  ScrollTrigger.addEventListener('refresh', () => { readCover(); measuring = false; });
  readCover();

  gsap.ticker.add(() => {
    if (measuring || site.frozen) return;
    const y = window.scrollY;
    const t = timing();

    // The cover: where it should be on screen, less where its own place puts it.
    const coverP = Math.min(Math.max((y - t.coverStart) / Math.max(1, t.coverEnd - t.coverStart), 0), 1);
    const wanted = y < t.coverEnd
      ? t.edge * (1 - gsap.parseEase(params.coverEase || 'none')(coverP))
      : -(y - t.coverEnd);
    if (cover) {
      const offset = wanted - (coverPlace - y);
      cover.style.transform = Math.abs(offset) > 0.01 ? `translate3d(0, ${offset.toFixed(2)}px, 0)` : '';
    }

    // The cover's content: hidden until the cover is coverTextAt of the way up.
    if (coverText) {
      const show = !params.coverTextOn || coverP >= (Number(params.coverTextAt) || 0);
      if (show !== textShown) {
        gsap.to(coverText, {
          opacity: show ? 1 : 0,
          duration: textShown === null ? 0 : Math.max(0, Number(params.coverTextTime) || 0),
          ease: params.coverTextEase || 'power2.out',
          overwrite: true,
        });
        // hero-statement.js plays the statement's lines in (or back out) from this
        document.dispatchEvent(new CustomEvent('hero:cover-text', { detail: { show, instant: textShown === null } }));
        textShown = show;
      }
    }

    // The layers.
    const pastText = Math.max(0, y - Math.max(0, Number(params.textStart) || 0) * window.innerHeight);
    const pastCover = Math.max(0, y - t.coverStart);
    const heroTop = hero.getBoundingClientRect().top; // 0 while pinned, then scrolling away
    const lift = t.lift * Math.min(Math.max(y / Math.max(1, t.rise), 0), 1); // the video's rise with her
    // Her eyes held in what's visible (videoFollowEyes): how far up the video must be, on screen,
    // for her eyes to sit at eyesAt of the band from the window's top to the cover's edge.
    let eyesMove = null;
    if (params.videoFollowEyes && y > t.rise) {
      const heroRect = hero.getBoundingClientRect();
      const v = videoBox(heroRect); // the frame without any move
      const from = Number(params.turnFrom) || 0;
      const to = Number(params.turnTo) || 0;
      const frame = from + (to - from) * gsap.parseEase(params.scrubEase || 'none')(params.scrubOn ? heroTurn.progress : 0);
      const eyes = v.top + eyesAtFrame(frame) * v.scale;
      const target = Math.max(0, wanted) * Math.min(Math.max(Number(params.eyesAt) || 0, 0), 1);
      // (in the hero box, which may itself be scrolling away: heroTop; on screen it never goes
      // below where she landed)
      eyesMove = Math.min(-lift - heroTop, target - eyes);
    }
    layers.forEach(({ element, speed, inHero, starts }) => {
      const past = starts === 'text' ? pastText : pastCover;
      // (parallax off: every layer simply moves with the hero box)
      let move = params.parallaxOn === false ? heroTop : -past * (Number(params[speed]) || 0);
      if (speed === 'videoSpeed') {
        // (eyesMove is measured from the hero box's own place, which already carries heroTop)
        move = eyesMove !== null ? eyesMove + heroTop : move - lift;
      }
      const shift = inHero ? move - heroTop : move;
      element.style.translate = Math.abs(shift) > 0.01 ? `0 ${shift.toFixed(2)}px` : '';
    });
  });
}

/* The WebGL copy of the video, filling the hero's picture box: { draw(rect) }, or null without
   WebGL. Each new frame is uploaded on `seeked` (the video is only ever sought, never played); the
   <video> hides once the first frame is drawn and comes back if the context is lost or `webglOn`
   is off. */
function createVideoCanvas(container, video) {
  const canvas = document.createElement('canvas');
  canvas.className = 'hero-turn-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return null;
  container.insertBefore(canvas, container.firstChild);

  const vertex = `
    attribute vec2 aPos;
    varying vec2 vScreen;
    void main() {
      vScreen = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // 0 to 1, top left first
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;
  const fragment = `
    precision highp float;
    varying vec2 vScreen;
    uniform sampler2D uVideo;
    uniform vec4 uBox; // the frame in the canvas: left, top, width, height (shares of the canvas)
    uniform vec2 uTexel; // one video px, in shares of the frame
    uniform float uSoft; // video px averaged along the edge
    uniform float uBlend; // video px over which the picture meets that average inside the frame
    uniform float uExtendY; // 1 also carries the top and bottom edges outward
    uniform float uMatte; // 1: her cut out (the matte in the file's bottom half), transparent around her
    uniform float uMatteEdge; // the share of the matte's fade kept (matteEdge)
    // The file (PACKED): the picture on top, the matte underneath at the left. A point of the frame
    // (0 to 1, top left first) is read from each, kept half a px clear of their edges.
    const float PICTURE_H = ${(VIDEO.height / PACKED.height).toFixed(6)}; // the picture's share of the file's height
    const float MATTE_W = ${(PACKED.matteWidth / PACKED.width).toFixed(6)}; // the matte's share of its width
    float halfTexel() { return 0.5 / ${PACKED.height}.0; }
    uniform vec4 uMatchR; // the colour match (COLOR_MATCH), one row per channel
    uniform vec4 uMatchG;
    uniform vec4 uMatchB;
    uniform float uMatch; // how much of it
    vec3 matched(vec3 c) {
      vec4 c1 = vec4(c, 1.0);
      return mix(c, clamp(vec3(dot(uMatchR, c1), dot(uMatchG, c1), dot(uMatchB, c1)), 0.0, 1.0), uMatch);
    }
    vec3 frameAt(vec2 uv) { return matched(texture2D(uVideo, vec2(uv.x, clamp(uv.y * PICTURE_H, halfTexel(), PICTURE_H - halfTexel()))).rgb); }
    float matteAt(vec2 uv) {
      float x = clamp(uv.x * MATTE_W, 1.0 / ${PACKED.width}.0, MATTE_W - 1.0 / ${PACKED.width}.0);
      float y = clamp(PICTURE_H + uv.y * (1.0 - PICTURE_H), PICTURE_H + 2.0 * halfTexel(), 1.0 - 2.0 * halfTexel());
      return texture2D(uVideo, vec2(x, y)).r;
    }
    uniform float uTrim; // video px left out at each side (the source's first and last columns are off-colour)
    void main() {
      vec2 uv = (vScreen - uBox.xy) / uBox.zw; // the frame's own 0 to 1, top left first
      if (uMatte > 0.5) {
        // Her alone: nothing outside the frame, and inside it the matte is her opacity
        // (premultiplied, as the canvas is).
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0); return; }
        float soft = max(uMatteEdge, 0.001) * 0.5;
        float a = smoothstep(0.5 - soft, 0.5 + soft, matteAt(uv));
        gl_FragColor = vec4(frameAt(uv) * a, a);
        return;
      }
      if (uExtendY < 0.5 && (uv.y < 0.0 || uv.y > 1.0)) { gl_FragColor = vec4(0.0); return; }
      // The usable frame: trimmed at the sides (and top and bottom, when those extend too).
      vec2 lo = vec2(uTrim, uTrim * uExtendY) * uTexel + 0.5 * uTexel;
      vec2 hi = 1.0 - lo;
      vec3 picture = frameAt(clamp(uv, lo, hi));
      // Px past the usable edge (outside) or from it (inside), per axis.
      vec2 past = max(lo - uv, uv - hi) / uTexel;
      float outX = past.x >= 0.0 ? 1.0 : 1.0 - smoothstep(0.0, uBlend, -past.x);
      float outY = (past.y >= 0.0 ? 1.0 : 1.0 - smoothstep(0.0, uBlend, -past.y)) * uExtendY;
      float edge = max(outX, outY);
      if (edge > 0.0) {
        // The edge colour, averaged along the edge so per-row noise doesn't streak as it carries outward.
        bool side = outX >= outY;
        vec2 along = side ? vec2(0.0, uTexel.y) : vec2(uTexel.x, 0.0);
        vec2 at = clamp(uv, lo, hi);
        if (side) at.x = uv.x < 0.5 ? lo.x : hi.x; else at.y = uv.y < 0.5 ? lo.y : hi.y;
        vec3 sum = vec3(0.0);
        float total = 0.0;
        for (int i = -6; i <= 6; i++) {
          float w = exp(-float(i * i) / 18.0);
          sum += frameAt(clamp(at + along * float(i) * uSoft / 6.0, lo, hi)) * w;
          total += w;
        }
        picture = mix(picture, sum / total, edge);
      }
      gl_FragColor = vec4(picture, 1.0);
    }`;
  const program = startProgram(gl, vertex, fragment);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let linked = null;
  let lost = false;
  let uploaded = false;
  let dirty = true;
  let size = '';
  let drawn = '';
  const u = {};
  whenProgramsDone(gl, [program], ([p]) => {
    if (!p) { lost = true; return; }
    linked = p;
    ['uVideo', 'uBox', 'uTexel', 'uSoft', 'uBlend', 'uExtendY', 'uTrim', 'uMatte', 'uMatchR', 'uMatchG', 'uMatchB', 'uMatch', 'uMatteEdge'].forEach((name) => { u[name] = gl.getUniformLocation(p, name); });
  }, gsap.ticker);

  const upload = () => {
    if (lost || video.readyState < 2) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      uploaded = true;
      dirty = true;
    } catch (error) { /* not decodable yet */ }
  };
  video.addEventListener('seeked', upload);
  video.addEventListener('loadeddata', upload);
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); lost = true; });

  const show = (on) => {
    canvas.style.display = on ? '' : 'none';
    video.style.opacity = on ? '0' : '';
  };
  show(false);

  return {
    draw(rect) {
      const on = params.webglOn !== false && !lost && linked && uploaded;
      if (!on) { show(false); return; }
      const ratio = heroPixelRatio(2);
      const w = Math.max(1, Math.round(rect.width * ratio));
      const h = Math.max(1, Math.round(rect.height * ratio));
      const nextSize = `${w}x${h}`;
      if (nextSize !== size) { size = nextSize; canvas.width = w; canvas.height = h; dirty = true; }
      const v = videoBox(rect);
      const state = `${v.left - rect.left}|${v.top - rect.top}|${v.width}|${v.height}|${params.edgeSoft}|${params.edgeBlend}|${params.extendY}|${params.edgeTrim}|${params.matteOn}|${params.colorMatch}|${params.matteEdge}`;
      if (state !== drawn) { drawn = state; dirty = true; }
      if (!dirty) return;
      dirty = false;
      gl.viewport(0, 0, w, h);
      gl.useProgram(linked);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(u.uVideo, 0);
      gl.uniform4f(u.uBox, (v.left - rect.left) / rect.width, (v.top - rect.top) / rect.height, v.width / rect.width, v.height / rect.height);
      gl.uniform2f(u.uTexel, 1 / VIDEO.width, 1 / VIDEO.height);
      gl.uniform1f(u.uSoft, Math.max(0, Number(params.edgeSoft) || 0));
      gl.uniform1f(u.uBlend, Math.max(0.001, Number(params.edgeBlend) || 0));
      gl.uniform1f(u.uTrim, Math.max(0, Number(params.edgeTrim) || 0));
      gl.uniform1f(u.uExtendY, params.extendY === true ? 1 : 0);
      gl.uniform1f(u.uMatte, params.matteOn === false ? 0 : 1);
      gl.uniform4fv(u.uMatchR, COLOR_MATCH.red);
      gl.uniform4fv(u.uMatchG, COLOR_MATCH.green);
      gl.uniform4fv(u.uMatchB, COLOR_MATCH.blue);
      gl.uniform1f(u.uMatteEdge, Math.min(Math.max(Number(params.matteEdge) || 0, 0), 1));
      gl.uniform1f(u.uMatch, Math.min(Math.max(Number(params.colorMatch) || 0, 0), 1));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      show(true);
    },
  };
}
