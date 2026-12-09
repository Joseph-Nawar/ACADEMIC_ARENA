# 3. Proposed schema changes and contracts

Final (owner-approved 2026-12-08, D7: state-based sync). All changes are additive migrations after `202611280001`.
Conventions follow the existing files:
- `security definer` and `set search_path = ''`;
- `pg_catalog.*` qualified calls;
- RLS enabled **and forced** on new tables;
- `revoke all … from public, anon, authenticated, service_role`, then
  explicit minimal grants.

The SQL below is a design sketch. The exact 1A-1 scope is in
[11-phase-1a-spec.md](11-phase-1a-spec.md).

Existing constraint names, verified on 2026-12-08 by loading the real
`202611160001` DDL into a throwaway local PostgreSQL:

| Table | Constraint | Definition today |
|---|---|---|
| `app_private.campus_wins_submissions` | `campus_wins_submissions_template_key_check` | `template_key in ('top3','workshop','project','helped')` |
| | `campus_wins_submissions_status_check` | `status in ('pending','approved','rejected','hidden','removed')` |
| | `campus_wins_submissions_check` | `status <> 'approved' or (moderated_at, public_author_name, approved_avatar_key, approved_avatar_family all not null)` |
| | `campus_wins_submissions_approved_avatar_key_check` | allowlist or null (replaced by `202611280001`) |
| | `campus_wins_submissions_approved_avatar_family_check` | `ink`/`cartoon3d` or null |
| | index `campus_wins_one_pending_per_account_idx` | unique `(owner_account_id) where status = 'pending'` |
| `public.campus_wins_public` | `campus_wins_public_template_key_check` | same four templates |
| | `avatar_key`, `avatar_family` | **NOT NULL** + allowlist checks |
| | trigger `campus_wins_public_requires_approval` | `app_private.assert_public_campus_win()` compares template, name, avatar key and family with the approved submission |

## 1A-1: Campus Wins foundation (no new behaviour)
Summary (full spec in 11):
- `app_private.feature_flags` + `app_private.feature_enabled(key)` + owner-only
  `app_private.operator_set_feature_flag(key, enabled)` (audited).
- `campus_wins_submissions`:
  - `source_kind text not null default 'student'` (`student|system|staff|peer`);
  - `status` widened with `withdrawn`;
  - template check widened to the source-specific set;
  - `campus_wins_submissions_check` replaced by source-specific approval checks;
  - pending-index predicate narrowed to student posts.
- `campus_wins_public`:
  - `avatar_key`/`avatar_family` become nullable, with a check that keeps them
    required for student posts;
  - template check widened;
  - `assert_public_campus_win` becomes source-aware.
- `submit_campus_win` counts only `source_kind = 'student'`.
- `public_campus_wins_v2` adds `submission.source_kind = 'student'`, so
  non-student rows can never appear through the current API.

## 1A-2: recognition core (sync, achievements, health)

