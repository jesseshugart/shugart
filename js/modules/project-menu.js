/**
 * Project menu (slide-one-test.html; LANDING-PAGE-BRIEF.md, scene 3)
 *
 * The carousel's last slide, so the field keeps running behind it. A list of project titles;
 * hovering (or focusing) one opens its preview card on the stage to the right: the image
 * wipes open with a clip-path from one of three directions (the card's variant) while the
 * title, tags and descriptor slide in. Rebuilt from the old landing page (old js/main.js),
 * keeping its timings: image open 1 s power3.out, close 0.75 s power3.out (1 s power2.out
 * when leaving the list), text 0.5 s from 75 px away, outgoing card fading over 0.5 s after
 * 0.2 s.
 *
 * Each hover is announced as `project-menu:hover` on document ({ index, item, bg }, or
 * index -1 on leaving), so the WebGL background can redraw that project's image.
 *
 * The entrance is triggered, not scrubbed: when the carousel arrives on this slide (show(true))
 * the titles unfold, and when it leaves (show(false)) they fold back up, twice as fast. The
 * unfold is rebuilt from the Arc library's Unfolding Letter Menu (codegrid-wearecasey-menu),
 * with its timings: from 0.5s, one title every 0.15s; its number and first letter rise from
 * their masks (0.75s), a slanted divider draws in beside the letter (1s, from 0.05s), then
 * the rest of the title unfolds from zero width, pushing the divider along (1s power4.inOut,
 * from 0.25s), its letters sliding in from the right one after another (0.75s, 0.05s apart,
 * from 0.5s); a Coming soon tag fades in once its title has unfolded. Default ease power3.out.
 *
 * Markup: .project-menu__list > li > a.project-menu__item (data-variant 1 to 3, data-img,
 * data-bg, data-tags, data-desc, data-fit="contain" for artwork that mustn't be cropped,
 * data-soon for entries whose page doesn't exist yet), and an empty .project-menu__stage.
 */

import { gsap, SplitText, reducedMotion } from '../core/setup.js';

// Where each variant's image is collapsed to before it wipes open, and where its text starts.
const CLOSED = {
  1: 'inset(100% 0% 0% 0%)', // up from the bottom edge
  2: 'inset(0% 0% 0% 100%)', // in from the right edge
  3: 'inset(0% 100% 0% 0%)', // in from the left edge
};
const OPEN = 'inset(0% 0% 0% 0%)';
const TEXT_FROM = {
  1: { title: { x: 75 }, tags: { y: -75 }, desc: { x: -75 } },
  2: { title: { x: -75 }, tags: { y: -75 }, desc: { y: 75 } },
  3: { title: { x: 75 }, tags: { y: 75 }, desc: { x: 75 } },
};

const UNFOLD = {
  delay: 0.5,          // when the first title starts
  itemStagger: 0.15,   // and the gap before each next one
  rise: 0.75,          // number and first letter rising; trailing letters sliding in
  unfold: 1,           // the title unfolding, and the divider drawing in
  charStagger: 0.05,   // between trailing letters
  dividerAngle: 20,    // degrees
};

