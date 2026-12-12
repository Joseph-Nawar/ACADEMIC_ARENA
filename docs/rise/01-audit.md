# Technical audit

Baseline: `origin/main` at `47cb18f` (merge of PR #30). Branch `feature/arena-rise`.

## Release state and discrepancies

| What | Source |
|---|---|
| `main` documents say production is untouched at Release A (16 migrations) | `docs/progress.md`, `docs/operations/deployment-status.md`, `character-studio-v1-release.md` |
| Unmerged PR #27 records production deployed 2026-12-10: deployment `7d68e6f0…`, commit `3383d4f`, 19 migrations (latest `202612090001`), `character_studio_v2` on, `cosmetic_rewards` and all 11 Campus Wins flags off, 33 saved looks, 0 entitlements | branch `docs/release-deferred-status` (`6674905`) |
| `main` has 27 migrations; `202612100001`–`202612110003` are recorded as applied to staging only | `docs/operations/campus-wins-release-2.md` |
| Top entry of `main`'s progress notes still calls PR #30 a draft that is not merged | `docs/progress.md` |

PR #27 is the only open PR. Nothing here was verified against a hosted system; the production facts come from that branch.
**Recommendation:** merge or restate PR #27 before Batch 2 so migration planning starts from the right production state.

## What exists

**Arena Pass (frozen).** Demo-only UI: `PASS` and `renderPass()` in `assets/studio-v2.js` (about lines 703-750), gated by
`PASS_ENABLED` (line 37) on `ARENA_CONFIG.arenaPass`, which `scripts/build.mjs:58-60` writes as `false` in every mode.
There is no XP source, table or rule on the server. Frozen by owner decision (`docs/operations/arena-pass-freeze.md`)
because XP rules are not approved; the database already accepts `source_kind = 'arena_pass'` but nothing creates it.
Freeze assertions live in `tests/frontend/build.test.mjs` and the `tests/browser/*character*` specs. Unchanged here.

**Character Studio V2 and rendering.** `assets/studio-v2.js`; catalogue and compatibility rules in
`assets/avatar-v2/catalog.js` (`validateConfig`, `compatibilityErrors`); renderers `render.js` (code-built vector),
`illustrated.js` (layered and overlay 3D) and `hybrid.js` (complete approved pictures), with generated manifests.
24 characters. Server copy of the catalogue in `character_v2_fields` / `character_v2_values`.

**Catalogue and ownership** (`202611270001_release_b_character_v2_and_rewards.sql`): `cosmetic_collections` (line 109),
`rank_reward_rules` (134), `reward_periods` (569), `cosmetic_entitlements` keyed `(account_id, collection_key, period_id)`
(590), append-only `reward_events` (608), `owned_collections()` (665), `character_v2_errors()` (680),
`guard_character_v2()` (837), per-account advisory lock `lock_character()` (861).

**Leaderboard rewards.** Admin preview then process (`functions/api/staff/rewards/`, `functions/lib/rewards.js`), stale
preview refused (`AAR06`), reconciliation on result or link correction, publication bound to one period.

**Staff Desk, imports, audit.** `assets/staff.js`, `staff-wins.js`; strict CSV parser `functions/lib/leaderboard-csv.js`
(exact header, 256 KB, 2,000 rows; the raw file is not stored); `app_private.audit_events` (`202611160001`, line 88).

**Identity.** `app_private.accounts`, `identity_mappings`, `account_role_grants`; verified leaderboard-row links in
`published_level_row_links`. Student numbers and university emails stay operator-side (`scripts/build-link-csv.mjs`).

**Calendar.** `recognition_config.institution_timezone` (default `Africa/Cairo`, operator-settable);
`teaching_terms` (`202612110001`, line 285): non-overlapping date ranges, no terms means every week teaches; Monday weeks.

**Notifications.** `app_private.notifications` with closed `category`/`kind` checks, settings, expiry and a claim-once
celebration flow (`202612100003`); achievements and history (`202612100001`).

**Feature switches.** Two systems: `student_feature_controls` columns (sign-in, provisioning, avatar, welcome,
`character_studio_v2`, `cosmetic_rewards`) and `feature_flags` with `feature_flag_dependencies`
(`operator_set_feature_flag`, owner-only, audited). Public flags fail closed (`functions/api/public/features.js`).

**Security.** Same-origin BFF, `__Host-` cookie sessions, CSRF (`functions/lib/csrf.js`), staff role plus AAL2 and
password-change-complete (`authorization.js:5-21`), student routes via `requireStudent` (`route-auth.js`), RLS forced on
private tables, API never returns the SPA HTML (`functions/_middleware.js`), strict CSP in `public/_headers`.

**Tests and build.** `npm test`; Playwright specs in `tests/browser/`; pgTAP and live `tests/m2/` need Docker.
`scripts/build.mjs` copies an allow-list into `dist/`, so nothing under `rise/` can reach a build (tested).
CI: `.github/workflows/ci.yml`. Budget: free tiers only.

## Reuse, extend, create

| Capability | Decision | Notes |
|---|---|---|
| Sessions, CSRF, staff AAL2, roles | **Reuse** | add permissions `participation.import`, `seasons.configure` |
| Preview/commit with stale refusal | **Reuse the pattern** | as in rewards and leaderboard drafts |
| `audit_events`, `lock_character`, advisory locks | **Reuse** | |
| Institution timezone, `teaching_terms` | **Extend** | a season needs numbered teaching weeks; terms alone are not enough |
| Feature flags and dependencies | **Extend** | new `rise_*` flags, all off |
| Notifications and celebration claim | **Extend** | new kinds need a new migration widening the checks |
| Achievements | **Extend** | permanent season achievements |
| `cosmetic_entitlements` | **Keep unchanged** | leaderboard collections only |
| Item-level entitlements | **Create** | see below |
| Participation records, import batches, XP ledger, seasons, policies | **Create** | nothing comparable exists |
| Strict CSV parsing | **Extend** | same style, larger row limit, new contracts |
| Character renderers | **Reuse** | titles, crests and frames need display surfaces |

## Can the current reward system hold single items from several sources?

**No, not at item level.** It does support several independent sources per **collection**: each period has its own row,
and revoking one leaves the others. But ownership is `collection_key` all the way down (the primary key, `owned_collections`
and `character_v2_errors`), and the evidence columns are leaderboard-specific. Granting one item per tier would need one
fake collection per item, which would distort the catalogue and the Wardrobe filters.

**Recommended:** a separate item-level table that the ownership check reads **in addition to** collections
(architecture document, "Entitlements"). Leaderboard grants, revocation and validation stay byte-for-byte the same.

## Attendance, quiz and workshop data

None. There is no attendance, enrolment, timetable, quiz-participation or workshop contract anywhere in the repository.
"Attendance" and "quiz" appear only in copy, the leaderboard CSV carries names and ranks, and Academic Score is computed
outside the application. Everything in `03-participation-data.md` has to be supplied by the institution.
