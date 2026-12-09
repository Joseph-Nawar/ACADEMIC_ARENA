# Compositing rework — release candidate for owner testing (2026-12-04, local only)

Status: **all 23 non-Omar characters are migrated** to the complete-replacement
compositing architecture. Omar (slot model) is unchanged. There are no
architectural exceptions; the only exceptions are individual cosmetics that are
held (listed below with reasons). Nothing is pushed, merged, deployed or
migrated; Arena Pass stays frozen; procedural art stays hidden.

## Root cause of the reported failures
- Outfits and rewards were "delta layers" (the pixels that changed versus the
  original) drawn over the full original figure. A delta cannot erase the old
  garment (red-orange sleeve remnants under Mariam's cardigan) and carries
  re-render noise (denim and print fragments under Mira's hoodie + lanyard).
- Native accessories (headphones, lanyard) were baked into the base art, so
  "None" and "Headphones" looked the same.
- Omar's slot model avoids both: disjoint hair/top/neck layers, so a garment
  replaces its region instead of overlaying it.

## Architecture now (one shared implementation, data-driven)
- `replaceTop` (all 23): an outfit is a whole-body layer (`top-<outfit>.webp`)
  drawn with the character's own native head layer (`head.webp`); the original
  figure is not drawn under it. Colourways of an outfit are regenerated from the
  replacement body and drawn over it.
- Rewards: the Elite varsity is a replacement body; the Champion coat is either
  a replacement body (`coatBody`) or a cloak cut-out drawn over the outfit
  (`capeOver`, correct occlusion). Medal, Elite pin, lanyard and headphones are
  additive cut-outs that contain only the cosmetic. The podium medal is one clean
  donor medal placed per character.
- Scripts: `roster-bodies`, `roster-shoulders`, `roster-despeckle`,
  `roster-halo` (per-character cleanups in tables), `roster-medals-donor`,
  `roster-capes`, `roster-neck`, `roster-outfit-colours`, `roster-haircolours`,
  then `build-illustrated`. Order and rerun rules are in the script headers.
- This stretch added: the pocket/shadow-strip/collar/fringe cleanups
  (`roster-halo`), the Mira sweater shadow-side strip (`outerStrip`), Youssef and
  Malek's enclosed cream pocket (body and full figure), the Tobi afro remnant,
  regenerated outfit colourways for every character, and the donor medal.

## Visual regression (what actually runs)
`npm run test:visual` (also part of `npm run test:browser`) renders the shipped
layer output in Chromium for every character except Omar and, for every
hairstyle x outfit pairing (252 pairings over 23 characters), asserts:
E exclusive layers, F no disconnected fragment up to about 18 px across,
R no large share of the previous garment colour in the torso, A additive layers
are small, unfragmented and speck-free, D wearing/removing an accessory changes
the drawing, W a coat or cloak never carries the everyday garment. The run
itself asserts that all 23 characters were compared over at least three
pairings each, so a silent no-op cannot pass.

Negative controls (run on the built `dist`, then restored):
- a 10 px opaque blob added to a Youssef outfit layer is reported as a
  disconnected fragment in every Youssef pairing using it;
- Mariam's medal layer replaced by the full figure is reported as an additive
  layer covering 100 % of the figure.
Limits, stated plainly: the R check cannot see an old-garment patch baked inside
a replacement layer once the garment's own colour legitimately overlaps (the
own-colour discount is capped at 12 %); none of the checks measure ragged-but-
connected edges. Those are covered by the human review below.

## Omar (benchmark) is unchanged
All of Omar's illustrated files are byte-identical to the pre-rework checkpoint
and to c85cf6a (0 files differ). The renderer change is confined to the
`replaceTop` path, which the slot model does not use; the unit tests that cover
Omar's customisation pass and his sheet (`final/omar.jpg`) was re-rendered from
the final build.

## Human review at studio size
- `final/<character>.jpg`: 24 sheets (native, outfit + podium medal, outfit +
  hairstyle, Champion coat, Elite reward, outfit + hairstyle) at 458 px, the
  Character Studio stage size, regenerated from the final build (Omar included).
- `pairings/<character>.jpg`: every offered hairstyle x outfit pairing per
  character at 229 px (half size) from the same build, reviewed one by one; zooms
  of anything suspect were taken at 2x.
- `compare-mariam-cardigan.jpg`, `compare-mira-hoodie-lanyard.jpg`,
  `compare-nour2-hoodie-lanyard.jpg`: before (rejected build c039843) versus
  after, at studio size. Individual shots are in `before/` and `final-cases/`.
Everything lives under `docs/design/evidence/compositing-2026-12-04/`.

## Per-character functional coverage (planning target: 4 styles x 6 colours,
4 outfits x 6 colours, 4 accessories; "Elite / Podium / Champion" = wearable)
| Character | Hair or scarf styles | Hair/scarf colours | Outfits | Outfit colours | Accessories | Elite | Podium | Champion |
|---|---|---|---|---|---|---|---|---|
| omar | 11 ✓ | 8 ✓ | 7 ✓ | 8 ✓ | 9 ✓ | ✓ | ✓ | ✓ |
| mariam | 4 ✓ | 6 ✓ | 4 ✓ | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| youssef | 4 ✓ | 6 ✓ | 4 ✓ | 6 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| amara | 4 ✓ | 6 ✓ | 4 ✓ | 7 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| tariq | 1 (need 4) | 6 ✓ | 3 (need 4) | 7 ✓ | 1 (need 4) | ✓ | ✓ | ✓ |
| habiba2 (headscarf) | 3 (need 4) | 4 (need 6) | 4 ✓ | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| malek | 4 ✓ | 6 ✓ | 4 ✓ | 6 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| nour2 | 2 (need 4) | 6 ✓ | 4 ✓ | 7 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| zein | 3 (need 4) | 6 ✓ | 4 ✓ | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| kofi | 2 (need 4) | 6 ✓ | 4 ✓ | 7 ✓ | 1 (need 4) | ✓ | ✓ | ✓ |
| salwa (headscarf) | 3 (need 4) | 7 ✓ | 4 ✓ | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| dina | 4 ✓ | 6 ✓ | 4 ✓ | 7 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| rami | 4 ✓ | 6 ✓ | 4 ✓ | 7 ✓ | 1 (need 4) | ✓ | ✓ | ✓ |
| amani (headscarf) | 4 ✓ | 7 ✓ | 4 ✓ | 1 (need 6) | 1 (need 4) | ✓ | ✓ | ✓ |
| jude | 3 (need 4) | 6 ✓ | 3 (need 4) | 7 ✓ | 1 (need 4) | ✓ | ✓ | ✓ |
| zahra | 3 (need 4) | 6 ✓ | 4 ✓ | 1 (need 6) | 1 (need 4) | ✓ | ✓ | ✓ |
| hassan | 3 (need 4) | 6 ✓ | 3 (need 4) | 7 ✓ | 1 (need 4) | ✓ | ✓ | ✓ |
| mira | 1 (need 4) | 6 ✓ | 4 ✓ | 7 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| tobi | 3 (need 4) | 4 (need 6) | 1 (need 4) | 7 ✓ | 0 (need 4) | ✓ | ✓ | ✓ |
| rana (headscarf) | 4 ✓ | 7 ✓ | 3 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | ✓ | ✓ |
| leo | 3 (need 4) | 6 ✓ | 3 (need 4) | 7 ✓ | 2 (need 4) | ✓ | ✓ | ✓ |
| ines | 3 (need 4) | 6 ✓ | 3 (need 4) | 1 (need 6) | 0 (need 4) | ✓ | ✓ | ✓ |
| sara (headscarf) | 3 (need 4) | 7 ✓ | 3 (need 4) | 1 (need 6) | 2 (need 4) | ✓ | ✓ | ✓ |
| ari | 4 ✓ | 6 ✓ | 4 ✓ | 1 (need 6) | 1 (need 4) | ✓ | ✓ | ✓ |

