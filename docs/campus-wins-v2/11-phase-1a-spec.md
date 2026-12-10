# 11. Phase 1A implementation specification

Covers:
- **1A-1** in implementation-ready detail;
- the **boundaries** of 1A-2 (recognition core), 1A-3 (notification core)
  and 1A-4 (celebration publication + feed v3), so 1A-1 does not constrain them.

Start condition: the Character Studio release is merged to `main` (08 §1).
Branch `feature/campus-wins-v2-1a-1` from that merged `origin/main` in a new
worktree.

---

## 1A-1: Campus Wins foundation

### Goal
Make Campus Wins source-aware and add independent server flags, with **zero
behaviour change**:
- every existing API returns the same data;
- every existing test passes unchanged;
- every flag is off;
- no BFF or frontend code changes.

### Files
| File | Change |
|---|---|
| `supabase/migrations/<ts>_campus_wins_foundation.sql` | **new** (structure below). `<ts>` sorts after the newest migration on `main` at branch time (≥ `202611280001`). No `begin`/`commit` inside: `scripts/hosted-sql.mjs` and the release script wrap each file in a transaction |
| `supabase/tests/v20_campus_wins_foundation.test.sql` | **new** pgTAP (§pgTAP) |
| `scripts/db-backup.sh` | add `-x app_private.feature_flags -x app_private.feature_flag_dependencies` (migration-seeded; the existing rule and `tests/frontend/backup-excludes.test.mjs` require it; a restore leaves every flag off, like the student switches) |
| `docs/operations/backup-restore.md` | one line: flags reset to off after a restore |
| `docs/progress.md` | release note |
| nothing else | No BFF, frontend, `scripts/student-accounts.mjs` or browser test change; the CLI for flags arrives in 1A-2, when a flag first has an effect |

### Migration structure (in order)

**§0 Preconditions (fail closed).** A `do $$ … $$` block raises `P0001` with
a clear message unless all of these hold:
- `public.public_campus_wins_v2(text[])`, `app_private.public_character(uuid,text)`,
  `app_private.cosmetic_entitlements` exist (the Release B baseline is
  present);
- `pg_get_constraintdef` of the four constraints being replaced equals the
  expected text (table in 03). A hosted database that differs stops the
  migration instead of being silently rewritten:
  - `campus_wins_submissions_check`;
  - `campus_wins_submissions_status_check`;
  - `campus_wins_submissions_template_key_check`;
  - `campus_wins_public_template_key_check`;
- `campus_wins_one_pending_per_account_idx` exists with predicate
  `(status = 'pending'::text)`.

**§1 Feature flags.**
```sql
create table app_private.feature_flags (
  flag_key text primary key check (flag_key in (
    'recognition_intake','notifications','achievement_notifications','auto_celebrations',
    'celebration_popups','home_wins_preview','engagement_metrics',
    'wins_composer_v2','staff_recognition','peer_shoutouts','group_recognition')),
  enabled boolean not null default false,
  enabled_at timestamptz,                       -- last off→on
  updated_at timestamptz not null default pg_catalog.now(),
  check (not enabled or enabled_at is not null)
);
insert into app_private.feature_flags (flag_key) values (…all eleven…);      -- all off

create table app_private.feature_flag_dependencies (
  flag_key text not null references app_private.feature_flags(flag_key),
  requires_key text not null references app_private.feature_flags(flag_key),
  primary key (flag_key, requires_key),
  check (flag_key <> requires_key)
);
insert … values ('achievement_notifications','recognition_intake'),
                ('achievement_notifications','notifications'),
                ('auto_celebrations','recognition_intake'),
                ('celebration_popups','achievement_notifications');
-- RLS enable + force on both; revoke all from public, anon, authenticated, service_role.

create function app_private.feature_enabled(p_flag_key text) returns boolean
  language sql stable security definer set search_path = ''
  -- recursive closure over dependencies (UNION, so it terminates); true only if the
  -- flag and every transitive requirement are enabled; unknown key → false.
create function app_private.operator_set_feature_flag(p_flag_key text, p_enabled boolean) returns boolean
  language plpgsql security definer set search_path = ''
  -- unknown key / null → 22023; sets enabled, enabled_at = clock_timestamp() on off→on,
  -- updated_at; audit_events ('feature.' || key || '.enabled|.disabled', 'operator');
  -- returns the EFFECTIVE state (so the operator sees when a dependency is still off).
-- Both: revoke all … from public, anon, authenticated, service_role (owner-only).
```
- The flag table is independent of `app_private.student_feature_controls`.
  `student_feature()`, `has_permission()` and `public_feature_state_v2()`
  are **not** modified.
