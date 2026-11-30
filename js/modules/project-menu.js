/**
 * Project menu (index.html and slide-one-test.html; LANDING-PAGE-BRIEF.md, scene 3)
 *
 * The carousel's last slide, so the field keeps running behind it. A list of project titles.
 *
 * Hover (2026-11-29, Jesse: directions 1 and 3 of the hover rethink, so the hover leads into the
 * page transition, PAGE-TRANSITION-BRIEF.md): there is no preview card any more. The field is the
 * preview: each hover is announced as `project-menu:hover` on document ({ index, item, bg }, or
 * index -1 on leaving), and the field redraws that project's picture across the whole screen.
 * The title is the doorway: the hovered title brightens and its meta line (its tags, and its
 * descriptor) unfolds from its divider, the same unfold as the titles' entrance (width from 0,
 * HOVER.unfold s power4.inOut, its two lines sliding in from the right, HOVER.rise s power3.out,
 * HOVER.stagger apart); the other titles dim and their dividers fold back (to HOVER.foldTo of
 * their height). Leaving folds the meta line back (HOVER.close s) and the dividers return. A
 * darker zone behind the list while a project is hovered (.project-menu__scrim, CSS) keeps the
 * titles readable over the glyphs. The click-through to the case study comes later.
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
 * Markup: .project-menu__list > li > a.project-menu__item (data-bg, data-tags, data-desc,
 * data-soon for entries whose page doesn't exist yet). data-img and data-variant belonged to the
 * old card and are no longer read.
 */

import { gsap, SplitText, reducedMotion } from '../core/setup.js';

const UNFOLD = {
  delay: 0.5,          // when the first title starts
  itemStagger: 0.15,   // and the gap before each next one
  rise: 0.75,          // number and first letter rising; trailing letters sliding in
  unfold: 1,           // the title unfolding, and the divider drawing in
  charStagger: 0.05,   // between trailing letters
  dividerAngle: 20,    // degrees
};

// The hover: the meta line unfolding from the hovered title's divider, the others folding back.
const HOVER = {
  unfold: 0.8,  // the meta line's width, from 0 (power4.inOut)
  rise: 0.6,    // its tags and descriptor sliding in from the right (power3.out)
  stagger: 0.08,
  close: 0.45,  // folding back on leaving (power3.inOut)
  foldTo: 0.35, // the other titles' dividers, as a share of their height
  fold: 0.5,    // and how long they take
};

