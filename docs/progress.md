# Progress notes

Keep short. Newest first.

## 2026-12-20 — Weekly leaderboards (branch `feature/weekly-leaderboards`, in review, production unchanged)

- Migration `202612200001` (additive): complete private rankings per week keyed by account, a live version per week, week-aware
  public read, own-rank read. `scripts/import-week.mjs` reads the official workbook. Week selector on the board; scores stay private.
- Local rehearsal with anonymized copies of both workbooks: Week 5 = 82, Week 6 = 76 (33/25/18); 73 returning, 3 new, 9 absent;
  identities, credentials, characters and Week 5 rows unchanged; repeat, interruption, rollback and backup/restore pass.
- Next (owner): review and merge, then `docs/operations/weekly-leaderboards.md` "First release".

## 2026-12-17 — Arena: Rise accepted on hosted staging (PR #31, not merged)

- Six migrations applied to staging only; preview `pr31-b4f673e` walked through with fictional accounts, 230-student check, both
  engines. All switches off again. Findings (sign-up setting, layout shift) and manual device checks: `docs/operations/rise-staging-acceptance.md`.

## 2026-12-14 — Arena: Rise final acceptance corrections 

- Nameplate below the character; tier bar, carried momentum and archived circuit explained; artwork approval tied to
  exact files; masters optional for builds and tests. No migrations. Switches off.
- History cleanup done (masters removed from branch history, local-only backups). Release PR next; merge with a regular merge commit.

## 2026-12-14 — Arena: Rise Batch 4 (branch `feature/arena-rise`)

- Owner-supplied Ascent artwork integrated, visual refinement, release preparation. No new migrations. Switches off.
- Next (owner): play-through, device and screen-reader checks, then `docs/rise/16-release-plan.md`; approvals:
  `17-approvals.md`. Evidence: `08-verification.md`.

## 2026-12-13 — Arena: Rise Batch 3 (branch `feature/arena-rise`)

- Student experience, provisional Ascent artwork, migrations `202612140001`–`002`, `wrangler` 4.171.0. Switches off.
- Evidence: `docs/rise/08-verification.md`; launch and demo: `14-student-experience.md`; next: `15-artwork-and-release.md`.

## 2026-12-12 — Arena: Rise Batch 2 (branch `feature/arena-rise`)

- Migrations `202612130001`–`004`, staff imports and Staff Desk section, private student API, all behind five switches
  that are off. No student screens. Evidence and limits: `docs/rise/08-verification.md`; guide: `10-operator-guide.md`.
- Before real use: institutional attendance authorisation, policy and artwork approval (`docs/rise/09-open-questions.md`).
  Nothing applied to any hosted project.

## 2026-12-12 — Arena: Rise Batch 1 (branch `feature/arena-rise`)

- Pure progression engine, import contracts, simulator and three loopback-only fictional prototypes. No migration, BFF,
  asset or switch change; nothing under `rise/` enters a build. Arena Pass stays frozen. Index: `docs/rise/README.md`.
- Blocked on owner and institution decisions before Batch 2 (`docs/rise/09-open-questions.md`).

## 2026-12-11 — Campus Wins Release 2 hardened and accepted on hosted staging (draft PR #30, not merged)

- Hardening: recipient privacy controls always available (accepted recognition listable/removable with both flags off); recognition cooldown
  counts from acceptance/response, a decline starts a 30-day cooldown with the same neutral refusal, open ≤3 and ≤5 per 7 days per student;
  idempotent create re-validates recipient/template/note; scoped expiry and a fixed lock order; prompt conversion is a true intersection
  (≤100%, small groups suppressed). Policy: `docs/operations/campus-wins-release-2.md`.
- Evidence: pgTAP 1014, unit 259, live m2 54/54 (incl. real-app UI test), mutations 26/26, concurrency 1–6, upgrade/backup drills.
- Hosted **staging only**: encrypted backup (restored locally, identical counts), migrations `202612110001`–`202612110003`, exact commit on branch
  preview `pr30-46d74ca`, 19-step acceptance passed (`scripts/release2-acceptance.mjs`), all flags back off, fixtures suspended/banned.
  Record: `docs/operations/campus-wins-release-2.md` "Hosted staging acceptance". Production untouched; all gates still apply.

## 2026-12-10 — Campus Wins V2 final visual refinement (PR #29, not merged)

- Owner approved the visual direction; one focused pass, no redesign: mobile Campus Wins first card ~380px from the top (was ~680–890)
  via one-line heading, a single scrolling filter row, a "Reviewed by staff" disclosure and a prominent Share button; Champion/Podium
  cards with stronger character emphasis; quiet "New on Campus Wins" home shortcut (reuses the server-backed unseen state, no new
  requests); pop-ups: Champion a little more prestigious, Podium smaller, button label accurate to the real state (never implies a
  public post that does not exist), pop-up waits while the inbox is open and steps aside (already acknowledged) if it is opened;
  concise empty states with the right action. No migration, BFF, Character Studio, Staff Desk or reward change.
- Screenshot package: `~/Downloads/campus-wins-v2-review/campus-wins-v2-final-refinement-screenshots.zip` (fictional data).
- Note: a local `.dev.vars` (staging secrets, git-ignored) makes `check:security` and the production-mode browser test fail locally;
  keep it outside the working tree (see `docs/operations/campus-wins-v2-staging-acceptance.md` §11).

## 2026-12-09 (later) — Campus Wins V2 Phase 1 verified; hosted staging accepted (draft PR #29, not merged)

- Local: populated upgrade drill, encrypted backup/restore drill (restore now carries the recognition cutoff/config), axe accessibility pass,
  real multi-session R6 concurrency test, visual package. Hosted **staging only**: backup, migrations `202612090001`–`202612100005`,
  exact PR head on a branch preview, 15-check acceptance passed, everything cleaned up, all flags off. Record:
  `docs/operations/campus-wins-v2-staging-acceptance.md`.
- Found/fixed a Release B defect: draft creation failed once the oldest published snapshot had a reward link (`202612100005`).
- Production untouched; G2–G5 still apply. Staging backup: owner machine, `~/Downloads/campus-wins-v2-staging-backup/` (passphrase file beside it; move both offsite).

## 2026-12-09 — Campus Wins V2 Phase 1 complete locally (branch `feature/campus-wins-v2-activation`, draft PR to follow)

- PR #28 merged (`3383d4f`). Phase 1A-2…1D implemented behind flags that all default **off**: recognition core, consent/visibility,
  notifications, feed v3, engagement (off), BFF routes (`12-phase-1-api-contract.md`), student UI. Runbook:
  `docs/operations/campus-wins-v2-recognition.md`. Tests: pgTAP v21–v23, live `tests/m2/v24-*`, `tests/frontend/wins-v3-lib`.
- Nothing applied to a hosted database or deployed. Production gates G2–G5 still apply.

## 2026-12-09 — Campus Wins V2 slice 1A-1: foundation (branch `feature/campus-wins-v2-foundation`, local, not pushed)

