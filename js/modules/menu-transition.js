/**
 * From the project menu into a case study, and back (PAGE-TRANSITION-BRIEF.md, step 3).
 *
 * Registered with the router (core/router.js setTransition) by field-scene.js, for clicks on a
 * project menu entry that has a picture (data-bg) and a page. The router opens the case study in
 * its layer, invisible, with the index still drawing beneath; this plays the way in, then the
 * router pauses the index.
 *
 * The way in (TIMING, seconds from the click):
 *   0         the titles fold away (the menu's own fold, at double speed); the field pins the
 *             project's picture, so nothing else can change it
 *   resolveAt the glyphs resolve into the picture itself (glyphEffect to 0, the layer's strength
 *             to 1, for that picture only), so the field shows it as a plain picture covering
 *             the screen, the same picture and fit as the case study's header image
 *   flyAt     the clicked title flies from its place in the menu to the case study's h1 (a copy
 *             of it, in the menu's typeface, scaled to the h1's size)
 *   showAt    the layer fades in over the field: the header image lands on the same picture
 *   end       the h1 shows in place of the copy
 *
 * The way back plays it in reverse: the layer fades out to the field's picture, the title flies
 * back to its menu entry, the picture turns back into glyphs and the titles unfold; the copy
 * holds in the title's place until the unfold has finished, then the real title takes over and
 * the picture is let go (cleared, unless the pointer is on that entry).
 *
 * The h1 and the menu title should be set in the same typeface (case-study.css), so the flight
 * is a move and a scale. Reduced motion: a crossfade of FADE seconds, no flight.
 */

import { gsap, reducedMotion } from '../core/setup.js';
import { setTransition } from '../core/router.js';

export const TIMING = {
  resolveAt: 0.1, // the glyphs resolving into the picture
  resolve: 0.8,
  resolveEase: 'settle',
  flyAt: 0.3, // the title's flight
  fly: 1,
  flyEase: 'hop',
  showAt: 0.9, // the case study fading in over the field
  show: 0.4,
  // The way back
  hide: 0.4, // the case study fading out
  backFlyAt: 0.2,
  backResolveAt: 0.3, // the picture turning back into glyphs
  unfoldAt: 0.4, // the titles unfolding (each then has the unfold's own delays)
};
const FADE = 0.4; // reduced motion
const LOOK = ['glyphEffect', 'glyphAmount'];

// The box of an element's first line of text (font metrics only, whatever its line height).
function textBox(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const node = walker.nextNode();
  if (!node) return null;
  const range = document.createRange();
  range.selectNodeContents(node);
  const rect = range.getClientRects()[0] || range.getBoundingClientRect();
  return { left: rect.left, top: rect.top, size: parseFloat(getComputedStyle(element).fontSize) || 16 };
}

