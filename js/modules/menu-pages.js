/**
 * The menu (2026-12-22, Jesse): built like brandonyasin.com's menu, its layout and timings read
 * from the site's script (its LayoutMenu component and its page transition module).
 *
 * The header's Menu link turns the site into a row of cards on a plain backdrop (css/menu-pages.css,
 * --menu-backdrop; the site's own is a paper texture photo). The page showing shrinks to SCALE and
 * is cut from the right to CUT of its width, keeping whatever it was scrolled to; the site's other
 * main pages slide in from the right as cards of the same size, STAGGER apart, each its page's
 * first screen drawn small (inert copies), its name in its top left (still). Moving the mouse
 * slides the row the other way. A card grows into its page while everything else slides off to
 * the sides; the page showing, the backdrop, Escape or Menu again (on the backdrop) close it.
 *
 * The pages (Jesse's choices, 2026-12-22): Works (the index, on Selected Works), Archive and About
 * (a placeholder page). The page showing is the first card; on a case page only Archive and
 * About follow it, as the site leaves its cases page out there (Jesse, 2026-12-22: with Works too,
 * the fourth card never came into view). Works shows Selected Works's own title,
 * scaling with its page (a stand-in name where the archive's title is jumped, removed
 * 2026-12-22).
 *
 * Changed from the site: the page showing shrinks layer by layer (each of its layers scaled around
 * the screen's middle and clipped, CSS scale, translate and clip-path, as the parked menu dock did, Build/parked/menu-dock), since
 * the index holds fixed layers that a single scaled page would trap; modules that place their
 * layers from boxes on screen hold still meanwhile (core/site.js freezeSite). A picked card is
 * the copy growing; the real page is put in under it once it covers the screen (Works from a case
 * page loaded on its own loads the index). Not built yet: the phone version (a swipe).
 *
 * The header's logo (2026-12-22, Jesse; the site's logo transition): from any page but the index
 * itself, the same shrink and grow with only the Works card, which comes in from the left, holds
 * beside the page showing, and grows into Selected Works (backToWorks). The browser's Back keeps
 * the works row's own way back, and so does the logo on a case page opened from the row while it is
 * at its top (2026-12-26, Jesse).
 */

import { gsap, lenis, activeScroller } from '../core/setup.js';
import { freezeSite } from '../core/site.js';
import { loadPage, routeState, openPage, closePage } from '../core/router.js';

const PAGES = [
  { key: 'works', label: 'Works', url: './index.html' },
  { key: 'archive', label: 'Archive', url: './archive.html' },
  { key: 'about', label: 'About', url: './about.html' },
];

// The site's values (its page transition module)
const DURATION = 1.3;          // the moves
const EASE = 'pageSpread';     // 0.46, 0, 0.09, 0.99 (core/setup.js)
const SCALE = 0.75;            // the cards' size
const CUT = 37.4;              // % of a page's width left showing
const STAGGER = 0.06;          // s between the cards (and their names)
const PAGE_X = -0.5;           // xPercent: the page showing
const CARD_X = 31.75;          // xPercent: the first card
const CARD_STRIDE = 32.25;     // xPercent: each card after it
const CARD_FROM = [            // where each card comes in from (beyond these: 100, 1)
  { xPercent: 95.6, scale: 0.9 },
  { xPercent: 101.9, scale: 1 },
];
const PARALLAX = 8.5;          // % of the window's width at most
const PARALLAX_GAIN = 4;       // the mouse's travel across a quarter of the window reaches it
const PARALLAX_CURVE = 1.4;
const PARALLAX_TIME = 0.6;
const PARALLAX_EASE = 'power3.out';
const PICK_LAG = 0.068;        // s: the picked card starts growing this late
const EXIT_SCALE = 1.15;       // the cards leaving grow by this
const EXIT_NEAR = 73.4;        // xPercent: the nearest card's way out
const EXIT_STEP = 34.86;       // xPercent: each card further out
const DESKTOP = '(min-width: 1025px) and (hover: hover)'; // the mouse slides the row
// The logo's way back (the site's values, measured)
const BACK_PAGE_X = 39.75;     // xPercent: the page showing, as a card right of Works
const BACK_CARD_FROM = -100;   // xPercent: the Works card comes in from the left, full size
const BACK_CARD_X = 7.5;       // xPercent: the Works card, beside it
const BACK_HOLD = 0.45;        // s: both cards held before Works grows
const BACK_EXIT = 100;         // xPercent: the page showing leaves to the right by this

