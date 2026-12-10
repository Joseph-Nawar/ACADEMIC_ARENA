-- Campus Wins V2, slice 1A-4b: source-aware public reads (feed v3, single post, latest, home preview),
-- feature state v3, counts-only preview, and first-party engagement metrics (off until approved).
-- Every read goes through app_private.visible_campus_wins (the single visibility contract), and celebrations
-- show the author's CONSENTED character through the same public_character contract as student posts.

do $$
begin
  if to_regclass('app_private.visible_campus_wins') is null then
    raise exception using errcode = 'P0001', message = 'feed v3: the visibility slice is not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Feed v3. Two independent lanes with their own keyset cursors keep pagination stable and keep student
-- posts visible: student posts 0,1 / celebration unit / student 3,4 / celebration unit ... (2 : 1). A lane that
-- runs out lets the other continue. A "celebration unit" is one celebration, or ONE digest per earning period
-- (stable period id, never the display label) when that period has more celebrations than the threshold.
-- No reaction counts are used for ordering.
--
-- Cost model: candidates come from cheap recorded state in index order and each candidate is validated against the
-- authoritative read contract (app_private.visible_campus_wins) one at a time, stopping as soon as the page is full.
-- Nothing scans or validates the whole history, so cost is bounded by the page size, not by the number of celebrations.
-- ---------------------------------------------------------------------------
create type app_private.feed_unit as (
  kind text, lane text, post_id uuid, template_key text, tier text, period_label text, period_id uuid, public_author_name text,
  published_at timestamptz, heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb,
  source_kind text, digest_count integer, digest_champions integer, digest_faces jsonb, sort_key uuid);

-- A visible post as a feed unit, wearing the owner's CONSENTED character (neutral when none).
create function app_private.feed_post_unit(p_lane text, p_post_id uuid)
returns app_private.feed_unit
language sql
stable
security definer
set search_path = ''
as $$
  select row('post', p_lane, v.post_id, v.template_key, v.tier, v.period_label, v.period_id, v.public_author_name, v.published_at,
             v.heart_count, v.clap_count, v.fire_count, chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge,
             chosen.character_v2, v.source_kind, null::integer, null::integer, null::jsonb, v.post_id)::app_private.feed_unit
  from app_private.visible_campus_wins as v
  left join lateral app_private.public_character(v.owner_account_id, 'campus_wins') as chosen on true
  where v.post_id = p_post_id
$$;

