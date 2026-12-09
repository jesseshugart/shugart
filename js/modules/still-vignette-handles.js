/**
 * On-screen handles for the dormant still's blur and grain vignette (depth-still.js `vig*`), used
 * by the hero panel and the still's test page: the clear ellipse (solid) and where the effect
 * reaches full strength (dashed); drag the centre dot to move it, the round handle on its side to
 * size and turn it (Shift snaps the turn to 15 degrees), the square handle on its top for its
 * height, and the handle on the dashed ellipse for the edge's softness.
 * createVignetteHandles({ params, set(values), visible() }) returns { layout() } to call each frame.
 */

const NS = 'http://www.w3.org/2000/svg';
const COLOR = '#8f84ff';

export function createVignetteHandles({ params, set, visible }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('data-hero-ignore', '');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:199;pointer-events:none;overflow:visible';
  const grab = 'pointer-events:all;cursor:grab';
  svg.innerHTML = `<ellipse data-p="outer" fill="none" stroke="${COLOR}" stroke-width="1.2" stroke-dasharray="6 5"/>`
    + `<ellipse data-p="inner" fill="none" stroke="#fff" stroke-width="1.4"/>`
    + `<line data-p="axis" stroke="#fff" stroke-width="1" stroke-opacity="0.5"/>`
    + `<circle data-p="centre" r="7" fill="#fff" stroke="#6d5ce7" stroke-width="2" style="${grab}"/>`
    + `<circle data-p="side" r="6" fill="#fff" stroke="#6d5ce7" stroke-width="2" style="${grab}"/>`
    + `<rect data-p="top" width="11" height="11" fill="#fff" stroke="#6d5ce7" stroke-width="2" style="${grab}"/>`
    + `<circle data-p="soft" r="6" fill="${COLOR}" stroke="#fff" stroke-width="1.5" style="${grab}"/>`;
  document.body.appendChild(svg);
  const p = (name) => svg.querySelector(`[data-p="${name}"]`);

  const num = (k) => Number(params[k]) || 0;
  // In css px, y down: the centre, radii, the ellipse's own axes (turned clockwise).
  const geometry = () => {
    const W = innerWidth, H = innerHeight;
    const a = (num('vigAngle') * Math.PI) / 180;
    return {
      W, H, a,
      c: { x: num('vigX') * W, y: num('vigY') * H },
      rx: Math.max(1, num('vigWidth') * H), ry: Math.max(1, num('vigHeight') * H),
      ux: { x: Math.cos(a), y: Math.sin(a) }, uy: { x: -Math.sin(a), y: Math.cos(a) },
      k: 1 + Math.max(0, num('vigSoft')),
    };
  };
  const at = (el, x, y) => {
    if (el.tagName === 'rect') { el.setAttribute('x', x - 5.5); el.setAttribute('y', y - 5.5); } else { el.setAttribute('cx', x); el.setAttribute('cy', y); }
  };

  const layout = () => {
    const show = params.vigOn === true && visible();
    svg.style.display = show ? '' : 'none';
    if (!show) return;
    const { c, rx, ry, ux, uy, a, k } = geometry();
    const deg = (a * 180) / Math.PI;
    [['inner', 1], ['outer', k]].forEach(([name, s]) => {
      const el = p(name);
      el.setAttribute('cx', c.x); el.setAttribute('cy', c.y);
      el.setAttribute('rx', rx * s); el.setAttribute('ry', ry * s);
      el.setAttribute('transform', `rotate(${deg} ${c.x} ${c.y})`);
    });
    const side = { x: c.x + ux.x * rx, y: c.y + ux.y * rx };
    p('axis').setAttribute('x1', c.x); p('axis').setAttribute('y1', c.y);
    p('axis').setAttribute('x2', side.x); p('axis').setAttribute('y2', side.y);
    at(p('centre'), c.x, c.y);
    at(p('side'), side.x, side.y);
    at(p('top'), c.x - uy.x * ry, c.y - uy.y * ry);
    at(p('soft'), c.x + ux.x * rx * k, c.y + ux.y * rx * k);
  };

  const drag = (el, onMove) => el.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    el.setPointerCapture(event.pointerId);
    const start = onMove.start?.(event);
    const move = (e) => onMove(e, start);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
  const r3 = (v) => Math.round(v * 1000) / 1000;

  // The centre: moved from where it was grabbed.
  const centre = (e, s) => {
    set({ vigX: r3((e.clientX - s.dx) / innerWidth), vigY: r3((e.clientY - s.dy) / innerHeight) });
  };
  centre.start = (e) => ({ dx: e.clientX - num('vigX') * innerWidth, dy: e.clientY - num('vigY') * innerHeight });
  drag(p('centre'), centre);
  // The side: its distance is the half width, its direction the turn.
  drag(p('side'), (e) => {
    const { c, H } = geometry();
    const dx = e.clientX - c.x, dy = e.clientY - c.y;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
    set({ vigWidth: r3(Math.max(0.01, Math.hypot(dx, dy) / H)), vigAngle: deg });
  });
  // The top: the half height, measured along the ellipse's own up.
  drag(p('top'), (e) => {
    const { c, uy, H } = geometry();
    const along = -((e.clientX - c.x) * uy.x + (e.clientY - c.y) * uy.y);
    set({ vigHeight: r3(Math.max(0.01, along / H)) });
  });
  // The soft edge: how far past the ellipse, along its side, in multiples of its size.
  drag(p('soft'), (e) => {
    const { c, ux, rx } = geometry();
    const along = (e.clientX - c.x) * ux.x + (e.clientY - c.y) * ux.y;
    set({ vigSoft: r3(Math.max(0, along / rx - 1)) });
  });

  return { layout };
}
