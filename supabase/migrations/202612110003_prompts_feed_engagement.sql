-- Campus Wins V2, Release 2 (3/3): weekly prompt access and scheduling, feed v4 (student, celebration and accepted staff
-- recognition lanes), descriptions on every read surface, feature state, and Release 2 engagement measures.
-- All reads still go through app_private.visible_campus_wins; every feature is off until its flag is switched on.

do $$
begin
  if to_regclass('app_private.staff_recognitions') is null then
    raise exception using errcode = 'P0001', message = 'prompts and feed: staff recognition is not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. Weekly prompts: public read, staff scheduling, optional academic calendar.
-- ---------------------------------------------------------------------------
create function public.current_weekly_prompt()
returns table (prompt_key text, body text, template_key text, category_key text, week_start date, week_end date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.feature_enabled('wins_composer_v2') then
    return;
  end if;
  return query
  select bank.prompt_key, bank.body, bank.template_key, template.category_key, current_prompt.week_start, current_prompt.week_start + 6
  from app_private.weekly_prompt_at() as current_prompt
  join app_private.prompt_bank as bank on bank.prompt_key = current_prompt.prompt_key
  join app_private.campus_win_templates as template on template.template_key = bank.template_key;
end
$$;

create function public.list_prompt_schedule(p_weeks integer default 8)
returns table (week_start date, prompt_key text, body text, origin text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  first_week date;
  count_weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 26);
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select c.institution_timezone into zone from app_private.recognition_config as c;
  first_week := pg_catalog.date_trunc('week', pg_catalog.clock_timestamp() at time zone zone)::date;
  return query
  select weeks.wk, picked.prompt_key, bank.body, coalesce(picked.origin, 'none')
  from (select first_week + 7 * g as wk from pg_catalog.generate_series(0, count_weeks - 1) as g) as weeks
  left join lateral app_private.weekly_prompt_at((weeks.wk::timestamp + interval '12 hours') at time zone zone) as picked on true
  left join app_private.prompt_bank as bank on bank.prompt_key = picked.prompt_key
  order by weeks.wk;
end
$$;

create function public.list_prompt_bank()
returns table (prompt_key text, body text, template_key text, active boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  return query select b.prompt_key, b.body, b.template_key, b.active from app_private.prompt_bank as b order by b.sort_order, b.prompt_key;
end
$$;

create function public.schedule_weekly_prompt(p_week_start date, p_prompt_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  zone text;
  this_week date;
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select c.institution_timezone into zone from app_private.recognition_config as c;
  this_week := pg_catalog.date_trunc('week', pg_catalog.clock_timestamp() at time zone zone)::date;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 or p_week_start < this_week or p_week_start > this_week + 7 * 26 then
    raise exception using errcode = '22023', message = 'choose a Monday between this week and six months ahead';
  end if;
  if p_prompt_key is null or not exists (select 1 from app_private.prompt_bank as b where b.prompt_key = p_prompt_key and b.active) then
    raise exception using errcode = '22023', message = 'unknown prompt';
  end if;
  insert into app_private.prompt_schedule (week_start, prompt_key, scheduled_by)
  values (p_week_start, p_prompt_key, app_private.current_account_id())
  on conflict (week_start) do update set prompt_key = excluded.prompt_key, scheduled_by = excluded.scheduled_by, created_at = pg_catalog.now();
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (app_private.current_account_id(), 'campus_wins.prompt_scheduled', p_prompt_key);
  return true;
end
$$;

create function public.unschedule_weekly_prompt(p_week_start date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
  zone text;
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select c.institution_timezone into zone from app_private.recognition_config as c;
  if p_week_start is null or p_week_start < pg_catalog.date_trunc('week', pg_catalog.clock_timestamp() at time zone zone)::date then
    raise exception using errcode = '22023', message = 'only current or future weeks can change';
  end if;
  delete from app_private.prompt_schedule as s where s.week_start = p_week_start;
  get diagnostics removed = row_count;
  if removed > 0 then
    insert into app_private.audit_events (actor_account_id, action_key, reason_code)
    values (app_private.current_account_id(), 'campus_wins.prompt_unscheduled', 'staff');
  end if;
  return removed > 0;
end
$$;

-- Academic calendar (administrator). With no terms every week is a teaching week.
create function public.list_teaching_terms()
returns table (id uuid, label text, start_date date, end_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  return query select t.id, t.label, t.start_date, t.end_date from app_private.teaching_terms as t order by t.start_date;
end
$$;

create function public.save_teaching_term(p_label text, p_start date, p_end date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  if p_label is null or p_start is null or p_end is null or p_end < p_start or p_end - p_start > 400 then
    raise exception using errcode = '22023', message = 'invalid teaching term';
  end if;
  insert into app_private.teaching_terms (label, start_date, end_date) values (p_label, p_start, p_end) returning id into new_id;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (app_private.current_account_id(), 'campus_wins.term_saved', 'admin');
  return new_id;
exception when exclusion_violation then
  raise exception using errcode = '22023', message = 'terms may not overlap';
end
$$;

create function public.remove_teaching_term(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  delete from app_private.teaching_terms as t where t.id = p_id;
  get diagnostics removed = row_count;
  if removed > 0 then
    insert into app_private.audit_events (actor_account_id, action_key, reason_code)
    values (app_private.current_account_id(), 'campus_wins.term_removed', 'admin');
  end if;
  return removed > 0;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. Feed v4. A third, independent lane for accepted staff recognition. Pattern per nine positions:
--    student, student, celebration, student, student, celebration, student, student, STAFF (the staff slot takes the
--    third celebration slot only while an accepted recognition exists, so students are never displaced and, with no
--    staff recognition, the order is exactly the Phase 1 order).
-- ---------------------------------------------------------------------------
alter type app_private.feed_unit add attribute description text, add attribute prompt_text text, add attribute category_key text;

create or replace function app_private.feed_post_unit(p_lane text, p_post_id uuid)
returns app_private.feed_unit
language sql
stable
security definer
set search_path = ''
as $$
  select row('post', p_lane, v.post_id, v.template_key, v.tier, v.period_label, v.period_id, v.public_author_name, v.published_at,
             v.heart_count, v.clap_count, v.fire_count, chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge,
             chosen.character_v2, v.source_kind, null::integer, null::integer, null::jsonb, v.post_id,
             v.description, prompt.body, template.category_key)::app_private.feed_unit
  from app_private.visible_campus_wins as v
  left join lateral app_private.public_character(v.owner_account_id, 'campus_wins') as chosen on true
  left join app_private.prompt_bank as prompt on prompt.prompt_key = v.prompt_key
  left join app_private.campus_win_templates as template on template.template_key = v.template_key
  where v.post_id = p_post_id
$$;

create function public.public_campus_wins_v4(
  p_templates text[], p_source text, p_period_id uuid,
  p_student_before timestamptz default null, p_student_before_id uuid default null,
  p_celebration_before timestamptz default null, p_celebration_before_id uuid default null,
  p_staff_before timestamptz default null, p_staff_before_id uuid default null,
  p_limit integer default 24)
returns setof app_private.feed_unit
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  threshold integer;
  max_rows integer := least(greatest(coalesce(p_limit, 24), 1), 48);
  no_id constant uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  students app_private.feed_unit[] := '{}';
  celebrations app_private.feed_unit[] := '{}';
  recognitions app_private.feed_unit[] := '{}';
  merged app_private.feed_unit[] := '{}';
  candidate record;
  unit app_private.feed_unit;
  valid_count integer;
  champion_count integer;
  grouped boolean;
  si integer := 1;
  ci integer := 1;
  ri integer := 1;
  want text;
begin
  if p_source is null or p_source not in ('all', 'student', 'system', 'staff') then
    raise exception using errcode = '22023', message = 'invalid source';
  end if;
  select c.feed_digest_threshold into threshold from app_private.recognition_config as c;
  grouped := p_source = 'all' and p_period_id is null;

  if p_source in ('all', 'student') and p_period_id is null then
    for candidate in
      select v.post_id from app_private.visible_campus_wins as v
      where v.source_kind = 'student'
        and (p_templates is null or v.template_key = any (p_templates))
        and (p_student_before is null or (v.published_at, v.post_id) < (p_student_before, coalesce(p_student_before_id, no_id)))
      order by v.published_at desc, v.post_id desc
      limit max_rows + 1
    loop
      students := students || app_private.feed_post_unit('student', candidate.post_id);
    end loop;
  end if;

  if p_source in ('all', 'staff') and p_period_id is null then
    for candidate in
      select v.post_id from app_private.visible_campus_wins as v
      where v.source_kind = 'staff'
        and (p_staff_before is null or (v.published_at, v.post_id) < (p_staff_before, coalesce(p_staff_before_id, no_id)))
      order by v.published_at desc, v.post_id desc
      limit max_rows + 1
    loop
      recognitions := recognitions || app_private.feed_post_unit('staff', candidate.post_id);
    end loop;
  end if;

  if p_source in ('all', 'system') then
    for candidate in
      with recorded as (select * from app_private.recorded_system_wins(p_period_id)),
      per as (select r.period_id, pg_catalog.count(*) as n, pg_catalog.max(r.published_at) as latest from recorded as r group by r.period_id),
      units as (
        select 'digest'::text as kind, per.period_id as unit_id, per.latest as unit_time
        from per where grouped and per.n > threshold
        union all
        select 'post', r.post_id, r.published_at
        from recorded as r join per on per.period_id = r.period_id
        where not (grouped and per.n > threshold))
      select u.kind, u.unit_id, u.unit_time from units as u
      where p_celebration_before is null or (u.unit_time, u.unit_id) < (p_celebration_before, coalesce(p_celebration_before_id, no_id))
      order by u.unit_time desc, u.unit_id desc
    loop
      exit when pg_catalog.cardinality(celebrations) >= max_rows + 1;
      if candidate.kind = 'post' then
        unit := app_private.feed_post_unit('celebration', candidate.unit_id);
        continue when unit.post_id is null;
        celebrations := celebrations || unit;
      else
        with valid as materialized (
          select v.post_id, v.owner_account_id, v.tier, v.period_label, v.published_at
          from app_private.visible_campus_wins as v where v.source_kind = 'system' and v.period_id = candidate.unit_id)
        select pg_catalog.count(*)::integer, (pg_catalog.count(*) filter (where valid.tier = 'champion'))::integer, pg_catalog.min(valid.period_label),
               (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f)), '[]'::jsonb) from (
                  select face.avatar_key, face.avatar_family, face.avatar_tone, face.avatar_badge, face.character_v2
                  from (select m.* from valid as m order by app_private.recognition_tier_weight(m.tier) desc, m.published_at desc, m.post_id limit 3) as top
                  left join lateral app_private.public_character(top.owner_account_id, 'campus_wins') as face on true) as f)
          into valid_count, champion_count, unit.period_label, unit.digest_faces
        from valid;
        continue when valid_count = 0;
        unit.kind := 'digest'; unit.lane := 'celebration'; unit.period_id := candidate.unit_id; unit.published_at := candidate.unit_time;
        unit.source_kind := 'system'; unit.digest_count := valid_count; unit.digest_champions := champion_count; unit.sort_key := candidate.unit_id;
        unit.post_id := null; unit.template_key := null; unit.tier := null; unit.public_author_name := null;
        unit.heart_count := null; unit.clap_count := null; unit.fire_count := null;
        unit.avatar_key := null; unit.avatar_family := null; unit.avatar_tone := null; unit.avatar_badge := null; unit.character_v2 := null;
        celebrations := celebrations || unit;
      end if;
    end loop;
  end if;

  while pg_catalog.cardinality(merged) < max_rows + 1 loop
    want := case when pg_catalog.cardinality(merged) % 3 < 2 then 's'
                 when pg_catalog.cardinality(recognitions) > 0 and pg_catalog.cardinality(merged) % 9 = 8 then 'r'
                 else 'c' end;
    if want = 's' and si > pg_catalog.cardinality(students) then
      want := case when ri <= pg_catalog.cardinality(recognitions) then 'r' when ci <= pg_catalog.cardinality(celebrations) then 'c' end;
    elsif want = 'c' and ci > pg_catalog.cardinality(celebrations) then
      want := case when si <= pg_catalog.cardinality(students) then 's' when ri <= pg_catalog.cardinality(recognitions) then 'r' end;
    elsif want = 'r' and ri > pg_catalog.cardinality(recognitions) then
      want := case when si <= pg_catalog.cardinality(students) then 's' when ci <= pg_catalog.cardinality(celebrations) then 'c' end;
    end if;
    exit when want is null;
    if want = 's' then merged := merged || students[si]; si := si + 1;
    elsif want = 'c' then merged := merged || celebrations[ci]; ci := ci + 1;
    else merged := merged || recognitions[ri]; ri := ri + 1; end if;
  end loop;
  return query select (u).* from pg_catalog.unnest(merged) as u;
end
$$;

-- Single post and home preview now carry the description, prompt line and category.
drop function public.public_campus_win(uuid);
create function public.public_campus_win(p_post_id uuid)
returns table (
  post_id uuid, template_key text, tier text, period_label text, period_id uuid, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text,
  description text, prompt_text text, category_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.post_id, u.template_key, u.tier, u.period_label, u.period_id, u.public_author_name, u.published_at,
         u.heart_count, u.clap_count, u.fire_count, u.avatar_key, u.avatar_family, u.avatar_tone, u.avatar_badge, u.character_v2,
         u.source_kind, u.description, u.prompt_text, u.category_key
  from (select (app_private.feed_post_unit('single', p_post_id)).*) as u
  where u.post_id is not null
$$;

drop function public.public_campus_wins_home();
create function public.public_campus_wins_home()
returns table (post_id uuid, template_key text, tier text, period_label text, period_id uuid, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text,
  description text, prompt_text text, category_key text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  students app_private.feed_unit[] := '{}';
  celebrations app_private.feed_unit[] := '{}';
  recognitions app_private.feed_unit[] := '{}';
  picked app_private.feed_unit[] := '{}';
  candidate record;
  unit app_private.feed_unit;
  slot text;
  si integer := 1;
  ci integer := 1;
  ri integer := 1;
begin
  if not app_private.feature_enabled('home_wins_preview') then
    return;
  end if;
  for candidate in select v.post_id from app_private.visible_campus_wins as v where v.source_kind = 'student'
                   order by v.published_at desc, v.post_id desc limit 3 loop
    students := students || app_private.feed_post_unit('student', candidate.post_id);
  end loop;
  for candidate in select v.post_id from app_private.visible_campus_wins as v where v.source_kind = 'staff'
                   order by v.published_at desc, v.post_id desc limit 2 loop
    recognitions := recognitions || app_private.feed_post_unit('staff', candidate.post_id);
  end loop;
  for candidate in select r.post_id from app_private.recorded_system_wins() as r order by r.published_at desc, r.post_id desc loop
    exit when pg_catalog.cardinality(celebrations) >= 3;
    unit := app_private.feed_post_unit('celebration', candidate.post_id);
    continue when unit.post_id is null;
    celebrations := celebrations || unit;
  end loop;
  -- priority: student 1, celebration 1, student 2, staff 1, student 3, celebration 2, staff 2; the first three that exist
  foreach slot in array array['s', 'c', 's', 'r', 's', 'c', 'r'] loop
    exit when pg_catalog.cardinality(picked) >= 3;
    if slot = 's' then
      if si <= pg_catalog.cardinality(students) then picked := picked || students[si]; end if;
      si := si + 1;
    elsif slot = 'c' then
      if ci <= pg_catalog.cardinality(celebrations) then picked := picked || celebrations[ci]; end if;
      ci := ci + 1;
    else
      if ri <= pg_catalog.cardinality(recognitions) then picked := picked || recognitions[ri]; end if;
      ri := ri + 1;
    end if;
  end loop;
  -- a short lane never leaves a gap: top up from whatever is left (students, then celebrations, then recognitions)
  while pg_catalog.cardinality(picked) < 3 and (si <= pg_catalog.cardinality(students) or ci <= pg_catalog.cardinality(celebrations)
        or ri <= pg_catalog.cardinality(recognitions)) loop
    if si <= pg_catalog.cardinality(students) then picked := picked || students[si]; si := si + 1;
    elsif ci <= pg_catalog.cardinality(celebrations) then picked := picked || celebrations[ci]; ci := ci + 1;
    else picked := picked || recognitions[ri]; ri := ri + 1; end if;
  end loop;
  return query
  select u.post_id, u.template_key, u.tier, u.period_label, u.period_id, u.public_author_name, u.published_at, u.heart_count, u.clap_count, u.fire_count,
         u.avatar_key, u.avatar_family, u.avatar_tone, u.avatar_badge, u.character_v2, u.source_kind, u.description, u.prompt_text, u.category_key
  from pg_catalog.unnest(picked) as u
  order by u.published_at desc, u.post_id desc;
end
$$;

create function public.public_feature_state_v4()
returns table (notifications boolean, achievement_notifications boolean, auto_celebrations boolean, celebration_popups boolean,
               home_wins_preview boolean, engagement_metrics boolean, wins_composer_v2 boolean, staff_recognition boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.feature_enabled('notifications'), app_private.feature_enabled('achievement_notifications'),
         app_private.feature_enabled('auto_celebrations'), app_private.feature_enabled('celebration_popups'),
         app_private.feature_enabled('home_wins_preview'), app_private.feature_enabled('engagement_metrics'),
         app_private.feature_enabled('wins_composer_v2'), app_private.feature_enabled('staff_recognition')
$$;

-- ---------------------------------------------------------------------------
-- 3. Engagement (still off until the university approves): Release 2 events and measures.
--    No student-written text is ever recorded; prompt exposure is a per-week hashed visitor, like every other event.
-- ---------------------------------------------------------------------------
alter table app_private.engagement_visits
  drop constraint engagement_visits_event_check,
  add constraint engagement_visits_event_check
    check (event in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open', 'prompt_view')),
  drop constraint engagement_visits_source_check,
  add constraint engagement_visits_source_check check (source in ('all', 'student', 'system', 'staff'));

create or replace function public.record_engagement(p_event text, p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  local_now timestamp := app_private.institution_local(pg_catalog.clock_timestamp());
  this_week date := pg_catalog.date_trunc('week', local_now)::date;
  week_salt text;
begin
  if not app_private.feature_enabled('engagement_metrics')
    or p_event is null or p_event not in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open', 'prompt_view')
    or coalesce(p_source, 'all') not in ('all', 'student', 'system', 'staff')
    or (p_event = 'prompt_view' and not app_private.feature_enabled('wins_composer_v2'))
    or not app_private.has_permission('campus_wins.react') then
    return;
  end if;
  me := app_private.current_account_id();
  insert into app_private.engagement_weeks (week_start) values (this_week) on conflict do nothing;
  select w.salt into week_salt from app_private.engagement_weeks as w where w.week_start = this_week;
  insert into app_private.engagement_visits (week_start, actor_hash, day, event, source)
  values (this_week, pg_catalog.md5(week_salt || me::text), local_now::date, p_event, coalesce(p_source, 'all')) on conflict do nothing;
end
$$;

-- Release 2 additions to the weekly report (all per Monday-based week in the institution's timezone; any count of 1-4 is
-- shown as '<5', rates need at least five in the numerator and the denominator):
--   manual_posts / authors   student-authored submissions and the distinct students behind them (never automatic or staff posts)
--   repeat_authors_4w / _8w  this week's authors who also submitted in the preceding 3 / 7 weeks
--   categories               manual submissions per category (each cell suppressed below 5)
--   prompt_viewers           distinct students who saw the weekly prompt that week
--   prompt_authors           distinct students whose submission carried that week's prompt (attributed at submission time, only for the
--                            prompt in force and the template it suggests), whether or not a view was recorded
--   prompt_converted         the students in BOTH groups: they saw the prompt and later submitted an answer to it. Matched
--                            inside the report by recomputing the same salted weekly hash, so no identity leaves the database
--   prompt_conversion_pct    prompt_converted / prompt_viewers; this is a true rate (it cannot exceed 100) and is shown only when
--                            both counts are at least five
--   recognitions_issued / recognitions_accepted   staff recognitions created / accepted that week (counts only, no names)
--   reaction_coverage_pct    posts published that week that received at least one reaction, as a share of posts published
drop function public.staff_engagement_summary(integer);
create function public.staff_engagement_summary(p_weeks integer default 8)
returns table (
  week date, visitors_week text, student_days text, home_preview_students text, home_to_feed_students text, notification_open_students text,
  authors text, student_posts text, system_posts text, repeat_authors_4w text,
  reactors_ever text, reactors_now text, posts_published text, posts_with_reaction text,
  median_first_reaction_hours numeric, moderation_median_hours numeric, opt_outs text,
  repeat_authors_8w text, categories jsonb, prompt_viewers text, prompt_authors text, prompt_converted text, prompt_conversion_pct numeric,
  recognitions_issued text, recognitions_accepted text, reaction_coverage_pct numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 12);
  zone text;
  this_week date := pg_catalog.date_trunc('week', app_private.institution_local(pg_catalog.clock_timestamp()))::date;
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  if not app_private.feature_enabled('engagement_metrics') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select c.institution_timezone into zone from app_private.recognition_config as c;
  return query
  with wk as (
    select (this_week - 7 * g)::date as start from pg_catalog.generate_series(0, weeks - 1) as g),
  submissions as (
    select s.owner_account_id, s.status, s.created_at, s.moderated_at, s.template_key, s.prompt_key, s.prompt_week,
           pg_catalog.date_trunc('week', s.created_at at time zone zone)::date as created_week
    from app_private.campus_wins_submissions as s
    where s.source_kind = 'student' and s.created_at >= (this_week - 7 * (weeks + 7))::timestamp at time zone zone),
  stats as (
    select wk.start,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as visitors,
      (select pg_catalog.count(distinct (v.actor_hash, v.day)) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as student_days,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'home_preview_view') as home_preview,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'home_to_feed') as home_to_feed,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'notification_open') as notif_open,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'prompt_view') as prompt_viewers,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s where s.created_week = wk.start) as authors,
      (select pg_catalog.count(*) from submissions as s where s.created_week = wk.start) as student_posts,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s where s.prompt_week = wk.start) as prompt_authors,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s
        join app_private.engagement_weeks as ew on ew.week_start = wk.start
        where s.prompt_week = wk.start and exists (
          select 1 from app_private.engagement_visits as v
          where v.week_start = wk.start and v.event = 'prompt_view' and v.actor_hash = pg_catalog.md5(ew.salt || s.owner_account_id::text))) as prompt_converted,
      (select pg_catalog.count(*) from app_private.campus_wins_submissions as s
        where s.source_kind = 'system' and s.created_at >= wk.start::timestamp at time zone zone and s.created_at < (wk.start + 7)::timestamp at time zone zone) as system_posts,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s
        where s.created_week = wk.start and exists (
          select 1 from submissions as earlier where earlier.owner_account_id = s.owner_account_id
            and earlier.created_week < wk.start and earlier.created_week >= wk.start - 21)) as repeat_authors,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s
        where s.created_week = wk.start and exists (
          select 1 from submissions as earlier where earlier.owner_account_id = s.owner_account_id
            and earlier.created_week < wk.start and earlier.created_week >= wk.start - 49)) as repeat_authors_8w,
      (select pg_catalog.count(distinct l.reactor_account_id) from app_private.reaction_notice_ledger as l
        where l.first_reacted_at >= wk.start::timestamp at time zone zone and l.first_reacted_at < (wk.start + 7)::timestamp at time zone zone) as reactors_ever,
      (select pg_catalog.count(distinct r.owner_account_id) from app_private.campus_wins_reactions as r
        where r.created_at >= wk.start::timestamp at time zone zone and r.created_at < (wk.start + 7)::timestamp at time zone zone) as reactors_now,
      (select pg_catalog.count(*) from public.campus_wins_public as p
        where p.published_at >= wk.start::timestamp at time zone zone and p.published_at < (wk.start + 7)::timestamp at time zone zone) as posts_published,
      (select pg_catalog.count(*) from public.campus_wins_public as p
        where p.published_at >= wk.start::timestamp at time zone zone and p.published_at < (wk.start + 7)::timestamp at time zone zone
          and exists (select 1 from app_private.reaction_notice_ledger as l where l.post_id = p.post_id)) as posts_with_reaction,
      (select pg_catalog.count(*) from (
         select pub.post_id from public.campus_wins_public as pub join app_private.reaction_notice_ledger as l on l.post_id = pub.post_id
         where pub.published_at >= wk.start::timestamp at time zone zone and pub.published_at < (wk.start + 7)::timestamp at time zone zone
         group by pub.post_id) as counted) as latency_n,
      (select pg_catalog.percentile_cont(0.5) within group (order by extract(epoch from (fr.first_at - fr.published_at)) / 3600.0)
        from (select pub.post_id, pub.published_at, pg_catalog.min(l.first_reacted_at) as first_at
              from public.campus_wins_public as pub join app_private.reaction_notice_ledger as l on l.post_id = pub.post_id
              where pub.published_at >= wk.start::timestamp at time zone zone and pub.published_at < (wk.start + 7)::timestamp at time zone zone
              group by pub.post_id, pub.published_at) as fr) as first_hours,
      (select pg_catalog.count(*) from submissions as s where s.moderated_at >= wk.start::timestamp at time zone zone and s.moderated_at < (wk.start + 7)::timestamp at time zone zone) as moderated_n,
      (select pg_catalog.percentile_cont(0.5) within group (order by extract(epoch from (s.moderated_at - s.created_at)) / 3600.0)
        from submissions as s where s.moderated_at >= wk.start::timestamp at time zone zone and s.moderated_at < (wk.start + 7)::timestamp at time zone zone) as mod_hours,
      (select pg_catalog.count(*) from app_private.audit_events as e
        where e.action_key = 'recognition.consent_off' and e.created_at >= wk.start::timestamp at time zone zone and e.created_at < (wk.start + 7)::timestamp at time zone zone) as opt_outs,
      (select pg_catalog.count(*) from app_private.staff_recognitions as r
        where r.created_at >= wk.start::timestamp at time zone zone and r.created_at < (wk.start + 7)::timestamp at time zone zone) as recog_issued,
      (select pg_catalog.count(*) from app_private.staff_recognitions as r
        where r.post_id is not null and r.responded_at >= wk.start::timestamp at time zone zone and r.responded_at < (wk.start + 7)::timestamp at time zone zone) as recog_accepted,
      (select coalesce(pg_catalog.jsonb_object_agg(cat.category_key, case when cat.n between 1 and 4 then '<5' else cat.n::text end), '{}'::jsonb)
        from (select t.category_key, pg_catalog.count(*) as n from submissions as s
              join app_private.campus_win_templates as t on t.template_key = s.template_key
              where s.created_week = wk.start group by t.category_key) as cat) as categories
    from wk)
  select stats.start,
    case when stats.visitors between 1 and 4 then '<5' else stats.visitors::text end,
    case when stats.visitors between 1 and 4 then '<5' else stats.student_days::text end,
    case when stats.home_preview between 1 and 4 then '<5' else stats.home_preview::text end,
    case when stats.home_to_feed between 1 and 4 then '<5' else stats.home_to_feed::text end,
    case when stats.notif_open between 1 and 4 then '<5' else stats.notif_open::text end,
    case when stats.authors between 1 and 4 then '<5' else stats.authors::text end,
    case when stats.student_posts between 1 and 4 then '<5' else stats.student_posts::text end,
    case when stats.system_posts between 1 and 4 then '<5' else stats.system_posts::text end,
    case when stats.repeat_authors between 1 and 4 then '<5' else stats.repeat_authors::text end,
    case when stats.reactors_ever between 1 and 4 then '<5' else stats.reactors_ever::text end,
    case when stats.reactors_now between 1 and 4 then '<5' else stats.reactors_now::text end,
    case when stats.posts_published between 1 and 4 then '<5' else stats.posts_published::text end,
    case when stats.posts_published between 1 and 4 or stats.posts_with_reaction between 1 and 4 then '<5' else stats.posts_with_reaction::text end,
    case when stats.latency_n >= 5 then pg_catalog.round(stats.first_hours::numeric, 1) end,
    case when stats.moderated_n >= 5 then pg_catalog.round(stats.mod_hours::numeric, 1) end,
    case when stats.opt_outs between 1 and 4 then '<5' else stats.opt_outs::text end,
    case when stats.repeat_authors_8w between 1 and 4 then '<5' else stats.repeat_authors_8w::text end,
    stats.categories,
    case when stats.prompt_viewers between 1 and 4 then '<5' else stats.prompt_viewers::text end,
    case when stats.prompt_authors between 1 and 4 then '<5' else stats.prompt_authors::text end,
    case when stats.prompt_converted between 1 and 4 then '<5' else stats.prompt_converted::text end,
    case when stats.prompt_viewers >= 5 and stats.prompt_converted >= 5 then pg_catalog.round(100.0 * stats.prompt_converted / stats.prompt_viewers, 1) end,
    case when stats.recog_issued between 1 and 4 then '<5' else stats.recog_issued::text end,
    case when stats.recog_accepted between 1 and 4 then '<5' else stats.recog_accepted::text end,
    case when stats.posts_published >= 5 and stats.posts_with_reaction >= 5 then pg_catalog.round(100.0 * stats.posts_with_reaction / stats.posts_published, 1) end
  from stats order by stats.start desc;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants.