-- Newest-first candidate celebrations from recorded state only (no authority check yet).
create function app_private.recorded_system_wins(p_period_id uuid default null)
returns table (post_id uuid, published_at timestamptz, period_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select post.post_id, post.published_at, achievement.period_id
  from public.campus_wins_public as post
  join app_private.campus_wins_submissions as submission
    on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'system'
  join app_private.achievements as achievement on achievement.id = submission.source_achievement_id
  where p_period_id is null or achievement.period_id = p_period_id
$$;

create function public.public_campus_wins_v3(
  p_templates text[], p_source text, p_period_id uuid,
  p_student_before timestamptz default null, p_student_before_id uuid default null,
  p_celebration_before timestamptz default null, p_celebration_before_id uuid default null,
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
  merged app_private.feed_unit[] := '{}';
  candidate record;
  unit app_private.feed_unit;
  valid_count integer;
  champion_count integer;
  grouped boolean;
  si integer := 1;
  ci integer := 1;
  take_celebration boolean;
begin
  if p_source is null or p_source not in ('all', 'student', 'system') then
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
        -- One validation pass per member: the count, the champion count and the (up to three) faces share it.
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

  -- 2 : 1 merge; an exhausted lane lets the other continue.
  while pg_catalog.cardinality(merged) < max_rows + 1 loop
    take_celebration := pg_catalog.cardinality(merged) % 3 = 2;
    if take_celebration and ci > pg_catalog.cardinality(celebrations) then take_celebration := false; end if;
    if not take_celebration and si > pg_catalog.cardinality(students) then take_celebration := true; end if;
    if take_celebration and ci > pg_catalog.cardinality(celebrations) then exit; end if;
    if take_celebration then merged := merged || celebrations[ci]; ci := ci + 1;
    else merged := merged || students[si]; si := si + 1; end if;
  end loop;
  return query select (u).* from pg_catalog.unnest(merged) as u;
end
$$;

create function public.public_campus_win(p_post_id uuid)
returns table (
  post_id uuid, template_key text, tier text, period_label text, period_id uuid, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.post_id, v.template_key, v.tier, v.period_label, v.period_id, v.public_author_name, v.published_at,
         v.heart_count, v.clap_count, v.fire_count,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, chosen.character_v2, v.source_kind
  from app_private.visible_campus_wins as v
  left join lateral app_private.public_character(v.owner_account_id, 'campus_wins') as chosen on true
  where v.post_id = p_post_id
$$;

create function public.public_campus_wins_latest()
returns timestamptz language sql stable security definer set search_path = ''
as $$ select app_private.latest_visible_win_at() $$;

-- Home preview: three compact slots, filled student, celebration, student, then whichever source has more, so a
-- source with too few posts never leaves slots empty. Shown newest first.
create function public.public_campus_wins_home()
returns table (post_id uuid, template_key text, tier text, period_label text, period_id uuid, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  students app_private.feed_unit[] := '{}';
  celebrations app_private.feed_unit[] := '{}';
  picked app_private.feed_unit[] := '{}';
  candidate record;
  unit app_private.feed_unit;
  step integer;
begin
  if not app_private.feature_enabled('home_wins_preview') then
    return;
  end if;
  for candidate in select v.post_id from app_private.visible_campus_wins as v where v.source_kind = 'student'
                   order by v.published_at desc, v.post_id desc limit 3 loop
    students := students || app_private.feed_post_unit('student', candidate.post_id);
  end loop;
  for candidate in select r.post_id from app_private.recorded_system_wins() as r order by r.published_at desc, r.post_id desc loop
    exit when pg_catalog.cardinality(celebrations) >= 3;
    unit := app_private.feed_post_unit('celebration', candidate.post_id);
    continue when unit.post_id is null;
    celebrations := celebrations || unit;
  end loop;
  -- priority: student 1, celebration 1, student 2, celebration 2, student 3, celebration 3
  for step in 1..6 loop
    exit when pg_catalog.cardinality(picked) >= 3;
    if step % 2 = 1 and (step + 1) / 2 <= pg_catalog.cardinality(students) then picked := picked || students[(step + 1) / 2];
    elsif step % 2 = 0 and step / 2 <= pg_catalog.cardinality(celebrations) then picked := picked || celebrations[step / 2]; end if;
  end loop;
  return query
  select u.post_id, u.template_key, u.tier, u.period_label, u.period_id, u.public_author_name, u.published_at, u.heart_count, u.clap_count, u.fire_count,
         u.avatar_key, u.avatar_family, u.avatar_tone, u.avatar_badge, u.character_v2, u.source_kind
  from pg_catalog.unnest(picked) as u
  order by u.published_at desc, u.post_id desc;
end
$$;

create function public.public_feature_state_v3()
returns table (notifications boolean, achievement_notifications boolean, auto_celebrations boolean, celebration_popups boolean,
               home_wins_preview boolean, engagement_metrics boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.feature_enabled('notifications'), app_private.feature_enabled('achievement_notifications'),
         app_private.feature_enabled('auto_celebrations'), app_private.feature_enabled('celebration_popups'),
         app_private.feature_enabled('home_wins_preview'), app_private.feature_enabled('engagement_metrics')
$$;

-- Counts-only preview for staff (no names, no IDs): what the sync would publish or notify right now.
create function public.preview_recognition()
returns table (active_achievements integer, publishable integer, awaiting_consent integer, would_notify integer, public_celebrations integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  return query
  select (select pg_catalog.count(*)::integer from app_private.achievements as a where a.state = 'active'),
         (select pg_catalog.count(*)::integer from app_private.achievements as a where app_private.recognition_publishable(a.id)),
         (select pg_catalog.count(*)::integer from app_private.achievements as a
          where a.state = 'active' and not exists (select 1 from app_private.student_recognition_settings as s where s.account_id = a.account_id and s.auto_celebrate)),
         (select pg_catalog.count(*)::integer from app_private.achievements as a where app_private.recognition_notify_lag(a.id) and a.state = 'active'),
         (select pg_catalog.count(*)::integer from app_private.visible_campus_wins as v where v.source_kind = 'system');
end
$$;

-- ---------------------------------------------------------------------------
-- Engagement (first-party; off until the university approves). Identity is a per-WEEK salted hash of the
-- account, so one student is one weekly visitor however many days they visit, and hashes cannot be linked
-- across weeks. Days and weeks follow the institution's timezone (recognition_config). Retention: 13 weeks.
-- Only signed-in students are counted; signed-out visits are never recorded.
-- ---------------------------------------------------------------------------
create function app_private.institution_local(p_at timestamptz)
returns timestamp language sql stable security definer set search_path = ''
as $$ select p_at at time zone (select c.institution_timezone from app_private.recognition_config as c) $$;

create table app_private.engagement_weeks (
  week_start date primary key,
  salt text not null default pg_catalog.encode(extensions.gen_random_bytes(16), 'hex')
);
create table app_private.engagement_visits (
  week_start date not null references app_private.engagement_weeks (week_start) on delete cascade,
  actor_hash text not null check (actor_hash ~ '^[0-9a-f]{32}$'),
  day date not null,
  event text not null check (event in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open')),
  source text not null default 'all' check (source in ('all', 'student', 'system')),
  primary key (week_start, actor_hash, day, event, source)
);
alter table app_private.engagement_weeks enable row level security;
alter table app_private.engagement_weeks force row level security;
alter table app_private.engagement_visits enable row level security;
alter table app_private.engagement_visits force row level security;
revoke all on table app_private.engagement_weeks, app_private.engagement_visits from public, anon, authenticated, service_role;

create function public.record_engagement(p_event text, p_source text)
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
    or p_event is null or p_event not in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open')
    or coalesce(p_source, 'all') not in ('all', 'student', 'system')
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

-- Metric definitions (all per Monday-based week in the institution's timezone; any count of 1-4 is shown as '<5',
-- medians need at least 5 observations):
--   visitors_week          distinct signed-in students who viewed Campus Wins that week (event, deduplicated across days)
--   student_days           distinct (student, day) Campus Wins views (engagement intensity)
--   home_preview_students / home_to_feed_students / notification_open_students   distinct students per event
--   authors / student_posts   students / posts that VOLUNTARILY submitted a win (source student, any status)
--   repeat_authors_4w      of this week's authors, those who also submitted in an earlier week of the trailing 4 weeks
--   system_posts           automatic celebrations published
--   reactors_ever          HISTORICAL: distinct students whose first-ever reaction on some post happened this week
--   reactors_now           CURRENT STATE: distinct students holding a reaction made or changed this week
--   posts_published / posts_with_reaction   public posts first published this week / of those, with at least one reactor ever
--   median_first_reaction_hours  HISTORICAL: median time from publication to first reaction (posts published this week)
--   moderation_median_hours      median time from submission to decision for student wins decided this week
--   opt_outs               automatic-celebration consent withdrawals this week
create function public.staff_engagement_summary(p_weeks integer default 8)
returns table (
  week date, visitors_week text, student_days text, home_preview_students text, home_to_feed_students text, notification_open_students text,
  authors text, student_posts text, system_posts text, repeat_authors_4w text,
  reactors_ever text, reactors_now text, posts_published text, posts_with_reaction text,
  median_first_reaction_hours numeric, moderation_median_hours numeric, opt_outs text)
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
    select s.owner_account_id, s.status, s.created_at, s.moderated_at,
           pg_catalog.date_trunc('week', s.created_at at time zone zone)::date as created_week
    from app_private.campus_wins_submissions as s
    where s.source_kind = 'student' and s.created_at >= (this_week - 7 * (weeks + 3))::timestamp at time zone zone),
  stats as (
    select wk.start,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as visitors,
      (select pg_catalog.count(distinct (v.actor_hash, v.day)) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as student_days,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'home_preview_view') as home_preview,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'home_to_feed') as home_to_feed,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'notification_open') as notif_open,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s where s.created_week = wk.start) as authors,
      (select pg_catalog.count(*) from submissions as s where s.created_week = wk.start) as student_posts,
      (select pg_catalog.count(*) from app_private.campus_wins_submissions as s
        where s.source_kind = 'system' and s.created_at >= wk.start::timestamp at time zone zone and s.created_at < (wk.start + 7)::timestamp at time zone zone) as system_posts,
      (select pg_catalog.count(distinct s.owner_account_id) from submissions as s
        where s.created_week = wk.start and exists (
          select 1 from submissions as earlier where earlier.owner_account_id = s.owner_account_id
            and earlier.created_week < wk.start and earlier.created_week >= wk.start - 21)) as repeat_authors,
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
        where e.action_key = 'recognition.consent_off' and e.created_at >= wk.start::timestamp at time zone zone and e.created_at < (wk.start + 7)::timestamp at time zone zone) as opt_outs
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
    case when stats.opt_outs between 1 and 4 then '<5' else stats.opt_outs::text end
  from stats order by stats.start desc;
end
$$;

select cron.schedule('academic-arena-engagement-retention', '41 3 * * *',
  $$delete from app_private.engagement_weeks where week_start < (app_private.institution_local(pg_catalog.now())::date - 91)$$);

revoke all on function app_private.institution_local(timestamptz), app_private.feed_post_unit(text, uuid), app_private.recorded_system_wins(uuid) from public, anon, authenticated, service_role;
revoke all on function public.public_campus_wins_v3(text[], text, uuid, timestamptz, uuid, timestamptz, uuid, integer), public.public_campus_win(uuid),
  public.public_campus_wins_latest(), public.public_campus_wins_home(), public.public_feature_state_v3(), public.preview_recognition(),
  public.record_engagement(text, text), public.staff_engagement_summary(integer) from public, anon, authenticated, service_role;
grant execute on function public.public_campus_wins_v3(text[], text, uuid, timestamptz, uuid, timestamptz, uuid, integer), public.public_campus_win(uuid),
  public.public_campus_wins_latest(), public.public_campus_wins_home(), public.public_feature_state_v3() to anon, authenticated;
grant execute on function public.preview_recognition(), public.record_engagement(text, text), public.staff_engagement_summary(integer) to authenticated;
