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

## 4. Catalogue/label accuracy (label sheets A–C) — corrected 2026-12-07 (second pass)
Display names only; stored identifiers and saved appearances are unchanged. Ari's catalogue key `bald` is now shown as
"Close-cropped hair" (per-character `labels` in `looks.json` → `Hybrid.label()` → studio). Ines's native look is now "Braided
ponytail" (stored `cornrows`, shown "Cornrows into a long braided ponytail") and her hair-braids look "Loose box braids", so no
two Ines looks share a name. Tests: `hybrid-preservation.test.mjs` and a Chromium check on Ari's hair options.

## 5. Dina's complete Podium look (reviewed)
The medal hangs on its ribbon against the chest and rests against the held books; the hands and forearm are below it and do not
overlap it, the shading and contact are consistent, and the ribbon passes in front of the book tops exactly as it would if the
medal hangs outside the books. It is baked into the supplied art, so the original supports that depth. Judged acceptable; no
change made (`06_dina_podium/` in the review ZIP). Residual: the ribbon is grey/black rather than the authored navy/white.

## 6. Afro — second finding
After the cape fix, a remaining case: a saved or randomised combination with no picture (Afro + cardigan for Ari or Zahra) fell
to the nearest look by a tie between hairstyle and outfit (both weight 4) and drew another hairstyle (Ari: cropped; Zahra:
braids). Hairstyle now outweighs outfit in the nearest-look fallback, so the chosen hairstyle is kept (85 cases, 0 lost;
13 problems before). Test: "a saved or randomised combination that has no picture keeps the chosen hairstyle". Evidence:
`05_afro/`, reproducible with `node scripts/hybrid/afro-evidence.mjs [rootDir]`.

## 7. Quality gate gap closed
`verify.mjs` now measures the four supplied deliveries (Leo, Jude, Mira Podium; Tariq Elite) directly against their delivered
source using the registration recorded in `deliveries.json` (no fabricated metrics, same thresholds). The report distinguishes
passed / failed / skipped: **165 passed, 0 failed, 23 skipped**; each skip names its reason (17 native-derived looks with no
registration ledger entry, 6 native looks covered by the native checks). Rana's deliberate gold→silver recolour is applied to
the reference by the same function (`silver.mjs`) that made the shipped file. Test: "the quality report accounts for every look…".

## 8. WebKit failure — root cause established: environmental
Symptom: `locator.click … html intercepts pointer events`, and earlier once "The provided value is non-finite". The runner now
dumps console, page errors with stacks, hit-test state and a screenshot on failure (`test-results/failure-*`).
Evidence chain: (1) the target was visible and `elementFromPoint` returned the correct button; (2) a raw `mouse.click` at the right
coordinates did nothing; (3) a mouse listener showed the page receiving (-1082,1195) for a click sent to (100,100) — an affine
distortion of ×1.11 plus offset; (4) the same distortion on a **blank page with no application code**, while Chromium delivered exact
coordinates; (5) at that moment macOS reported `Display Asleep: Yes`; waking the display (`caffeinate -u`) removed the distortion
instantly, and the full WebKit suite then passed repeatedly. It also fails the previous commit identically. Classification: **not an
application defect (current or pre-existing)**; a Playwright-WebKit-on-macOS environmental issue while the display sleeps (this
also explains the on/off pattern over the day). The runner now has a WebKit pointer preflight that fails fast with that exact
cause instead of a 30 s misleading timeout; nothing is skipped, retried or relaxed. Run WebKit under `caffeinate -d`.
The single earlier "non-finite value" page error occurred once and was not reproduced in ~40 later runs; it is probably the same
distorted-coordinate state (a scroll/layout computation fed a bogus point) but that is **unconfirmed**.

## 9. Gates (final)
`npm test` 182 pass; Chromium pass; WebKit pass (display awake); `check:security` pass; `verify.mjs` 165/0/23;
pgTAP 558 pass and live M2/M3 49+1 pass (run earlier this phase; no backend files changed since).
Remaining: ribbon colours differ between baked complete Podium looks; the accepted-alternative flow is intentionally not built.
