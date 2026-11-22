# Visor brief: the hero's visor display and light

As of 2026-11-22 (first assets delivered; see Assets delivered). Replaces `VISOR-CONTEXT-RECAP.md` (a planning thread's recap); everything still relevant from it is here.

Read with `CLAUDE.md` (Background video and Hero video glitch rows) and `LANDING-PAGE-BRIEF.md`.

## The concept

The hero video plays in black and white; color exists only where the visor's light reaches. She idles on her own and never acknowledges the visitor. The visor is the only channel to her: the visitor sends displays through the glass, and she reacts to them.

## Decisions (Jesse)

- **Black and white from a color source.** The source video is color; the page shows it in black and white, and effects bring color back.
- **The visor is her display.** Information, data, patterns, numbers and imagery are projected across the glass.
- **Ambient light on her face.** The face and eyes under and behind the visor show diffused light and highlights from the display, so it feels real.
- **The face light is built in the shader,** derived from the visor matte: cast downward from the glass, blurred, limited to the subject matte, and scaled by the footage's brightness, with controls for direction, reach, softness and strength. No skin light matte; a skin gate matte is added later only if light lands where it shouldn't.
- **Noise and grain are part of the look,** generated live (never baked into the video), including to break up the falloff of the face light.
- **The tether stays in the shot,** and is part of the subject matte.
- **The live video and its code stay in place.** The stacked file is added beside it, not in its place.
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
4. **One stacked scrub file** (color plus mattes in one frame), so mattes can't drift from the picture, the Shape effects bend them along with it, and the frame history (time split, interlace) carries them automatically. Built and tested: two panes, color on top, mattes below in red (subject) and green (visor), blue spare. Compression error is small (see Assets delivered); 4:2:0 subsampling softens the visor edge slightly.
5. **The visor's position** comes from `visor-track.json`: a per-frame quad, mapped in the shader with a homography. The same quad hit-tests the cursor for the triggers. The track is approximate (four points on the matte's outline marking its extent, not fixed points on the glass), so a display mapped through it may slide on the glass during the head turn; where that shows, the visor matte (exact per frame) can clip the display, and the quad only orients it.
6. **Face light from the visor matte:** sample the matte (and the display) at a high mip level for a cheap heavy blur, as the lens does, offset downward along a direction, multiplied by the subject matte and the footage's brightness. Controls: direction, reach, softness, strength. Live noise breaks up the falloff.
7. **Grade.** The new color master is ungraded on a light backdrop, so the dark grade moves into the shader (Levels-style controls). Visitors without WebGL must not see a bright, flat color picture; see Open decisions.
8. **Layers above.** The glitch field and bitmap layers would cover the display and face light; switch them off on the hero or move them under when the visor arrives.
9. **Safety.** Boot flicker and face flicker stay under 3 flashes a second (WCAG 2.3.1). Reduced motion shows a clean still frame. (`RESPECT_REDUCED_MOTION` in `core/setup.js` is still `false` for testing.)

## Build order (proposed)

