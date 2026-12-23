/**
 * The site's paused state (PAGE-TRANSITION-BRIEF.md): while a case study is up over the index,
 * the index stays loaded underneath but stops drawing. The router calls pauseSite(true) when a
 * case study opens over it and pauseSite(false) when it closes; heavy modules either read
 * `site.paused` in their frame loop or listen for `site:pause` / `site:resume` on document.
 */

// `shifting`: the page's scroll was just moved by code in one frame to continue a loop (the project
// gallery's strip), not by the reader: modules that react to the scroll's direction or to
// crossings ignore that scroll event.
// `frozen`: the menu (menu-pages.js) has shrunk the page into a card; modules that place their
// layers each frame from boxes on screen (which the shrink changes) hold still until it closes.
export const site = { paused: false, shifting: false, frozen: false };

export function freezeSite(on) {
  site.frozen = on;
}

export function pauseSite(on) {
  if (on === site.paused) return;
  site.paused = on;
  document.dispatchEvent(new CustomEvent(on ? 'site:pause' : 'site:resume'));
}

// Calls `onChange(paused)` whenever the site is paused or resumed.
export function onSitePause(onChange) {
  document.addEventListener('site:pause', () => onChange(true));
  document.addEventListener('site:resume', () => onChange(false));
}
