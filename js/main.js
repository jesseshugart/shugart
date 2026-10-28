/**
 * Entry point
 * Loads the core setup, then initializes modules. Modules are added here
 * one at a time as they're ported.
 */

import './core/setup.js';
import { init as initHeroVideo } from './modules/hero-video.js';
import { init as initHeroNoise } from './modules/hero-noise.js';
import { init as initSoundWave } from './modules/sound-wave.js';
import { init as initHeroIntro } from './modules/hero-intro.js';
import { init as initPreloader } from './modules/preloader.js';

initHeroVideo();
initHeroNoise();
initSoundWave();
initHeroIntro();
initPreloader();

/* Local-only tuning panel (gitignored). Where the file doesn't exist, the failed
   import is ignored; errors thrown inside the panel itself still surface. */
import('./modules/hero-debug.js').then(({ init }) => init(), () => {});