- Student-facing flags will additionally require `student_sign_in` through
  `has_permission` in their own RPCs (from 1A-3 on).

**§2 Campus Wins submissions: source awareness.**
```sql
alter table app_private.campus_wins_submissions
  add column source_kind text not null default 'student'
    constraint campus_wins_submissions_source_kind_check
    check (source_kind in ('student','system','staff','peer'));
-- constant default: no table rewrite; every existing row becomes 'student'.

-- Status: same name, widened; 'withdrawn' never for student posts.
alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_status_check,
  add constraint campus_wins_submissions_status_check
    check (status in ('pending','approved','rejected','hidden','removed','withdrawn')),
  add constraint campus_wins_submissions_withdrawn_source_check
    check (status <> 'withdrawn' or source_kind <> 'student');

-- Templates: same name, widened; plus a source-specific pairing.
alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_template_key_check,
  add constraint campus_wins_submissions_template_key_check
    check (template_key in ('top3','workshop','project','helped','rank_champion','rank_podium','rank_elite')),
  add constraint campus_wins_submissions_source_template_check check (
    (source_kind = 'student' and template_key in ('top3','workshop','project','helped'))
    or (source_kind = 'system' and template_key in ('rank_champion','rank_podium','rank_elite')));
-- staff and peer have NO template yet: such rows are impossible until R2/R3 add theirs.

-- Approval: the old single check is split; for student rows the conjunction is
-- exactly the old rule (proved by a pgTAP truth-table test).
alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_check,
  add constraint campus_wins_submissions_approved_check
    check (status <> 'approved' or (moderated_at is not null and public_author_name is not null)),
  add constraint campus_wins_submissions_student_look_check
    check (source_kind <> 'student' or status <> 'approved'
           or (approved_avatar_key is not null and approved_avatar_family is not null)),
  add constraint campus_wins_submissions_derived_no_look_check
    check (source_kind = 'student' or (approved_avatar_key is null and approved_avatar_family is null));

-- One pending submission per student, for student posts only (same index name).
drop index app_private.campus_wins_one_pending_per_account_idx;
create unique index campus_wins_one_pending_per_account_idx
  on app_private.campus_wins_submissions (owner_account_id)
  where status = 'pending' and source_kind = 'student';
create index campus_wins_submissions_source_idx
  on app_private.campus_wins_submissions (source_kind, status, created_at desc);
```
- Kept unchanged: `campus_wins_submissions_public_author_name_check`,
  `…_approved_avatar_key_check`, `…_approved_avatar_family_check`,
  `…_moderation_reason_code_check`, both foreign keys, and the queue index.
- The student look requirement stays until D6 retires the snapshot columns
  in a later migration.

**§3 Public table.**
```sql
alter table public.campus_wins_public
  alter column avatar_key drop not null,
  alter column avatar_family drop not null,
  drop constraint campus_wins_public_template_key_check,
  add constraint campus_wins_public_template_key_check
    check (template_key in ('top3','workshop','project','helped','rank_champion','rank_podium','rank_elite'));
```
- `campus_wins_public_avatar_key_check` and `…_avatar_family_check` are kept.
  A NULL passes them by SQL semantics, and the allowlist still applies to
  any value.
- `app_private.assert_public_campus_win()` is **unchanged**: it already
  compares the public row with the submission using `is distinct from`, so:
  - a student row must still match its non-null approved look (now required by
    `student_look_check`);
  - a non-student row must have a null look (required by
    `derived_no_look_check`).

