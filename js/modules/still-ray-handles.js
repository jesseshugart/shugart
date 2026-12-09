/**
 * On-screen handles for the dormant still's god rays (depth-still.js `ray*`), used by the hero
 * panel and the still's test page: the beam's start (filled dot; drag to move it), the direction
 * (round handle on the centre line; drag to turn it, Shift snaps to 15 degrees), the beam's edge
 * (square handle; drag for its width) and the reach (hollow dot at the end; drag along the line).
 * Lines show the centre and the beam's edges. A handle past the window's edge is drawn just inside it,
 * dimmed, and drags from its real place.
 * createRayHandles({ params, set(values), visible() }) returns { layout() } to call each frame.
 */

const NS = 'http://www.w3.org/2000/svg';
const COLOR = '#ffd98a';
const INSET = 14;

export function createRayHandles({ params, set, visible }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('data-hero-ignore', '');
  svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:199;pointer-events:none;overflow:visible';
  const grab = 'pointer-events:all;cursor:grab';
  svg.innerHTML = `<line data-p="edgeA" stroke="${COLOR}" stroke-width="1" stroke-dasharray="5 5" stroke-opacity="0.7"/>`
    + `<line data-p="edgeB" stroke="${COLOR}" stroke-width="1" stroke-dasharray="5 5" stroke-opacity="0.7"/>`
    + `<line data-p="axis" stroke="${COLOR}" stroke-width="1.4"/>`
    + `<circle data-p="end" r="7" fill="none" stroke="${COLOR}" stroke-width="2" style="${grab}"/>`
    + `<rect data-p="spread" width="11" height="11" fill="#fff" stroke="#b8860b" stroke-width="2" style="${grab}"/>`
    + `<circle data-p="aim" r="6" fill="#fff" stroke="#b8860b" stroke-width="2" style="${grab}"/>`
    + `<circle data-p="source" r="8" fill="${COLOR}" stroke="#fff" stroke-width="2" style="${grab}"/>`;
  document.body.appendChild(svg);
  const p = (name) => svg.querySelector(`[data-p="${name}"]`);

  const num = (k) => Number(params[k]) || 0;
  // In css px, y down.
  const geometry = () => {
    const W = innerWidth, H = innerHeight;
    const a = (num('rayAngle') * Math.PI) / 180;
    const hw = Math.max(0.01, num('rayWidth')) * H; // half width, css px
    const fan = (Math.min(80, Math.max(0, num('rayFan'))) * Math.PI) / 180;
    const s = { x: num('rayX') * W, y: num('rayY') * H };
    const R = 0.3 * H; // the aim and width handles' distance along the beam
    return { W, H, a, hw, fan, s, R, L: Math.max(0.05, num('rayLength')) * H };
  };
  const along = (s, ang, d) => ({ x: s.x + Math.cos(ang) * d, y: s.y + Math.sin(ang) * d });
  const inside = (pt) => ({
    x: Math.min(innerWidth - INSET, Math.max(INSET, pt.x)),
    y: Math.min(innerHeight - INSET, Math.max(INSET, pt.y)),
  });
  const place = (el, pt) => {
    const q = inside(pt);
    el.style.opacity = q.x !== pt.x || q.y !== pt.y ? '0.5' : '1';
    if (el.tagName === 'rect') { el.setAttribute('x', q.x - 5.5); el.setAttribute('y', q.y - 5.5); } else { el.setAttribute('cx', q.x); el.setAttribute('cy', q.y); }
    return q;
  };
  const line = (el, a, b) => {
    el.setAttribute('x1', a.x); el.setAttribute('y1', a.y);
    el.setAttribute('x2', b.x); el.setAttribute('y2', b.y);
  };

  const layout = () => {
    const show = params.rayOn === true && visible();
    svg.style.display = show ? '' : 'none';
    if (!show) return;
    const { a, hw, fan, s, R, L } = geometry();
    const end = along(s, a, L);
    line(p('axis'), s, end);
    // The edges: from either side of the start, widening with the fan.
    const side = (k, d) => along(along(s, a, d), a + Math.PI / 2, k * (hw + d * Math.tan(fan)));
    line(p('edgeA'), side(-1, 0), side(-1, L));
    line(p('edgeB'), side(1, 0), side(1, L));
    place(p('source'), s);
    place(p('aim'), along(s, a, R));
    place(p('spread'), side(1, R));
    place(p('end'), end);
  };

  const drag = (el, onMove) => el.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    el.setPointerCapture(event.pointerId);
    // Grabbed where it is drawn (perhaps clamped inside the window): drag from its real place.
    const shown = { x: Number(el.getAttribute('cx') ?? Number(el.getAttribute('x')) + 5.5), y: Number(el.getAttribute('cy') ?? Number(el.getAttribute('y')) + 5.5) };
    const start = { offset: { x: event.clientX - shown.x, y: event.clientY - shown.y }, real: onMove.real?.() };
    const move = (e) => {
      const pt = { x: e.clientX - start.offset.x, y: e.clientY - start.offset.y };
      if (start.real) { pt.x += start.real.x - shown.x; pt.y += start.real.y - shown.y; }
      onMove(pt, e);
    };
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
  const angleTo = (s, pt) => (Math.atan2(pt.y - s.y, pt.x - s.x) * 180) / Math.PI;

  const source = (pt) => set({ rayX: r3(pt.x / innerWidth), rayY: r3(pt.y / innerHeight) });
  source.real = () => geometry().s;
  drag(p('source'), source);

  const aim = (pt, e) => {
    const { s } = geometry();
    let deg = angleTo(s, pt);
    deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg * 10) / 10;
    set({ rayAngle: deg });
  };
  aim.real = () => { const g = geometry(); return along(g.s, g.a, g.R); };
  drag(p('aim'), aim);

  // The edge: its distance from the centre line, less the fan's widening there, is the half width.
  const spread = (pt) => {
    const { s, a, H, R, fan } = geometry();
    const across = Math.abs(-(pt.x - s.x) * Math.sin(a) + (pt.y - s.y) * Math.cos(a));
    set({ rayWidth: r3(Math.max(0.01, (across - R * Math.tan(fan)) / H)) });
  };
  spread.real = () => { const g = geometry(); return along(along(g.s, g.a, g.R), g.a + Math.PI / 2, g.hw + g.R * Math.tan(g.fan)); };
  drag(p('spread'), spread);

  const end = (pt) => {
    const { s, a, H } = geometry();
    const d = (pt.x - s.x) * Math.cos(a) + (pt.y - s.y) * Math.sin(a);
    set({ rayLength: r3(Math.max(0.05, d / H)) });
  };
  end.real = () => { const g = geometry(); return along(g.s, g.a, g.L); };
  drag(p('end'), end);

  return { layout };
}
