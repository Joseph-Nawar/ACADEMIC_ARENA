# Artwork request 3: roster customisation (consolidated package)

This is one package for all new roster artwork. Fictional characters only,
and no paid services: the owner produces the edits with ChatGPT image editing,
as for requests 1 and 2. The package:
- the reference images and masks:
  `art-intake/reference-package/08-roster-requests/<key>/` (local, git-ignored);
- every request with its exact file name, catalogue keys, prompt, layer order
  and compatibility targets: `docs/design/artwork-request-3.manifest.json`;
- regenerate both with `node scripts/art-intake/request-kit-3.mjs`.

Why these edits, and why not fewer: `roster-coverage-2026-11-29.md`, section
4. Each edit carries several items in separate regions, which the intake
extracts independently. That brings the total to **115 edits** instead of
about 230.

## How to produce one request

1. Open the ChatGPT image editor. Upload `<key>/<key>-3d.png`, the original
   418 px 3D character.
2. Paint the selection over the magenta area of the named `*.guide.png`:
   `rewards`, `accessories` or `look`.
3. Paste the prompt from the manifest exactly.
4. Download the result. Save it under the manifest's `file` name, for example
   `kofi-3d__rewards__v01.png`, and increase `v01` for every retry.
5. Deliver the files in one folder. The intake registers each edit to the
   original with the same residual limit (15, unchanged) and extracts the
   items. Every item is then inspected at full size, at 200 %, and as 56 px
   and 40 px portraits before it ships.

Every prompt starts with the same preservation block: same face,
expression, skin tone, pose, hands, framing, lighting, style and transparent
background, and only the selected area changes. Mobility aids, the
prosthetic hand and the hearing aid are named explicitly where present.

## Phases (priority order: most coverage per edit first)

| Phase | Edits | Gives |
|---|---|---|
| 1. Rewards | 23 (one per character) | An Elite pin, Podium medal and Champion cape for every character, plus a laurel for 6 more characters. This closes the wearable-reward gap completely. |
| 2. Accessories | 23 | Glasses (or a second frame style where the character already wears glasses), stud earrings where the ears are visible, and headphones (a lanyard where the character already wears headphones) |
| 3. Styles and outfits | 69 (three per character) | Three hairstyles or headscarf styles and three outfits per character. Colours (8 hair, 6 outfit, 6 headscarf) are then made offline with no further generation. |
| 4. Optional | 23 | A second accessory set to reach four accessories everywhere |

**Layer order (per request in the manifest):**
1. cape behind the figure;
2. outfit;
3. neck items over the outfit;
4. hair, or the headscarf over the outfit at the neck;
5. face;
6. hair that falls in front of the outfit;
7. earrings and glasses;
8. crown.

## Every request (catalogue keys; file names and prompts in the manifest)

