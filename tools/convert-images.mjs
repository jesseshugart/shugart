/**
 * Convert project images to WebP, sized for the site.
 *
 * Drop JPEGs or PNGs into images-in/<project>/ (that folder is gitignored), named for what
 * they are: card.jpg (the hover card) and bg.png (the background the glyphs redraw); any other
 * name is converted too, at the general size. Then, from the repo root:
 *
 *   node tools/convert-images.mjs            convert everything in images-in/
 *   node tools/convert-images.mjs spoek      just one project
 *
 * Each image becomes assets/images/projects/<project>/<name>.webp, replacing the old one, never
 * enlarged, transparency kept. The originals stay in images-in/ (delete them when you like).
 * Needs ffmpeg on the PATH (winget install ffmpeg).
 */

import { readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IN = join(ROOT, 'images-in');
const OUT = join(ROOT, 'assets', 'images', 'projects');

// Longest width and WebP quality (0 to 100) by name.
const SIZES = {
  card: { width: 640, quality: 82 },   // shows at up to about 400px: double for sharp screens
  bg: { width: 1920, quality: 78 },    // full screen; the glyphs only read brightness
  other: { width: 1600, quality: 80 },
};
const SOURCES = new Set(['.jpg', '.jpeg', '.png']);

try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  console.error('ffmpeg was not found. Install it (winget install ffmpeg) and open a new terminal.');
  process.exit(1);
}
if (!existsSync(IN)) {
  mkdirSync(IN, { recursive: true });
  console.log(`Made ${IN}. Put each project's images in a folder of its own there (images-in/spoek/card.jpg), then run this again.`);
  process.exit(0);
}

const only = process.argv[2];
const projects = readdirSync(IN).filter((name) => statSync(join(IN, name)).isDirectory() && (!only || name === only));
if (!projects.length) {
  console.log(only ? `No folder images-in/${only}.` : 'Nothing in images-in/ yet.');
  process.exit(0);
}

const kb = (file) => `${Math.round(statSync(file).size / 1024)} KB`;
let count = 0;
for (const project of projects) {
  const files = readdirSync(join(IN, project)).filter((f) => SOURCES.has(extname(f).toLowerCase()));
  for (const file of files) {
    const name = basename(file, extname(file)).toLowerCase();
    const { width, quality } = SIZES[name] || SIZES.other;
    const from = join(IN, project, file);
    const dir = join(OUT, project);
    const to = join(dir, `${name}.webp`);
    mkdirSync(dir, { recursive: true });
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-y', '-i', from,
      '-vf', `scale='min(${width},iw)':-2`,        // never enlarged
      '-c:v', 'libwebp', '-quality', String(quality),
      to,
    ]);
    count += 1;
    console.log(`${project}/${file} (${kb(from)})  ->  assets/images/projects/${project}/${name}.webp (${kb(to)})`);
  }
}
console.log(count ? `Done: ${count} image${count === 1 ? '' : 's'}. Hard-refresh the page (Ctrl+Shift+R).` : 'No JPEGs or PNGs found.');