- Migration `202612090001_campus_wins_foundation.sql` (not applied to any hosted database): 11 server flags + dependencies, all
  **off**, owner-only (`app_private.operator_set_feature_flag`, audited); `source_kind` on Campus Wins submissions with
  source-specific constraints; the pending index, the 7-day limit, `my_campus_wins` and `public_campus_wins_v2` count/return
  student posts only. No BFF, frontend, reward or Character Studio change; behaviour is identical (upgrade check on fictional data).
- Tests: `supabase/tests/v20_campus_wins_foundation.test.sql` (48), `scripts/verify-campus-wins-foundation-upgrade.sh`.
  Review fixes: the four legacy moderation/reaction RPCs are student-post-only (adversarial pgTAP, 61 cases in v20); restore refuses
  a target with any flag on (`scripts/restore-guard.sql`, drill `scripts/verify-restore-flag-guard.sh`). Backups exclude the two flag
  tables, which keep the target's values (off in a freshly migrated project).
- Planning docs live on local branch `plan/campus-wins-v2` (`docs/campus-wins-v2/`, spec `11-phase-1a-spec.md`). Next: 1A-2 (recognition core), after review of this slice.

## 2026-12-08 — Release B + Character Studio V1: staging done, production gate

- **Owner-approved correction:** Comic Original retired. Stored `ink` is kept and drawn as 3D; Comic files are never shipped.
- **Staging:** deployment `2cccde1c` (`ca25abd`), both migrations applied after a backup, switches off afterwards. Acceptance
  20/22 in one run, check 17 passed on a targeted rerun, check 18 partly verified (`character-studio-v1-release.md` §2).
- **Production untouched.** Rollout and rollback: `character-studio-v1-release.md` §4–§6. The PR is open and not merged.
- **Open:** the JOSEPH drive copy of the backups; the production backup; the university approvals (§6); provenance L1–L8.
  The repository is public, which is the owner's call.

## 2026-12-07 — V1 release preparation (administrative; studio still frozen)

- **Art backup:** `~/AcademicArena-Backups/art-intake-2026-12-07/` (2.1 GB): 4 local `art-intake` copies, supplier ZIPs,
  intake records, a checkpoint git bundle; every file SHA-256 verified after extraction. Still to copy off this disk.
- **Owner visual acceptance** recorded (`artwork-provenance.md` §7). It is not a licence approval: R1–R6 are open.
  Comic origin cannot be established; a safe treatment is proposed (§9, not implemented).
- **Reward policy** presented for approval: `docs/operations/reward-policy-v1.md` (`cosmetic_rewards` stays off).
- **Integration:** one PR, reviewed in two parts; parallel worktrees from `origin/main` (`integration-strategy-v1.md`).
- **Staging script** updated for V1, with a local `--plan` mode and a unit test; not run against hosted.
- Nothing pushed, merged, deployed or migrated. Arena Pass frozen, procedural art hidden.

## 2026-12-07 — Character Studio V1 accepted and FROZEN (local tag `checkpoint/character-studio-v1`)

- **Owner decision:** the current studio is Character Studio V1. No further cosmetic, architectural or interface changes
  until the owner reopens it.
- **Checkpoint:** `docs/operations/character-studio-v1-checkpoint.md` (inventory, tests, provenance, migrations,
  compatibility, rollback). Re-run at the checkpoint: `npm test` 182/182, `check:security` pass.
- **V2 backlog and lessons:** `docs/design/character-studio-v2-backlog.md` (deferred, not V1 requirements).
- **Staging readiness (not executed):** `docs/operations/character-studio-v1-staging.md`. Prerequisites P1–P9 are open:
  artwork and provenance approval, reward policy, read-only migration-ledger check, `art-intake/` backup, branch
  strategy, updating the staging acceptance script.
- **Demo:** `http://127.0.0.1:8789/`. Arena Pass frozen, procedural art hidden. Nothing pushed, merged, deployed or migrated.

## 2026-12-07 — Medal / masking / selection-integrity correction (branch `art/hybrid-pilot`, local)

- **Report:** `docs/design/medal-quality-correction-2026-12-07.md`; evidence `docs/design/evidence/medal-audit-2026-12-06/`.
- **Done:** authored sharp Podium medal and Elite pin overlays (9 characters, occluders), Rana medal silver, resolver fixes
  (no silent outfit swap via cape, no phantom colours), five leaky colour patch sets withdrawn, regression tests.
- **Open:** WebKit browser run flaky (also on previous commit); delivery looks lack ledger verification; baked ribbon colours differ.
- **Demo:** `http://127.0.0.1:8789/`. Awaiting owner review. Nothing pushed, merged, deployed or migrated.

## 2026-12-05 — Hybrid roster migration, colours, coverage (branch `art/hybrid-pilot`, local)

- **Report:** `docs/design/hybrid-roster-2026-12-05.md` (coverage matrix, restricted colours, payload, artwork request);
  evidence `docs/design/evidence/hybrid-roster-2026-12-05/`.
- **Done:** 23 hybrid characters (184 complete looks); garment (30 looks) and headscarf (11 looks) colours as transparent
  material patches over the complete look, independently selectable; 13 hi-res natives; Colours tab; four artwork requests
  (`docs/design/artwork-requests-2026-12-05.md`) with mechanical ingest.
- **Reward artwork ingested (2026-12-06):** Leo/Jude/Mira Podium medal and Tariq Elite varsity looks are live; every character now
  has a wearable Podium, Elite and Champion appearance (Omar modular). Studio offers only prepared colours.
- **Open:** hair colour (masks unclean, left original); 8 characters have no local original for a hi-res native.
  Needs `npx playwright install` after a Playwright upgrade (browser cache was pruned).
- **Demo:** `http://127.0.0.1:8789/`. Nothing pushed, merged, deployed or migrated.

## 2026-12-05 — Source-quality investigation and hybrid extension (branch `art/hybrid-pilot`, local)

- **Report:** `docs/design/hybrid-quality-2026-12-05.md`; evidence in
  `docs/design/evidence/hybrid-quality-2026-12-05/` (A/B/C/D sheets, zooms,
  additive reviews, quality.json). Earlier pilot: `docs/design/hybrid-pilot-2026-12-05.md`.
- **Root causes:** soft figures = 418 px intake resolution shown at 916 device px
  (not a masking problem); dotted edges, holes, detached blocks = modular
  colour-threshold masks (not a resolution problem). Complete originals are clean.
- **Done:** looks derived once from the 1254 px originals (920 px studio, 320 px
  thumb, 320 px portrait crop, WebP); quality gate (0 holes/spill/fragments);
  Mariam, Jude, Tariq added (6 hybrid characters); medal removed where it
  overlaps a held prop (Leo, Jude, Mira), pin removed for Tariq.
- **Open:** native looks still 418 px (need original 1254 px native files);
  no recolour; semantics for owner decision (linked hair/outfit, Champion bundle).
- **Demo:** hybrid `http://127.0.0.1:8789/`, RC `:8788`. Nothing pushed, merged, deployed or migrated.

## 2026-12-04 — Compositing rework: local release candidate (branch `art/roster-intake`, local)

