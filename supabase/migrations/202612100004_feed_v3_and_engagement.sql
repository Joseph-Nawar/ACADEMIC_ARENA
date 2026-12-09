-- Campus Wins V2, slice 1A-4b: source-aware public reads (feed v3, single post, latest, home preview),
-- feature state v3, counts-only preview, and first-party engagement metrics (off until approved).
-- Every read goes through app_private.visible_campus_wins (the single visibility contract).

do $$
begin
  if to_regclass('app_private.visible_campus_wins') is null then
    raise exception using errcode = 'P0001', message = 'feed v3: the visibility slice is not present';
  end if;
end
$$;

-- Item rows: kind 'post' or 'digest'. A period with more than the configured threshold of visible
-- celebrations collapses to one digest in the All feed; the Celebrations filter lists them individually.
create function public.public_campus_wins_v3(
  p_templates text[], p_source text, p_period text, p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 24)
returns table (
  kind text, post_id uuid, template_key text, tier text, period_label text, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb,
  source_kind text, digest_count integer, digest_champions integer, digest_faces jsonb, sort_key uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  threshold integer;
  max_rows integer := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if p_source is null or p_source not in ('all', 'student', 'system') then
    raise exception using errcode = '22023', message = 'invalid source';
  end if;
  select c.feed_digest_threshold into threshold from app_private.recognition_config as c;
  return query
  with eligible as (
    select v.*
    from app_private.visible_campus_wins as v
    where (p_source = 'all' or v.source_kind = p_source)
      and (v.source_kind = 'system' or p_templates is null or v.template_key = any (p_templates))
      and (p_period is null or v.period_label = p_period)
  ),
  period_sizes as (
    select e.period_label, pg_catalog.count(*)::integer as n, pg_catalog.max(e.published_at) as latest
    from eligible as e where e.source_kind = 'system' group by e.period_label
  ),
  items as (
    select 'post'::text as kind, e.post_id, e.template_key, e.tier, e.period_label, e.public_author_name, e.published_at,
           e.heart_count, e.clap_count, e.fire_count, e.owner_account_id, e.source_kind, null::integer as digest_count,
           null::integer as digest_champions, null::uuid as sort_id, e.post_id as key_id
    from eligible as e
    where e.source_kind = 'student'
       or p_source = 'system' or p_period is not null
       or coalesce((select s.n from period_sizes as s where s.period_label = e.period_label), 0) <= threshold
    union all
    select 'digest', null, null, null, s.period_label, null, s.latest, 0, 0, 0, null, 'system', s.n,
           (select pg_catalog.count(*)::integer from eligible as c where c.period_label = s.period_label and c.tier = 'champion'),
           null, pg_catalog.md5('digest:' || s.period_label)::uuid
    from period_sizes as s
    where p_source = 'all' and p_period is null and s.n > threshold
  ),
  paged as (
    select i.* from items as i
    where p_before is null or (i.published_at, i.key_id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by i.published_at desc, i.key_id desc
    limit max_rows
  )
  select paged.kind, paged.post_id, paged.template_key, paged.tier, paged.period_label, paged.public_author_name, paged.published_at,
         paged.heart_count, paged.clap_count, paged.fire_count,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, chosen.character_v2,
         paged.source_kind, paged.digest_count, paged.digest_champions,
         case when paged.kind = 'digest' then (
           select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f)), '[]'::jsonb) from (
             select face.avatar_key, face.avatar_family, face.avatar_tone, face.avatar_badge, face.character_v2
             from app_private.visible_campus_wins as m
             left join lateral app_private.public_character(m.owner_account_id, 'campus_wins') as face on true
             where m.source_kind = 'system' and m.period_label = paged.period_label
             order by app_private.recognition_tier_weight(m.tier) desc, m.published_at desc limit 3) as f) end,
         paged.key_id
  from paged
  left join lateral app_private.public_character(paged.owner_account_id, 'campus_wins') as chosen on paged.kind = 'post' and paged.source_kind = 'student'
  order by paged.published_at desc, paged.key_id desc;
