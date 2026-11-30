# Page transition brief: from the project menu into a case study

For the Claude sessions building `main/root`. This is the plan for option 3: the index stays loaded and a case study's content is swapped in on top of it, so the transition can come out of the project menu itself. Jesse chose the approach on 2026-11-29; the timings below are starting points to tune, not his decisions. Where something is undecided it says so.

## Why this approach

The index is heavy: the preloader, the WebGL programs (1.3 to 2.3 s to compile with no shader cache), the stacked video, the field. A full page load on every trip out and back would replay all of it, and since the index always loads at the top, Back would drop the visitor at the hero instead of the menu. Keeping the index loaded means:

- Back returns to the menu exactly where the visitor left it, with nothing to reload.
- The field's picture of the project, already on screen behind the menu, can become the case study's opening shot.
- Each case study is still a real HTML page, so direct links, search engines, and visitors whose script fails all still work.

## What stays and what changes on a visit

| Part | During a case study |
|---|---|
| Header and nav pill, cursor, scrollbar, Lenis, GSAP setup | Stay; they are the site's shell |
| Hero, statement, carousel, field | Stay in the page, untouched and paused (no drawing); their scroll never moves |
| Case study content | Opened on top in its own scrolling layer; removed on the way back |

## The router (`js/core/router.js`)

Our own, small; no Barba.js (GSAP and Lenis are already set up in one place in `core/setup.js`, and a library would bring its own lifecycle to keep in step with it).

**Which links it takes.** Only same-origin links to a page it knows (`data-page` in the fetched document). Left alone: `mailto:`, `tel:`, external links, `#` links, `target="_blank"`, `download`, links with `data-soon`, and any click with Ctrl, Cmd, Shift, Alt or the middle button. (The old `transition.js` caught every `<a>`; this fixes that.)

**Going to a case study.**
1. Fetch the page (prefetched already: `project-menu:hover` starts the fetch, so the click rarely waits).
2. Parse it and take its `<main data-page>`, its `<title>`, and any stylesheet links the index doesn't have yet (added to the head and waited on before showing).
3. `history.pushState({ route: 'page' }, '', url)` (replaceState when it is the page already showing, so there is no duplicate entry).
4. Play the transition out of the menu (storyboard below), open the layer and pause the index, mount the case study.

**Going back** (Back button, `popstate`, or the logo / a link to the index): play the reverse, unmount the case study, remove the layer, resume the index (it never moved).

**Case study to case study** (a "next project" link): swap one case study for the other with the plain transition (below); the index stays paused under the layer.

**If anything fails** (fetch error, a page with no `data-page`): fall back to `location.href = url`, a normal page load.

**Accessibility.** After a swap: update `document.title`, move focus to the case study's `h1` (`tabindex="-1"`), and announce the page title in a polite live region. Back returns focus to the menu entry that was clicked.

## Keeping the index as it is (built, step 1)

The brief first proposed fixing the index's wrapper in place and disabling its ScrollTriggers. What was built instead never moves the index at all, which is simpler and can't disturb its scroll-driven state (the hero's scroll direction, the glide to the top, the carousel's keyframes):

