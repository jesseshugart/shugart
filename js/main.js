/**
 * Entry point
 * Loads the core setup, then initializes modules. Modules are added here
 * one at a time as they're ported.
 */

import { lenis } from './core/setup.js';
import { init as initHeroVideo } from './modules/hero-video.js';
import { init as initHeroGaze } from './modules/hero-gaze.js';
import { init as initHeroGlitch } from './modules/hero-glitch.js';
import { init as initParamTimeline } from './modules/param-timeline.js';
import { init as initGlitchField } from './modules/glitch-field.js';
import { init as initBitmapLayer } from './modules/bitmap-layer.js';
import { init as initAsciiLayer } from './modules/ascii-layer.js';
import { init as initAsciiSweep } from './modules/ascii-sweep.js';
import { init as initAsciiBackdrop } from './modules/ascii-backdrop.js';
import { init as initPixelSweep } from './modules/pixel-sweep.js';
import { init as initCoverDissolve } from './modules/cover-dissolve.js';
import { init as initFxTargets } from './modules/fx-targets.js';
import { init as initGlass } from './modules/glass.js';
import { init as initHeroNoise } from './modules/hero-noise.js';
import { init as initCursor } from './modules/cursor.js';
import { init as initScrollbar } from './modules/scrollbar.js';
import { init as initFluidCursor } from './modules/fluid-cursor.js';
import { init as initMenuToggle } from './modules/menu-toggle.js';
import { init as initNavExpand } from './modules/nav-expand.js';
import { init as initNavBackdrop } from './modules/nav-backdrop.js';
import { init as initSoundWave } from './modules/sound-wave.js';
import { init as initHeroIntro } from './modules/hero-intro.js';
import { init as initHeroDormant } from './modules/hero-dormant.js';
import { init as initHeroLines } from './modules/hero-lines.js';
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

initParamTimeline(); // before every effect's tick: keyed settings are applied first in each frame
initHeroGlitch(); // first of the modules: it picks the hero's video file (stacked or live) before the others wait on it
initHeroVideo();
initHeroGaze();
initGlitchField(); // after hero-glitch: it reads that module's drives each tick
initBitmapLayer(); // likewise, and after the field so its canvas stacks above it
initAsciiLayer(); // likewise, above the bitmap layer
initAsciiSweep(); // the hold's sweep: her figure turned to glyphs from the bottom up, above the ASCII layer
initAsciiBackdrop(); // ASCII on the background, for the light-up reveal (keyed on the Awaken tab)
initPixelSweep(); // the hold's block sweep and blur, under the ASCII sweep
initCoverDissolve(); // the band of character cells along the top edge of the cover rising over the hero
initGlass(); // the lens blur as glass on any element marked data-glass; after hero-glitch, which draws it over the hero
initFxTargets(); // effects on any element marked data-fx; after hero-glitch, whose drives it reads
initHeroNoise();
initCursor();
initScrollbar();
initFluidCursor(); // the cursor trail over the page (pixels or smoke)
initMenuToggle();
initNavExpand();
initNavBackdrop();
initSoundWave();
initHeroDormant(); // the still she waits as until woken (click or scroll); holds the Awaken and the title
initHeroIntro();
initHeroLines(); // the side lines' layer follows the hero, above the cover
initPreloader();
initRouter(); // case study links open over the index (PAGE-TRANSITION-BRIEF.md)

/* Local-only tuning panel (gitignored). Where the file doesn't exist, the failed
   import is ignored; errors thrown inside the panel itself still surface. */
import('./modules/hero-debug.js').then(({ init }) => init(), () => {});
