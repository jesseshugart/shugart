/**
 * Router (PAGE-TRANSITION-BRIEF.md, step 1: no animation yet)
 *
 * On the index, a link to a case study doesn't load a new page: the case study's
 * `<main data-page>` is fetched and opened over the index in a layer of its own (`.page-layer`),
 * which scrolls on its own (its own Lenis, core/setup.js createScroller). The index stays loaded
 * underneath, its scroll never moves, and its drawing is paused (core/site.js); Back, or a link
 * to the index, closes the layer and the index is exactly where it was.
 *
 * On a case study loaded directly (its own `<main data-page>` in the document), a link to another
 * case study swaps the main in place; a link to the index is a normal page load (the index is too
 * heavy to swap in).
 *
 * Left alone, as the browser's own: other origins, mailto: and tel:, # links on the same page,
 * target other than _self, download, data-router-ignore, a click already prevented (Coming soon
 * entries), and any click with a modifier key or a button other than the main one. A fetched page
 * without `<main data-page>`, or a failed fetch, falls back to a normal page load.
 *
 * Each page's behaviour is a module in PAGES exporting mount(main, { scroller }), which returns
 * its unmount. `scroller` is the element its ScrollTriggers scroll with (the layer over the index,
 * or the window); while the layer is open it is also ScrollTrigger's default scroller.
 *
 * A page's mount also gets `entered`, a promise that resolves when its entrance should play: at
 * once, or when a transition says so (its leave() calls `enter()`). It resolves with whatever
 * enter() is given: the menu passes { titleShown: true }, its card having shown the title already.
 *
 * A page's mount may return { unmount, leave } instead of just its unmount: leave() plays its
 * content out (a promise) and is handed to a transition's back() as `exit`.
 *
 * Transitions: a module on the index can register one with setTransition({ accepts(link),
 * leave({ link, main, layer, enter }), back({ main, layer, exit, link }) }); `link` is the link
 * clicked to go back (null for the Back button). When a clicked link is accepted, the
 * layer opens invisible (opacity 0, the index still drawing beneath it, its pointer blocked) with
 * the page already in it, so leave() can measure where things land; leave() plays the way in and
 * shows the layer, and only then is the index paused. Closing a layer opened that way resumes the
 * index first, plays back() and then removes the layer. Back and Forward pressed while one plays
 * are taken once it has finished. Links not accepted (and Forward) open with no transition.
 *
 * openPage(url, { handoff }) opens a page from code (the next project ending, next-project.js).
 * With a handoff({ main, enter }), the page's scroll is stopped from the call, the new page is
 * mounted with its entrance waiting, then handoff() plays (a cover the caller put over the screen
 * moving away) and calls enter() when the entrance should start; clicks wait until it ends.
 */

import { ScrollTrigger, lenis, createScroller, useScroller } from './setup.js';
import { pauseSite } from './site.js';
import { headColour } from '../modules/site-head.js';

const PAGES = {
  'case-study': () => import('../pages/case-study.js'),
  xstreamsoft: () => import('../pages/xstreamsoft.js'),
  'ohio-ds': () => import('../pages/ohio-ds.js'),
  nationwide: () => import('../pages/nationwide.js'),
  spoek: () => import('../pages/spoek.js'),
  resume: () => import('../pages/resume.js'),
  'national-vision': () => import('../pages/gallery-case.js'),
  'ohio-ds-test': () => import('../pages/gallery-case.js'), // an experiment: Ohio on the gallery template
  'case-template': () => import('../pages/case-template.js'), // after brandonyasin.com's case studies
  'case-template-2': () => import('../pages/case-template.js'), // after brandonyasin.com's Mall of the Emirates page
  'case-spoek': () => import('../pages/case-template.js'), // Spoek, on the case study template
  'case-ohio': () => import('../pages/case-template.js'), // State of Ohio Design System, on the case study template
  'case-xstreamsoft': () => import('../pages/case-template.js'), // xStreamSoft, on the case study template
  'case-pdg': () => import('../pages/case-template.js'), // Perspective Design Group, on the case study template
  'case-yanmar': () => import('../pages/case-template.js'), // Yanmar, on the case study template
  'case-ohid': () => import('../pages/case-template.js'), // OHID, on the case study template
  archive: () => import('../pages/archive.js'), // after brandonyasin.com/archive
  about: () => import('../pages/about.js'), // a placeholder about page (the menu's third card)
};