Characters meeting every target: omar.

Reading the table: "need" is the planning target, not a defect. Outfit-colour
counts of 1 mean the outfit colourways are held for that character (reasons
below); the rest have 6-7. Accessories are glasses/earrings/headphones/lanyard
or bag, where the source art supports a clean cut-out.

## Migration and acceptance matrix
All 23 characters: `replaceTop` true; strict visual checks pass (0 findings);
reviewed at studio size on the sheets and pairings above. Acceptance was
pragmatic: minor variation is fine, visibly broken compositions are not.
| Character | Outfit path | Coat | Held cosmetics (see below) | Review result |
|---|---|---|---|---|
| mariam, habiba2, malek, zein, salwa, dina, amani, zahra, hassan, tobi, rana, ines, sara, ari | replacement | replacement body | see list | accepted |
| youssef, amara, tariq, nour2, kofi, rami, jude, mira, leo | replacement | cloak over outfit | see list | accepted |
Per-character specifics: Tobi has only the Bomber jacket plus rewards (his three
extra outfits are held); Tariq has one hairstyle; Mira has one native hairstyle
(her three alternatives are held); Nour2 offers two.

## Held cosmetics (kept, not deleted; reasons)
Outfits: Tobi blazer/cardigan/hoodie (the edit's jaw sits off his head);
Jude overshirt, Leo hoodie, Tariq denim (the look's hair falls over the shoulder).
Hairstyles: Tariq crop/locs/wavylong (faded remnant of his own bun); Jude locs
(cut at chin level); Leo bun (straight cut at the hat brim); Kofi fade and afro
(own locs show below); Nour2 braids and ponytail (ragged strand edge beside the
left headphone cup); Mira braids/wavylong (headphone slivers, shoulder remnants)
and puff (own curls show below); Ines bun (own braids show below).
Outfit colourways: ari/hoodie, zahra/hoodie, kofi/denim, amani/hoodie,
amara/denim, jude/denim, leo/denim, nour2/sweater, rami/sweater, rana/hoodie,
sara/hoodie, youssef/hoodie, youssef/sweater, zein/hoodie, and blazers and
cardigans for every character (dark or cable knits recolour in patches); see
`scripts/art-intake/roster-accepted.mjs` for the exact reason on each.
Accessories: glasses and studs for characters without them (frames and studs are
not separable from the redrawn faces). Hair colours h06/h07 for Tobi, Kofi braids
and Zahra bun (copper tone failed review).
No additional artwork is requested for release testing. The only artwork that
would unlock held items is listed per item in `roster-accepted.mjs` and
`artwork-request-3.md`; it is optional.

## Remaining visible defects (all small at normal size)
- Ines, Box braid and Long wave: a faint grey smear where the left strands begin.
- Nour2 with hoodie or cardigan: a side lock beside the neck ends in a straight cut.
- Thin pale dotted outline along some garment edges, visible at 2x (Mariam blazer,
  Jude sweater, Youssef sweater right edge).
- A few red specks near Jude's right ear; a tiny purple speck at Tariq's neck with
  the sweater; the Champion cloak edge is slightly ragged on Mira and Youssef.
- The studio's thumbnail grid for hair is not changed by this work.

## Asset size and performance
| | c85cf6a | this branch |
|---|---|---|
| Illustrated files | 321 | 914 |
| Total size | 3956 KB | 9657 KB |
| Largest file | 135 KB | 135 KB |
| Manifest script (loaded upfront) | 35 KB (3 KB gzip) | 81 KB (7 KB gzip) |

| Character | Own look | Heaviest look | Studio hair tab | Studio outfit tab |
|---|---|---|---|---|
| omar | 31 KB | 71 KB | 134 KB | 201 KB |
| mariam | 25 KB | 50 KB | 67 KB | 101 KB |
| youssef | 21 KB | 63 KB | 59 KB | 80 KB |
| amara | 27 KB | 59 KB | 72 KB | 101 KB |
| tariq | 20 KB | 52 KB | 20 KB | 54 KB |
| habiba2 | 20 KB | 47 KB | 0 KB | 102 KB |
| malek | 22 KB | 42 KB | 62 KB | 98 KB |
| nour2 | 26 KB | 50 KB | 53 KB | 86 KB |
| zein | 22 KB | 42 KB | 49 KB | 100 KB |
| kofi | 31 KB | 71 KB | 58 KB | 91 KB |
| salwa | 31 KB | 49 KB | 0 KB | 123 KB |
| dina | 34 KB | 60 KB | 93 KB | 127 KB |
| rami | 30 KB | 71 KB | 73 KB | 93 KB |
| amani | 35 KB | 53 KB | 0 KB | 139 KB |
| jude | 31 KB | 51 KB | 67 KB | 79 KB |
| zahra | 40 KB | 53 KB | 89 KB | 144 KB |
| hassan | 23 KB | 38 KB | 52 KB | 79 KB |
| mira | 41 KB | 89 KB | 41 KB | 104 KB |
| tobi | 34 KB | 52 KB | 72 KB | 64 KB |
| rana | 29 KB | 55 KB | 0 KB | 99 KB |
| leo | 34 KB | 55 KB | 77 KB | 83 KB |
| ines | 42 KB | 70 KB | 96 KB | 136 KB |
| sara | 33 KB | 53 KB | 0 KB | 102 KB |
| ari | 23 KB | 39 KB | 59 KB | 98 KB |

Board with all 24 characters in their own looks: 706 KB (images, before HTTP caching).
Heaviest single look: 89 KB; heaviest studio hair tab: 134 KB.
Previously reported total was 3956 KB for 321 files; the larger payload comes
from whole-body outfit layers and regenerated colourways, loaded lazily (an image
is fetched only when a look uses it). The build tool reports 928 files / 10120 KB
for the shipped illustrated assets.

## How to test locally
`npm run build:demo`, then serve `dist` with Wrangler Pages (`npx wrangler pages
dev dist --ip 127.0.0.1 --port 8788`) and open http://127.0.0.1:8788/. Earned
rewards are tried on through the fictional demo tools. Rollback tag:
`checkpoint/pre-compositing-rework`.
