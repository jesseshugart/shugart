/**
 * ASCII on the background (2026-11-29, Jesse: the intro's light-up reveal, with the ability to
 * influence the background with the ASCII effects): a third ASCII layer (ascii-layer.js's
 * createAsciiLayer), cut to everything outside her ('outside her'), with its own settings.
 *
 * Its opacity is 0 here, so it shows only where the effects timeline keys it in: the Awaken tab
 * brings it up through the reveal (the field of glyphs the background lights up through) and
 * back down. Every slider has a stopwatch (param-timeline.js, source 'asciiBackdrop'), so any
 * setting can change through the reveal. Ignores the sweep front (it isn't part of the hold).
 */

import { createAsciiLayer } from './ascii-layer.js';

export const params = {
  on: true, // show the layer
  drive: 'always', // unused: its strength comes from Opacity (keyed on the effects timeline)
  opacity: 0, // 0 to 1; 0 outside the keys, so it shows only where the timeline brings it in
  blend: 'plus-lighter', // CSS mix-blend-mode against the video
  mask: 'outside her', // one of ASCII_MASKS
  backing: 0, // 0 to 1; black behind the glyphs inside the mask (0 the picture shows between them)
  effect: 1, // 0 the footage itself, 1 the full glyph treatment
  chars: ' .:-=+*#%@', // the ramp, darkest to brightest (a space is an empty cell)
  size: 12, // a cell's height, in css px
  aspect: 0.62, // a cell's width, as a share of its height
  bold: false,
  black: 0, // levels on the footage's brightness: at or under this counts as black
  white: 0.12, // and at or over this as white (the background is nearly black, so a low white point)
  gamma: 1, // over 1 darker mid-tones
  invert: false,
  cutoff: 0.04, // cells darker than this stay empty
  color: '#9a9a9a', // the glyphs' ink
  footageColor: 0, // 0 to 1; how much the glyphs take the footage's own color instead of the ink
  dim: 0.25, // share of cells drawn dimmer at any moment
  dimLevel: 0.4, // how bright a dimmed cell is
  flicker: 0.15, // share of cells switched to a neighbouring glyph at each change
  rate: 12, // changes a second (flicker and dimming)
  mode: 'glyphs', // one of ASCII_MODES
  dither: 'random', // dots: one of ASCII_DITHERS
  dotSize: 0.6, // dots: size, as a share of the cell
  dotRound: 0, // dots: 0 square, 1 round
  dotScale: 0, // dots: 0 on or off (dither), 1 every dot sized by brightness (halftone)
  depthMix: 0, // brightness from the depth pane instead of the footage: 0 footage, 1 depth
  depthBlack: 0.35,
  depthWhite: 0.6,
  depthInvert: false,
  depthEdge: 0,
  depthEdgeGain: 12,
  breakAmount: 0, // breaking up the outline (mask 'inside her' only)
  breakReach: 0.03,
  breakScatter: 0.08,
  breakDrop: 0.45,
  breakDebris: 0.35,
  breakBlock: 3,
  breakRate: 6,
  breakGrow: 0.6,
  touchOn: false, // face touch (see ascii-layer.js); off here
  touchOpacity: 0,
  touchEffect: 0,
  touchSize: 0,
  touchFlicker: 0,
  touchDim: 0,
  touchRate: 0,
  touchBacking: 0,
  touchFootage: 0,
  touchCutoff: 0,
};

const refreshers = new Set();

/* Re-applies `params` (the layer reads them every frame; kept for the panel's sources). */
export function update() {
  refreshers.forEach((refresh) => refresh());
}

export function init() {
  createAsciiLayer({
    params,
    layer: 'ascii-backdrop',
    side: 0, // ignores the sweep front
    level: () => 1, // strength is Opacity, keyed on the effects timeline
  });
}
