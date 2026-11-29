/**
 * The statement's text animation, used by the field carousel (carousel-statement.js). It was
 * shared with the statement section (statement.js) until that section was removed.
 *
 * A line's characters start ghosted; as its sweep reaches each one it flashes, then settles to the
 * fill colour. Scrolling back unwinds it, with no flash. Colours are --statement-ghost,
 * --statement-flash and --statement-fill on the given element (read once).
 *
 * Behaviour and timing from Arc's "Terminal Text Reveal" (terminal-text-reveal-animation).
 */

import { gsap, SplitText } from '../core/setup.js';

export const FLASH_HOLD = 0.1; // seconds a character keeps the flash colour (Arc: accentHold 100 ms)
export const SETTLE = 0.1;     // seconds to settle into the fill colour (Arc: settleDuration)

// A line rising in from its mask (the hero name's duration and ease).
export const RISE_DURATION = 1.2;
export const RISE_EASE = 'hop2';

export function readColors(el) {
  const style = getComputedStyle(el);
  return {
    ghost: style.getPropertyValue('--statement-ghost').trim(),
    flash: style.getPropertyValue('--statement-flash').trim(),
    fill: style.getPropertyValue('--statement-fill').trim(),
  };
}

// Words first, so a line can only wrap between words on narrow screens. A line's text can sit in
// a `.<prefix>-text` child (the statement's .statement__line-text), so whatever else the line
// holds (the illustration slot) isn't split.
export function splitLine(el, textSelector = '.statement__line-text') {
  return {
    el,
    lit: 0,
    chars: SplitText.create(el.querySelector(textSelector) || el, {
      type: 'words,chars',
      wordsClass: 'statement__word',
      charsClass: 'statement__char',
      aria: 'none', // the heading carries the full text in aria-label
    }).chars,
  };
}

// Lights a line up to `progress` (0 to 1 through its sweep).
export function light(line, progress, colors) {
  const target = Math.min(line.chars.length, Math.floor(progress * line.chars.length + 1e-6));

  // Forward: each newly reached character flashes, then settles.
  for (let i = line.lit; i < target; i++) {
    gsap.fromTo(line.chars[i],
      { color: colors.flash },
      { color: colors.fill, delay: FLASH_HOLD, duration: SETTLE, ease: 'none', overwrite: true });
  }

  // Back: characters behind the sweep go straight back to the ghost.
  for (let i = target; i < line.lit; i++) {
    gsap.killTweensOf(line.chars[i]);
    gsap.set(line.chars[i], { color: colors.ghost });
  }

  line.lit = target;
}
