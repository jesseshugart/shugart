/**
 * Entry point
 * Loads the core setup, then initializes modules. Modules are added here
 * one at a time as they're ported.
 */

import { lenis } from './core/setup.js';
// The simplified hero (2026-12-11, Jesse): the rise still, then one video scrubbed by the scroll.
// The Awaken experiments (hero-video, hero-glitch and every layer and effect over the hero) are
// kept on the branch archive/awaken-experiments; their files stay here but are no longer started.
import { init as initParamTimeline } from './modules/param-timeline.js';
import { startPageSequence } from './modules/hero-video.js';
import { init as initHeroTurn } from './modules/hero-turn.js';
import { init as initSiteHead } from './modules/site-head.js';
import { init as initMenuPages } from './modules/menu-pages.js';
import { init as initCursor } from './modules/cursor.js';
import { init as initScrollbar } from './modules/scrollbar.js';
import { init as initMenuDock } from './modules/menu-dock.js';
import { init as initHeroStatement } from './modules/hero-statement.js';
import { init as initWorksHeader } from './modules/works-header.js';
import { init as initWorksRow } from './modules/works-row.js';
import { init as initNavBackdrop } from './modules/nav-backdrop.js';
import { init as initSoundWave } from './modules/sound-wave.js';
import { init as initHeroIntro } from './modules/hero-intro.js';
import { init as initHeroDormant } from './modules/hero-dormant.js';
import { init as initPreloader } from './modules/preloader.js';
import { init as initRouter } from './core/router.js';

// Every load starts at the top of the page (Jesse): the browser's own scroll restoration is off
// (also set inline in index.html's head, which runs first), and the page and Lenis are put at 0
// now, before any module measures its triggers, and again once the page has loaded.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
const toTop = () => {
  window.scrollTo(0, 0);
  lenis?.scrollTo(0, { immediate: true, force: true });
};
toTop();
if (document.readyState !== 'complete') window.addEventListener('load', toTop, { once: true });

initParamTimeline(); // the effects timeline's keys are applied first in each frame
startPageSequence(); // its Landing page tab: keys along the whole page's scroll
initHeroDormant(); // the still she waits as: the first stretch of scroll raises her onto the video; holds the title
initHeroStatement(); // the cover's statement, line by line (before hero-turn.js, which announces when)
initHeroTurn(); // the video and its scroll scrub, starting where the rise ends (reads riseRange())
initSiteHead(); // the header riding up with the light blue section (after hero-turn.js, which lifts it)
initCursor();
initScrollbar();
initMenuDock(); // the menu docked at the bottom (replaces menu-toggle.js and nav-expand.js on this page)
initWorksHeader(); // Selected Works: filter pills and view switch
initWorksRow(); // Selected Works: the looping row (after brandonyasin.com)
initNavBackdrop();
initSoundWave();
initHeroIntro();
initPreloader();
initRouter(); // case study links open over the index (PAGE-TRANSITION-BRIEF.md)
initMenuPages(); // the header's Menu: the pages as cards (after the router, which it asks where it is)

/* Local-only tuning panel (gitignored). Where the file doesn't exist, the failed
   import is ignored; errors thrown inside the panel itself still surface. */
// Hidden (2026-12-22, Jesse); uncomment to bring the panel back.
// import('./modules/hero-debug.js').then(({ init }) => init(), () => {});
