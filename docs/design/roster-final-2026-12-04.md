# Roster final report (2026-12-04, branch `art/roster-intake`)

Local only. Fictional data. Nothing pushed, merged, deployed or migrated on
hosted infrastructure. Arena Pass stays frozen (`ARENA_CONFIG.arenaPass` is
false; the studio hides its tab, and since this pass also every Seasonal
"Circuit" scene and badge in the pickers).

## What changed in this pass

- **Hair colours (bounded correction).** Tobi's brows, Kofi's braids and
  Zahra's bun showed copper on part of the brows or hairline. A wider
  protection band did not remove it (the strokes lie outside the face
  ellipse), so the combinations are held rather than the pipeline redesigned:
  Tobi h06/h07 on all his styles, Kofi braids h06/h07, Zahra bun h06/h07
  (`HAIR_COLOUR_HELD` in `roster-accepted.mjs`). Every other colour and style
  is unchanged.
- **Elite pin for Mira and Leo.** Tariq's accepted pin (the cleanest, 28 px) is
  cut out as its own transparent cosmetic, scaled to 24 px (Mira) and 22 px
  (Leo) and placed on a flat part of the chest (`roster-pin-transfer.py`).
  Checked on every outfit of both
  (`evidence/roster-final-2026-12-04/pin-check.jpg`): no overlap with the
  strap, camera, headphones or collar. All 24 characters now have a wearable
  reward in all three tiers. Mira's and Leo's Elite reward is the pin only.
- **Studio fixes found by the functional check.**
  - A neck item, bag or cape worn from the preview on a roster character
    could not be taken off ("None" was not offered). It is now.
  - Seasonal (Arena Pass) scenes and badges were still listed as locked
    options in the Scene and Badge pickers. They are now hidden, as the
    freeze intends.
- **New browser test** `tests/browser/v2-roster-studio.spec.mjs` (Chromium and
  WebKit, in `npm run test:browser`). For all 24 characters it changes every
  offered hairstyle, hair colour, outfit, outfit colour and accessory, tries
  on the locked rewards, changes scene and badge, and asserts: every drawn
  image loads; a hairstyle change keeps the outfit and the reverse; an outfit
  colour never changes the hair layers; no layer of the previous character is
  drawn after switching; an owned look saves and is restored after reload;
  no Arena Pass tab or item.

## Terms used below

- **Usable source**: an artwork edit that can be cut into a layer.
- **Accepted**: the extracted layer passed inspection and is in the build.
- **Available**: the student can select it in the studio (the table counts
  only this, read from the shipped manifest through the renderer's `fit()`,
  and checked in the real UI by the browser test).
- Embedded originals (own bag, own headphones where drawn into the artwork)
  are not counted as accessories. Bags are not interchangeable.

## Per-character coverage (available to the student)

