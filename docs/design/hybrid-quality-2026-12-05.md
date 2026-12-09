# Source-quality investigation and hybrid extension (Mariam, Jude, Tariq) — 2026-12-05

Branch `art/hybrid-pilot`, local only. Nothing pushed, merged, deployed or migrated. No image generation, no runtime AI, $0.
Evidence: `docs/design/evidence/hybrid-quality-2026-12-05/`. Demo: hybrid `http://127.0.0.1:8789/`, release candidate `http://127.0.0.1:8788/`.

## 1. Controlled comparison (same 458 CSS px box, same Chromium, devicePixelRatio 2 = 916 device px)
A original 1254 PNG drawn directly · B production chain (registered 418 PNG → WebP q84) · C hybrid resolver in the app · D existing modular compositor. "C old" = the previous hybrid (418 WebP), "C2" = the corrected pipeline below.
Sheets: `ABCD-jude-sweater.jpg`, `ABCD-jude-denim.jpg`, `ABCD-tariq-overshirt.jpg`, `ABCD-mariam-blazer.jpg`, close-up `zoom-jude-neck-A-C-C2-D.jpg`, controls `controls-zein-omar.jpg`.

| Defect | Stage that introduces it |
|---|---|
| Soft, blurry whole figure, mushy headphone/backpack/sweater detail (B and old C) | **Resolution**: the intake registers every 1254 px source into a 418 px frame with a canvas resample, then ships 418 px WebP. A 458 CSS px stage on a Retina screen needs 916 px, so the browser upscales 2.2×. Edge energy retained vs the 1254 reference: 62–77 % (S1/S2), 87–95 % for a direct 836–920 px derivative. |
| Dotted garment outlines, stair-stepped silhouette, holes, detached blocks, dark hair patches, wrong hair colour (D) | **Structural masking**, not resolution: the modular path cuts garments out of the figure with colour-threshold masks and subtracts halos at 418 px, which leaves hard 1-bit alpha steps and fragments. It is present in D only; A, B, C show a clean silhouette. Raising resolution would not repair it. |
| Wrong hairstyle in D (Tariq overshirt keeps the bun) | **Architecture**: hair is not part of the modular outfit swap, so "the closest" modular appearance differs from the approved picture. |
| New holes, halos, fragments from encoding | **None measured**: see section 3. |

Controls: Zein (modular) is mostly clean (a chin shadow block, darker hair) and Omar (hand-authored layers) is clean — consistent with masking quality depending on how each outfit was cut, not with the renderer.

## 2. Image-processing audit (what was checked, what was found)
- Source: 1254×1254 RGBA, 8-bit. Alpha is 0 outside the figure and 253 (not 255) inside: ~99 % opaque, only 1–2 % genuine antialiased edge. Corner pixel is fully transparent (valid cut-out, no re-segmentation needed).
- Chain before: 1254 → canvas affine into the 418 frame (`registerEdit`, similarity transform recorded in `docs/design/roster-intake-ledger.json`, scale ≈ 0.34) → 418 PNG (≈180–200 KB) → WebP q84, alpha q92 (19–26 KB) → SVG `<image>` in a 418-unit viewBox → scaled ×2.19 by the browser. Resized twice (canvas, then display) and never above 418 px.
- Studio uses the same 418 art for the stage, the cards and the board (no separate thumbnail set), so the stage had no hi-res path at all.
- Alpha: straight alpha throughout; WebP lossy+alpha shows no measurable holes/halos (section 3). The canvas path (getImageData) is premultiplied and quantises low-alpha colour; that is the likely source of faint edge fringing in S1 but it is small beside the resolution loss. Hard thresholds exist only in the modular masks (D).
- Not an issue found: SVG clipping, Canvas backing (studio is SVG, not Canvas), interpolation (browser default bilinear). Device pixel ratio is the multiplier that exposes the 418 px limit.

## 3. Pipeline now (`scripts/hybrid/`)
- `derive.mjs`: applies the recorded registration **once**, straight from the original 1254 px PNG, with libvips' alpha-aware Lanczos resize. Alpha ≥ 248 → 255 and ≤ 4 → 0 (removes the 253 haze; real antialiasing is untouched).
- Size profiles (made once per look by `compile.mjs`): **image** 920 px WebP q86 (studio stage, 2× Retina; 52–112 KB, median 78); **thumb** 320 px q80 (cards, small figures; 12–21 KB); **portrait** 320 px crop q84 (boards, pickers, head/face crops; 15–27 KB). The renderer picks the profile by context (`full` → image, `torso/legs/small` → thumb, `portrait/face/head` → crop). Additive layers still draw over the thumb/image.
- Sweep (836/1024/1254 px × q80–92): quality barely moves edge energy (84–93 %); size is what matters, so 920 px q86 was chosen as the cheapest setting that is sharp at 916 device px. The old 40 KB per-layer budget does not apply to complete studio art; the test now budgets per view.
- `verify.mjs` → `quality.json` and `tests/frontend/hybrid-quality.test.mjs`: every shipped 920 px look vs a lossless reference of the same source. 38 looks: max RMS 2.86 (0–255), **0 holes, 0 spill, 0 new detached fragments**, max edge error 2.5. Cropping: registration puts every subject inside the frame (same framing as before).
- `audit.mjs` → `stage-audit.json` (S1/S2/direct 836/1254, per stage).

