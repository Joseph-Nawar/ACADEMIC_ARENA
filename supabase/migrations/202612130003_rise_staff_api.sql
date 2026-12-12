-- Arena: Rise, part 3 of 4: staff functions. Every one checks the caller's
-- permission (which requires an AAL2 staff session) inside the database.
-- Responses carry counts, row numbers and error codes, never a register, a
-- username or an account id.
--
-- Errors: AAI01 Rise staff tools switched off (rise_import), AAI02 preview out of date, AAI03 preview
-- has errors, AAI04 unmatched rows not acknowledged, AAI06 correction needs
-- permission or a reason, AAI07 not allowed in this season state, AAI08 still
-- processing, AAI09 incomplete data not acknowledged, AAI10 season cannot open,
-- AAI11 not found.

create function app_private.rise_require(p_permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission(p_permission) then
    raise exception using errcode = '42501', message = 'staff permission required';
  end if;
  return app_private.current_account_id();
end
$$;

-- The whole staff surface is closed while rise_import is off.
create function app_private.rise_require_staff(p_permission text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require(p_permission);
begin
  if not app_private.feature_enabled('rise_import') then
    raise exception using errcode = 'AAI01', message = 'Rise is switched off';
  end if;
  return actor;
end
$$;

create function app_private.rise_audit(p_actor uuid, p_action text, p_reason text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.audit_events (actor_account_id, action_key, reason_code) values (p_actor, p_action, p_reason)
$$;

-- The season row, locked for this transaction, at the expected revision.
create function app_private.rise_season_at(p_season_id uuid, p_expected_revision bigint)
returns app_private.rise_seasons
language plpgsql
security definer
set search_path = ''
as $$
declare
  season app_private.rise_seasons%rowtype;
begin
  select * into season from app_private.rise_seasons where id = p_season_id for update;
  if not found then
    raise exception using errcode = 'AAI11', message = 'season not found';
  end if;
  if p_expected_revision is not null and season.revision <> p_expected_revision then
    raise exception using errcode = 'AAI02', message = 'the season changed; reload and try again';
  end if;
  return season;
end
$$;

create function app_private.rise_write_weeks(p_season_id uuid, p_weeks jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_weeks is null or pg_catalog.jsonb_typeof(p_weeks) <> 'array'
    or pg_catalog.jsonb_array_length(p_weeks) not between 1 and 60
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(p_weeks) as item(value)
      where pg_catalog.jsonb_typeof(item.value) <> 'object'
        or coalesce(item.value ->> 'week', '') !~ '^([1-9]|[1-5][0-9]|60)$'
        or pg_catalog.jsonb_typeof(item.value -> 'teaching') is distinct from 'boolean'
        or pg_catalog.jsonb_typeof(coalesce(item.value -> 'opportunities', '[]'::jsonb)) <> 'array')
    or (select count(distinct item.value ->> 'week') from pg_catalog.jsonb_array_elements(p_weeks) as item(value))
       <> pg_catalog.jsonb_array_length(p_weeks) then
    raise exception using errcode = '22023', message = 'invalid teaching weeks';
  end if;
  insert into app_private.rise_season_weeks as week (season_id, week_no, teaching, label, opportunities)
  select p_season_id, (item.value ->> 'week')::smallint, (item.value ->> 'teaching')::boolean,
         nullif(item.value ->> 'label', ''),
         array(select distinct kind from pg_catalog.jsonb_array_elements_text(coalesce(item.value -> 'opportunities', '[]'::jsonb)) as kind order by 1)
  from pg_catalog.jsonb_array_elements(p_weeks) as item(value)
  on conflict (season_id, week_no) do update
    set teaching = excluded.teaching, label = excluded.label, opportunities = excluded.opportunities
    where week.finalized_at is null;
end
$$;

create function public.rise_create_season(p_key text, p_title text, p_contract text, p_synthetic boolean, p_weeks jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.configure');
  season_id uuid;
begin
  perform app_private.rise_lock();
  if p_synthetic is null then
    raise exception using errcode = '22023', message = 'synthetic flag required';
  end if;
  insert into app_private.rise_seasons (season_key, title, contract, synthetic, policy_id, policy_version, created_by)
  values (p_key, p_title, p_contract, p_synthetic, 'rise-provisional', 2, actor)
  returning id into season_id;
  perform app_private.rise_write_weeks(season_id, p_weeks);
  insert into app_private.rise_season_rewards (season_id, tier, item_key)
  select season_id, item.default_tier, item.item_key from app_private.rise_catalogue as item where item.default_tier is not null;
  perform app_private.rise_audit(actor, 'rise.season.created');
  return season_id;
end
$$;

-- Weeks not yet finalised may change (a holiday declared late, a new quiz).
create function public.rise_save_weeks(p_season_id uuid, p_expected_revision bigint, p_weeks jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.configure');
  season app_private.rise_seasons%rowtype;
begin
  perform app_private.rise_lock();
  season := app_private.rise_season_at(p_season_id, p_expected_revision);
  if season.status not in ('draft', 'open') then
    raise exception using errcode = 'AAI07', message = 'weeks cannot change in this season state';
  end if;
  if season.status = 'draft' then
    delete from app_private.rise_season_weeks where season_id = p_season_id;
  end if;
  perform app_private.rise_write_weeks(p_season_id, p_weeks);
  update app_private.rise_seasons set revision = revision + 1 where id = p_season_id;
  perform app_private.rise_audit(actor, 'rise.season.weeks_saved');
  if season.status = 'draft' then
    return 0;
  end if;
  perform app_private.rise_enqueue(p_season_id, null, false, null);
  return app_private.rise_process(p_season_id, 100);
end
$$;

create function public.rise_set_season_status(p_season_id uuid, p_expected_revision bigint, p_status text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.configure');
  season app_private.rise_seasons%rowtype;
begin
  perform app_private.rise_lock();
  season := app_private.rise_season_at(p_season_id, p_expected_revision);
  if (season.status, p_status) not in (('draft', 'open'), ('open', 'closed'), ('closed', 'archived')) then
    raise exception using errcode = 'AAI07', message = 'that status change is not allowed';
  end if;
  if p_status = 'open' then
    if not exists (select 1 from app_private.rise_season_weeks where season_id = p_season_id and teaching)
      or exists (select 1 from app_private.rise_seasons where status = 'open') then
      raise exception using errcode = 'AAI10', message = 'the season needs teaching weeks and no other open season';
    end if;
    if season.synthetic then
      if not coalesce((select control.allow_fictional_account_lifecycle from app_private.runtime_controls as control where control.singleton), false) then
        raise exception using errcode = 'AAI10', message = 'synthetic seasons are for fictional environments only';
      end if;
    elsif not exists (select 1 from app_private.rise_policy_approvals as approval
                      where approval.policy_id = season.policy_id and approval.version = season.policy_version)
      or exists (select 1 from app_private.rise_season_rewards as reward
                 where reward.season_id = p_season_id
                   and not exists (select 1 from app_private.rise_artwork_approvals as art where art.item_key = reward.item_key)) then
      raise exception using errcode = 'AAI10', message = 'policy and artwork approvals are required';
    end if;
  elsif exists (select 1 from app_private.rise_reconcile_queue where season_id = p_season_id) then
    raise exception using errcode = 'AAI08', message = 'processing is not finished';
  end if;
  update app_private.rise_seasons
  set status = p_status, revision = revision + 1,
      opened_at = case when p_status = 'open' then pg_catalog.clock_timestamp() else opened_at end,
      closed_at = case when p_status = 'closed' then pg_catalog.clock_timestamp() else closed_at end,
      archived_at = case when p_status = 'archived' then pg_catalog.clock_timestamp() else archived_at end
  where id = p_season_id;
  perform app_private.rise_audit(actor, 'rise.season.' || p_status);
  if p_status <> 'open' then
    return 0;
  end if;
  perform app_private.rise_enqueue(p_season_id, null, false, null);
  return app_private.rise_process(p_season_id, 100);
end
$$;

-- ---------------------------------------------------------------------------
-- Imports.
create function app_private.rise_columns(p_kind text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'roster' then array['season_id', 'student_ref', 'username', 'from_week', 'to_week']
    when 'schedule' then array['season_id', 'teaching_week', 'session_id', 'course_ref', 'cancelled']
    when 'enrolment' then array['season_id', 'student_ref', 'course_ref', 'from_week', 'to_week']
    when 'sessions' then array['season_id', 'teaching_week', 'session_id', 'student_ref', 'status', 'correction_reason']
    when 'weekly' then array['season_id', 'teaching_week', 'student_ref', 'attended_count', 'eligible_count',
                             'excused_count', 'cancelled_count', 'completeness', 'correction_reason']
    when 'activities' then array['season_id', 'teaching_week', 'activity_id', 'kind', 'student_ref', 'status', 'correction_reason']
  end
$$;

-- Validate every row, resolve references and classify what would change.
-- Returns {changes, errors, unmatched, duplicates, unchanged}.
create function app_private.rise_stage(p_season app_private.rise_seasons, p_kind text, p_mode text, p_weeks integer[], p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set client_min_messages = warning
as $$
declare
  expected text[] := app_private.rise_columns(p_kind);
  key_pattern constant text := '^[a-z0-9][a-z0-9._:-]{0,47}$';
  result jsonb;
begin
  drop table if exists pg_temp.rise_staging;
  create temporary table rise_staging (
    n integer primary key, value jsonb not null, error text, ref text, account_id uuid, unmatched boolean not null default false,
    week integer, record_type text, key text, payload jsonb, reason text, change text, previous jsonb, identity text
  ) on commit drop;

  insert into pg_temp.rise_staging (n, value)
  select item.position::integer + 1, item.value
  from pg_catalog.jsonb_array_elements(p_rows) with ordinality as item(value, position);
  analyze pg_temp.rise_staging;

  update pg_temp.rise_staging set error = 'bad_row'
  where pg_catalog.jsonb_typeof(value) <> 'object'
     or array(select pg_catalog.jsonb_object_keys(case when pg_catalog.jsonb_typeof(value) = 'object' then value else '{}'::jsonb end) order by 1)
        <> array(select unnest(expected) order by 1)
     or exists (select 1 from pg_catalog.jsonb_each(case when pg_catalog.jsonb_typeof(value) = 'object' then value else '{}'::jsonb end) as cell
                where pg_catalog.jsonb_typeof(cell.value) <> 'string' or pg_catalog.length(cell.value #>> '{}') > 64);
  update pg_temp.rise_staging set error = 'wrong_season' where error is null and value ->> 'season_id' <> p_season.season_key;

  if expected @> array['student_ref'] then
    update pg_temp.rise_staging set ref = value ->> 'student_ref' where value ? 'student_ref';
    update pg_temp.rise_staging set error = 'bad_reference' where error is null and (ref !~ key_pattern or ref like '%:%' or ref ~ '^[0-9]+$');
  end if;
  if expected @> array['teaching_week'] then
    update pg_temp.rise_staging set error = 'bad_week' where error is null and value ->> 'teaching_week' !~ '^([1-9]|[1-5][0-9]|60)$';
    update pg_temp.rise_staging set week = (value ->> 'teaching_week')::integer where error is null;
    update pg_temp.rise_staging as row set error = 'not_a_teaching_week'
    where row.error is null and not exists (select 1 from app_private.rise_season_weeks as item
      where item.season_id = p_season.id and item.week_no = row.week and item.teaching);
    if p_mode = 'replace' then
      update pg_temp.rise_staging set error = 'outside_replace_scope' where error is null and not week = any(p_weeks);
    end if;
  end if;

  if p_kind = 'roster' then
    update pg_temp.rise_staging set error = 'bad_week'
    where error is null and (value ->> 'from_week' !~ '^([1-9]|[1-5][0-9]|60)$' or value ->> 'to_week' !~ '^([1-9]|[1-5][0-9]|60)?$');
    update pg_temp.rise_staging set error = 'bad_week'
    where error is null and value ->> 'to_week' <> '' and (value ->> 'to_week')::integer < (value ->> 'from_week')::integer;
    update pg_temp.rise_staging as row set account_id = identity.account_id
    from app_private.identity_mappings as identity
    where row.error is null and identity.username_normalized = pg_catalog.lower(row.value ->> 'username')
      and exists (select 1 from app_private.account_role_grants as role_grant
                  where role_grant.account_id = identity.account_id and role_grant.role_name = 'student');
    update pg_temp.rise_staging set error = 'unknown_student' where error is null and account_id is null;
    -- A reference and an account are bound one to one, for good.
    update pg_temp.rise_staging as row set error = 'reference_conflict'
    where row.error is null and exists (select 1 from app_private.rise_student_refs as bound
      where (bound.student_ref = row.ref) <> (bound.account_id = row.account_id)
        and (bound.student_ref = row.ref or bound.account_id = row.account_id));
    -- One reference per account and one account per reference, within the file too.
    update pg_temp.rise_staging set error = 'reference_conflict'
    where error is null and (
      ref in (select ref from pg_temp.rise_staging where ref is not null and account_id is not null
              group by ref having count(distinct account_id) > 1)
      or account_id in (select account_id from pg_temp.rise_staging where ref is not null and account_id is not null
                        group by account_id having count(distinct ref) > 1));
    update pg_temp.rise_staging set record_type = 'participant', key = ref,
      payload = pg_catalog.jsonb_build_object('from', (value ->> 'from_week')::integer, 'to', nullif(value ->> 'to_week', '')::integer)
    where error is null;
    update pg_temp.rise_staging as row set previous = pg_catalog.jsonb_build_object('from', item.eligible_from_week, 'to', item.eligible_to_week)
    from app_private.rise_participants as item
    where row.error is null and item.season_id = p_season.id and item.account_id = row.account_id;
  elsif p_kind = 'schedule' then
    update pg_temp.rise_staging set error = 'bad_key'
    where error is null and (value ->> 'session_id' !~ key_pattern or value ->> 'course_ref' !~ key_pattern);
    update pg_temp.rise_staging set error = 'bad_value' where error is null and value ->> 'cancelled' not in ('yes', 'no');
    update pg_temp.rise_staging set record_type = 'schedule', key = value ->> 'session_id',
      payload = pg_catalog.jsonb_build_object('week', week, 'course', value ->> 'course_ref', 'cancelled', value ->> 'cancelled' = 'yes')
    where error is null;
    update pg_temp.rise_staging as row set previous = pg_catalog.jsonb_build_object('week', item.week_no, 'course', item.course_ref, 'cancelled', item.cancelled)
    from app_private.rise_sessions as item
    where row.error is null and item.season_id = p_season.id and item.session_key = row.key;
  else
    -- Everything else is about a participant of this season.
    update pg_temp.rise_staging as row set account_id = bound.account_id
    from app_private.rise_student_refs as bound
    join app_private.rise_participants as item on item.account_id = bound.account_id and item.season_id = p_season.id
    where row.error is null and bound.student_ref = row.ref;
    update pg_temp.rise_staging set unmatched = true where error is null and account_id is null;

    if p_kind = 'enrolment' then
      update pg_temp.rise_staging set error = 'bad_key' where error is null and value ->> 'course_ref' !~ key_pattern;
      update pg_temp.rise_staging set error = 'bad_week'
      where error is null and (value ->> 'from_week' !~ '^([1-9]|[1-5][0-9]|60)$' or value ->> 'to_week' !~ '^([1-9]|[1-5][0-9]|60)$');
      update pg_temp.rise_staging set error = 'bad_week' where error is null and (value ->> 'to_week')::integer < (value ->> 'from_week')::integer;
      update pg_temp.rise_staging set record_type = 'enrolment', key = value ->> 'course_ref',
        payload = pg_catalog.jsonb_build_object('from', (value ->> 'from_week')::integer, 'to', (value ->> 'to_week')::integer)
      where error is null and not unmatched;
      update pg_temp.rise_staging as row set previous = pg_catalog.jsonb_build_object('from', item.from_week, 'to', item.to_week)
      from app_private.rise_enrolments as item
      where row.error is null and item.season_id = p_season.id and item.account_id = row.account_id and item.course_ref = row.key;
    else
      update pg_temp.rise_staging as row set error = 'outside_eligibility'
      from app_private.rise_participants as item
      where row.error is null and item.season_id = p_season.id and item.account_id = row.account_id
        and (row.week < item.eligible_from_week or row.week > coalesce(item.eligible_to_week, 60));
      update pg_temp.rise_staging set reason = nullif(value ->> 'correction_reason', '') where value ? 'correction_reason';
      update pg_temp.rise_staging set error = 'bad_reason'
      where error is null and reason not in ('register_error', 'late_evidence', 'excusal_approved', 'session_cancelled', 'identity_error');

      if p_kind = 'sessions' then
        update pg_temp.rise_staging set error = 'bad_status'
        where error is null and value ->> 'status' not in ('attended', 'absent', 'excused', 'cancelled', 'unknown');
        update pg_temp.rise_staging as row set error = 'unknown_session'
        where row.error is null and not exists (select 1 from app_private.rise_sessions as item
          where item.season_id = p_season.id and item.session_key = row.value ->> 'session_id' and item.week_no = row.week);
        update pg_temp.rise_staging as row set error = 'not_enrolled'
        where row.error is null and not row.unmatched and not exists (
          select 1 from app_private.rise_sessions as item
          join app_private.rise_enrolments as enrolment on enrolment.season_id = item.season_id and enrolment.course_ref = item.course_ref
          where item.season_id = p_season.id and item.session_key = row.value ->> 'session_id'
            and enrolment.account_id = row.account_id and row.week between enrolment.from_week and enrolment.to_week);
        update pg_temp.rise_staging as row set error = 'session_was_cancelled'
        where row.error is null and row.value ->> 'status' in ('attended', 'absent') and exists (select 1 from app_private.rise_sessions as item
          where item.season_id = p_season.id and item.session_key = row.value ->> 'session_id' and item.cancelled);
        update pg_temp.rise_staging set record_type = 'session', key = value ->> 'session_id',
          payload = pg_catalog.jsonb_build_object('status', value ->> 'status')
        where error is null and not unmatched;
      elsif p_kind = 'weekly' then
        update pg_temp.rise_staging set error = 'bad_counts'
        where error is null and (value ->> 'attended_count' !~ '^[0-9]{1,2}$' or value ->> 'eligible_count' !~ '^[0-9]{1,2}$'
          or value ->> 'excused_count' !~ '^[0-9]{1,2}$' or value ->> 'cancelled_count' !~ '^[0-9]{1,2}$');
        update pg_temp.rise_staging set error = 'bad_counts'
        where error is null and (value ->> 'attended_count')::integer > (value ->> 'eligible_count')::integer;
        update pg_temp.rise_staging set error = 'bad_value' where error is null and value ->> 'completeness' not in ('complete', 'partial');
        update pg_temp.rise_staging set record_type = 'week', key = week::text,
          payload = pg_catalog.jsonb_build_object('attended', (value ->> 'attended_count')::integer, 'eligible', (value ->> 'eligible_count')::integer,
            'excused', (value ->> 'excused_count')::integer, 'cancelled', (value ->> 'cancelled_count')::integer, 'completeness', value ->> 'completeness')
        where error is null and not unmatched;
      else
        update pg_temp.rise_staging set error = 'bad_key' where error is null and value ->> 'activity_id' !~ key_pattern;
        update pg_temp.rise_staging set error = 'bad_value' where error is null and value ->> 'kind' not in ('quiz', 'workshop');
        update pg_temp.rise_staging set error = 'bad_status' where error is null and value ->> 'status' not in ('verified', 'pending', 'void');
        update pg_temp.rise_staging set record_type = 'activity', key = value ->> 'activity_id',
          payload = pg_catalog.jsonb_build_object('kind', value ->> 'kind', 'status', value ->> 'status')
        where error is null and not unmatched;
        update pg_temp.rise_staging as row set error = 'activity_conflict'
        from app_private.rise_records as item
        where row.error is null and item.season_id = p_season.id and item.account_id = row.account_id and item.record_type = 'activity'
          and item.record_key = row.key and (item.week_no <> row.week or item.payload ->> 'kind' <> row.payload ->> 'kind');
      end if;
      update pg_temp.rise_staging as row set previous = case when not item.removed then item.payload else '{"removed": true}'::jsonb end
      from app_private.rise_records as item
      where row.error is null and item.season_id = p_season.id and item.account_id = row.account_id
        and item.record_type = row.record_type and item.record_key = row.key;
    end if;
  end if;

  -- Repeated rows: identical ones collapse, differing ones are a conflict.
  update pg_temp.rise_staging set identity = coalesce(account_id::text, '') || '|' || key where error is null and key is not null;
  -- Without fresh statistics the joins below are planned row by row.
  analyze pg_temp.rise_staging;
  update pg_temp.rise_staging set error = 'conflicting_rows'
  where identity in (select identity from pg_temp.rise_staging where error is null and identity is not null
                     group by identity having count(distinct (payload, week)) > 1);
  update pg_temp.rise_staging as row set change = 'duplicate'
  from (select identity, min(n) as first_row from pg_temp.rise_staging where error is null and identity is not null group by identity) as kept
  where row.error is null and row.identity = kept.identity and row.n > kept.first_row;

  -- Classify. Filling in something unknown or partial is not a correction;
  -- changing or removing something already verified is.
  update pg_temp.rise_staging set change = case
    when previous is null then
      case when record_type = 'schedule' and exists (select 1 from app_private.rise_season_weeks as item
             where item.season_id = p_season.id and item.week_no = rise_staging.week and item.finalized_at is not null)
           then 'corrected' else 'new' end
    when previous = payload then 'unchanged'
    when record_type = 'session' and previous ->> 'status' = 'unknown' then 'updated'
    when record_type = 'week' and previous ->> 'completeness' = 'partial' then 'updated'
    when record_type = 'activity' and previous ->> 'status' = 'pending' then 'updated'
    else 'corrected' end
  where error is null and change is null and key is not null;
  update pg_temp.rise_staging set error = 'reason_required'
  where error is null and change = 'corrected' and record_type in ('session', 'week', 'activity') and reason is null;

  -- Replace mode: records of the scoped weeks that the file no longer contains.
  if p_mode = 'replace' then
    insert into pg_temp.rise_staging (n, value, account_id, week, record_type, key, previous, change, ref)
    select -(row_number() over (order by item.account_id, item.record_key))::integer, '{}'::jsonb, item.account_id, item.week_no,
           item.record_type, item.record_key, item.payload, 'removed', bound.student_ref
    from app_private.rise_records as item
    join app_private.rise_student_refs as bound on bound.account_id = item.account_id
    where item.season_id = p_season.id and not item.removed and item.week_no = any(p_weeks)
      and item.record_type = case p_kind when 'sessions' then 'session' when 'weekly' then 'week' else 'activity' end
      and not exists (select 1 from pg_temp.rise_staging as present
        where present.account_id = item.account_id and present.key = item.record_key);
  end if;

  select pg_catalog.jsonb_build_object(
    'changes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'account', account_id, 'ref', ref, 'type', record_type, 'key', key, 'week', week, 'payload', payload, 'reason', reason,
        'change', change, 'previous', previous) order by n)
      from pg_temp.rise_staging where error is null and change in ('new', 'updated', 'corrected', 'removed')), '[]'::jsonb),
    'errorCount', (select count(*) from pg_temp.rise_staging where error is not null),
    'errors', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('row', n, 'code', error) order by n)
      from (select n, error from pg_temp.rise_staging where error is not null order by n limit 100) as shown), '[]'::jsonb),
    'unmatchedRows', (select count(*) from pg_temp.rise_staging where error is null and unmatched),
    'unmatched', coalesce((select pg_catalog.jsonb_agg(shown.ref order by shown.ref)
      from (select distinct ref from pg_temp.rise_staging where error is null and unmatched order by ref limit 50) as shown), '[]'::jsonb),
    'counts', (select pg_catalog.jsonb_build_object(
      'rows', count(*) filter (where n > 0), 'new', count(*) filter (where change = 'new' and error is null),
      'updated', count(*) filter (where change = 'updated' and error is null),
      'corrected', count(*) filter (where change = 'corrected' and error is null),
      'removed', count(*) filter (where change = 'removed'),
      'unchanged', count(*) filter (where change = 'unchanged' and error is null),
      'duplicate', count(*) filter (where change = 'duplicate' and error is null)) from pg_temp.rise_staging)
  ) into result;
  drop table pg_temp.rise_staging;
  return result;
end
$$;

-- Write staged changes. Used by commit, and by preview inside a subtransaction
-- that is always rolled back.
create function app_private.rise_apply(p_season_id uuid, p_changes jsonb, p_batch_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into app_private.rise_student_refs (account_id, student_ref)
  select (c.value ->> 'account')::uuid, c.value ->> 'ref'
  from pg_catalog.jsonb_array_elements(p_changes) as c(value) where c.value ->> 'type' = 'participant'
  on conflict (account_id) do nothing;
  insert into app_private.rise_participants (season_id, account_id, eligible_from_week, eligible_to_week)
  select p_season_id, (c.value ->> 'account')::uuid, (c.value -> 'payload' ->> 'from')::smallint, (c.value -> 'payload' ->> 'to')::smallint
  from pg_catalog.jsonb_array_elements(p_changes) as c(value) where c.value ->> 'type' = 'participant'
  on conflict (season_id, account_id) do update
    set eligible_from_week = excluded.eligible_from_week, eligible_to_week = excluded.eligible_to_week;
  insert into app_private.rise_sessions (season_id, session_key, week_no, course_ref, cancelled)
  select p_season_id, c.value ->> 'key', (c.value -> 'payload' ->> 'week')::smallint, c.value -> 'payload' ->> 'course',
         (c.value -> 'payload' ->> 'cancelled')::boolean
  from pg_catalog.jsonb_array_elements(p_changes) as c(value) where c.value ->> 'type' = 'schedule'
  on conflict (season_id, session_key) do update
    set week_no = excluded.week_no, course_ref = excluded.course_ref, cancelled = excluded.cancelled;
  insert into app_private.rise_enrolments (season_id, account_id, course_ref, from_week, to_week)
  select p_season_id, (c.value ->> 'account')::uuid, c.value ->> 'key', (c.value -> 'payload' ->> 'from')::smallint,
         (c.value -> 'payload' ->> 'to')::smallint
  from pg_catalog.jsonb_array_elements(p_changes) as c(value) where c.value ->> 'type' = 'enrolment'
  on conflict (season_id, account_id, course_ref) do update set from_week = excluded.from_week, to_week = excluded.to_week;

  insert into app_private.rise_record_history (season_id, account_id, record_type, record_key, previous, next, reason, batch_id)
  select p_season_id, (c.value ->> 'account')::uuid, c.value ->> 'type', c.value ->> 'key',
         nullif(c.value -> 'previous', 'null'::jsonb), nullif(c.value -> 'payload', 'null'::jsonb),
         coalesce(c.value ->> 'reason', p_reason), p_batch_id
  from pg_catalog.jsonb_array_elements(p_changes) as c(value)
  where c.value ->> 'type' in ('session', 'week', 'activity')
    -- A first-time record is traceable through its batch; history is for changes.
    and nullif(c.value -> 'previous', 'null'::jsonb) is not null;

  insert into app_private.rise_records (season_id, account_id, record_type, record_key, week_no, payload, batch_id)
  select p_season_id, (c.value ->> 'account')::uuid, c.value ->> 'type', c.value ->> 'key', (c.value ->> 'week')::smallint,
         c.value -> 'payload', p_batch_id
  from pg_catalog.jsonb_array_elements(p_changes) as c(value)
  where c.value ->> 'type' in ('session', 'week', 'activity') and c.value ->> 'change' <> 'removed'
  on conflict (season_id, account_id, record_type, record_key) do update
    set week_no = excluded.week_no, payload = excluded.payload, removed = false, batch_id = excluded.batch_id,
        updated_at = pg_catalog.clock_timestamp();
  update app_private.rise_records as record
  set removed = true, batch_id = p_batch_id, updated_at = pg_catalog.clock_timestamp()
  from pg_catalog.jsonb_array_elements(p_changes) as c(value)
  where c.value ->> 'change' = 'removed' and record.season_id = p_season_id and record.account_id = (c.value ->> 'account')::uuid
    and record.record_type = c.value ->> 'type' and record.record_key = c.value ->> 'key';
end
$$;

-- Which participants a set of changes can affect (null = all of them).
create function app_private.rise_affected(p_changes jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select case when exists (select 1 from pg_catalog.jsonb_array_elements(p_changes) as c(value) where c.value ->> 'type' = 'schedule')
    then null
    else array(select distinct (c.value ->> 'account')::uuid from pg_catalog.jsonb_array_elements(p_changes) as c(value)) end
$$;

-- Expected effect on progression, computed on the changed data and then undone.
create function app_private.rise_impact(p_season app_private.rise_seasons, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  accounts uuid[] := app_private.rise_affected(p_changes);
  sample uuid[];
  total integer;
  before_results jsonb;
  after_results jsonb;
  summary jsonb;
  policy jsonb;
begin
  select body into policy from app_private.rise_policies where policy_id = p_season.policy_id and version = p_season.policy_version;
  begin
    -- Roster changes create participants first, so "before" is taken after them
    -- only for accounts that already take part.
    sample := array(select participant.account_id from app_private.rise_participants as participant
      where participant.season_id = p_season.id and (accounts is null or participant.account_id = any(accounts))
      order by participant.account_id limit 200);
    total := (select count(*) from app_private.rise_participants as participant
      where participant.season_id = p_season.id and (accounts is null or participant.account_id = any(accounts)));
    select pg_catalog.jsonb_object_agg(participant.account_id::text, app_private.rise_compute(policy,
        app_private.rise_week_facts(p_season.id, participant.account_id),
        pg_catalog.jsonb_build_object('eligibleFromWeek', participant.eligible_from_week, 'eligibleToWeek', participant.eligible_to_week)))
      into before_results
    from app_private.rise_participants as participant
    where participant.season_id = p_season.id and participant.account_id = any(sample);
    perform app_private.rise_apply(p_season.id, p_changes, pg_catalog.gen_random_uuid(), null);
    select pg_catalog.jsonb_object_agg(participant.account_id::text, app_private.rise_compute(policy,
        app_private.rise_week_facts(p_season.id, participant.account_id),
        pg_catalog.jsonb_build_object('eligibleFromWeek', participant.eligible_from_week, 'eligibleToWeek', participant.eligible_to_week)))
      into after_results
    from app_private.rise_participants as participant
    where participant.season_id = p_season.id and participant.account_id = any(sample);
    raise exception using errcode = 'AAI00', message = 'undo preview';
  exception when sqlstate 'AAI00' then
    -- The writes above are undone; the variables keep their values.
    null;
  end;
  select pg_catalog.jsonb_build_object(
    'participants', total, 'sampled', count(*),
    'xpUp', count(*) filter (where (a.value ->> 'xp')::integer > (b.value ->> 'xp')::integer),
    'xpDown', count(*) filter (where (a.value ->> 'xp')::integer < (b.value ->> 'xp')::integer),
    'tiersUp', count(*) filter (where (a.value ->> 'tiersReached')::integer > (b.value ->> 'tiersReached')::integer),
    'tiersDown', count(*) filter (where (a.value ->> 'tiersReached')::integer < (b.value ->> 'tiersReached')::integer))
  into summary
  from pg_catalog.jsonb_each(coalesce(before_results, '{}'::jsonb)) as b
  join pg_catalog.jsonb_each(coalesce(after_results, '{}'::jsonb)) as a using (key);
  return summary;
end
$$;

create function public.rise_preview_import(p_season_id uuid, p_kind text, p_mode text, p_weeks integer[], p_file_sha256 text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.import');
  season app_private.rise_seasons%rowtype;
  staged jsonb;
  impact jsonb;
  preview_id uuid;
  corrections boolean;
begin
  if app_private.rise_columns(p_kind) is null or p_mode is null or p_mode not in ('patch', 'replace')
    or p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) not between 0 and 6000 then
    raise exception using errcode = '22023', message = 'invalid import';
  end if;
  if p_mode = 'replace' and (p_kind not in ('sessions', 'weekly', 'activities') or p_weeks is null
      or pg_catalog.cardinality(p_weeks) not between 1 and 60) then
    raise exception using errcode = '22023', message = 'replace needs an attendance or activity file and the weeks to replace';
  end if;
  if pg_catalog.jsonb_array_length(p_rows) = 0 and p_mode <> 'replace' then
    raise exception using errcode = '22023', message = 'the file has no rows';
  end if;
  -- Who takes part and what is taught is configuration, not data entry.
  if p_kind in ('roster', 'schedule', 'enrolment') then
    perform app_private.rise_require('rise.configure');
  end if;
  perform app_private.rise_lock();
  season := app_private.rise_season_at(p_season_id, null);
  if season.status = 'archived' or (season.status = 'draft' and p_kind in ('sessions', 'weekly', 'activities')) then
    raise exception using errcode = 'AAI07', message = 'this file cannot be imported in this season state';
  end if;
  if (p_kind = 'sessions' and season.contract <> 'sessions') or (p_kind = 'weekly' and season.contract <> 'weekly')
    or (p_kind in ('schedule', 'enrolment') and season.contract <> 'sessions') then
    raise exception using errcode = 'AAI07', message = 'the season uses the other attendance contract';
  end if;
  delete from app_private.rise_import_previews where expires_at < pg_catalog.clock_timestamp() or actor_account_id = actor;

  staged := app_private.rise_stage(season, p_kind, p_mode, p_weeks, p_rows);
  corrections := exists (select 1 from pg_catalog.jsonb_array_elements(staged -> 'changes') as c(value)
                         where c.value ->> 'change' in ('corrected', 'removed'));
  if season.status <> 'draft' and (staged ->> 'errorCount')::integer = 0 then
    impact := app_private.rise_impact(season, staged -> 'changes');
  end if;
  insert into app_private.rise_import_previews (season_id, actor_account_id, kind, mode, base_revision, file_sha256,
    changes, summary, error_count, unmatched_count, has_corrections)
  values (season.id, actor, p_kind, p_mode, season.revision, p_file_sha256, staged -> 'changes', staged -> 'counts',
    (staged ->> 'errorCount')::integer, (staged ->> 'unmatchedRows')::integer, corrections)
  returning id into preview_id;

  return (staged - 'changes') || pg_catalog.jsonb_build_object(
    'previewId', preview_id, 'revision', season.revision, 'impact', impact, 'hasCorrections', corrections,
    'alreadyImported', exists (select 1 from app_private.rise_import_batches as batch
      where batch.season_id = season.id and batch.file_sha256 = p_file_sha256 and batch.kind = p_kind));
end
$$;

create function public.rise_commit_import(p_preview_id uuid, p_acknowledged_unmatched integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.import');
  preview app_private.rise_import_previews%rowtype;
  season app_private.rise_seasons%rowtype;
  batch_id uuid;
  remaining integer := 0;
begin
  perform app_private.rise_lock();
  select * into preview from app_private.rise_import_previews
  where id = p_preview_id and actor_account_id = actor and expires_at > pg_catalog.clock_timestamp();
  if not found then
    raise exception using errcode = 'AAI02', message = 'preview expired or already used';
  end if;
  season := app_private.rise_season_at(preview.season_id, preview.base_revision);
  if preview.kind in ('roster', 'schedule', 'enrolment') then
    perform app_private.rise_require('rise.configure');
  end if;
  if preview.error_count > 0 then
    raise exception using errcode = 'AAI03', message = 'fix the rows with errors first';
  end if;
  if preview.unmatched_count is distinct from coalesce(p_acknowledged_unmatched, 0) then
    raise exception using errcode = 'AAI04', message = 'confirm the unmatched rows that will be left out';
  end if;
  if pg_catalog.jsonb_array_length(preview.changes) = 0 then
    delete from app_private.rise_import_previews where id = preview.id;
    return pg_catalog.jsonb_build_object('status', 'no_change', 'counts', preview.summary, 'remaining', 0);
  end if;
  if preview.has_corrections then
    if not app_private.has_permission('rise.correct') then
      raise exception using errcode = 'AAI06', message = 'changing verified data needs an administrator';
    end if;
    if exists (select 1 from pg_catalog.jsonb_array_elements(preview.changes) as c(value)
               where c.value ->> 'change' in ('corrected', 'removed') and c.value ->> 'reason' is null)
      and (p_reason is null or p_reason not in ('register_error', 'late_evidence', 'excusal_approved', 'session_cancelled', 'identity_error')) then
      raise exception using errcode = 'AAI06', message = 'give a reason for the correction';
    end if;
  end if;

  insert into app_private.rise_import_batches (season_id, kind, mode, file_sha256, actor_account_id, counts, is_correction,
    correction_reason, revision_after)
  values (season.id, preview.kind, preview.mode, preview.file_sha256, actor, preview.summary, preview.has_corrections,
    case when preview.has_corrections then p_reason end, season.revision + 1)
  returning id into batch_id;
  perform app_private.rise_apply(season.id, preview.changes, batch_id, case when preview.has_corrections then p_reason end);
  update app_private.rise_seasons set revision = revision + 1 where id = season.id;
  delete from app_private.rise_import_previews where id = preview.id;
  perform app_private.rise_audit(actor, case when preview.has_corrections then 'rise.import.corrected' else 'rise.import.committed' end, p_reason);

  if season.status <> 'draft' then
    perform app_private.rise_enqueue(season.id, app_private.rise_affected(preview.changes), preview.has_corrections, batch_id);
    remaining := app_private.rise_process(season.id, 100);
  end if;
  -- "stored": data is saved but progression is switched off.
  return pg_catalog.jsonb_build_object(
    'status', case when remaining = 0 then 'complete' when app_private.feature_enabled('rise_progression') then 'processing' else 'stored' end,
    'counts', preview.summary, 'remaining', remaining, 'batchId', batch_id);
end
$$;

create function public.rise_process_season(p_season_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.rise_require_staff('rise.import');
  return app_private.rise_process(p_season_id, 100);
end
$$;

-- Rebuild every participant (after switching progression or rewards on, or to
-- recover an interrupted run). Never revokes anything.
create function public.rise_recalculate_season(p_season_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.configure');
  season app_private.rise_seasons%rowtype;
begin
  perform app_private.rise_lock();
  season := app_private.rise_season_at(p_season_id, null);
  if season.status not in ('open', 'closed') then
    raise exception using errcode = 'AAI07', message = 'only an open or closed season can be recalculated';
  end if;
  perform app_private.rise_enqueue(p_season_id, null, false, null);
  perform app_private.rise_audit(actor, 'rise.season.recalculated');
  return app_private.rise_process(p_season_id, 100);
end
$$;

-- How complete one week is: participants who should have data and do not. The
-- same test as rise_compute applies per student, written over the whole cohort.
create function app_private.rise_week_readiness(p_season_id uuid, p_week integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with expected as materialized (
    select participant.account_id from app_private.rise_participants as participant
    where participant.season_id = p_season_id
      and p_week between participant.eligible_from_week and coalesce(participant.eligible_to_week, 60)
  ),
  season as (select contract from app_private.rise_seasons where id = p_season_id),
  weekly_complete as (
    select record.account_id from app_private.rise_records as record
    where record.season_id = p_season_id and record.week_no = p_week and record.record_type = 'week'
      and not record.removed and record.payload ->> 'completeness' <> 'partial'
  ),
  enrolled as (
    select distinct account_id from app_private.rise_enrolments where season_id = p_season_id
  ),
  unresolved as (
    select distinct enrolment.account_id
    from app_private.rise_sessions as session
    join app_private.rise_enrolments as enrolment
      on enrolment.season_id = session.season_id and enrolment.course_ref = session.course_ref
     and p_week between enrolment.from_week and enrolment.to_week
    left join app_private.rise_records as record
      on record.season_id = p_season_id and record.account_id = enrolment.account_id
     and record.record_type = 'session' and record.record_key = session.session_key and not record.removed
    where session.season_id = p_season_id and session.week_no = p_week and not session.cancelled
      and coalesce(record.payload ->> 'status', 'unknown') = 'unknown'
  )
  select pg_catalog.jsonb_build_object('participants', count(*), 'incomplete', count(*) filter (where case
    when season.contract = 'weekly' then weekly_complete.account_id is null
    else enrolled.account_id is null or unresolved.account_id is not null end))
  from expected
  cross join season
  left join weekly_complete on weekly_complete.account_id = expected.account_id
  left join enrolled on enrolled.account_id = expected.account_id
  left join unresolved on unresolved.account_id = expected.account_id
$$;

create function public.rise_week_readiness(p_season_id uuid, p_week integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.rise_require_staff('rise.configure');
  return app_private.rise_week_readiness(p_season_id, p_week)
    || pg_catalog.jsonb_build_object('revision', (select revision from app_private.rise_seasons where id = p_season_id));
end
$$;

create function public.rise_finalize_week(p_season_id uuid, p_expected_revision bigint, p_week integer, p_expected_incomplete integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.rise_require_staff('rise.configure');
  season app_private.rise_seasons%rowtype;
  readiness jsonb;
begin
  perform app_private.rise_lock();
  season := app_private.rise_season_at(p_season_id, p_expected_revision);
  if season.status not in ('open', 'closed') or not exists (select 1 from app_private.rise_season_weeks
      where season_id = p_season_id and week_no = p_week and teaching and finalized_at is null) then
    raise exception using errcode = 'AAI07', message = 'that week cannot be finalised';
  end if;
  readiness := app_private.rise_week_readiness(p_season_id, p_week);
  -- Mostly missing data means the file is not in yet: refuse outright.
  if (readiness ->> 'participants')::integer = 0
    or (readiness ->> 'incomplete')::integer * 2 > (readiness ->> 'participants')::integer
    or (readiness ->> 'incomplete')::integer is distinct from p_expected_incomplete then
    raise exception using errcode = 'AAI09', message = 'the week is too incomplete, or the incomplete count changed';
  end if;
  update app_private.rise_season_weeks set finalized_at = pg_catalog.clock_timestamp(), finalized_by = actor
  where season_id = p_season_id and week_no = p_week;
  update app_private.rise_seasons set revision = revision + 1 where id = p_season_id;
  perform app_private.rise_audit(actor, 'rise.week.finalized');
  perform app_private.rise_enqueue(p_season_id, null, false, null);
  return app_private.rise_process(p_season_id, 100);
end
$$;

create function public.rise_staff_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app_private.rise_require_staff('rise.import');
  return pg_catalog.jsonb_build_object(
    'switches', pg_catalog.jsonb_build_object(
      'import', app_private.feature_enabled('rise_import'), 'progression', app_private.feature_enabled('rise_progression'),
      'rewards', app_private.feature_enabled('rise_rewards'), 'studentView', app_private.feature_enabled('rise_student_view'),
      'notifications', app_private.feature_enabled('rise_notifications')),
    'can', pg_catalog.jsonb_build_object(
      'configure', app_private.has_permission('rise.configure'), 'correct', app_private.has_permission('rise.correct')),
    'policy', (select body from app_private.rise_policies where policy_id = 'rise-provisional' and version = 2),
    'policyApproved', exists (select 1 from app_private.rise_policy_approvals where policy_id = 'rise-provisional' and version = 2),
    'catalogue', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item', item.item_key, 'slot', item.slot,
        'label', item.label, 'tier', item.default_tier,
        'artApproved', exists (select 1 from app_private.rise_artwork_approvals as art where art.item_key = item.item_key))
        order by item.sort_order) from app_private.rise_catalogue as item),
    'seasons', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', season.id, 'key', season.season_key, 'title', season.title, 'status', season.status,
        'contract', season.contract, 'synthetic', season.synthetic, 'revision', season.revision,
        'weeks', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('week', week.week_no, 'teaching', week.teaching,
            'label', week.label, 'opportunities', pg_catalog.to_jsonb(week.opportunities), 'finalized', week.finalized_at is not null)
            order by week.week_no) from app_private.rise_season_weeks as week where week.season_id = season.id), '[]'::jsonb),
        'participants', (select count(*) from app_private.rise_participants as p where p.season_id = season.id),
        'queued', (select count(*) from app_private.rise_reconcile_queue as q where q.season_id = season.id),
        'summary', (select pg_catalog.jsonb_build_object(
            'processed', count(*), 'awaitingData', count(*) filter (where progress.pending_weeks > 0),
            'complete', count(*) filter (where progress.complete), 'held', count(*) filter (where progress.unlocks_held),
            'tiers', (select pg_catalog.jsonb_agg((select count(*) from app_private.rise_season_progress as t
                        where t.season_id = season.id and t.tiers_reached = tier) order by tier) from pg_catalog.generate_series(0, 10) as tier))
          from app_private.rise_season_progress as progress where progress.season_id = season.id)
        ) order by season.created_at desc)
      from (select * from app_private.rise_seasons order by created_at desc limit 12) as season), '[]'::jsonb),
    'history', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'at', batch.committed_at, 'season', season.season_key, 'kind', batch.kind, 'mode', batch.mode, 'counts', batch.counts,
        'correction', batch.is_correction, 'reason', batch.correction_reason, 'by', actor.public_display_name,
        'file', pg_catalog.left(batch.file_sha256, 12)) order by batch.committed_at desc)
      from (select * from app_private.rise_import_batches order by committed_at desc limit 30) as batch
      join app_private.rise_seasons as season on season.id = batch.season_id
      left join app_private.accounts as actor on actor.id = batch.actor_account_id), '[]'::jsonb)
  );
end
$$;

do $$
declare
  signature text;
begin
  for signature in
    select p.oid::regprocedure::text from pg_catalog.pg_proc as p
    where p.pronamespace = 'app_private'::regnamespace and p.proname in (
      'rise_require', 'rise_require_staff', 'rise_audit', 'rise_season_at', 'rise_write_weeks', 'rise_columns', 'rise_stage', 'rise_apply',
      'rise_affected', 'rise_impact', 'rise_week_readiness')
  loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated, service_role', signature);
  end loop;
  for signature in
    select p.oid::regprocedure::text from pg_catalog.pg_proc as p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'rise_create_season', 'rise_save_weeks', 'rise_set_season_status', 'rise_preview_import', 'rise_commit_import',
      'rise_process_season', 'rise_recalculate_season', 'rise_week_readiness', 'rise_finalize_week', 'rise_staff_overview')
  loop
    execute pg_catalog.format('revoke all on function %s from public, anon, service_role', signature);
    execute pg_catalog.format('grant execute on function %s to authenticated', signature);
  end loop;
end
$$;