| Character | Hair / scarf styles | Hair / scarf colours | Outfits | Outfit colours (best) | Everyday accessories | Elite | Podium | Champion | Limitations |
|---|---|---|---|---|---|---|---|---|---|
| omar | 11 | 8 | 7 | 8 | Round, Square, Cat-eye, Half-rim, Sunglasses, Headphones, Studs | ✓ | ✓ | ✓ | — |
| mariam | 4 | 6 | 4 | 7 | — | ✓ | ✓ | ✓ | — |
| youssef | 4 | 6 | 4 | 6 | Headphones | ✓ | ✓ | ✓ | — |
| amara | 4 | 6 | 4 | 7 | Headphones | ✓ | ✓ | ✓ | — |
| tariq | 1 | 6 | 3 | 7 | Headphones | ✓ | ✓ | ✓ | Hair-only styles held (remnant of his low bun). |
| habiba2 (headscarf) | 3 | 4 | 4 | 7 | — | ✓ | ✓ | ✓ | — |
| malek | 4 | 6 | 4 | 6 | — | ✓ | ✓ | ✓ | — |
| nour2 | 4 | 6 | 4 | 6 | Headphones, Campus lanyard | ✓ | ✓ | ✓ | — |
| zein | 3 | 6 | 4 | 7 | — | ✓ | ✓ | ✓ | Hoodie colourway held. |
| kofi | 2 | 6 (braids: 4) | 4 | 7 | Headphones | ✓ | ✓ | ✓ | Braids held back from copper tones. Afro and fade held (his own locs hang below). |
| salwa (headscarf) | 3 | 7 | 4 | 7 | — | ✓ | ✓ | ✓ | — |
| dina | 4 | 6 | 4 | 7 | — | ✓ | ✓ | ✓ | — |
| rami | 4 | 6 | 4 | 7 | Headphones | ✓ | ✓ | ✓ | — |
| amani (headscarf) | 4 | 7 | 4 | 1 | — | ✓ | ✓ | ✓ | Hoodie colourways held (tote and arm split the garment). |
| jude | 3 | 6 | 3 | 7 | Campus lanyard | ✓ | ✓ | ✓ | Locs held (cut at chin). |
| zahra | 3 | 6 (bun: 4) | 4 | 6 | — | ✓ | ✓ | ✓ | Top bun held back from copper tones (hairline). Varsity keeps the vest's maroon collar as an inner layer. |
| hassan | 3 | 6 | 3 | 7 | — | ✓ | ✓ | ✓ | — |
| mira | 3 | 6 | 4 | 7 | Headphones, Campus lanyard | ✓ | ✓ | ✓ | Puff held (own curls stay at the sides). |
| tobi | 3 | 4 | 4 | 7 | — | ✓ | ✓ | ✓ | Copper hair tones (h06, h07) held for all his styles: they tinted part of the brows. Varsity shows a little original blue hood. |
| rana (headscarf) | 4 | 7 | 3 | 1 | — | ✓ | ✓ | ✓ | Varsity patch is an "A". Medal recoloured silver. |
| leo | 3 | 6 | 3 | 7 | Headphones | ✓ | ✓ | ✓ | Bun held (cut at the hat brim). Elite pin transferred from Tariq's accepted pin. |
| ines | 3 | 6 | 3 | 1 | — | ✓ | ✓ | ✓ | Bun held (own braids stay below). Varsity shows the hood at the shoulder. |
| sara (headscarf) | 3 | 7 | 3 | 1 | — | ✓ | ✓ | ✓ | Hoodie colourways held (scarf takes the colour). |
| ari | 4 | 6 | 4 | 7 | — | ✓ | ✓ | ✓ | — |

Elite is a varsity jacket (or Elite cap, or pin), Podium a medal (or jacket),
Champion a laurel or coat and cape. Accessory counts exclude glasses for
everyone except Omar: transfers of glasses and studs were rejected twice
(fragmented, stair-stepped frames; studs not separable).

**Compatibility restrictions (enforced by `fit()`, UI shows them disabled or hides them)**
- A hat or crown is offered only on hairstyles it was fitted to; otherwise it
  is shown disabled with the reason (Omar, and the laurel and Elite cap on
  characters that have them). Headscarf characters have no headwear.
- The Champion coat and cape replaces the outfit; outfit colourways are not
  offered under a reward outfit or the coat.
- Outfit colours apply to the selected outfit only; hair colours to the
  selected style only (each swapped style has its own drawn colours).
- Held combinations (not offered): Tobi, Kofi braids and Zahra bun copper
  tones; the styles and outfit colours listed in `roster-accepted.mjs`
  (`STYLES_HELD`, `OUTFITS_HELD`, `OUTFIT_COLOURS_HELD`).

## Artwork recovery statistics

Ledger (`roster-intake-ledger.json`, 171 sources): A 24, B 55, C 60, D 18,
E 14. All 171 were registered at the unchanged residual gate (74 pass); the
rendered result decides, as per the 2026-12-03 owner decision.
Shipped: 939 illustrated files, 11.1 MB (baseline 321 files, 3.9 MB); largest
file 135 KB (a scene, unchanged); manifest script 82 KB (7 KB gzip).

## Performance (latest build, `roster-perf.mjs c85cf6a`)

Board with all 24 characters in their own looks: 705 KB of images before HTTP
caching; heaviest single look 121 KB; heaviest studio hair tab 134 KB.

| Character | Own look | Heaviest look | Studio hair tab | Studio outfit tab |
|---|---|---|---|---|
| omar | 31 KB | 71 KB | 134 KB | 201 KB |
| mariam | 25 KB | 66 KB | 69 KB | 111 KB |
| youssef | 21 KB | 68 KB | 59 KB | 103 KB |
| amara | 27 KB | 83 KB | 75 KB | 110 KB |
| tariq | 20 KB | 57 KB | 20 KB | 57 KB |
| habiba2 | 20 KB | 58 KB | 0 KB | 128 KB |
| malek | 22 KB | 62 KB | 62 KB | 105 KB |
| nour2 | 26 KB | 90 KB | 75 KB | 96 KB |
| zein | 22 KB | 64 KB | 49 KB | 130 KB |
| kofi | 31 KB | 87 KB | 60 KB | 94 KB |
| salwa | 31 KB | 71 KB | 0 KB | 141 KB |
| dina | 34 KB | 115 KB | 93 KB | 156 KB |
| rami | 30 KB | 88 KB | 73 KB | 98 KB |
| amani | 35 KB | 82 KB | 0 KB | 167 KB |
| jude | 31 KB | 86 KB | 67 KB | 82 KB |
| zahra | 40 KB | 89 KB | 89 KB | 162 KB |
| hassan | 23 KB | 63 KB | 52 KB | 90 KB |
| mira | 41 KB | 121 KB | 92 KB | 114 KB |
| tobi | 34 KB | 83 KB | 72 KB | 147 KB |
| rana | 29 KB | 108 KB | 0 KB | 132 KB |
| leo | 34 KB | 80 KB | 79 KB | 93 KB |
| ines | 42 KB | 104 KB | 97 KB | 152 KB |
| sara | 33 KB | 77 KB | 0 KB | 113 KB |
| ari | 23 KB | 69 KB | 59 KB | 141 KB |

