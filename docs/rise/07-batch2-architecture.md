# Backend architecture (implemented in Batch 2)

Local only: the migrations have not been applied to any hosted project and every switch is off.

## Migrations (additive)

| File | Contents |
|---|---|
| `202612130001_rise_foundation.sql` | five switches and dependencies, `rise.*` permissions, tables, seeded policy and catalogue, forced RLS, owner-only approval functions |
| `202612130002_rise_engine.sql` | calculation, reconciliation, queue, ledger, rewards, achievements, reactivation trigger |
| `202612130003_rise_staff_api.sql` | staff functions: seasons, weeks, preview, commit, process, finalise, recalculate, overview |
| `202612130004_rise_student_api.sql` | `my_rise`, `rise_equip`, `rise_acknowledge_receipts`, operator grant |

Tables are in `app_private` with RLS forced and no grants; access is only through `security definer` functions with an
empty `search_path`.

## Data model

| Group | Tables | Notes |
|---|---|---|
| Rules | `rise_policies`, `rise_policy_approvals`, `rise_catalogue`, `rise_artwork_approvals` | policies are immutable |
| Season | `rise_seasons`, `rise_season_weeks`, `rise_season_rewards` | `draft → open → closed → archived`, one open, revision number |
| People | `rise_student_refs`, `rise_participants` | opaque reference per account; all-digit values refused |
| Records | `rise_sessions`, `rise_enrolments`, `rise_records`, `rise_record_history` | current value plus append-only before and after |
| Imports | `rise_import_previews` (30 min), `rise_import_batches`, `rise_reconcile_queue` | no uploaded file is stored |
| Derived | `rise_xp_ledger` (append-only, signed), `rise_week_progress`, `rise_season_progress` | rebuildable |
| Rewards | `rise_entitlements`, `rise_unlock_receipts`, `rise_loadouts`, `rise_account_achievements` | see below |

## Reconciliation and concurrency

One advisory lock for all Rise writes, then a per-account lock, always in that order. A commit stores records, queues the
affected students and processes a bounded batch; it reports `complete` only when nothing is left, `processing` while
students remain (the Staff Desk continues, and it is safe to stop and repeat), or `stored` when progression is off.
Previews are bound to the actor and the season revision. Re-importing identical data changes nothing.

## Ownership

Rise rewards are source-specific entitlements (`arena_pass`, `staff_grant`), separate from the leaderboard
`cosmetic_entitlements` and from the `cosmetic_rewards` switch. An item is owned while any source is unrevoked.
`rise_loadouts` has its own slots (title, emblem, scene, frame, accent, banner) and a trigger refuses an unowned item or
wrong slot on every write path. Rise items are not Character Studio parts, so saved characters and looks cannot carry
them. A suspended account keeps history and rewards, gets nothing new, and is reconciled on reactivation.

## Privacy

The student response is derived state only: XP, tier, mission met/not-met/pending/not-applicable, momentum, rewards,
history, correction notice. No counts, percentages, sessions, references or other students. The BFF rebuilds it from an
allowlist. Progress still reveals participation indirectly, so real use needs institutional authorisation.

Staff screens show counts, row numbers, error codes and the submitted opaque references of unmatched rows. There is no
attendance export. Uploaded files are not retained; normalised changes and their history are.

## Free-tier assessment

Measured locally with fictional data (`scripts/rise-workload.mjs`), so treat hosted timings as unknown.

See [verification](08-verification.md) for the figures. Storage is about 31 MB per 1,000 students per 12-week season, so
the 500 MB database limit holds several seasons for one institution of that size, but there is no automatic pruning: a
retention period is needed. Files are limited to 5,000 rows and 384 KB; larger loads are split by week. Processing runs
in steps of at most 100 students per request, well inside the 8 s statement limit in local tests.

## Not built

Student screens and artwork (Batch 3), scheduled processing (staff press "Finish processing"), past-season reissue,
and a converter for institutional spreadsheets (`functions/lib/rise.js` defines the columns it must produce).
