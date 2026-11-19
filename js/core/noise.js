/**
 * 3D simplex noise (after Stefan Gustavson's public-domain reference implementation)
 *
 *   const noise3 = createNoise(7);
 *   noise3(x, y, z);  // about -1 to 1, smooth
 */

const GRAD = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

export function createNoise(seed = 1) {
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = seed;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const F3 = 1 / 3;
  const G3 = 1 / 6;

  const corner = (gi, x, y, z) => {
    const t = 0.6 - x * x - y * y - z * z;
    if (t < 0) return 0;
    const g = GRAD[gi];
    return t * t * t * t * (g[0] * x + g[1] * y + g[2] * z);
  };

  return function noise3(x, y, z) {
    const s3 = (x + y + z) * F3;
    const i = Math.floor(x + s3);
    const j = Math.floor(y + s3);
    const k = Math.floor(z + s3);
    const t = (i + j + k) * G3;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const z0 = z - (k - t);

    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
      else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
      else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }

    const ii = i & 255;
    const jj = j & 255;
    const kk = k & 255;

    return 32 * (
      corner(perm[ii + perm[jj + perm[kk]]] % 12, x0, y0, z0)
      + corner(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3)
      + corner(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3)
      + corner(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12, x0 - 1 + 3 * G3, y0 - 1 + 3 * G3, z0 - 1 + 3 * G3)
    );
  };
}
