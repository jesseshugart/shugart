/*
 * Project gallery: the scrolling gallery meant to replace the project menu (Arc import 4, step 1,
 * 2026-12-02). Rebuilt from Arc's "Pixel Image Reveal Gallery" (library/gsap-threejs-codrops),
 * itself from "Pixel Image Effect with GSAP and Three.js" by Chakib Mazouni for Codrops
 * (https://tympanus.net/codrops/?p=107628). MIT License (per the source's README).
 *
 * An editorial grid of the projects' pictures. Each is drawn by a three.js shader: as it scrolls
 * into view it builds in from the top, row by row, behind a band of randomly lit blocks
 * (`pixelColor`, `pixelSize`), over `revealDuration`; it resets once it has scrolled off and
 * builds in again when it comes back. The heading's lines rise out of masks.
 *
 * Captions (2026-12-02, Jesse: the old menu's text animations): each caption plays the project
 * menu's unfold as it comes into view (project-menu.js UNFOLD timings): the number and first letter
 * rise from masks (0.75 s), a 20 degree divider draws in (1 s, from 0.05 s), the rest of the title
 * unfolds from zero width (1 s power4.inOut, from 0.25 s), its letters sliding in from the right
 * (0.75 s, 0.05 s apart, from 0.5 s); then the tags slide in from the right as the menu's meta line
 * did (0.6 s power3.out) and a Coming soon tag fades in. It resets once the caption has left the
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
 * Step 1 is the look only: no click handling yet (a project's link loads its case study as a
 * plain link). Arc's detail view (Flip into a fixed layer) is left out: the click will hand off to
 * the router instead (step 3).
 *
 * Markup: `[data-project-gallery]` holding `.project-gallery__item` elements, each with an <img>
 * (the layout and alt text; the shader draws the picture over it). An item marked `data-soon`
 * without a picture gets a hatched stand-in.
 */

import * as THREE from 'three';
import { gsap, ScrollTrigger, SplitText, reducedMotion } from '../core/setup.js';
import { heroPixelRatio } from '../core/render-scale.js';
import { site } from '../core/site.js';
import { vertexShader, fragmentShader } from './project-gallery-shaders.js';

export const params = {
  revealDuration: 1.6, // seconds for a picture to build in (Arc's)
  pixelSize: 20, // block width, css px (Arc's)
  pixelColor: '#242424', // the blocks at the reveal's edge (Arc's)
  maxPixelRatio: 2,
  // Text (Arc's fallbacks): lines rise from masks, other text fades.
  textInDuration: 0.6,
  lineInStagger: 0.06,
  // Captions: the project menu's unfold (project-menu.js UNFOLD), from `captionDelay` s after the
  // caption enters the screen.
  captionDelay: 0.3,
  rise: 0.75, // number and first letter rising; trailing letters sliding in
  unfold: 1, // the title unfolding, and the divider drawing in
  charStagger: 0.05,
  dividerAngle: 20,
  tagsRise: 0.6, // the tags sliding in (the menu's meta line, HOVER.rise)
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

export function init(root = document.querySelector('[data-project-gallery]')) {
  if (!root) return null;

  const controller = new AbortController();
  const { signal } = controller;
  const ctx = gsap.context(() => {}, root);
  let destroyed = false;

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

  // Each plane follows its picture's box every frame, so it keeps up with Lenis.
  function place({ img, mesh, material }) {
    const box = img.getBoundingClientRect();
    mesh.scale.set(box.width, box.height, 1);
    mesh.position.set(box.left + box.width / 2 - viewport.width / 2, viewport.height / 2 - box.top - box.height / 2, 0);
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
    const onScreen = box.bottom > 0 && box.top < viewport.height;
    if (onScreen !== shown) {
      shown = onScreen;
      renderer.domElement.style.visibility = onScreen ? '' : 'hidden';
    }
    if (!onScreen) return;
    for (const media of medias) {
      media.material.uniforms.uGridSize.value = params.pixelSize;
      media.material.uniforms.uColor.value.set(params.pixelColor);
      place(media);
    }
    parallax();
    renderer.render(scene, camera);
  }

  // A picture builds in as it enters the screen and resets once it has left (Arc's).
  function armReveal(media) {
    if (reducedMotion) return;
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
    if (tags) tl.fromTo(tags, { xPercent: 40, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: params.tagsRise }, after - 0.4);
    if (soon) tl.fromTo(soon, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4 }, after);
    // Once open, the title's width goes back to automatic, so it follows a resize.
    tl.eventCallback('onComplete', () => gsap.set(body, { width: 'auto' }));
    return { el, caption, tl, parts: [caption, tags, soon].filter(Boolean) };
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

  function armCaption({ caption, tl, parts }) {
    if (reducedMotion) {
      tl.progress(1);
      gsap.set(parts, { visibility: 'visible' });
      return;
    }
    gsap.set(parts, { visibility: 'visible' });
    tl.progress(0).pause();
    const play = () => tl.invalidate().restart();
    const reset = () => tl.pause(0);
    ScrollTrigger.create({ trigger: caption, start: 'top bottom', end: 'bottom top', onEnter: play, onEnterBack: play, onLeave: reset, onLeaveBack: reset });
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
        gsap.set(el, { autoAlpha: 1 });
        gsap.fromTo(split.lines, { yPercent: 100 }, { yPercent: 0, stagger: attr(el, 'in-stagger', params.lineInStagger), ease: 'expo.out', duration, delay, scrollTrigger });
      } else {
        gsap.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, ease: 'power2.out', duration, delay, scrollTrigger });
      }
    }
  }

  // --- Wiring ------------------------------------------------------------------------------

  resize();
  window.addEventListener('resize', resize, { signal });
  gsap.ticker.add(tick);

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
    destroy() {
      if (destroyed) return;
      destroyed = true;
      gsap.ticker.remove(tick);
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