1. **Cursor gaze toggle.** Done: `cursorGazeOn` in `hero-gaze.js`, off by default (panel: Idle drift > Looks, "Cursor gaze").
2. **Display effects, unmapped.** From Jesse's designs, each as a general WebGL effect in the hero pipeline (full frame or in a test rectangle), with its own panel group. One at a time.
3. **Assets.** After Effects passes and the stacked file are done (first version); still to do: the grade rebuilt in the shader, the fallback, and a check of pose timecodes against the 310-frame clip.
4. **Visor stage.** Black and white with the color reveal; then the display mapped to the tracked glass, with reflections on top, fringe, grid, bloom, edge fade, boot and decay. **First part built** (`hero-glitch.js`, panel section "Visor"): `stackOn` plays the stacked file through the canvas (the live file plays whenever the canvas can't grade it: WebGL off or lost); the shader reads the color pane for the picture and the matte pane for the mattes, after Frames and Shape; a Levels grade (`gradeBlack`, `gradeWhite`, `gradeGamma`, `gradeOut`, fitted to the live file within about 2 of 255 on her) and `backdrop` (outside the subject matte) make the black and white; `revealOn` returns color through the visor matte. The glass is now a layer of its own (`revealMode` 'layer', the default): the footage's color untouched by the grade, with its own `glassExposure` (-1 stop by default), `glassContrast`, `revealSaturation`, `glassBlend` (normal, screen, add, lighten, overlay, soft light, multiply, color) and `revealAmount` as opacity; `glassEffects` lists which main-pass glitches reach it (time split, interlace, tear, rgb; the glass is sampled again without the others, so it can stay intact while her face glitches); `glassAboveDarken` draws it through the inverse of the page's darken overlay (read from `.overlay.intro-video`'s computed style), so it shows at full strength above it. The first two methods are kept as `revealMode` 'natural' (the footage's hue at the graded brightness) and 'levels' (Levels per channel, which overdrove the color: its gamma multiplies the differences between channels). `visorView` shows the color master, either matte, or the mattes over the picture. The bitmap layer reads only the color pane. Next: the display on the glass.
5. **Triggers.** Hover, intersect and click on the tracked glass.
6. **Face spill and eye reflection.**
7. **Reactions.** The stimulus column and the reaction rules.
8. **Cursor light.** Jesse's depth-map effect, through Arc.
9. **Menu moment.** Later.

## Assets delivered

In `assets/video/gaze-final/`. Only the two JSON files and the MP4 are for the site; the ProRes `.mov` passes (`color-master.mov` and `color-master-old.mov` are about 200 MB each) must never be committed.

- **`gaze-stack-1600.mp4`:** the stacked scrub file. 1600 x 1440: top pane (0, 0, 1600 x 720) the color master, full color, ungraded, on the light gradient backdrop; bottom pane (0, 720, 1600 x 720) the mattes, red = subject (tether included), green = visor, blue empty. 310 frames, every frame a keyframe, H.264 High, yuv420p, CRF 18, no audio, stamped 30000/1001 to match `FPS` in `hero-video.js` (source frames are 30 fps). 22.7 MB, against 4.1 MB for the live file: worth a size pass before launch.
- **`gaze-stack.json`:** the layout above, plus measurements after compression: mean error 0.87 of 255 (subject) and 0.46 (visor), 15.3 at the visor's edge; pixels on the wrong side of the edge 0.064% (subject) and 0.008% (visor).
- **`visor-track.json`:** four corners per frame (top left, top right, bottom right, bottom left), 310 frames, in 2400 x 1080 pixels, origin top left (divide x by 2400 and y by 1080 for a pane's 0 to 1 coordinates). Derived from the visor matte's outline, smoothed (median of 5 frames, then mean of 5), because Mocha's planar track failed on the glass. Approximate; see How it fits the code, note 5.
- **Source passes:** `color-master.mov`, `subject-matte.mov`, `visor-matte.mov` (ProRes, 2400 x 1080).

**Not made:**
- **Skin light matte:** no longer needed; the face light is derived in the shader (Decisions).
- **Eye track:** deferred to the eye reflection step. When made: one point per visible pupil, with the frame ranges where an eye is hidden.
- **Depth map** for the cursor light, if Jesse's effect needs one; see Open decisions.

**How the passes were made** (for a re-render): comp 30 fps, 2400 x 1080, the live video's framing, ProRes 422. Color master: no black and white, no dark grade, on the gradient backdrop. Subject matte: the comp's alpha with the backdrop off, white on black. Visor matte: the glass only, every frame, including where it covers her face, edge softened 2 to 4 px.

## Live video facts

**The two clips differ by two frames.** The stacked file has 310 frames: three repeated frames at the segment join (a freeze at 5.1 s) were removed from the 313-frame upscale. The live file has 312. Pose timecodes (`hero-gaze.js`), `idleMax`, `still`, `rest`, `hoverTo` and the rest were tuned on the live file; those before the 5 second mark carry over, those after may sit a few frames off and need a check once the stacked file drives the hero.

The live file, `assets/video/Futuristic-Gaze-1600-scrub.mp4`: 1600 x 720, 312 frames (all unique, evenly spaced), stamped 29.97 fps (30000/1001, the `FPS` constant in `hero-video.js`), 10.41 s, H.264 High with every frame a keyframe, 4.1 MB. Black and white with the dark grade baked in.

- The upscaled source is 30 fps, so the comp stays at 30. The live file holds the same 312 frames stamped at 29.97; the stamp drifts about a third of a frame by the end, which is harmless.
- **Motion hiccups** in the live file (a step about half or one and a half times its neighbors; the stutter at the join is gone from the stacked file, the others are unchecked there): frame 79 (2.6 s, oversized), 93 (3.1 s, undersized), 157 to 159 (5.2 s, short, normal, short: a visible stutter where the two generated segments join), 245 (8.2 s, oversized), 287 (9.6 s, undersized). If they're in the upscaled clip too, frame blending or a small retime fixes them before the passes are rendered.
- **Steppy idle:** idle moves slower than real time, so frames are held longer. Interpolating to 60 fps would smooth it but doubles the frames, the file and every pose timecode, and changes the feel of frame stepping. Recommendation: stay at 312 and fix the hiccups first.

## Later

**Menu moment** (deferred; to discuss). Ideas so far: opening the menu rewinds her to frame 1 gazing up and the visor lights as a backlight for the expanded menu; the visor's brightness follows rewind progress and peaks as she lands; the rest of the frame dims; one shared light value drives the visor glow, the face spill and a glow behind the menu; a ghosted, mirrored menu in the glass, changing as items are hovered; the display fades on close as she drifts back to idle. Two things to settle then: the nav toggle doesn't open a menu yet, and the rewind's length varies while the pill's opening is a fixed 1.4 s.

## Open decisions

- **Fallback without WebGL:** rebuild the grade with a CSS filter approximation, or keep the current black and white scrub file as the fallback source.
- **Hiccup frames:** whether the remaining ones (2.6, 3.1, 8.2, 9.6 s) appear in the stacked file.
- **Stacked file size:** 22.7 MB at CRF 18; how far to lower the quality or the resolution for the site.
- **Glitch and the visor:** whether the glitch effects distort the display or leave it clean (the pose No-glitch lists could also cover it).
- **Lens over the visor:** blur the display or not.
- **Depth map for the cursor light:** what Jesse's effect needs as input, and whether it's a new After Effects pass.
- **Cursor while gaze is off:** which cursor-driven effects stay (the glitch cursor drive, the cursor tear band), decided effect by effect.

## After Effects notes

**Matching the two generated segments** (matters less now that the footage shows in black and white). The reference frame measured about 1% darker and slightly cooler: Levels (Individual Controls), Red Gamma 0.97, Green Gamma 0.98, on the footage layer split at the cut, not an adjustment layer above the backdrop. The neck fabric differs most (segment 1 crisper, about 50% more fine detail contrast, highlights near 95 against 77): duplicate the segment 1 layer, mask the fabric with a 30 px feather, track the mask, Gaussian Blur from 2 (expect 1 to 4), Levels Gamma 0.95 if still brighter. Shift+F5 snapshots and F5 flips to compare across the cut.

**Gradient backdrop** (chosen light, so the WebGL filters have something to work with). Effect > Generate > Gradient Ramp on a solid (Tritone only remaps existing brightness, so it does nothing on a flat solid). Mid tones only (about 35% to 65%), lighter toward the front left where her warm light comes from, static. Ramp Scatter 50 to 100 against banding (4-Color Gradient calls it Jitter). No baked grain; the site adds its own. For more colors: 4-Color Gradient, or Gradient Ramp then Tritone.

**Tether mask** (a stroked path suits it better than a filled mask, Roto Brush or a key). Deselect all, Pen tool with Fill None and Stroke white; click 3 to 5 points along the cable's center; Stroke Width slightly wider than the cable, Round caps, Taper if it narrows; keyframe the path every 8 to 10 frames; extend the last point past the frame edge; Fast Box Blur 1 to 2 px. To keep the tether, add the line to the subject matte; to remove it, leave it out and check the join at the helmet.
