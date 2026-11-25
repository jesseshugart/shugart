# Visor display effect: planning brief

This brief comes out of a planning conversation between Jesse and Claude (chat). It describes a look to achieve inside the visor of the portfolio hero. It is context and a proposed approach, not a task list; Jesse will say what to build and in what order.

## How to read this

- **Stated by Jesse** sections are facts and decisions from him.
- **Proposed** sections are Claude's planning suggestions from the chat. Jesse has seen them, but treat them as open until he confirms them in this session.

## Goal (stated by Jesse)

A WebGL treatment inside the lady's visor, modeled on a reference clip (four stills attached separately by Jesse if needed). His read of the reference:

- A distortion effect on top of an ASCII effect layered over her face
- A visible contour where her eyes would be within the digital representation
- Animated vertical streams
- An overall liquid crystal feeling
- A motion delay: when she moves, the display lags slightly, then catches up

## What already exists (stated by Jesse)

- A visor mask (the larger mask, the whole glass)
- A face mask (a smaller mask that sits inside the visor mask)
- A highlight/shadow mask
- An ASCII effect that renders from a depth map of her face, layered on the face mask; it only shows where light touches the face

Jesse's position: everything needed is already in place. This effect builds on those pieces.

## Scope (stated by Jesse)

Focus on the effect itself as a look. Scripting it across a segment (when it triggers, how it ties into timeline behavior) is out of scope for now.

## Observations of the reference (Claude's analysis)

- At the reference's resolution the cells read as tall, narrow vertical dashes more than text glyphs, like an LCD or lenticular column display. The mechanism is the same as ASCII: a value sampled per cell drives what is drawn in the cell.
- The face signal is smeared vertically, so you get a contour of the eyes and brow, not a readable face.
- Streams run down the columns, each with its own speed and phase, and the face signal controls their brightness.
- The display fills the glass edge to edge and bends with it; chrome reflections sit on top.
- The display trails her movement like a slow-response screen: quick to light, slow to fade.

## Proposed structure: two layers, one display

The reference effectively has two things going on, and the existing masks map onto both.

- **Visor layer (larger mask):** the glass itself as a display. A dim field of vertical streams across the whole visor, with no knowledge of her face. This is the piece that does not exist yet.
- **Face layer (smaller mask):** the existing depth-driven, light-gated ASCII. In the reference this is the eye contour.

Three things make them read as one display instead of two stacked effects:

1. **One shared grid.** Both layers use the same cell size and alignment, so a column runs unbroken from the glass across her face.
2. **The face modulates the field.** Where the face layer is lit, it brightens and reshapes the streams passing through it, so the face seems to form out of the display.
3. **Lag on the combined result.** The persistence pass comes after the two are merged, so the whole screen trails together.

The existing light gating stays as it is. With the stream field present, lit features would resolve out of the field and sink back as the trail fades.

## Proposed order of operations

1. **Warp the coordinates.** A slow, low-strength noise drift, so the pattern feels liquid before anything is drawn.
2. **Build the grid.** Narrow, tall cells shared by both masks. Starting point: about 100 columns across the visor, cells three to four times taller than wide.
3. **Stream field.** Each column gets a value scrolling downward at its own speed and offset; long bright runs with short gaps.
4. **Face signal.** The existing depth-driven, light-gated layer, blurred vertically so features smear into the columns.
5. **Combine.** Stream field as the dim base; the face signal multiplies it up, so lit features appear as brighter, denser stretches of the same streams.
6. **Draw the cell.** A vertical dash whose length and brightness follow the combined value, with a thin dark gap between columns.
7. **Persistence.** Blend with the previous frame (feedback between two render targets): quick to brighten, slow to fade. This is the lag.
8. **Color and glow.** Deep blue at low values, cyan in the middle, near white at peaks, then bloom, clipped by the visor mask.

## Proposed controls

The five that decide whether it matches the reference:

| Control | Too low | Too high |
|---|---|---|
| Column count | Chunky, reads as blocks | Reads as a smooth gradient |
| Base field level | Face floats in empty glass | Face is lost in the streams |
| Vertical blur | A dotted face | No contour left |
| Stream speed | Looks frozen | Looks like rain, distracts from her |
| Fade time | No lag, feels like an overlay | Smears into mush |

The ratio of base field level to face brightness is the one to tune first. The reference keeps them close, which is why the eyes are sensed more than seen.

## Open questions for Jesse

- **Curvature.** The current grid appears screen-aligned. Options: a barrel warp anchored to the visor mask's bounds (cheap), or a UV pass exported from After Effects (exact). Not decided.
- **Dashes or glyphs.** Dashes match the reference; glyphs could be a second mode. Not decided.
- **Face visibility.** The reference nearly hides her eyes behind the display; the current hero shows them. How opaque the display gets is Jesse's call.
- **Cursor influence.** What the cursor does to the display beyond the existing light. Deferred along with segment scripting.