-- ---------------------------------------------------------------------------
revoke all on function public.current_weekly_prompt(), public.list_prompt_schedule(integer), public.list_prompt_bank(),
  public.schedule_weekly_prompt(date, text), public.unschedule_weekly_prompt(date), public.list_teaching_terms(),
  public.save_teaching_term(text, date, date), public.remove_teaching_term(uuid),
  public.public_campus_wins_v4(text[], text, uuid, timestamptz, uuid, timestamptz, uuid, timestamptz, uuid, integer),
  public.public_campus_win(uuid), public.public_campus_wins_home(), public.public_feature_state_v4(),
  public.record_engagement(text, text), public.staff_engagement_summary(integer) from public, anon, authenticated, service_role;
revoke all on function app_private.feed_post_unit(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.current_weekly_prompt(), public.public_campus_wins_v4(text[], text, uuid, timestamptz, uuid, timestamptz, uuid, timestamptz, uuid, integer),
  public.public_campus_win(uuid), public.public_campus_wins_home(), public.public_feature_state_v4() to anon, authenticated;
grant execute on function public.list_prompt_schedule(integer), public.list_prompt_bank(), public.schedule_weekly_prompt(date, text),
  public.unschedule_weekly_prompt(date), public.list_teaching_terms(), public.save_teaching_term(text, date, date),
  public.remove_teaching_term(uuid), public.record_engagement(text, text), public.staff_engagement_summary(integer) to authenticated;
