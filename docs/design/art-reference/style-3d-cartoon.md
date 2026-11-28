# Style guide: 3D Cartoon (`cartoon3d`)

Reference files:

- `02-characters-3d-cartoon/*-3d.png`;
- the source sheet `04-contact-sheet/3d-family-sheet.png`. The whole family
  was produced as one 3×3 sheet on a warm cream backdrop, then cut into
  418×418 squares by `create_3d_assets.py`.

The best anchors are `omar`, `amara` and `zein`.

## What makes it this family

- **Render:** a soft stylised 3D look, like a premium animated-film character.
  - Rounded forms and gentle subsurface glow on skin.
  - Matte fabrics with visible knit or fleece texture.
  - Soft ambient occlusion, and no hard specular highlights except in the
    eyes.
- **Light:** soft studio key light from the upper left, warm fill and a faint
  rim light. No coloured or dramatic lighting.
- **Faces:** large glossy eyes with a clear iris and catchlight, thick soft
  brows, a small rounded nose, and a wide friendly smile showing teeth (or a
  calm smile).
  - Light blush.
  - The head is large relative to the body: about 40–45 % of the visible
    figure height in the upper-body frame.
- **Hair:** sculpted chunky curls, waves or locks with soft highlights; never
  photoreal strands.
- **Palette:** the same warm, slightly muted palette as the Comic family, so
  that the two families read as the same person.
- **Framing:** upper body down to the hips, centred, on a square canvas.
  - About 3 % headroom; the figure is cut by the bottom edge.
  - The figure spans about 70–85 % of the canvas width.

## Same person, both families

Each character must keep the following identical in both families:

- skin tone, hair style and colour;
- clothing items and colours;
- accessories and aids;
- expression intent.

The pose may differ slightly, as it does in production (`omar` waves in Comic
and crosses his arms in 3D), but **mobility aids appear in both**.
Production's `zein` is a known gap: he is seated in 3D only.

## Never

- No background, floor, shadow or vignette (the production squares were cut
  from a cream backdrop: deliver transparent instead).
- No text, logos or brand marks.
- No photoreal skin pores, no plastic toy look and no chibi proportions.

## Delivery (see `artwork-integration-spec.md`)

- 1024×1024 PNG, transparent background (fallback: flat #00FF00).
- The figure is cut by the bottom edge, with about 3 % of the canvas as
  headroom.