const cardFrom = (n) => CARD_FROM[n] ?? { xPercent: 100, scale: 1 };
const cardAt = (n) => ({ xPercent: CARD_X + n * CARD_STRIDE, scale: SCALE });
// The way out for something `offset` places from the picked card (negative: to its left)
const exitX = (offset) => Math.sign(offset) * (EXIT_NEAR + (Math.abs(offset) - 1) * EXIT_STEP)
  + (50 - CUT / 2) * SCALE * EXIT_SCALE;

let overlay = null;
let wrap = null;               // the cards' row (the mouse slides it)
let state = 'closed';          // closed, opening, open, closing, picking
let closeAfterOpen = false;
let timeline = null;
let cards = [];                // { entry, el, rise }
let layers = [];               // the page showing: { el, origin, left, before }
let hiddenUnder = [];          // the index under a page open over it: hidden while the menu is open
let back = null;               // the page's colour behind its layers, inside its card
let locked = null;             // the Lenis the menu stopped
let opener = null;             // the Menu link, focused again on closing
let parallax = null;           // { stop }
const pageState = { scale: 1, xPercent: 0, x: 0, cut: 100 };

/* ---- Where we are ---- */

function context() {
  const { home, layer, url } = routeState();
  const path = new URL(url, location.href).pathname;
  let current = null;
  if (home && !layer) current = 'works';
  else if (/\/archive\.html$/.test(path)) current = 'archive';
  else if (/\/about\.html$/.test(path)) current = 'about';
  return { home, layer, current };
}

/* ---- The page showing, shrunk layer by layer ---- */

// A layer's transform-origin for shrinking around the screen point (x, y): from the parked menu dock's
// originFor (a translation in its `transform` is taken back out, since `scale` applies before it).
function originFor(el, x, y) {
  const box = el.getBoundingClientRect();
  const transform = getComputedStyle(el).transform;
  const moved = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : { m41: 0, m42: 0 };
  return { origin: `${x - box.left + moved.m41}px ${y - box.top + moved.m42}px`, left: box.left, top: box.top };
}

// The page's own layers: each of .page-wrapper's children, walking into a section that holds a
// ScrollTrigger pin (the pinned element is fixed to the window: shrinking around it would make it
// jump), as the parked menu dock's pageLayers did.
function wrapperLayers(skip = []) {
  const found = [];
  const visit = (el) => {
    if (el.classList.contains('pin-spacer') || el.querySelector('.pin-spacer')) [...el.children].forEach(visit);
    else found.push(el);
  };
  const wrapper = document.querySelector('.page-wrapper');
  [...(wrapper?.children ?? [])].forEach((child) => {
    if (child.matches('script, .navbar-backdrop') || skip.includes(child)) return;
    visit(child);
  });
  return found;
}

function takeLayers(elements) {
  const x = innerWidth / 2;
  const y = innerHeight / 2;
  layers = elements.map((el) => ({ el, before: el.style.transformOrigin, ...originFor(el, x, y) }));
}

function applyPage() {
  const { scale, xPercent, x, cut } = pageState;
  const rest = scale === 1 && xPercent === 0 && x === 0 && cut >= 100;
  const shift = (xPercent / 100) * innerWidth + x;
  layers.forEach((layer) => {
    const s = layer.el.style;
    if (rest) {
      s.scale = '';
      s.translate = '';
      s.clipPath = '';
      s.transformOrigin = layer.before;
      return;
    }
    s.transformOrigin = layer.origin;
    s.scale = scale.toFixed(5);
    s.translate = `${shift.toFixed(2)}px 0px`;
    // The window's box, cut from the right (a page's left CUT % stays), in the layer's own place
    // before the shrink: nothing above, below or left of the window shows around the card
    const left = (-layer.left).toFixed(2);
    const right = ((cut / 100) * innerWidth - layer.left).toFixed(2);
    const top = (-layer.top).toFixed(2);
    const bottom = (innerHeight - layer.top).toFixed(2);
    s.clipPath = `polygon(${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px)`;
  });
}