```sql
create table app_private.recognition_config (
  singleton boolean primary key default true check (singleton),
  auto_min_tier text not null default 'podium' check (auto_min_tier in ('elite','podium','champion')),
  celebration_cutoff timestamptz,                -- null: nothing publishes; forward-only setter, audited
  show_level boolean not null default false,     -- D3
  feed_digest_threshold smallint not null default 2 check (feed_digest_threshold between 1 and 30),
  max_consecutive_system smallint not null default 1 check (max_consecutive_system between 1 and 10),
  notification_retention_days smallint not null default 90 check (notification_retention_days between 7 and 365),
  updated_at timestamptz not null default pg_catalog.now()
);

create table app_private.achievements (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  account_id uuid not null references app_private.accounts(id) on delete cascade,
  period_id uuid not null references app_private.reward_periods(id) on delete restrict,
  kind text not null,                             -- copied from reward_periods.source_kind
  entitled_tier text check (entitled_tier in ('elite','podium','champion')),
  reference_version bigint,                       -- publication version used for evidence
  effective_tier text check (effective_tier in ('elite','podium','champion')),
  state text not null check (state in ('active','revoked','needs_review')),
  reconcile_suggested boolean not null default false,
  revision bigint not null default 0,             -- compare-and-set for concurrent writers
  first_earned_at timestamptz not null,
  updated_at timestamptz not null,
  notified_tier text,                             -- applied effects (1A-3)
  published_tier text,                            -- applied effects (1A-4)
  unique (account_id, period_id),
  check ((state = 'active') = (effective_tier is not null))
);
create table app_private.achievement_history (   -- append-only (statement trigger like reward_events)
  id bigint generated always as identity primary key,
  achievement_id uuid not null references app_private.achievements(id) on delete cascade,
  change text not null check (change in ('earned','upgraded','downgraded','revoked','restored','review')),
  effective_tier text, entitled_tier text, reference_version bigint,
  occurred_at timestamptz not null default pg_catalog.clock_timestamp()
);
create table app_private.recognition_work (       -- failure bookkeeping only; the diff is the queue
  account_id uuid not null references app_private.accounts(id) on delete cascade,
  period_id uuid not null references app_private.reward_periods(id) on delete cascade,
  step text not null check (step in ('record','notify','publish')),
  state text not null check (state in ('retrying','stalled')),
  attempts smallint not null check (attempts between 1 and 50),
  last_error text not null check (last_error ~ '^[0-9A-Z]{5}$'),     -- SQLSTATE only
  input_hash text not null,                       -- desired state hash; a change resets attempts
  next_attempt_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (account_id, period_id, step)
);
create table app_private.recognition_status (
  singleton boolean primary key default true check (singleton),
  last_run_at timestamptz, last_success_at timestamptz,
  last_result jsonb not null default '{}'::jsonb   -- counts only
);
alter table app_private.campus_wins_submissions
  add column source_achievement_id uuid
    constraint campus_wins_submissions_source_achievement_fkey references app_private.achievements(id) on delete set null,
  add column achievement_tier text check (achievement_tier is null or achievement_tier in ('elite','podium','champion')),
  add column period_label text check (period_label is null or period_label ~ '^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$');
-- 1A-4 adds: check (source_kind <> 'system' or (source_achievement_id is not null and achievement_tier is not null and period_label is not null))
--            (NOT VALID is unnecessary: no system rows can exist before 1A-4)
create index reward_events_processed_period_idx
  on app_private.reward_events (period_id, id desc) where event_kind = 'processed';   -- index only; no trigger
create unique index campus_wins_one_post_per_achievement_idx
  on app_private.campus_wins_submissions (source_achievement_id) where source_achievement_id is not null;
```

| Function | Access | Contract |
|---|---|---|
| `app_private.recognition_desired()` | private | set-returning `(account_id, period_id, kind, entitled_tier, reference_version, reference_tier, effective_tier, state)` per §2.4 of 02 |
| `app_private.sync_recognition(p_limit int default 200)` | owner only; called by cron and by `public.run_recognition_sync()` | returns `jsonb` counts `{busy, examined, recorded, skippedLocked, failed, stalled}`; no-op unless `recognition_intake` |
| `public.run_recognition_sync()` | `rewards.process` (admin AAL2) | wrapper, limit 200, returns counts |
| `public.recognition_health()` | `rewards.process` | `{flags, cutoff, lastSuccessAt, stale, pending, retrying, stalled, reconcileSuggested, failures:[{periodKey, step, sqlstate, attempts}]}`. No names or account ids: counts per period plus the list of failure rows with an opaque `ref` (hash of account+period+step, HMAC not needed because it is never public) |
| `public.retry_recognition_work(p_ref text)` | `rewards.process`, audited `recognition.retry` | resets attempts/next time |
| `public.reconcile_recognition(p_period_key text)` | `rewards.process`, audited | re-runs every unit of one period |
| `app_private.operator_set_celebration_cutoff(p_at timestamptz)` | owner only, audited | forward-only (02 §3.5) |
| `public.restore_my_earlier_celebrations()` (1A-4) | student, audited | D2 explicit restore |
| cron `academic-arena-recognition-sync` | `*/5 * * * *` | `select app_private.sync_recognition(200)` |

