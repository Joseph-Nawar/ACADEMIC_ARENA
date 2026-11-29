# Artwork request 2 intake (batch 3, 2026-11-29)

35 candidates answered `artwork-request-2.md`. 24 arrived with descriptive
names; they were matched by visual inspection and copied, unchanged, to
`art-intake/inbox/batch-3/` under the requested names. The originals stay in
`Academic_Arena_Launch_Blockers_11_Candidates 2/`. The workspace is
git-ignored.

Evidence: `docs/design/evidence/rc-2026-11-29/`. Rebuild with:

```bash
node scripts/art-intake/batch3-measure.mjs   # residuals, request edit masks
node scripts/art-intake/interchange.mjs      # slot layers, accessories, 110 combos
node scripts/art-intake/roster-fit.mjs       # crown fits for other characters
node scripts/art-intake/build-illustrated.mjs
node scripts/art-intake/compat-matrix.mjs    # matrix from the shipped manifest
```

## 1. Descriptive file → catalogue id

| Delivered as | Requested name | Catalogue id |
|---|---|---|
| Cheerful Cartoon Character with Silver Stud | `omar-3d__earrings-studs__v01` | `earrings.studs` |
| Cheerful Curly-Haired Student with Backpack (grey tee) | `omar-3d__tee__v01` | `top.tee` |
| Confident Curly-Haired Student with Backpack (navy blazer) | `omar-3d__blazer__v01` | `top.blazer` |
| Confident Omar with Shoulder-Length Locs | `omar-3d__hair-locs__v01` | `hair.locs` |
| Confident Student in Tan Cap | `omar-3d__cap__v01` | `headwear.cap` |
| Omar in a Cozy Cable-Knit Cardigan | `omar-3d__cardigan__v01` | `top.cardigan` |
| Omar in a Plum Quilted Vest | `omar-3d__puffer__v01` | `top.puffer` |
| Omar in a Satin Bomber Jacket | `omar-3d__bomber__v01` | `top.track` (shown as "Bomber jacket") |
| Omar with Olive Overshirt and Backpack | `omar-3d__overshirt__v01` | `top.overshirt` |
| Omar with Shoulder-Length Box Braids | `omar-3d__hair-braids__v01` | `hair.braids` |
| Omar with Stylish Cat-Eye Glasses | `omar-3d__glasses-cateye__v01` | `glasses.cateye` |
| Omar with a Voluminous Natural Afro | `omar-3d__hair-afro__v01` | `hair.afro` |
| Omar's Cheerful Buzz Cut Portrait | `omar-3d__hair-buzz__v01` | `hair.buzz` |
| Omar's Friendly Glasses Portrait (thin round) | `omar-3d__glasses-round__v01` | `glasses.round` |
| Omar's Navy Laurel Cap Portrait | `omar-3d__elite-cap__v01` | `headwear.eliteband` (shown as "Elite cap") |
| Omar's Stylish Black Glasses Portrait (thick square) | `omar-3d__glasses-square__v01` | `glasses.square` |
| Omar's Stylish Black Sunglasses | `omar-3d__glasses-shades__v01` | `glasses.shades` |
| Smiling Beanie-Wearing Varsity Student | `omar-3d__beanie__v01` | `headwear.beanie` |
| Smiling Cornrowed Varsity Portrait | `omar-3d__hair-cornrows__v01` | `hair.cornrows` |
| Smiling Curly-Haired Man with Glasses (rimless lower edge) | `omar-3d__glasses-half__v01` | `glasses.half` |
| Smiling Omar with Curly Taper Fade | `omar-3d__hair-fade__v01` | `hair.fade` |
| Smiling Omar with a Man Bun | `omar-3d__hair-bun__v01` | `hair.bun` |
| Smiling Omar with headphones and backpack | `omar-3d__headphones__v01` | `neck.headphones` |
| Wavy-Haired Smiling Character Portrait | `omar-3d__hair-wavylong__v01` | `hair.wavylong` |

## 2. Acceptance (registration limit 15, unchanged)

Residual = mean luminance error on protected pixels after scale and offset
registration to the reference (`omar-3d.png`, or the registered hairstyle the
hat or laurel was drawn on). Every accepted item was inspected at full size,
200 % (seams), and as 56 px and 40 px portraits.