end
$$;

create function public.public_campus_win(p_post_id uuid)
returns table (
  post_id uuid, template_key text, tier text, period_label text, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.post_id, v.template_key, v.tier, v.period_label, v.public_author_name, v.published_at,
         v.heart_count, v.clap_count, v.fire_count,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, chosen.character_v2, v.source_kind
  from app_private.visible_campus_wins as v
  left join lateral app_private.public_character(v.owner_account_id, 'campus_wins') as chosen on v.source_kind = 'student'
  where v.post_id = p_post_id
$$;

create function public.public_campus_wins_latest()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select pg_catalog.max(v.published_at) from app_private.visible_campus_wins as v $$;

-- Home preview: at most three slots, drawn from the same visible set (no digests; fresh celebrations first, then recent wins).
create function public.public_campus_wins_home()
returns table (post_id uuid, template_key text, tier text, period_label text, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb, source_kind text)
language sql
stable
security definer
set search_path = ''
as $$
  with ranked as (
    select v.*, pg_catalog.row_number() over (partition by v.source_kind order by v.published_at desc, v.post_id desc) as rn
    from app_private.visible_campus_wins as v where app_private.feature_enabled('home_wins_preview'))
  select r.post_id, r.template_key, r.tier, r.period_label, r.public_author_name, r.published_at,
         r.heart_count, r.clap_count, r.fire_count,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, chosen.character_v2, r.source_kind
  from ranked as r
  left join lateral app_private.public_character(r.owner_account_id, 'campus_wins') as chosen on r.source_kind = 'student'
  where (r.source_kind = 'student' and r.rn <= 2) or (r.source_kind = 'system' and r.rn <= 1)
  order by r.published_at desc, r.post_id desc
  limit 3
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
-- Engagement (first-party; disabled until approved). Daily uniques use a per-day random salt that is
-- never stored with identities, so a stored hash cannot be reversed or linked across days.
-- ---------------------------------------------------------------------------
create table app_private.engagement_days (
  day date primary key,
  salt text not null default pg_catalog.encode(extensions.gen_random_bytes(16), 'hex')
);
create table app_private.engagement_visitors (
  day date not null references app_private.engagement_days (day) on delete cascade,
  actor_hash text not null,
  event text not null check (event in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open')),
  source text not null default 'all' check (source in ('all', 'student', 'system')),
  primary key (day, actor_hash, event, source)
);
alter table app_private.engagement_days enable row level security;
alter table app_private.engagement_days force row level security;
alter table app_private.engagement_visitors enable row level security;
alter table app_private.engagement_visitors force row level security;
revoke all on table app_private.engagement_days, app_private.engagement_visitors from public, anon, authenticated, service_role;

create function public.record_engagement(p_event text, p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  today date := (pg_catalog.clock_timestamp() at time zone 'UTC')::date;
  day_salt text;
begin
  if not app_private.feature_enabled('engagement_metrics')
    or p_event is null or p_event not in ('wins_view', 'home_preview_view', 'home_to_feed', 'notification_open')
    or coalesce(p_source, 'all') not in ('all', 'student', 'system')
    or not app_private.has_permission('campus_wins.react') then
    return;
  end if;
  me := app_private.current_account_id();
  insert into app_private.engagement_days (day) values (today) on conflict do nothing;
  select d.salt into day_salt from app_private.engagement_days as d where d.day = today;
  insert into app_private.engagement_visitors (day, actor_hash, event, source)
  values (today, pg_catalog.md5(day_salt || me::text), p_event, coalesce(p_source, 'all')) on conflict do nothing;
end
$$;

create function public.staff_engagement_summary(p_weeks integer default 8)
returns table (week date, visitors text, reactors text, authors text, repeat_authors text,
               student_posts integer, system_posts integer, reacted text, median_first_reaction_hours numeric, moderation_median_hours numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  weeks integer := least(greatest(coalesce(p_weeks, 8), 1), 12);
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  return query
  with wk as (
    select (pg_catalog.date_trunc('week', pg_catalog.clock_timestamp()) - pg_catalog.make_interval(weeks => g))::date as start
    from pg_catalog.generate_series(0, weeks - 1) as g),
  stats as (
    select wk.start,
      (select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visitors as v
        where v.event = 'wins_view' and v.day >= wk.start and v.day < wk.start + 7) as visitors,
      (select pg_catalog.count(distinct r.owner_account_id) from app_private.campus_wins_reactions as r
        where r.created_at >= wk.start and r.created_at < wk.start + 7) as reactors,
      (select pg_catalog.count(distinct s.owner_account_id) from app_private.campus_wins_submissions as s
        where s.source_kind = 'student' and s.created_at >= wk.start and s.created_at < wk.start + 7) as authors,
      (select pg_catalog.count(*) from (
         select s.owner_account_id from app_private.campus_wins_submissions as s
         where s.source_kind = 'student' and s.created_at >= wk.start and s.created_at < wk.start + 7
         group by s.owner_account_id having pg_catalog.count(*) >= 2) as rep) as repeat_authors,
      (select pg_catalog.count(*)::integer from app_private.campus_wins_submissions as s
        where s.source_kind = 'student' and s.created_at >= wk.start and s.created_at < wk.start + 7) as student_posts,
      (select pg_catalog.count(*)::integer from app_private.campus_wins_submissions as s
        where s.source_kind = 'system' and s.created_at >= wk.start and s.created_at < wk.start + 7) as system_posts,
      (select pg_catalog.count(distinct r.post_id) from app_private.campus_wins_reactions as r
        where r.created_at >= wk.start and r.created_at < wk.start + 7) as reacted,
      (select pg_catalog.percentile_cont(0.5) within group (order by extract(epoch from (fr.first_at - fr.published_at)) / 3600.0)
        from (select pub.post_id, pub.published_at, pg_catalog.min(r.created_at) as first_at
              from public.campus_wins_public as pub join app_private.campus_wins_reactions as r on r.post_id = pub.post_id
              where pub.published_at >= wk.start and pub.published_at < wk.start + 7 group by pub.post_id, pub.published_at) as fr) as first_hours,
      (select pg_catalog.percentile_cont(0.5) within group (order by extract(epoch from (s.moderated_at - s.created_at)) / 3600.0)
        from app_private.campus_wins_submissions as s
        where s.source_kind = 'student' and s.moderated_at >= wk.start and s.moderated_at < wk.start + 7) as mod_hours
    from wk)
  select stats.start,
    case when stats.visitors < 5 then '<5' else stats.visitors::text end,
    case when stats.reactors < 5 then '<5' else stats.reactors::text end,
    case when stats.authors < 5 then '<5' else stats.authors::text end,
    case when stats.repeat_authors < 5 then '<5' else stats.repeat_authors::text end,
    stats.student_posts, stats.system_posts,
    case when stats.reacted < 5 then '<5' else stats.reacted::text end,
    pg_catalog.round(stats.first_hours::numeric, 1), pg_catalog.round(stats.mod_hours::numeric, 1)
  from stats order by stats.start desc;
end
$$;

select cron.schedule('academic-arena-engagement-retention', '41 3 * * *',
  $$delete from app_private.engagement_days where day < (pg_catalog.now() at time zone 'UTC')::date - 100$$);

revoke all on function public.public_campus_wins_v3(text[], text, text, timestamptz, uuid, integer), public.public_campus_win(uuid),
  public.public_campus_wins_latest(), public.public_campus_wins_home(), public.public_feature_state_v3(), public.preview_recognition(),
  public.record_engagement(text, text), public.staff_engagement_summary(integer) from public, anon, authenticated, service_role;
grant execute on function public.public_campus_wins_v3(text[], text, text, timestamptz, uuid, integer), public.public_campus_win(uuid),
  public.public_campus_wins_latest(), public.public_campus_wins_home(), public.public_feature_state_v3() to anon, authenticated;
grant execute on function public.preview_recognition(), public.record_engagement(text, text), public.staff_engagement_summary(integer) to authenticated;
