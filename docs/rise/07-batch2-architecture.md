# Batch 2 backend architecture (proposal)

Design only. Nothing here is implemented, migrated or deployed. It assumes the baseline in `01-audit.md`, Supabase Free
and Pages Functions Free. All new tables live in `app_private` with RLS forced and no grants to `anon`, `authenticated`
or `service_role`; access is only through `security definer` functions with an empty `search_path`, as today.

## Data model

| Table | Key points |
|---|---|
| `rise_seasons` | id, label, status `draft/open/closing/closed/archived`, policy id and version, contract `sessions` or `weekly`; at most one open |
| `rise_season_weeks` | season, number, start date, teaching, finalised_at; dates interpreted in the institution timezone |
| `rise_policies` | immutable `(id, version)` rows holding the JSON that `validatePolicy` accepts |
| `rise_participants` | season, account, eligible_from_week, eligible_to_week; the institution reference maps here, operator-side |
| `rise_sessions`, `rise_enrolments` | contract A only |
| `rise_import_batches` | contract, mode, scope, SHA-256, actor, base and committed revision, counts; no raw file kept |
| `rise_import_previews` | short-lived normalised rows with expiry, bound to actor and base revision |
| `rise_records` | canonical current record per key, revision, removed flag |
| `rise_record_history` | append-only before and after with batch and reason |
| `rise_xp_ledger` | append-only signed deltas per account, season, week, source; policy version; trigger refuses update and delete |
| `rise_week_progress` | rebuildable projection: eligible, attended, XP, status, missions |
| `rise_season_progress` | rebuildable: XP, target, tiers, momentum current and best |
| `rise_achievements`, `rise_account_achievements` | permanent |
| `rise_rewards` | season, tier, item key, artwork status; a season cannot open with a reward lacking approved artwork |
| `rise_entitlements` | account, item key, source_kind, source_ref, granted/revoked and reason; unique per source |
| `rise_unlock_receipts` | one per account and grant; claimed once for the reveal |

`season`, weeks, dates, levels and the institution are data. Nothing hardcodes EUE, a calendar or a level. No tenant
column is added now; keys are season-scoped so one can be added later without rewriting history.

## Reconciliation

Port `computeSeason`, `reconcileLedger` and `reconcileTierEntitlements` to one SQL function
`rise_reconcile(season, account)`. The JavaScript engine stays the reference: the same fixture cases run against both and
must match exactly. It takes `lock_character(account)` plus a season advisory lock, reads canonical records, appends only
ledger differences, rebuilds projections, grants entitlements and writes receipts. Running it twice changes nothing.

Commit flow: preview (writes only the preview) → commit, which checks the base revision, applies records, history and
reconciliation for affected accounts in one transaction. For cohorts too large for one Pages request, commit records in
one transaction and reconcile in bounded, resumable chunks tracked on the batch.

## Entitlements

Ownership of an item = it belongs to an owned collection (unchanged) **or** an active `rise_entitlements` row exists for
that item. Implement as an added branch in `character_v2_errors` and the fallback function, replaced in a **new**
migration; `cosmetic_entitlements`, rank rules and leaderboard processing are not touched.

## Correction and revocation policy

- XP follows the facts: a correction appends a negative or positive delta with its reason.
- A tier grant is revoked only by an audited participation correction, never by a calendar or policy change.
- Revocation closes **that source only**. An item stays owned while any other source (another season, a leaderboard
  collection, a manual award) is active.
- A revoked item in a saved look falls back through the existing owned-fallback path.
- After a season closes, corrections are accepted for a published window (proposed: 14 days), then need admin override.
- Students see "updated after a register correction", never another person's data.

## Routes

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/me/rise` | student | own season, weeks, missions, momentum, tiers, history; no other accounts, no raw registers |
| `POST /api/me/rise/equip`, `POST /api/me/rise/receipts/claim` | student + CSRF | owned items only; claim once |
| `GET/POST /api/staff/rise/seasons` | staff AAL2, `seasons.configure` (admin) | draft, open, close |
| `POST /api/staff/rise/imports/preview`, `.../commit` | staff AAL2, `participation.import` | as above |
| `POST /api/staff/rise/corrections` | staff AAL2 | single audited change |

Note: the project rule says attendance is never exposed to the browser. `GET /api/me/rise` returns the student's **own**
weekly counts to that student. **This needs an explicit owner decision and a rule change before it is built**; the
alternative is to return only XP and met/not-met states.

Imports reuse the strict parser style with limits on bytes and rows; errors name line numbers and codes, not values.

## Flags, migration, rollback

`rise_import` → `rise_progression` → `rise_student_view` → `rise_rewards` → `rise_notifications`, each depending on the
previous one, all **off** by default; `rise_rewards` also requires `cosmetic_rewards`. `arenaPass` stays false until the
student view is approved. **No migration turns anything on.**

Migrations are additive and ordered: schema, functions, ownership extension, flags. Before a hosted apply: encrypted
backup and restore drill, populated upgrade test, staging acceptance. Rollback is flags off (data is inert); schema is
never edited, only superseded. Add the new tables to the backup and restore scripts and their flag guard. Projections can
be rebuilt from records and the ledger.

Free-tier notes: season progress is a single row per account; no scheduled jobs are required (reconciliation runs on
commit); retention for previews and receipts is bounded.

## Acceptance criteria

1. SQL reconciliation equals the JavaScript engine on every shared fixture and randomised case.
2. Committing the same batch twice, or two staff committing concurrently, produces no duplicate XP or grants.
3. A stale preview, unacknowledged unmatched row or unexplained correction is refused.
4. Ledger rows cannot be updated or deleted by any application role.
5. A student can read only their own data; anonymous and other students get nothing (pgTAP and live tests).
6. Staff routes require role, AAL2 and, for writes, CSRF and same origin.
7. Revoking one source leaves items owned through another; leaderboard reward tests pass unchanged.
8. With flags off, every existing page and API behaves as before.
9. Missing, unknown, excused, cancelled and absent stay distinct end to end.
10. A season cannot open while a reward lacks approved artwork for the characters offered it.
11. Backup, restore and upgrade drills pass; no file or log contains grades, scores, student numbers or emails.