const pageOf = (doc) => doc.querySelector('main[data-page]');
const clean = (url) => {
  const u = new URL(url, location.href);
  u.hash = '';
  return u.href;
};
// The same page, counting "/" and "/index.html" as one.
const samePath = (a, b) => {
  const path = (url) => new URL(url, location.href).pathname.replace(/\/index\.html$/, '/');
  return path(a) === path(b);
};

let hosted = null; // this document's own <main data-page>, on a directly loaded case study
let home = null; // the index's address, when pages open over it
let layer = null; // { element, content, scroller, inert } while a page is open over the index
let current = null; // { url, main, unmount }
let returnFocus = null; // the link that opened the layer, focused again when it closes
let announcer = null;
let baseTitle = document.title;
let navigation = 0; // the latest request; an older one that resolves later is dropped
let transition = null; // { accepts(link), leave(), back() }, from setTransition

/* While a case study shows, html has .in-page (2026-12-22, Jesse): the site header (css/site-head.css)
   sits at the top, above the page layer; its logo goes back to Selected Works. */
function labelPortfolio(inPage) {
  document.documentElement.classList.toggle('in-page', inPage);
}
let busy = false; // a transition is playing
let missedPop = false; // Back or Forward pressed while it played

// The transition for links out of the index (see the header); null for none.
export function setTransition(value) {
  transition = value || null;
}

// Fetched pages, by address (without the hash). A request is kept, so a second click or a
// prefetch shares it; a failed one is forgotten so it can be tried again.
const cache = new Map();
function fetchPage(url) {
  const key = clean(url);
  if (!cache.has(key)) {
    const request = fetch(key)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        if (!text) return null;
        const doc = new DOMParser().parseFromString(text, 'text/html');
        const main = pageOf(doc);
        if (!main) return null;
        const styles = [...doc.querySelectorAll('link[rel="stylesheet"][href]')]
          .map((link) => new URL(link.getAttribute('href'), key).href);
        return { main, title: doc.title, styles };
      })
      .catch(() => null);
    request.then((page) => { if (!page) cache.delete(key); });
    cache.set(key, request);
  }
  return cache.get(key);
}

// Starts fetching a page before it's clicked (the project menu's hover calls this).
export function prefetch(url) {
  if (url) fetchPage(url);
}

// A page's <main data-page> (in its fetched document: import or clone it before use), title and
// stylesheets, with the stylesheets added to this document; null if it can't be had. The menu
// (menu-pages.js) draws its cards from it.
export async function loadPage(url) {
  const page = await fetchPage(url);
  if (!page) return null;
  await addStyles(page.styles);
  return page;
}

// Where the router stands: whether pages open over the index here, whether one is open, whether it
// came with its own way back (the works row's), and the address of the page showing.
export function routeState() {
  return { home: Boolean(home), layer: Boolean(layer), back: Boolean(layer?.back), url: current?.url ?? location.href };
}

// Adds the stylesheets a page needs that this document doesn't have yet, and waits for them.
function addStyles(hrefs) {
  const have = new Set([...document.querySelectorAll('link[rel="stylesheet"]')].map((link) => link.href));
  return Promise.all(hrefs.filter((href) => !have.has(href)).map((href) => new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = link.onerror = resolve;
    document.head.appendChild(link);
  })));
}

async function mount(main, scroller, entered = Promise.resolve()) {
  const load = PAGES[main.dataset.page];
  const module = load ? await load().catch(() => null) : null;
  const result = module?.mount?.(main, { scroller, entered });
  if (typeof result === 'function') return { unmount: result, leave: null };
  return {
    unmount: typeof result?.unmount === 'function' ? result.unmount : () => {},
    leave: typeof result?.leave === 'function' ? result.leave : null,
  };
}

function unmountCurrent() {
  if (!current) return;
  current.unmount();
  current = null;
}

function announce(text) {
  if (!announcer) return;
  announcer.textContent = '';
  requestAnimationFrame(() => { announcer.textContent = text; });
}

