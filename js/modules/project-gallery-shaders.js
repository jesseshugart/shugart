/*
 * Pixel Image Effect with GSAP and Three.js, by Chakib Mazouni for Codrops
 * (https://tympanus.net/codrops/?p=107628, https://github.com/J0SUKE/gsap-threejs-codrops).
 * MIT License (per the source's README).
 *
 * The source's vertex.glsl and fragment.glsl, as Arc keeps them (library/gsap-threejs-codrops):
 * unchanged except that the block size is read from uGridSize (the source declared it and
 * divided by a literal 20), and the parallax (2026-12-02, Jesse): the picture is read zoomed in by
 * uZoom and slid up and down by uShift (a share of the frame), only where the picture is sampled,
 * so the reveal's blocks stay fixed to the frame.
 */

export const vertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

export const fragmentShader = /* glsl */ `
uniform sampler2D uTexture;
varying vec2 vUv;

uniform vec2 uResolution;
uniform float uProgress;
uniform vec3 uColor;

uniform vec2 uContainerRes;
uniform float uGridSize;
uniform float uZoom;
uniform float uShift;

float random(vec2 st) {
  return fract(sin(dot(st.xy, vec2(12.9898, 78.233))) * 43758.5453123);
}

vec2 squaresGrid(vec2 vUv) {
  float containerAspectX = uResolution.x / uResolution.y;
  float containerAspectY = uResolution.y / uResolution.x;
  vec2 ratio = vec2(min(containerAspectX, 1.0), min(containerAspectY, 1.0));
  return vec2(vUv.x * ratio.x + (1.0 - ratio.x) * 0.5, vUv.y * ratio.y + (1.0 - ratio.y) * 0.5);
}

void main() {
  float imageAspectX = uResolution.x / uResolution.y;
  float imageAspectY = uResolution.y / uResolution.x;
  float containerAspectX = uContainerRes.x / uContainerRes.y;
  float containerAspectY = uContainerRes.y / uContainerRes.x;

  vec2 ratio = vec2(min(containerAspectX / imageAspectX, 1.0), min(containerAspectY / imageAspectY, 1.0));
  vec2 coverUvs = vec2(vUv.x * ratio.x + (1.0 - ratio.x) * 0.5, vUv.y * ratio.y + (1.0 - ratio.y) * 0.5);

  // The block grid.
  vec2 squareUvs = squaresGrid(coverUvs);
  float gridSize = floor(uContainerRes.x / uGridSize);
  vec2 grid = vec2(floor(squareUvs.x * gridSize) / gridSize, floor(squareUvs.y * gridSize) / gridSize);
  vec4 gridTexture = vec4(uColor, 0.0);

  // The parallax: zoomed in around the centre, then slid along the frame's height.
  vec2 pictureUvs = (coverUvs - 0.5) / uZoom + 0.5 + vec2(0.0, uShift * ratio.y);
  vec4 texture = texture2D(uTexture, pictureUvs);
  float height = 0.2;

  // The front goes from -height (left of the left edge) to 1 + height (past the right edge).
  float progress = -height + uProgress * (1.0 + height + height);

  float dist = 1.0 - distance(grid.x, progress);
  float clampedDist = smoothstep(height, 0.0, distance(grid.x, progress));
  float randDist = step(1.0 - height * random(grid), dist);
  dist = step(1.0 - height, dist);

  float rand = random(grid);
  float alpha = dist * (clampedDist + rand - 0.5 * (1.0 - randDist));
  alpha = max(0.0, alpha);
  gridTexture.a = alpha;

  texture.rgba *= step(grid.x, progress);

  gl_FragColor = vec4(mix(texture, gridTexture, gridTexture.a));
}
`;