/* ---- The cards ---- */

let indexWorks = null; // Selected Works from the index, fetched once on a case page loaded on its own
function fetchIndexWorks() {
  indexWorks ??= fetch(new URL('./index.html', location.href))
    .then((response) => (response.ok ? response.text() : null))
    .then((text) => {
      if (!text) return null;
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const section = doc.querySelector('section.works');
      const sheet = [...doc.querySelectorAll('link[rel="stylesheet"][href]')]
        .find((link) => /works\.css$/.test(link.getAttribute('href')));
      if (sheet && ![...document.styleSheets].some((s) => s.href && /works\.css$/.test(s.href))) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL(sheet.getAttribute('href'), location.href).href;
        document.head.appendChild(link);
        return new Promise((resolve) => { link.onload = link.onerror = () => resolve(section); });
      }
      return section;
    })
    .catch(() => null);
  return indexWorks;
}

// A card's name in a mask (held still: no rise or drop, Jesse 2026-12-22): a page's own h1 made into one
function maskText(el, text) {
  const mask = document.createElement('span');
  mask.className = 'menu-mask';
  const rise = document.createElement('span');
  rise.className = 'menu-rise';
  rise.textContent = text;
  mask.appendChild(rise);
  el.replaceChildren(mask);
  return rise;
}

function headCopy(index) {
  const head = document.querySelector('[data-site-head]');
  if (!head) return null;
  const copy = head.cloneNode(true);
  copy.removeAttribute('data-site-head');
  copy.removeAttribute('style');
  copy.classList.toggle('site-head--pinned', !index);
  return copy;
}

async function buildCard(entry) {
  let content = null;
  let rise = null;
  const page = document.createElement('div');
  page.className = 'menu-card__page';

  if (entry.key === 'works') {
    const live = document.querySelector('section.works');
    const source = live ?? await fetchIndexWorks();
    if (!source) return null;
    content = live ? live.cloneNode(true) : document.importNode(source, true);
    // Its own title stays in place, so the card and the page match (no stand-in name: it jumped)
    page.append(...[headCopy(true), content].filter(Boolean));
  } else {
    const loaded = await loadPage(entry.url);
    if (!loaded) return null;
    content = document.importNode(loaded.main, true);
    const title = content.querySelector('h1');
    if (title) {
      title.style.visibility = 'visible';
      title.style.opacity = '1';
      rise = maskText(title, title.textContent.trim());
    }
    page.append(...[headCopy(false), content].filter(Boolean));
  }
  content.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  content.removeAttribute('id');

  const el = document.createElement('div');
  el.className = 'menu-card';
  el.setAttribute('role', 'link');
  el.setAttribute('aria-label', entry.label);
  el.tabIndex = -1;
  el.appendChild(page);
  return { entry, el, rise, content, page };
}

/* ---- Scroll ---- */

function lockScroll() {
  const lenis = activeScroller.lenis;
  locked = lenis && !lenis.isStopped ? lenis : null;
  lenis?.stop();
}

function unlockScroll() {
  locked?.start();
  locked = null;
}

/* ---- The mouse sliding the row ---- */

function startParallax() {
  if (!matchMedia(DESKTOP).matches) return;
  // Measured from the window's middle, not from where the mouse was on
  // opening: the menu opens from the header's top right, which left no
  // travel to the right.
  const toWrap = gsap.quickTo(wrap, 'x', { duration: PARALLAX_TIME, ease: PARALLAX_EASE });
  const toPage = gsap.quickTo(pageState, 'x', { duration: PARALLAX_TIME, ease: PARALLAX_EASE });
  const move = (event) => {
    const w = innerWidth;
    const o = Math.max(-1, Math.min(1, ((event.clientX - w / 2) / w) * PARALLAX_GAIN));
    const x = -Math.sign(o) * Math.abs(o) ** PARALLAX_CURVE * ((w * PARALLAX) / 100);
    toWrap(x);
    toPage(x);
  };
  window.addEventListener('mousemove', move, { passive: true });
  parallax = {
    stop() {
      window.removeEventListener('mousemove', move);
      gsap.killTweensOf(wrap, 'x');
      gsap.killTweensOf(pageState, 'x');
    },
  };
}

