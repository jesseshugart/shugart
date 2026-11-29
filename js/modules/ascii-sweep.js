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
import { createChase } from '../core/chase.js';
import { createAsciiLayer, sweep, update as updateAscii } from './ascii-layer.js';
import { heroHold as hold, heroReturn } from './hero-video.js';

export const params = {
  on: true,
  // The sweep: where in the hold it starts and reaches the top of the picture (0 to 1 of the hold).
  sweepFrom: 0.34,
  sweepTo: 1,
  sweepEase: 'power1.in', // how the hold's progress maps onto the front's height
  // Speed (Jesse: the sweep's speed set apart from the markers): 'scroll distance' starts at
  // sweepFrom and takes sweepDistance screen heights of scroll to cover her whole figure, whatever
  // sweepTo says (it can run on past the hold); 'markers' runs from sweepFrom to sweepTo.
  sweepRate: 'scroll distance',
  sweepDistance: 1.05,
  // Travel (Jesse: the markers set where the front should be; these set how it gets there):
  // it moves toward that place at most sweepSpeed picture heights a second (0: no limit), settles
  // onto it over sweepCatchUp seconds (an ease out), and changes speed over sweepAccel seconds (an
  // ease in). All 0: it follows the scroll exactly.
  sweepSpeed: 4.75,
  sweepCatchUp: 0.15,
  sweepAccel: 0,
  sweepSoft: 0.053, // the front's softness, share of the hero's height
  sweepRagged: 0.042, // how far columns step ahead or behind, share of the hero's height
  sweepBand: 0.095, // the live band's height along the front
  sweepFlicker: 0.53, // 0 to 1; share of the band's cells scrambling through the ramp
  sweepGlow: 2.8, // extra ink brightness on the band (0 none)
  // Expand (Jesse, as on the cover dissolve: the front widens over the course of the sweep): its
  // live band, softness and raggedness are multiplied from 1 as it starts covering her up to
  // `expand` once it is past her head, along expandEase; the three switches choose which widen.
  expand: 1,
  expandEase: 'power1.in',
  expandBand: true,
  expandSoft: true,
  expandRagged: true,
  // The glyphs (as in ascii-layer.js).
  drive: 'always',
  opacity: 0.28,
  blend: 'luminosity',
  mask: 'inside her', // her whole figure
  backing: 0.39, // black behind the glyphs, so she is only glyphs where the front has passed
  effect: 1,
  chars: '.─┼█',
  size: 11,
  aspect: 0.63,
  bold: true,
  black: 0.21,
  white: 0.79,
  gamma: 1,
  invert: true,
  cutoff: 0.29,
  color: '#333333',
  footageColor: 0.66,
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
  depthInvert: true,
  depthEdge: 0.8, // outlines along sharp depth changes
  depthEdgeGain: 20.5,
  // Breaking up her outline (Jesse: the silhouette itself fragments, pixelates and scatters).
  breakAmount: 0.56, // 0 to 1; how much the edge breaks up (0 a clean silhouette)
  breakReach: 0.045, // how far in and out from the outline it works, share of the hero's height
  breakScatter: 0.08, // how far debris flies off the outline, share of the hero's height
  breakDrop: 0.31, // share of the cells just inside the edge that drop out
  breakDebris: 0.25, // share of the cells outside her that pick up debris
  breakBlock: 3, // pixelated blocks along the edge, in cells
  breakRate: 6, // re-picks a second
  breakGrow: 0.14, // 0 to 1; how much of it waits for the sweep (1 none at its start, full at its end)
};

export function update() {
  updateAscii();
}

export function init() {
  // The front, written before the layers draw (this tick is added first; theirs once compiled).
  const travel = createChase(-1);
  gsap.ticker.add((tickTime, deltaMs) => {
    const soft = Math.max(0, Number(params.sweepSoft) || 0);
    const ragged = Math.max(0, Number(params.sweepRagged) || 0);
    const band = Math.max(0, Number(params.sweepBand) || 0);
    // Expand: each width's factor at the end of the sweep (see expand).
    const grow = Math.max(0, Number(params.expand) || 1);
    const endSoft = params.expandSoft === false ? 1 : grow;
    const endRagged = params.expandRagged === false ? 1 : grow;
    // Below the picture at 0 (nothing converted), past its top at 1 (all of her), with the widths
    // as they are at each end.
    const low = -(soft + band + ragged * 1.5);
    const high = 1 + soft * endSoft + ragged * endRagged * 1.5;
    const from = Number(params.sweepFrom) || 0;
    const to = Math.max(from + 0.001, Number(params.sweepTo) || 1);
    let ease = gsap.parseEase(params.sweepEase || 'none');
    if (typeof ease !== 'function') ease = (x) => x;
    let raw = (hold.progress - from) / (to - from);
    if (params.sweepRate === 'scroll distance') {
      // Scroll since the start marker, over the distance (see sweepRate).
      const scrolled = window.scrollY - hold.start - from * hold.length;
      raw = scrolled / (Math.max(0.01, Number(params.sweepDistance) || 0.01) * window.innerHeight);
    }
    const held = ease(Math.min(1, Math.max(0, raw)));
    // On the way up it scrubs back with the cover line (hero-video.js sweepReturnOn).
    const target = low + (high - low) * Math.min(held, heroReturn.returnProgress);
    // Travel toward that place (see sweepSpeed).
    const dt = Math.min(0.1, Math.max(0, (deltaMs || 0) / 1000));
    const front = travel.step(target, dt, {
      speed: Math.max(0, Number(params.sweepSpeed) || 0),
      catchUp: Math.max(0, Number(params.sweepCatchUp) || 0),
      accel: Math.max(0, Number(params.sweepAccel) || 0),
    });
    // The widths now, from the front's own progress (1 at its start, `expand` at its end).
    let expandEase = gsap.parseEase(params.expandEase || 'none');
    if (typeof expandEase !== 'function') expandEase = (x) => x;
    const widen = 1 + (grow - 1) * expandEase(Math.min(1, Math.max(0, (front - low) / (high - low))));
    const softNow = soft * (params.expandSoft === false ? 1 : widen);
    const raggedNow = ragged * (params.expandRagged === false ? 1 : widen);
    const bandNow = band * (params.expandBand === false ? 1 : widen);
    const p = Math.min(1, Math.max(0, (front - low) / (high - low)));
    sweep.on = params.on === true && (hold.progress > 0 || front > low + 0.001);
    sweep.front = front;
    sweep.progress = p;
    sweep.soft = softNow;
    sweep.ragged = raggedNow;
    sweep.band = bandNow;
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
