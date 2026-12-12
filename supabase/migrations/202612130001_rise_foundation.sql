-- Arena: Rise, part 1 of 4: switches, permissions, tables and seed data.
-- Additive only. Nothing here changes an existing student, leaderboard reward,
-- character or Campus Wins row, and no migration turns any switch on.
--
-- Privacy: participation records are attendance data. They live in
-- app_private, every table has forced RLS with no policy and no grant, and only
-- the SECURITY DEFINER functions in parts 2 to 4 reach them.

-- ---------------------------------------------------------------------------
-- Switches. They share the audited, owner-only mechanism of Campus Wins.
--   rise_import        staff may preview and commit imports
--   rise_progression   committed data is reconciled into XP and projections
--   rise_rewards       reaching a tier grants new items (needs progression)
--   rise_student_view  students may read their own progress and equip items
--   rise_notifications unlock receipts are offered for reveal (needs the two above)
-- Items already earned stay owned whatever the switches say.
alter table app_private.feature_flags drop constraint feature_flags_flag_key_check;
alter table app_private.feature_flags add constraint feature_flags_flag_key_check check (flag_key in (
  'recognition_intake', 'notifications', 'achievement_notifications', 'auto_celebrations',
  'celebration_popups', 'home_wins_preview', 'engagement_metrics',
  'wins_composer_v2', 'staff_recognition', 'peer_shoutouts', 'group_recognition',
  'rise_import', 'rise_progression', 'rise_rewards', 'rise_student_view', 'rise_notifications'));
insert into app_private.feature_flags (flag_key) values
  ('rise_import'), ('rise_progression'), ('rise_rewards'), ('rise_student_view'), ('rise_notifications');
insert into app_private.feature_flag_dependencies (flag_key, requires_key) values
  ('rise_rewards', 'rise_progression'),
  ('rise_notifications', 'rise_rewards'),
  ('rise_notifications', 'rise_student_view');

-- Least privilege: publishers may load participation; only administrators may
-- configure seasons, finalise weeks or change already verified data.
insert into app_private.role_permissions (role_name, permission_key) values
  ('admin', 'rise.configure'), ('admin', 'rise.import'), ('admin', 'rise.correct'),
  ('publisher', 'rise.import');

-- ---------------------------------------------------------------------------
-- Versioned policies (immutable) and the reward catalogue (seeded).
create table app_private.rise_policies (
  policy_id text not null check (policy_id ~ '^[a-z][a-z0-9-]{1,47}$'),
  version integer not null check (version >= 1),
  body jsonb not null check (pg_catalog.jsonb_typeof(body) = 'object'),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (policy_id, version)
);
insert into app_private.rise_policies (policy_id, version, body) values ('rise-provisional', 2, '{
  "id": "rise-provisional", "version": 2,
  "attendance": {"weeklyMaxXp": 100, "targetPercent": 80},
  "activities": {"xp": {"quiz": 10, "workshop": 10}, "weeklyCapXp": 20},
  "season": {"targetXpPerTeachingWeek": 80, "tierPercents": [5, 15, 25, 35, 45, 55, 65, 75, 85, 100], "lateEnrolmentFloorPercent": 50},
  "momentum": {"graceWeeksPerSeason": 1},
  "lateEnrolment": "prorate"
}'::jsonb);
-- Institutional sign-off, recorded by the database owner. Required before a
-- non-synthetic season can open.
create table app_private.rise_policy_approvals (
  policy_id text not null,
  version integer not null,
  reference text not null check (pg_catalog.length(reference) between 3 and 120),
  approved_at timestamptz not null default pg_catalog.now(),
  primary key (policy_id, version),
  foreign key (policy_id, version) references app_private.rise_policies (policy_id, version)
);

create table app_private.rise_catalogue (
  item_key text primary key check (item_key ~ '^[a-z][a-z0-9._-]{2,63}$'),
  slot text not null check (slot in ('title', 'emblem', 'scene', 'frame', 'accent', 'banner')),
  label text not null check (pg_catalog.length(label) between 1 and 48),
  -- The default tier in the first season's reward track.
  default_tier smallint check (default_tier between 1 and 10),
  sort_order smallint not null unique
);
-- Configuration targets, not approved artwork (docs/rise/02-artwork-matrix.md).
insert into app_private.rise_catalogue (item_key, slot, label, default_tier, sort_order) values
  ('rise.title.kickoff', 'title', 'Kickoff', 1, 1),
  ('rise.emblem.spark-crest', 'emblem', 'Spark Crest', 2, 2),
  ('rise.scene.night-laps', 'scene', 'Night Laps', 3, 3),
  ('rise.title.showing-up', 'title', 'Showing Up', 4, 4),
  ('rise.frame.relay', 'frame', 'Relay Frame', 5, 5),
  ('rise.scene.sunrise-stadium', 'scene', 'Sunrise Stadium', 6, 6),
  ('rise.accent.velocity', 'accent', 'Velocity', 7, 7),
  ('rise.emblem.ridgeline-crest', 'emblem', 'Ridgeline Crest', 8, 8),
  ('rise.banner.ascent-champion', 'banner', 'Ascent Champion', 9, 9),
  ('rise.scene.the-summit', 'scene', 'The Summit', 10, 10);
