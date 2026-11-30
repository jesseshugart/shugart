/*
 * Whether the hero picture can be seen: on screen (an IntersectionObserver), not covered by
 * the section that rises over it as the page scrolls (hero-video.js reports that, see its
 * parallax), and the site not paused (a case study open over the index, core/site.js). The
 * hero's canvases stop drawing while it can't be seen.
 */
import { site, onSitePause } from './site.js';

let covered = false;
const watchers = new Set();

// Calls `onChange(visible)` whenever `element` comes on or off screen, or the hero is covered or
// uncovered.
export function observeHero(element, onChange) {
  const watcher = { onScreen: true, shown: true, onChange };
  const report = () => {
    const shown = watcher.onScreen && !covered && !site.paused;
    if (shown === watcher.shown) return;
    watcher.shown = shown;
    onChange(shown);
  };
  watcher.report = report;
  watchers.add(watcher);
  new IntersectionObserver(([entry]) => {
    watcher.onScreen = entry.isIntersecting;
    report();
  }).observe(element);
}

onSitePause(() => watchers.forEach((watcher) => watcher.report()));

export function setHeroCovered(value) {
  if (value === covered) return;
  covered = value;
  watchers.forEach((watcher) => watcher.report());
}
