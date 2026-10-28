/**
 * Preloader logo animations
 * Each export takes the logo <svg> and returns a timeline for the logo entrance.
 * The preloader picks one; see preloader.js.
 */

import { gsap } from '../core/setup.js';

/* halves: the two halves of the logo wipe in from opposite sides. */
export function halvesIntro(logo) {
  const top = logo.querySelector('.preloader__top');
  const bottom = logo.querySelector('.preloader__bottom');

  return gsap
    .timeline({ defaults: { ease: 'hop', duration: 1.2 } })
    .fromTo(top, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }, 0.2)
    .fromTo(bottom, { clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0%)' }, 0.5)
    .fromTo(logo, { scale: 0.9 }, { scale: 1, duration: 1.8, ease: 'power2.out' }, 0.2);
}

/* mark: one bar opens into three stacked bars (like a menu icon). The middle bar splits
   in two and each half shears into the diagonal band of the logo while the outer
   bars round their corners. All coordinates are in the logo's viewBox (287.43 x 272.9). */

const CENTER_X = 143.715;
const CENTER_Y = 136.45;
const BAR_WIDTH = 287.43;
const BAR_HEIGHT = 65.17;
const BAR_RADIUS = 26.74;
const MIDDLE_Y = 103.87; // top of the middle bar when the three bars are stacked

/* Half of the middle bar as a path, as 14 numbers:
   M TL, L TR, L BR, L A, C control1 control2 end, Z.
   WEDGE_START is the plain half-bar; WEDGE_END is the logo's diagonal band. */
const WEDGE_START = [0, 103.87, 143.72, 103.87, 143.72, 169.04, 14.96, 169.04, 5.8, 169.04, 0, 169.04, 0, 169.04];
const WEDGE_END = [0, 65.17, 143.72, 137.67, 143.72, 207.67, 14.96, 144.51, 5.8, 140.02, 0, 130.71, 0, 120.51];

const wedgePath = (p) =>
  `M${p[0]},${p[1]}L${p[2]},${p[3]}L${p[4]},${p[5]}L${p[6]},${p[7]}C${p[8]},${p[9]} ${p[10]},${p[11]} ${p[12]},${p[13]}Z`;

/* Top bar with a rounded top-left corner; the bottom bar is this rotated 180 degrees. */
const barPath = (r) =>
  `M${r},0H${BAR_WIDTH}V${BAR_HEIGHT}H0V${r}C0,${r * 0.4477} ${r * 0.4477},0 ${r},0Z`;

export function markIntro(logo) {
  const all = logo.querySelector('.mark__all');
  const bars = logo.querySelectorAll('.mark__bar');
  const wedges = logo.querySelectorAll('.mark__wedge');

  const bar = { r: 0 };
  const wedge = { t: 0 };

  const renderBars = () => bars.forEach((el) => el.setAttribute('d', barPath(bar.r)));
  const renderWedges = () => {
    const d = wedgePath(WEDGE_START.map((from, i) => from + (WEDGE_END[i] - from) * wedge.t));
    wedges.forEach((el) => el.setAttribute('d', d));
  };

  // Start as a single bar: both outer bars sit on top of the middle bar.
  renderBars();
  renderWedges();
  gsap.set(bars, { y: MIDDLE_Y });
  gsap.set(logo, { autoAlpha: 1 });

  return gsap
    .timeline({ defaults: { ease: 'hop' } })
    .fromTo(all, { scaleX: 0, svgOrigin: `${CENTER_X} ${CENTER_Y}` }, { scaleX: 1, duration: 0.8 }, 0)
    .to(bars, { y: 0, duration: 1 }, 0.7)
    .to(wedge, { t: 1, duration: 1.1, onUpdate: renderWedges }, 1.8)
    .to(bar, { r: BAR_RADIUS, duration: 0.9, onUpdate: renderBars }, 1.9);
}
