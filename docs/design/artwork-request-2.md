# Artwork request 2: fitted layers and corrections (one consolidated list)

All requests come from the first handoff audit (`artwork-inventory-2026-11-28.json`)
and the Omar interchangeability experiment.

**Kit and frame:**

- Files are in `art-intake/reference-package/07-fitted-requests/`. Rebuild
  them with `node scripts/art-intake/request-kit.mjs`.
- Every edit is **1024×1024, transparent** (or flat #00FF00), in the exact
  framing of `omar-3d.png`. Only scale and offset are corrected, never pose.

**Why fitted edits rather than new illustrations:**

- The catalogue icons and outfit references in the handoff are good
  thumbnails, but they are not in any character's pose. They cannot become
  wearable layers.
- Edits of `omar-3d.png` can. That was proven with all nine hair × outfit
  combinations.
- So every wearable item is requested as an **edit of the same template
  pose**. One file makes one logical item work, and the tools recolour it.

**Template pose:**

- **A = "crossed arms, 3D".** It covers `omar` now. `habiba2` and `zein` use
  close variants and are the next templates (§4).
- One logical item (for example `top.varsity`) is owned once and drawn per
  template. Students never unlock it per character.

## Shared prompt (paste, then add the item's change line)

```text
Edit the attached image. Change ONLY the selected area: <CHANGE>.
Keep everything else pixel-identical in position: same face, expression, skin, hands, crossed-arm pose, backpack, framing and square canvas. Same soft 3D animated-film render, same studio lighting from the upper left, same matte fabric texture. No text, letters, logos or numbers.
Output the full image, 1024×1024, transparent background (or a perfectly flat #00FF00 background with no green on the character).
```

In ChatGPT, upload `omar-3d.png` and paint the selection over the magenta
area of the named guide.

Afterwards, register each result:

```bash
node scripts/art-intake/intake.mjs edit <id> --original assets/characters/omar-3d.png --edited <file> --mask <edit-mask> --wide
```

Then add it to the interchange config and run
`node scripts/art-intake/build-illustrated.mjs`.

## 1. Launch blockers

### 1a. Reward garments (template A, outfit slot)

**Why:** the three supplied Elite varsity edits and the Podium outfit do not
line up with Omar (registration residual 40–70; redrawn face, proportions and
framing; Podium is full-body). Rewards must look distinct, not like recoloured
everyday clothes.

**Guide:** `omar-3d.outfit.guide.png` for all three, except where noted.

| # | File (inbox) | Catalogue id | Change line | Layer order |
|---|---|---|---|---|
| 1 | `omar-3d__elite-varsity__v02.png` | `top.varsity` (Elite) | a collegiate varsity jacket: deep navy wool body, cream leather sleeves, gold-and-navy striped rib collar, cuffs and hem, gold snap buttons, a small embroidered gold laurel patch on the left chest (no letters) | outfit slot, under hair and face |
| 2 | `omar-3d__podium-jacket__v02.png` | `top.podiumjacket` (Podium) | a performance track jacket in brushed silver with charcoal side panels and shoulders, a high zip collar, thin white piping and a small embossed podium-step emblem (no text) | outfit slot |
| 3 | `omar-3d__podium-medal__v02.png` | `neck.medal` (Podium) | add a silver medal on a charcoal-and-silver ribbon around the neck, resting on the original jacket | neck accessory above the outfit (extracted as the difference inside the outfit slot) |
| 4 | `omar-3d__champion-coat__v02.png` | `back.cape` (Champion; the coat is drawn with it) | a crimson ceremonial coat with gold embroidered trim and gold buttons, and a crimson cape with gold edging draped from both shoulders behind the arms | outfit slot plus the cape region (`omar-3d.cape.guide.png`; it may extend wider than the jacket) |

### 1b. Champion laurel (template A, hair slot)

**Why:** a crown-fit item sits on the hair, so it needs one version per
hairstyle.

**Guide:** `omar-3d.hair.guide.png`. Upload the matching hair variant
(`art-intake/interchange/omar-3d/layers/hair-*.registered.png`, which is
registered to the template) instead of `omar-3d.png`.

| # | File | Catalogue id | Change line |
|---|---|---|---|
| 5–7 | `omar-3d__laurel-curltop__v01.png`, `…-crop…`, `…-sidepart…` | `headwear.laurel` (Champion) | add a slim golden laurel wreath resting on the hair, leaves pointing back, sitting naturally on this hairstyle |

**Layer order:** above hair, under the face core. The renderer will draw it as
a hair-slot variant.

### 1c. Cast corrections (whole characters, not edits)

The current files stay usable meanwhile.

| # | File | Character | Correction |
|---|---|---|---|
| 8 | `salwa__3d__v02.png` | `salwa` | Deep brown skin (T7), as planned. Keep everything else. |
| 9 | `amani__3d__v02.png` | `amani` | Brown skin (T6), as planned. |
| 10 | `ines__3d__v02.png` | `ines` | Brown skin (T6), as planned. |
| 11 | `ari__3d__v02.png` | `ari` | Deep brown skin (T7); slate overshirt over a black turtleneck; purple forearm crutches. |

**How to request them:** edit each delivered image with:

```text
Change only the skin tone to <tone> on the face, neck, ears and hands, drawn naturally in the same render style (not a filter). Keep the face, expression, hair, clothes, pose and framing identical.
```

For Ari, add the outfit and crutch colour changes to the same request.

**Why:** the cast plan targets seven deep-skinned characters, and only three
were delivered (`kofi`, `tobi`, `zahra`).

## 2. Strongly recommended (completes the first template)

| # | File | Catalogue id | Guide | Change line |
|---|---|---|---|---|
| 12 | `omar-3d__bomber__v01.png` | `top.track` | outfit | a black satin bomber jacket with ribbed collar, cuffs and hem |
| 13 | `omar-3d__cardigan__v01.png` | `top.cardigan` | outfit | a chunky cream cable-knit cardigan, open over the T-shirt |
| 14 | `omar-3d__blazer__v01.png` | `top.blazer` | outfit | a navy unstructured blazer over the white T-shirt |
| 15 | `omar-3d__overshirt__v01.png` | `top.overshirt` | outfit | an olive cotton overshirt with two chest pockets, open over the T-shirt |
| 16 | `omar-3d__puffer__v01.png` | `top.puffer` | outfit | a quilted plum puffer vest over a cream long-sleeve top (sleeves visible) |
| 17 | `omar-3d__tee__v01.png` | `top.tee` | outfit | no jacket: a plain heather-grey crew-neck T-shirt with short sleeves, bare forearms crossed |
| 18–25 | `omar-3d__hair-<style>__v01.png` | `hair.afro`, `locs`, `braids`, `cornrows`, `buzz`, `bun`, `wavylong`, `fade` | hair | the hair replaced by `<style>` in the same dark colour, natural for this face, with ears where the style shows them |

**Notes:**

- Each outfit is recoloured offline into the 8 clothing colours.
- Each hairstyle is recoloured into the 8 hair colours.
- **Layer order:** outfit slot, then hair slot.
- **Long styles** (`wavylong`, `locs`, `braids`) fall over the shoulders. They
  need a **front hair layer**: ask for the hair to fall in front of the
  jacket, and the tool keeps a second hair layer above the outfit. If a long
  style hides the backpack strap differently, it is refused at inspection.

## 3. Accessories (template A)

These are extracted as the difference from the original inside the named
region, and drawn above everything except where noted.

| # | File | Catalogue id | Guide | Change line |
|---|---|---|---|---|
| 26–30 | `omar-3d__glasses-<style>__v01.png` | `glasses.round`, `square`, `cateye`, `half`, `shades` | face | add `<style>` glasses fitted to the face, following the head's three-quarter turn |
| 31 | `omar-3d__headphones__v01.png` | `neck.headphones` | outfit | over-ear headphones resting around the neck |
| 32 | `omar-3d__beanie__v01.png` | `headwear.beanie` | hair (upload the textured-crop variant) | a ribbed beanie on the short hair. Fitted hats only go over medium or short hair. |
| 33 | `omar-3d__cap__v01.png` | `headwear.cap` | hair (textured-crop variant) | a baseball cap, brim forward |
| 34 | `omar-3d__elite-cap__v01.png` | `headwear.eliteband` → Elite cap | hair (textured-crop variant) | a navy cap with a small gold embroidered laurel (no letters) |
| 35 | `omar-3d__earrings-studs__v01.png` | `earrings.studs` | face | a small silver stud on the visible ear |

## 4. Next templates (only after §1–§3 pass review)

Requests are grouped by shared pose so that each new template reuses every
logical item above:

- **Template B, crossed arms with headscarf base (`habiba2` 3D):**
  - Headscarf styles as edits of the scarf region: `headwear.sport`,
    `draped`, `khimar`, `turban`, `wrap`. That is 5 files, and all 5 styles
    then work on one modest base.
  - Repeat §1a and §2 on this template for modest reward and everyday
    garments.
- **Template C, seated (`zein` 3D and `zahra`):** §1a reward garments for
  seated characters. The cape must fall over the chair back.
- **Template D, wide pose / larger build (`tobi`, `dina`):** the §1a reward
  garments.

Without a template, a character keeps its own outfit and hair. The studio says
so instead of showing a mismatched layer.

## Delivery checklist (for every file)

- Same template image as the starting point. Never a fresh generation.
- 1024×1024, transparent, nothing clipped, and no new text or logos.
- Named exactly as above in `art-intake/inbox/`. Increase `vNN` on each retry.
- Each one passes `edit` inspection:
  - registration residual ≤ 15;
  - no visible seams at 200 % and at the 56 px portrait.
