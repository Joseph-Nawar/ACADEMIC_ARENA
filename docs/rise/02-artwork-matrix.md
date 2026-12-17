# Artwork and reward compatibility

Computed on baseline `47cb18f` by asking the shipped renderer (`AcademicArenaAvatarRenderer.illustrated.fit`,
[illustrated.js](../../assets/avatar-v2/illustrated.js)) about each item over each character's own native look.
All 1,993 files the renderer lists exist on disk. A catalogue entry alone does not mean artwork exists.

## The five Circuit (Arena Pass) items

| Item | Status | Characters with approved artwork | Evidence |
|---|---|---|---|
| `headwear.circuitcap` | **Missing** | 0 of 24 | no illustrated or hybrid file contains "circuit" |
| `top.circuithoodie` | **Missing** | 0 of 24 | same |
| `back.circuitpack` | **Missing** | 0 of 24 | same |
| `backdrop.circuit` | **Placeholder** | all (flat gradient) | `GRADIENTS.circuit` in illustrated.js; no scene picture |
| `sticker.circuit` | **Missing** | 0 of 24 | no entry in `GLYPH` or `FRAME_FOR_STICKER`, so nothing is drawn |

Only the older code-built vector renderer ([render.js](../../assets/avatar-v2/render.js)) has drawings for them; the 3D
family used by the approved UI does not. **No exclusive Arena Pass reward has verified production artwork.**

## Existing reward items on all 24 characters, with the Circuit apparel for contrast

`✓` verified: drawn over the character's native look. `L` incompatible with that look: a picture exists but only as part of
another complete outfit. `·` missing.

| Character | mortarboard | laurel | eliteband | podiumcap | varsity | podiumjacket | elite | gold | scholarscarf | medal | elitepin | cape | circuitcap | circuithoodie | circuitpack |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| omar | · | ✓ | ✓ | · | ✓ | ✓ | · | · | · | ✓ | · | ✓ | · | · | · |
| mariam | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| youssef | · | L | · | · | · | · | · | · | · | L | L | L | · | · | · |
| amara | · | L | · | · | · | · | · | · | · | L | L | L | · | · | · |
| tariq | · | L | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| habiba2 | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| malek | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| nour2 | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| zein | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| kofi | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| salwa | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| dina | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |
| rami | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| amani | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |
| jude | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| zahra | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |
| hassan | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |
| mira | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| tobi | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| rana | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| leo | · | · | · | · | · | · | · | · | · | ✓ | ✓ | L | · | · | · |
| ines | · | · | · | · | ✓ | · | · | · | · | ✓ | · | L | · | · | · |
| sara | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |
| ari | · | · | · | · | L | · | · | · | · | L | · | L | · | · | · |

Shared assets that work for every character: the `campus`, `night` and `hall` scenes (800×450) and the `elite`, `podium`
and `champion` frames (320×320). They belong to existing collections and are not reassigned to the season.

Resolution variants: slot-model layers on a 418 px canvas (`omar`); hybrid looks at 920 px with `.t` thumbnail and `.p`
portrait variants; classic `assets/characters/*-3d.png` at 418×418 with face crops. 13 characters have a 920 px
`looks/native.webp`: dina, hassan, ines, jude, kofi, leo, mira, rami, rana, salwa, sara, tobi, zahra.

## What the prototypes show

| Tier | Reward | Type | Artwork status |
|---|---|---|---|
| 1, 4 | Kickoff, Showing up | title | provisional (code-drawn) |
| 2, 8 | Spark crest, Ridgeline crest | crest | provisional |
| 3, 6, 10 | Night laps, Sunrise stadium, The summit | scene | provisional |
| 5 | Relay frame | frame | provisional |
| 7, 9 | Ascent cap, Ascent jacket | apparel | **concept only**: labelled in the UI and cannot be worn |

Character pictures are the approved 3D artwork, unchanged (ines, mira, sara, tobi, zahra, leo).

## Consequence for Batch 2

A first season can ship on titles, crests, scenes and frames, which need no per-character art (they still need approval:
today's versions are prototypes). Each wearable garment needs artwork for every character offered it: 24 fitted pictures
per item. That production is not part of this batch.
