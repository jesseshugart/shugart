/**
 * Sound wave
 * Animates the sine wave in the sound button like a live audio signal: the wave
 * travels, a slower second harmonic drifts against it, and the amplitude swells and
 * relaxes. The ends are pinned to the center line so the shape stays contained.
 * Every period divides the 3.2s cycle, so the loop repeats seamlessly.
 *
 * Under prefers-reduced-motion a single still frame is drawn.
 * No-ops when the wave isn't on the page.
 */

import { gsap } from '../core/setup.js';

const WIDTH = 32; // matches the svg viewBox
const CENTER = 10;
const MAX_AMPLITUDE = 6;
const HARMONIC = 0.08; // share of the finer second wave; higher reads as ripple, 0 is a pure sine
const POINTS = 64;

const CYCLE = 3.2; // seconds; the whole animation repeats on this period
const CYCLES_ACROSS = 1.5; // wavelengths visible across the button
const TRAVEL = 2; // main wave travels two wavelengths per cycle
const DRIFT = 1; // second harmonic drifts one per cycle, against the travel
const SWELL = 1; // amplitude swells once per cycle

function wavePath(time) {
  const phase = (time / CYCLE) * Math.PI * 2;
  const swell = 0.5 + 0.5 * Math.sin(phase * SWELL - Math.PI / 2); // 0 to 1
  const amplitude = MAX_AMPLITUDE * (0.35 + 0.65 * swell);

  let d = '';
  for (let i = 0; i <= POINTS; i++) {
    const u = i / POINTS;
    const envelope = Math.sin(Math.PI * u); // pins both ends to the center line
    const main = Math.sin(u * CYCLES_ACROSS * Math.PI * 2 - phase * TRAVEL);
    const harmonic = Math.sin(u * CYCLES_ACROSS * 2 * Math.PI * 2 + phase * DRIFT);
    const y = CENTER - amplitude * envelope * ((1 - HARMONIC) * main + HARMONIC * harmonic);
    d += `${i === 0 ? 'M' : 'L'}${(u * WIDTH).toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

export function init() {
  const path = document.querySelector('.sound-wave path');
  if (!path) return;

  const mm = gsap.matchMedia();

  mm.add('(prefers-reduced-motion: reduce)', () => {
    path.setAttribute('d', wavePath(CYCLE * 0.5));
  });

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    const tick = () => path.setAttribute('d', wavePath(gsap.ticker.time % CYCLE));

    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  });
}
