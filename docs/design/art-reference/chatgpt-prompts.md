# ChatGPT prompt templates

**No original prompts exist.** The production art arrived as finished files
with the V6 frontend (commit `ad9c74c`, 2026-11-15). The only production
record is `create_3d_assets.py`: the 3D family was one 3×3 sheet on a cream
backdrop, cut into squares. These templates restate the style in words, so
always **upload the reference images** with them.

## A. New character, Comic Original

> Upload: `04-contact-sheet/production-contact-sheet.png`, plus
> `01-characters-comic-original/omar-ink.png` and `mariam-ink.png`.

```text
Create an original character illustration in exactly the same style as the attached reference characters (the Comic Original family): hand-inked comic illustration, confident warm near-black brush outlines (heavier on the silhouette), flat colour with one step of soft cel shading, warm slightly muted palette, subtle printed paper grain, expressive friendly face with large eyes and soft blush.

Character: <paste the character brief: skin, hair, build, clothing, aids, expression, pose>.
A university student, 18–25 years old, stylish and natural, not a caricature.

Framing: waist-to-thigh-up, three-quarter view, the body cut off by the bottom edge of the image. Leave clear empty space above the head and on both sides — nothing may touch the top or side edges.
Canvas: 1024×1536 portrait. Background: fully transparent PNG (no checkerboard, no scene, no shadow). No text, logos or brand marks.
```

## B. The same character, 3D Cartoon

> Upload: the accepted Comic image from A,
> `04-contact-sheet/3d-family-sheet.png`, `02-characters-3d-cartoon/omar-3d.png`
> and `amara-3d.png`.

```text
Create the SAME person as in the first attached image, in the 3D Cartoon style of the other attached references: soft stylised 3D animated-film look, rounded forms, gentle subsurface skin, matte fabric textures, soft studio key light from the upper left, large glossy eyes, sculpted hair.

Keep identical: skin tone, hair, outfit and colours, accessories, mobility aid, expression. The pose may be a natural 3D variant of the same idea.
Framing: upper body to the hips, centred, cut off by the bottom edge, about 3% space above the head, figure about 75% of the image width.
Canvas: 1024×1024 square. Background: fully transparent PNG (no checkerboard, no floor, no shadow). No text or logos.
```

**If transparency fails** (you see a checkerboard or a backdrop), add: "Use a
perfectly flat solid #00FF00 green background with no shading or shadow, and
no green in the character."

## C. Garment edit on an existing character (first experiment: Omar)

> Upload: `05-omar-garment-edit/omar-ink.png`. Use the edit or selection tool
> to paint over the jacket, following `omar-ink.jacket.guide.png` (magenta =
> editable).

```text
Edit only the selected jacket. Replace it with: <garment brief, e.g. an Elite varsity jacket — deep navy wool body, cream leather sleeves, gold-and-navy striped rib collar, cuffs and hem, a small gold chenille "star" patch on the chest (no letters)>.
Keep the jacket's exact silhouette, folds and position; it must cover at least the same area.
Do NOT change anything else: same face, hair, hands, backpack, T-shirt, trousers, pose, framing and canvas size. Same ink line style, same paper grain, same lighting.
Output the full image at the same framing, transparent background (or flat #00FF00).
```

Repeat with `omar-3d.png` and its guide for the 3D family, using the same
garment brief.

## D. Reward garment briefs (later; same template as C)

| Collection | Brief |
|---|---|
| **Elite** | Varsity jacket: deep navy wool body, cream leather sleeves, gold and navy rib trim, a small gold chenille star patch |
| **Podium** | Technical track top: brushed silver-grey, white piping, a subtle podium-step emblem (no text) |
| **Champion** | Embroidered crimson cape or coat over the base outfit, with gold edging and a gold laurel pin. The cape **adds** silhouette, so it is delivered as a full figure, not a layer |