- **Report:** `docs/design/compositing-rework-2026-12-04.md` (root cause,
  architecture, acceptance matrix, held cosmetics, remaining defects, sizes).
- **Done:** all 23 non-Omar characters use complete-replacement outfits, native
  head layers, cut-out accessories and one donor medal; every outfit colourway
  regenerated; Omar's files unchanged; strict visual checks cover 252
  hairstyle x outfit pairings and fail if they do not run.
- **Evidence:** `docs/design/evidence/compositing-2026-12-04/` (24 sheets,
  pairings, before/after of the Mariam and Mira/Nour2 failures).
- **Held:** listed with reasons in the report and `roster-accepted.mjs`.
- **Demo:** `http://127.0.0.1:8788/`. Nothing pushed, merged, deployed or
  migrated; Arena Pass frozen.
- **Next:** owner review of the demo; decide on held items (optional artwork).

## 2026-12-04 — Roster final pass for owner testing (branch `art/roster-intake`, local)

- **Report:** `docs/design/roster-final-2026-12-04.md` (coverage per
  character, remaining gaps A/B/C, test instructions, performance).
- **Done:** copper hair combos held for Tobi, Kofi braids and Zahra bun; Elite
  pin reused for Mira and Leo (all 24 characters now have all three reward
  tiers wearable); worn neck items, bags and capes can be taken off; Arena
  Pass scenes and badges hidden from the pickers; new roster studio browser
  test over all 24 characters.
- **Demo:** `http://127.0.0.1:8788/`; rewards via the fictional demo tools.
- **Arena Pass:** still frozen. Nothing pushed, merged, deployed or migrated.
- **Next:** owner testing of the demo, then decide on glasses, hair-only
  edits and extra outfits (all optional, class B/C).

## 2026-12-03 — Roster intake of 171 candidates, first pass (branch `art/roster-intake`, local)

- **Checkpoint:** `docs/design/roster-intake-progress.md`. Item ledger:
  `docs/design/roster-intake-ledger.json`.
- **Registration:** all 171 sources registered at the unchanged ≤ 15 gate;
  74 pass. Failures are real redraws of faces, hair or bodies.
- **Shipped:** 16 reward overlays for 7 characters (Dina, Habiba, Zahra and
  Zein have all three tiers; Rana, Amani and Sara are partial).
- **Not yet integrated:** passing styles and outfits need per-character slot
  tuning (chin seam and halo, from the Zahra pilot). The combined reward
  split was tried and parked.
- **Gates:** unit, Chromium and WebKit, security, pgTAP 558/558 and live
  50/50 all pass.
- **Arena Pass:** still frozen. No code-built art on any surface.

## 2026-11-29 — Arena Pass frozen; illustrated-only surfaces; roster colourways; artwork request 3 (branch `art/illustrated-intake`, local)

- **Arena Pass frozen:**
  - build switch `ARENA_CONFIG.arenaPass` = false: no tab, panel, keyboard
    route or Seasonal items;
  - implementation, catalogue and database kept; XP stays off;
  - re-enable: `docs/operations/arena-pass-freeze.md`.
- **No code-built figure anywhere:**
  - looks saved with the retired figure render as the approved default or a
    neutral illustrated trophy, cropped from the trophy-courtyard scene with
    no person;
  - saved settings are untouched; the studio offers only the illustrated
    roster;
  - the code-generated competitor SVGs are no longer shipped;
  - browser tests scan the boards, Campus Wins, studio and wardrobe on
    desktop and mobile.
- **Roster colourways** (`roster-colours.mjs`, seeded material recolours,
  inspected at 1× and 2×):
  - outfits ×6 colours: Mariam, Tariq, Zein, Kofi, Salwa, Mira, Tobi, Leo;
  - headscarves ×6: Salwa, Amani, Rana, Sara;
  - Habiba keeps 3 approved colours;
  - 15 attempts rejected, with reasons.
- **Coverage vs targets:** `docs/design/roster-coverage-2026-11-29.md`. Only
  Omar meets every target.
- **Artwork request 3:** `docs/design/artwork-request-3.md`, with the
  manifest and per-character masks, prompts and file names. 115 edits in 3
  phases. Phase 1 (23) gives every character wearable Elite, Podium and
  Champion rewards.
- **Next:** owner review; produce request 3 phase 1; Release B staging gate.

## 2026-11-29 — Character Studio V2: owner visual review corrections (branch `art/illustrated-intake`, local)

- **Owner review:** the mechanics were approved; the visual quality was not. A
  rendering-quality pass followed, with no new art, catalogue, migration or
  reward-model change. Record: `docs/design/visual-review-2026-11-29.md`;
  evidence: `docs/design/evidence/rc2-2026-11-29/`.
- **Fixed:**
  - Hats are solid and cut the hairstyle (SVG mask from a prepared file).
  - Cornrows are no longer offered with brimmed hats.
  - Garment recolours are material-based (OKLab, garment region).
  - Hair colours never touch the brows or jaw.
  - Layer seams and laurel wisps removed.
  - Thumbnails use neutral references.
  - The stage is square for illustrated art (no uncovered band).
  - The unlock message separates earned from wearable.
- **Creation:** new looks start illustrated; the code-built figure stays only
  for students who saved one (editable, never migrated).
- **Provenance:** `docs/design/artwork-provenance.md` (C2PA evidence,
  processing history, OpenAI Terms of Use reference; licence and approvals
  left to the owner).
- **Next:** owner second acceptance review of the local demo; then the
  Release B staging gate.

## 2026-11-29 — Character Studio V2 release candidate: artwork request 2 (branch `art/illustrated-intake`, local)

- **Artwork:** 33 of 35 candidates accepted (residual limit 15 unchanged).
  - Rejected: blazer (19.7) and overshirt (21.8).
  - 24 descriptive filenames were mapped by inspection.
  - Record: `docs/design/batch-3-intake.md`; evidence in
    `docs/design/evidence/rc-2026-11-29/`.
- **Omar (template A):**
  - 11 hairstyles × 8 colours (long styles have a front layer).
  - 9 tops with colourways; Elite and Podium jackets fixed.
  - Champion coat via the cape.
  - Cap, beanie, Elite cap; laurel on every style.
  - 5 glasses, studs, headphones, Podium medal.
  - All 110 hair × outfit combinations inspected. The default look is
    pixel-identical.
- **Roster (bounded):**
  - Laurel on 11 more characters, Elite cap on 8 (eye-anchored transfer,
    inspected).
  - Glasses transfer rejected.
  - No headwear for headscarf characters (one slot).
  - Cast corrections: Salwa, Amani, Ines, Ari v02 (Ari's identity: owner
    to confirm).
- **Studio:**
  - Headwear, Glasses and Extras categories.
  - Head-only thumbnails; rarity frames.
  - Hats that don't fit the hairstyle are shown disabled with the reason.
  - Matrix: `illustrated-catalogue-status.md`.
- **No migration added:** catalogue keys, collections and ownership are
  unchanged. Runbook: `docs/operations/release-character-studio-rc.md`.
- **Tests:**
  - unit 161/161 (11 new);
  - browser Chromium + WebKit PASS (new wardrobe spec);
  - `check:security` PASS;
  - pgTAP 558/558;
  - live M2+M3 50/50 (49 integration + lifecycle gate).