**§4 Functions replaced (same signatures; `create or replace` keeps grants, and
the grants are re-stated explicitly).**
| Function | Change |
|---|---|
| `public.submit_campus_win(text)` | both `exists` limit checks add `and submission.source_kind = 'student'`; the insert names `source_kind = 'student'` explicitly. Errors (AAW01/02/03, 22023, 42501) and the audit unchanged |
| `public.public_campus_wins_v2(text[])` | adds `and submission.source_kind = 'student'`. Identical output for every existing row; non-student rows can never leak through the current BFF |
| `public.my_campus_wins()` | adds `and submission.source_kind = 'student'` (system posts get their own owner view in 1A-4) |

Not changed in 1A-1, but documented:
- `moderate_campus_win`: re-approving a hidden non-student post would fail
  with `23514` from `derived_no_look_check`. That is fail-closed, and no such
  rows can exist yet. 1A-3 makes it source-aware.
- `list_campus_win_moderation`: its `'omar'` display fallback applies only to
  moderator lists. 1A-4 makes it source-aware.
- `set_campus_win_reaction`: unchanged.

### Authorization and RLS
- No new grants to `anon`, `authenticated` or `service_role`.
- `feature_flags` and `feature_flag_dependencies`: RLS enabled and forced,
  every privilege revoked.
- New functions: owner-only (no `execute` grant).
- Replaced functions keep exactly their current grants (`authenticated` for
  the three RPCs, `anon` + `authenticated` for `public_campus_wins_v2`).
- `public.campus_wins_public` stays unreadable by browser roles (Release B
  boundary).

### Compatibility
| Running code | Effect |
|---|---|
| Production frontend/BFF at Release A (until the release lands) | 1A-1 is only applied after the Character Studio release is live, so it does not apply |
| Character Studio release BFF/frontend | same RPC names, columns and errors; no new fields |
| Existing data | all rows become `source_kind='student'`; every constraint validates against existing rows (the migration fails, and the transaction rolls back, if a row somehow violates one) |
| Existing tests | `v19` checks the names `campus_wins_submissions_approved_avatar_key_check` and `campus_wins_public_avatar_key_check` (kept). The `m3` and `public_projection_rls` limit, trigger and direct-insert cases keep their error codes |
| Backup/restore | flag tables excluded from data exports, so flags are off after a restore |
| Frontend rollback | unaffected (no API change) |

### pgTAP: `supabase/tests/v20_campus_wins_foundation.test.sql`
Fixtures:
- fictional accounts only (`fictional-…` usernames, `@example.test` emails);
- helper pattern from `v18` (set `request.jwt.claims` / role per case).

1. `feature_flags` exists with RLS enabled and forced; `anon`, `authenticated`
   and `service_role` have no select/insert/update/delete.
2. The same for `feature_flag_dependencies`.
3. All 11 flags are present and all `enabled = false`.
4. `feature_enabled(k)` is false for every key; false for an unknown key.
5. `operator_set_feature_flag` has no execute grant for browser roles or
   `service_role`.
6. `feature_enabled` has no execute grant for browser roles.
7. Owner: enabling `recognition_intake` returns true and sets `enabled_at`;
   it writes audit `feature.recognition_intake.enabled`.
8. Enabling `auto_celebrations` while `recognition_intake` is off returns false
   (effective), and `feature_enabled('auto_celebrations')` is false.
9. Transitive: `celebration_popups` is effective only when it,
   `achievement_notifications`, `recognition_intake` and `notifications` are
   all on.
10. Re-enabling updates `enabled_at`; disabling keeps it; the
    `not enabled or enabled_at` check holds.
11. Unknown key and null value → `22023`.
12. A dependency cycle insert is refused (`check` for self-reference). A
    two-node cycle test asserts that `feature_enabled` still terminates.
13. `source_kind` defaults to `student`; existing fixture rows (created before
    the migration in the upgrade test, §Migration verification) are `student`.
14. A `source_kind` outside the allowlist → `23514`.
15. Student + `rank_podium` → `23514`; system + `top3` → `23514`; staff/peer
    with any template → `23514`.
