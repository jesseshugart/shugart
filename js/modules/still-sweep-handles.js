/**
 * On-screen handles for the dormant still's ASCII sweeps (depth-still.js `ascii<n>Sweep*`), used by
 * the hero panel and the still's test page: per layer whose sweep is on, an arrow from a numbered
 * dot (layer 1 at a quarter of the window across, 2 at half, 3 at three quarters) whose tip turns
 * the sweep's direction (Shift snaps to 15 degrees), and, in position mode, the front itself as a
 * dashed line across the window, dragged along the arrow to set the position.
 * createSweepHandles({ params, set(values), visible(layer) }) returns { layout() } to call each frame.
 */

const NS = 'http://www.w3.org/2000/svg';
const LAYERS = 3;
const ARM = 90; // the arrow's length, css px
const COLOR = '#8f84ff';

export function createSweepHandles({ params, set, visible }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('data-hero-ignore', '');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:199;pointer-events:none;overflow:visible';
  document.body.appendChild(svg);
  const grab = 'pointer-events:all;cursor:grab';
  const parts = [];
  for (let i = 1; i <= LAYERS; i++) {
    const g = document.createElementNS(NS, 'g');
    g.innerHTML = `<line data-p="hit" stroke="transparent" stroke-width="16" style="pointer-events:stroke;cursor:move"/>`
      + `<line data-p="front" stroke="${COLOR}" stroke-width="1.4" stroke-dasharray="6 5"/>`
      + `<circle data-p="grip" r="6" fill="${COLOR}" stroke="#fff" stroke-width="1.5" style="${grab}"/>`
      + `<line data-p="arm" stroke="#fff" stroke-width="1.6"/>`
      + `<polygon data-p="head" fill="#fff"/>`
      + `<circle data-p="base" r="9" fill="rgba(20,20,30,0.75)" stroke="#fff" stroke-width="1.5"/>`
      + `<text data-p="label" fill="#fff" font-size="11" font-family="sans-serif" text-anchor="middle" dominant-baseline="central">${i}</text>`
      + `<circle data-p="tip" r="7" fill="#fff" stroke="#6d5ce7" stroke-width="2" style="${grab}"/>`;
    svg.appendChild(g);
    const p = (name) => g.querySelector(`[data-p="${name}"]`);
    parts.push({ g, p });
  }

  const num = (k) => Number(params[k]) || 0;
  // The sweep's geometry in css px with y up, as depth-still.js computes it in device px.
  const geometry = (i) => {
    const pre = `ascii${i}`;
    const W = innerWidth, H = innerHeight;
    const ang = (num(`${pre}SweepAngle`) * Math.PI) / 180;
    const d = { x: Math.sin(ang), y: Math.cos(ang) };
    const ps = [0, W * d.x, H * d.y, W * d.x + H * d.y];
    const margin = (num(`${pre}SweepSoft`) + num(`${pre}SweepRagged`) * 1.3 + num(`${pre}SweepBand`)) * H + 2;
    const lo = Math.min(...ps) - margin, span = Math.max(...ps) - Math.min(...ps) + 2 * margin;
    const anchor = { x: W * (i / (LAYERS + 1)), y: H * 0.5 }; // screen, y down
    return { pre, W, H, d, lo, span, anchor };
  };
  const toUp = (x, y) => ({ x, y: innerHeight - y });

  const layout = () => {
    parts.forEach(({ g, p }, n) => {
      const i = n + 1;
      const mode = params[`ascii${i}SweepMode`];
      const show = params[`ascii${i}On`] === true && mode && mode !== 'off' && visible(i);
      g.style.display = show ? '' : 'none';
      if (!show) return;
      const { pre, W, H, d, lo, span, anchor } = geometry(i);
      // The arrow (screen: y down, so its up is -d.y).
      const tx = anchor.x + d.x * ARM, ty = anchor.y - d.y * ARM;
      p('arm').setAttribute('x1', anchor.x); p('arm').setAttribute('y1', anchor.y);
      p('arm').setAttribute('x2', tx); p('arm').setAttribute('y2', ty);
      const bx = tx - d.x * 14, by = ty + d.y * 14, nx = d.y * 6, ny = d.x * 6;
      p('head').setAttribute('points', `${tx},${ty} ${bx + nx},${by + ny} ${bx - nx},${by - ny}`);
      p('tip').setAttribute('cx', tx); p('tip').setAttribute('cy', ty);
      ['base', 'label'].forEach((k) => {
        p(k).setAttribute(k === 'base' ? 'cx' : 'x', anchor.x);
        p(k).setAttribute(k === 'base' ? 'cy' : 'y', anchor.y);
      });
      // The front, in position mode: the line where dot(point, d) = front, through the foot of the anchor.
      const front = mode === 'position';
      ['front', 'hit', 'grip'].forEach((k) => { p(k).style.display = front ? '' : 'none'; });
      if (!front) return;
      const f = lo + span * Math.min(1, Math.max(0, num(`${pre}SweepPos`)));
      const a = toUp(anchor.x, anchor.y);
      const off = a.x * d.x + a.y * d.y - f;
      const foot = { x: a.x - d.x * off, y: a.y - d.y * off };
      const L = Math.hypot(W, H);
      const x1 = foot.x + d.y * L, y1 = H - (foot.y - d.x * L);
      const x2 = foot.x - d.y * L, y2 = H - (foot.y + d.x * L);
      ['front', 'hit'].forEach((k) => {
        p(k).setAttribute('x1', x1); p(k).setAttribute('y1', y1);
        p(k).setAttribute('x2', x2); p(k).setAttribute('y2', y2);
      });
      p('grip').setAttribute('cx', foot.x); p('grip').setAttribute('cy', H - foot.y);
    });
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
  parts.forEach(({ p }, n) => {
    const i = n + 1;
    // The tip: the direction from the layer's dot to the pointer.
    drag(p('tip'), (e) => {
      const { pre, anchor } = geometry(i);
      let deg = (Math.atan2(e.clientX - anchor.x, anchor.y - e.clientY) * 180) / Math.PI;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      set({ [`${pre}SweepAngle`]: deg });
    });
    // The front: moved along the direction, from where it was grabbed.
    const frontDrag = (e, start) => {
      const { pre, d, span } = geometry(i);
      const u = toUp(e.clientX, e.clientY);
      const moved = (u.x - start.u.x) * d.x + (u.y - start.u.y) * d.y;
      const pos = Math.min(1, Math.max(0, start.pos + moved / span));
      set({ [`${pre}SweepPos`]: Math.round(pos * 1000) / 1000 });
    };
    frontDrag.start = (e) => ({ u: toUp(e.clientX, e.clientY), pos: num(`ascii${i}SweepPos`) });
    drag(p('hit'), frontDrag);
    drag(p('grip'), frontDrag);
  });

  return { layout };
}