- The case study opens in a layer of its own over the page (`.page-layer`, `css/page.css`: fixed over the whole window, z-index 40, under the header and cursor, opaque #0b0b0b), which scrolls on its own: its own Lenis on the layer (`createScroller(wrapper, content)` in `core/setup.js`, on the same GSAP ticker and feeding ScrollTrigger the same way, wheel and touch taken from the whole window). The page's own Lenis is stopped meanwhile, so the window's scroll, and every index ScrollTrigger, stays exactly where it was.
- While the layer is open it is ScrollTrigger's default scroller (`ScrollTrigger.defaults({ scroller })`), and the router also passes it to the page's `mount` as `scroller`. Page modules give it to their triggers explicitly, so the same code works loaded directly (where it is the window).
- `useScroller()` (core/setup.js) switches `activeScroller`, which the custom scrollbar follows (`site:scroller` event), so the bar shows the case study's scroll.
- Drawing pauses through `core/site.js` (`site.paused`, `pauseSite(on)`, `site:pause` / `site:resume` on document): `core/hero-visibility.js` counts a paused site as hidden (every hero layer stops), and the field's tick returns while paused.
- The index's content (every child of `.page-wrapper` but the header) is `inert` while the layer is open.

Measured (1600 x 900, Edge): on the project menu with a project hovered, 101 WebGL draw calls a second; with the case study open, 0; back on the menu, 102 again. The window's scroll stayed at 15111 through opening, scrolling the case study 1600 px, a swap to another case study, Back and Forward, and closing; the index's 9 ScrollTriggers stayed 9 (14 with the page's 5, back to 9 on closing).

## The page contract (for every case study)

Each case study is a full HTML page that also works loaded directly:

```html
<main data-page="case-study" data-project="spoek" data-bg="./assets/images/projects/spoek/bg.webp">
  <div class="case-hero"> <img class="case-hero__image" ...> <h1 class="case-hero__title">Spoek</h1> </div>
  ...
</main>
```

- `data-bg` is the same picture as the menu entry's `data-bg`, so the handoff from the field matches exactly.
- Its behaviour is one module, `js/pages/case-study.js` (registered in `PAGES` in core/router.js by its `data-page`), exporting `mount(main, { scroller })` which returns `unmount()`. `unmount` kills its ScrollTriggers, reverts its SplitText, kills its tweens and removes its listeners (`gsap.context()` makes this one call: `ctx.revert()`). The CLAUDE.md conventions already ask for this clean-up.
- A direct load runs the same `mount` from the page's own entry (`js/case-entry.js`: setup, the shell modules, the router, then `mount`), with the plain opening transition instead of the field handoff. No preloader on case studies.
- A link from a directly loaded case study to the index is a normal page load (the index is too heavy to swap in); the preloader plays as on any first visit.

## Storyboard: menu to case study

Starting values to tune. The shared tokens are the motion tokens in CLAUDE.md.

| Time (s) | What happens | Built? |
|---|---|---|
| 0 | Click. The hover card closes (its existing close: image clip 0.75 s `power3.out`, card fades). The other titles fold back (the menu's existing fold, at double speed). | Yes, both exist |
| 0 | The field pins the project's picture (`field.pinImage(bg)`) so nothing the pointer does can change it. | Yes |
| 0.1 to 0.9 | The glyphs resolve into the picture itself: `glyphEffect` 1 to 0 (0.8 s, `settle`). The field's picture now covers the screen as a plain image. | The setting exists; the tween is new |
| 0.3 to 1.3 | The clicked title moves to the case study's title place (GSAP Flip from the menu entry to `.case-hero__title`, 1 s `hop`), while the case study's header image sits invisible under the field, at the same cover fit. | New |
| 0.9 | Handoff: the header image is shown and the field is paused; the two are the same picture, so nothing changes on screen. | New |
| 0.9 to 1.6 | The header settles into its own layout (its final size and crop, a scale or clip-path move), and the case study's text rises in from its masks (the site's text reveal). | New; depends on the case study header design |

Under reduced motion: a 0.4 s crossfade from the menu to the case study, no Flip, no glyph resolve.

## Storyboard: back to the menu

The same steps in reverse, about the same length: the header returns to full screen cover, the field resumes under it with the picture pinned and the header image is hidden, `glyphEffect` 0 to 1 redraws it as glyphs, the title flies back to its menu entry, the titles unfold (the existing unfold), and the entry that was visited is lit (`is-active`) with its card open while the pointer is still over it. Then the picture is unpinned.

## Plain transition

For case study to case study, a direct load, and anything without a field to hand over: the old block wipe, rebuilt as `modules/page-transition.js` with its timings (close: blocks scale across 0.9 s `hop2`; open: 1 s `power4.in`, content fading in from 0.4 s). Old source `portfolio_old/js/transition.js`; `transition-2.js` is an older copy.

## Build order

One step at a time, each leaving the site working.

1. **Done (2026-11-29): the router and the paused index, with no animation.** A test case study page with the contract above. Click goes in, Back comes out to the same scroll on the menu, triggers and drawing pause and resume, direct load works, every excluded link behaves normally. Measure: no draw calls from the index while the case study is up. Test page: `case-study-test.html` (not a real project; a menu entry pointed at it opens it over the index).
2. **Case study shell:** `case-entry.js`, `pages/case-study.js` with `mount` / `unmount`, the header markup. Needs Jesse's case study header design.
3. **Built, first pass (2026-11-29): the handoff.** `modules/menu-transition.js` (TIMING at its top), registered with the router's `setTransition()` by field-scene.js. Ends on a placeholder header (the picture covering the screen, the title lower left, in the menu's typeface) until the case study header is designed. Then the reverse.
4. **Plain transition** (the block wipe) for direct loads and case study to case study.
5. **Prefetch on hover**, focus and the live region, reduced motion.
6. **The first real case study** (Ohio, the most complete in the old build, or Spoek).

## Open decisions (Jesse's)

- **The case study header design.** The handoff's last beat depends on it: does the picture stay full screen, shrink to a banner, or move to one side? Is it the background picture (`data-bg`, recommended, since the field already shows it full screen) or the hover card's image (`data-img`)?
- **Where Back lands:** the menu with the visited project lit (proposed), or the menu with nothing selected.
- **Next project** at the end of a case study: a link with the plain wipe (proposed), or a transition of its own.
- **Projects without pages yet:** OHID, Arc and AC Lens are `data-soon` (Coming soon, no link); Ohio, Spoek, xStreamSoft and Nationwide link to page names that don't exist in the new build yet. Until a page exists, should its entry be Coming soon too (proposed), or load the old build's page?
