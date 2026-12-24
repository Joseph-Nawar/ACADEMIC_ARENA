-- Arena: Rise, part 2 of 4: the progression rules and reconciliation.
-- app_private.rise_compute is a pure function of (policy, week facts, options)
-- and mirrors computeSeason() in rise/engine/economy.js. tests/m2 compares the
-- two on seeded random seasons; change them together.

create function app_private.rise_ceil_div(a bigint, b bigint)
returns integer
language sql
immutable
set search_path = ''
as $$ select ((a + b - 1) / b)::integer $$;

create function app_private.rise_count(p_value jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when pg_catalog.jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric > 0
              and (p_value #>> '{}')::numeric = pg_catalog.floor((p_value #>> '{}')::numeric)
         then (p_value #>> '{}')::integer else 0 end
$$;

create function app_private.rise_compute(p_policy jsonb, p_facts jsonb, p_options jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  from_week integer := coalesce((p_options ->> 'eligibleFromWeek')::integer, 1);
  to_week integer := coalesce((p_options ->> 'eligibleToWeek')::integer, 2147483647);
  carried_current integer := coalesce((p_options ->> 'carriedCurrent')::integer, 0);
  carried_best integer := coalesce((p_options ->> 'carriedBest')::integer, 0);
  grace_weeks integer := coalesce((p_policy -> 'momentum' ->> 'graceWeeksPerSeason')::integer, 0);
  max_xp integer := (p_policy -> 'attendance' ->> 'weeklyMaxXp')::integer;
  target_percent integer := (p_policy -> 'attendance' ->> 'targetPercent')::integer;
  cap integer := (p_policy -> 'activities' ->> 'weeklyCapXp')::integer;
  fact jsonb;
  week_no integer;
  teaching boolean;
  attended integer;
  unresolved integer;
  eligible integer;
  finalized boolean;
  reported boolean;
  complete boolean;
  verified boolean;
  status text;
  attendance_xp integer;
  activity_xp integer;
  raw_xp integer;
  kinds text[];
  counts boolean;
  attendance_mission text;
  missions jsonb;
  kind text;
  opportunities jsonb;
  weeks jsonb := '[]'::jsonb;
  xp integer := 0;
  total_attendance integer := 0;
  total_activity integer := 0;
  pending_weeks integer := 0;
  teaching_count integer := 0;
  window_count integer := 0;
  exempt_count integer := 0;
  first_teaching integer;
  effective_from integer;
  late boolean;
  owed integer;
  floor_weeks integer := 0;
  target_weeks integer;
  target integer;
  tiers jsonb := '[]'::jsonb;
  reached integer := 0;
  next_threshold integer;
  percent integer;
  tier_index integer := 0;
  threshold integer;
  -- momentum: the confirmed (strict) and provisional (open) runs side by side
  c_current integer;
  c_best integer;
  c_grace integer;
  c_gap boolean := false;
  c_unresolved boolean := false;
  c_grace_week integer;
  o_current integer;
  o_best integer;
  o_grace integer;
begin
  c_current := carried_current;
  c_best := greatest(carried_best, carried_current);
  c_grace := grace_weeks;
  o_current := c_current;
  o_best := c_best;
  o_grace := grace_weeks;
  effective_from := case when p_policy ->> 'lateEnrolment' = 'full-target' then 1 else from_week end;

  for fact in
    select item.value from pg_catalog.jsonb_array_elements(p_facts) as item(value)
    order by (item.value ->> 'week')::integer
  loop
    week_no := (fact ->> 'week')::integer;
    teaching := coalesce((fact ->> 'teaching')::boolean, false);
    finalized := coalesce((fact ->> 'closed')::boolean, false);
    reported := coalesce((fact ->> 'reported')::boolean, false);
    attended := app_private.rise_count(fact -> 'sessions' -> 'attended');
    unresolved := app_private.rise_count(fact -> 'sessions' -> 'unknown') + app_private.rise_count(fact -> 'sessions' -> 'missing');
    eligible := attended + app_private.rise_count(fact -> 'sessions' -> 'absent') + unresolved;
    opportunities := coalesce(fact -> 'opportunities', '[]'::jsonb);
    attendance_xp := 0;
    activity_xp := 0;
    kinds := '{}';
    counts := false;

    if not teaching then
      status := 'break';
    elsif week_no < from_week then
      status := 'not-enrolled';
    elsif week_no > to_week then
      status := 'ended';
      counts := true;
    else
      select coalesce(sum((p_policy -> 'activities' -> 'xp' ->> first.kind)::integer), 0)::integer,
             coalesce(pg_catalog.array_agg(first.kind), '{}')
        into raw_xp, kinds
      from (
        select distinct on (activity.value ->> 'id') activity.value ->> 'kind' as kind
        from pg_catalog.jsonb_array_elements(coalesce(fact -> 'activities', '[]'::jsonb)) with ordinality as activity(value, position)
        where activity.value ->> 'status' = 'verified' and (p_policy -> 'activities' -> 'xp') ? (activity.value ->> 'kind')
        order by activity.value ->> 'id', activity.position
      ) as first;
      activity_xp := least(raw_xp, cap);

      complete := reported and coalesce(fact ->> 'completeness', 'complete') <> 'partial' and unresolved = 0;
      verified := finalized and complete;
      if verified and eligible > 0 then
        attendance_xp := app_private.rise_ceil_div(max_xp::bigint * attended, eligible);
      end if;
      counts := not (verified and eligible = 0);
      status := case
        when verified and eligible = 0 then 'exempt'
        when verified and attended::bigint * 100 >= target_percent::bigint * eligible then 'met'
        when not finalized then case when reported then 'open' else 'upcoming' end
        when not complete then 'pending'
        else 'missed' end;
    end if;

    attendance_mission := case
      when status in ('break', 'not-enrolled', 'ended', 'exempt') then 'not-applicable'
      when status = 'met' then 'met'
      when status = 'missed' then 'not-met'
      else 'pending' end;
    missions := pg_catalog.jsonb_build_object('attendance', attendance_mission);
    for kind in select pg_catalog.jsonb_object_keys(p_policy -> 'activities' -> 'xp') loop
      missions := missions || pg_catalog.jsonb_build_object(kind, case
        when status in ('break', 'not-enrolled', 'ended') then 'not-applicable'
        when kind = any(kinds) then 'met'
        when not opportunities ? kind then 'not-applicable'
        when finalized then 'not-met'
        else 'pending' end);
    end loop;

    weeks := weeks || pg_catalog.jsonb_build_object(
      'week', week_no, 'status', status, 'attendanceXp', attendance_xp, 'activityXp', activity_xp, 'missions', missions);
    total_attendance := total_attendance + attendance_xp;
    total_activity := total_activity + activity_xp;
    if status = 'pending' then pending_weeks := pending_weeks + 1; end if;

    if teaching then
      teaching_count := teaching_count + 1;
      first_teaching := coalesce(first_teaching, week_no);
      if week_no >= effective_from then
        window_count := window_count + 1;
        if status = 'exempt' then exempt_count := exempt_count + 1; end if;
      end if;
    end if;

    -- Momentum.
    if status = 'pending' then
      c_gap := true;
    elsif status in ('met', 'missed') then
      if c_gap then
        c_current := 0;
        c_unresolved := true;
        c_gap := false;
      end if;
      if status = 'met' then
        c_current := c_current + 1;
        c_best := greatest(c_best, c_current);
        o_current := o_current + 1;
        o_best := greatest(o_best, o_current);
      else
        if c_grace > 0 and not c_unresolved then
          c_grace := c_grace - 1;
          c_grace_week := week_no;
        else
          c_current := 0;
        end if;
        if o_grace > 0 then o_grace := o_grace - 1; else o_current := 0; end if;
      end if;
    end if;
  end loop;

  owed := window_count - exempt_count;
  late := teaching_count > 0 and effective_from > first_teaching;
  if late then
    floor_weeks := greatest(0, app_private.rise_ceil_div(
      teaching_count::bigint * (p_policy -> 'season' ->> 'lateEnrolmentFloorPercent')::integer, 100) - exempt_count);
  end if;
  target_weeks := case when owed = 0 then 0 else greatest(owed, floor_weeks) end;
  target := (p_policy -> 'season' ->> 'targetXpPerTeachingWeek')::integer * target_weeks;
  xp := total_attendance + total_activity;

  for percent in
    select item.value::integer
    from pg_catalog.jsonb_array_elements_text(p_policy -> 'season' -> 'tierPercents') with ordinality as item(value, position)
    order by item.position
  loop
    tier_index := tier_index + 1;
    threshold := app_private.rise_ceil_div(target::bigint * percent, 100);
    tiers := tiers || pg_catalog.to_jsonb(threshold);
    if target > 0 and xp >= threshold then
      reached := reached + 1;
    elsif next_threshold is null then
      next_threshold := threshold;
    end if;
  end loop;

  return pg_catalog.jsonb_build_object(
    'weeks', weeks, 'xp', xp, 'attendanceXp', total_attendance, 'activityXp', total_activity,
    'target', target, 'targetWeeks', target_weeks, 'tierThresholds', tiers, 'tiersReached', reached,
    'nextThreshold', next_threshold, 'complete', target > 0 and reached = tier_index,
    'momentum', pg_catalog.jsonb_build_object('current', c_current, 'best', c_best,
      'provisional', case when o_current <> c_current then o_current end,
      'graceAvailable', o_grace, 'graceWeek', c_grace_week),
    'pendingWeeks', pending_weeks);
end
$$;

-- ---------------------------------------------------------------------------
-- Week facts for one participant, from the canonical records. "missing" (a
-- scheduled session with no record, or no weekly row) is never read as absent.
create function app_private.rise_week_facts(p_season_id uuid, p_account_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with season as (
    select contract from app_private.rise_seasons where id = p_season_id
  ),
  planned as (
    select session.week_no, session.cancelled, record.payload ->> 'status' as recorded
    from app_private.rise_sessions as session
    join app_private.rise_enrolments as enrolment
      on enrolment.season_id = session.season_id and enrolment.course_ref = session.course_ref
     and enrolment.account_id = p_account_id
     and session.week_no between enrolment.from_week and enrolment.to_week
    left join app_private.rise_records as record
      on record.season_id = session.season_id and record.account_id = p_account_id
     and record.record_type = 'session' and record.record_key = session.session_key and not record.removed
    where session.season_id = p_season_id
  ),
  session_weeks as (
    select week_no,
      count(*) filter (where not cancelled and recorded = 'attended') as attended,
      count(*) filter (where not cancelled and recorded = 'absent') as absent,
      count(*) filter (where not cancelled and recorded = 'excused') as excused,
      count(*) filter (where cancelled or recorded = 'cancelled') as cancelled,
      count(*) filter (where not cancelled and recorded = 'unknown') as unknown,
      count(*) filter (where not cancelled and recorded is null) as missing,
      count(*) as planned,
      count(recorded) filter (where not cancelled) as recorded
    from planned group by week_no
  ),
  enrolled as (
    select exists (select 1 from app_private.rise_enrolments where season_id = p_season_id and account_id = p_account_id) as any_course
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'week', week.week_no,
    'teaching', week.teaching,
    'closed', week.finalized_at is not null,
    'reported', case
      when season.contract = 'weekly' then aggregate.payload is not null
      -- Enrolled with nothing scheduled, or everything cancelled, is a known zero.
      when sessions.week_no is null then enrolled.any_course
      else sessions.recorded > 0 or sessions.cancelled = sessions.planned end,
    'completeness', coalesce(aggregate.payload ->> 'completeness', 'complete'),
    'sessions', case
      when season.contract = 'weekly' then pg_catalog.jsonb_build_object(
        'attended', coalesce((aggregate.payload ->> 'attended')::integer, 0),
        'absent', coalesce((aggregate.payload ->> 'eligible')::integer - (aggregate.payload ->> 'attended')::integer, 0),
        'excused', coalesce((aggregate.payload ->> 'excused')::integer, 0),
        'cancelled', coalesce((aggregate.payload ->> 'cancelled')::integer, 0),
        'unknown', 0, 'missing', 0)
      else pg_catalog.jsonb_build_object(
        'attended', coalesce(sessions.attended, 0), 'absent', coalesce(sessions.absent, 0),
        'excused', coalesce(sessions.excused, 0), 'cancelled', coalesce(sessions.cancelled, 0),
        'unknown', coalesce(sessions.unknown, 0), 'missing', coalesce(sessions.missing, 0)) end,
    'activities', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', activity.record_key, 'kind', activity.payload ->> 'kind', 'status', activity.payload ->> 'status')
        order by activity.record_key)
      from app_private.rise_records as activity
      where activity.season_id = p_season_id and activity.account_id = p_account_id
        and activity.record_type = 'activity' and activity.week_no = week.week_no and not activity.removed), '[]'::jsonb),
    'opportunities', pg_catalog.to_jsonb(week.opportunities)
  ) order by week.week_no), '[]'::jsonb)
  from app_private.rise_season_weeks as week
  cross join season
  cross join enrolled
  left join session_weeks as sessions on sessions.week_no = week.week_no and season.contract = 'sessions'
  left join app_private.rise_records as aggregate
    on season.contract = 'weekly' and aggregate.season_id = week.season_id and aggregate.account_id = p_account_id
   and aggregate.record_type = 'week' and aggregate.week_no = week.week_no and not aggregate.removed
  where week.season_id = p_season_id
