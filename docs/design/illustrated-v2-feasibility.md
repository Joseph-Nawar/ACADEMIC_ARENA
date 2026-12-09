# Illustrated V2: keeping the production artwork (audit, feasibility, proof of concept)

Status: proof of concept on branch `art/production-asset-poc`, for owner
approval. Nothing is wired into the app, and nothing hosted was touched. The
procedural experiments stay on `art/character-v2-next` for reference.

## 1. Production asset inventory (the acceptance baseline)

There are 9 characters (`omar`, `mariam`, `youssef`, `amara`, `tariq`,
`habiba2`, `malek`, `nour2`, `zein`), each as a different person in a different
pose:

| File | Format | Size | Used by |
|---|---|---|---|
| `<key>-ink.png` | RGBA PNG, transparent, bottom-aligned, waist or thigh up | 317×495 to 668×829 (varies) | Comic Original studio and board |
| `<key>-3d.png` | RGBA PNG, transparent, 418×418 | 418×418 | 3D Cartoon studio, podium |
| `<key>-face.png` | RGBA PNG portrait crop | 256×256 | Comic portraits |
| `<key>-3d-face.jpg` | JPEG portrait on a peach backdrop | 180×180 | 3D rank thumbnails |
| `<key>-3d-square.jpg` | JPEG on a backdrop | 418×418 | — |
| `<key>-soft/zine/pixel.png` | RGBA PNG | 601×823 | Unused alternate styles |
| `assets/source/3d-family-sheet.png` | Reference sheet | 1254×1254 | — |

Findings:

- **Creation:** finished raster illustrations, imported with the V6 frontend
  (`ad9c74c`).
- **No layered masters in the repository.** The artwork spec says masters
  stay outside it, and none could be found.
- **No shared rig:** every character has its own pose (waving, arms crossed,
  hand behind the head, hands in pockets) and its own framing, so there are no
  common anatomical anchor points.
- **Family mismatch:** `zein` uses a wheelchair only in 3D (the ink `zein`
  stands).
- **Rendering today:** the board picks `<key>-3d.png` for the podium and
  `<key>-3d-face.jpg` for ranks. The studio shows the chosen family. Backdrops
  are a tone behind the transparent art, and stickers are a badge character.
- **Contact sheet:** `test-results/prod-art/production-contact-sheet.png`
  (script `scripts/prod-art-sheet.mjs`).

## 2. Strategies

| | A. Layered rebuild of the art | B. Original art + prepared layers (**recommended**) | C. Offline preparation of new art (inpainting/illustration) | D. Procedural SVG (B1 / art-next) |
|---|---|---|---|---|
| Fidelity to production | Only if re-illustrated as layers by the same hand | **Identical**: the base is the production file (pixel-identical when nothing changes) | High if done with the production images as references and human review | Low: rejected by the owner |
| Independent customisation | Full, in a shared pose | Garment colours, reward editions, scenes, frames; identity through the choice of person | New garments, hair, accessories per base, aligned to masks | Full |
| All V2 options | Yes, eventually | No. Hair, face, skin and body come with the chosen person | Many, per base, as assets are produced | Yes |
| Inclusive support | Yes | As wide as the illustrated cast; expansion per `avatar-artwork-spec.md` | Yes (new cast members) | Yes |
| Reward cosmetics | Yes | Editions + scene + frame now; real reward garments with C | Yes: distinct cuts per base | Yes |
| Storage growth | Layers × poses × families | Small: one layer per garment colour | One layer per garment per base | None |
| 56 px | Crop window | Crop window over the composite (verified) | Crop window | SVG |
| Effort | Very high (a new art programme) | **Low**: tooling done | Medium, per asset; owner-assisted | Done, rejected |
| Licensing | New work: needs a written licence | Original assets, internal edits | Needs a tool licence that allows this use, plus human review of every image | Original code |
| Runtime cost | Static | **Static** | Static | Static |

**Recommendation: B now, with C feeding it.**

- Keep each production illustration as an untouched base.
- Prepare static layers offline: garment colourways, reward editions, and
  later new garments and accessories produced against exported masks.
- Compose them in the browser with stacked `<img>` elements (CSP-safe,
  `img-src 'self'`).
- Portraits are a crop window over the same composite.

## 3. What the proof of concept demonstrates

Page: `poc/illustrated/compare.html`, built by `node poc/illustrated/build-compare.mjs`.

1. **Unchanged original:** pixel-identical to production in both families (0
   differing channel values, checked by the build).
2. **Changed outfit:** Omar's varsity jacket in burgundy and forest, ink and 3D.
   Linework, rib knit, snaps, folds and paper grain are untouched.
3. **Changed hairstyle: blocked by design.** It needs newly illustrated hair
   per base (§5). It is not faked.
4. **Achievement cosmetics:** Elite (navy), Podium (silver), Champion (crimson)
   editions of the signature garment, plus Elite/Podium/Champion scenes and a
   reward ring on the 56 px portrait. The rank crown stays a separate board
   element.
5. **Inclusive:**
   - Habiba's headscarf in lilac, sage and navy, ink and 3D.
   - Zein (wheelchair, 3D) in navy, burgundy and the Champion edition.
6. **56 px portraits** for every case, as crop windows over the composite.

How the layers are made (`scripts/art-prep/`):

- **Masks:** a measured hue cluster per material (`hues.mjs`), gated by
  saturation and lightness, with exclusions.
  - In the **ink** family the face is excluded exactly by a flood fill bounded
    by the ink outline.
  - In **3D** the fill is edge-aware: it grows across small colour steps from
    face seeds.