The BFF `POST /api/staff/rewards/process` calls `run_recognition_sync()`
after a successful grant. The response gains `recognition: "synced" |
"deferred"`. The grant result is unchanged.

## 1A-3: notification core

```sql
create table app_private.notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  recipient_account_id uuid not null references app_private.accounts(id) on delete cascade,
  category text not null check (category in ('achievements','moderation','reactions','recognition','nominations')),
  kind text not null check (kind in ('achievement.earned','submission.approved','submission.rejected','reactions.received')),
  group_key text not null check (group_key ~ '^[a-z]+:[0-9a-f-]{36}$'),
  subject_post_id uuid references app_private.campus_wins_submissions(id) on delete cascade,
  subject_achievement_id uuid references app_private.achievements(id) on delete cascade,
  event_count integer not null default 1 check (event_count between 1 and 100000),
  invitation text check (invitation in ('open','accepted','declined')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  read_at timestamptz, celebrated_at timestamptz, withdrawn_at timestamptz,
  expires_at timestamptz not null
);
create unique index notifications_open_group_idx on app_private.notifications (recipient_account_id, group_key) where read_at is null;
create index notifications_recipient_idx on app_private.notifications (recipient_account_id, updated_at desc, id);
create table app_private.reaction_notice_ledger (
  post_id uuid not null references app_private.campus_wins_submissions(id) on delete cascade,
  reactor_account_id uuid not null references app_private.accounts(id) on delete cascade,
  first_reacted_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (post_id, reactor_account_id)
);
create table app_private.student_notification_settings (
  account_id uuid primary key references app_private.accounts(id) on delete cascade,
  notify_achievements boolean not null default true,
  notify_moderation boolean not null default true,
  notify_reactions boolean not null default true,
  celebration_popups boolean not null default true,
  updated_at timestamptz not null default pg_catalog.now()
);
create table app_private.feed_cursors (
  account_id uuid primary key references app_private.accounts(id) on delete cascade,
  wins_seen_at timestamptz not null
);
create table app_private.reaction_rate_buckets (   -- same window pattern as login_rate_limit_buckets
  account_id uuid primary key references app_private.accounts(id) on delete cascade,
  window_started_at timestamptz not null, write_count integer not null check (write_count > 0)
);
```

| Function | Access | Contract |
|---|---|---|
| `app_private.notify(recipient, category, kind, group_key, post_id, achievement_id)` | private | respects flags, preferences, suspended recipient; upsert semantics of 02 §7.2 |
| trigger `campus_wins_reaction_notice` on `campus_wins_reactions` AFTER INSERT OR UPDATE OF reaction_key | — | ledger insert; `notify` only on new ledger row; ignores self; no-op when `notifications` off |
| `set_campus_win_reaction` | replaced | adds the reaction rate limit (60 writes / 10 min → `AAW07`), otherwise identical |
| `moderate_campus_win` | replaced | source-aware approval (no look snapshot for non-student sources); `withdrawn` never accepted from moderators; `notify(submission.*)` for student posts; withdraws reaction notifications on hide/remove |
| `public.my_notifications(p_before timestamptz, p_before_id uuid, p_limit int)` | authenticated student | ≤ 30, own only, availability computed via projection |
| `public.my_notification_summary()` | authenticated student | `{unread, latestWinAt, winsSeenAt, celebration}` |
| `public.mark_notifications_read(p_ids uuid[], p_all boolean)` | authenticated student | ≤ 100 ids; filters on own rows |
| `public.mark_celebration_shown(p_id uuid)` | authenticated student | once |
| `public.set_wins_seen(p_seen_at timestamptz)` | authenticated student | monotonic, clamped to now |
| `public.my_notification_settings()` / `save_my_notification_settings(...)` | authenticated student | exact keys |
| cron `academic-arena-notification-retention` | daily | expired notifications; keep ≤ 200 per recipient |

## 1A-4: celebration publication and feed v3

- `app_private.student_recognition_settings (account_id, auto_celebrate,
  consented_at, invited_achievement_id, updated_at)`, plus `restored_achievement_ids` via a small `celebration_restores (account_id, achievement_id, restored_at)` table (D2), plus
  per-achievement invitation state on the notification.
