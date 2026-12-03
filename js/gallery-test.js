/**
 * Entry for gallery-test.html: the site's shell (cursor, scrollbar, nav) and the project gallery
 * on its own (Arc import 4, step 1).
 */

import './core/setup.js';
import { init as initCursor } from './modules/cursor.js';
import { init as initScrollbar } from './modules/scrollbar.js';
import { init as initMenuToggle } from './modules/menu-toggle.js';
import { init as initNavExpand } from './modules/nav-expand.js';
import { init as initNavBackdrop } from './modules/nav-backdrop.js';
import { init as initSoundWave } from './modules/sound-wave.js';
import { init as initGallery } from './modules/project-gallery.js';

initCursor();
initScrollbar();
initMenuToggle();
initNavExpand();
initNavBackdrop();
initSoundWave();
initGallery();
