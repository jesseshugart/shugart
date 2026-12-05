/**
 * Convert project images (and background videos) for the site.
 *
 * Drop files into images-in/<project>/ (that folder is gitignored), named for what they are:
 *   card.jpg / card.png   the hover card
 *   bg.jpg / bg.png       the background the glyphs redraw
 *   bg.mp4 / bg.mov       a video background instead (the glyphs redraw its frames)
 * Any other name is converted too, at the general size. Then, from the repo root:
 *
 *   node tools/convert-images.mjs            convert everything in images-in/
 *   node tools/convert-images.mjs spoek      just one project
 *
 * Images become assets/images/projects/<project>/<name>.webp, never enlarged, transparency kept.
 * A video becomes <name>.mp4 (small, silent, H.264, starts playing before it has fully loaded)
 * plus <name>.webp, its first frame, as the poster; a still of the same name, if you give one,
 * is used as the poster instead. Images other than card and bg also get a 240px copy in
 * <project>/thumbs/ (the case study minimap's). Old files are replaced. The originals stay in images-in/.
 * A project with a video needs data-video on its menu entry (see the end of the output).
 * Needs ffmpeg on the PATH (winget install ffmpeg).
 */

import { readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, basename, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IN = join(ROOT, 'images-in');
const OUT = join(ROOT, 'assets', 'images', 'projects');

// Images: longest width and WebP quality (0 to 100) by name.
const SIZES = {
  card: { width: 640, quality: 82 },   // shows at up to about 400px: double for sharp screens
  bg: { width: 1920, quality: 78 },    // full screen; the glyphs only read brightness
  other: { width: 1600, quality: 80 },
};
// A small copy of every case study image (any name but card and bg), in thumbs/: the gallery
// case study's minimap shows these, not the full pictures (pages/gallery-case.js).
const THUMB = { width: 240, quality: 80 };
// Videos: width and quality (CRF: lower is better and bigger). The glyphs need little detail,
// but with the Effect dial down the footage shows plain, so backgrounds keep enough for that.
const VIDEO = {
  bg: { width: 1280, crf: 27 },
  other: { width: 960, crf: 26 },
};
const STILLS = new Set(['.jpg', '.jpeg', '.png']);
const VIDEOS = new Set(['.mp4', '.mov', '.webm', '.m4v']);

try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  console.error('ffmpeg was not found. Install it (winget install ffmpeg) and open a new terminal.');
  process.exit(1);
}
if (!existsSync(IN)) {
  mkdirSync(IN, { recursive: true });
  console.log(`Made ${IN}. Put each project's files in a folder of its own there (images-in/spoek/card.jpg), then run this again.`);
  process.exit(0);
}

const only = process.argv[2];
const projects = readdirSync(IN).filter((name) => statSync(join(IN, name)).isDirectory() && (!only || name === only));
if (!projects.length) {
  console.log(only ? `No folder images-in/${only}.` : 'Nothing in images-in/ yet.');
  process.exit(0);
}

const kb = (file) => `${Math.round(statSync(file).size / 1024)} KB`;
const ffmpeg = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
const still = (from, to, { width, quality }, firstFrame = false) => ffmpeg([
  '-i', from,
  ...(firstFrame ? ['-frames:v', '1'] : []),
  '-vf', `scale='min(${width},iw)':-2`, // never enlarged
  '-c:v', 'libwebp', '-quality', String(quality),
  to,
]);

let count = 0;
const withVideo = [];
for (const project of projects) {
  const dir = join(OUT, project);
  mkdirSync(dir, { recursive: true });
  const files = readdirSync(join(IN, project));
  const kind = (f) => (VIDEOS.has(extname(f).toLowerCase()) ? 'video' : STILLS.has(extname(f).toLowerCase()) ? 'still' : null);
  // Videos first, so a still of the same name replaces the poster taken from the video.
  const ordered = [...files.filter((f) => kind(f) === 'video'), ...files.filter((f) => kind(f) === 'still')];
  for (const file of ordered) {
    const name = basename(file, extname(file)).toLowerCase();
    const from = join(IN, project, file);
    if (kind(file) === 'video') {
      const { width, crf } = VIDEO[name] || VIDEO.other;
      const to = join(dir, `${name}.mp4`);
      ffmpeg([
        '-i', from, '-an',
        '-vf', `scale='min(${width},iw)':-2,fps=30`,
        '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        to,
      ]);
      const poster = join(dir, `${name}.webp`);
      still(from, poster, SIZES[name] || SIZES.other, true);
      withVideo.push({ project, name });
      count += 1;
      console.log(`${project}/${file} (${kb(from)})  ->  ${name}.mp4 (${kb(to)}) + poster ${name}.webp (${kb(poster)})`);
    } else {
      const to = join(dir, `${name}.webp`);
      still(from, to, SIZES[name] || SIZES.other);
      if (!SIZES[name]) {
        mkdirSync(join(dir, 'thumbs'), { recursive: true });
        still(from, join(dir, 'thumbs', `${name}.webp`), THUMB);
      }
      count += 1;
      console.log(`${project}/${file} (${kb(from)})  ->  assets/images/projects/${project}/${name}.webp (${kb(to)})`);
    }
  }
}
console.log(count ? `Done: ${count} file${count === 1 ? '' : 's'}. Hard-refresh the page (Ctrl+Shift+R).` : 'No images or videos found.');
for (const { project, name } of withVideo) {
  if (name !== 'bg') continue;
  console.log(`For the menu: ${project}'s entry needs data-video="./assets/images/projects/${project}/bg.mp4" (data-bg stays the poster).`);
}
