/**
 * Next project (2026-11-30, Jesse; after camillemormal.com's case study ending): past the end of a
 * case study, the next project's picture waits as a card in the middle of the screen; scrolling on
 * grows it to fill the screen, a counter running 0 to 100.
 *
 * - Next: the order of the project menu's live entries, looping (PROJECTS; Coming soon entries
 *   left out). The picture is the project's menu background (bg.webp). A `draft` entry (a page
 *   still on placeholders, National Vision) gets an ending of its own but is never the next.
 * - Layout: a track as tall as a screen plus STEP screens, its stage sticky, so the card comes up
 *   with the page, holds, and the extra scroll grows it.
 * - The card: CARD design px (1600 x 1000 design, by the tighter of width and height), its picture
 *   zoomed ZOOM inside; it opens to the full screen and the zoom settles to 1, along `expand`: the
 *   scroll's share of the track, from START, eased in (squared), as the reference.
 * - Title, label and counter in white with a difference blend, so they read on the page and on
 *   the picture.
 * - The hand-off (step 2): at 100 (the end of the page, scrolling down), or on a click on the card,
 *   the picture is copied into a cover over the screen (`.next-project-cover`, above the page,
 *   under the header; a click before 100 first grows it to the full screen, GROW), the router
 *   opens the next project under it (openPage), and once the new page's first screen of pictures
 *   has loaded (at most WAIT), the cover slides up and away (HANDOFF: 1.29 s, the reference's
 *   cubic-bezier(.64, 0, .12, 1), the 'handoff' ease), its picture lagging inside it, while the
 *   new page's entrance plays from ENTER_AT.
 * Reduced motion: the card at full size, no counter; a click opens the page with no hand-off.
 *
 * - Inside a horizontal strip (2026-11-30, Jesse: on xStreamSoft the ending is part of the sideways
 *   scroll, no vertical scroll after it): `inline` puts the stage (a screen in size) into an
 *   element of the strip, its last panel, so the card slides in with the strip and arrives centred;
 *   the page makes its track STEP screens longer and stops the strip there, and the card grows over
 *   that last part of the track (inline.trigger, inline.start, inline.end, as ScrollTrigger takes
 *   them). inline.onExpand(expand) lets the page fade what sits over the strip (its timeline).
 *
 * Plain divs and spans, so no page's own section and p rules reach it.
 * mountNextProject(main, { scroller, inline }) adds the ending to the page and returns its
 * cleanup; does nothing for a page not in PROJECTS.
 */

import { gsap, ScrollTrigger, reducedMotion } from '../core/setup.js';
import { openPage } from '../core/router.js';

export const PROJECTS = [
  { page: 'ohio-ds', title: 'State of Ohio Design System', href: './ohio-ds.html', bg: './assets/images/projects/ohio-design-system/bg.webp' },
  { page: 'spoek', title: 'Spoek', href: './spoek.html', bg: './assets/images/projects/spoek/bg.webp' },
  { page: 'xstreamsoft', title: 'xStreamSoft', href: './xstreamsoft.html', bg: './assets/images/projects/xstreamsoft/bg.webp' },
  { page: 'nationwide', title: 'Nationwide Financial', href: './nationwide.html', bg: './assets/images/projects/nationwide/bg.webp' },
  { page: 'national-vision', title: 'National Vision', href: './national-vision.html', bg: './assets/images/projects/ac-lens/bg.webp', draft: true },
];

export const STEP = 1.5; // screens of scroll that grow the card
const START = 0.15; // share of that scroll before it starts growing
const CARD = { w: 350, h: 500 }; // design px, against a 1600 x 1000 screen
const ZOOM = 1.25; // the picture's zoom inside the card, settling to 1 at full screen
const GROW = { duration: 0.8, ease: 'power3.inOut' }; // a click before 100: the card to the full screen
const HANDOFF = { duration: 1.29, ease: 'handoff', lag: 30 }; // the cover leaving; lag: its picture's yPercent against it
const ENTER_AT = 0.35; // seconds into the cover leaving that the new page's entrance starts
const WAIT = 4; // seconds at most the cover waits for the new page's first pictures

// The new page's pictures on its first screen, loaded and decoded (at most WAIT seconds).
function firstScreenReady(main) {
  const height = window.innerHeight;
  const images = [...main.querySelectorAll('img')].filter((img) => img.getBoundingClientRect().top < height);
  const ready = images.map((img) => (img.complete
    ? Promise.resolve()
    : new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    })).then(() => (img.naturalWidth ? img.decode().catch(() => {}) : null)));
  return Promise.race([Promise.all(ready), new Promise((resolve) => setTimeout(resolve, WAIT * 1000))]);
}

/* The hand-off itself, for openPage (core/router.js): once `ready` (the cover in place) and the new
   page's first screen of pictures, the cover (a fixed element holding its picture) slides up and
   away, the picture lagging inside it, and the page's entrance starts ENTER_AT in. Shared with the
   project gallery's click (project-gallery.js). */
export function coverHandoff(cover, coverImg, ready = Promise.resolve()) {
  return async ({ main: page, enter }) => {
    await Promise.all([ready, firstScreenReady(page)]);
    cover.style.clipPath = '';
    coverImg.style.transform = '';
    await gsap.timeline()
      .to(cover, { yPercent: -100, duration: HANDOFF.duration, ease: HANDOFF.ease }, 0)
      .fromTo(coverImg, { yPercent: 0 }, { yPercent: HANDOFF.lag, duration: HANDOFF.duration, ease: HANDOFF.ease }, 0)
      .call(enter, null, ENTER_AT)
      .then();
    cover.remove();
  };
}

