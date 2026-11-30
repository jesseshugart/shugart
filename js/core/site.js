/**
 * The site's paused state (PAGE-TRANSITION-BRIEF.md): while a case study is up over the index,
 * the index stays loaded underneath but stops drawing. The router calls pauseSite(true) when a
 * case study opens over it and pauseSite(false) when it closes; heavy modules either read
 * `site.paused` in their frame loop or listen for `site:pause` / `site:resume` on document.
 */

export const site = { paused: false };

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