function focusPage(main) {
  const heading = main.querySelector('h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

// The layer over the index: the index stops scrolling and drawing, and is made inert (all but
// the site header, which stays the site's shell over the layer).
function openLayer({ hidden = false } = {}) {
  const element = document.createElement('div');
  element.className = 'page-layer';
  if (hidden) element.style.opacity = '0';
  const content = document.createElement('div');
  content.className = 'page-layer__content';
  element.appendChild(content);
  document.body.appendChild(element);

  const wrapper = document.querySelector('.page-wrapper');
  const inert = [...(wrapper?.children ?? [])]
    .filter((el) => el.tagName !== 'HEADER' && !el.classList.contains('site-head') && !el.inert);
  inert.forEach((el) => { el.inert = true; });

  lenis?.stop();
  if (!hidden) pauseSite(true);
  const scroller = createScroller(element, content);
  if (hidden) scroller.lenis?.stop();
  useScroller(scroller);
  ScrollTrigger.defaults({ scroller: element });
  layer = { element, content, scroller, inert, animated: hidden };
}

function closeLayer() {
  if (!layer) return;
  labelPortfolio(false);
  headColour(null);
  ScrollTrigger.defaults({ scroller: window });
  layer.scroller.destroy();
  useScroller(null);
  layer.element.remove();
  layer.inert.forEach((el) => { el.inert = false; });
  layer = null;
  lenis?.start();
  pauseSite(false);
  ScrollTrigger.update();
}

// Opens a page: over the index, or in place of this page's main.
async function open(url, { push = true, link = null, handoff = null, back = null } = {}) {
  const id = ++navigation;
  // A hand-off: the page under the caller's cover stops scrolling until it has played.
  const still = handoff ? (layer ? layer.scroller.lenis : lenis) : null;
  if (handoff) {
    busy = true;
    still?.stop();
  }
  const page = await fetchPage(url);
  if (id !== navigation) return;
  if (!page) {
    location.href = url;
    return;
  }
  await addStyles(page.styles);
  if (id !== navigation) return;

  const main = document.importNode(page.main, true);
  unmountCurrent();
  let scroller = window;
  const animate = Boolean(home && !layer && link && transition?.accepts?.(link));
  if (home) {
    if (!layer) {
      openLayer({ hidden: animate });
      layer.back = back;
    }
    layer.content.replaceChildren(main);
    if (layer.scroller.lenis) layer.scroller.lenis.scrollTo(0, { immediate: true, force: true });
    else layer.element.scrollTop = 0;
    scroller = layer.element;
  } else {
    hosted.replaceWith(main);
    hosted = main;
    if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
    else window.scrollTo(0, 0);
  }

  const href = clean(url) + new URL(url, location.href).hash;
  const again = clean(href) === clean(location.href); // the page already showing: no new history entry
  if (push) history[again ? 'replaceState' : 'pushState']({ route: 'page' }, '', href);
  document.title = page.title || baseTitle;
  let enter;
  const entered = new Promise((resolve) => { enter = resolve; });
  if (!animate && !handoff) enter();
  current = { url: href, main, ...(await mount(main, scroller, entered)) };
  if (handoff) {
    await Promise.resolve(handoff({ main, enter })).catch(() => {});
    enter();
    (home ? layer?.scroller.lenis : lenis)?.start();
    // The scroll that was stilled, unless it is the index's and a layer now covers it (a hand-off
    // from the index itself, the project gallery's click): that one stays stopped under the layer.
    if (!(still === lenis && layer)) still?.start();
    busy = false;
  }
  if (animate) {
    busy = true;
    await Promise.resolve(transition.leave({ link, main, layer: layer.element, enter })).catch(() => {});
    enter();
    layer.element.style.opacity = '';
    layer.scroller.lenis?.start();
    pauseSite(true);
    busy = false;
  }
  labelPortfolio(true);
  headColour(main); // at once, unless the hand-off has changed it already
  focusPage(main);
  announce(document.title);
  takeMissedPop();
}

// A Back or Forward pressed during a transition, taken now that it has finished.
function takeMissedPop() {
  if (!missedPop) return;
  missedPop = false;
  const route = history.state?.route;
  if (route === 'home' && layer) close({ push: false });
  else if (route === 'page' && clean(location.href) !== clean(current?.url ?? '')) open(location.href, { push: false });
}

// Opens a page from code, with an optional hand-off (see the header).
// `back`: the way back for the layer this opens over the index (the project gallery's: the
// picture covering the page and shrinking into its tile), used however the layer is closed, in
// place of a registered transition's; it gets { main, layer, exit, link, url } (url: the page
// showing then, which may be a later one, opened by Next project inside the layer).
export function openPage(url, { handoff = null, back = null } = {}) {
  if (busy) return Promise.resolve();
  return open(new URL(url, location.href).href, { handoff, back });
}

// Closes the page open over the index from code. `plain`: at once, without the layer's way back
// (the menu's Works card has already covered the screen with Selected Works).
export function closePage({ plain = false } = {}) {
  if (busy || !layer) return Promise.resolve();
  return close({ plain });
}

// Back to the index under the layer.
async function close({ push = true, link = null, plain = false } = {}) {
  navigation++;
  if (!layer) return;
  if (push) history.pushState({ route: 'home' }, '', home);
  document.title = baseTitle;
  const back = plain ? null : (layer.back ?? (layer.animated ? transition?.back : null));
  if (back && current) {
    busy = true;
    layer.scroller.lenis?.stop();
    pauseSite(false); // the index draws again under the layer
    const exit = () => Promise.resolve(current.leave?.()).catch(() => {});
    const result = await Promise.resolve(back({ main: current.main, layer: layer.element, exit, link, url: current.url })).catch(() => null);
    // A way back that lands elsewhere than the menu (the logo: the top) keeps the focus off it.
    if (result?.returnFocus === false) returnFocus = null;
    busy = false;
  }
  unmountCurrent();
  closeLayer();
  returnFocus?.focus({ preventScroll: true });
  returnFocus = null;
  announce(baseTitle);
  takeMissedPop();
}

// The links the router takes (see the header).
function routable(event) {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target.closest?.('a[href]');
  if (!link || link.hasAttribute('download') || link.hasAttribute('data-router-ignore')) return null;
  const target = link.getAttribute('target');
  if (target && target !== '_self') return null;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null;
  // A # link on the page that's showing scrolls, as it would without the router.
  const showing = current?.url ?? location.href;
  if (url.hash && samePath(url.href, showing) && url.search === new URL(showing).search) return null;
  return { link, url: url.href };
}

function onClick(event) {
  const hit = routable(event);
  if (!hit) return;
  if (home && samePath(hit.url, home)) {
    // The index, under the layer: close it. With nothing open, the browser's own (a reload).
    if (!layer) return;
    event.preventDefault();
    if (!busy) close({ link: hit.link });
    return;
  }
  event.preventDefault();
  if (busy) return; // a transition is playing; the layer already blocks the page under it
  // A link to the page already showing (the resume's own "2026 resume"): nothing to do.
  if (current && samePath(hit.url, current.url) && new URL(hit.url).search === new URL(current.url, location.href).search) return;
  if (home && !layer) returnFocus = hit.link;
  open(hit.url, { link: hit.link });
}

function onPopState(event) {
  if (busy) {
    missedPop = true;
    return;
  }
  const route = event.state?.route;
  if (route === 'page') open(location.href, { push: false });
  else if (route === 'home') close({ push: false });
}

export function init() {
  if (announcer) return;
  hosted = pageOf(document);
  if (!hosted) home = clean(location.href);
  baseTitle = document.title;

  announcer = document.createElement('div');
  announcer.className = 'router-announcer';
  announcer.setAttribute('aria-live', 'polite');
  document.body.appendChild(announcer);

  history.replaceState({ ...(history.state || {}), route: hosted ? 'page' : 'home' }, '');
  document.addEventListener('click', onClick);
  window.addEventListener('popstate', onPopState);
  // (The project gallery prefetches a project's page as the pointer comes onto it, project-gallery.js.)

  // A directly loaded case study runs its own module.
  if (hosted) headColour(hosted);
  if (hosted) mount(hosted, window).then((page) => { current = { url: location.href, main: hosted, ...page }; });
}
