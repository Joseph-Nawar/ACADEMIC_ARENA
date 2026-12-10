-- Campus Wins V2, slice 1A-2: recognition core (state-based sync, achievements, health).
-- Achievements are DERIVED from committed reward state only; nothing here is a trigger on a
-- reward table, and no reward or publication transaction is touched. The sync is gated by the
-- recognition_intake flag (off by default), so applying this migration changes nothing.
-- Owner decision D7 (2026-12-08): state-based sync, no inbox, no trigger.

do $$
begin
  if to_regclass('app_private.feature_flags') is null or to_regclass('app_private.reward_periods') is null
    or to_regclass('app_private.cosmetic_entitlements') is null then
    raise exception using errcode = 'P0001', message = 'recognition core: the foundation and Release B baselines are not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Configuration (single row). The cutoff is NULL by default: nothing publishes.
-- ---------------------------------------------------------------------------
create table app_private.recognition_config (
  singleton boolean primary key default true check (singleton),
  auto_min_tier text not null default 'podium' check (auto_min_tier in ('elite', 'podium', 'champion')),
  celebration_cutoff timestamptz,
  -- When automatic celebrations were FIRST switched on (kept across later off/on rollbacks); set by the sync.
  celebrations_enabled_since timestamptz,
  show_level boolean not null default false,
  feed_digest_threshold smallint not null default 2 check (feed_digest_threshold between 1 and 30),
  max_consecutive_system smallint not null default 1 check (max_consecutive_system between 1 and 10),
  notification_retention_days smallint not null default 90 check (notification_retention_days between 7 and 365),
  notifications_per_recipient smallint not null default 200 check (notifications_per_recipient between 20 and 1000),
  -- Week boundaries (Monday) and daily buckets for engagement reporting follow the institution, not the server.
  institution_timezone text not null default 'Africa/Cairo' check (institution_timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$'),
  updated_at timestamptz not null default pg_catalog.now()
);
insert into app_private.recognition_config (singleton) values (true);

-- ---------------------------------------------------------------------------
-- Achievements: one per (student, earning period). Champion, Podium and Elite are tiers of it.
-- ---------------------------------------------------------------------------
create table app_private.achievements (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  period_id uuid not null references app_private.reward_periods (id) on delete restrict,
  kind text not null,
  entitled_tier text check (entitled_tier in ('elite', 'podium', 'champion')),
  reference_version bigint,
  reference_tier text check (reference_tier in ('elite', 'podium', 'champion')),
  effective_tier text check (effective_tier in ('elite', 'podium', 'champion')),
  state text not null check (state in ('active', 'revoked', 'needs_review')),
  reconcile_suggested boolean not null default false,
  revision bigint not null default 0,
  first_earned_at timestamptz not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  notified_tier text check (notified_tier in ('elite', 'podium', 'champion')),
  published_tier text check (published_tier in ('elite', 'podium', 'champion')),
  unique (account_id, period_id),
  check ((state = 'active') = (effective_tier is not null))
);
create index achievements_period_idx on app_private.achievements (period_id);

create table app_private.achievement_history (
  id bigint generated always as identity primary key,
  achievement_id uuid not null references app_private.achievements (id) on delete cascade,
  change text not null check (change in ('earned', 'upgraded', 'downgraded', 'revoked', 'restored', 'review')),
  effective_tier text, entitled_tier text, reference_version bigint,
  occurred_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index achievement_history_achievement_idx on app_private.achievement_history (achievement_id, id);
create function app_private.achievement_history_append_only()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception using errcode = '42501', message = 'achievement history is append-only';
end
$$;
create trigger achievement_history_append_only
before update or truncate on app_private.achievement_history
for each statement execute function app_private.achievement_history_append_only();
-- (Deletes happen only by cascade when an account is removed, which a statement trigger cannot tell apart.)

-- Failure bookkeeping only. The difference between desired and recorded state IS the queue.
create table app_private.recognition_work (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  period_id uuid not null references app_private.reward_periods (id) on delete cascade,
  step text not null check (step in ('record', 'effects')),
  state text not null check (state in ('retrying', 'stalled')),
  attempts smallint not null check (attempts between 1 and 50),
  last_error text not null check (last_error ~ '^[0-9A-Z]{5}$'),
  input_hash text not null,
  next_attempt_at timestamptz not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (account_id, period_id, step)
);
create table app_private.recognition_status (
  singleton boolean primary key default true check (singleton),
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_result jsonb not null default '{}'::jsonb
);
insert into app_private.recognition_status (singleton) values (true);

alter table app_private.recognition_config enable row level security;
alter table app_private.recognition_config force row level security;
alter table app_private.achievements enable row level security;
alter table app_private.achievements force row level security;
alter table app_private.achievement_history enable row level security;
alter table app_private.achievement_history force row level security;
alter table app_private.recognition_work enable row level security;
alter table app_private.recognition_work force row level security;
alter table app_private.recognition_status enable row level security;
alter table app_private.recognition_status force row level security;
revoke all on table app_private.recognition_config, app_private.achievements, app_private.achievement_history,
  app_private.recognition_work, app_private.recognition_status from public, anon, authenticated, service_role;

-- System posts point at their achievement (one post per achievement, by index).
alter table app_private.campus_wins_submissions
  add column source_achievement_id uuid
    constraint campus_wins_submissions_source_achievement_fkey references app_private.achievements (id) on delete set null,
  add column achievement_tier text check (achievement_tier is null or achievement_tier in ('elite', 'podium', 'champion')),
  add column period_label text check (period_label is null or period_label ~ '^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$'),
  add constraint campus_wins_submissions_system_fields_check check (
    source_kind <> 'system' or (source_achievement_id is not null and achievement_tier is not null and period_label is not null));
create unique index campus_wins_one_post_per_achievement_idx
  on app_private.campus_wins_submissions (source_achievement_id) where source_achievement_id is not null;

-- An index only (no trigger): lets the sync find a period's latest processed event.
create index reward_events_processed_period_idx
  on app_private.reward_events (period_id, id desc) where event_kind = 'processed';

-- ---------------------------------------------------------------------------
-- Desired state: one SQL statement = one consistent snapshot (requirement R1).
-- Authority: the committed entitlement. Evidence: the link position in the publication of the
-- period's latest processed event. Recognition never exceeds either.
-- ---------------------------------------------------------------------------
create function app_private.recognition_desired(p_account_id uuid default null, p_period_id uuid default null)
returns table (
  account_id uuid, period_id uuid, kind text, entitled_tier text, reference_version bigint, reference_tier text,
  effective_tier text, state text, reconcile_suggested boolean, earned_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with tiers as (
    select rule.collection_key as tier, rule.max_position,
           (pg_catalog.row_number() over (order by rule.max_position desc))::integer as weight
    from app_private.rank_reward_rules as rule
    where rule.collection_key in ('elite', 'podium', 'champion')
  ),
  pairs as (
    select entitlement.account_id, entitlement.period_id
    from app_private.cosmetic_entitlements as entitlement
    where entitlement.collection_key in ('elite', 'podium', 'champion')
      and (p_account_id is null or entitlement.account_id = p_account_id)
      and (p_period_id is null or entitlement.period_id = p_period_id)
    union
    select achievement.account_id, achievement.period_id
    from app_private.achievements as achievement
    where (p_account_id is null or achievement.account_id = p_account_id)
      and (p_period_id is null or achievement.period_id = p_period_id)
  ),
  entitled as (
    select entitlement.account_id, entitlement.period_id,
           pg_catalog.max(tier.weight) as weight, pg_catalog.min(entitlement.granted_at) as earned_at
    from app_private.cosmetic_entitlements as entitlement
    join tiers as tier on tier.tier = entitlement.collection_key
    where entitlement.revoked_at is null and (p_account_id is null or entitlement.account_id = p_account_id)
      and (p_period_id is null or entitlement.period_id = p_period_id)
    group by entitlement.account_id, entitlement.period_id
  ),
  latest as (
    select distinct on (event.period_id) event.period_id,
           (pg_catalog.substring(event.reason_code, '^v([0-9]{1,12})-'))::bigint as version
    from app_private.reward_events as event
    where event.event_kind = 'processed' and event.period_id in (select pair.period_id from pairs as pair)
    order by event.period_id, event.id desc
  ),
  reference as (
    select distinct on (pair.account_id, pair.period_id) pair.account_id, pair.period_id, latest.version, link.position as link_position
    from pairs as pair
    join latest on latest.period_id = pair.period_id and latest.version is not null
    join app_private.reward_period_snapshots as binding on binding.period_id = pair.period_id
    join public.published_leaderboard_snapshots as snapshot
      on snapshot.id = binding.snapshot_id and snapshot.version_number = latest.version
    left join app_private.published_level_row_links as link
      on link.snapshot_id = snapshot.id and link.account_id = pair.account_id
    order by pair.account_id, pair.period_id, link.position nulls last
  ),
  resolved as (
    select pair.account_id, pair.period_id, entitled.earned_at, reference.version,
           entitled.weight as entitled_weight,
           (select tier.weight from tiers as tier where tier.max_position >= reference.link_position
            order by tier.max_position limit 1) as reference_weight
    from pairs as pair
    left join entitled on entitled.account_id = pair.account_id and entitled.period_id = pair.period_id
    left join reference on reference.account_id = pair.account_id and reference.period_id = pair.period_id
  )
  select resolved.account_id, resolved.period_id, period.source_kind,
         (select tier.tier from tiers as tier where tier.weight = resolved.entitled_weight),
         resolved.version,
         (select tier.tier from tiers as tier where tier.weight = resolved.reference_weight),
         (select tier.tier from tiers as tier
          where tier.weight = case when resolved.entitled_weight is not null and resolved.reference_weight is not null
                                   then least(resolved.entitled_weight, resolved.reference_weight) end),
         case when resolved.entitled_weight is null then 'revoked'
              when resolved.reference_weight is null then 'needs_review'
              else 'active' end,
         resolved.entitled_weight is not null and resolved.reference_weight is not null
           and resolved.entitled_weight <> resolved.reference_weight,
         resolved.earned_at
  from resolved
  join app_private.reward_periods as period on period.id = resolved.period_id
$$;

-- The authoritative tier of ONE (student, period) right now, resolved from committed entitlements and the
-- latest processed publication evidence (the same statement the sync diffs). Null = revoked, unverifiable or
-- missing evidence. Every read surface uses this instead of the recorded achievement row, so a stale record
-- can never be shown (R4). It is per-period: another live earning period never invalidates a historical one.
create function app_private.authoritative_tier(p_account_id uuid, p_period_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- Point lookups only (entitlement key, the period's latest processed event, one snapshot, one link). The
  -- generic recognition_desired() statement computes the same answer for whole sets; a pgTAP test pins them together.
  with tiers as (
    select rule.collection_key as tier, rule.max_position,
           (pg_catalog.row_number() over (order by rule.max_position desc))::integer as weight
    from app_private.rank_reward_rules as rule
    where rule.collection_key in ('elite', 'podium', 'champion')
  ),
  entitled as (
    select pg_catalog.max(tier.weight) as weight
    from app_private.cosmetic_entitlements as entitlement
    join tiers as tier on tier.tier = entitlement.collection_key
    where entitlement.account_id = p_account_id and entitlement.period_id = p_period_id and entitlement.revoked_at is null
  ),
  latest as (
    select (pg_catalog.substring(event.reason_code, '^v([0-9]{1,12})-'))::bigint as version
    from app_private.reward_events as event
    where event.period_id = p_period_id and event.event_kind = 'processed'
    order by event.id desc limit 1
  ),
  reference as (
    select (select tier.weight from tiers as tier where tier.max_position >= link.position order by tier.max_position limit 1) as weight
    from latest
    join app_private.reward_period_snapshots as binding on binding.period_id = p_period_id and latest.version is not null
    join public.published_leaderboard_snapshots as snapshot on snapshot.id = binding.snapshot_id and snapshot.version_number = latest.version
    join app_private.published_level_row_links as link on link.snapshot_id = snapshot.id and link.account_id = p_account_id
    order by link.position limit 1
  )
  select tier.tier
  from tiers as tier, entitled, reference
  where entitled.weight is not null and reference.weight is not null
    and tier.weight = least(entitled.weight, reference.weight)
$$;

-- Serializes the consent, invitation, restore, sync and publication paths of one student (taken first, always).
create function app_private.lock_recognition_account(p_account_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$ select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arena.recognition.account:' || p_account_id::text, 0)) $$;

create function app_private.recognition_tier_weight(p_tier text)
returns integer language sql immutable set search_path = ''
as $$ select case p_tier when 'elite' then 1 when 'podium' then 2 when 'champion' then 3 else 0 end $$;

-- Effect hooks. Each later slice replaces only its own pair (publication, notification).
create function app_private.recognition_publish_lag(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
create function app_private.recognition_publish_apply(p_achievement_id uuid)
returns void language sql security definer set search_path = '' as $$ select $$;
create function app_private.recognition_notify_lag(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
create function app_private.recognition_notify_apply(p_achievement_id uuid)
returns void language sql security definer set search_path = '' as $$ select $$;
create function app_private.recognition_effect_lag(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select app_private.recognition_publish_lag(p_achievement_id) or app_private.recognition_notify_lag(p_achievement_id) $$;
create function app_private.recognition_effect_hash(p_achievement_id uuid)
returns text language sql stable security definer set search_path = ''
as $$ select pg_catalog.md5(achievement.revision::text || ':' || app_private.recognition_publish_lag(achievement.id)::text
                            || ':' || app_private.recognition_notify_lag(achievement.id)::text)
      from app_private.achievements as achievement where achievement.id = p_achievement_id $$;
-- Publish first, then notify, so a notification never describes a post that does not exist yet.
create function app_private.apply_recognition_effects(p_achievement_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if app_private.recognition_publish_lag(p_achievement_id) then
    perform app_private.recognition_publish_apply(p_achievement_id);
  end if;
  if app_private.recognition_notify_lag(p_achievement_id) then
    perform app_private.recognition_notify_apply(p_achievement_id);
  end if;
end
$$;

create function app_private.recognition_backoff(p_attempts integer)
returns interval language sql immutable set search_path = ''
as $$ select case when p_attempts <= 1 then interval '5 minutes' when p_attempts = 2 then interval '30 minutes'
                  when p_attempts = 3 then interval '2 hours' when p_attempts = 4 then interval '12 hours'
                  else interval '24 hours' end $$;

create function app_private.recognition_record_failure(p_account_id uuid, p_period_id uuid, p_step text, p_sqlstate text, p_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous app_private.recognition_work%rowtype;
  next_attempts integer;
  next_state text;
begin
  select work.* into previous from app_private.recognition_work as work
  where work.account_id = p_account_id and work.period_id = p_period_id and work.step = p_step;
  -- A changed desired state starts over; the same failing state counts up.
  next_attempts := case when found and previous.input_hash = p_hash then least(previous.attempts + 1, 50) else 1 end;
  next_state := case when next_attempts >= 8 then 'stalled' else 'retrying' end;
  insert into app_private.recognition_work (account_id, period_id, step, state, attempts, last_error, input_hash, next_attempt_at, updated_at)
  values (p_account_id, p_period_id, p_step, next_state, next_attempts::smallint,
          case when p_sqlstate ~ '^[0-9A-Z]{5}$' then p_sqlstate else 'XX000' end, p_hash,
          pg_catalog.clock_timestamp() + app_private.recognition_backoff(next_attempts), pg_catalog.clock_timestamp())
  on conflict (account_id, period_id, step) do update
    set state = excluded.state, attempts = excluded.attempts, last_error = excluded.last_error,
        input_hash = excluded.input_hash, next_attempt_at = excluded.next_attempt_at, updated_at = excluded.updated_at;
  return next_state = 'stalled';
end
$$;

-- ---------------------------------------------------------------------------
-- The sync. Owner only: called by pg_cron and by public.run_recognition_sync().
-- ---------------------------------------------------------------------------
create function app_private.sync_recognition(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  previous_timeout text;
  c_examined integer := 0;
  c_recorded integer := 0;
  c_effects integer := 0;
  c_failed integer := 0;
  c_stalled integer := 0;
  unit record;
  wanted record;
  ex_row app_private.achievements%rowtype;
  unit_hash text;
  change_kind text;
  new_id uuid;
begin
  if not app_private.feature_enabled('recognition_intake') then
    return pg_catalog.jsonb_build_object('enabled', false);
  end if;
  -- One run at a time. No reward or publication lock is ever taken.
  previous_timeout := pg_catalog.current_setting('lock_timeout');
  perform pg_catalog.set_config('lock_timeout', '5s', true);
  begin
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arena.recognition', 0));
  exception when lock_not_available then
    perform pg_catalog.set_config('lock_timeout', previous_timeout, true);
    return pg_catalog.jsonb_build_object('enabled', true, 'busy', true);
  end;
  perform pg_catalog.set_config('lock_timeout', previous_timeout, true);

  update app_private.recognition_config as config
  set celebrations_enabled_since = (select flag.enabled_at from app_private.feature_flags as flag where flag.flag_key = 'auto_celebrations')
  where config.singleton and config.celebrations_enabled_since is null and app_private.feature_enabled('auto_celebrations');

  -- Step A+B: record the difference between desired and recorded state.
  for unit in
    select difference.account_id, difference.period_id, difference.hash
    from (
      select desired.account_id, desired.period_id,
             pg_catalog.md5(pg_catalog.concat_ws('|', desired.entitled_tier, desired.reference_version, desired.reference_tier,
               desired.effective_tier, desired.state, desired.reconcile_suggested)) as hash,
             (recorded.id is null and desired.state <> 'revoked')
               or (recorded.id is not null and (recorded.state, recorded.effective_tier, recorded.entitled_tier,
                     recorded.reference_version, recorded.reference_tier, recorded.reconcile_suggested)
                   is distinct from (desired.state, desired.effective_tier, desired.entitled_tier,
                     desired.reference_version, desired.reference_tier, desired.reconcile_suggested)) as differs
      from app_private.recognition_desired(null) as desired
      left join app_private.achievements as recorded
        on recorded.account_id = desired.account_id and recorded.period_id = desired.period_id
    ) as difference
    left join app_private.recognition_work as work
      on work.account_id = difference.account_id and work.period_id = difference.period_id and work.step = 'record'
    where difference.differs
      and (work.account_id is null or work.input_hash is distinct from difference.hash
           or (work.state = 'retrying' and work.next_attempt_at <= pg_catalog.clock_timestamp()))
    order by difference.account_id, difference.period_id
    limit batch
  loop
    c_examined := c_examined + 1;
    begin
      -- Re-read this student's state in ONE statement (one snapshot), then compare-and-set.
      perform app_private.lock_recognition_account(unit.account_id);
      select desired.* into wanted from app_private.recognition_desired(unit.account_id) as desired
      where desired.period_id = unit.period_id;
      unit_hash := pg_catalog.md5(pg_catalog.concat_ws('|', wanted.entitled_tier, wanted.reference_version, wanted.reference_tier,
        wanted.effective_tier, wanted.state, wanted.reconcile_suggested));
      select achievement.* into ex_row from app_private.achievements as achievement
      where achievement.account_id = unit.account_id and achievement.period_id = unit.period_id for update;
      if not found then
        if wanted.account_id is not null and wanted.state <> 'revoked' then
          insert into app_private.achievements (account_id, period_id, kind, entitled_tier, reference_version, reference_tier,
            effective_tier, state, reconcile_suggested, first_earned_at, updated_at)
          values (wanted.account_id, wanted.period_id, wanted.kind, wanted.entitled_tier, wanted.reference_version, wanted.reference_tier,
            wanted.effective_tier, wanted.state, wanted.reconcile_suggested, coalesce(wanted.earned_at, pg_catalog.clock_timestamp()),
            pg_catalog.clock_timestamp())
          returning id into new_id;
          insert into app_private.achievement_history (achievement_id, change, effective_tier, entitled_tier, reference_version)
          values (new_id, case when wanted.state = 'active' then 'earned' else 'review' end,
                  wanted.effective_tier, wanted.entitled_tier, wanted.reference_version);
          c_recorded := c_recorded + 1;
        end if;
      elsif wanted.account_id is not null then
        change_kind := case
          when wanted.state = 'revoked' then 'revoked'
          when wanted.state = 'needs_review' then 'review'
          when ex_row.state <> 'active' then 'restored'
          when app_private.recognition_tier_weight(wanted.effective_tier) > app_private.recognition_tier_weight(ex_row.effective_tier) then 'upgraded'
          when app_private.recognition_tier_weight(wanted.effective_tier) < app_private.recognition_tier_weight(ex_row.effective_tier) then 'downgraded'
          else null end;
        update app_private.achievements as achievement
        set entitled_tier = wanted.entitled_tier, reference_version = wanted.reference_version, reference_tier = wanted.reference_tier,
            effective_tier = wanted.effective_tier, state = wanted.state, reconcile_suggested = wanted.reconcile_suggested,
            revision = achievement.revision + 1, updated_at = pg_catalog.clock_timestamp()
        where achievement.id = ex_row.id and achievement.revision = ex_row.revision;
        if found then
          if change_kind is not null then
            insert into app_private.achievement_history (achievement_id, change, effective_tier, entitled_tier, reference_version)
            values (ex_row.id, change_kind, wanted.effective_tier, wanted.entitled_tier, wanted.reference_version);
          end if;
          c_recorded := c_recorded + 1;
        end if;
      end if;
      delete from app_private.recognition_work as work
      where work.account_id = unit.account_id and work.period_id = unit.period_id and work.step = 'record';
    exception when others then
      c_failed := c_failed + 1;
      if app_private.recognition_record_failure(unit.account_id, unit.period_id, 'record', sqlstate,
           unit.hash) then
        c_stalled := c_stalled + 1;
      end if;
    end;
  end loop;

  -- Step C: apply effects (notifications, celebrations) for achievements whose applied state lags.
  for unit in
    select achievement.id, achievement.account_id, achievement.period_id
    from app_private.achievements as achievement
    left join app_private.recognition_work as work
      on work.account_id = achievement.account_id and work.period_id = achievement.period_id and work.step = 'effects'
    where app_private.recognition_effect_lag(achievement.id)
      and (work.account_id is null or work.input_hash is distinct from app_private.recognition_effect_hash(achievement.id)
           or (work.state = 'retrying' and work.next_attempt_at <= pg_catalog.clock_timestamp()))
    order by achievement.updated_at, achievement.id
    limit batch
  loop
    begin
      perform app_private.lock_recognition_account(unit.account_id);
      perform app_private.apply_recognition_effects(unit.id);
      c_effects := c_effects + 1;
      delete from app_private.recognition_work as work
      where work.account_id = unit.account_id and work.period_id = unit.period_id and work.step = 'effects';
    exception when others then
      c_failed := c_failed + 1;
      if app_private.recognition_record_failure(unit.account_id, unit.period_id, 'effects', sqlstate,
           app_private.recognition_effect_hash(unit.id)) then
        c_stalled := c_stalled + 1;
      end if;
    end;
  end loop;

  update app_private.recognition_status
  set last_run_at = pg_catalog.clock_timestamp(), last_success_at = pg_catalog.clock_timestamp(),
      last_result = pg_catalog.jsonb_build_object('examined', c_examined, 'recorded', c_recorded, 'effects', c_effects,
                                                  'failed', c_failed, 'stalled', c_stalled)
  where singleton;
  return pg_catalog.jsonb_build_object('enabled', true, 'busy', false, 'examined', c_examined, 'recorded', c_recorded,
                                       'effects', c_effects, 'failed', c_failed, 'stalled', c_stalled);
end
$$;

-- ---------------------------------------------------------------------------
-- Operator and staff surfaces.
-- ---------------------------------------------------------------------------
-- Owner only, audited, forward-only: nothing earlier than the current cutoff or an hour ago.
create function app_private.operator_set_celebration_cutoff(p_at timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_cutoff timestamptz;
begin
  if p_at is null then
    raise exception using errcode = '22023', message = 'a cutoff time is required';
  end if;
  select config.celebration_cutoff into current_cutoff from app_private.recognition_config as config for update;
  if p_at < pg_catalog.now() - interval '1 hour' or (current_cutoff is not null and p_at < current_cutoff) then
    raise exception using errcode = '22023', message = 'the cutoff can only move forward';
  end if;
  update app_private.recognition_config set celebration_cutoff = p_at, updated_at = pg_catalog.clock_timestamp() where singleton;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (null, 'recognition.cutoff_set', 'operator');
  return p_at;
end
$$;

-- Owner only, audited: the institution's timezone (engagement weeks start on Monday in it).
create function app_private.operator_set_institution_timezone(p_zone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names as zone where zone.name = p_zone) then
    raise exception using errcode = '22023', message = 'unknown timezone';
  end if;
  update app_private.recognition_config set institution_timezone = p_zone, updated_at = pg_catalog.clock_timestamp() where singleton;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code) values (null, 'recognition.timezone_set', 'operator');
  return p_zone;
end
$$;
revoke all on function app_private.operator_set_institution_timezone(text) from public, anon, authenticated, service_role;

-- Backup/restore support. Exports do not carry recognition_config (a migration seeds it), so a restore would otherwise leave the
-- cutoff, the first-enabled time and the timezone at their defaults; re-enabling celebrations afterwards would then treat every
-- restored period as historical and withdraw celebrations that were already public. The export appends this statement, which puts the
-- three values back. Owner-only (never granted), refused unless every feature flag is off and the target is still at its defaults.
create function app_private.recognition_config_restore_statement()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.format('select app_private.restore_recognition_config(%L::timestamptz, %L::timestamptz, %L);',
    config.celebration_cutoff, config.celebrations_enabled_since, config.institution_timezone)
  from app_private.recognition_config as config where config.singleton
$$;
revoke all on function app_private.recognition_config_restore_statement() from public, anon, authenticated, service_role;

create function app_private.restore_recognition_config(p_cutoff timestamptz, p_since timestamptz, p_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from app_private.feature_flags as flag where flag.enabled) then
    raise exception using errcode = '55000', message = 'restore the recognition configuration only while every feature flag is off';
  end if;
  if exists (select 1 from app_private.recognition_config as config where config.singleton and (config.celebration_cutoff is not null or config.celebrations_enabled_since is not null)) then
    raise exception using errcode = '55000', message = 'the recognition configuration of this database is already in use';
  end if;
  if p_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names as zone where zone.name = p_zone) then
    raise exception using errcode = '22023', message = 'unknown timezone';
  end if;
  if p_cutoff > pg_catalog.now() or p_since > pg_catalog.now() then
    raise exception using errcode = '22023', message = 'a restored time cannot be in the future';
  end if;
  update app_private.recognition_config
  set celebration_cutoff = p_cutoff, celebrations_enabled_since = p_since, institution_timezone = p_zone, updated_at = pg_catalog.clock_timestamp()
  where singleton;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code) values (null, 'recognition.config_restored', 'operator');
end
$$;
revoke all on function app_private.restore_recognition_config(timestamptz, timestamptz, text) from public, anon, authenticated, service_role;

create function public.run_recognition_sync()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'authorized AAL2 administrator required';
  end if;
  return app_private.sync_recognition(200);
end
$$;

create function public.recognition_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  status app_private.recognition_status%rowtype;
  config app_private.recognition_config%rowtype;
  intake boolean := app_private.feature_enabled('recognition_intake');
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'authorized AAL2 administrator required';
  end if;
  select s.* into status from app_private.recognition_status as s;
  select c.* into config from app_private.recognition_config as c;
  return pg_catalog.jsonb_build_object(
    'flags', pg_catalog.jsonb_build_object(
      'recognitionIntake', intake,
      'autoCelebrations', app_private.feature_enabled('auto_celebrations'),
      'notifications', app_private.feature_enabled('notifications')),
    'cutoff', config.celebration_cutoff,
    'lastSuccessAt', status.last_success_at,
    'stale', intake and (status.last_success_at is null or status.last_success_at < pg_catalog.clock_timestamp() - interval '30 minutes'),
    'pending', (select pg_catalog.count(*) from app_private.recognition_desired(null) as desired
                left join app_private.achievements as recorded on recorded.account_id = desired.account_id and recorded.period_id = desired.period_id
                where (recorded.id is null and desired.state <> 'revoked')
                   or (recorded.id is not null and (recorded.state, recorded.effective_tier, recorded.entitled_tier, recorded.reference_version,
                       recorded.reference_tier, recorded.reconcile_suggested) is distinct from
                       (desired.state, desired.effective_tier, desired.entitled_tier, desired.reference_version,
                        desired.reference_tier, desired.reconcile_suggested))),
    'retrying', (select pg_catalog.count(*) from app_private.recognition_work as w where w.state = 'retrying'),
    'stalled', (select pg_catalog.count(*) from app_private.recognition_work as w where w.state = 'stalled'),
    'reconcileSuggested', (select pg_catalog.count(*) from app_private.achievements as a where a.reconcile_suggested and a.state = 'active'),
    'failures', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ref', pg_catalog.md5(w.account_id::text || ':' || w.period_id::text || ':' || w.step),
        'period', period.label, 'step', w.step, 'sqlstate', w.last_error, 'attempts', w.attempts, 'state', w.state)
        order by w.updated_at desc)
      from (select * from app_private.recognition_work order by updated_at desc limit 50) as w
      join app_private.reward_periods as period on period.id = w.period_id), '[]'::jsonb));
end
$$;

create function public.retry_recognition_work(p_ref text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'authorized AAL2 administrator required';
  end if;
  if p_ref is null or p_ref !~ '^[0-9a-f]{32}$' then
    raise exception using errcode = '22023', message = 'invalid reference';
  end if;
  delete from app_private.recognition_work as work
  where pg_catalog.md5(work.account_id::text || ':' || work.period_id::text || ':' || work.step) = p_ref;
  get diagnostics removed = row_count;
  if removed = 0 then
    raise exception using errcode = 'AAW05', message = 'work item not found';
  end if;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (app_private.current_account_id(), 'recognition.retry', 'staff');
  return true;
end
$$;

create function public.reconcile_recognition(p_period_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_period uuid;
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'authorized AAL2 administrator required';
  end if;
  select period.id into target_period from app_private.reward_periods as period where period.period_key = p_period_key;
  if target_period is null then
    raise exception using errcode = 'AAW05', message = 'period not found';
  end if;
  delete from app_private.recognition_work as work where work.period_id = target_period;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (app_private.current_account_id(), 'recognition.reconcile', 'staff');
  return app_private.sync_recognition(200);
end
$$;

revoke all on function app_private.recognition_desired(uuid, uuid), app_private.recognition_tier_weight(text), app_private.authoritative_tier(uuid, uuid), app_private.lock_recognition_account(uuid),
  app_private.recognition_effect_lag(uuid), app_private.recognition_effect_hash(uuid), app_private.apply_recognition_effects(uuid),
  app_private.recognition_publish_lag(uuid), app_private.recognition_publish_apply(uuid),
  app_private.recognition_notify_lag(uuid), app_private.recognition_notify_apply(uuid),
  app_private.recognition_backoff(integer), app_private.recognition_record_failure(uuid, uuid, text, text, text),
  app_private.sync_recognition(integer), app_private.operator_set_celebration_cutoff(timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.run_recognition_sync(), public.recognition_health(),
  public.retry_recognition_work(text), public.reconcile_recognition(text) from public, anon, service_role;
grant execute on function public.run_recognition_sync(), public.recognition_health(),
  public.retry_recognition_work(text), public.reconcile_recognition(text) to authenticated;

-- Scheduled fallback: a no-op while recognition_intake is off.
select cron.schedule('academic-arena-recognition-sync', '*/5 * * * *', 'select app_private.sync_recognition(200)');