-- An item counts as production art only once the owner records an approval.
create table app_private.rise_artwork_approvals (
  item_key text primary key references app_private.rise_catalogue (item_key),
  reference text not null check (pg_catalog.length(reference) between 3 and 120),
  approved_at timestamptz not null default pg_catalog.now()
);

-- ---------------------------------------------------------------------------
-- Seasons.
create table app_private.rise_seasons (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  season_key text not null unique check (season_key ~ '^[a-z0-9][a-z0-9-]{2,31}$'),
  title text not null check (title ~ '^[A-Za-z0-9][A-Za-z0-9 .:&-]{0,47}$'),
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'archived')),
  -- One attendance contract per season.
  contract text not null check (contract in ('sessions', 'weekly')),
  -- Fictional test season: may open without institutional approvals, and only
  -- where the fictional-data gate is on (never a hosted production project).
  synthetic boolean not null default false,
  policy_id text not null,
  policy_version integer not null,
  -- Bumped by every change; an import preview is bound to it.
  revision bigint not null default 1,
  created_by uuid references app_private.accounts (id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  opened_at timestamptz,
  closed_at timestamptz,
  archived_at timestamptz,
  foreign key (policy_id, policy_version) references app_private.rise_policies (policy_id, version),
  check (status = 'draft' or opened_at is not null)
);
create unique index rise_seasons_one_open_idx on app_private.rise_seasons ((true)) where status = 'open';

create table app_private.rise_season_weeks (
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  week_no smallint not null check (week_no between 1 and 60),
  teaching boolean not null default true,
  label text check (label ~ '^[A-Za-z0-9][A-Za-z0-9 .:&-]{0,47}$'),
  -- Optional activities known to be on offer. Absent means "unknown", never "missed".
  opportunities text[] not null default '{}' check (opportunities <@ array['quiz', 'workshop']),
  finalized_at timestamptz,
  finalized_by uuid references app_private.accounts (id) on delete set null,
  primary key (season_id, week_no)
);

create table app_private.rise_season_rewards (
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  tier smallint not null check (tier between 1 and 10),
  item_key text not null references app_private.rise_catalogue (item_key),
  primary key (season_id, tier, item_key)
);

-- Opaque participation reference <-> account. The reference is what appears in
-- import files; it must never be a university number.
create table app_private.rise_student_refs (
  account_id uuid primary key references app_private.accounts (id) on delete cascade,
  student_ref text not null unique
    check (student_ref ~ '^[a-z0-9][a-z0-9._-]{0,47}$' and student_ref !~ '^[0-9]+$'),
  created_at timestamptz not null default pg_catalog.now()
);
create table app_private.rise_participants (
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  account_id uuid not null references app_private.rise_student_refs (account_id) on delete cascade,
  eligible_from_week smallint not null check (eligible_from_week between 1 and 60),
  eligible_to_week smallint check (eligible_to_week between 1 and 60),
  primary key (season_id, account_id),
  check (eligible_to_week is null or eligible_to_week >= eligible_from_week)
);
create table app_private.rise_sessions (
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  session_key text not null check (session_key ~ '^[a-z0-9][a-z0-9._:-]{0,47}$'),
  week_no smallint not null check (week_no between 1 and 60),
  course_ref text not null check (course_ref ~ '^[a-z0-9][a-z0-9._:-]{0,47}$'),
  cancelled boolean not null default false,
  primary key (season_id, session_key)
);
create table app_private.rise_enrolments (
  season_id uuid not null,
  account_id uuid not null,
  course_ref text not null check (course_ref ~ '^[a-z0-9][a-z0-9._:-]{0,47}$'),
  from_week smallint not null check (from_week between 1 and 60),
  to_week smallint not null check (to_week between 1 and 60),
  primary key (season_id, account_id, course_ref),
  foreign key (season_id, account_id) references app_private.rise_participants (season_id, account_id) on delete cascade,
  check (to_week >= from_week)
);