$$;

create function app_private.rise_drop_unowned_loadout(p_account_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from app_private.rise_loadouts as loadout
  where loadout.account_id = p_account_id and not app_private.rise_owns(p_account_id, loadout.item_key)
$$;

-- ---------------------------------------------------------------------------
-- Reconcile one participant in one season. Callers hold the Rise lock.
-- Idempotent: running it again appends nothing and grants nothing twice.
create function app_private.rise_reconcile_one(p_season_id uuid, p_account_id uuid, p_correction boolean, p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  season app_private.rise_seasons%rowtype;
  participant app_private.rise_participants%rowtype;
  previous app_private.rise_season_progress%rowtype;
  policy jsonb;
  result jsonb;
  carried record;
  held boolean;
  changed_down boolean;
begin
  select * into season from app_private.rise_seasons where id = p_season_id;
  select * into participant from app_private.rise_participants where season_id = p_season_id and account_id = p_account_id;
  if season.id is null or participant.account_id is null or season.status = 'draft' then
    return;
  end if;
  select body into policy from app_private.rise_policies
  where policy_id = season.policy_id and version = season.policy_version;

  -- Momentum carries over from the previous season this account took part in.
  select progress.momentum_current, progress.momentum_best into carried
  from app_private.rise_season_progress as progress
  join app_private.rise_seasons as earlier on earlier.id = progress.season_id
  where progress.account_id = p_account_id and earlier.opened_at < season.opened_at
  order by earlier.opened_at desc limit 1;

  result := app_private.rise_compute(policy, app_private.rise_week_facts(p_season_id, p_account_id), pg_catalog.jsonb_build_object(
    'eligibleFromWeek', participant.eligible_from_week, 'eligibleToWeek', participant.eligible_to_week,
    'carriedCurrent', coalesce(carried.momentum_current, 0), 'carriedBest', coalesce(carried.momentum_best, 0)));

  select account.status <> 'active' into held from app_private.accounts as account where account.id = p_account_id;

  -- Ledger: append the difference between what the facts support and what is recorded.
  insert into app_private.rise_xp_ledger (season_id, account_id, week_no, source, delta, reason, policy_version, batch_id)
  select p_season_id, p_account_id, desired.week_no, desired.source, desired.xp - coalesce(recorded.total, 0),
         case when recorded.total is null then 'award' when desired.xp > recorded.total then 'recalculated_up' else 'correction' end,
         season.policy_version, p_batch_id
  from (
    select (week.value ->> 'week')::smallint as week_no, part.source,
           (week.value ->> part.field)::integer as xp
    from pg_catalog.jsonb_array_elements(result -> 'weeks') as week(value)
    cross join (values ('attendance', 'attendanceXp'), ('activity', 'activityXp')) as part(source, field)
  ) as desired
  left join (
    select entry.week_no, entry.source, sum(entry.delta)::integer as total
    from app_private.rise_xp_ledger as entry
    where entry.season_id = p_season_id and entry.account_id = p_account_id
    group by entry.week_no, entry.source
  ) as recorded on recorded.week_no = desired.week_no and recorded.source = desired.source
  where desired.xp <> coalesce(recorded.total, 0)
  order by desired.week_no, desired.source;

  -- Unchanged weeks are not rewritten, which keeps the free-tier table small.
  insert into app_private.rise_week_progress as stored (season_id, account_id, week_no, status, attendance_xp, activity_xp, missions)
  select p_season_id, p_account_id, (week.value ->> 'week')::smallint, week.value ->> 'status',
         (week.value ->> 'attendanceXp')::integer, (week.value ->> 'activityXp')::integer, week.value -> 'missions'
  from pg_catalog.jsonb_array_elements(result -> 'weeks') as week(value)
  on conflict (season_id, account_id, week_no) do update
    set status = excluded.status, attendance_xp = excluded.attendance_xp, activity_xp = excluded.activity_xp, missions = excluded.missions
    where (stored.status, stored.attendance_xp, stored.activity_xp, stored.missions)
      is distinct from (excluded.status, excluded.attendance_xp, excluded.activity_xp, excluded.missions);

  select * into previous from app_private.rise_season_progress where season_id = p_season_id and account_id = p_account_id;
  changed_down := p_correction and previous.account_id is not null
    and ((result ->> 'xp')::integer < previous.xp or (result ->> 'tiersReached')::integer < previous.tiers_reached);

  insert into app_private.rise_season_progress as progress (
    season_id, account_id, xp, target, tiers_reached, next_threshold, complete, momentum_current, momentum_best,
    momentum_provisional, grace_available, pending_weeks, unlocks_held, policy_version, corrected_at)
  values (p_season_id, p_account_id, (result ->> 'xp')::integer, (result ->> 'target')::integer,
    (result ->> 'tiersReached')::smallint, (result ->> 'nextThreshold')::integer, (result ->> 'complete')::boolean,
    (result -> 'momentum' ->> 'current')::integer, (result -> 'momentum' ->> 'best')::integer,
    (result -> 'momentum' ->> 'provisional')::integer, (result -> 'momentum' ->> 'graceAvailable')::smallint,
    (result ->> 'pendingWeeks')::smallint, held, season.policy_version,
    case when changed_down then pg_catalog.clock_timestamp() end)
  on conflict (season_id, account_id) do update set
    xp = excluded.xp, target = excluded.target, tiers_reached = excluded.tiers_reached,
    next_threshold = excluded.next_threshold, complete = excluded.complete,
    momentum_current = excluded.momentum_current, momentum_best = excluded.momentum_best,
    momentum_provisional = excluded.momentum_provisional, grace_available = excluded.grace_available,
    pending_weeks = excluded.pending_weeks, unlocks_held = excluded.unlocks_held, policy_version = excluded.policy_version,
    corrected_at = coalesce(excluded.corrected_at, progress.corrected_at),
    updated_at = pg_catalog.clock_timestamp();

  -- Rewards. A tier that stops being reached is revoked only by a correction.
  if p_correction then
    update app_private.rise_entitlements as entitlement
    set revoked_at = pg_catalog.clock_timestamp(), revoke_reason = 'participation_corrected'
    where entitlement.account_id = p_account_id and entitlement.source_kind = 'arena_pass' and entitlement.revoked_at is null
      and entitlement.source_ref in (
        select season.season_key || ':tier-' || reward.tier from app_private.rise_season_rewards as reward
        where reward.season_id = p_season_id and reward.tier > (result ->> 'tiersReached')::integer);
  end if;
  if not held and app_private.feature_enabled('rise_rewards') then
    with granted as (
      insert into app_private.rise_entitlements as entitlement (account_id, item_key, source_kind, source_ref)
      select p_account_id, reward.item_key, 'arena_pass', season.season_key || ':tier-' || reward.tier
      from app_private.rise_season_rewards as reward
      where reward.season_id = p_season_id and reward.tier <= (result ->> 'tiersReached')::integer
      on conflict (account_id, item_key, source_kind, source_ref) do update
        set revoked_at = null, revoke_reason = null, granted_at = pg_catalog.clock_timestamp()
        where entitlement.revoked_at is not null
      returning item_key, source_ref
    )
    insert into app_private.rise_unlock_receipts (account_id, item_key, source_ref)
    select p_account_id, granted.item_key, granted.source_ref from granted
    on conflict (account_id, item_key, source_ref) do nothing;
  end if;
  perform app_private.rise_drop_unowned_loadout(p_account_id);

  -- Achievements.
  if p_correction then
    update app_private.rise_account_achievements as achievement set revoked_at = pg_catalog.clock_timestamp()
    where achievement.account_id = p_account_id and achievement.season_id = p_season_id and achievement.revoked_at is null
      and ((achievement.achievement_key = 'momentum-4' and (result -> 'momentum' ->> 'best')::integer < 4)
        or (achievement.achievement_key = 'momentum-8' and (result -> 'momentum' ->> 'best')::integer < 8)
        or (achievement.achievement_key = 'pass:' || season.season_key and not (result ->> 'complete')::boolean));
  end if;
  if not held then
    insert into app_private.rise_account_achievements as achievement (account_id, achievement_key, season_id)
    select p_account_id, earned.key, p_season_id
    from (values
      ('momentum-4', (result -> 'momentum' ->> 'best')::integer >= 4),
      ('momentum-8', (result -> 'momentum' ->> 'best')::integer >= 8),
      ('pass:' || season.season_key, (result ->> 'complete')::boolean)) as earned(key, met)
    where earned.met
    on conflict (account_id, achievement_key) do update set revoked_at = null
      where achievement.revoked_at is not null;
  end if;
end
$$;

-- This season and every later one the account is in (carried momentum).
create function app_private.rise_reconcile(p_season_id uuid, p_account_id uuid, p_correction boolean, p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  later record;
begin
  perform app_private.rise_reconcile_one(p_season_id, p_account_id, p_correction, p_batch_id);
  for later in
    select season.id from app_private.rise_seasons as season
    join app_private.rise_participants as participant on participant.season_id = season.id and participant.account_id = p_account_id
    where season.status <> 'draft'
      and season.opened_at > (select opened_at from app_private.rise_seasons where id = p_season_id)
    order by season.opened_at
  loop
    perform app_private.rise_reconcile_one(later.id, p_account_id, false, p_batch_id);
  end loop;
end
$$;

-- One lock for every Rise write made by staff or the system, so their ordering
-- cannot deadlock. Student writes (equip, acknowledge) lock only their own account.
create function app_private.rise_lock()
returns void
language sql
security definer
set search_path = ''
as $$ select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arena.rise', 0)) $$;

create function app_private.rise_lock_account(p_account_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$ select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arena.rise.account:' || p_account_id::text, 0)) $$;

-- Work through the queue. Returns how many participants are still waiting.
create function app_private.rise_process(p_season_id uuid, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item record;
begin
  perform app_private.rise_lock();
  if app_private.feature_enabled('rise_progression') then
    for item in
      delete from app_private.rise_reconcile_queue as queued
      where (queued.season_id, queued.account_id) in (
        select next.season_id, next.account_id from app_private.rise_reconcile_queue as next
        where next.season_id = p_season_id order by next.enqueued_at, next.account_id limit greatest(p_limit, 0))
      returning queued.account_id, queued.is_correction, queued.batch_id
    loop
      perform app_private.rise_lock_account(item.account_id);
      perform app_private.rise_reconcile(p_season_id, item.account_id, item.is_correction, item.batch_id);
    end loop;
  end if;
  return (select count(*) from app_private.rise_reconcile_queue where season_id = p_season_id);
end
$$;

create function app_private.rise_enqueue(p_season_id uuid, p_account_ids uuid[], p_correction boolean, p_batch_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.rise_reconcile_queue as queued (season_id, account_id, is_correction, batch_id)
  select distinct p_season_id, participant.account_id, p_correction, p_batch_id
  from app_private.rise_participants as participant
  where participant.season_id = p_season_id and (p_account_ids is null or participant.account_id = any(p_account_ids))
  on conflict (season_id, account_id) do update
    set is_correction = queued.is_correction or excluded.is_correction, batch_id = excluded.batch_id
$$;

-- Unlocks held while an account was suspended are applied when it returns. A
-- failure here must never block the account change itself; the participant
-- stays queued for the next staff processing run.
create function app_private.rise_on_reactivation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  season record;
begin
  for season in
    select participant.season_id from app_private.rise_participants as participant
    join app_private.rise_seasons as item on item.id = participant.season_id
    where participant.account_id = new.id and item.status in ('open', 'closed')
    order by item.opened_at
  loop
    begin
      perform app_private.rise_enqueue(season.season_id, array[new.id], false, null);
      if app_private.feature_enabled('rise_progression') then
        perform app_private.rise_lock();
        perform app_private.rise_reconcile(season.season_id, new.id, false, null);
        delete from app_private.rise_reconcile_queue where season_id = season.season_id and account_id = new.id;
      end if;
    exception when others then
      raise warning 'Rise reconciliation deferred after reactivation';
    end;
  end loop;
  return null;
end
$$;
create trigger rise_reactivation after update of status on app_private.accounts
for each row when (old.status = 'suspended' and new.status = 'active')
execute function app_private.rise_on_reactivation();

do $$
declare
  signature text;
begin
  for signature in
    select p.oid::regprocedure::text from pg_catalog.pg_proc as p
    where p.pronamespace = 'app_private'::regnamespace and p.proname in (
      'rise_ceil_div', 'rise_count', 'rise_compute', 'rise_week_facts', 'rise_drop_unowned_loadout',
      'rise_reconcile_one', 'rise_reconcile', 'rise_lock', 'rise_lock_account', 'rise_process', 'rise_enqueue',
      'rise_on_reactivation')
  loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated, service_role', signature);
  end loop;
end
$$;