- Sync step 3 `publish`: create or update or withdraw or restore system posts
  (`status` approved/withdrawn, `moderated_by` null, `moderated_at` =
  publication time, `period_label`, `achievement_tier`).
- `app_private.recognition_visible(post_id)`;
  `public.public_campus_wins_v3(p_category, p_source, p_period_label, p_before_at, p_before_kind, p_before_id, p_limit)`
  with digests and interleave (02 §8); `public.public_campus_win(p_post_id)`;
  `public.public_campus_wins_latest()`; `public.public_feature_state_v3()`.
- `public.accept_celebration_invitation(p_notification_id)` /
  `decline_celebration_invitation`, `public.my_recognition_settings()` /
  `save_my_recognition_settings(...)`, all audited for consent changes.
- `my_campus_wins` replaced: includes the student's system posts with
  visibility state (`public` / `private` / `withdrawn`).

## BFF API contracts (JSON, all `no-store`)

```
1A-2  POST /api/staff/rewards/process        → existing body + {recognition:"synced"|"deferred"}
      GET  /api/staff/recognition/health      admin AAL2
      POST /api/staff/recognition/retry       admin AAL2 + CSRF   {ref}
1A-3  GET  /api/me/notifications/summary      {unread, latestWinAt, winsSeenAt, celebration:{id, tier, period}|null}
      GET  /api/me/notifications?before=&beforeId=   {items:[{id, kind, category, count, created, read, available, link?, invitation?}], next}
      POST /api/me/notifications/read         CSRF {ids:[uuid]} | {all:true}
      POST /api/me/notifications/:id/celebrated   CSRF
      POST /api/me/wins-seen                  CSRF {seenAt}
      GET|PUT /api/me/notification-settings   CSRF on PUT, exact keys
1A-4  GET  /api/public/campus-wins?category=&source=all|students|celebrations&period=&cursor=
           {items:[{kind:"post", post:{id, author, v2?|avatar?, type, source, tier?, period?, level?, created, counts}}
                   |{kind:"digest", period, tier, count, faces:[≤3 look-or-neutral]}], next}
      GET  /api/public/campus-wins/:id        {post} | 404 (identical for every hidden reason)
      GET  /api/public/campus-wins/latest     {latestAt}
      POST /api/me/celebrations/:notificationId/accept | decline   CSRF
      GET|PUT /api/me/recognition-settings     {autoCelebrate, showEarlier}
```

`link` is built by the BFF from an allowlist (`/?win=<uuid>`,
`/?page=wins&mine=1`). It is never stored.

## Future producers (not built)
A new source of achievements is a new `reward_periods.source_kind` (or, for
non-reward achievements such as missions or streaks, a new `kind` with its
own desired-state function added to `recognition_desired()`). The sync,
effects, consent and notifications are reused unchanged.

## Appendix A: REJECTED alternative (trigger on `reward_events`)
Rejected by the owner (D7, 2026-12-08). Kept for the record only. Do not implement:
- `app_private.recognition_inbox (id, source_kind='reward_event', source_key text, account_id uuid /*no FK*/, period_id uuid /*no FK*/, created_at, unique(source_kind, source_key))`;
- `AFTER INSERT ON app_private.reward_events FOR EACH ROW WHEN (new.event_kind in ('granted','regranted','revoked') and new.target_account_id is not null)`
  executes a `security definer` function whose body is one
  `insert … on conflict do nothing`, with no exception handler. Swallowing
  errors would lose events silently, so a failure aborts the grant, and staff
  retry it (it is idempotent);
- there are no foreign keys or lookups in the trigger, so the only remaining
  failure modes are infrastructure failures that would fail the grant anyway;
- the sync would then process only accounts named in the inbox, plus a daily
  full diff (still required to catch manual SQL corrections);
- install it in production only after a successful live reward cycle (approved gate).

Because the full diff is required in both designs, the trigger adds risk inside
the reward transaction without removing any work. That is why §3.2 of 02
recommends against it.
