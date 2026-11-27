/**
 * Face rig masks from paintings: watches references/ and turns each painting into its part's
 * mask in assets/video/gaze-final/rig/, so a saved painting shows on the next page reload.
 *
 * Paint soft green over assets/video/gaze-final/held-frame.png (darkening the frame first reads
 * best), keep it 2400 x 1080, and save it in references/ under the part's name:
 *   cheek-paint.png      -> rig/cheek.png
 *   lip-paint.png        -> rig/upper-lip.png
 *   lower-lip-paint.png  -> rig/lower-lip.png
 *   jaw-paint.png        -> rig/jaw.png
 *   nose-paint.png       -> rig/nose.png
 *   face-area-paint.png  -> rig/face-area.png (touch steering's trigger; tools/face-area.py makes one)
 *   light-cast-maskout.png -> rig/light-block.png (white on black, not green: where the visor's lights keep off, the mouth)
 *
 * Also copies references/helmet-reveal.png (the helmet still for Relight's Helmet reveal,
 * 2400 x 1080 with transparency) to assets/video/gaze-final/helmet-reveal.webp as it is, only
 * compressed; the file it replaces is kept in rig/backup/.
 *
 * The mask is white with the paint as its transparency: each pixel's green above its red and
 * blue, against the painting's strongest stroke (so lighter paint moves less, and the faintest
 * haze, under about a tenth of the strongest, counts as none). The mask it replaces is kept in
 * rig/backup/ with the time it was replaced.
 *
 *   node tools/rig-watch.mjs           watch, converting each painting as it is saved
 *   node tools/rig-watch.mjs --once    convert every painting once and stop
 *   node tools/rig-watch.mjs --once cheek-paint.png    convert just the paintings named
 *
 * A painting saved as a transparent layer (no frame under it) works too: its alpha is applied
 * to the paint, so softness kept in the alpha carries into the mask.
 *
 * Needs ffmpeg and ffprobe on the PATH.
 */

import { watch, existsSync, statSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IN = join(ROOT, 'references');
const RIG = join(ROOT, 'assets', 'video', 'gaze-final', 'rig');
const BACKUP = join(RIG, 'backup');
const PARTS_ONLY = {
  'cheek-paint.png': 'cheek.png',
  'lip-paint.png': 'upper-lip.png',
  'lower-lip-paint.png': 'lower-lip.png',
  'jaw-paint.png': 'jaw.png',
  'nose-paint.png': 'nose.png',
  'face-area-paint.png': 'face-area.png',
  'light-cast-maskout.png': 'light-block.png',
};
// Painted white on black (its brightness is the mask), not green over the frame.
const LUMA = new Set(['light-cast-maskout.png']);
// Copied as they are (only compressed), not turned into masks.
const STILLS = {
  'helmet-reveal.png': join(ROOT, 'assets', 'video', 'gaze-final', 'helmet-reveal.webp'),
};
const PARTS = { ...PARTS_ONLY, ...Object.fromEntries(Object.keys(STILLS).map((name) => [name, name])) };
const SIZE = '2400,1080';
const GREEN_HAZE = 12; // green below this (of 255) is the picture's own tint, never paint
const FULL = 0.92; // the strongest stroke's share that already counts as full strength

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
// Times the painting's own alpha, so a transparent layer export (hard color, softness in alpha) reads as painted.
const green = "clip(g(X,Y)-max(r(X,Y),b(X,Y)),0,255)*alpha(X,Y)/255";
const brightness = "max(r(X,Y),max(g(X,Y),b(X,Y)))*alpha(X,Y)/255";

const stamp = () => {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
};

function copyStill(name) {
  const from = join(IN, name);
  const to = STILLS[name];
  if (!existsSync(from)) return;
  const size = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', from]).trim();
  if (size !== SIZE) {
    console.log(`${name}: skipped, it is ${size.replace(',', ' x ')}; keep it 2400 x 1080, lined up with held-frame.png`);
    return;
  }
  if (existsSync(to)) {
    mkdirSync(BACKUP, { recursive: true });
    copyFileSync(to, join(BACKUP, basename(to).replace('.webp', `-${stamp()}.webp`)));
  }
  run('ffmpeg', ['-v', 'error', '-y', '-i', from, '-c:v', 'libwebp', '-quality', '90', '-pix_fmt', 'yuva420p', to]);
  console.log(`${name} -> ${basename(to)} (reload with Ctrl+Shift+R if the old one still shows)`);
}

function convert(name) {
  if (STILLS[name]) { copyStill(name); return; }
  const from = join(IN, name);
  const to = join(RIG, PARTS[name]);
  if (!existsSync(from)) return;
  const size = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', from]).trim();
  if (size !== SIZE) {
    console.log(`${name}: skipped, it is ${size.replace(',', ' x ')}; paint on held-frame.png at 2400 x 1080`);
    return;
  }
  // The strongest stroke: the largest greenness (or, white on black, brightness) anywhere.
  const greenness = LUMA.has(name) ? brightness : green;
  const HAZE = LUMA.has(name) ? 4 : GREEN_HAZE;
  const stats = execFileSync('ffmpeg', ['-v', 'error', '-i', from, '-vf',
    `format=rgba,geq=r='${greenness}':g='${greenness}':b='${greenness}':a=255,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-`,
    '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const full = Number((stats.match(/YMAX=(\d+)/) || [])[1]);
  if (!(full > HAZE + 4)) {
    console.log(`${name}: skipped, no green paint found`);
    return;
  }
  const span = Math.max(1, full * FULL - HAZE);
  if (existsSync(to)) {
    mkdirSync(BACKUP, { recursive: true });
    copyFileSync(to, join(BACKUP, PARTS[name].replace('.png', `-${stamp()}.png`)));
  }
  run('ffmpeg', ['-v', 'error', '-y', '-i', from, '-vf',
    `format=rgba,geq=r=255:g=255:b=255:a='clip((${greenness}-${HAZE})/${span.toFixed(2)},0,1)*255'`,
    '-frames:v', '1', to]);
  console.log(`${name} -> rig/${PARTS[name]} (strongest stroke ${full}${full < 80 ? ', light paint: its faintest edge is trimmed' : ''})`);
}

if (process.argv.includes('--once')) {
  const named = process.argv.slice(2).filter((arg) => PARTS[arg]);
  (named.length ? named : Object.keys(PARTS)).forEach(convert);
} else {
  // Saving a file fires several events; convert once it has settled, and only when it changed.
  const seen = {};
  const timers = {};
  Object.keys(PARTS).forEach((name) => {
    const file = join(IN, name);
    if (existsSync(file)) seen[name] = statSync(file).mtimeMs;
  });
  watch(IN, (event, file) => {
    if (!file || !PARTS[file]) return;
    clearTimeout(timers[file]);
    timers[file] = setTimeout(() => {
      const path = join(IN, file);
      if (!existsSync(path)) return;
      const time = statSync(path).mtimeMs;
      if (time === seen[file]) return;
      seen[file] = time;
      try { convert(file); } catch (error) { console.log(`${file}: failed, ${String(error.message).split('\n')[0]}`); }
    }, 700);
  });
  console.log(`Watching references/ for ${Object.keys(PARTS).join(', ')}. Save a painting, then reload the page. Ctrl+C stops.`);
}
