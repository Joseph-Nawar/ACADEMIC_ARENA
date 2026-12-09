# Character Studio V2: owner visual review and corrections (2026-11-29)

The owner tested the local release candidate and found that its mechanics
were right but its visual quality was not. This pass corrects rendering
quality only:
- no new artwork;
- no catalogue, database or reward-model change;
- registration thresholds unchanged.

Omar's default look still reassembles pixel-identically (residual 0).

Evidence: `docs/design/evidence/rc2-2026-11-29/`. It is regenerated from the
shipped renderer and manifest with:

```bash
node scripts/art-intake/sheets.mjs docs/design/evidence/rc2-2026-11-29
```

## 1. Root causes

| Observed | Root cause |
|---|---|
| Beanie appears behind the hair | The hat was the colour-rule delta between the edit and the hair it was drawn on. Wherever the knit resembled the hair, the hat had holes, so curls showed through. The chosen hairstyle was also drawn in full under the hat, so curls rose above its crown. |
| Hats over unsuitable hair | Cornrow partings showed on the forehead under every brim. Before, only the beanie was withheld for cornrows. |
| Recolours look like an overlay | Several causes: the source colour survived in anti-aliased outlines and rim light (a sage halo on the hoodie); small source-coloured pieces were left (varsity cuffs); jacket-coloured speckles landed on the backpack; every pixel was forced to one hue, so fabric lost its hue variation. On the cream cardigan, the hands, neck and trousers were tinted, and the under-arm shadow and hem were not. |
| Hair colours look pasted on | The outer brow and the right brow sit in the hair slot and took the hair colour, as did the jaw line under the face core. Right-temple curls inside the face core stayed black. On light colours the original's background-removal halo and outline stayed, leaving a speckled fringe. Warm skin shadow under the hairline was matched as hair. |
| Visible layer seams | The face fades out exactly where the hair fades in, so two half-transparent edges let the background through: pale outlines around the brows and a line on the right cheek. |
| Laurel scratches on the forehead | The laurel delta picked up hair wisps. |
| Hair thumbnails hidden by the hat | Every thumbnail was drawn on the full current look. |
| Turquoise band above the Full preview | The stage is 2:3 while illustrated art is square. `meet` letterboxed the top, showing the stage's teal background. |
| Procedural figure below standard | A product decision, not a defect (section 4). |
| Unlock message overstated what is wearable | It counted every earned item as "new items in your Wardrobe". |

## 2. Corrections (offline preparation and renderer, no runtime image effects)

- **Solid hats** (`canvas.hatSolid`):
  - the delta's silhouette is closed, hole-filled and reduced to its largest
    component;
  - the hat is the edit's own pixels inside it;
  - a prepared hair cut (where the hair is removed: inside the hat, above
    it, and beside the crown) is applied to the chosen hairstyle as an SVG
    luminance `<mask>`. It is a same-origin manifest file, CSP-safe;
  - the hat's underlay is kept only within 6 px of the cut.
- **Laurels** keep components of 300 px or more (the two branches).
- **Garment recolour** (`canvas.materialRecolor`):
  - the garment is a region: colour seed without small islands, then closed,
    then filled with enclosed shadows of its own lightness;
  - its outline and rim light are added by hue family, never trim, cords or
    skin;
  - each pixel moves in OKLab relative to the garment mean, keeping its
    lightness offset (scaled so nothing clips), its chroma ratio and part of
    its hue deviation.
  - Used for the varsity jacket, denim, hoodie, puffer and T-shirt.
  - The cream cardigan keeps the soft colour match. Colour cannot separate it
    from the undershirt and skin, so the hands and neck are flood-protected
    and the trousers excluded.
- **Hair recolour:**
  - brow polygons and the jaw line are protected;
  - light colours keep a lightness floor;
  - the outer silhouette band is recoloured with flattened contrast;
  - `chromaMax` is 48 (it was 62);
  - the right-temple curls belong to the hair slot;
  - brows always stay in the face layer.
- **Seams:** the hair under the face's soft edge is fully opaque
  (`applyCut "addSolid"`).
- **Thumbnails:** each category is drawn on a neutral reference look:
  - hair without hats, glasses, earrings or neck items;
  - outfits without the cape or neck item;
  - headwear without glasses;
  - glasses without hats.

  Fit and ownership are still decided on the real look. The live preview
  shows everything.