- **Recolour:** only hue and saturation move; lightness keeps its structure
  around the material's mean, so the shading is the original shading.
- **Deterministic and local:** headless Chromium canvas, no packages, no
  network.

Quality notes, verified at 2–3× zoom (`test-results/prod-art/zoom-*.png`):

- **Clean:** Omar's jacket (both families), Habiba's ink scarf and Zein's
  sweater.
- **Habiba 3D scarf:**
  - The face is clean.
  - A faint 1 px original-colour fringe remains on some scarf edges.
  - For production this needs a hand-refined mask edge (about 15 minutes in
    any editor), because the 3D blush shares the scarf's hue.
- Zein's sweater collar rib keeps its original olive (a separate material).
  It should get its own mask.

Tests: `tests/frontend/illustrated-poc.test.mjs` (4) plus all unit tests,
**130/130**.

## 4. Unresolved customisation categories

- **Bound to the chosen person:** skin, face shape, build, hair style, eyes,
  brows, nose and mouth.
  - Mixing these independently on illustrated art means a combinatorial
    re-illustration (§5), so identity is a choice of person.
  - Nothing is inferred: the student picks.
- **Hair colour:** possible as an offline colourway only with a hand-checked
  mask per base; not done.
- **New garment cuts** (hoodie instead of jacket), hats, glasses,
  hearing/mobility aids on bases that lack them, bags, earrings: these need
  new illustrated layers per base (strategy C).

## 5. Assets required and how to prepare them

**Delivery rules for every base and family:**

- Same canvas size and registration as the production PNG; ideally 2×
  (ink: the file's own size ×2; 3D: 836×836).
- RGBA, layered (PSD or separate PNGs), plus a flattened reference.
- Licence: written permission for university use, modification and public
  display.
- If a generation or editing tool is used:
  - its licence must allow this use;
  - every image must be reviewed by a person;
  - masters are kept outside the repository.

**Recommended production method for new garments and accessories:**

- Take the production image as the reference.
- Use the exported mask from `poc/illustrated/masks/` for the garment region.
- Inpaint or redraw **only that region**, so face, pose and style stay
  identical.
- Deliver the result as a layer clipped to the region.

**Asset counts:**

| Package | Per base and family | For the 18 current bases | Notes |
|---|---|---|---|
| Essentials colourways (offline, no new art) | 10 garment colours × 1–2 materials | about 180–360 layers | I can produce these. Masks first; 3D bases need a hand edge pass. |
| Reward editions (offline) | 3 | 54 | Done here for 5 bases |
| **Reward garments (new art)** | Elite varsity, Podium track top, Champion coat/cape over the base's own pose | 54 garment layers + 18 laurel + 18 Elite band overlays | Inpainting against masks. Brief: Elite = wool/leather varsity, chenille patch; Podium = silver technical track top; Champion = crimson embroidered cape and gold laurel |
| Missing family twins | — | `zein-ink` seated | 1 illustration |
| **Inclusive cast expansion** | Full base in both families | ≥ 18 new people = 36 figures | Already specified in `avatar-artwork-spec.md` (deep skin tones, 6 headscarf styles, textured hair, aids) |
| Hairstyle variants per base (if wanted) | ×N styles | 18 × N | Optional; large |

**Storage:**

- Prepared layers are full-canvas PNGs today: 75–330 KB each (2.3 MB for the
  19 here).
- Cropping each layer to its bounding box and storing it as lossless WebP
  should reach roughly 25–90 KB.
- A visitor loads only the base plus 0–2 layers per character (about
  150–400 KB for a podium of 3).
- The repository grows by roughly 15–30 MB for the full colourway and
  reward-garment set. That is within Cloudflare Pages Free (20,000 files,
  25 MB per file).

## 6. Interface and model preservation

- **The V2 config schema, validator, BFF, database and ownership rules do not
  change.**
- The illustrated renderer takes:
  - the student's existing classic base (`character_key` + `family`, already
    stored next to the V2 config);
  - their **validated** V2 config, from which it reads the colour fields
    (`topColor`, `headwearColor`), reward items (edition) and `backdrop`
    (scene).
- Reward semantics are unchanged: the Elite, Podium and Champion collections
  select their edition, garment, scene and frame.
- Fields with no prepared art for the chosen base show "not available for
  this character" in the studio. They are never silently dropped from the
  catalogue.
- Unprepared combinations fall back to the untouched original, which a test
  enforces.

## 7. Plan after visual approval

1. **Production masks** for all 18 bases. I prepare these; the 3D edges get a
   hand pass.
2. **Colourway and edition layers** for all bases: cropped WebP, a manifest,
   and an asset test (registration, size, provenance).
3. **Wiring:**
   - an illustrated renderer behind the existing `character_studio_v2` switch;
   - the studio shows per-base availability;
   - the board and Campus Wins use the composite and crop windows.
   - No schema change.
4. **Owner-assisted art:** reward garments and laurel/band overlays via masks;
   the `zein-ink` seated twin; the inclusive cast per the spec. Each ships
   after review.
5. **Then the outstanding B3 gates:** hosted staging, the security review,
   full regression, PR and CI.

## Risks

- Identity customisation is a choice of person, not independent mixing.
  That is the price of keeping the illustration quality, and the owner should
  confirm it.
- 3D masks around faces need a human edge pass.
- New illustrated garments depend on external art production and its
  licence.
