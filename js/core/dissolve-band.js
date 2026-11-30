/**
 * The dissolve band's drawing (2026-11-30, moved out of modules/cover-dissolve.js so a case study
 * page can draw it without loading the hero): a ragged band of square cells, each holding a
 * character, around a horizontal line. Used by the cover dissolve over the hero and by the
 * Portfolio transition (page-exit.js). Rebuilt from the Arc library's Character Dissolve Image
 * Reveal (kvs-studio-image-reveal), its logic and defaults kept.
 */

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
// A fixed value 0 to 1 for a row, column and seed (the original's per-cell hash).
const hash = (row, col, seed) => {
  const raw = Math.sin(row * seed + col * (seed * 2.45)) * 43758.5453;
  return raw - Math.floor(raw);
};

/* Draws the band of cells around a horizontal line at `centre` (px from the window's top), with
   the cell settings in `p` (a settings object shaped as cover-dissolve.js's params): `above` /
   `below` / `core` are shares of `H` (px). `color` and `textColor` override the cells' colours.
   `cropY` and
   `slack` are the crop (see params; none by default). */
export function drawBand(ctx, { vw, vh, H, centre, above, below, core, shuffleTick = 0, cropY = -Infinity, slack = 0, p, color = p.color, textColor = p.textColor }) {
  const scatter = num(p.scatterIntensity, 0.15);
  const minScatter = clamp(num(p.minScatterAtCenter, 0.3), 0, 1);
  const threshold = num(p.visibilityThreshold, 0.65);
  const size = Math.max(4, Math.round(num(p.cellSize, 16)));
  const wholeCells = p.cropCells === 'whole cells';
  const outer = cropY - slack; // nothing at all above this
  const chars = Array.from(String(p.characters || '#'));
  // Rows the band can reach (with its scatter), on screen only. The grid is fixed to the window,
  // or rides with the edge ('cover': rows counted from the edge, so each cell keeps its character).
  const reach = (Math.max(above, below) + Math.abs(scatter)) * H;
  const shift = p.grid === 'cover' ? ((centre % size) + size) % size : 0;
  const rowBase = p.grid === 'cover' ? Math.floor(centre / size) : 0;
  const firstRow = Math.max(Math.floor((centre - reach - shift) / size), Math.floor(-shift / size) - 1,
    Number.isFinite(cropY) ? Math.floor((outer - shift) / size) - 1 : -Infinity);
  const lastRow = Math.min(Math.ceil((centre + reach - shift) / size), Math.ceil((vh - shift) / size));
  const columns = Math.ceil(vw / size);
  const cells = [];
  for (let row = firstRow; row <= lastRow; row++) {
    const y = row * size + shift;
    if (y + size <= outer || (wholeCells && y < outer)) continue; // above the crop at its loosest
    const id = row - rowBase; // the cell's row for its hash (fixed to the window, or to the edge)
    const d = (y + size / 2 - centre) / H; // below the centre positive
    const raw = Math.abs(d);
    const strength = clamp(raw / core, minScatter, 1);
    for (let col = 0; col < columns; col++) {
      const scattered = d + (hash(id, col, 269.3) - 0.5) * scatter * strength;
      const n = scattered >= 0 ? scattered / below : -scattered / above;
      if (n >= 1) continue;
      const density = (1 - n) * (1 - n);
      if (density <= hash(id, col, 127.1) * threshold) continue;
      // Above the crop line: each cell may reach its own random share of the slack.
      if (y < cropY) {
        const over = cropY - (wholeCells ? y : y + size); // how far it reaches above the line
        if (over > slack * hash(id, col, 51.7)) continue;
      }
      cells.push(col * size, y, id, col);
    }
  }
  if (!cells.length) return;

  // The crop's hard edge, cutting through the cells it crosses.
  ctx.save();
  if (Number.isFinite(cropY) && !wholeCells) {
    ctx.beginPath();
    ctx.rect(0, outer, vw, Math.max(0, vh - outer));
    ctx.clip();
  }
  ctx.fillStyle = color || '#ff6426';
  for (let i = 0; i < cells.length; i += 4) ctx.fillRect(cells[i], cells[i + 1], size, size);
  const fontSize = Math.max(4, Math.round(size * clamp(num(p.fontScale, 0.7), 0.2, 1.2)));
  ctx.font = `${p.bold === true ? 700 : 500} ${fontSize}px "DM Mono", ui-monospace, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor || '#000';
  ctx.globalCompositeOperation = p.charBlend === 'cut out' ? 'destination-out'
    : !p.charBlend || p.charBlend === 'normal' ? 'source-over' : p.charBlend;
  for (let i = 0; i < cells.length; i += 4) {
    const pick = Math.floor(hash(cells[i + 2] + shuffleTick * 31.7, cells[i + 3], 311.7) * chars.length);
    ctx.fillText(chars[Math.min(chars.length - 1, pick)], cells[i] + size / 2, cells[i + 1] + size / 2 + size * 0.04);
  }
  ctx.restore();
}