| Character | A: rewards | B: accessories | C, D, E: style + outfit |
|---|---|---|---|
| mariam | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.wavylong + top.hoodie; hair.bun + top.denim; hair.braids + top.sweater |
| youssef | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.square, earrings.studs, neck.headphones | hair.crop + top.hoodie; hair.sidepart + top.sweater; hair.locs + top.denim |
| amara | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.round, earrings.studs, neck.headphones | hair.puff + top.hoodie; hair.braids + top.denim; hair.bun + top.cardigan |
| tariq | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.round, earrings.studs, neck.headphones | hair.locs + top.denim; hair.crop + top.overshirt; hair.wavylong + top.sweater |
| habiba2 | neck.elitepin, neck.medal, back.cape | glasses.round, neck.headphones | headwear.sport + top.cardigan; headwear.draped + top.tunic; headwear.turban + top.denim |
| malek | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.fade + top.hoodie; hair.locs + top.sweater; hair.sidepart + top.denim |
| nour2 | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.lanyard | hair.ponytail + top.hoodie; hair.braids + top.cardigan; hair.bun + top.sweater |
| zein | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.curltop + top.hoodie; hair.crop + top.denim; hair.locs + top.overshirt |
| kofi | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.braids + top.hoodie; hair.fade + top.denim; hair.afro + top.sweater |
| salwa | neck.elitepin, neck.medal, back.cape | glasses.round, neck.headphones | headwear.wrap + top.hoodie; headwear.draped + top.cardigan; headwear.khimar + top.tunic |
| dina | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.square, earrings.studs, neck.headphones | hair.ponytail + top.cardigan; hair.wavybob + top.hoodie; hair.bun + top.sweater |
| rami | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.fade + top.hoodie; hair.crop + top.sweater; hair.locs + top.denim |
| amani | neck.elitepin, neck.medal, back.cape | glasses.round, neck.headphones | headwear.wrap + top.cardigan; headwear.sport + top.hoodie; headwear.draped + top.tunic |
| jude | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.lanyard | hair.buzz + top.denim; hair.wavybob + top.sweater; hair.locs + top.overshirt |
| zahra | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.afro + top.hoodie; hair.locs + top.denim; hair.ponytail + top.cardigan |
| hassan | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.square, earrings.studs, neck.headphones | hair.crop + top.sweater; hair.buzz + top.denim; hair.curltop + top.hoodie |
| mira | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.lanyard | hair.braids + top.hoodie; hair.puff + top.cardigan; hair.wavylong + top.sweater |
| tobi | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.locs + top.hoodie; hair.fade + top.denim; hair.braids + top.sweater |
| rana | neck.elitepin, neck.medal, back.cape | glasses.round, neck.headphones | headwear.wrap + top.tunic; headwear.sport + top.cardigan; headwear.draped + top.denim |
| leo | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.wavylong + top.hoodie; hair.bun + top.denim; hair.shag + top.sweater |
| ines | neck.elitepin, neck.medal, headwear.laurel, back.cape | glasses.round, earrings.studs, neck.headphones | hair.ponytail + top.denim; hair.locs + top.sweater; hair.bun + top.cardigan |
| sara | neck.elitepin, neck.medal, back.cape | glasses.square, neck.headphones | headwear.wrap + top.hoodie; headwear.sport + top.tunic; headwear.turban + top.denim |
| ari | neck.elitepin, neck.medal, back.cape | glasses.round, earrings.studs, neck.headphones | hair.fade + top.hoodie; hair.curltop + top.sweater; hair.locs + top.cardigan |

## Example prompts

**`salwa-3d__rewards__v01.png`, mask `salwa/salwa-3d.rewards.guide.png`**

> Keep the exact same illustration: same character, face, expression, skin
> tone, pose, hands, framing, lighting, 3D cartoon rendering style and
> transparent background. Change only the selected (magenta) area. Do not
> change identity, body shape or age. Add three achievement items:
> (1) a small round navy-and-gold Elite pin on the upper left chest of the
> outfit, below the headscarf; (2) a silver Podium medal on a navy ribbon
> hanging at the centre of the chest over the headscarf drape, clearly apart
> from the pin; (3) a crimson Champion cape with gold trim hanging behind the
> shoulders and visible at both sides. Keep everything else identical.

**`salwa-3d__scarf-wrap--top-hoodie__v01.png`, mask `salwa/salwa-3d.look.guide.png`**

> (preservation block) Change the headscarf to a wrapped hijab (full coverage
> of the hair and neck, as now) and the outfit to a hoodie with long sleeves
> and a modest fit, keeping the same bag straps, accessories and hands. The
> face area must not change.

## Notes for review

- **Headscarf characters** (Habiba, Salwa, Amani, Rana, Sara):
  - only headscarf styles, never hair;
  - long-sleeved outfits;
  - no earrings (the ears are covered);
  - the Champion reward is the cape, because headwear is one slot.
- **Leo** keeps the bucket hat, so the Champion reward is the cape.
- **No identity changes:** skin tone, body shape, age, mobility equipment and
  the hearing aid stay as drawn. Hairstyles stay in the character's own hair
  colour and texture family.
- **Reward catalogue:** no new catalogue key and no migration. `neck.elitepin`,
  `neck.medal`, `back.cape` and `headwear.laurel` already exist in the
  Elite, Podium and Champion collections.
- **Neck slot:** a student wears one neck item at a time (pin, medal,
  headphones or lanyard), as today.
