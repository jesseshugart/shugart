/**
 * Entry point
 * Loads the core setup, then initializes modules. Modules are added here
 * one at a time as they're ported.
 */

import './core/setup.js';
import { init as initHeroVideo } from './modules/hero-video.js';
import { init as initHeroIntro } from './modules/hero-intro.js';
import { init as initPreloader } from './modules/preloader.js';

initHeroVideo();
initHeroIntro();
initPreloader();
