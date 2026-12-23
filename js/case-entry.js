/**
 * Entry point for a case study loaded directly (PAGE-TRANSITION-BRIEF.md). The site's shell (the
 * cursor, the scrollbar, the nav) and the router, which mounts the page's own module
 * (js/pages/<data-page>.js). No preloader and none of the index's hero or field.
 */

import './core/setup.js';
import { init as initCursor } from './modules/cursor.js';
import { init as initScrollbar } from './modules/scrollbar.js';
import { init as initMenuToggle } from './modules/menu-toggle.js';
import { init as initNavExpand } from './modules/nav-expand.js';
import { init as initNavBackdrop } from './modules/nav-backdrop.js';
import { init as initSoundWave } from './modules/sound-wave.js';
import { init as initRouter } from './core/router.js';
import { init as initSiteHead } from './modules/site-head.js';
import { init as initMenuPages } from './modules/menu-pages.js';

initCursor();
initScrollbar();
initMenuToggle();
initNavExpand();
initNavBackdrop();
initSoundWave();
initRouter();
initSiteHead(); // the site header's links still to come (#) do nothing
initMenuPages(); // the header's Menu: the pages as cards