- **Stage:** square for illustrated characters, capped by viewport height so
  it never letterboxes. The code-built figure keeps 2:3. Art is never
  stretched.

## 3. Results

- **Hair × outfit:** 110 combinations (11 hairstyles × 9 tops plus the
  coat & cape). See `hair-outfit.jpg`.
- **Hair × headwear:** 35 supported combinations (`hair-headwear.jpg`; 2×
  in `zoomhead.jpg`):

  | Hairstyle | Cap | Beanie | Elite cap | Laurel |
  |---|---|---|---|---|
  | curltop, crop, sidepart, locs, braids, buzz, wavylong, fade | yes | yes | yes | yes |
  | afro, bun | not offered | not offered | not offered | yes |
  | cornrows | not offered (was: cap, Elite cap) | not offered | not offered | yes |

- **Colours:**
  - every garment colour at full size and 56 px: `top-colours.jpg`;
  - 2× close-ups: `zoom.jpg`; the before close-up is `before-zoom-tops.jpg`;
  - every hair colour: `hair-colours.jpg` (before: `before-hair-colours.jpg`);
  - all colour variants are kept; none had to be withheld.
- **Representative combinations:** `extras.jpg`.
- **Reward looks:** Elite, Podium and Champion in `rewards.jpg`.
- **All 24 characters:** the scene, badge/frame and fitted crown for each
  tier are in `roster-rewards.jpg`.
- **Scenes:** every scene in Full, Portrait, Board podium and the 56 px rank
  thumbnail: `scenes.jpg`.
- **Legacy figure:** code-built looks render unchanged (`legacy.jpg`).
- **Studio before and after**, desktop 1440 and mobile 390:
  `before-after-studio-desktop.jpg`, `before-after-studio-mobile.jpg`.

## 4. Character creation (owner decision)

- New looks start from an illustrated character (the first in the roster).
  "Build your own" is no longer offered.
- A student whose saved look uses the code-built figure:
  - keeps it, and it renders as before;
  - is never migrated;
  - can still edit it in every procedural category;
  - sees it listed as "Your saved custom figure";
  - can switch to the illustrated roster by choosing a character.
- The renderer, catalogue keys, database allowlists and Comic Original
  (classic) looks are unchanged.

## 5. Rewards

- The unlock message now separates three things:
  - rewards earned (all kept in the Wardrobe);
  - those this character can wear now;
  - scenes, badges and frames for any character;
  - those for another hairstyle or not yet drawn for this character.
- Its thumbnails show only wearable or display items.
- Eligibility, ownership, persistence and server validation are unchanged.
- Every character can display each tier with its own scene and badge/frame.
  Wearable coverage is unequal; this is accepted and documented in
  `docs/operations/release-character-studio-rc.md`.

## 6. Regression tests added

- **Browser pixel checks** on the shipped files (Chromium and WebKit):
  - every fitted hat is solid (at most 3 % see-through inside);
  - no hair pixel above any worn hat;
  - no source-colour residue in recoloured hoodie, varsity and puffer
    (at most 0.4 %);
  - hair colours leave the brows unchanged (encoder noise allowance 12 px; a
    recoloured brow measured 20–45 px).
- **Studio:**
  - the hat mask is applied to the hair layer only;
  - hair thumbnails carry no headwear or glasses;
  - square stage filled by the scene (desktop and mobile);
  - unlock-message wording;
  - a new student starts illustrated, with no code-built option;
  - a legacy student keeps, edits and can switch.

## 7. Remaining visual limitations (inspected, at 200 %)

- **Light hair colours** (golden, silver): a slightly darker line along the
  forehead hairline and faint speckles inside very curly silhouettes.
- **Buzz and fade under a cap or beanie:** a soft dark shadow at the left
  temple under the brim, the edit's own hair.
- **Cardigan recolours:** a few cream pixels at the cuff next to each hand.
- **Varsity recolours:** faint dark outline remnants at sleeve edges.
- **Puffer:** a dark rim along the armhole by the backpack, in every colour,
  the drawn shadow.
- **Known since intake:** far-side glasses arm tips just outside the head on
  buzz and fade.
- **Unequal wearable rewards:** 12 characters have scene and badge only.