| # | Candidate | Residual | Result | Notes |
|---|---|---|---|---|
| 1 | elite-varsity v02 | 3.7 | **Accepted** | Fixed colours; navy, cream sleeves, gold laurel patch |
| 2 | podium-jacket v02 | 3.7 | **Accepted** | Recoloured varsity construction, not a new track jacket (supplier note) |
| 3 | podium-medal v02 | 3.7 | **Accepted** | Medal and ribbon extracted as a neck layer; checked over all outfits and long hair |
| 4 | champion-coat v02 | 3.7 | **Accepted** | Drawn as `back.cape`; replaces the top. The cape is a fitted approximation (supplier note) |
| 5–7 | laurel curltop / crop / sidepart | 1.3 / 1.5 / 1.5 | **Accepted** | Gold-only extraction; one of the three fits each of the 11 hairstyles |
| 8 | salwa v02 | — | **Accepted** | Same illustration, deep skin (palette estimate s09) |
| 9 | amani v02 | — | **Accepted** | Same illustration, s09 |
| 10 | ines v02 | — | **Accepted** | Same illustration, s09; prosthetic hand preserved |
| 11 | ari v02 | — | **Accepted, owner to confirm identity** | Replacement illustration (new face): plan outfit, purple crutches, T7 deep skin. Keeps v01's silver hoops and brow bar; the cast plan says small gold hoops |
| 12 | bomber | 13.5 | **Accepted** | Black only: recolours tinted the black backpack |
| 13 | cardigan | 13.8 | **Accepted** | 4 colours |
| 14 | blazer | 19.7 | **Rejected** | Redrawn curls and a 5 px vertical shift; retried with grow 3 and 6 (19.7, 19.8) |
| 15 | overshirt | 21.8 | **Rejected** | Figure re-scaled by about 6 % (scale 0.354 against 0.334); retried (21.6) |
| 16 | puffer | 13.6 | **Accepted** | 6 colours |
| 17 | tee | 14.2 | **Accepted** | Bare forearms correct; 6 colours with the backpack protected |
| 18 | hair afro | 8.6 | **Accepted** | |
| 19 | hair locs | 9.0 | **Accepted** | Front hair layer over the outfit |
| 20 | hair braids | 7.7 | **Accepted** | Front hair layer |
| 21 | hair cornrows | 10.3 | **Accepted** | |
| 22 | hair buzz | 10.9 | **Accepted** | |
| 23 | hair bun | 11.0 | **Accepted** | |
| 24 | hair wavylong | 10.5 | **Accepted** | Front hair layer |
| 25 | hair fade | 11.0 | **Accepted** | |
| 26–30 | glasses round / square / cateye / half / shades | 11.8 / 9.6 / 10.2 / 13.7 / 11.3 | **Accepted (Omar)** | Black frames only: a frame recolour also tinted the redrawn brows and eyes the layer carries |
| 31 | headphones | 14.4 | **Accepted** | Fourth extraction: neutral material only, holes filled, teal collar shadow excluded |
| 32 | beanie | 7.0 | **Accepted** | Drawn colour only; not offered with cornrows (partings show under the brim) |
| 33 | cap | 8.1 | **Accepted** | Drawn colour only |
| 34 | elite-cap | 8.6 | **Accepted** | Navy hue rule fills holes over dark hair |
| 35 | earrings-studs | 12.8 | **Accepted** | Bright silver pixels on the ear only |

Totals: **33 accepted, 2 rejected** (blazer, overshirt). Default Omar
reassembled from slots: residual **0** (pixel-identical).

## 3. Corrections made during intake

- **Jaw halo:** the production original has a light anti-alias halo behind
  the jaw, inside the face core. It showed as a pale patch next to long hair.
  Those pixels now belong to the hair slot (zones in `interchange.mjs`).
- **Neck exclusion** applies to every outfit (each edit still shows Omar's
  curls beside the neck).
- **Accessories** are the difference from the reference inside a box,
  colour-matched, with islands dropped. Material rules were added where the
  difference alone was wrong:
  - hats are hole-filled, and ship an underlay (the short hair they were drawn
    on) below the chosen hairstyle, so slimmer styles leave no gap;
  - cap and Elite cap: cloth only (green ≥ 0.75 × red), which removes the
    forehead skin under the brim;
  - the Elite cap's holes are filled only with navy pixels, never warm ones;
  - beanie: magenta-cast pixels only (removes fringe strands);
  - laurel: gold only (removes hair wisps);
  - studs: bright silver;
  - headphones: neutral, not teal.
- **Boxes:** glasses stop at the ear (Omar's redrawn curls beyond it painted
  onto short styles). Hats and laurels stop above the brow line.
- **Recolours protect:**
  - skin, backpack and straps: the tee uses a seeded flood fill of the
    backpack, bounded to its area;
  - medal ribbon, laurel, gold emblems and reward garments: never recoloured
    (fixed colourway).

## 4. Known artefacts (visible only above 200 %)

- Far-side glasses arm tips just outside the head on buzz and fade.
- Faint forehead marks under the laurel on the buzz cut.

## 5. Roster (Phase C, bounded)

Every other character has a different pose, so outfits and hair cannot be
reused credibly. Face and crown items were transferred from Omar by a
similarity transform anchored on hand-read iris centres, scaled from the eyes
and moved to each character's own head top:

- **Champion laurel: accepted on 11 characters:** mariam, malek, nour2, zein,
  kofi, rami, jude, zahra, tobi, ari, mira.
- **Elite cap: accepted on 8:** mariam, malek, nour2, zein, kofi, rami, jude,
  ari. Navy and gold only, largest component. Not offered over big hair or a
  high bun.
- **Not offered:**
  - headscarf characters (habiba2, salwa, amani, rana, sara): headwear is one
    slot, so a crown would replace the scarf in the saved look;
  - leo: bucket hat.
- **Glasses transfer: rejected.** Frames became dashed and jagged at 200 %,
  and head turns differ (`06-rejected-glasses-transfer.jpg`).

These are further drawings of the same catalogue items. Ownership stays per
item; nothing is owned per character.
