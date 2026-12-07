/*
 * Project gallery: the scrolling gallery meant to replace the project menu (Arc import 4, step 1,
 * 2026-12-02). Rebuilt from Arc's "Pixel Image Reveal Gallery" (library/gsap-threejs-codrops),
 * itself from "Pixel Image Effect with GSAP and Three.js" by Chakib Mazouni for Codrops
 * (https://tympanus.net/codrops/?p=107628). MIT License (per the source's README).
 *
 * An editorial grid of the projects' pictures. Each is drawn by a three.js shader: as it scrolls
 * into view it builds in from the left, column by column, behind a band of randomly lit blocks
 * (`pixelColor`, `pixelSize`), over `revealDuration`; it resets once it has scrolled off and
 * builds in again when it comes back. The heading's lines rise out of masks.
 *
 * Captions (2026-12-02, Jesse: the old menu's text animations): each caption plays the project
 * menu's unfold as it comes into view (the retired project-menu.js's UNFOLD timings): the number and first letter
 * rise from masks (0.75 s), a 20 degree divider draws in (1 s, from 0.05 s), the rest of the title
 * unfolds from zero width (1 s power4.inOut, from 0.25 s), its letters sliding in from the right
 * (0.75 s, 0.05 s apart, from 0.5 s); then the tags' words slide in from the left out of their
 * masks, one after another (0.6 s power3.out, 0.06 s apart), and a Coming soon tag fades in. It resets once the caption has left the
 * screen and plays again when it comes back, as the pictures do.
 *
 * Parallax (same day, Jesse: on the pictures and the text): each picture is read `parallaxZoom`
 * times larger than its frame and slides through the spare height as the frame crosses the screen
 * (shader uShift), so it moves slower than the page, after the old build's .imgDisplay; each
 * caption sits up to `textParallax` px below its place as it enters and catches up by the top edge
 * (only below, so it never rises into its picture), and the heading moves ahead of the page by up
 * to `titleParallax` px either side of the screen's middle (CSS `translate`, so the unfold's
 * transforms are untouched). And each project's whole container moves at its own speed
 * (`speed1` to `speed7`, `data-speed`), some ahead of the page and some behind, so the grid separates
 * into depths; the planes follow their pictures' boxes, so the shader goes with them.
 *
 * The click (step 3, 2026-12-02), Arc's open and then the next project's hand-off: the captions
 * fold away (the unfold reversed at double speed) and the heading sinks; the other pictures
 * dissolve back into blocks and the clicked one finishes building in (`openDuration`, scaled by
 * how far each has to go, linear, Arc's); then the picture grows from its tile to the full screen
 * (`flipDuration`, `flipEase`, Arc's Flip), starting with the crop and parallax it had in the tile;
 * the router opens the case study under it (openPage) and the picture slides up and away as the
 * case study's entrance plays (coverHandoff, next-project.js). The way back (step 4) reverses it:
 * the picture slides down over the case study as it exits, shrinks into its tile and the gallery
 * builds in around it (goBack, given to the router as openPage's `back`). Only with `click: true` (index;
 * the test page has no router); under reduced motion the router opens the page as it does the
 * resume's.
 *
 * Strip layout (`data-layout="strip"`; 2026-12-02, Jesse: an experiment, the projects as a
 * horizontal strip in a fifth carousel slide after the statement): the items in one row, moved
 * sideways by the slide's progress (`setStrip(p)`, from the carousel's `progress` option, mapped
 * from STRIP.from to STRIP.to of the slide's stretch), shown only while `setActive(true)` (the
 * carousel on that slide; on leaving, after the slide's wipe, everything resets so it builds in
 * again on the next arrival). Pictures, captions and the heading start as each comes into view
 * sideways (checked every frame, instead of ScrollTriggers); no parallax. Under reduced motion the
 * row scrolls sideways by itself.
 *
 * A strip on its own (2026-12-04, Jesse: the horizontal scroll kept, in the gallery's own section
 * under the carousel instead of a fifth slide): a `data-layout="strip"` gallery outside any carousel
 * slide pins itself (`.is-pinned`, a screen tall) for as much scroll as the row is wider than the
 * window, so one pixel of scroll moves it one pixel sideways; it draws while on screen, and once
 * off screen everything resets, so it builds in again the next time.
 * It loops (same day, Jesse: scrolling on to the right never ends): a copy of every project follows
 * the originals (hidden from screen readers and the tab order), and once the scroll has carried
 * the row a whole set further, the page's scroll (Lenis) is moved back by that set's width in the
 * same frame, so the originals take the copies' places, each piece's reveal state handed over.
 * Scrolling up therefore reaches the heading and the carousel within one set at most.
 *
 * Markup: `[data-project-gallery]` holding `.project-gallery__item` elements, each with an <img>
 * (the layout and alt text; the shader draws the picture over it). An item marked `data-soon`
 * without a picture gets a hatched stand-in.
 */