export function init() {
  const menu = document.querySelector('.project-menu');
  if (!menu) return null;
  const list = menu.querySelector('.project-menu__list');
  const items = [...menu.querySelectorAll('.project-menu__item')];

  // A darker zone behind the list, shown while a project is hovered.
  const slide = menu.closest('.statement-carousel__slide--menu');
  if (slide && !slide.querySelector('.project-menu__scrim')) {
    const scrim = document.createElement('div');
    scrim.className = 'project-menu__scrim';
    scrim.setAttribute('aria-hidden', 'true');
    slide.prepend(scrim);
  }

  // Each entry: number, title and divider (and its Coming soon tag), for the unfold; then its
  // meta line (tags and descriptor), for the hover.
  const metas = items.map((item, i) => {
    const title = item.textContent.trim();
    item.dataset.title = title;
    item.innerHTML = `
      <span class="project-menu__index" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
      <span class="project-menu__label">${title}</span>
      <span class="project-menu__divider" aria-hidden="true"></span>
      ${item.hasAttribute('data-soon') ? '<span class="project-menu__soon">Coming soon</span>' : ''}`;
    if (item.hasAttribute('data-soon')) {
      item.setAttribute('role', 'link');
      item.setAttribute('aria-disabled', 'true');
      item.tabIndex = 0;
    }
    const meta = document.createElement('span');
    meta.className = 'project-menu__meta';
    const inner = document.createElement('span');
    inner.className = 'project-menu__meta-inner';
    const tags = document.createElement('span');
    tags.className = 'project-menu__tags';
    tags.textContent = item.dataset.tags || '';
    const desc = document.createElement('span');
    desc.className = 'project-menu__desc';
    desc.textContent = item.dataset.desc || '';
    inner.append(tags, desc);
    meta.append(inner);
    item.append(meta);
    gsap.set(meta, { width: 0 });
    gsap.set([tags, desc], { xPercent: 40, opacity: 0 });
    return { meta, lines: [tags, desc], divider: item.querySelector('.project-menu__divider') };
  });

  let active = -1;
  let entranceDone = false; // the dividers belong to the entrance until it has finished
  function unfoldMeta(index, on) {
    const m = metas[index];
    if (!m) return;
    gsap.killTweensOf([m.meta, ...m.lines]);
    const speed = reducedMotion ? 0 : 1;
    if (on) {
      gsap.to(m.meta, {
        width: () => m.meta.scrollWidth,
        duration: HOVER.unfold * speed,
        ease: 'power4.inOut',
        onComplete: () => gsap.set(m.meta, { width: 'auto' }),
      });
      gsap.to(m.lines, { xPercent: 0, opacity: 1, duration: HOVER.rise * speed, stagger: HOVER.stagger, ease: 'power3.out', delay: 0.15 * speed });
    } else {
      gsap.to(m.meta, { width: 0, duration: HOVER.close * speed, ease: 'power3.inOut' });
      gsap.to(m.lines, { xPercent: 40, opacity: 0, duration: HOVER.close * speed, ease: 'power3.inOut' });
    }
  }
  function foldDividers() {
    if (!entranceDone) return;
    const speed = reducedMotion ? 0 : 1;
    metas.forEach((m, i) => gsap.to(m.divider, {
      scaleY: active >= 0 && i !== active ? HOVER.foldTo : 1,
      duration: HOVER.fold * speed,
      ease: 'power3.out',
      overwrite: 'auto',
    }));
  }

  // Held while the titles unfold on the way back from a case study (back()): no hover until
  // they're all open, then the entry under the pointer (or with focus) answers.
  let hoverHeld = false;
  function open(index) {
    if (hoverHeld) return;
    if (index === active) return;
    if (active >= 0) unfoldMeta(active, false);
    active = index;
    items.forEach((item, i) => item.classList.toggle('is-active', i === index));
    list.classList.toggle('has-active', index >= 0);
    slide?.classList.toggle('has-active', index >= 0);
    document.dispatchEvent(new CustomEvent('project-menu:hover', {
      detail: { index, item: items[index] || null, bg: items[index]?.dataset.bg || null },
    }));
    if (index >= 0) unfoldMeta(index, true);
    foldDividers();
  }

  // Leaving the list folds everything back.
  function close() {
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
  let unfolded = []; // waiting for the unfold to finish (back())
  entrance.eventCallback('onComplete', () => {
    refit();
    entranceDone = true;
    foldDividers();
    if (hoverHeld) {
      hoverHeld = false;
      const under = items.findIndex((item) => item.matches(':hover') || item === document.activeElement);
      if (under >= 0) open(under);
    }
    unfolded.splice(0).forEach((resolve) => resolve());
  });
  let shown = false;

  return {
    show(on) {
      if (on === shown) return;
      shown = on;
      hoverHeld = false; // leaving the slide mid-unfold must not leave the hover held
      if (reducedMotion) {
        entrance.progress(1);
        entranceDone = true;
        if (!on) close();
        return;
      }
      if (on) {
        // Measured again when unfolding from folded, in case a web font loaded since.
        if (entrance.progress() === 0) entrance.invalidate();
        entrance.timeScale(1).play();
      }
      else {
        close();
        entranceDone = false;
        gsap.killTweensOf(metas.map((m) => m.divider));
        entrance.timeScale(2).reverse();
      }
    },
    // For the page transitions (menu-to-page.js): fold every title away at double speed, as
    // leaving the slide does, while the menu stays the slide showing, resolving once the last
    // title has gone (the timeline's empty lead-in, UNFOLD.delay, isn't waited for); and unfold
    // them again, resolving once they're all open.
    leave() {
      close();
      entranceDone = false;
      gsap.killTweensOf(metas.map((m) => m.divider));
      if (reducedMotion) {
        entrance.progress(0);
        return Promise.resolve();
      }
      const left = Math.max(0, entrance.time() - UNFOLD.delay) / 2;
      entrance.timeScale(2).reverse();
      return new Promise((resolve) => gsap.delayedCall(left, resolve));
    },
    back() {
      return new Promise((resolve) => {
        if (!shown) {
          resolve();
          return;
        }
        if (reducedMotion) {
          entrance.progress(1);
          entranceDone = true;
          resolve();
          return;
        }
        hoverHeld = true;
        unfolded.push(resolve);
        // Two frames later (2026-11-30, Jesse: a stutter at the very start): the router removes the
        // case study and wakes the index (scrolling, drawing, the page made interactive again) right
        // after this is called; the unfold starts once that heavy frame is over, on a settled page.
        // From folded it starts past the entrance's empty lead-in (UNFOLD.delay), so coming back
        // from a case study the first title moves at once (Jesse: a second of nothing before it).
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!shown || !hoverHeld) return; // the slide was left meanwhile
          if (entrance.progress() === 0) {
            entrance.invalidate();
            entrance.timeScale(1).play(UNFOLD.delay);
          } else entrance.timeScale(1).play();
        }));
      });
    },
    // Play the unfold again from folded (menu-wipe.js: arriving on the menu under the black, the
    // titles unfold as it fades rather than while hidden).
    replay() {
      if (!shown) return;
      close();
      entranceDone = false;
      gsap.killTweensOf(metas.map((m) => m.divider));
      if (reducedMotion) {
        entrance.progress(1);
        entranceDone = true;
        return;
      }
      entrance.invalidate();
      entrance.timeScale(1).restart(true);
    },
    items,
  };
}
