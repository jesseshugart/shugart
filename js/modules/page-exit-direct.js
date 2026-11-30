/**
 * The Portfolio transition on a case study loaded on its own (2026-11-30, Jesse: it plays for
 * every case study, however you got there). With no index underneath, the header's Portfolio
 * plays page-exit.js over the page, with the effects timeline's Portfolio keys read from
 * hero-timeline.json and applied here, then loads the index, which starts black and moves to the
 * menu (menu-wipe.js, index.html#menu). Imported by case-entry.js.
 */

import { gsap } from '../core/setup.js';
import { params, keyed, play } from './page-exit.js';

const easeOf = (name) => {
  const e = gsap.parseEase(name || 'none');
  return typeof e === 'function' ? e : (x) => x;
};
// A track's value at t (s), as the effects timeline reads it (hero-glitch.js curveAt).
function curveAt(keys, t) {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i += 1) {
    const a = keys[i - 1];
    const b = keys[i];
    if (t <= b.t) {
      const span = b.t - a.t;
      return a.v + (b.v - a.v) * easeOf(a.ease)(span > 0 ? (t - a.t) / span : 1);
    }
  }
  return keys[keys.length - 1].v;
}

export function init() {
  const button = document.querySelector('.nav-portfolio');
  const main = document.querySelector('main[data-page]');
  if (!button || !main) return;

  // The Portfolio tab's keys, fetched ahead of a click.
  let tracks = {};
  fetch(new URL('./hero-timeline.json', import.meta.url))
    .then((r) => (r.ok ? r.json() : {}), () => ({}))
    .then((all) => { tracks = all?.portfolio || {}; }, () => {});
  const keysOf = (key) => {
    const keys = tracks[`prop:pageExit.${key}`];
    return Array.isArray(keys) && keys.length ? keys : null;
  };
  const base = {};
  Object.assign(keyed, {
    tracks: () => tracks,
    has: (key) => Boolean(keysOf(key)),
    base: (key) => (key in base ? base[key] : params[key]),
    apply: (t) => {
      Object.keys(tracks).forEach((id) => {
        const key = id.replace(/^prop:pageExit\./, '');
        const keys = keysOf(key);
        if (!keys || typeof params[key] !== 'number') return;
        if (!(key in base)) base[key] = params[key];
        params[key] = curveAt(keys, t);
      });
    },
  });

  // Portfolio, and the logo (2026-11-30, Jesse: the same transition, landing at the top).
  let playing = false;
  const onClick = (link) => async (event) => {
    event.preventDefault(); // the router leaves a prevented click alone
    if (playing) return;
    playing = true;
    const colour = getComputedStyle(main).backgroundColor;
    await play(document.body, colour);
    location.href = link.href; // index.html#menu: straight to the menu; index.html: the top
  };
  button.addEventListener('click', onClick(button));
  const logo = document.querySelector('.nav-logo a');
  logo?.addEventListener('click', onClick(logo));
}