## Remaining gaps, prioritised (no new artwork is requested here)

**A. Essential: none.** Every character can take part: 3 to 11
hairstyles or scarves (Tariq has colours only), 3 to 7 outfits with
colourways for most, and wearable Elite, Podium and Champion rewards.

**B. Valuable (noticeably more variety)**
1. Fitted glasses: 23 characters have none. Reuse was rejected twice
   (perspective, thin frames), so this needs new art: one frame style per
   character on the base head.
2. Hair-only edits for Tariq (3 styles held: his own bun remnant shows), Leo
   (bun) and Kofi (afro, fade: his own locs hang below).
3. Additional outfits and outfit colourways for Amani, Rana, Ines and Sara
   (3 to 4 outfits but a single colour each).

**C. Optional (can wait)**
1. More Habiba scarf colours (4 of 6).
2. Studs (earrings) for the roster.
3. The Elite pin for Mira and Leo is reused, so no request is needed. If the
   owner rejects the transferred pin, the two requests to make are: "Mira,
   Elite pin on the left chest of the jacket, ~24 px at 418 canvas" and "Leo,
   Elite pin on the left chest of the shirt above the camera, ~22 px", each
   as a transparent PNG matching the Tariq pin style.

Do not request art merely to hit the planning targets (4 styles, 4 outfits,
6 colours, 4 accessories): only Omar meets all of them, and the experience of
the other 23 is complete. The owner decides after testing.

## Known visual limitations

- Copper hair tones show a faint copper edge along some hairlines (not the
  brows) on Tobi, Kofi and Zahra styles that are still offered; visible only
  at 2x or more.
- Several varsity jackets keep a little of the original garment as an inner
  layer (Zahra, Tobi, Ines); Rana's patch is an "A", not the laurel.
- Dark blazers and cable cardigans do not recolour cleanly, so they have
  one colour.
- The Elite pin on Mira and Leo is a 22 to 24 px upscale of Tariq's pin.

## Testing the local demo

1. `http://127.0.0.1:8788/` (if it is not running: `npm run preview` in this
   worktree, which rebuilds the fictional demo and serves `dist`).
2. **My Character**: pick any of the 24 characters; use the Hair, Outfit,
   Headwear, Extras and Scene & badge tabs.
3. **All three reward tiers**: under *Fictional demo tools* choose *Simulate a
   verified finish* (7th = Elite, 3rd = Podium, 1st = Champion), or just click
   any locked item: it previews on the character and cannot be saved. *Clear
   fictional rewards* resets. The Wardrobe tab lists every item with owned and
   locked filters.
4. Leaderboards (Levels 4 to 6), the podium and Campus Wins show fictional
   looks; tick *Show my character on public leaderboards* to see your saved
   look there.
This tooling is demo-only (loopback, local storage) and grants nothing on any
real server.

## Test results (final local implementation, 2026-12-04)

| Check | Result |
|---|---|
| `npm test` (unit) | 164/164 |
| `npm run test:security` | 4 tests OK |
| `npm run check:security` (production build, secret scans) | pass |
| `npm run test:browser` (Chromium, incl. the new roster studio test) | pass, 118 s |
| `npm run test:browser:webkit` | pass, 110 s |
| `npm run test:m2:local` pgTAP | 558/558 |
| `npm run test:m2:local` live auth + M2 + M3 | 49/49 + lifecycle gate 1/1 |

No check failed or was skipped. The demo was rebuilt after the gates
(`npm run build:demo`) and served at `http://127.0.0.1:8788/`; the served
build contains `mira/neck-elitepin.webp` and `arenaPass` is `false`.
Evidence (contact sheets and app screenshots): `evidence/roster-final-2026-12-04/`.