import * as THREE from 'three';
import { gsap, ScrollTrigger, SplitText, reducedMotion } from '../core/setup.js';
import { heroPixelRatio } from '../core/render-scale.js';
import { site, onSitePause } from '../core/site.js';
import { lenis } from '../core/setup.js';
import { openPage, prefetch } from '../core/router.js';
import { coverHandoff } from './next-project.js';
import { vertexShader, fragmentShader } from './project-gallery-shaders.js';

export const params = {
  revealDuration: 1.6, // seconds for a picture to build in (Arc's)
  pixelSize: 20, // block width, css px (Arc's)
  pixelColor: '#242424', // the blocks at the reveal's edge (Arc's)
  maxPixelRatio: 2,
  // Text (Arc's fallbacks): lines rise from masks, other text fades.
  textInDuration: 0.6,
  lineInStagger: 0.06,
  // Captions: the project menu's unfold (its UNFOLD timings), from `captionDelay` s after the
  // caption enters the screen.
  captionDelay: 0.3,
  rise: 0.75, // number and first letter rising; trailing letters sliding in
  unfold: 1, // the title unfolding, and the divider drawing in
  charStagger: 0.05,
  dividerAngle: 20,
  tagsRise: 0.6, // each word of the tags sliding in from the left out of its mask (2026-12-02, Jesse:
                 // from the left, word by word; was the whole line from the right, the menu's meta line)
  tagsStagger: 0.06, // between the tags' words
  // The click (Arc's open): the others dissolve and the clicked one finishes building in, then it
  // grows to the full screen.
  openDuration: 1.2,
  flipDuration: 1,
  flipEase: 'power3.inOut',
  // The way back: the picture slides down over the case study (the hand-off reversed: next-
  // project.js HANDOFF, 1.29 s 'handoff', the picture lagging 30 % inside), from `backDelay` s
  // after the page's own exit starts, then shrinks into its tile (flipDuration, flipEase).
  backDelay: 0.2,
  backCover: 1.29,
  backCoverEase: 'handoff',
  backLag: 30,
  // Parallax.
  parallaxOn: true,
  parallaxZoom: 1.3, // the picture against its frame (the old build's 130%)
  textParallax: 70, // px a caption sits below its place as it enters, catching up by the top edge
                    // (only below, so it never rises into its picture)
  titleParallax: 90, // px, the heading
  // Each project's container (picture and caption) at its own speed (same day, Jesse: a parallax
  // across all the containers): px it sits below its place with its middle at the bottom edge,
  // and above it at the top edge (positive moves faster than the page, negative slower), by its
  // place in the grid (speed1 the first project, and so on; past the last they repeat);
  // `data-speed` on an item overrides. Times `itemParallax`. One value each, so the panel's Save
  // can write them (it doesn't write lists).
  speed1: 40,
  speed2: -60,
  speed3: 110,
  speed4: -30,
  speed5: 80,
  speed6: -50,
  speed7: 60,
  itemParallax: 1,
};

// The strip's travel across its slide's stretch of scroll: still until `from` (the slide's wipe
// settling), at its end by `to` (before the pin lets go).
export const STRIP = { from: 0.12, to: 0.92 };
// How long the strip keeps drawing after its slide is left (the carousel's wipe away, 1 s).
const STRIP_LINGER = 1.2;

export const SPEED_KEYS = ['speed1', 'speed2', 'speed3', 'speed4', 'speed5', 'speed6', 'speed7'];

// For the tuning panel: the gallery reads `params` every frame, so there is nothing to apply.
export function update() {}

// A hatched picture for a project with none yet (OHID, Arc), drawn once into a data URL so the
// shader treats it like any picture.
function hatched() {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 640;
  const c = canvas.getContext('2d');
  c.fillStyle = '#141414';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = '#242424';
  c.lineWidth = 6;
  for (let x = -canvas.height; x < canvas.width; x += 28) {
    c.beginPath();
    c.moveTo(x, canvas.height);
    c.lineTo(x + canvas.height, 0);
    c.stroke();
  }
  return canvas.toDataURL('image/png');
}

