# Shape Lens Blur Study

A shape acts as a lens over the backdrop. Inside it the image is Gaussian blurred, the blur thins out across a falloff band, and film grain sits on top. Drag the lens to move it.

This preview needs WebGL 2. Open it in a current version of Chrome, Edge, Firefox or Safari.

Composite Falloff mask Blur only Grain only

Lengths are in CSS pixels at a 520 px tall preview.

Shape

Lens shape

Size

Width ratio

Corner rounding

Blur

Blur sigma

Magnification

Falloff

Falloff width

Falloff curve

Direction

Grain

Grain amount

Grain size

Coverage

[ ] Animate grain

Finish

Frost tint

Edge highlight

[ ] Drift the backdrop

Use my image

## How the effect is built

1. Stage 1

   ### Shape as a distance field

   A signed distance function returns each pixel's distance to the shape's edge, negative inside. Swapping the shape means swapping one function; every later stage reads only this number.

   `d = lensSDF(fragCoord)`
2. Stage 2

   ### Falloff mask

   The distance is remapped to a 0 to 1 mask across the falloff width, then shaped by the curve exponent. The mask scales the blur radius per pixel, so sharpness returns gradually toward the edge.

   `m = pow(smoothstep(0, falloff, -d), curve)`
3. Stage 3

   ### Gaussian blur

   Two passes, horizontal then vertical, 41 taps each, with sigma multiplied by the mask. Wide radii sample lower mip levels so the taps never skip detail.

   `sigma = maxSigma * m`
4. Stage 4

   ### Noise grain

   Hash noise with a triangular distribution is added after the blur, so it stays crisp on top of the soft image. It also hides gradient banding.

   `col += noise * amount * m`

Passes per frame: backdrop to texture, horizontal blur to texture, vertical blur plus tint, edge highlight and grain to screen. The blur runs in display (gamma) space; moving it to linear light with a float render target is the first upgrade to consider for saturated backdrops.