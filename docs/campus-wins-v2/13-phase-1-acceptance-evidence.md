# 13. Phase 1 acceptance evidence (R1–R7)

Maps each synchronization requirement to the tests that prove it. "pgTAP" = `supabase/tests/*.test.sql` (`npx --no-install supabase test db`);
"live" = `tests/m2/v24-campus-wins-recognition.integration.test.mjs` (real BFF + Auth + Postgres, `npm run test:m2:local`);
"mutation" = `scripts/mutation-tests.mjs` (`npm run test:mutation`). Sequential pgTAP steps are **not** offered as concurrency proof: only the live
tests (separate HTTP requests = separate database sessions) are listed under concurrency.

| Req | What must hold | Evidence |
|---|---|---|
| **R1** consistent authoritative reads | One snapshot decides entitled tier, reference tier and state; every read surface uses the same authority | pgTAP v21 *"the desired state has four active achievements (derived, not stored)"*, *"Champion, Podium, Elite and Champion for c1..c4"*; v24 **R4-13** `authoritative_tier agrees with the full desired-state computation for every pair` (point lookup = full snapshot); v24 *R4-6/R4-7* tier and template follow the evidence; mutation *"read-time authority ignores a revoked or downgraded entitlement"* |
| **R2** concurrent sync | Two syncs cannot double-process; consent, accept, restore, sync and reactions cannot create duplicates or deadlock | live *"concurrent consent, invitations, sync and reactions stay consistent"*: three simultaneous staff syncs (all 200, at least one ran, rest busy/follow), two tabs accepting one invitation plus a second student, four rounds of consent toggle + restore + sync fired together (no 5xx, no achievement with two posts), two reactors at once → one grouped notice of 2; six concurrent claims → exactly one `claimed:true` (first live test). Lock order is uniform: account → achievement → submission → public row (`lock_recognition_account`, `FOR NO KEY UPDATE`) |
| **R3** post-commit isolation | A recognition failure never fails or rolls back a reward | live (second test) injects a failing trigger on `achievements`: `rewards/process` still returns 200, `recognition: "deferred"`, the student still holds the reward, nothing was announced; after the fault is removed the next sync announces exactly once. pgTAP v21 *"one failing unit is isolated and counted"*, *"reward_events keeps only its append-only guard"* (no trigger on reward tables) |
| **R4** immediate read-time eligibility | The next read after a committed authoritative change never exceeds current evidence, before any sync | pgTAP v24 **R4-1…R4-12**: revoked entitlement (visibility, `notification_available`, unread count, pop-up candidate, private history = neutral `withdrawn`, no tier claimed), processed downgrade (tier + template change at once), missing publication evidence, suspension; **B8** an older period stays valid while a newer one is live; **B9/B10** the view enforces the consent epoch itself even if a recorded post says `approved`. Mutations *"notification reads stale state"*, *"the visibility view skips the feature flag"*, *"re-consent restores earlier celebrations by itself"* |
| **R5** stalled processing and recovery | Failing units back off, stall, are skipped, never discarded, and are retried by an admin | pgTAP v21 *"one failing unit is isolated and counted"*, *"the backoff keeps the failing unit out of the next run"*, *"eight failures stall the unit"*, *"a stalled unit is skipped automatically, never discarded"*, *"a changed desired state resets the attempts"*, *"an admin retries the failing item by its opaque reference"*, *"the retry is audited"*; live (second test) recovery after the injected fault |
| **R6** historical cutoff and late commits | Nothing earned before the cutoff is celebrated or announced; late commits behave | pgTAP v21 cutoff set/forward-only/audited; v22/v24 historical-period cases; v24 invitation I4 (no longer eligible). **Policy review:** the cutoff is *period-based and forward-only* (a period must be created after both the cutoff and the first time celebrations were switched on). A legitimate new achievement inside a period that predates the cutoff therefore stays private — kept deliberately conservative, because a late grant into an old period cannot be told apart from a backfill; owners who want it celebrated can move the cutoff forward **before** the period is created, never backward. Consent adds a second rule: an achievement is automatic only if earned after the student's *current* consent epoch; earlier ones need an explicit restore |
| **R7** performance and bounded processing | Reads cost O(page), not O(history); sync passes are bounded | Measured below (`scripts/perf-recognition.sql`, 200 periods / 1,800 achievements / 1,500 students). The sync takes at most `limit` accounts per pass and skips work already recorded; feed validation stops at the page size |

