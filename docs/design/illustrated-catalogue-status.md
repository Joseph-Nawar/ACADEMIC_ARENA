# Illustrated Character Studio V2: integration status (2026-11-28)

Branch `art/illustrated-intake`. It is local only: nothing is deployed, merged
or migrated on any hosted database. It builds on Release B (`4769a18`) and
the approved production-art PoC (`a5ef79c`).

## 1. Artwork audit

The handoff has 126 images. Each one has a stable id, measurements and a class
in `artwork-inventory-2026-11-28.json`, produced by
`node scripts/art-intake/audit.mjs`.

| Class | Count | What it is |
|---|---|---|
| Production-compatible | 9 | The original 3D characters, byte-identical to `assets/characters` |
| Mechanical preparation | 17 | 11 new characters (framing and portraits done), 3 scenes, 3 frames |
| Alignment or masking | 4 | Omar's textured crop, swept waves, denim, hoodie: registered and slotted (§2) |
| Thumbnail only | 72 | Catalogue icons (hair, headscarf, garment, accessory) and 4 accessory masters, not fitted to any pose |
| Design reference | 12 | Outfit references (other identities or poses), presentation sheets |
| External correction | 12 | Three Elite varsity edits and the Podium edit (they don't line up); 4 characters off the cast plan; 4 icons (a "U" letter mark, sheet fragments) |

**Character checks against `character-cast-expansion.md`:**

- All 15 identities are present, and every aid is visible:
  - wheelchair: `zahra`;
  - cane: `hassan`, framed lower to keep it in shot;
  - forearm crutches: `ari`;
  - prosthetic hand: `ines`;
  - hearing aid: `rami`.
- Mira's vitiligo is visible.
- **Flagged:**
  - Salwa, Amani and Ines read medium brown, and Ari light-medium, where the
    plan says deep brown. Only Kofi, Tobi and Zahra are deep-skinned, against
    7 planned.
  - Ari's outfit and crutch colour differ from the plan.
  - The 7 full-body deliveries were cut to the upper-body framing. Their heads
    are a little smaller than the original nine's.
- **Edge quality:** the new figures have cleaner edges than the production
  originals (light halo about 0 % against 15–25 %). No painted checkerboards.

## 2. Interchangeability (Omar, 3 hairstyles × 3 outfits)

`node scripts/art-intake/interchange.mjs` writes
`art-intake/interchange/omar-3d/index.html`.

**Method:**

1. Each variant is registered to `omar-3d.png` by scale and offset only.
2. Each layer is clipped to a disjoint slot:
   - hair slot: above the chin, minus the face;
   - outfit slot: below the chin, minus the face;
   - face core: always the production face, drawn last with a 3 px feather.
3. Fitting metadata hands the original curl tips (forehead, jaw) and the hair
   beside the neck to the hair slot.
4. Lighting is colour-matched on the face.

**Registration:**

| Variant | Residual | Result |
|---|---|---|
| Textured crop | 9.6 | Used |
| Swept waves | 8.9 | Used |
| Denim jacket | 12.0 | Used |
| Sage hoodie | 13.4 | Used |
| Elite varsity, alt, alt2 | 41.3, 44.6, 39.6 | Rejected: redrawn person |
| Podium outfit | 69.5 | Rejected: full-body re-pose |

**Result:**

- All 9 combinations compose cleanly at full size and at 56 and 40 px.
- Default + default reassembles to exactly the production image (residual 0).
- **Known faint artefacts at 500 % zoom, invisible at display size:** a little
  brow shading on the textured crop, and a 2 px notch below the left earlobe
  on the textured crop.
- **Limits:**
  - Long hair over the shoulders will need a front hair layer.
  - A new character can only use these layers after its own fitted variants
    exist.

## 3. What is integrated (reusing the V2 infrastructure)

- **Catalogue:**
  - an optional `character` field: 24 bases or `none`, free; omitted means
    `none`, so earlier V2 looks stay valid;
  - three free tops: College jacket, Denim jacket, Puffer vest.
  - The DB catalogue block is regenerated in the unmerged Release B
    migration.
  - The new append-only migration `202611280001_character_library_3d.sql`
    extends the five character-key constraints and the classic save function
    to 24 keys.
- **Rendering:** `assets/avatar-v2/illustrated.js` wraps the shared renderer.
  - The studio, podium, top ten and Campus Wins draw illustrated looks with
    no other change.
  - Output is CSP-safe SVG of same-origin images listed in the generated
    manifest.
  - Character `none` still draws the B1 figure.
- **Studio:**
  - Character comes first: 24 free characters, or "build your own".
  - For a 3D character, only categories and options with fitted art appear.
  - The wardrobe shows items without art as "not drawn for this character
    yet".
  - Choosing a character stores its own hair, clothes and aids, so the saved
    look is truthful.
- **Rewards:**
  - Ownership, granting and persistence are unchanged; the database tests
    prove it.
  - Earned scenes and portrait frames work on every character.
  - The rank crown stays a separate board element; frames never appear on the
    full figure.
- **Comic Original:** the original nine keep it. The 15 new characters show
  their 3D art in its place (deferred, and stated in the code and tests).

## 4. Catalogue completion (functional = equippable with fitted art)

| Target | Functional now | Artwork concept only | Note |
|---|---|---|---|
| 24 base characters | **24** (3D) | — | Comic deferred for 15 |
| 16 hairstyles | **3** (Omar) | 12 hair icons | Each other character shows its own hair |
| 8 hair colours | **8** (Omar's 3 styles) | — | Offline recolours keep shading |
| 12 everyday clothing designs | **3** (Omar: College, Denim, Hoodie) | 12 garment icons, 6 outfit references | Plus each character's own outfit |
| 8 clothing colours | **8** (College, Hoodie), 4 (Denim), 3 (Zein's sweater) | — | |
| 5 headscarf styles | 5 styles **as characters** (wrap, sport, turban, khimar, shayla); **4** colours of Habiba2's scarf | 5 headscarf icons | Not interchangeable layers yet (Template B in request 2) |
| ≥ 24 accessories | **0** fitted | 36 icons + 4 masters | Request 2 §3 |
| Elite / Podium / Champion | Scene and portrait frame for each, plus badges | Reward garments, medal, laurel, caps, kicks | Garments are launch blockers (request 2 §1) |
| Portrait frames | **3** | — | CSS glow, off under reduced motion |
| Unlockable backgrounds | **12** scene options: 3 painted (Campus, Night, Champion hall), 3 gradient rewards, 6 flat | — | |

## 5. Size and performance

- **Shipped illustrated assets:** 100 files, about 1.9 MB in the repo.
  - Omar layers are ≤ 30 KB each.
  - Each character has a compressed full figure (≤ 90 KB) and a portrait
    crop (≤ 25 KB).
  - Scenes are ≤ 135 KB; frames ≤ 34 KB.
- **Fictional demo board** with 5 illustrated and 5 classic looks: 46 images,
  **1.1 MB**.
  - Before this change, the hidden classic picker downloaded every full Comic
    figure at page load: 3.8 MB for 9 characters, and 7.1 MB once 24 existed.
  - Its images are now lazy.
- **Studio:** choosing Omar's hair and outfit with every option thumbnail
  loads 8 more images, 91 KB.

## 6. Tests (local)

| Suite | Result |
|---|---|
| `npm test` | 150/150, including the new `illustrated.test.mjs` and updated asset and allowlist gates |
| Browser smoke, Chromium | PASS |
| Browser smoke, WebKit | PASS |
| `npm run check:security` | PASS |
| pgTAP | 14 files, 558 tests PASS, including the new `v19_character_library_3d.test.sql` |
| Live M2+M3 suite (`npm run test:m2:local`) | 50/50 PASS (49 integration, including Release A sync and B2 V2/rewards, plus the lifecycle gate) |

No security test was weakened. Three tests were updated to read the newest
definitions:
- the allowlist test reads the newest save function;
- the asset gate skips Comic files only for the explicit deferred list;
- the required-field test allows exactly the one optional field.

## 7. Remaining blockers before hosted staging

1. **Artwork (request 2 §1):**
   - fitted Elite, Podium and Champion garments plus the laurel;
   - four cast corrections.
2. **Owner approval of each new character image**, and licence provenance.
   The registry records "owner licence review pending".
3. **Release B gates, still paused:**
   - hosted staging migration and the 15-step acceptance run;
   - the consolidated security and UX review;
   - PR with CI on the exact head;
   - release approval.
   The new migration `202611280001` joins that review.
