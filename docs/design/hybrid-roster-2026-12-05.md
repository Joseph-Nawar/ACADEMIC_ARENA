# Hybrid roster migration, recolour and coverage (2026-12-05)

Branch `art/hybrid-pilot` (local; nothing pushed, merged, deployed or migrated). Demo: `http://127.0.0.1:8789/`.
Omar keeps his modular implementation. The previous RC stays on `:8788`.

## What changed

- **23 characters are hybrid** (all but Omar): each look is one complete, approved illustration derived once from its
  1254 px original (920 px studio, 320 px thumb, 320 px portrait crop). 184 looks in total, generated from the intake
  inventory by `scripts/hybrid/gen-looks.mjs`, reviewed by contact sheet; quality gate
  (`scripts/hybrid/verify.mjs`): max RMSE 3.35, 0 holes, 0 spill, no new islands.
- **Garment colours (major priority):** 30 looks (hoodies, blazers, sweaters and college jackets) have 5 extra colours each:
  **150 prepared colour pictures**, made offline from the complete picture (`scripts/hybrid/recolour.mjs`,
  `colourise.mjs`): soft mask measured on that very picture, OKLab hue/chroma shift with lightness (folds, highlights)
  kept. Pixels outside the mask and the whole alpha channel are verified identical before encoding (`colours.json`,
  asserted in `hybrid-quality.test.mjs`). Hands, skin, hair, bags, straps, laptops, cameras, jewellery, mobility
  equipment and buttons were not touched in any shipped variant (reviewed on contact sheets).
- **Restricted after review (no clean mask):** denim, cream cardigans, the pale sage hoodie, olive overshirts, Tariq's
  burgundy sweater (mask 65 % of the figure), Nour2's sweater, Zahra's blazer (navy trousers share the hue), Ines's
  hoodies (hood rim next to skin). These are offered in their own colour only.
- **Resolver:** `headwear` is a matched field where a character has headscarf looks; hair is ignored where a covering
  hides it; an outfit drawn in another colour than the one held switches to that colour **with a notice** (no greyed
  outfit cards); unprepared colours do not fit (never tinted at runtime).
- **High-resolution natives:** recovered for six characters whose original delivery registers to the shipped native
  (Leo, Mira, Rana, Ines, Hassan, Jude; residual <= 14.6, `nativefit.mjs`). The other 17 keep the shipped 418 px
  native: the original deliveries do not register to it (residual 36-58 in the bounded attempt) or no delivery exists.
- **Studio:** a hybrid character starts from its own native picture (earlier choices are no longer carried across
  characters, which had picked unrelated looks).

## Coverage matrix

| character | looks | hairstyles drawn | outfits drawn | hair-only looks | outfit-only looks | headscarf looks | colour pictures (incl. base) | additive neck | Elite | Podium | Champion | native |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
looks 184 colourLooks 30 colourPics 180
| ines | 10 | 4 | 4 | 3 | 2 | - | 6 | medal | look:reward-varsity | look:reward-medal | reward-coat | high |
| leo | 6 | 4 | 4 | - | - | 1 | 6 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| mira | 6 | 4 | 4 | - | - | - | 6 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| mariam | 10 | 4 | 5 | 3 | 3 | - | 30 | medal | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| jude | 6 | 4 | 4 | - | - | - | 12 | elitepin | additive Elite pin | scene+badge only | reward-coat | high |
| tariq | 6 | 4 | 4 | - | - | - | 6 | medal | scene+badge only | additive medal | reward-coat | 418 px |
| amani | 10 | 1 | 5 | - | 3 | 3 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| amara | 6 | 4 | 4 | - | - | - | - | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| ari | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| dina | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| habiba2 | 9 | 1 | 5 | - | 3 | 2 | 24 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| hassan | 8 | 3 | 4 | 2 | 2 | - | 18 | - | look:reward-varsity | look:reward-medal | reward-coat | high |
| kofi | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| malek | 10 | 4 | 5 | 3 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| nour2 | 6 | 4 | 4 | - | - | - | - | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| rami | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| rana | 9 | 1 | 4 | - | 2 | 3 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | high |
| salwa | 9 | 1 | 5 | - | 3 | 2 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| sara | 8 | 1 | 4 | - | 2 | 2 | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| tobi | 9 | 3 | 5 | 2 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| youssef | 6 | 4 | 4 | - | - | - | 6 | medal+elitepin | additive Elite pin | additive medal | reward-coat | 418 px |
| zahra | 9 | 3 | 5 | 2 | 3 | - | - | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |
| zein | 9 | 3 | 5 | 2 | 3 | - | 6 | - | look:reward-varsity | look:reward-medal | reward-coat | 418 px |

Independent Hair/Outfit categories appear only where verified single-attribute pictures exist (Ines, Mariam, Ari,
Dina, Hassan, Malek, Tobi, Zahra, Zein for hair; most of the rest for outfit). Characters drawn as combined looks
(Leo, Mira, Jude, Tariq, Amara, Kofi, Nour2, Rami, Youssef) offer complete looks only, with no manufactured
combinations. Elite, Podium and Champion scenes and badges are universal for every character.

## Payload per view (Chromium, DPR 2)

Select a character 22-68 KB; open Outfit with colours 58-72 KB; open Looks 37-86 KB. Whole roster on disk 46 MB
(about 20 MB of it colour pictures); a student loads one character at a time.

## Remaining gaps and the minimal artwork request

1. **Podium medal as a complete look for Leo, Jude and Mira** (3 pictures): the medal collides with the camera, the
   laptop and the crossed arms in every overlay placement; Podium stays scene and badge only for them.
2. **Tariq Elite item** (1 picture: Elite pin or varsity jacket worn over the strap).
3. **Native originals** for the 17 characters whose natives are 418 px (the 1024x1536 delivery with the production
   framing, or the 1254 px original), so the default look matches the other looks' sharpness.
4. **Independent hair and outfit** for the nine combined-look characters: one native-outfit picture in an alternative
   hairstyle and one native-hair picture in an alternative outfit each (18 pictures; lowest priority).
5. Hair and headscarf **colour** were not delivered: separable scarves are the next recolour target
   (`recolour.mjs` already supports it; the colour x garment combinations need a storage decision).

No paid services, runtime AI, generative upscaling or new artwork were used.