function stopParallax() {
  parallax?.stop();
  parallax = null;
}

/* ---- Opening ---- */

async function open(keyboard) {
  if (state !== 'closed') return;
  state = 'opening';
  closeAfterOpen = false;
  const where = context();

  // A case page (no current page) leaves Works out.
  const shown = PAGES.filter((entry) => entry.key !== where.current && (where.current || entry.key !== 'works'));
  const built = await Promise.all(shown.map(buildCard));
  cards = built.filter(Boolean);
  if (!cards.length || state !== 'opening') {
    cards = [];
    state = 'closed';
    return;
  }

  takePage(where);

  // The cards, at their starts
  cards.forEach((card) => wrap.appendChild(card.el));
  colourCards();
  gsap.set(wrap, { x: 0 });
  cards.forEach((card, n) => {
    gsap.set(card.el, { ...cardFrom(n), '--cut': `${CUT}%`, transformOrigin: '50% 50%' });
  });

  overlay.classList.add('is-active');
  overlay.setAttribute('aria-hidden', 'false');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  cards.forEach((card) => { card.el.tabIndex = 0; });
  (keyboard ? cards[0].el : overlay).focus({ preventScroll: true });

  timeline = gsap.timeline({
    onComplete() {
      state = 'open';
      if (closeAfterOpen) close();
    },
  });
  timeline.to(pageState, { scale: SCALE, xPercent: PAGE_X, cut: CUT, duration: DURATION, ease: EASE }, 0);
  cards.forEach((card, n) => {
    const at = STAGGER * (n + 1);
    timeline.to(card.el, { ...cardAt(n), duration: DURATION, ease: EASE }, at);
  });
  startParallax();
}

const clear = (colour) => !colour || colour === 'rgba(0, 0, 0, 0)' || colour === 'transparent';

// Each card's page colour, from its content
function colourCards() {
  cards.forEach((card) => {
    const bg = getComputedStyle(card.content).backgroundColor;
    if (!clear(bg)) card.page.style.setProperty('--card-bg', bg);
  });
}

// The page showing, made ready to shrink: its colour behind its layers, the scroll stopped, the
// site frozen, and its layers taken (shared by the menu and the logo's way back)
function takePage(where) {
  // The page's colour behind its layers (gaps between them show it, not the backdrop): the first
  // of the page's own, the page wrapper's (the index's light blue) and the body's that has one
  const sources = [
    where.layer ? document.querySelector('.page-layer main') : (where.home ? null : document.querySelector('main[data-page]')),
    where.layer ? null : document.querySelector('.page-wrapper'),
    document.body,
  ];
  const colour = sources.filter(Boolean).map((el) => getComputedStyle(el).backgroundColor).find((c) => !clear(c));
  back = document.createElement('div');
  back.className = 'menu-back';
  back.style.backgroundColor = colour ?? '';
  document.body.appendChild(back);

  lockScroll();
  freezeSite(true);
  document.documentElement.classList.add('menu-on');

  // The page showing
  const head = document.querySelector('[data-site-head]');
  let elements;
  if (where.home && where.layer) {
    // A page open over the index: it and the header; the index under it is hidden
    hiddenUnder = [...(document.querySelector('.page-wrapper')?.children ?? [])]
      .filter((el) => el !== head && el.style.visibility !== 'hidden');
    hiddenUnder.forEach((el) => { el.style.visibility = 'hidden'; });
    elements = [document.querySelector('.page-layer'), head];
  } else {
    elements = wrapperLayers();
  }
  elements.push(back);
  takeLayers(elements.filter(Boolean));
  gsap.ticker.add(applyPage);
}

/* ---- The logo's way back to Selected Works ---- */