16. Truth table: for student rows the new approval checks accept and reject
    exactly the cases the old `campus_wins_submissions_check` did (8
    combinations of moderated_at/name/look nulls).
17. A system row approved with a null look is accepted; a system row with a
    look → `23514`.
18. A student row cannot be `withdrawn`; a system row can.
19. `submit_campus_win`: a student with an approved system post (inserted by the
    owner in the test) created today can still submit (no AAW02); with a
    system row present they get no AAW01. The existing limits still apply to
    their own student posts (AAW01 for a second pending; AAW02 within 7 days).
20. Concurrency regression: two pending student rows for one account are
    refused by the index (`23505`). A pending staff/peer row would not count,
    which is asserted at index-predicate level (`pg_get_indexdef`).
21. `campus_wins_public` accepts a null look only when the submission is
    non-student (trigger). A student public row with a null look → `23514`.
22. `public_campus_wins_v2` returns student posts exactly as before
    (fixed fixture, compared column by column) and never a system row, even
    approved with a public row.
23. `my_campus_wins` excludes system rows.
24. Grants on the three replaced functions are unchanged (`has_function_privilege`
    for anon/authenticated/service_role).
25. Every new or replaced function is `security definer` with
    `search_path=''` (catalog query on `pg_proc.proconfig`).
26. Constraint names asserted present:
    - `campus_wins_submissions_status_check`;
    - `…_template_key_check`;
    - `…_source_template_check`;
    - `…_approved_check`;
    - `…_student_look_check`;
    - `…_derived_no_look_check`;
    - `…_withdrawn_source_check`;
    - `campus_wins_public_template_key_check`.
    `campus_wins_submissions_check` is asserted absent.

### Unit, integration and browser regression
- `npm test` (183 today, + the backup-exclusion test covering the new tables).
- `npm run test:security`, `npm run check:security`.
- `npm run test:browser` (Chromium) and WebKit where stable: no UI change
  expected.
- `npm run test:m2:local`: the full live suite, especially
  `m3-campus-wins.integration.test.mjs` and `v18-character-v2-rewards`.
- The Character Studio regression set (07 §2) runs unchanged.
- CI path guard: the PR must not touch `assets/avatar-v2/**`,
  `functions/lib/character-v2.js` or reward functions.

### Migration verification
1. **Fresh:** `npm run supabase:reset`, then `npx --no-install supabase test db`
   (558 + v20).
   - Run only when Docker is free: after the release merge, with no
     acceptance run in progress.
2. **Upgrade path** (fictional, local):
   - reset to the baseline at the previous migration;
   - seed fictional Campus Wins data: pending, approved with reactions, hidden,
     rejected, removed;
   - record counts and the `public_campus_wins_v2` output;
   - apply 1A-1;
   - assert identical counts, identical feed output, every row `student`, and
     that moderation and reactions still work (a scripted `psql` check under
     `scripts/`, not committed data).
3. **Hosted staging** (owner, later, with approval):
   - `release-production.mjs migrate --expect <file>` (or `hosted-sql.mjs`);
   - then a read-only query: counts of submissions by `source_kind`, all flags
     off, the constraint list, object ownership `postgres`.
4. **Production:** the same guarded step, after a fresh encrypted backup. It is
   not needed before 1A-2 is ready, but it is safe on its own.

### Rollback
- Behaviour-neutral by construction. With no non-student rows, the limits,
  feed and owner view give identical results.
- No down-migration. If a defect is found, fix it forward in a new migration.
  Constraints can be widened again; no data is converted.
- Data restore only from the pre-migration backup, and only if data were
  damaged (not expected: the migration only adds columns and widens
  constraints, and validation failure aborts the transaction).

### Acceptance criteria
- [ ] Migration applies on a fresh local stack and on the fictional
  upgrade-path fixture.
- [ ] pgTAP 558 existing + all v20 cases pass.
- [ ] The live M2 suite passes unchanged.
- [ ] `npm test`, security checks, and Chromium browser tests pass.
- [ ] `public_campus_wins_v2` output is byte-identical before/after on the
  fixture.