## Query performance (local Supabase Free-class stack, synthetic fictional data, 200 periods, 1,800 achievements, 1,300 public celebrations)

| Read | Before this pass | After |
|---|---|---|
| Authoritative tier of one (student, period) | 1.8 ms (whole-student statement) | point lookups, ≈0.1 ms |
| Whole visibility view, every row validated (never done per request) | 7.9 s | **0.17 s** |
| Public feed, first page, All (25 digests validated) | 15.8 s | **0.12 s** |
| Public feed, Celebrations filter, first page | 15.7 s | **0.05 s** |
| One period expanded | 4.7 ms | 0.4 ms |
| Home preview (3 slots) | 15.8 s | **17 ms** |
| `public_campus_wins_latest` | 17 ms | 13 ms |
| `my_notification_summary` / `my_notifications` / `my_recognition` | 22 / 7 / 26 ms | 14 / 1.4 / 13 ms |
| Sync, 1,800 new achievements (4 calls of ≤ 500 accounts, record + publish + notify) | 26 s total | 26 s total (3.8, 6.6, 8.5, 7.4 s) — a one-time backlog; steady state with no change is the 48 ms diff |

The first measurement exposed a real defect (validating the entire history per request); the fix is structural (candidates from recorded state in
index order, validated one at a time until the page is full, point-lookup authority), not a cache, so nothing can be stale.

## Mutation tests (consent / visibility / authorization)

15 targeted mutations, each weakening one rule inside a rolled-back transaction; the matching pgTAP file must fail. Result: **15/15 killed**
(`npm run test:mutation`, also a CI job): allowance bypass, re-consent auto-restore, consent epoch not advanced, stale authority, stale notification,
suspended reactor counted, expired invitation accepted, double claim, view skipping its flag, character consent ignored (single posts and digest
faces), staff engagement ignoring its flag, small groups unsuppressed, weekly visitors summed from daily hashes, digests grouped by label.
The script first proves the unmutated suites are clean, so "killed" always means a real assertion failed.

## Known limits (not claimed)

- Engagement does not measure sessions, time on page or notification delivery; weekly uniqueness is exact within a week and unlinkable across weeks by design.
- A digest/individual grouping decision uses the recorded count of the period; if revocations shrink a large period below the threshold between pages
  it can still show as a (smaller) digest until the next sync corrects the record.

## Additional evidence (2026-12-09)

- **R6, real concurrency:** `tests/m2/v24-…` third test uses separate long-running `psql` sessions: a reward transaction that starts before the
  cutoff but commits after it stays historical (active achievement, 0 celebrations, 0 notices); one that starts after it and commits late
  yields exactly one celebration/post/notice even with concurrent syncs; moving the cutoff while a sync runs never publishes or republishes
  earlier periods.
- **Populated upgrade:** `scripts/verify-phase1-upgrade.mjs` seeds fictional data on the Phase 1A-1 baseline (accounts with real GoTrue
  hashes, Character Studio configs + consent, reward periods/entitlements incl. a revocation, publications, posts in every status,
  reactions), applies the four Phase 1 migrations, and proves every baseline row identical, password sign-in still works, all flags off,
  new tables empty, public feed hashes unchanged, and that switching everything on without a cutoff produces no celebration or notice.
- **Backup/restore:** `scripts/verify-backup-restore-drill.mjs` (encrypted export → fresh migrations → guard → restore → byte comparison of 30
  tables). It found that the restore lost the cutoff / first-enabled time / timezone, which would have made every restored period
  "historical" when flags were re-enabled; the export now carries them (`restore_recognition_config`, owner-only, refuses a target with a
  flag on or a config in use). Flags always stay off after a restore; a sync afterwards creates nothing new and republishes nothing.
- **Accessibility:** axe-core 4.14.1 (WCAG 2.0–2.2 A/AA + best practice) over feed, home preview, bell, inbox, Mine, pop-up, staff health at
  1280 and 375 px, plus keyboard, focus return, names, live regions, reduced motion and touch targets (`tests/browser/campus-wins-a11y.spec.mjs`).
  Fixed: low-contrast coral display text and muted text, a skipped heading level, ambiguous link/button names, an unlabelled scrollable table.
- **Hosted staging:** see `docs/operations/campus-wins-v2-staging-acceptance.md` (record, 2026-12-09).