// The site's logo transition (brandonyasin.com, measured 2026-12-22): from any page but the index
// itself, the page showing shrinks into a card that slides right while Selected Works comes in
// from the left as a card beside it, its name rising; both hold; then the Works card grows into
// the page as the other slides off to the right, its name dropping. No mouse parallax.
async function backToWorks() {
  if (state !== 'closed') return;
  state = 'backing';
  const where = context();
  const card = await buildCard(PAGES[0]);
  if (!card || state !== 'backing') {
    state = 'closed';
    return;
  }
  cards = [card];
  takePage(where);

  wrap.appendChild(card.el);
  colourCards();
  gsap.set(wrap, { x: 0 });
  gsap.set(card.el, { xPercent: BACK_CARD_FROM, scale: 1, '--cut': `${CUT}%`, transformOrigin: '50% 50%' });
  overlay.classList.add('is-active'); // takes the clicks while it plays
  overlay.setAttribute('aria-hidden', 'false');

  const grow = DURATION + BACK_HOLD;
  timeline = gsap.timeline({ onComplete: () => arrive(card) });
  // Into cards
  timeline.to(pageState, { scale: SCALE, xPercent: BACK_PAGE_X, cut: CUT, duration: DURATION, ease: EASE }, 0);
  timeline.to(card.el, { xPercent: BACK_CARD_X, scale: SCALE, duration: DURATION, ease: EASE }, 0);
  // The Works card into the page
  timeline.to(pageState, { xPercent: BACK_PAGE_X + BACK_EXIT, scale: SCALE * EXIT_SCALE, duration: DURATION, ease: EASE }, grow);
  timeline.to(card.el, { xPercent: 0, scale: 1, '--cut': '100%', duration: DURATION, ease: EASE }, grow);
}

// Whether the works row's own way back fits: a case page opened from the row, at its top (its cover,
// which flies back into the row, in view), with its item in the row
function rowWayBack() {
  const { layer, back: ownBack, url } = routeState();
  if (state !== 'closed' || !layer || !ownBack) return false;
  if (document.querySelector('.page-layer').scrollTop > 1) return false;
  const path = new URL(url, location.href).pathname;
  return [...document.querySelectorAll('[data-works-row] a[href]')].some((a) => a.pathname === path);
}

/* ---- Closing ---- */

function close() {
  if (state === 'opening') {
    closeAfterOpen = true;
    return;
  }
  if (state !== 'open') return;
  state = 'closing';
  stopParallax();
  timeline?.kill();
  timeline = gsap.timeline({ onComplete: () => finish({ focus: true }) });
  timeline.to(pageState, { scale: 1, xPercent: 0, x: 0, cut: 100, duration: DURATION, ease: EASE }, 0);
  timeline.to(wrap, { x: 0, duration: DURATION, ease: EASE }, 0);
  cards.forEach((card, n) => {
    timeline.to(card.el, { ...cardFrom(n), duration: DURATION, ease: EASE }, 0);
  });
}

// Everything back as it was. `keepScroll`: the router now owns the scroll (a page was put in).
function finish({ focus = false, keepScroll = false } = {}) {
  stopParallax();
  timeline?.kill();
  timeline = null;
  gsap.ticker.remove(applyPage);
  Object.assign(pageState, { scale: 1, xPercent: 0, x: 0, cut: 100 });
  applyPage();
  layers = [];
  hiddenUnder.forEach((el) => { el.style.visibility = ''; });
  hiddenUnder = [];
  back?.remove();
  back = null;
  cards.forEach((card) => card.el.remove());
  cards = [];
  gsap.set(wrap, { clearProps: 'transform' });
  overlay.classList.remove('is-active');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.removeAttribute('role');
  overlay.removeAttribute('aria-modal');
  document.documentElement.classList.remove('menu-on');
  freezeSite(false);
  if (keepScroll) locked = null;
  else unlockScroll();
  state = 'closed';
  if (focus) opener?.focus({ preventScroll: true });
  opener = null;
}

/* ---- Picking a card ---- */