export function init(root = document.querySelector('[data-project-gallery]'), { click = false } = {}) {
  if (!root) return null;

  const controller = new AbortController();
  const { signal } = controller;
  const ctx = gsap.context(() => {}, root);
  let destroyed = false;

  const strip = root.dataset.layout === 'strip';
  const track = root.querySelector('.project-gallery__grid');
  let stripAt = 0; // the slide's progress, 0 to 1
  let active = !strip; // a strip draws only while its slide shows
  let lingering = false;
  let lingerCall = null;
  if (strip && reducedMotion) root.classList.add('is-scrollable');
  // A strip outside the carousel's slides pins its own section (no slide's stretch to travel over).
  const ownPin = strip && !root.closest('.statement-carousel__slide');
  const range = ownPin ? { from: 0, to: 1 } : STRIP;
  if (ownPin) {
    active = true;
    root.classList.add('is-pinned');
  }

  // The loop: a copy of every project after the originals.
  const loop = ownPin && !reducedMotion && Boolean(track) && Boolean(lenis);
  if (loop) {
    for (const el of [...track.querySelectorAll('.project-gallery__item')]) {
      const copy = el.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      copy.setAttribute('tabindex', '-1');
      copy.dataset.loopCopy = '';
      track.append(copy);
    }
  }

  let placeholder = null;
  const items = [...root.querySelectorAll('.project-gallery__item')]
    .map((el) => ({ el, img: el.querySelector('img') }))
    .filter((item) => item.img);
  for (const { img } of items) {
    if (!img.getAttribute('src')) img.src = placeholder ??= hatched();
  }

  // --- WebGL: one plane per picture, over the picture's box --------------------------------

  const renderer = new THREE.WebGLRenderer({ alpha: true });
  renderer.setPixelRatio(heroPixelRatio(params.maxPixelRatio));
  renderer.domElement.classList.add('project-gallery__canvas');
  renderer.domElement.setAttribute('aria-hidden', 'true');
  root.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  // An orthographic camera in css px (Arc's; the source used a perspective camera).
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const loader = new THREE.TextureLoader();
  const viewport = { width: 0, height: 0 };

  const medias = items.map(({ img }) => {
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      uniforms: {
        uTexture: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uContainerRes: { value: new THREE.Vector2(1, 1) },
        uProgress: { value: reducedMotion ? 1 : 0 },
        uGridSize: { value: params.pixelSize },
        uZoom: { value: 1 },
        uShift: { value: 0 },
        uColor: { value: new THREE.Color(params.pixelColor) },
      },
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false; // until its texture is in (the shader divides by the picture's size)
    scene.add(mesh);
    const media = { img, mesh, material, texture: null, reveal: null };
    loader.load(img.currentSrc || img.src, (texture) => {
      if (destroyed) return texture.dispose();
      media.texture = texture;
      material.uniforms.uTexture.value = texture;
      material.uniforms.uResolution.value.set(texture.image.naturalWidth || texture.image.width, texture.image.naturalHeight || texture.image.height);
      mesh.visible = true;
    });
    return media;
  });

  function resize() {
    viewport.width = document.documentElement.clientWidth;
    viewport.height = window.innerHeight;
    Object.assign(camera, { left: -viewport.width / 2, right: viewport.width / 2, top: viewport.height / 2, bottom: -viewport.height / 2 });
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(heroPixelRatio(params.maxPixelRatio));
    renderer.setSize(viewport.width, viewport.height);
  }

  // Each plane follows its picture's box every frame, so it keeps up with Lenis. Measured against
  // the canvas, which is fixed to the window unless an ancestor has a transform (the carousel's pin
  // gives its section one, so in the strip the canvas sits on the section, not the window).
  const origin = { x: 0, y: 0 };
  function place({ img, mesh, material }) {
    const box = img.getBoundingClientRect();
    mesh.scale.set(box.width, box.height, 1);
    mesh.position.set(box.left - origin.x + box.width / 2 - viewport.width / 2, viewport.height / 2 - (box.top - origin.y) - box.height / 2, 0);
    material.uniforms.uContainerRes.value.set(box.width, box.height);
  }

  // Where an element is against the screen: 1 with its middle at the bottom edge, 0 in the middle,
  // -1 at the top edge (its whole height counted, so the ends are where it enters and leaves).
  function across(box) {
    const half = viewport.height / 2 + box.height / 2;
    return gsap.utils.clamp(-1, 1, (box.top + box.height / 2 - viewport.height / 2) / half);
  }

  // While ScrollTrigger measures, the containers are put back in place, so their triggers start
  // where the layout has them.
  let measuring = false;
  const onRefreshInit = () => {
    measuring = true;
    items.forEach(({ el }) => { el.style.translate = ''; });
  };
  const onRefresh = () => { measuring = false; };
  ScrollTrigger.addEventListener('refreshInit', onRefreshInit);
  ScrollTrigger.addEventListener('refresh', onRefresh);

  function parallax() {
    if (strip) return; // no parallax in the strip (its uZoom and uShift stay 1 and 0)
    const on = params.parallaxOn && !reducedMotion;
    const zoom = on ? Math.max(1, params.parallaxZoom) : 1;
    for (const media of medias) {
      const u = media.material.uniforms;
      u.uZoom.value = zoom;
      // Low on the screen the picture sits high in its frame and settles lower as the frame rises,
      // so it moves slower than the page (v points up in the shader).
      u.uShift.value = on ? -across(media.img.getBoundingClientRect()) * (1 - 1 / zoom) / 2 : 0;
    }
    items.forEach(({ el }, i) => {
      const speed = Number(el.dataset.speed ?? params[SPEED_KEYS[i % SPEED_KEYS.length]]) || 0;
      // Measured from the item's place without its own move (its layout box), so it can't feed back.
      const box = el.getBoundingClientRect();
      const own = parseFloat(el.style.translate?.split(' ')[1]) || 0;
      const y = on && !measuring ? across({ top: box.top - own, height: box.height }) * speed * params.itemParallax : 0;
      el.style.translate = y ? `0 ${y.toFixed(1)}px` : '';
    });
    for (const { el, amount, below } of drifting) {
      const a = across(el.parentElement.getBoundingClientRect());
      const y = on ? (below ? (a + 1) / 2 : a) * amount() : 0;
      el.style.translate = y ? `0 ${y.toFixed(1)}px` : '';
    }
  }

  // Drawn only while the gallery is on screen.
  let shown = true;
  function tick() {
    if (site.paused) return; // a page open over the index
    const box = root.getBoundingClientRect();
    const onScreen = strip && !ownPin ? (active || lingering) : box.bottom > 0 && box.top < viewport.height;
    if (onScreen !== shown) {
      shown = onScreen;
      renderer.domElement.style.visibility = onScreen ? '' : 'hidden';
      if (ownPin && !onScreen && !opening) resetStrip(); // builds in again next time
    }
    if (!onScreen) return;
    if (strip) {
      wrap();
      moveStrip();
    }
    const canvasBox = renderer.domElement.getBoundingClientRect();
    origin.x = canvasBox.left;
    origin.y = canvasBox.top;
    for (const media of medias) {
      media.material.uniforms.uGridSize.value = params.pixelSize;
      media.material.uniforms.uColor.value.set(params.pixelColor);
      place(media);
    }
    parallax();
    if (strip && active && !opening && !reducedMotion) watchStrip();
    renderer.render(scene, camera);
  }

  // --- The strip: its travel, and what comes into view ----------------------------------------

  function moveStrip() {
    if (!track || reducedMotion) return;
    if (ownPin) {
      track.style.transform = `translate3d(${(-stripPx).toFixed(1)}px, 0, 0)`;
      return;
    }
    const t = gsap.utils.clamp(0, 1, (stripAt - range.from) / (range.to - range.from));
    const travel = Math.max(0, track.scrollWidth - viewport.width);
    track.style.transform = `translate3d(${(-t * travel).toFixed(1)}px, 0, 0)`;
  }

  const inView = (el) => {
    const r = el.getBoundingClientRect();
    return r.right > 0 && r.left < viewport.width && r.bottom > 0 && r.top < viewport.height;
  };

  // Each picture, caption and the heading plays as it comes into view and resets once it has left.
  function watchStrip() {
    for (const media of medias) {
      const now = inView(media.img);
      if (now === media.in) continue;
      media.in = now;
      media.reveal?.kill();
      const progress = media.material.uniforms.uProgress;
      if (now) media.reveal = gsap.to(progress, { value: 1, duration: params.revealDuration * (1 - progress.value), ease: 'none' });
      else progress.value = 0;
    }
    for (const entry of captions) {
      const now = inView(entry.caption);
      if (now === entry.in) continue;
      entry.in = now;
      if (now) entry.tl.timeScale(1).invalidate().restart();
      else entry.tl.pause(0);
    }
    if (heading && headingLines) {
      const now = inView(heading);
      if (now !== headingIn) {
        headingIn = now;
        gsap.killTweensOf(headingLines);
        if (now) gsap.fromTo(headingLines, { yPercent: 100 }, { yPercent: 0, duration: 0.5, ease: 'expo.out', stagger: params.lineInStagger, delay: 0.2 });
        else gsap.set(headingLines, { yPercent: 100 });
      }
    }
  }
  let headingIn = false;

  // --- The loop ---------------------------------------------------------------------------

  let pinTrigger = null;
  let stripPx = 0; // the row's travel so far, px (a strip on its own)
  const sets = loop ? items.length / 2 : items.length;
  // One set's width (from the first project to its copy), and the travel at which the row has
  // passed one whole set (the first copy where the first project started).
  const loopWidth = () => items[sets].el.offsetLeft - items[0].el.offsetLeft;
  const loopAt = () => loopWidth() + Math.max(0, items[0].el.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft));

  // Moves the page's scroll by d px in the same frame (Lenis's target, its place and a scroll in
  // progress all together, so it carries on gliding as if nothing happened).
  function shiftScroll(d) {
    lenis.targetScroll += d;
    lenis.animatedScroll += d;
    const anim = lenis.animate;
    if (anim.isRunning) {
      anim.value += d;
      anim.from += d;
      anim.to += d;
    }
    lenis.preventNextNativeScrollEvent();
    site.shifting = true; // hero-video.js ignores this scroll's direction and crossings
    requestAnimationFrame(() => requestAnimationFrame(() => { site.shifting = false; }));
    lenis.setScroll(lenis.animatedScroll);
    ScrollTrigger.update();
  }

  // After the scroll moved back a set, each original takes over its copy's state and the other way.
  function handOver() {
    for (let i = 0; i < sets; i++) {
      const a = medias[i];
      const b = medias[i + sets];
      a.reveal?.kill();
      b.reveal?.kill();
      a.reveal = b.reveal = null;
      const pa = a.material.uniforms.uProgress;
      const pb = b.material.uniforms.uProgress;
      [pa.value, pb.value] = [pb.value, pa.value];
      [a.in, b.in] = [b.in, a.in];
      for (const m of [a, b]) {
        const progress = m.material.uniforms.uProgress;
        if (m.in && progress.value < 1) m.reveal = gsap.to(progress, { value: 1, duration: params.revealDuration * (1 - progress.value), ease: 'none' });
      }
      const ca = captions[i];
      const cb = captions[i + sets];
      const [ta, tb] = [ca.tl.progress(), cb.tl.progress()];
      const [playA, playB] = [ca.tl.isActive(), cb.tl.isActive()];
      // Measured again first (an unplayed caption's widths date from before the fonts loaded).
      ca.tl.invalidate().progress(tb);
      cb.tl.invalidate().progress(ta);
      ca.tl[playB ? 'play' : 'pause']();
      cb.tl[playA ? 'play' : 'pause']();
      [ca.in, cb.in] = [cb.in, ca.in];
    }
  }

  function wrap() {
    if (!loop || !pinTrigger || opening || !pinTrigger.isActive) return;
    const width = loopWidth();
    if (width > 0 && lenis.animatedScroll - pinTrigger.start > loopAt()) {
      shiftScroll(-width);
      stripPx = lenis.animatedScroll - pinTrigger.start; // the row's travel at the scroll's new place
      handOver();
    }
  }

  // Everything back to its start (the strip left, or coming back from a case study), so it builds
  // in again as it comes into view; `kept` stays as it is (the picture the way back landed on).
  function resetStrip(kept = null) {
    for (const media of medias) {
      media.reveal?.kill();
      media.reveal = null;
      if (media === kept) { media.in = true; continue; }
      media.in = false;
      media.material.uniforms.uProgress.value = 0;
    }
    for (const entry of captions) {
      entry.in = false;
      entry.tl.timeScale(1).pause(0);
    }
    headingIn = false;
    if (headingLines) {
      gsap.killTweensOf(headingLines);
      gsap.set(headingLines, { yPercent: 100 });
    }
  }

  function setActive(on) {
    if (!strip || on === active) return;
    lingerCall?.kill();
    active = on;
    if (on) {
      lingering = false;
      return;
    }
    // Left: drawn on through the wipe away, then reset for the next arrival.
    lingering = true;
    lingerCall = gsap.delayedCall(STRIP_LINGER, () => {
      lingering = false;
      if (!active && !opening) resetStrip();
    });
  }

  // A picture builds in as it enters the screen and resets once it has left (Arc's).
  function armReveal(media) {
    if (reducedMotion || strip) return; // the strip plays its pictures as they come into view
    media.reveal = gsap.to(media.material.uniforms.uProgress, {
      value: 1,
      duration: params.revealDuration,
      ease: 'none',
      scrollTrigger: { trigger: media.img, start: 'top bottom', end: 'bottom top', toggleActions: 'play reset restart reset' },
    });
  }

  const splits = []; // SplitText instances, reverted on destroy()

  // --- Captions: the project menu's unfold ----------------------------------------------

  // Each caption: number and first letter in masks, the rest of the title (spaces kept) in a box
  // that unfolds from zero width, a slanted divider after it, then the tags and Coming soon tag.
  const captions = items.map(({ el }) => {
    const caption = el.querySelector('.project-gallery__caption');
    const name = el.querySelector('.project-gallery__name');
    if (!caption || !name) return null;
    const divider = document.createElement('span');
    divider.className = 'project-gallery__divider';
    divider.setAttribute('aria-hidden', 'true');
    name.after(divider);
    const chars = SplitText.create(name, { type: 'chars', mask: 'chars' });
    const first = chars.chars[0];
    const body = document.createElement('span');
    body.className = 'project-gallery__body';
    const firstMask = first.parentElement;
    [...name.childNodes].filter((node) => node !== firstMask).forEach((node) => body.append(node));
    name.append(body);
    const index = el.querySelector('.project-gallery__index');
    const number = index ? SplitText.create(index, { type: 'words', mask: 'words' }) : null;
    const tags = el.querySelector('.project-gallery__tags');
    const soon = el.querySelector('.project-gallery__soon');
    splits.push(chars, ...(number ? [number] : []));

    const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
    const at = params.captionDelay;
    tl.fromTo([...(number?.words || []), first], { yPercent: 100 }, { yPercent: 0, duration: params.rise }, at)
      .fromTo(divider, { rotation: params.dividerAngle, scaleY: 0 }, { rotation: params.dividerAngle, scaleY: 1, duration: params.unfold }, at + 0.05)
      .fromTo(body, { width: 0 }, { width: () => body.scrollWidth, duration: params.unfold, ease: 'power4.inOut' }, at + 0.25)
      .fromTo(chars.chars.slice(1), { xPercent: 125 }, { xPercent: 0, duration: params.rise, stagger: params.charStagger }, at + 0.5);
    const after = at + 0.25 + params.unfold;
    if (tags) {
      const words = SplitText.create(tags, { type: 'words', mask: 'words' });
      splits.push(words);
      tl.fromTo(words.words, { xPercent: -105 }, { xPercent: 0, duration: params.tagsRise, stagger: params.tagsStagger }, after - 0.4);
    }
    if (soon) tl.fromTo(soon, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, after);
    // Once open, the title's width goes back to automatic, so it follows a resize.
    tl.eventCallback('onComplete', () => gsap.set(body, { width: 'auto' }));
    return { el, caption, tl, parts: [caption, tags, soon].filter(Boolean), trigger: null };
  }).filter(Boolean);

  // The heading and every caption (with its tags) move ahead of the page.
  const drifting = [];
  const heading = root.querySelector('.project-gallery__title');
  if (heading) drifting.push({ el: heading, amount: () => params.titleParallax });
  for (const { caption, el } of captions) {
    drifting.push({ el: caption, amount: () => params.textParallax, below: true });
    const tags = el.querySelector('.project-gallery__tags');
    if (tags) drifting.push({ el: tags, amount: () => params.textParallax, below: true });
  }

  function armCaption(entry) {
    const { caption, tl, parts } = entry;
    if (reducedMotion) {
      tl.progress(1);
      gsap.set(parts, { visibility: 'visible' });
      return;
    }
    gsap.set(parts, { visibility: 'visible' });
    tl.progress(0).pause();
    if (strip) return; // played as it comes into view (watchStrip)
    const play = () => tl.invalidate().restart();
    const reset = () => tl.pause(0);
    entry.trigger = ScrollTrigger.create({ trigger: caption, start: 'top bottom', end: 'bottom top', onEnter: play, onEnterBack: play, onLeave: reset, onLeaveBack: reset });
  }

  // --- Text (Arc's TextAnimation, cut down to what the gallery uses) -----------------------

  const textEls = [...root.querySelectorAll('[data-text-animation]')];
  const attr = (el, name, fallback) => {
    const value = parseFloat(el.getAttribute(`data-text-animation-${name}`));
    return Number.isNaN(value) ? fallback : value;
  };

  function textIn() {
    for (const el of textEls) {
      if (reducedMotion) {
        gsap.set(el, { autoAlpha: 1 });
        continue;
      }
      const duration = attr(el, 'in-duration', params.textInDuration);
      const delay = attr(el, 'in-delay', 0);
      const scrollTrigger = { trigger: el, start: 'top bottom', end: 'bottom top', toggleActions: 'play reset restart reset' };
      if (el.hasAttribute('data-text-animation-split')) {
        const split = SplitText.create(el, { type: 'lines', mask: 'lines' });
        splits.push(split);
        if (el === heading) headingLines = split.lines;
        gsap.set(el, { autoAlpha: 1 });
        if (strip) { // played as it comes into view (watchStrip)
          gsap.set(split.lines, { yPercent: 100 });
          continue;
        }
        gsap.fromTo(split.lines, { yPercent: 100 }, { yPercent: 0, stagger: attr(el, 'in-stagger', params.lineInStagger), ease: 'expo.out', duration, delay, scrollTrigger });
      } else {
        gsap.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, ease: 'power2.out', duration, delay, scrollTrigger });
      }
    }
  }

  // --- The click: into the case study, and the way back ------------------------------------

  let headingLines = null;
  let opening = false;

  function openProject(pos, href) {
    if (opening) return;
    opening = true;
    lenis?.stop(); // the gallery holds still from here (the router keeps it stopped under the page)
    const active = medias[pos];
    const out = gsap.timeline();
    for (const { tl } of captions) tl.timeScale(2).reverse();
    if (headingLines) out.to(headingLines, { yPercent: 100, duration: 0.4, ease: 'power2.out', stagger: 0.06 }, 0);
    for (const media of medias) {
      disarmReveal(media);
      const progress = media.material.uniforms.uProgress;
      const to = media === active ? 1 : 0;
      out.to(progress, { value: to, duration: params.openDuration * Math.abs(to - progress.value), ease: 'none' }, 0);
    }
    out.call(() => flyOut(active, href));
  }

  function disarmReveal(media) {
    media.reveal?.scrollTrigger?.kill();
    media.reveal?.kill();
    media.reveal = null;
  }

  /* A cover holding the picture of `media`, as a fixed element, and `place(t)` putting it between
     the tile (t 0, with the shader's crop: cover-fit to the frame, zoomed by uZoom, slid by uShift,
     in shares of the frame's height times the zoom; the shader's v points up, so a positive shift
     moves it down) and the full screen (t 1). The tile is measured when the cover is made. */
  function makeCover(media) {
    const box = media.img.getBoundingClientRect();
    const u = media.material.uniforms;
    const from = { x: box.left, y: box.top, w: box.width, h: box.height, zoom: u.uZoom.value, shift: u.uShift.value };
    const cover = document.createElement('div');
    cover.className = 'next-project-cover';
    cover.setAttribute('aria-hidden', 'true');
    cover.innerHTML = `<img class="next-project-cover__img" src="${media.img.currentSrc || media.img.src}" alt="">`;
    const coverImg = cover.firstElementChild;
    const state = { t: 0 };
    const place = () => {
      const t = state.t;
      if (t >= 1) {
        Object.assign(cover.style, { inset: '', left: '', top: '', width: '', height: '' });
        coverImg.style.transform = '';
        return;
      }
      const w = from.w + (viewport.width - from.w) * t;
      const h = from.h + (viewport.height - from.h) * t;
      Object.assign(cover.style, { inset: 'auto', left: `${from.x * (1 - t)}px`, top: `${from.y * (1 - t)}px`, width: `${w}px`, height: `${h}px` });
      const zoom = from.zoom + (1 - from.zoom) * t;
      coverImg.style.transform = `translateY(${(from.shift * from.zoom * h * (1 - t)).toFixed(2)}px) scale(${zoom})`;
    };
    const loaded = coverImg.complete ? Promise.resolve() : new Promise((resolve) => { coverImg.onload = coverImg.onerror = resolve; });
    return { cover, coverImg, state, place, loaded };
  }

  // The picture from its tile to the full screen, as a cover the case study opens under.
  function flyOut(media, href) {
    const { cover, coverImg, state, place, loaded } = makeCover(media);
    place();
    document.body.append(cover);
    const grown = loaded
      .then(() => { media.mesh.visible = false; })
      .then(() => gsap.to(state, { t: 1, duration: params.flipDuration, ease: params.flipEase, onUpdate: place }).then())
      .then(place);
    // The case study opens once the cover fills the screen, so it never shows around it.
    grown.then(() => openPage(href, { handoff: coverHandoff(cover, coverImg), back: goBack }));
  }

  // The gallery's project for a page's address, if it has one.
  const samePage = (a, b) => new URL(a, location.href).pathname === new URL(b, location.href).pathname;
  // With the loop a project shows twice: the one nearest the middle of the screen.
  const itemFor = (url) => {
    let best = -1;
    let far = Infinity;
    items.forEach(({ el }, i) => {
      if (!el.getAttribute('href') || el.hasAttribute('data-soon') || !samePage(el.getAttribute('href'), url)) return;
      const box = el.getBoundingClientRect();
      const d = Math.abs(box.left + box.width / 2 - viewport.width / 2);
      if (d < far) { far = d; best = i; }
    });
    return best;
  };

  /* The way back (step 4), for the router (openPage's `back`), however the page is closed: the
     case study plays its own exit while its picture slides down from the top over it (the hand-off
     reversed: `backCover` s, `backCoverEase`, the picture lagging `backLag` % inside it); under
     the cover the page is hidden and the picture shrinks into its tile (`flipDuration`, `flipEase`,
     to the tile's crop), turns back into the shader's picture, and the gallery builds in again
     around it. The page showing may be a later project (Next project): it goes back to that
     project's tile. The logo lands at the top of the index instead: under the cover the index
     moves there and the cover fades away. A page with no tile (the resume, opened from a case
     study) fades away. */
  async function goBack({ main, layer, exit, link, url }) {
    const pos = itemFor(url);
    const toTop = Boolean(link?.closest('.nav-logo'));
    if (pos < 0) {
      await exit();
      await gsap.to(layer, { opacity: 0, duration: 0.6, ease: 'power2.inOut' });
      buildIn();
      return undefined;
    }
    const media = medias[pos];
    const { cover, coverImg, state, place, loaded } = makeCover(media);
    state.t = 1;
    place();
    gsap.set(cover, { yPercent: -100 });
    document.body.append(cover);
    await loaded;
    // The gallery under the page, ready for the cover: every picture gone, the captions folded.
    for (const m of medias) {
      disarmReveal(m);
      m.material.uniforms.uProgress.value = m === media ? 1 : 0;
      m.mesh.visible = false;
    }
    await Promise.all([
      exit(),
      gsap.timeline({ delay: params.backDelay })
        .to(cover, { yPercent: 0, duration: params.backCover, ease: params.backCoverEase }, 0)
        .fromTo(coverImg, { yPercent: params.backLag }, { yPercent: 0, duration: params.backCover, ease: params.backCoverEase }, 0)
        .then(),
    ]);
    gsap.set(cover, { clearProps: 'transform' });
    gsap.set(coverImg, { clearProps: 'transform' });
    layer.style.opacity = '0';

    if (toTop) {
      if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
      else window.scrollTo(0, 0);
      ScrollTrigger.update();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      ScrollTrigger.refresh();
      await gsap.to(cover, { opacity: 0, duration: 1.2, ease: 'power2.inOut' });
      cover.remove();
      buildIn();
      return { returnFocus: false };
    }

    // The tile's place now (the parallax drawn once more for this scroll), then the shrink.
    parallax();
    const box = media.img.getBoundingClientRect();
    const u = media.material.uniforms;
    Object.assign(state, { t: 1 });
    const to = { x: box.left, y: box.top, w: box.width, h: box.height, zoom: u.uZoom.value, shift: u.uShift.value };
    const shrink = () => {
      const t = state.t;
      const w = to.w + (viewport.width - to.w) * t;
      const h = to.h + (viewport.height - to.h) * t;
      Object.assign(cover.style, { inset: 'auto', left: `${to.x * (1 - t)}px`, top: `${to.y * (1 - t)}px`, width: `${w}px`, height: `${h}px` });
      const zoom = to.zoom + (1 - to.zoom) * t;
      coverImg.style.transform = `translateY(${(to.shift * to.zoom * h * (1 - t)).toFixed(2)}px) scale(${zoom})`;
    };
    await gsap.to(state, { t: 0, duration: params.flipDuration, ease: params.flipEase, onUpdate: shrink });
    media.mesh.visible = Boolean(media.texture);
    renderer.render(scene, camera); // the shader's picture under the cover before it goes
    cover.remove();
    buildIn(media);
    return { returnFocus: false };
  }

  // The gallery as on arrival: the pictures build in (all but `kept`, already showing), the
  // captions unfold and the heading rises, wherever they are on screen.
  function buildIn(kept = null) {
    opening = false;
    if (strip) {
      ctx.add(() => {
        for (const media of medias) media.mesh.visible = Boolean(media.texture);
        resetStrip(kept);
      });
      return;
    }
    ctx.add(() => {
      for (const media of medias) {
        media.mesh.visible = Boolean(media.texture);
        if (media !== kept) media.material.uniforms.uProgress.value = 0;
        disarmReveal(media);
        armReveal(media);
      }
      for (const { tl, trigger } of captions) {
        tl.timeScale(1);
        if (trigger?.isActive) tl.invalidate().restart();
        else tl.pause(0);
      }
      if (headingLines) gsap.to(headingLines, { yPercent: 0, duration: 0.5, ease: 'expo.out', stagger: params.lineInStagger, delay: 0.3 });
    });
  }

  // Back on the index some other way (the layer closed without the way back): built in again.
  onSitePause((paused) => {
    if (paused || !opening || destroyed) return;
    requestAnimationFrame(() => {
      if (opening && !site.paused && !document.querySelector('.page-layer')) buildIn();
    });
  });

  if (click && !reducedMotion) {
    items.forEach(({ el }, pos) => {
      const href = el.getAttribute('href');
      if (!href || el.hasAttribute('data-soon')) return;
      // The pointer coming onto a project starts its page's fetch, so a click rarely waits for it.
      el.addEventListener('pointerenter', () => prefetch(href), { signal });
      el.addEventListener('click', (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); // the router leaves a prevented click alone
        if (!site.paused) ctx.add(() => openProject(pos, href));
      }, { signal });
    });
  }

  // --- Wiring ------------------------------------------------------------------------------

  resize();
  window.addEventListener('resize', resize, { signal });
  gsap.ticker.add(tick);

  // A strip on its own: the section holds for the row's travel, one pixel of scroll a pixel
  // sideways. Measured after the carousel's pin above it (refreshPriority below the carousel's).
  if (ownPin && !reducedMotion && track) {
    const travel = () => Math.max(0, track.scrollWidth - document.documentElement.clientWidth);
    // Looping: long enough to pass a whole set (the scroll moves back by one there), with room
    // left for a fast scroll's next step before the row's end.
    const length = () => (loop ? Math.max(loopAt() + 1, travel()) : travel());
    pinTrigger = ScrollTrigger.create({
      trigger: root,
      start: 'top top',
      end: () => `+=${length()}`,
      pin: true,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      refreshPriority: -2,
      onUpdate: (self) => {
        stripAt = self.progress;
        stripPx = self.scroll() - self.start;
      },
    });
    ctx.add(() => pinTrigger);
  }

  // The reveals wait for the pictures, the line splits for the fonts (as Arc's).
  const loaded = Promise.all(
    items.map(({ img }) => img.complete || new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true, signal });
      img.addEventListener('error', resolve, { once: true, signal });
    })),
  );
  loaded
    .then(() => {
      if (destroyed) return;
      ctx.add(() => medias.forEach(armReveal));
      ScrollTrigger.refresh();
      return document.fonts?.ready;
    })
    .then(() => {
      if (destroyed) return;
      ctx.add(() => {
        textIn();
        captions.forEach(armCaption);
      });
    });

  return {
    // The strip: its slide's progress (0 to 1), and whether its slide is showing.
    setStrip(p) { stripAt = p; },
    // The scroll its slide needs, in screen heights: its travel, one pixel of scroll per pixel
    // sideways, over the share of the slide it moves in (STRIP.from to STRIP.to).
    stripScreens() {
      if (!strip || !track) return null;
      const travel = Math.max(0, track.scrollWidth - document.documentElement.clientWidth);
      return travel / window.innerHeight / (STRIP.to - STRIP.from);
    },
    setActive,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      gsap.ticker.remove(tick);
      lingerCall?.kill();
      controller.abort();
      ScrollTrigger.removeEventListener('refreshInit', onRefreshInit);
      ScrollTrigger.removeEventListener('refresh', onRefresh);
      for (const { el } of [...items, ...drifting]) el.style.translate = '';
      ctx.revert();
      for (const split of splits) split.revert();
      for (const media of medias) {
        media.material.dispose();
        media.texture?.dispose();
      }
      geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
