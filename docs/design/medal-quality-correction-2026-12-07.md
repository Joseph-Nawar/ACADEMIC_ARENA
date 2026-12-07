# Medal, masking and selection-integrity correction (2026-12-07)

Branch `art/hybrid-pilot`, local only. Evidence: `docs/design/evidence/medal-audit-2026-12-06/` (before/after contact sheets,
mask sheet, label sheets). Fictional data only. No new artwork, no pushes, merges, deployments or hosted migrations.

## 1. Podium medal audit (all 24 characters)
Root cause of the screenshots: the additive Podium medal and Elite pin were 418 px donor layers (low resolution, one shared
shape pasted at one scale, ribbon cut from a different pose, no occlusion), i.e. *low-resolution assets plus incorrect placement
and occlusion*, not damaged masks. Baked source art is untouched.

| Reward appearance | Implementation | Result |
|---|---|---|
| Podium, 9 characters (youssef, amara, tariq, nour2, kofi, rami; pins also leo, jude, mira) | authored vector medal/pin, per-character placement, rendered at 920 px and thumb size (`scripts/hybrid/medals.mjs`, `medals.json`) | polished silver medallion, navy/white ribbon, sharp edges; erased where a prop is in front (Nour2 headphone cups, Kofi notebook) |
| Podium, complete looks (Leo, Jude, Mira, Ines, Mariam, Rana, others) | complete approved illustration (baked) | kept; Rana's gold medal neutralised to silver (`silver-fix.mjs`) |
| Elite pins, Champion capes/medals | baked or authored as above | reviewed, acceptable |

Known limits (reported, not hidden): ribbon colours differ between complete Podium looks (grey/black, blue/white, purple) because
they are baked into delivered art; Dina's complete Podium look has the medal over the held books in the source art.
Ines and Mariam have no additive medal (complete look used).

## 2. Masking and compositing audit
Reviewed every colour patch over the real composition (`mask-sheet.mjs`, 36 tiles). Leaks found and corrected by restricting the
mask, not by returning to extraction: Jude native/sweater and Leo sweater (colour on skin/print) and Amani and Habiba2 sport
scarf (reaching tote print/skirt, two-tone) – those five patch sets are withdrawn so the look keeps its original colour
(test floors 41→36 pairs, 200→175 patches, documented in the tests). Amani scarf zone limited to the head.

## 3. Afro glitch and attribute preservation
Two resolver root causes, both fixed and regression-tested:
1. A look that ignores the outfit (Champion coat) was matched when the student had chosen another outfit plus a cape, silently
   resolving to the coat picture (hairstyle/outfit changed). The cape is now an unavailable-as-extra option ("only drawn as part
   of … in Looks"); the coat is chosen as a look.
2. A look that ignores `topColor` matched any colour, so the whole palette (denim swatches) was offered with nothing drawn.
   Offered colours are now only the picture's own colour or a prepared patch (`colour-avail-audit`: 0 problems in 769 offered swatches).
`resolve-audit`: 0 mismatches over 658 offered single changes. Unit tests: `tests/frontend/hybrid-preservation.test.mjs`
(every offered change keeps all other attributes; Afro stays Afro; cape rule; real colours; overlay files).

## 4. Catalogue/label accuracy (label sheets A–C)
Labels match images except: Ari's catalogue hairstyle key is "bald" while the artwork shows closely cropped hair (key kept so
saved appearances stay valid; picture titles say "original hair"); Ines "Long braids" and "Box braids" are near duplicates.

## 5. Gates
`npm test` 174+5 pass; Chromium browser pass; `check:security` pass; `verify.mjs` pass; pgTAP 558 pass; live M2/M3 49+1 pass.
WebKit: passed on three runs, then fails intermittently at the leaderboard level-tab click ("html intercepts pointer events",
once "non-finite value") – the same failure reproduces on the previous commit `1f90c76`, so it is an environment flake in
Playwright WebKit and not caused by these changes; unresolved.
Not yet closed: delivery-aware visual verification for the four delivered reward looks (`verify.mjs` still skips them for lack of
a ledger entry); an accepted-alternative flow in the studio (currently the option is disabled with the reason).