function pick(index) {
  if (state !== 'open') return;
  const card = cards[index];
  if (!card) return;
  state = 'picking';
  stopParallax();
  timeline?.kill();
  const slot = index + 1;
  timeline = gsap.timeline({ onComplete: () => arrive(card) });
  timeline.to(wrap, { x: 0, duration: DURATION, ease: EASE }, 0);
  timeline.to(pageState, { x: 0, xPercent: exitX(-slot), scale: SCALE * EXIT_SCALE, duration: DURATION, ease: EASE }, 0);
  cards.forEach((other, n) => {
    if (n === index) return;
    timeline.to(other.el, { xPercent: exitX(n - index), scale: SCALE * EXIT_SCALE, duration: DURATION, ease: EASE }, 0);
  });
  timeline.to(card.el, { xPercent: 0, scale: 1, '--cut': '100%', duration: DURATION, ease: EASE }, PICK_LAG);
}

// The picked card covers the screen: the real page goes in under it.
async function arrive(card) {
  const where = context();
  if (card.entry.key === 'works') {
    if (where.home && where.layer) {
      // Over the index: close the page open over it, with the index on Selected Works, as the
      // card shows it
      locked = null; // that Lenis goes with the layer
      await closePage({ plain: true });
      const works = document.querySelector('section.works');
      if (works) {
        const y = works.getBoundingClientRect().top + window.scrollY;
        if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
        else window.scrollTo(0, y);
      }
      finish({ keepScroll: true });
      return;
    }
    // A case page loaded on its own: the index, onto Selected Works (the card stays until it loads)
    location.href = new URL('./index.html#menu', location.href).href;
    return;
  }
  await openPage(card.entry.url, {
    handoff: ({ enter }) => {
      finish({ keepScroll: true });
      enter({ titleShown: true }); // the card already showed the title: the page doesn't rise it again
    },
  });
  if (state !== 'closed') finish();
}

/* ---- Wiring ---- */

export function init() {
  if (overlay || !document.querySelector('[data-site-head]')) return;

  overlay = document.createElement('div');
  overlay.className = 'menu-overlay';
  overlay.tabIndex = -1;
  overlay.setAttribute('aria-hidden', 'true');
  overlay.setAttribute('aria-label', 'Menu');
  wrap = document.createElement('div');
  wrap.className = 'menu-cards';
  overlay.appendChild(wrap);
  document.body.appendChild(overlay);

  // The Menu link (the header's own: the copies in the cards are inert)
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('[data-site-head] .site-head__menu');
    if (!link) return;
    event.preventDefault();
    if (state === 'closed') {
      opener = link;
      open(event.detail === 0);
    } else close();
  });

  // The header's logo, on any page but the index itself: the way back to Selected Works (on the
  // index with nothing open site-head.js scrolls there). Captured ahead of the router, which
  // leaves a cancelled click alone.
  document.addEventListener('click', (event) => {
    const logo = event.target.closest?.('[data-site-head] .site-head__logo');
    if (!logo || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (context().current === 'works') return;
    if (rowWayBack()) return; // the router takes the click and plays it, as the browser's Back does
    event.preventDefault();
    backToWorks();
  }, true);

  // The backdrop and the page showing close it; a card opens its page
  overlay.addEventListener('click', (event) => {
    const card = event.target.closest('.menu-card');
    if (card) pick(cards.findIndex((c) => c.el === card));
    else close();
  });

  document.addEventListener('keydown', (event) => {
    if (state === 'closed') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      // Round the cards
      event.preventDefault();
      const at = cards.findIndex((c) => c.el === document.activeElement);
      const last = cards.length - 1;
      const next = event.shiftKey ? (at <= 0 ? last : at - 1) : (at === -1 || at === last ? 0 : at + 1);
      cards[next]?.el.focus({ preventScroll: true });
    } else if ((event.key === 'Enter' || event.key === ' ') && document.activeElement?.classList.contains('menu-card')) {
      event.preventDefault();
      pick(cards.findIndex((c) => c.el === document.activeElement));
    }
  });


  // A resize while it is open: shut at once (the cards were laid out for the old size)
  let width = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    if (state === 'open' || state === 'opening') finish();
  });

  // The pages behind the cards, fetched ahead so the menu opens at once
  const warm = () => PAGES.forEach((entry) => { if (entry.key !== 'works') loadPage(entry.url); });
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 4000 });
  else setTimeout(warm, 2000);
}