-- ---------------------------------------------------------------------------
-- Canonical participation records, their history, previews and batches.
create table app_private.rise_records (
  season_id uuid not null,
  account_id uuid not null,
  record_type text not null check (record_type in ('session', 'week', 'activity')),
  record_key text not null check (record_key ~ '^[a-z0-9][a-z0-9._:-]{0,47}$'),
  week_no smallint not null check (week_no between 1 and 60),
  payload jsonb not null check (pg_catalog.jsonb_typeof(payload) = 'object'),
  removed boolean not null default false,
  batch_id uuid not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (season_id, account_id, record_type, record_key),
  foreign key (season_id, account_id) references app_private.rise_participants (season_id, account_id) on delete cascade
);
create index rise_records_week_idx on app_private.rise_records (season_id, week_no);

create table app_private.rise_record_history (
  id bigint generated always as identity primary key,
  season_id uuid not null,
  account_id uuid not null,
  record_type text not null,
  record_key text not null,
  previous jsonb,
  next jsonb,
  reason text check (reason in ('register_error', 'late_evidence', 'excusal_approved', 'session_cancelled', 'identity_error')),
  batch_id uuid not null,
  changed_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index rise_record_history_key_idx on app_private.rise_record_history (season_id, account_id);

-- A preview holds only the rows that would change, keyed by account, and
-- expires. Raw files are never stored.
create table app_private.rise_import_previews (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  actor_account_id uuid not null references app_private.accounts (id) on delete cascade,
  kind text not null check (kind in ('roster', 'schedule', 'enrolment', 'sessions', 'weekly', 'activities')),
  mode text not null check (mode in ('patch', 'replace')),
  base_revision bigint not null,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  changes jsonb not null,
  summary jsonb not null,
  error_count integer not null,
  unmatched_count integer not null,
  has_corrections boolean not null,
  expires_at timestamptz not null default pg_catalog.clock_timestamp() + interval '30 minutes'
);
create table app_private.rise_import_batches (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  kind text not null,
  mode text not null,
  file_sha256 text not null,
  actor_account_id uuid references app_private.accounts (id) on delete set null,
  committed_at timestamptz not null default pg_catalog.clock_timestamp(),
  counts jsonb not null,
  is_correction boolean not null,
  correction_reason text,
  revision_after bigint not null
);
create index rise_import_batches_season_idx on app_private.rise_import_batches (season_id, committed_at desc);

-- Participants waiting to be reconciled. Durable: an interrupted run resumes.
create table app_private.rise_reconcile_queue (
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  is_correction boolean not null default false,
  batch_id uuid,
  enqueued_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (season_id, account_id)
);

-- ---------------------------------------------------------------------------
-- Derived results. The ledger is append-only; the projections are rebuildable.
create table app_private.rise_xp_ledger (
  id bigint generated always as identity primary key,
  -- Plain ids (no foreign keys): a cascade would have to rewrite history.
  season_id uuid not null,
  account_id uuid not null,
  week_no smallint not null check (week_no between 1 and 60),
  source text not null check (source in ('attendance', 'activity')),
  delta integer not null check (delta <> 0),
  reason text not null check (reason in ('award', 'recalculated_up', 'correction')),
  policy_version integer not null,
  batch_id uuid,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index rise_xp_ledger_account_idx on app_private.rise_xp_ledger (account_id, season_id);

create table app_private.rise_week_progress (
  season_id uuid not null,
  account_id uuid not null,
  week_no smallint not null,
  status text not null check (status in ('break', 'not-enrolled', 'ended', 'exempt', 'met', 'missed', 'pending', 'open', 'upcoming')),
  attendance_xp integer not null check (attendance_xp >= 0),
  activity_xp integer not null check (activity_xp >= 0),
  missions jsonb not null,
  primary key (season_id, account_id, week_no),
  foreign key (season_id, account_id) references app_private.rise_participants (season_id, account_id) on delete cascade
);
create table app_private.rise_season_progress (
  season_id uuid not null,
  account_id uuid not null,
  xp integer not null check (xp >= 0),
  target integer not null check (target >= 0),
  tiers_reached smallint not null check (tiers_reached between 0 and 10),
  next_threshold integer,
  complete boolean not null,
  momentum_current integer not null,
  momentum_best integer not null,
  momentum_provisional integer,
  grace_available smallint not null,
  pending_weeks smallint not null,
  unlocks_held boolean not null,
  policy_version integer not null,
  corrected_at timestamptz,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (season_id, account_id),
  foreign key (season_id, account_id) references app_private.rise_participants (season_id, account_id) on delete cascade
);

create table app_private.rise_account_achievements (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  achievement_key text not null check (achievement_key ~ '^[a-z][a-z0-9:-]{2,63}$'),
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  awarded_at timestamptz not null default pg_catalog.clock_timestamp(),
  revoked_at timestamptz,
  primary key (account_id, achievement_key)
);

-- Item ownership from independent sources: owned while any source is active.
create table app_private.rise_entitlements (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  item_key text not null references app_private.rise_catalogue (item_key),
  source_kind text not null check (source_kind in ('arena_pass', 'staff_grant')),
  source_ref text not null check (source_ref ~ '^[a-z0-9][a-z0-9:._-]{2,95}$'),
  granted_at timestamptz not null default pg_catalog.clock_timestamp(),
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason in ('participation_corrected', 'granted_in_error')),
  primary key (account_id, item_key, source_kind, source_ref),
  check ((revoked_at is null) = (revoke_reason is null))
);
create table app_private.rise_unlock_receipts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  item_key text not null references app_private.rise_catalogue (item_key),
  source_ref text not null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  acknowledged_at timestamptz,
  unique (account_id, item_key, source_ref)
);
create table app_private.rise_loadouts (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  slot text not null check (slot in ('title', 'emblem', 'scene', 'frame', 'accent', 'banner')),
  item_key text not null references app_private.rise_catalogue (item_key),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (account_id, slot)
);

