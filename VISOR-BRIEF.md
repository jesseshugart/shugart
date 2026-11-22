# Visor brief: the hero's visor display and light

As of 2026-11-21. Replaces `VISOR-CONTEXT-RECAP.md` (a planning thread's recap); everything still relevant from it is here.

Read with `CLAUDE.md` (Background video and Hero video glitch rows) and `LANDING-PAGE-BRIEF.md`.

## The concept

The hero video plays in black and white; color exists only where the visor's light reaches. She idles on her own and never acknowledges the visitor. The visor is the only channel to her: the visitor sends displays through the glass, and she reacts to them.

## Decisions (Jesse)

- **Black and white from a color source.** The source video is color; the page shows it in black and white, and effects bring color back.
- **The visor is her display.** Information, data, patterns, numbers and imagery are projected across the glass.
- **Ambient light on her face.** The face and eyes under and behind the visor show diffused light and highlights from the display, so it feels real.
- **The cursor is a light on her face.** Jesse's own effect: a depth map infers shadow, and the light following the cursor changes the light's direction, so shadows move across every surface the depth map defines. It works in a code demo; it comes into the project through Arc when we reach that step.
- **She never follows the cursor with her gaze.** Gaze following felt robotic because not every angle exists in the footage. She keeps idling through the behavioral matrix (the poses and the idle drift).
- **Displays are what she reacts to.** Sending a display through the visor triggers a reaction from the matrix.
- **Triggers, for now:** the cursor intersecting, hovering and clicking the glass. More may come later.
- **Display content comes from Jesse's designs.** Each is built first as a general WebGL effect in the hero's WebGL pipeline, tuned in the hero panel, then mapped onto the visor. (Building them in CircuitFace was considered; the hero is preferred because its WebGL and tuning UI already exist.)
- **The cursor will drive other effects,** applied one at a time when Jesse has a definite visual direction for each. Not planned here.
- **Nothing is deleted.** Anything that has to be off gets a checkbox or toggle.
- **The menu moment is deferred.** See Later.

## Look and behavior (proposals Jesse agreed to)

**Visor realism**
- Return the footage's original color where the visor light would fall. The warm light already on her face does most of the relighting.
- The display is emitted light added on top of the picture, never painted over it.
- The footage's own glass reflections stay on top of the display.
- Slight color fringing at the edges, a faint pixel grid, soft bloom, and a fade where the glass turns away.
- A boot flicker when the display wakes and a slower decay when it sleeps.

**Face response**
- A heavily blurred copy of the display falls on the skin, limited by the skin matte and scaled by the footage's own brightness.
- The spill follows the display's average brightness, so her face flickers with the data.
- A small reflection of the display in her eye, on a tracked point.
- The cursor light stays steady, like a lamp; the visor display is the busy, flickering element.

**Her reactions**
- Pick the reaction segment first, then place the display burst where that segment's gaze lands, starting a beat before her head moves.
- Delay reactions slightly; she sometimes ignores a stimulus, and stops reacting to one that repeats.
- A stimulus column in the matrix: for each display type, which segments she may move to, and how likely.

## How it fits the code

What exists: `hero-video.js` scrubs the playhead (never plays) on an all-keyframe encode and exposes `setGazeTarget(seconds, relaxed)`. `hero-gaze.js` holds the poses and the idle drift (`look-picker.js` keeps looks from bobbing), and its `steer()` currently lets the cursor win over idle. `hero-glitch.js` draws the video through WebGL 2 (WebGL 1 fallback) in stages: Frames, Shape, Feedback, Color, Lens, then the grain overlay from `hero-noise.js`. Every effect has `<name>On`, a `<name>Drive`, and pose No-glitch lists. The glitch field and bitmap layers are separate canvases above that canvas.

Build notes:
1. **Cursor gaze toggle.** A new switch in `hero-gaze.js` (like `hoverTriggerOn`), off by default; the follow code stays. With it off, the two left poses (8:20, 8:24) are past `idleMax` (5:27), so only reactions or the hover trigger reach them.
2. **Displays steer through `setGazeTarget()`,** as the idle drift does, with their own toggle. Each pose's stored screen position tells a burst where she is about to look.
3. **Visor stage in `hero-glitch.js`,** after Shape, so the matte is read at the same displaced position as the picture: black and white, color reveal, display, face spill. Each part has an On switch and a drive. The Lens comes later in the chain, so it would blur the display; that is a choice to make when we see it.
4. **One stacked scrub file** (color plus mattes in one frame), so mattes can't drift from the picture, the Shape effects bend them along with it, and the frame history (time split, interlace) carries them automatically. Proposal: pack the three mattes into one pane's red, green and blue, so the file is two panes, not four (half the decode work on a video sought every frame). H.264 color compression bleeds channels slightly; soft mattes will tolerate it, the visor edge needs a test.
5. **The visor's position** comes from the corner-pin track: a per-frame quad, mapped in the shader with a homography. The same quad hit-tests the cursor for the triggers.
6. **Face spill reuses the lens approach:** sample the display at a high mip level for a cheap heavy blur.
7. **Grade.** The new color master is ungraded on a light backdrop, so the dark grade moves into the shader (Levels-style controls). Visitors without WebGL must not see a bright, flat color picture; see Open decisions.
8. **Layers above.** The glitch field and bitmap layers would cover the display and face light; switch them off on the hero or move them under when the visor arrives.
9. **Safety.** Boot flicker and face flicker stay under 3 flashes a second (WCAG 2.3.1). Reduced motion shows a clean still frame. (`RESPECT_REDUCED_MOTION` in `core/setup.js` is still `false` for testing.)

## Build order (proposed)

1. **Cursor gaze toggle.** Small, and it sets the behavior everything else assumes.
2. **Display effects, unmapped.** From Jesse's designs, each as a general WebGL effect in the hero pipeline (full frame or in a test rectangle), with its own panel group. One at a time.
3. **Assets.** After Effects passes (below), then the stacked file; the grade rebuilt in the shader; the fallback.
4. **Visor stage.** Black and white with the color reveal; then the display mapped to the tracked glass, with reflections on top, fringe, grid, bloom, edge fade, boot and decay.
5. **Triggers.** Hover, intersect and click on the tracked glass.
6. **Face spill and eye reflection.**
7. **Reactions.** The stimulus column and the reaction rules.
8. **Cursor light.** Jesse's depth-map effect, through Arc.
9. **Menu moment.** Later.

## Asset plan

Rendered in After Effects, then assembled into one stacked scrub file. Assumes the clip stays at 312 frames.

**Every render:** comp 30 fps, 312 frames (0:00:10:12), 2400 x 1080, the same framing as the live video. ProRes 422, one file per pass, all the same size and length. Mattes white on black, soft natural edges.

1. **Color master.** The upscaled footage in full color: no black and white, no dark grade, on the gradient backdrop.
2. **Subject matte.** White where she is (helmet, face, neck, collar). Duplicate the comp, turn off the backdrop, render the alpha white on black.
3. **Visor matte.** White on the glass only, all 312 frames, including where the glass covers her face. Start from `visor-mask.mov`, check it holds through the head turn, soften the edge 2 to 4 px.
4. **Skin light matte.** Skin the visor's light could reach: brow, eye area, nose, cheek; not the helmet, lips or neck. Feather 40 px or more, brightest nearest the glass.
5. **Visor track.** Four corner points of the glass on every frame, from Mocha AE's planar tracker as corner pin data, pasted into a text file. The pass most likely to need a second try, since her head turns so far.
6. **Eye track.** One point per visible pupil (point tracker), pasted into a text file, with the frame ranges where an eye is hidden.
7. **Hand-off.** Four renders and two text files; Claude assembles the stacked file (all keyframes) and returns it to place.

A depth map of her face may also be needed for the cursor light; see Open decisions.

## Live video facts

`assets/video/Futuristic-Gaze-1600-scrub.mp4`: 1600 x 720, 312 frames (all unique, evenly spaced), stamped 29.97 fps (30000/1001, the `FPS` constant in `hero-video.js`), 10.41 s, H.264 High with every frame a keyframe, 4.1 MB. Black and white with the dark grade baked in.

- The upscaled source is 30 fps, so the comp stays at 30. The live file holds the same 312 frames stamped at 29.97; the stamp drifts about a third of a frame by the end, which is harmless.
- **Motion hiccups** (a step about half or one and a half times its neighbors): frame 79 (2.6 s, oversized), 93 (3.1 s, undersized), 157 to 159 (5.2 s, short, normal, short: a visible stutter where the two generated segments join), 245 (8.2 s, oversized), 287 (9.6 s, undersized). If they're in the upscaled clip too, frame blending or a small retime fixes them before the passes are rendered.
- **Steppy idle:** idle moves slower than real time, so frames are held longer. Interpolating to 60 fps would smooth it but doubles the frames, the file and every pose timecode, and changes the feel of frame stepping. Recommendation: stay at 312 and fix the hiccups first.

## Later

**Menu moment** (deferred; to discuss). Ideas so far: opening the menu rewinds her to frame 1 gazing up and the visor lights as a backlight for the expanded menu; the visor's brightness follows rewind progress and peaks as she lands; the rest of the frame dims; one shared light value drives the visor glow, the face spill and a glow behind the menu; a ghosted, mirrored menu in the glass, changing as items are hovered; the display fades on close as she drifts back to idle. Two things to settle then: the nav toggle doesn't open a menu yet, and the rewind's length varies while the pill's opening is a fixed 1.4 s.

## Open decisions

- **Fallback without WebGL:** rebuild the grade with a CSS filter approximation, or keep the current black and white scrub file as the fallback source.
- **Tether:** keep it in the shot or remove it.
- **Hiccup frames:** whether they appear in the upscaled clip.
- **Frame rate at export:** stamp the new file at 29.97, or leave it at 30 and change `FPS`.
- **Glitch and the visor:** whether the glitch effects distort the display or leave it clean (the pose No-glitch lists could also cover it).
- **Lens over the visor:** blur the display or not.
- **Matte packing:** two panes (mattes in RGB) or separate panes, after a test.
- **Depth map for the cursor light:** what Jesse's effect needs as input, and whether it's a new After Effects pass.
- **Cursor while gaze is off:** which cursor-driven effects stay (the glitch cursor drive, the cursor tear band), decided effect by effect.

## After Effects notes

**Matching the two generated segments** (matters less now that the footage shows in black and white). The reference frame measured about 1% darker and slightly cooler: Levels (Individual Controls), Red Gamma 0.97, Green Gamma 0.98, on the footage layer split at the cut, not an adjustment layer above the backdrop. The neck fabric differs most (segment 1 crisper, about 50% more fine detail contrast, highlights near 95 against 77): duplicate the segment 1 layer, mask the fabric with a 30 px feather, track the mask, Gaussian Blur from 2 (expect 1 to 4), Levels Gamma 0.95 if still brighter. Shift+F5 snapshots and F5 flips to compare across the cut.

**Gradient backdrop** (chosen light, so the WebGL filters have something to work with). Effect > Generate > Gradient Ramp on a solid (Tritone only remaps existing brightness, so it does nothing on a flat solid). Mid tones only (about 35% to 65%), lighter toward the front left where her warm light comes from, static. Ramp Scatter 50 to 100 against banding (4-Color Gradient calls it Jitter). No baked grain; the site adds its own. For more colors: 4-Color Gradient, or Gradient Ramp then Tritone.

**Tether mask** (a stroked path suits it better than a filled mask, Roto Brush or a key). Deselect all, Pen tool with Fill None and Stroke white; click 3 to 5 points along the cable's center; Stroke Width slightly wider than the cable, Round caps, Taper if it narrows; keyframe the path every 8 to 10 frames; extend the last point past the frame edge; Fast Box Blur 1 to 2 px. To keep the tether, add the line to the subject matte; to remove it, leave it out and check the join at the helmet.