- **Next:** owner review of the art, the Ari identity and licences. Then the
  Release B staging gate, plus the RC acceptance steps in the runbook.

## 2026-11-28 — Illustrated Character Studio V2: first artwork cycle integrated (branch `art/illustrated-intake`, local)

- **Handoff audited:** 126 images, classified in
  `docs/design/artwork-inventory-2026-11-28.json`.
  - 12 need correction: the Elite/Podium Omar edits don't line up, 4
    characters are off the cast plan, and 4 icons have letters or fragments.
- **Omar interchangeability:** 3 hairstyles × 3 outfits compose cleanly from
  disjoint slot layers (residual 9–13). The redrawn Elite/Podium edits are
  rejected (residual 40–70).
- **Integrated, reusing V2:**
  - 24 3D characters; Comic is deferred for the 15 new ones.
  - The optional V2 field `character` and three new tops.
  - `illustrated.js` wraps the shared renderer, so the studio, podium, top
    ten and Campus Wins all draw illustrated looks.
  - Character-first studio.
  - Omar: 3 hairstyles × 8 hair colours, 3 outfits with colourways.
  - Habiba2 and Zein colourways; 3 painted scenes; 3 earned frames.
  - Ownership and reward rules are unchanged.
- **Migrations:**
  - The unmerged Release B migration's generated catalogue block is
    regenerated.
  - New append-only `202611280001_character_library_3d.sql` (24 keys).
  - Nothing is applied to any hosted database.
- **Performance:** demo board load 8.1 MB → 1.1 MB; the classic picker is
  now lazy.
- **Local regression:** unit 150/150, browser smoke PASS on Chromium and
  WebKit, `check:security` PASS, pgTAP 558/558, live M2+M3 50/50.
- **Status and next steps:**
  - Full report: `docs/design/illustrated-catalogue-status.md`.
  - Next artwork: `docs/design/artwork-request-2.md` (reward garments,
    laurel and cast corrections are the blockers).
  - Release B hosted gates are still paused.

## 2026-11-28 — Illustrated V2: artwork intake for externally generated art (branch `art/illustrated-intake`)

- **Owner decisions:**
  - The production-art proof of concept (`art/production-asset-poc`, `a5ef79c`) is approved.
  - Both art families are kept.
  - The procedural directions (`art/character-v2-next`) are reference only.
  - New art comes from the owner using ChatGPT; Claude integrates it.
- **Specifications:**
  - `docs/design/artwork-integration-spec.md`: delivery rules for new characters and for edits.
  - `docs/design/character-cast-expansion.md`: audit of the 9 and 15 new concepts, for 24 in total.
  - `docs/design/art-reference/`: style guides and prompt templates.
- **Tools** (`scripts/art-intake/`, offline, Chromium canvas, no new packages):
  - `check` and `character`: validate, remove a flat backdrop, normalise, cut portraits, register a candidate.
  - `edit`: register an edit to the original, extract the layer, inspection page.
  - `preview`: the real demo build with the candidates.
  - `verify` and `promotion-draft`.
  - All were self-tested on simulated deliveries made from production art.
- **Workspace:** `art-intake/` (git-ignored): reference package, inbox, candidates, edits, preview.
  - Rebuild the package with `node scripts/art-intake/reference-package.mjs`.
- **Status:**
  - No new art has been integrated yet.
  - Production allowlists, migrations and reward semantics are unchanged.
  - The outstanding B3 gates (hosted staging, review, PR) are still paused.

## 2026-11-27 — Release B2: persistence, verified rewards, shared public rendering (branch `release-b/character-studio-v2`)

Status: built and tested locally with fictional data only. Not merged, not
deployed. There is no production or staging migration and no real grant.

- **Database** (migration `202611270001`, additive; switches
  `character_studio_v2` and `cosmetic_rewards` both default to off):
  - V2 config next to the classic look (`active_look`, `revision`). No row is
    converted, and existing public-display choices are kept.
  - Ownership is enforced in the save RPC **and** a table trigger. The
    catalogue allowlist is generated from `catalog.js` and contract-tested.
  - Period-keyed, idempotent entitlements; append-only `reward_events`; staff
    preview / grant / reconcile; audited revocation with a fallback for worn
    items.
  - Public projections `public_level_leaderboard_v4` (the complete V2 look)
    and `public_campus_wins_v2` (issue #25: separate consent, latest look,
    suspended and hidden excluded, a neutral figure otherwise).
  - Fixed: the M2 owner trigger would have moved a row to the caller's account
    on a staff-side update.
- **BFF:**
  - `/api/me/character`: revision-checked saves; refuses tampered bodies,
    unowned items (`403 item_not_owned`) and stale saves
    (`409 character_changed`).
  - `/api/staff/rewards` (+ `/preview`, `/process`), AAL2 admin.
  - The public board and Campus Wins re-validate every look with the shared
    catalogue.
- **Frontend:**
  - The studio has a server store, session-epoch and request-sequence guards,
    and a separate Campus Wins consent.
  - It shows a server status line, a celebration once per real grant, written
    unlock tags, and the header portrait drawn by the shared renderer.
  - Staff Desk has a Verified rewards panel. Arena Pass shows NOT ACTIVE in
    production.
- **Art:** 12 more free items (open abaya, thobe, sweater vest, track jacket,
  pleated trousers, leggings, knee shorts, slip-ons, sandals, tie, lanyard,
  messenger bag), plus an Elite headband and a Podium silver cap, both visible
  on 56 px thumbnails.
- **Tests** (all fictional):
  - pgTAP: 515 checks, 87 new in `v18`.
  - Live BFF: `v18`; `m3-campus-wins` now expects the neutral figure without
    consent.
  - Unit: 126. Browser suite on **Chromium and WebKit**
    (`npm run test:browser:webkit`), including the Staff Desk late-load
    regression.
  - `scripts/b2-local-demo.mjs`: two-browser demonstration against the local
    stack (screenshots in `test-results/b2-demo/`).
- **Found by WebKit and fixed:** the dialog focus trap let focus escape under
  Safari's default Tab order.
- **WebKit-only harness notes:**
  - WebKit applies the CSP's `upgrade-insecure-requests` to `127.0.0.1`, so
    WebKit runs serve Wrangler over local HTTPS.
  - Playwright cannot fulfill a 307 response in WebKit, so the login-redirect
    check stays Chromium-only.
- **Intermittent `process_cleanup` test (corrects the B1 note):**
  - It is not a sandbox flake. On macOS it failed 1 of 6 parallel `npm test`
    runs and 0 of 12 isolated runs.
  - The error is `kill EPERM`, thrown by `scripts/process-cleanup.mjs`
    (`process.kill(-pgid)`) from the test's final `stopProcessTree`. macOS can
    return EPERM instead of ESRCH while the group's last process is exiting.
  - Assertions are unchanged. A fix would treat EPERM as "still exiting" and
    poll again.