-- ---------------------------------------------------------------------------
-- Guards.
create function app_private.rise_refuse_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = '42501', message = 'this Rise history is append-only';
end
$$;
create trigger rise_policies_immutable before update or delete or truncate on app_private.rise_policies
for each statement execute function app_private.rise_refuse_change();
create trigger rise_xp_ledger_append_only before update or delete or truncate on app_private.rise_xp_ledger
for each statement execute function app_private.rise_refuse_change();
create trigger rise_record_history_append_only before update or delete or truncate on app_private.rise_record_history
for each statement execute function app_private.rise_refuse_change();

create function app_private.rise_owns(p_account_id uuid, p_item_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app_private.rise_entitlements as entitlement
    where entitlement.account_id = p_account_id and entitlement.item_key = p_item_key and entitlement.revoked_at is null
  )
$$;

-- Database write boundary: nothing, by any path, can equip an item that is not
-- owned or that belongs to another slot.
create function app_private.rise_guard_loadout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from app_private.rise_catalogue as item where item.item_key = new.item_key and item.slot = new.slot)
    or not app_private.rise_owns(new.account_id, new.item_key) then
    raise exception using errcode = 'AAC01', message = 'item not owned';
  end if;
  return new;
end
$$;
create trigger rise_loadout_guard before insert or update on app_private.rise_loadouts
for each row execute function app_private.rise_guard_loadout();

do $$
declare
  name text;
begin
  foreach name in array array[
    'rise_policies', 'rise_policy_approvals', 'rise_catalogue', 'rise_artwork_approvals', 'rise_seasons',
    'rise_season_weeks', 'rise_season_rewards', 'rise_student_refs', 'rise_participants', 'rise_sessions',
    'rise_enrolments', 'rise_records', 'rise_record_history', 'rise_import_previews', 'rise_import_batches',
    'rise_reconcile_queue', 'rise_xp_ledger', 'rise_week_progress', 'rise_season_progress',
    'rise_account_achievements', 'rise_entitlements', 'rise_unlock_receipts', 'rise_loadouts']
  loop
    execute pg_catalog.format('alter table app_private.%I enable row level security', name);
    execute pg_catalog.format('alter table app_private.%I force row level security', name);
    execute pg_catalog.format('revoke all on table app_private.%I from public, anon, authenticated, service_role', name);
  end loop;
end
$$;
revoke all on function app_private.rise_refuse_change() from public, anon, authenticated, service_role;
revoke all on function app_private.rise_owns(uuid, text) from public, anon, authenticated, service_role;
revoke all on function app_private.rise_guard_loadout() from public, anon, authenticated, service_role;

-- Owner-only institutional sign-offs.
create function app_private.operator_approve_rise_policy(p_policy_id text, p_version integer, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into app_private.rise_policy_approvals (policy_id, version, reference) values (p_policy_id, p_version, p_reference)
  on conflict (policy_id, version) do update set reference = excluded.reference, approved_at = pg_catalog.clock_timestamp();
  insert into app_private.audit_events (action_key, reason_code) values ('rise.policy.approved', 'operator');
end
$$;
create function app_private.operator_approve_rise_artwork(p_item_key text, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into app_private.rise_artwork_approvals (item_key, reference) values (p_item_key, p_reference)
  on conflict (item_key) do update set reference = excluded.reference, approved_at = pg_catalog.clock_timestamp();
  insert into app_private.audit_events (action_key, reason_code) values ('rise.artwork.approved', 'operator');
end
$$;
revoke all on function app_private.operator_approve_rise_policy(text, integer, text) from public, anon, authenticated, service_role;
revoke all on function app_private.operator_approve_rise_artwork(text, text) from public, anon, authenticated, service_role;
