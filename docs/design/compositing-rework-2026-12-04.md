# Compositing rework — pilot checkpoint (2026-12-04, local only)

Status: **pilot only** (Mariam, Nour2, Mira). The other 21 characters still use
the previous delta-layer outfits and are **not** visually approved.

## Root cause of the two reported failures
- Outfits/rewards were "delta layers" (pixels that changed versus the original),
  composited over the full original image. A delta cannot erase the old garment
  (red-orange sleeve remnants under the cream cardigan) and carries re-render
  noise (denim/printed-shirt fragments over the hoodie with the lanyard).
- Native accessories (headphones, lanyard) were embedded in the base art, so
  "None" and "Headphones" looked the same.
- Omar's slot model avoids both: disjoint hair/top/face/neck layers, so a garment
  replaces its region instead of overlaying it.

## New pipeline (data-driven per character)
- `roster-bodies.mjs`: whole-body replacement garments plus a native `head.png`
  (own hair removed by colour-reference growth, protect ellipses, closing).
- `roster-neck.mjs`: lanyards and headphones cut with annotated polygons/ellipses
  plus material rules (additive cosmetics change nothing else).
- `canvas.mjs`: `cutout`, `hairMean`, `despeckle`, `headSwap` hair options.
- `illustrated.js`: `replaceTop` draws the replacement body instead of the original.
- Combinations that cannot be made coherent are held, not deleted:
  Mira hair.braids / hair.wavylong, Nour2 hair.braids / ponytail / bun.

## Not done yet
Rewards (varsity, medal, cape, pin) for pilots still come from delta layers;
rollout to 21 characters; per-character audit sheets; automated visual
regression checks; refreshed coverage report.

Evidence: `docs/design/evidence/compositing-2026-12-04/after/` (studio size).