## 4. Sizes and payload
Input 1254² RGBA PNG (1.2–1.9 MB). Intermediate (old) 418² PNG, 180–200 KB. Final: 920² WebP 52–112 KB, 320² WebP thumb and crop.
Measured downloads per interaction (Playwright, DPR 2; hybrid vs previous modular renderer):
| Step (Jude) | Hybrid | Modular RC |
|---|---|---|
| select character | 31 KB, 1 file | 34 KB, 2 files |
| open Looks / Outfit tab (cards) | 84 KB, 5 files | 48 KB, 3 files |
| choose the wavy-bob + sweater look | 84 KB, 1 file | 26 KB, 4 files (after cards) |
| portrait frame | 21 KB crop | 0 (cached) |
Tariq: select 20 KB, cards 76 KB, choose look 52 KB, portrait 15 KB (RC: 30, 34, 0, 0). So one student's interaction costs roughly 150–250 KB of art, a little more than the modular path and far under the 400 KB per-view limit, with all pictures lazy loaded; the whole 38-look library is 4.8 MB on disk but never loaded together.

## 5. Hybrid prototype: Mariam, Jude, Tariq added (6 characters now)
| | Mariam | Jude | Tariq |
|---|---|---|---|
| Complete looks (incl. native) | 10 | 6 | 6 |
| Independent axes | outfit and hair, each alone | none (hair+outfit linked) | none (linked) |
| Verified hair×outfit combos | 7 | 4 | 4 |
| Additive extras kept | medal on all 9 non-reward looks | Elite pin on 4 | medal on 4 |
| Held / unsupported | 9 cross hair×outfit combos | cross hair/outfit pairs; medal | cross pairs; pin |
Jude's wavy bob + burgundy sweater is shown exactly as the approved illustration (`Wavy bob · Crew sweater`).
Not migrated: Jude's catalogue hair "quiff" is the native look; "locs + overshirt" and "buzz + denim" are complete looks. Hair-colour and garment-recolour swatches are not offered for hybrid characters (unsolved, see below).

## 6. Additive cosmetics review (every look × extra, studio size)
`additive-extras-*.jpg`. Findings and fixes: the donor **medal** drapes over a prop held in front of the chest on **Leo (camera), Jude (laptop) and Mira (crossed arms)** → removed for those three (this also removes Leo's medal-over-camera-hand case). The **pin** lands on the shoulder strap for **Tariq** → removed there. Medal/pin on Ines, Mariam, Tariq (medal) and the pin on Jude, Leo, Mira sit on the garment and leave other pixels unchanged. The podium medal for Leo/Mira/Jude now exists only inside the Champion look (bundled cape+medal+pin) — a **reward-semantics gap**: a complete "native + medal" picture would restore it (1 generation each).

## 7. Remaining limitations
- **Native look is still 418 px** for all six pilot characters (the default and the ponytail/hoodie look). Their original native artwork exists only at 418 px for Mariam/Tariq/Zein; Ines, Jude, Leo and Mira have 1024×1536 deliveries but no recorded crop to the production framing (an automated fit did not match closely). The default picture is therefore visibly softer than the 920 px looks. Fix: supply or locate the native 1254 px illustrations (already generated, no new art), or record the crop.
- Additive medal/pin are 418 px layers over a 920 px picture (small, slightly soft).
- Recolour (garment/hair swatches) not implemented; hair colour of a look is fixed to its picture.
- Registration residual for a few sources (e.g. Jude accessories, 20 vs limit 15) is irrelevant for a complete image but means looks can sit up to a few px apart when switching.
- Modular characters (the other 18) are unchanged and keep their masking defects.

## 8. Recommendation
The corrected architecture is suitable for the remaining roster **for the complete-look wardrobe**: the original illustrations survive intact (no new holes, halos or fragments; sharp at 2×), selection semantics are honest, payload per view is measured and acceptable, and the compile + verify steps are mechanical (≈ 3 min per 10 looks). Before migrating: (1) obtain the native 1254 px files so the default look matches; (2) decide the semantic changes (linked hair/outfit, medal bundled in Champion for Leo/Mira/Jude, no independent recolour); (3) keep the additive set to pins/medals proven per picture. Estimated work for the remaining 18 characters: ≈ 1 h each for looks.json authoring + visual review of extras, no engine work.