- **Owner steps:** `docs/operations/rewards-runbook.md`, including the Week 5
  preview. (Corrected in B3: production Week 5 already has 30 verified links,
  and Release A verified 9 personalized public characters.)
- **Next (B3):** Arena Pass foundation behind a switch; coordinated hosted
  staging gate; release procedure.

## 2026-11-27 — Release B1: Character Studio V2 art engine and studio (branch `release-b/character-studio-v2`)

- **Built (fictional demo only; production behaviour unchanged):**
  - an original modular SVG character engine (`assets/avatar-v2/`): 12 skin tones, 6 faces, 4 builds, 22 hairstyles, 16 hair colours, 8 eye shapes, 10 eye colours, 8 brows, 6 noses, 10 expressions, 10 facial-hair styles, 4 headscarf styles plus a head wrap and hats, makeup and facial details, glasses, hearing aids, a cochlear processor, cane, crutches, a wheelchair (seated pose), clothing, backdrops and stickers;
  - one renderer for full body, portrait, face, torso and legs; the same config draws the studio, the podium and the rank thumbnails;
  - My Character → Create / Wardrobe / Arena Pass, with:
    - undo and redo;
    - randomize (owned and compatible items only) and reset;
    - unsaved-change state;
    - try-on of locked items, which cannot be saved;
    - a reward celebration that respects reduced motion;
    - a Classic/Custom switch, so the classic look is kept;
  - collections: Essentials (free, every identity and access option), Elite, Podium, Champion, plus Scholar and Seasonal, which stay inactive;
  - reward rules `collectionsForPosition`: Top 10 → Elite; Top 3 → adds Podium; first → adds Champion;
  - reference doc: `docs/design/character-v2.md` (coordinates, layers, compatibility rules, provenance); contact sheet: `docs/design/avatar-v2-sheet.html`.
- **Production:** `studio-v2.js` exits outside the demo, so production shows the classic studio. Public rows render V2 only when the server sends a valid `v2` config, and none does yet.
- **Fixed in passing:** `staff.js` could miss the first `arena:session` event if it loaded late (seen as an intermittent missing Staff Desk once more scripts loaded). It now reads the latest session on load.
- **Tests:**
  - `tests/frontend/avatar-v2.test.mjs`: catalogue targets, free identity items, the validator contract, ownership, compatibility, reward rules, every option rendering CSP-safe SVG, a fuzz test, hostile input and provenance;
  - `tests/browser/v2-character-studio.spec.mjs`: desktop and mobile, keyboard, reduced motion, the board, and production hiding V2;
  - `npm test` 120/120 (`process_cleanup` intermittently fails with EPERM; see B2 for the accurate cause); `npm run test:browser` passed twice; `check:security` passed.