export function mountNextProject(main, { scroller = window, inline = null } = {}) {
  const index = PROJECTS.findIndex((p) => p.page === main.dataset.page);
  if (index < 0) return () => {};
  // The following entry that isn't a draft, looping.
  let next = null;
  for (let step = 1; step <= PROJECTS.length && !next; step++) {
    const entry = PROJECTS[(index + step) % PROJECTS.length];
    if (!entry.draft) next = entry;
  }
  if (!next) return () => {};

  const markup = `
    <div class="next-project__stage${inline ? ' next-project__stage--inline' : ''}">
      <a class="next-project__card" href="${next.href}" aria-label="Next project: ${next.title}">
        <img class="next-project__img" src="${next.bg}" alt="" loading="lazy" decoding="async">
      </a>
      <div class="next-project__text" aria-hidden="true">
        <span class="next-project__label">Next project</span>
        <span class="next-project__title">${next.title}</span>
      </div>
      <div class="next-project__count" aria-hidden="true"><span>0</span></div>
    </div>`;
  // A section of its own at the end of the page, or the stage alone inside the strip.
  let section = null;
  if (inline) {
    inline.into.insertAdjacentHTML('beforeend', markup);
  } else {
    section = document.createElement('div');
    section.className = 'next-project';
    section.style.setProperty('--next-step', STEP);
    section.innerHTML = markup;
    main.append(section);
  }
  const root = section || inline.into;
  const remove = () => (section || root.querySelector('.next-project__stage'))?.remove();

  const stage = root.querySelector('.next-project__stage');
  const card = root.querySelector('.next-project__card');
  const img = root.querySelector('.next-project__img');
  const count = root.querySelector('.next-project__count span');
  // The sticky stage (or the strip holding it) is its own stacking context, so the text's
  // difference blend only sees what is in it: give it the page's own background to blend against.
  stage.style.backgroundColor = getComputedStyle(main).backgroundColor;

  if (reducedMotion) {
    section?.classList.add('is-static');
    return remove;
  }

  // The card's clip and zoom at `expand` (0 the card, 1 the full screen), on a box w x h.
  const shape = (box, picture, expand, w, h) => {
    const u = Math.min(w / 1600, h / 1000);
    const x = ((w - CARD.w * u) / 2) * (1 - expand);
    const y = ((h - CARD.h * u) / 2) * (1 - expand);
    box.style.clipPath = `inset(${y}px ${x}px ${y}px ${x}px)`;
    picture.style.transform = `scale(${ZOOM + (1 - ZOOM) * expand})`;
  };

  let shown = -1;
  const draw = (expand) => {
    shape(card, img, expand, stage.clientWidth, stage.clientHeight);
    const value = Math.round(expand * 100);
    if (value !== shown) {
      shown = value;
      count.textContent = value;
    }
  };

  // The hand-off: the picture as a cover over the screen, the next page opened under it.
  let leaving = false;
  const go = () => {
    if (leaving) return;
    leaving = true;
    const cover = document.createElement('div');
    cover.className = 'next-project-cover';
    cover.setAttribute('aria-hidden', 'true');
    cover.innerHTML = `<img class="next-project-cover__img" src="${next.bg}" alt="">`;
    const coverImg = cover.firstElementChild;
    document.body.append(cover);
    // From the card where it shows on screen (the strip may still be sliding it in) to the screen.
    const box = stage.getBoundingClientRect();
    const u = Math.min(box.width / 1600, box.height / 1000);
    const cx = ((box.width - CARD.w * u) / 2) * (1 - expand);
    const cy = ((box.height - CARD.h * u) / 2) * (1 - expand);
    const from = {
      top: box.top + cy,
      right: window.innerWidth - (box.right - cx),
      bottom: window.innerHeight - (box.bottom - cy),
      left: box.left + cx,
      scale: ZOOM + (1 - ZOOM) * expand,
    };
    const state = { t: 0 };
    const place = () => {
      const k = 1 - state.t;
      cover.style.clipPath = `inset(${from.top * k}px ${from.right * k}px ${from.bottom * k}px ${from.left * k}px)`;
      coverImg.style.transform = `scale(${from.scale + (1 - from.scale) * state.t})`;
    };
    place();
    const grown = expand < 1 || Math.abs(box.left) > 0.5
      ? gsap.to(state, { t: 1, ...GROW, onUpdate: place }).then()
      : Promise.resolve();
    openPage(next.href, { handoff: coverHandoff(cover, coverImg, grown) });
  };
  card.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go();
  });

  let expand = 0;
  const trigger = ScrollTrigger.create({
    trigger: inline ? inline.trigger : section,
    scroller,
    start: inline ? inline.start : 'top top',
    end: inline ? inline.end : 'bottom bottom',
    invalidateOnRefresh: true,
    onUpdate: (self) => {
      const t = gsap.utils.clamp(0, 1, (self.progress - START) / (1 - START));
      expand = t * t;
      draw(expand);
      inline?.onExpand?.(expand);
      if (self.progress >= 0.999 && self.direction === 1) go();
    },
    onRefresh: () => draw(expand),
  });
  draw(0);
  // The section changes the page's length.
  ScrollTrigger.refresh();

  return () => {
    trigger.kill();
    remove();
  };
}
