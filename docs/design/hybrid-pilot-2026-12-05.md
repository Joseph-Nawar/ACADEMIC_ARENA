# Hybrid appearance pilot (Ines, Leo, Mira) — 2026-12-05

Branch `art/hybrid-pilot` (from `art/roster-intake` f46be55). Local only: nothing pushed, merged or deployed. No new image generation, no runtime AI, $0.

## Research principles (LPC generator, hackrew, DiceBear, avataaars, Ren'Py layeredimage, Monogatari)
- Paper-doll systems **author** every part against one shared body/coordinate frame, with slot, z-order and compatibility metadata; a validator rejects parts that don't fit. Recolouring is done on authored palette masks, not guessed.
- Our 171 images are independently generated flat illustrations: no shared frame, no occlusion-free layers. Recovering parts from them (the extract/mask/halo route) cannot reach authored quality — the defects are missing pixels, not tuning.
- So: treat each complete illustration as the unit of truth, put the compatibility rules in a declarative manifest (what a picture depicts, what may be added on top), and refuse combinations that have no verified recipe.

## What was built
- `scripts/hybrid/looks.json` (declarative source) → `scripts/hybrid/compile.mjs` (offline: registers each source PNG as 418px WebP q84 ≈ 23–42 KB, emits `assets/avatar-v2/hybrid-manifest.js`).
- `assets/avatar-v2/hybrid.js`: one pure resolver (`resolve`, `fit`, `layers`, `patch`). `illustrated.js` renders whatever it resolves, so studio, leaderboard, podium, Campus Wins and head/face/portrait crops all show the same picture (checked: every context returns the same single look image).
- Studio: new **Looks** category (complete-look cards, lock/rarity on reward looks). Options that exist only inside another look are shown disabled with a preview of the partner look and the reason. A banner appears when a saved appearance has no exact picture (nearest look shown; never offered as a choice).
- Additive layers: the already-shipped medal and elite-pin art, only on looks that don't draw a neck item or back item themselves. No recolour is shipped (see below).
- Tests: `tests/frontend/hybrid-looks.test.mjs` (every look self-resolves exactly, validates against the shared catalogue, files exist and stay <60 KB, linked options never approximate). `npm test`: 168 pass.

## Measurements
| | Ines | Leo | Mira |
|---|---|---|---|
| Complete approved appearances | 10 (7 + 3 reward) | 6 (5 + 1 reward) | 6 (5 + 1 reward) |
| Independent hair/outfit axes | 2 (hair ×4, outfit ×4, each varied alone) | 0 (hair+outfit linked ×4 looks) | 0 (linked ×4 looks) |
| Verified hair×outfit combos | 7 | 4 | 4 |
| Unsupported by current art | 9 (every non-native hair × non-native outfit) | pairs of hair and outfit across looks (e.g. bun + sweater) | same |
| Additive accessories (medal, pin) | 2 on 7 looks | 2 on 4 looks | 2 on 4 looks |
| Glasses/earrings/neck | none independent (bundled in "accessories" look) | bundled look | bundled look |
| Rewards | medal, varsity, coat as complete looks | coat (cape+medal+pin bundled) ; Elite = additive pin | same |
| Look files total | 353 KB | 174 KB | 192 KB |
| Payload per view | one 30–42 KB image (+ ≈ few KB additive) | 26–34 KB | 23–41 KB |

Manifest 8.6 KB for all three. Complexity: resolver ≈ 130 lines + compiler; the old compositor needs per-character masks, halo tables and layer ordering (the RC doc lists them) — per-character hand work is gone.

## Comparison with the release candidate
`evidence/hybrid-pilot-2026-12-05/pairs/` — studio-size pairs, left = RC, right = hybrid; `sheets/` — all looks per character.
- Ines: no old braids mixed into new styles (RC cardigan shows a stray hair strip at the left edge; hybrid is a clean single picture). Prosthetic hand, thumb and cuff stay coherent.
- Leo: RC sweater shows jagged old-hair/garment fragments at the neck and strap; hybrid has none.
- Mira: accessories look is the finished picture; no foreign clothing pixels. Hair tone differs from RC's (RC darkened it), as expected of complete pictures.
- Known flaw: on Leo's denim look the additive medal overlaps the camera hand (plausible but not authored). Fix = drop `neck` additive for that look (one manifest line).

## Semantics change for owner decision
1. Hair and outfit become **linked** for Leo and Mira (and cross-axis combos for Ines are unavailable). The UI says so; nothing is silently swapped.
2. Champion coat on Leo/Mira bundles cape + medal + pin in one picture, so it needs the Champion entitlement only; medal/pin entitlements aren't separately checked for that look.
3. Saved legacy looks with no exact picture render the nearest look + notice.

## Not done / unsolved
- **Recolouring**: not shipped. Safe garment recolour needs clean garment masks; `recolour.mjs` is a stub. Real alternate colours exist only where a picture exists (Ines sage). Hair recolour: unsolved without hair mattes.
- Independent glasses/earrings/necklaces: only bundled looks, because no clean accessory layers exist.
- SAM2 / Qwen-Image-Layered / Stable-Layers: not run. Hardware is an M5 with 16 GB unified memory, no CUDA; Qwen-Image-Layered (≈20B) does not fit, and SAM2 would only give masks, not the occluded pixels that cause the defects. Not justified for this problem.

## Recommendation and cost
Use the hybrid as the base: complete-look wardrobe (this pilot) plus optional additive pins/medals. Quality is clean by construction. For wider variety the smallest viable addition is **authored art, not extraction**: per character, ~4 more complete looks (hair×outfit pairs) = 4 generations each, or 1 authored transparent accessory layer per item on a shared pose. Roster migration (24 characters): ≈ 20 min per character of looks.json authoring + compile; ≈ 0.4 MB per character; no engine work. Not started, pending owner review.

Run: `npm run build:demo`, serve `dist`, studio → Looks.