- [ ] All flags are off; only the owner can change them; each change is
  audited.
- [ ] No grant to browser roles on any new object; every new function is
  definer + empty `search_path`.
- [ ] The diff touches only the files listed above.
- [ ] Independent review (security-relevant: constraints + definer
  functions) before merge.

---

## 1A-2: recognition core (boundary)
- **Adds:**
  - `recognition_config`, `achievements`, `achievement_history`,
    `recognition_work`, `recognition_status`;
  - on submissions: `source_achievement_id` (FK + unique partial index),
    `achievement_tier`, `period_label`;
  - `recognition_desired()`, `sync_recognition()`, `run_recognition_sync()`,
    `recognition_health()`, `retry_recognition_work()`;
  - cron `academic-arena-recognition-sync` (no-op while the flag is off);
  - BFF: rewards process → sync call (`recognition` field); staff
    health/retry routes; Staff Desk health line (counts only);
  - `scripts/student-accounts.mjs features` learns the new flag keys
    (owner-only).
- **Records** achievements only. No notifications, no posts.
- **Must not change:** reward functions, publication functions, entitlement
  semantics.
- **Depends on 1A-1:** `feature_enabled('recognition_intake')`.
- **Key tests:**
  - tier computation table (02 §2.4 incl. `least()` and `needs_review`);
  - every row of 02 §2.5;
  - historical classification (02 §3.5, R6);
  - consistent reads and concurrency (R1, R2: two-session M2 tests);
  - failure injection (a test-only failing period) → `retrying`, then
    `stalled` after 8, then retry resets;
  - sync never blocks or alters `process_rank_rewards` (timed concurrent
    test);
  - format pin for the `processed` reason code.
- **Acceptance:** requirements R1–R7 in 02 §10, each with its tests.
- **No trigger** on any reward table (D7). A CI grep test fails if a
  migration creates a trigger on `app_private.reward_events`,
  `cosmetic_entitlements` or `reward_period_snapshots`.
- **Production gate:** `recognition_intake` stays off in production until a
  successful live reward-grant cycle has been verified (G4).

## 1A-3: notification core (boundary)
- **Adds:**
  - `notifications`, `reaction_notice_ledger`,
    `student_notification_settings`, `feed_cursors`,
    `reaction_rate_buckets`;
  - `notify()`, the reaction trigger, the replaced `set_campus_win_reaction`
    (rate limit, AAW07) and `moderate_campus_win` (source-aware approval,
    submission notifications, withdrawal of reaction notifications);
  - the `my_*` notification RPCs, the retention cron;
  - sync step 3 `notify` for `achievement.earned`, behind
    `achievement_notifications`;
  - BFF `functions/api/me/notifications/*`, `functions/api/me/wins-seen.js`,
    `functions/api/me/notification-settings.js`, error code mapping.
- No UI (1B).
- **Must not change:** feed output; Campus Wins public projection.
- **Key tests:** 02 §7.2 line by line (toggles, emoji change, self, removed
  post, read-then-more, concurrency, preferences, suspended recipient,
  retention, isolation without oracle, 200-per-recipient bound).

## 1A-4: celebration publication + feed v3 (boundary)
- **Adds:**
  - `student_recognition_settings`, invitation accept/decline;
  - sync step 3 `publish` behind `auto_celebrations`;
  - the system-post integrity check;
  - `recognition_visible()`, `public_campus_wins_v3`, single post, latest,
    `public_feature_state_v3`;
  - `my_campus_wins` and `list_campus_win_moderation` source-aware;
  - BFF feed route v3 with v2 fallback, the single-post route, settings and
    invitation routes.
- **Key tests:**
  - consent and visibility races (02 §4.4);
  - historical / cutoff / flag-enabled-later rules (02 §3.5);
  - digest and interleave sequences (02 §8);
  - identical 404 for every hidden reason;
  - no internal identifiers in any public or notification JSON (key
    allowlist assertions).

Then **1B** (UI) uses only these contracts.