- **Next:**
  - B2: additive migration with V2 config, catalogue, entitlements and append-only reward events; server-side validation and equip checks; an extended public projection; a Campus Wins consent projection (#25); the `character_studio_v2` switch.
  - B3: Arena Pass tables behind a switch, the hosted staging gate, the release procedure.

## 2026-11-23 — Release A: public character sync (branch `release-a/public-character-sync`)

- **Cause (production, read-only):** 0 verified account links have ever been approved (no `leaderboard.links_approved` audit event). 27 characters are saved and 21 opted in, `avatar_personalization` is on, and 30 of 30 rows have reviewed defaults. The board therefore shows 0 personalized rows. Save, opt-in, projection, API and caching all work.
- **Fix needed in operations:** approve Week 5 links, per `docs/operations/verified-links-runbook.md`.
- **Code (migration `202611230001`, not yet on production):**
  - `my_character_publication_state()` returns the caller's state: not saved, saved privately, public display off, awaiting staff verification, or public. "Public" is decided by the anonymous projection itself.
  - My Character shows that state and flags unsaved edits.
  - Personalized board rows keep the saved style, backdrop and sticker. Defaults stay 3D.
  - Open board tabs refetch when shown again after a minute away.
  - Staff Desk lists the current links and downloads them as CSV. The preview lists any links an upload would remove, because approval replaces the whole set.
- **Tests:**
  - pgTAP `v17_character_publication_state`;
  - M2 `v17-character-publication`: save, opt-in, link, re-save, replace-all, opt-out, switch, replacement, rollback, suspension, withdrawal;
  - browser `v17-public-character`: desktop and mobile screenshots.
- **Hosted staging gate (2026-11-23):** 31 of 31 checks passed, plus not-saved in a first run. Used a temporary fictional admin (TOTP enrolled through the app) and three fictional students who changed their temporary passwords. Covered: link approval in Staff Desk, signed-out podium and rank 6 on desktop and mobile, a re-save shown on the next load without a new approval, opt-out and opt-in, replacement, rollback, suspension and withdrawal.
  - Afterwards all 7 fixtures were suspended, banned, had their factors deleted, and have 0 live app sessions. The admin was created by owner SQL and its factor was reset through the Auth Admin API between reruns, not through the recovery runbook. Staging has 0 live publications.
  - Migration `202611230001` is applied to staging only.
- **Visual review follow-up (hosted):**
  - My Character now re-asks the server on every visit. Before, an open tab could show an outdated state, including a stale "PUBLIC NOW".
  - An untouched studio now shows a look saved on another device.
  - The hosted re-run passed 35 of 35 checks; its fixtures were cleaned up the same way.
  - A second review (2026-11-24) fixed: an edit made while the status was "CHECKING…" was lost; the link tool joined student numbers mangled by a spreadsheet, accepted paths in other checkouts, and made the version cross-check optional. Added browser tests for the save/sign-out race, that edit, and the open-tab refetch.
  - **Fixture state (checked 2026-11-24):** 3 admins and 12 students, all suspended and banned, 0 TOTP factors, 0 live app sessions. 18 Supabase `auth.sessions` rows remain: the Admin API cannot revoke them. Their access tokens have expired and a banned user cannot refresh.
- **Final release gates (2026-11-25):**
  - `scripts/release-production.mjs verify|migrate|deploy|smoke` refuses to touch production unless the checkout is exactly the reviewed tree, clean, on the current `origin/main`, with every CI check for that commit green. `migrate` must be told the exact migration it expects, and each step asks for a typed confirmation. Tests: `tests/frontend/release-guard.test.mjs`.
  - Hosted staging gate on the final build: 27 of 27, reusing the existing suspended fixtures (no new accounts). It added a separate signed-out browser, an already-open tab picking up a re-save, and an open studio tab after a replacement.
  - Follow-ups filed: issue #24 (72-byte passwords) and issue #25 (Campus Wins consent).
- **New:**
  - `scripts/build-link-csv.mjs`, an offline tool that builds the link file by joining on email or `roster_ref` only;
  - `docs/operations/release-a-deploy.md`, the owner's production steps;
  - `docs/design/campus-wins-character-consistency.md`. Campus Wins snapshots the look at approval and ignores opt-in, which is for V2 to fix. Production has 0 posts.
- **Found (pre-existing, not fixed here):** Supabase Auth (bcrypt) rejects passwords over 72 bytes, but `validNewPassword` allows up to 128. A long new password fails as "password change failed".

## 2026-11-20 — V1.6 student sign-in incident hotfix (branch `hotfix/student-login-lifecycle`)

- **Production evidence (read-only):**
  - 77 student accounts were created once each (77 Auth creates, 0 admin password updates, 0 orphans).
  - Every Auth failure that could be attributed happened on the first sign-in after that student's own password change: one 4 s after it.
  - One student was then locked out by the per-username limit, because their own successful sign-in and password change counted as attempts.
  - The IP limit was never reached (peak 18 per 15 minutes).
- **Fix** (migration `202611200002`):
  - The limiter counts failures only for students: 8 per username and 100 per IP per 15 minutes. Staff keep counting successes, because their TOTP checks share that allowance.
  - Students stay signed in after changing their password.
  - An Auth update with no answer returns "uncertain" instead of "failed".
  - The change form carries a hidden `autocomplete=username` field.
  - Private reason codes go to `app_private.auth_diagnostic_events` (no PII, 7 days, flood budgets).
- **Investigate a failed sign-in:**
  - read the private reason codes, newest first: `select occurred_at, flow, stage, outcome, temporary_password from app_private.auth_diagnostic_events where account_id = (select account_id from app_private.identity_mappings where username_normalized = '<username>') order by id desc limit 20`
  - run it as the owner with `node scripts/hosted-sql.mjs <ref> query "…"`.

## 2026-11-19 — V1.5 pilot fixes

Pilot started: 2 student accounts, `student_sign_in` and `student_provisioning` on; `avatar_personalization` and `welcome_dialog` off.

- **`user-two`'s character (read-only check, no data changed):** account active, password changed, a character is saved. It is not public for three rollout reasons, none of them a bug:
  1. `avatar_personalization` is off;
  2. `show_on_leaderboard` is false (the opt-in box is hidden while that switch is off);
  3. there is no verified link to any Week 5 row (0 links in the current publication).
  The public projection behaves correctly: 30 rows with staff-approved defaults, 0 personalized. The new pgTAP file `v15_avatar_publication_conditions` covers each condition.
- **Account UX fixes:**
  - The password form shows only when it is required or chosen (CHANGE PASSWORD), and needs a confirmation.
  - After a change, the form clears and the dialog says to sign in with the new password (username kept, focus on password).
  - Normal sign-in gives one next action: My Character or Staff Desk.
  - A temporary password reopens the dialog after a refresh.
  - The saved character loads after sign-in and is cleared on sign-out (before, it loaded only at page start).
  - **Bug fixed:** a slow initial session check could overwrite a fresh sign-in, so the header showed SIGN IN while signed in. Session results are now versioned; a failed check is retried; the state is re-checked after a back/forward restore or a long time in the background.
  - New browser spec: `tests/browser/v15-account-ux.spec.mjs` (desktop and mobile).
- **How it works:** rewritten around the Academic Score (start 0, +1 per quiz attended, −1 per warning, normal attendance ±0, ties by total quiz score), with a 5 − 2 = 3 example. Scores stay private.
- **Methodology check:** the Week 5 source workbook ranks quizzes attended, then quiz scores, and has **no warnings column**. The site says so: the subtitle reads "Ranked by quizzes attended, then quiz scores." There is also a Week 5 note. Warning-adjusted boards need approved warnings data. The Level 4 rank 10 is fully tied with rank 11 in the source.

## 2026-11-20 — V1.4 final release pass

- **Board characters.** The original 3D Cartoon cast is back on every board.
  - Each publication gets staff-reviewed default characters. Migration `202611200001` adds `app_private.published_level_row_artwork`: position plus an allowlisted key only, with AAL2 publisher approval and an audit entry.
  - Staff Desk → Board characters can pre-fill from first names in the browser only, flagging unisex and unknown names. It never suggests the headscarf or wheelchair characters. Nothing inferred is stored or sent.
  - New weeks start empty: no carry-over by rank. Rollback restores that week's set.
  - Precedence: student's own opted-in character, then the reviewed default, then a neutral illustration. The podium and thumbnails are always 3D.
- **EUE identity:** a bold text lockup (no approved logo file exists in the repo) and "University of London · Computer Science" in the header.
- **UI walkthrough (local, fictional):** 28 of 28 checks pass. One bug fixed: the publication pickers didn't refresh after a publish.
- **Released** (PR #16, `4bd2f70`). Migration `202611200001` is applied to staging and production (13 migrations), and both sites are deployed. Production rankings were re-verified: one Week 5 version, unchanged hash, no audit writes, all student switches off. **No board characters are approved yet**, so production shows the neutral illustration until staff review Week 5.

### Owner checklist to finish launch

1. **Week 5 board characters** (about 10 minutes):
   - sign in to production as admin;
   - Staff Desk → Board characters → v1 Week 5 → Load rows → Suggest from first names;
   - check all 30 rows: 3 are flagged (2 unrecognised names, 1 unisex) and need your decision;
   - choose the headscarf or wheelchair character only where you know it is right;
   - tick each row, then Approve.
2. **University authorization, in writing:**
   - processing the roster and institutional emails in Supabase (EU region);
   - the private credential-delivery channel;
   - public display of students' chosen characters.
3. **Pilot**, per `docs/operations/student-accounts.md` → Launch sequence: 3–5 students from the private roster through the local CLI, then batches of 25 or fewer, then the welcome dialog.
4. **Official EUE logo**, optional: if the university supplies an approved asset, it can replace the text wordmark.


## 2026-11-19 — V1.3 production polish

- **Anonymous default artwork.** Ranks without a verified, opted-in student character now show original anonymous competitor art (`assets/competitors/`, made by `scripts/generate-competitors.mjs`):
  - faceless hooded figures with no skin, hair, face or religious cues;
  - gold, silver and bronze differ only by colour, pose and emblem;
  - ranks 4–10 use three coordinated thumbnails.
- The public API no longer sends artwork for default rows: they are `{position, name, personalized: false}`. Rank-assigned human presets (`RANK_ARTWORK`) are gone. Student-chosen characters, links, opt-in and opt-out are unchanged.
- **Copy.** Removed:
  - the sidebar development notes;
  - the "draft wordmark" graphic, replaced by a plain-text EUE wordmark;
  - prototype and filler copy.
  How it works is rewritten. "Characters are illustrative until students choose their own." now appears once, under the podium.
- **Student-only promotions** (My Character, the profile chip, character CTA, Share a win, the Signing in section) follow the backend `student_sign_in` switch, so they are hidden in production today.
- No migration, no data change, no switch change.

## 2026-11-18 — V1.2 release gates (PR #14)

V1.2 shipped in PRs #10–#13. Both sites run `main`. Known CI flake: `v12-student-accounts` once hung ("Promise resolution is still pending") and passed on rerun. Older owner checklists further down are superseded by the one below.

- **Hosted staging gate passed** with fictional data and the owner's AAL2 admin. Covered: private link approval, opt-in avatar at the correct position, change and opt-out without republishing, per-version links and rollback. Staging is withdrawn (0 live), and its student switches stay on for fictional testing.
- **Production unchanged** (read-only check). The DB rows, public API and approved Week 5 file share one hash. There are no V1.2 tables, so every student feature is off.
- **Backup route:**
  - The direct host is IPv6-only. The CLI's linked dump uses the IPv4 session pooler (`aws-1-eu-west-1:5432`) with a temporary login role, so no password is needed.
  - The earlier resets were this network's DNS (SERVFAIL for `api.supabase.com`).
  - A staging drill (export, then restore into a local stack) matched all counts. It found `student_feature_controls` missing from the backup exclusions, which is now fixed and guarded by a test.
  - New: `scripts/backup-preflight.mjs`.
- **Artwork:** `docs/design/avatar-artwork-spec.md`, enforced by `tests/frontend/avatar-assets.test.mjs`. The inclusive library is **not** complete; there is still no new art.
- **Review fixes:**
  - the legacy CSV importer now shares the character allowlist;
  - the constraint lists are tested;
  - the password fallback is scoped to a subshell;
  - the preflight checks that the pooler URL belongs to the project;
  - pending credential-sync rows are excluded from backups.

### Owner checklist (the only remaining steps before real student accounts)

1. **University authorization, in writing:**
   - processing the student roster and institutional emails in Supabase (EU region);
   - the username scheme;
   - the approved private channel for verifying identity and delivering credentials;
   - public display of the linked students' chosen characters.
2. **Production backup.** On a network where `node scripts/backup-preflight.mjs jhukafyrdredfkzyzggw` prints *Ready*:
   ```bash
   npx supabase link --project-ref jhukafyrdredfkzyzggw
   node scripts/backup-preflight.mjs jhukafyrdredfkzyzggw
   scripts/db-backup.sh export linked /secure/offsite/academic-arena-$(date +%F).aabk   # you type the passphrase
   npx supabase link --project-ref cynfnxlbmthjxgivllkg
   ```
   Then copy the `.aabk` and `.sha256` files offsite. Keep the passphrase only in your password manager.
3. **Production migration**, only after step 2. Expect `applied 202611190001…`; every student switch is created off:
   ```bash
   node scripts/hosted-sql.mjs jhukafyrdredfkzyzggw migrate
   ```
4. **Pilot**, only after step 1:
   - turn on `student_provisioning` and `student_sign_in` (`features --set … --confirm-production`);
   - provision 3–5 pilot students from the private roster on your device, and deliver credentials one at a time;
   - link them in Staff Desk, then turn on `avatar_personalization`;
   - check opt-in and opt-out;
   - runbook: `docs/operations/student-accounts.md`.
5. **Broad activation:** roster batches of 25 or fewer, then `welcome_dialog`. The incident switch is `student_sign_in=off`.
6. **Artwork:** commission the inclusive set per `docs/design/avatar-artwork-spec.md`. It ships only after the integration tests and a visual review pass.

## 2026-11-18 — V1.2 Phase B: student account foundation (all switches off)

- Migration `202611190001`, append-only:
  - default-off switches `student_sign_in`, `student_provisioning`, `avatar_personalization` and `welcome_dialog`, which only the owner can change (audited);
  - student permissions now also require `student_sign_in`;
  - a private `published_level_row_links` table (per snapshot), approved by AAL2 admins by username only;
  - the opt-in `show_on_leaderboard` setting;
  - the `public_level_leaderboard_v2` projection, which returns only allowlisted artwork;
  - owner-only provisioning, recovery and status functions, which never write `auth.*`.
- `scripts/student-accounts.mjs`:
  - roster validation, bounded and idempotent batches, and explicit orphan adoption;
  - encrypted credential export with one-at-a-time clipboard delivery;
  - locked-first recovery, suspension, and the rollout switches.
- UI:
  - opt-in toggle in My Character;
  - private link review in Staff Desk;
  - a welcome dialog controlled by the backend switch;
  - a sign-in explanation in How it works.
- **Artwork limitation:** no new characters were added, because no matching illustration tooling was available. See `docs/design/avatar-library.md`.
- Runbook: `docs/operations/student-accounts.md`.

## 2026-11-18 — V1.2 Phase A: short names, single header

- The leaderboard shows first + final name component (`assets/display-names.js`). Names that collide within a level expand with middle components until unique; the full approved name stays as the tooltip and accessible text. No data or CSV change.
- Podium tags wrap to at most two lines. The duplicate `.eue-identity-bar` is removed; EUE stays in the sidebar brand area. On mobile there is one dark nav row plus a thin account row.
- Production Week 5 boards: 10 unique short names per level, none longer than 19 characters.

## 2026-11-18 — Hosted acceptance complete (PR #9)

- Both databases are migrated (11 migrations) with lifecycle gates off.
- The staging admin is onboarded. The fictional publish, rollback and withdraw workflow passed on staging, and staging was left withdrawn.
- Production is empty, with no admin yet. See `docs/operations/deployment-status.md`.
- **Remaining steps for official publication:**
  1. **Production admin.** In the Supabase dashboard for `academic-arena-prod`, go to Auth → Add user. Use a staff identity approved for processing in Supabase, a generated password, and auto-confirm. Then run `select app_private.operator_bootstrap_initial_admin('<uuid>','<username>');` in the SQL editor.
  2. Sign in at https://academic-arena.pages.dev, change the password, and enroll TOTP.
  3. **After written university approval** for those specific names and ranks: open Staff Desk, enter year `2026-27` and label `Week 5`, choose the private CSV, then Validate & preview → check every level → Publish.
  4. Check all three levels on the public site. If anything is wrong, use Withdraw or Roll back.
  5. Take an encrypted backup (`backup-restore.md`).

## 2026-11-18 — V1 level-only release (PR #7, `b5921df`)

- Added migration `202611180001_level_only_leaderboards.sql`, append-only:
  - a `published_level_rows` table holding only snapshot, level, position and name;
  - `board_format` and `release_label` columns on snapshots;
  - level-only draft, publish, rows and history RPCs. These reuse AAL2, the
    publication lock, the one-current index, withdraw and audit, and they refuse
    legacy snapshots.
- Importer accepts exactly `level,rank,public_name` (30 rows, 10 per level).
  Hidden, look-alike and fullwidth characters are rejected, and duplicate checks
  use NFKC. The real Week 5 file passes locally; it is never committed or uploaded.
- UI and API are level-only and deployed to both hosts. The independent review
  found no unresolved blockers.
- **Owner checklist (in order):**
  1. **Migrate staging.** In Terminal, in this repo, run the command below and
     click Allow on the keychain prompt:
     `node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg migrate && node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg query "select (select count(*) from supabase_migrations.schema_migrations) migrations, (select string_agg(distinct tableowner, ',') from pg_tables where schemaname in ('public','app_private')) owners, (select allow_fictional_account_lifecycle from app_private.runtime_controls) lifecycle_gate"`
     Expected result: `migrations` 11, `owners` postgres, `lifecycle_gate` false.
  2. **Bootstrap the staging admin.** In the Supabase dashboard, go to Auth → Add
     user. Use your own mailbox, a generated password, and auto-confirm. Then run
     `select app_private.operator_bootstrap_initial_admin('<uuid>','<username>');`
     in the SQL editor. Sign in at staging, change the password, and enroll TOTP.
     Then let Claude run the fictional publish/rollback/withdraw check in the
     browser pane.
  3. **Migrate production.** Run step 1 with `jhukafyrdredfkzyzggw`.
  4. **Set up the production admin** (step 2 on production), using an identity
     approved for Supabase processing.
  5. **Publish the real file**, once the university's written approval for
     public disclosure exists. Staff Desk → year `2026-27`, label `Week 5`,
     upload, review the preview, then publish.

## 2026-11-17 — Hosted deployment (branch `m5/hosted-deployment`)

- **Deployed:** production https://academic-arena.pages.dev and staging https://academic-arena-staging.pages.dev. Each is a separate Pages project with its own 6 encrypted settings. Hosted checks are in `docs/operations/deployment-status.md`.
- **Fixed:** unknown `/api/*` paths returned the HTML shell with status 200; they now return a JSON 404.
- **Blocked:** this machine's network resets Postgres connections to the Supabase pooler, so `db push` fails. `scripts/hosted-sql.mjs` applies migrations over HTTPS instead, but needs the owner's keychain approval. Until then both sites fail closed ("temporarily unavailable").
- **Owner checklist (in order):**
  1. In Terminal in this repo, run `node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg migrate`. Allow the keychain prompt. Expect 10 "applied" lines.
  2. Check staging: `node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg query "select count(*) from supabase_migrations.schema_migrations"` should return 10. Then open https://academic-arena-staging.pages.dev; the empty state should read "No cohorts are available…".
     Also check object ownership: `node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg query "select tableowner, count(*) from pg_tables where schemaname in ('public','app_private') group by 1"` should show `postgres` only.
  3. Repeat steps 1–2 with `jhukafyrdredfkzyzggw` (production).
  4. Staging admin: in the dashboard, Auth → Add user. Use a mailbox you control, with a generated password and auto-confirm. Then in the SQL editor run `select app_private.operator_bootstrap_initial_admin('<uuid>','<username>');`.
  5. Sign in at staging, change the password, and enroll TOTP. Then upload `data/ranking-upload.example.csv`, publish, roll back, and withdraw. Leave staging withdrawn afterwards so fictional names are not left public.
  6. Repeat step 4 on production only with an identity the university approves for external processing.

## 2026-11-17 — M3 merged, M4 in progress

- **M3** merged as PR #4 (`eb526df`). The migration is `202611170001_m3_publication_and_campus_wins.sql`. The independent review found no blockers; its medium/low findings were fixed: deadlock-safe locking, formula-prefix label checks, no self-reactions, CSV headroom.
- Known V1 limits:
  - One active draft at a time; each upload replaces the previous unpublished draft.
  - Suspending a student does not hide their published posts.
  - Reactions are not rate-limited beyond authentication.
- **M4** (branch `m4/ops-and-deploy`):
  - `scripts/db-backup.sh` does encrypted export/restore; the local drill passed (see `docs/operations/backup-restore.md`).
  - `scripts/configure-pages-secrets.sh` loads provider secrets without printing them.
  - Runbooks: `docs/operations/deployment.md` and `docs/operations/staff-guide.md`.
- **Blocked on the owner:** `npx supabase login`, `npx wrangler login`, and two Supabase Free projects (staging, prod) with sign-up disabled. Then follow `deployment.md`.
- **Hosted release plan:**
  - Production shows the public site with the empty "no approved standings" state, plus staff publishing for a bootstrapped admin.
  - Student accounts and Campus Wins submissions are unavailable on hosted until account provisioning is verified and the university approves real identities.
  - No fictional rankings are ever published to production.
- `scripts/local-live-preview.mjs` runs the production build against local Supabase with fictional accounts, for manual QA.

## 2026-11-17 — M2 owner-review corrections (branch `m2/auth-database-foundation`, PR #3)

The owner rejected `a5aa236`. Migration 009 was rewritten (never merged or
hosted) as follows:

- **No time-based reconciliation.** Held password-update claims never expire.
  Auth does not enforce our fencing token, so elapsed time proves nothing.
  `app_private.operator_release_stuck_credential_sync` (owner-only) releases
  the claim explicitly and destroys the never-revealed payload; staff then
  start a fresh recovery.
- **No writes to `auth.*`.** Break-glass is now `operator_lock_staff_for_mfa_recovery`
  and `operator_finish_staff_mfa_recovery`, which change application tables only.
  Factor deletion and the mandatory fresh password go through the Auth Admin
  API (see runbook). Bootstrap only reads `auth.users` and `auth.mfa_factors`.
- **Per-operation release rules.** A password update is released only for Auth's
  pre-write error codes (`passwordUpdateRejectedBeforeWrite`). An MFA reset is
  released after any failure: listing is a read, and each delete is scoped to
  one factor ID.
- **Retention.** pg_cron runs every minute (Supabase Free) and login also
  prunes. Expired payloads, including those of held claims, are erased. This
  is not a guarantee while a project is paused.

Fresh independent review: no blockers, safe as a development foundation.
Fixed from it: finish now requires staff role plus the lock step's audit
marker; cron history purge; doc contradictions; weak test assertions; a new
late-stale-write integration test. **Open:** the in-app staff MFA reset does
not issue a fresh password, so it must stay disabled for hosted identities
(use the runbook break-glass for every lost-factor case).

## 2026-11-17 — M2 final review fixes (superseded above)

`a5aa236` added a 15-minute quiescence reconciliation and direct `auth.*`
break-glass writes; both were replaced by the corrections above.

Reviewed without change: session resolution (AAL2 needs both the `aal2` claim
and a verified TOTP factor), CSRF/same-origin, SQL grants, forced RLS.

Deferred by design: lifecycle routes return 403 outside `ENVIRONMENT=test` and
the DB lifecycle gate defaults off; enabling them for real identities needs
university approval plus hosted fictional-staging verification.

## Next

- M3: staff publishing (CSV validate/preview → versioned atomic publish,
  rollback), approved leaderboard API, Campus Wins templates/moderation/reactions.
- M4: Cloudflare + Supabase hosting, backups/restore, responsive/security QA,
  launch. Fictional-data staging only until approvals.

- Campus Wins V2 student frontend (feature/campus-wins-v2-activation): celebration cards, feed filters, Around Campus strip, notification centre, Mine view and demo data are built behind the `campusWins` flags; with all flags off the page is unchanged. Specs: `tests/browser/campus-wins-v2*.mjs`.

- Campus Wins Release 2 (feature/campus-wins-v2-contributions, draft PR, unmerged, nothing applied to hosted projects): composer with descriptions, one-a-day limit, staff recognition with student consent, weekly prompts, Staff Desk moderation/recognition/prompts, instrumentation; all behind `wins_composer_v2` / `staff_recognition` (off by default). Migrations 202612110001–3, pgTAP v26–v28, live test `tests/m2/r2-composer-recognition…`, drills `scripts/verify-release2-*.sh`, screenshots `scripts/capture-release2-screens.mjs`. Operations: `docs/operations/campus-wins-release-2.md`. Pending before any activation: owner review, gates G2–G5, hosted staging verification.
