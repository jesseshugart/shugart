/*
 * A value that travels toward a target instead of jumping to it (the sweeps' fronts): at most
 * `speed` units a second (0: no limit), settling onto the target over `catchUp` seconds (the
 * nearer it gets, the slower it goes: an ease out; 0 none), and taking `accel` seconds to change
 * speed (an ease in from a standstill; 0 none). Never overshoots. With all three 0 it is the target.
 */
export function createChase(start = 0) {
  let value = start;
  let velocity = 0;
  return {
    get value() { return value; },
    // Sets the value at once (a reset), with no motion.
    set(v) { value = v; velocity = 0; },
    // One step of `dt` seconds toward `target`; returns the new value.
    step(target, dt, { speed = 0, catchUp = 0, accel = 0 } = {}) {
      const distance = target - value;
      if (!(speed > 0) && !(catchUp > 0)) {
        value = target;
        velocity = 0;
        return value;
      }
      if (Math.abs(distance) < 1e-5) {
        value = target;
        velocity = 0;
        return value;
      }
      // The speed wanted now: the distance over the catch-up time (or straight there), capped.
      let wanted = catchUp > 0 ? distance / catchUp : Math.sign(distance) * Infinity;
      if (speed > 0) wanted = Math.max(-speed, Math.min(speed, wanted));
      if (!Number.isFinite(wanted)) {
        value = target;
        velocity = 0;
        return value;
      }
      velocity += (wanted - velocity) * (accel > 0 ? 1 - Math.exp(-dt / accel) : 1);
      let move = velocity * dt;
      if (Math.sign(move) !== Math.sign(distance)) move = 0; // still easing out of the other way
      if (Math.abs(move) > Math.abs(distance)) move = distance;
      value += move;
      return value;
    },
  };
}