export function createMenuTransition({ field, menu }) {
  if (!field || !menu) return null;
  let trip = null; // the way in's record, for the way back

  // The clicked title's own text (its first letter and the unfolding rest), hidden while its copy flies.
  const titleParts = (item) => [item.querySelector('.project-menu__label'), item.querySelector('.project-menu__body')].filter(Boolean);
  const hideTitle = (item, hidden) => titleParts(item).forEach((el) => { el.style.visibility = hidden ? 'hidden' : ''; });

  // The picture's look as drawn now (its own value, else the keyframes').
  const lookNow = (bg) => Object.fromEntries(LOOK.map((key) => [key, field.pictureValue(bg, key) ?? field.state[key]]));
  const applyLook = (bg, look) => LOOK.forEach((key) => field.setPictureValue(bg, key, look[key]));

  // A copy of the title in the menu's typeface, placed so its text sits on `box`.
  function makeCopy(item, from) {
    const style = getComputedStyle(item);
    const copy = document.createElement('span');
    copy.className = 'menu-transition__title';
    copy.setAttribute('aria-hidden', 'true');
    copy.textContent = item.dataset.title || item.textContent.trim();
    Object.assign(copy.style, {
      fontFamily: style.fontFamily,
      fontWeight: style.fontWeight,
      letterSpacing: style.letterSpacing,
      fontSize: `${from.size}px`,
      color: '#fff',
    });
    document.body.appendChild(copy);
    const own = textBox(copy);
    const rect = copy.getBoundingClientRect();
    const offset = { x: own.left - rect.left, y: own.top - rect.top };
    // Where the copy goes for its text to sit on a box, at that box's size.
    const place = (box) => {
      const scale = box.size / from.size;
      return { x: box.left - offset.x * scale, y: box.top - offset.y * scale, scale };
    };
    gsap.set(copy, { ...place(from), transformOrigin: '0 0' });
    return { copy, place };
  }

  async function leave({ link, main, layer }) {
    const item = link.closest('.project-menu__item');
    const bg = item.dataset.bg;
    const heading = main.querySelector('h1');
    field.pinImage(bg);
    const saved = Object.fromEntries(LOOK.map((key) => [key, field.pictureValue(bg, key)]));
    const look = lookNow(bg);
    const from = textBox(item.querySelector('.project-menu__label'));
    trip = { item, bg, saved, from, look: { ...look }, view: [innerWidth, innerHeight] };
    menu.leave();

    if (reducedMotion || !from || !heading) {
      applyLook(bg, { glyphEffect: 0, glyphAmount: 1 });
      await gsap.to(layer, { opacity: 1, duration: reducedMotion ? FADE : TIMING.show });
      return;
    }

    const to = textBox(heading);
    const { copy, place } = makeCopy(item, from);
    hideTitle(item, true);
    heading.style.visibility = 'hidden';
    const tl = gsap.timeline();
    tl.to(look, {
      glyphEffect: 0,
      glyphAmount: 1,
      duration: TIMING.resolve,
      ease: TIMING.resolveEase,
      onUpdate: () => applyLook(bg, look),
    }, TIMING.resolveAt);
    if (to) tl.to(copy, { ...place(to), color: getComputedStyle(heading).color, duration: TIMING.fly, ease: TIMING.flyEase }, TIMING.flyAt);
    tl.to(layer, { opacity: 1, duration: TIMING.show, ease: 'power1.inOut' }, TIMING.showAt);
    await tl;
    heading.style.visibility = '';
    copy.remove();
    hideTitle(item, false);
  }

  async function back({ main, layer }) {
    const t = trip;
    trip = null;
    if (!t) {
      await gsap.to(layer, { opacity: 0, duration: FADE });
      return;
    }
    const { item, bg, saved } = t;
    const heading = main.querySelector('h1');
    const look = lookNow(bg);
    // The menu's title is folded now, so it flies back to where it was clicked; if the window
    // has changed size since, that place is gone and the title just unfolds where it is.
    const sameView = t.view[0] === innerWidth && t.view[1] === innerHeight;
    const to = heading && textBox(heading);
    const fly = !reducedMotion && sameView && t.from && to;

    const tl = gsap.timeline();
    let copy = null;
    if (fly) {
      const made = makeCopy(item, t.from);
      copy = made.copy;
      gsap.set(copy, { ...made.place(to), color: getComputedStyle(heading).color });
      heading.style.visibility = 'hidden';
      hideTitle(item, true);
      tl.to(copy, { ...made.place(t.from), color: '#fff', duration: TIMING.fly, ease: TIMING.flyEase }, TIMING.backFlyAt);
    }
    tl.to(layer, { opacity: 0, duration: reducedMotion ? FADE : TIMING.hide, ease: 'power1.inOut' }, 0);
    tl.to(look, {
      ...t.look,
      duration: reducedMotion ? 0 : TIMING.resolve,
      ease: TIMING.resolveEase,
      onUpdate: () => applyLook(bg, look),
    }, reducedMotion ? 0 : TIMING.backResolveAt);
    const unfolded = new Promise((resolve) => tl.call(() => menu.back().then(resolve), null, reducedMotion ? 0 : TIMING.unfoldAt));
    await Promise.all([tl, unfolded]);

    LOOK.forEach((key) => field.setPictureValue(bg, key, saved[key]));
    copy?.remove();
    hideTitle(item, false);
    if (heading) heading.style.visibility = '';
    field.pinImage(null);
    if (!item.matches(':hover')) field.setImage(null);
  }

  const value = {
    accepts: (link) => Boolean(
      link.classList.contains('project-menu__item')
      && link.dataset.bg
      && !link.hasAttribute('data-soon')
      && link.closest('.statement-carousel')?.classList.contains('is-menu'),
    ),
    leave,
    back,
  };
  setTransition(value);
  return value;
}
