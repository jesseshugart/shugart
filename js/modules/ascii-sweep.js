/**
 * ASCII sweep (Jesse, 2026-11-27): during the hold (the hero's pin, hero-video.js `hold`), a front
 * rises from the bottom of the hero and turns her, below it, into animated glyphs: a second copy of
 * the ASCII layer (ascii-layer.js), cut to her whole figure, drawn over black so only the glyphs
 * show there. The face's ASCII layer clears below the same front, so the sweep takes over her whole
 * figure. The front steps a cell at a time, ragged per column, with a live band along it where
 * cells scramble through the ramp and glow as they convert. Brightness can come from the depth
 * pane (depthMix), pushed to hard black and white, with outlines where the depth changes sharply.
 *
 * Settings are this file's `params`: the ASCII layer's own (the same keys, see ascii-layer.js) plus
 * the sweep's. Stacked file only (it needs her matte and the depth).
 */
import { gsap } from '../core/setup.js';
import { createAsciiLayer, sweep, update as updateAscii } from './ascii-layer.js';
import { heroHold as hold } from './hero-video.js';

export const params = {
  on: false,
  // The sweep: where in the hold it starts and reaches the top of the picture (0 to 1 of the hold).
  sweepFrom: 0.3,
  sweepTo: 0.81,
  sweepEase: 'none', // how the hold's progress maps onto the front's height
  sweepSoft: 0.064, // the front's softness, share of the hero's height
  sweepRagged: 0.108, // how far columns step ahead or behind, share of the hero's height
  sweepBand: 0.06, // the live band's height along the front
  sweepFlicker: 0.71, // 0 to 1; share of the band's cells scrambling through the ramp
  sweepGlow: 2.55, // extra ink brightness on the band (0 none)
  // The glyphs (as in ascii-layer.js).
  drive: 'always',
  opacity: 0.28,
  blend: 'normal',
  mask: 'inside her', // her whole figure
  backing: 0.36, // black behind the glyphs, so she is only glyphs where the front has passed
  effect: 1,
  chars: '.─┼█',
  size: 19,
  aspect: 0.63,
  bold: false,
  black: 0.03,
  white: 0.53,
  gamma: 1,
  invert: false,
  cutoff: 0.29,
  color: '#e8e8e8',
  footageColor: 0.64,
  dim: 0.15,
  dimLevel: 0.5,
  flicker: 0.06,
  rate: 12,
  mode: 'glyphs',
  dither: 'random',
  dotSize: 0.6,
  dotRound: 0,
  dotScale: 0,
  depthMix: 0.7, // brightness mostly from the depth
  depthBlack: 0.4,
  depthWhite: 0.55, // close to the black point: hard black and white
  depthInvert: false,
  depthEdge: 0.8, // outlines along sharp depth changes
  depthEdgeGain: 14,
  // Breaking up her outline (Jesse: the silhouette itself fragments, pixelates and scatters).
  breakAmount: 1, // 0 to 1; how much the edge breaks up (0 a clean silhouette)
  breakReach: 0.03, // how far in and out from the outline it works, share of the hero's height
  breakScatter: 0.08, // how far debris flies off the outline, share of the hero's height
  breakDrop: 0.45, // share of the cells just inside the edge that drop out
  breakDebris: 0.35, // share of the cells outside her that pick up debris
  breakBlock: 3, // pixelated blocks along the edge, in cells
  breakRate: 6, // re-picks a second
  breakGrow: 0.6, // 0 to 1; how much of it waits for the sweep (1 none at its start, full at its end)
};

export function update() {
  updateAscii();
}

export function init() {
  // The front, written before the layers draw (this tick is added first; theirs once compiled).
  gsap.ticker.add(() => {
    const from = Number(params.sweepFrom) || 0;
    const to = Math.max(from + 0.001, Number(params.sweepTo) || 1);
    let ease = gsap.parseEase(params.sweepEase || 'none');
    if (typeof ease !== 'function') ease = (x) => x;
    const p = ease(Math.min(1, Math.max(0, (hold.progress - from) / (to - from))));
    const soft = Math.max(0, Number(params.sweepSoft) || 0);
    const ragged = Math.max(0, Number(params.sweepRagged) || 0);
    const band = Math.max(0, Number(params.sweepBand) || 0);
    // Below the picture at 0 (nothing converted), past its top at 1 (all of her).
    const low = -(soft + band + ragged * 1.5);
    const high = 1 + soft + ragged * 1.5;
    sweep.on = params.on === true && hold.progress > 0;
    sweep.front = low + (high - low) * p;
    sweep.progress = p;
    sweep.soft = soft;
    sweep.ragged = ragged;
    sweep.band = band;
    sweep.flicker = Math.min(1, Math.max(0, Number(params.sweepFlicker) || 0));
    sweep.glow = Math.max(0, Number(params.sweepGlow) || 0);
  });

  createAsciiLayer({
    params,
    layer: 'ascii-sweep',
    side: 1, // below the front
    level: () => (sweep.on && sweep.front > -(sweep.soft + sweep.band + sweep.ragged * 1.5) + 0.001 ? 1 : 0),
  });
}