export function init() {
  const menu = document.querySelector('.project-menu');
  const stage = document.querySelector('.project-menu__stage');
  if (!menu || !stage) return null;
  const list = menu.querySelector('.project-menu__list');
  const items = [...menu.querySelectorAll('.project-menu__item')];

  // Each entry: number, title and divider (and its Coming soon tag), for the unfold.
  items.forEach((item, i) => {
    const title = item.textContent.trim();
    item.dataset.title = title;
    item.innerHTML = `
      <span class="project-menu__index" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
      <span class="project-menu__label">${title}</span>
      <span class="project-menu__divider" aria-hidden="true"></span>
      ${item.hasAttribute('data-soon') ? '<span class="project-menu__soon">Coming soon</span>' : ''}`;
  });

  // One card per entry.
  const cards = items.map((item) => {
    const variant = TEXT_FROM[item.dataset.variant] ? item.dataset.variant : '1';
    if (item.hasAttribute('data-soon')) {
      item.setAttribute('role', 'link');
      item.setAttribute('aria-disabled', 'true');
      item.tabIndex = 0;
    }
    const card = document.createElement('div');
    card.className = `project-menu__card project-menu__card--v${variant}`;
    const img = item.dataset.img
      ? `<img src="${item.dataset.img}" alt="" loading="lazy" decoding="async"${item.dataset.fit ? ` style="object-fit:${item.dataset.fit}"` : ''}>`
      : '<span class="project-menu__placeholder">Image to come</span>';
    card.innerHTML = `
      <div class="project-menu__img${item.dataset.fit ? ' is-contain' : ''}">${img}</div>
      <div class="project-menu__title">${item.dataset.title}</div>
      <div class="project-menu__tags">${item.dataset.tags || ''}</div>
      <div class="project-menu__desc">${item.dataset.desc || ''}</div>`;
    stage.append(card);
    const parts = {
      card,
      variant,
      img: card.querySelector('.project-menu__img'),
      title: card.querySelector('.project-menu__title'),
      tags: card.querySelector('.project-menu__tags'),
      desc: card.querySelector('.project-menu__desc'),
    };
    hide(parts, true);
    gsap.set(card, { autoAlpha: 0 });
    return parts;
  });

  // A card's text back to where it starts (and its image collapsed when `instant`).
  function hide(c, instant = false) {
    for (const key of ['title', 'tags', 'desc']) gsap.set(c[key], { ...TEXT_FROM[c.variant][key], opacity: 0 });
    if (instant) gsap.set(c.img, { clipPath: CLOSED[c.variant] });
  }

  let active = -1;
  function open(index) {
    if (index === active) return;
    const instant = reducedMotion ? 0 : 1;
    if (active >= 0) {
      const old = cards[active];
      gsap.killTweensOf([old.card, old.img]);
      gsap.to(old.img, { clipPath: CLOSED[old.variant], duration: 0.75 * instant, ease: 'power3.out' });
      gsap.to(old.card, { autoAlpha: 0, duration: 0.5 * instant, delay: 0.2 * instant });
      hide(old);
    }
    active = index;
    items.forEach((item, i) => item.classList.toggle('is-active', i === index));
    list.classList.toggle('has-active', index >= 0);
    document.dispatchEvent(new CustomEvent('project-menu:hover', {
      detail: { index, item: items[index] || null, bg: items[index]?.dataset.bg || null },
    }));
    if (index < 0) return;
    const c = cards[index];
    gsap.killTweensOf([c.card, c.img, c.title, c.tags, c.desc]);
    gsap.set(c.card, { zIndex: 2 });
    cards.forEach((other) => other !== c && gsap.set(other.card, { zIndex: 1 }));
    gsap.to(c.card, { autoAlpha: 1, duration: 0.1 * instant });
    gsap.to([c.title, c.tags, c.desc], { x: 0, y: 0, opacity: 1, duration: 0.5 * instant });
    gsap.to(c.img, { clipPath: OPEN, duration: 1 * instant, ease: 'power3.out' });
  }

  // Leaving the list closes the card: image back over 1 s, then the card fades.
  function close() {
    if (active < 0) return;
    const c = cards[active];
    const instant = reducedMotion ? 0 : 1;
    gsap.killTweensOf([c.card, c.img]);
    gsap.to(c.img, { clipPath: CLOSED[c.variant], duration: 1 * instant, ease: 'power2.out' });
    gsap.to(c.card, { autoAlpha: 0, duration: 0.5 * instant, delay: 0.2 * instant });
    hide(c);
    open(-1);
  }

  items.forEach((item, i) => {
    item.addEventListener('mouseenter', () => open(i));
    item.addEventListener('focus', () => open(i));
    if (item.hasAttribute('data-soon')) item.addEventListener('click', (event) => event.preventDefault());
  });
  list.addEventListener('mouseleave', close);
  list.addEventListener('focusout', (event) => {
    if (!list.contains(event.relatedTarget)) close();
  });

  // The unfold. Each title: its number and first letter in masks, the rest (spaces included)
  // in a box that unfolds from zero width, then its divider and tag.
  const parts = items.map((item) => {
    const label = item.querySelector('.project-menu__label');
    const chars = SplitText.create(label, { type: 'chars', mask: 'chars' }).chars;
    const first = chars[0];
    const body = document.createElement('span');
    body.className = 'project-menu__body';
    const firstMask = first.parentElement;
    [...label.childNodes].filter((node) => node !== firstMask).forEach((node) => body.append(node));
    label.after(body);
    const number = SplitText.create(item.querySelector('.project-menu__index'), { type: 'words', mask: 'words' }).words;
    return {
      rise: [...number, first],
      rest: chars.slice(1),
      body,
      divider: item.querySelector('.project-menu__divider'),
      soon: item.querySelector('.project-menu__soon'),
    };
  });
  parts.forEach(({ rise, rest, body, divider, soon }) => {
    gsap.set(rise, { yPercent: 100 });
    gsap.set(rest, { xPercent: 125 });
    gsap.set(body, { width: 0 });
    gsap.set(divider, { rotation: UNFOLD.dividerAngle, scaleY: 0 });
    if (soon) gsap.set(soon, { opacity: 0 });
  });
  // Every step has fixed start values (fromTo), so the timeline can be re-measured
  // (invalidate) at any point without losing where it folds back to.
  const entrance = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
  parts.forEach(({ rise, rest, body, divider, soon }, i) => {
    const start = UNFOLD.delay + i * UNFOLD.itemStagger;
    entrance
      .fromTo(rise, { yPercent: 100 }, { yPercent: 0, duration: UNFOLD.rise }, start)
      .fromTo(divider, { rotation: UNFOLD.dividerAngle, scaleY: 0 }, { rotation: UNFOLD.dividerAngle, scaleY: 1, duration: UNFOLD.unfold }, start + 0.05)
      .fromTo(body, { width: 0 }, { width: () => body.scrollWidth, duration: UNFOLD.unfold, ease: 'power4.inOut' }, start + 0.25)
      .fromTo(rest, { xPercent: 125 }, { xPercent: 0, duration: UNFOLD.rise, stagger: UNFOLD.charStagger }, start + 0.5);
    if (soon) entrance.fromTo(soon, { opacity: 0 }, { opacity: 1, duration: 0.4 }, start + 0.25 + UNFOLD.unfold);
  });

  /* The titles are sized with the window (vw), but the unfold animates each title's width to a
     number of pixels. Once the list is fully open the widths go back to automatic, so the
     titles follow any resize; the timeline is re-measured, so folding back starts from the
     widths they have then. A resize mid-unfold is caught when the unfold completes. */
  function refit() {
    if (entrance.progress() < 1) return;
    parts.forEach(({ body }) => gsap.set(body, { width: 'auto' }));
    entrance.invalidate();
  }
  let refitQueued = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(refitQueued);
    refitQueued = requestAnimationFrame(refit);
  });
  entrance.eventCallback('onComplete', refit);
  let shown = false;

  return {
    show(on) {
      if (on === shown) return;
      shown = on;
      if (reducedMotion) {
        entrance.progress(1);
        return;
      }
      if (on) {
        // Measured again when unfolding from folded, in case a web font loaded since.
        if (entrance.progress() === 0) entrance.invalidate();
        entrance.timeScale(1).play();
      }
      else {
        close();
        entrance.timeScale(2).reverse();
      }
    },
  };
}
