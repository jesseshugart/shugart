/**
 * Look picker
 * Chooses the idle drift's next look (a time in the video, in seconds) so the head never
 * settles into a pattern. With only a few poses, "anything but the last one" lets the head
 * bob between two of them (A, B, A, B), so each pick must also pass these rules:
 *
 *  1. It travels a real distance from the current look (`minTravel`).
 *  2. It doesn't come back to the look before that one (no A, B, A).
 *  3. It doesn't zigzag: right after a change of direction, the next move keeps going the
 *     same way instead of reversing again (no up, down, up, down).
 *
 * Looks are either one of the poses (with a few frames of random offset) or a free time
 * anywhere in the allowed range, so there is always enough variety to satisfy the rules.
 * If a rule can't be met, the strictest rules are dropped one at a time, never all at once.
 *
 * Pure: no DOM, no GSAP. `random(min, max)` is injected so it can be tested.
 */

const sign = (n) => (n > 0) - (n < 0);
const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

/* history: recent looks, oldest first.
   options: { poseTimes, low, high, wander, poseBias, minTravel }
     poseTimes  allowed pose times, in seconds
     low, high  the range free looks are drawn from
     wander     seconds of random offset on a pose look
     poseBias   0 to 1, the chance a look is a pose rather than a free time
     minTravel  the smallest move between looks, in seconds */
export function chooseLook(history, options, random = (min, max) => min + Math.random() * (max - min)) {
  const { poseTimes, low, high, wander, poseBias, minTravel } = options;

  const draw = () => {
    if (poseTimes.length && random(0, 1) < poseBias) {
      const index = Math.min(Math.floor(random(0, poseTimes.length)), poseTimes.length - 1);
      return clamp(poseTimes[index] + random(-wander, wander), 0, high);
    }
    return random(low, high);
  };

  const last = history.at(-1);
  const before = history.at(-2);
  const beforeThat = history.at(-3);

  const farFrom = (look, other, gap) => other === undefined || Math.abs(look - other) >= gap;

  // Did the last move reverse the one before it, and would this move reverse it again?
  const zigzags = (look) => {
    if (beforeThat === undefined) return false;
    const reversed = sign(last - before) !== sign(before - beforeThat);
    return reversed && sign(look - last) !== sign(last - before);
  };

  const rules = [
    (look) => farFrom(look, last, minTravel) && farFrom(look, before, minTravel) && !zigzags(look),
    (look) => farFrom(look, last, minTravel) && farFrom(look, before, minTravel),
    (look) => farFrom(look, last, minTravel),
    (look) => farFrom(look, last, minTravel / 2),
  ];

  for (const passes of rules) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const look = draw();
      if (passes(look)) return look;
    }
  }
  return draw();
}
