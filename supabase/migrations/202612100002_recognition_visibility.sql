-- Campus Wins V2, slice 1A-4a: recognition consent and the single visibility contract.
-- Automatic celebrations are opt-in (auto_celebrate, off by default), separate from the
-- character-visibility consent. EVERY read surface goes through app_private.visible_campus_wins,
-- which re-checks consent, account status, achievement validity, the live entitlement and the
-- historical rule at read time, so a revoked or withdrawn celebration vanishes immediately.

do $$
begin
  if to_regclass('app_private.achievements') is null then
    raise exception using errcode = 'P0001', message = 'recognition visibility: the recognition core is not present';
  end if;
end
$$;

create table app_private.student_recognition_settings (
  account_id uuid primary key references app_private.accounts (id) on delete cascade,
  auto_celebrate boolean not null default false,
  consented_at timestamptz,
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (not auto_celebrate or consented_at is not null)
);
-- Per-achievement allowance: an accepted invitation, or an explicit "restore my earlier celebrations".
create table app_private.celebration_allowances (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  achievement_id uuid not null references app_private.achievements (id) on delete cascade,
  reason text not null check (reason in ('invitation', 'restore')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (account_id, achievement_id)
);
alter table app_private.student_recognition_settings enable row level security;
alter table app_private.student_recognition_settings force row level security;
alter table app_private.celebration_allowances enable row level security;
alter table app_private.celebration_allowances force row level security;
revoke all on table app_private.student_recognition_settings, app_private.celebration_allowances from public, anon, authenticated, service_role;

create function app_private.is_active_student(p_account_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from app_private.accounts as account
  join app_private.account_role_grants as role_grant on role_grant.account_id = account.id and role_grant.role_name = 'student'
  where account.id = p_account_id and account.status = 'active') $$;

-- Historical = the period existed before the (forward-only) cutoff, or no cutoff is set.
create function app_private.recognition_period_is_new(p_period_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from app_private.reward_periods as period cross join app_private.recognition_config as config
  where period.id = p_period_id and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff) $$;

-- Allowances are bound to the consent period they were granted in: turning automatic celebrations off and
-- on again starts a new period (consented_at moves forward), so an earlier invitation acceptance or restore
-- never silently re-publishes (owner decision D2). The rows are kept as evidence.
create function app_private.recognition_has_allowance(p_account_id uuid, p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from app_private.celebration_allowances as allowance
  join app_private.student_recognition_settings as settings on settings.account_id = allowance.account_id
  where allowance.account_id = p_account_id and allowance.achievement_id = p_achievement_id
    and settings.auto_celebrate and allowance.created_at >= settings.consented_at) $$;

-- Publication decision (the sync, invitation acceptance and restore all use it). It mirrors
-- app_private.visible_campus_wins, which is the read-time contract; a pgTAP test pins them together.
create function app_private.recognition_publishable(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from app_private.achievements as achievement
    join app_private.reward_periods as period on period.id = achievement.period_id
    join app_private.accounts as account on account.id = achievement.account_id
      and account.status = 'active' and account.public_display_name is not null
    join app_private.student_recognition_settings as settings on settings.account_id = achievement.account_id and settings.auto_celebrate
    cross join app_private.recognition_config as config
    cross join lateral (select app_private.authoritative_tier(achievement.account_id, achievement.period_id) as tier) as authority
    where achievement.id = p_achievement_id
      and authority.tier is not null
      and app_private.feature_enabled('auto_celebrations')
      and app_private.recognition_tier_weight(authority.tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
      and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff
      and (app_private.recognition_has_allowance(achievement.account_id, achievement.id)
           or (achievement.first_earned_at >= settings.consented_at
               and period.created_at >= coalesce(config.celebrations_enabled_since, (select flag.enabled_at from app_private.feature_flags as flag where flag.flag_key = 'auto_celebrations'), 'infinity'::timestamptz)))
      and app_private.is_active_student(achievement.account_id)
  )
$$;

-- The one visibility contract. Student posts exactly as before. A celebration is visible only while every
-- condition holds RIGHT NOW, including the tier the committed entitlement and the latest processed
-- publication evidence support (never higher than the post was published at, never higher than the evidence).
create view app_private.visible_campus_wins as
select post.post_id, submission.owner_account_id, 'student'::text as source_kind, post.template_key,
       null::text as tier, null::text as period_label, null::uuid as period_id, post.public_author_name, post.published_at,
       post.heart_count, post.clap_count, post.fire_count, null::uuid as achievement_id
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'student'
join app_private.accounts as account on account.id = submission.owner_account_id and account.status = 'active'
union all
select post.post_id, submission.owner_account_id, 'system'::text, 'rank_' || shown.tier, shown.tier, submission.period_label,
       achievement.period_id, account.public_display_name, post.published_at, post.heart_count, post.clap_count, post.fire_count, achievement.id
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'system'
join app_private.achievements as achievement on achievement.id = submission.source_achievement_id
join app_private.accounts as account
  on account.id = submission.owner_account_id and account.status = 'active' and account.public_display_name is not null
join app_private.student_recognition_settings as settings on settings.account_id = account.id and settings.auto_celebrate
cross join app_private.recognition_config as config
cross join lateral (select app_private.authoritative_tier(achievement.account_id, achievement.period_id) as tier) as authority
cross join lateral (
  select case when authority.tier is null then null
              when app_private.recognition_tier_weight(authority.tier) < app_private.recognition_tier_weight(submission.achievement_tier)
              then authority.tier else submission.achievement_tier end as tier) as shown
where shown.tier is not null
  and (select app_private.feature_enabled('auto_celebrations'))
  and app_private.recognition_tier_weight(shown.tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
  and exists (select 1 from app_private.reward_periods as period
              where period.id = achievement.period_id and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff)
  and (achievement.first_earned_at >= settings.consented_at
       or app_private.recognition_has_allowance(account.id, achievement.id))
  and exists (select 1 from app_private.account_role_grants as role_grant where role_grant.account_id = account.id and role_grant.role_name = 'student');
revoke all on app_private.visible_campus_wins from public, anon, authenticated, service_role;

-- Newest publication time among posts that are visible RIGHT NOW (candidates newest first, validated one by one).
create function app_private.latest_visible_win_at()
returns timestamptz language plpgsql stable security definer set search_path = ''
as $$
declare
  candidate record;
begin
  for candidate in select post.post_id, post.published_at from public.campus_wins_public as post order by post.published_at desc, post.post_id desc limit 200 loop
    if exists (select 1 from app_private.visible_campus_wins as v where v.post_id = candidate.post_id) then
      return candidate.published_at;
    end if;
  end loop;
  return null;
end
$$;

create function app_private.recognition_visible(p_post_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from app_private.visible_campus_wins as visible where visible.post_id = p_post_id) $$;

-- ---------------------------------------------------------------------------
-- Student recognition settings. Withdrawal is ALWAYS available (even with the feature off); turning on,
-- restoring and accepting need the flag.
-- ---------------------------------------------------------------------------
-- Eligible-but-earlier achievements the student may explicitly restore (never automatic).
create function app_private.recognition_earlier_ids(p_account_id uuid)
returns table (achievement_id uuid)
language sql stable security definer set search_path = ''
as $$
  select achievement.id
  from app_private.recognition_desired(p_account_id) as desired
  join app_private.achievements as achievement on achievement.account_id = desired.account_id and achievement.period_id = desired.period_id
  join app_private.reward_periods as period on period.id = achievement.period_id
  join app_private.student_recognition_settings as settings on settings.account_id = achievement.account_id and settings.auto_celebrate
  cross join app_private.recognition_config as config
  where desired.state = 'active'
    and app_private.recognition_tier_weight(desired.effective_tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
    and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff
    and achievement.first_earned_at < settings.consented_at
    and not app_private.recognition_has_allowance(achievement.account_id, achievement.id)
$$;

create function public.my_recognition_settings()
returns table (auto_celebrate boolean, can_restore integer)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  return query select coalesce((select s.auto_celebrate from app_private.student_recognition_settings as s where s.account_id = me), false),
                      case when app_private.feature_enabled('auto_celebrations')
                           then (select pg_catalog.count(*)::integer from app_private.recognition_earlier_ids(me)) else 0 end;
end
$$;

create function public.save_my_recognition_settings(p_auto_celebrate boolean)
returns table (auto_celebrate boolean, can_restore integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
  was boolean;
  ts timestamptz;
  lagging uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_auto_celebrate is null then
    raise exception using errcode = '22023', message = 'invalid setting';
  end if;
  -- Turning ON needs the feature; turning OFF (withdrawal) never does.
  if p_auto_celebrate and not app_private.feature_enabled('auto_celebrations') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  select s.auto_celebrate into was from app_private.student_recognition_settings as s where s.account_id = me for update;
  was := coalesce(was, false);
  if p_auto_celebrate is distinct from was then
    ts := pg_catalog.clock_timestamp();
    insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at, updated_at)
    values (me, p_auto_celebrate, case when p_auto_celebrate then ts end, ts)
    on conflict (account_id) do update
      set auto_celebrate = excluded.auto_celebrate,
          -- A new consent period begins every time automatic celebrations are turned on.
          consented_at = case when excluded.auto_celebrate then ts else app_private.student_recognition_settings.consented_at end,
          updated_at = ts;
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, case when p_auto_celebrate then 'recognition.consent_on' else 'recognition.consent_off' end, 'student');
    if not p_auto_celebrate then
      -- Withdraw at once (reads already hide them); reactions are kept.
      for lagging in select a.id from app_private.achievements as a where a.account_id = me
                     and exists (select 1 from app_private.campus_wins_submissions as s where s.source_achievement_id = a.id and s.status = 'approved') loop
        perform app_private.recognition_publish_apply(lagging);
      end loop;
    end if;
  end if;
  return query select s.auto_celebrate,
                      case when app_private.feature_enabled('auto_celebrations') then (select pg_catalog.count(*)::integer from app_private.recognition_earlier_ids(me)) else 0 end
               from app_private.student_recognition_settings as s where s.account_id = me;
end
$$;

-- Explicit, audited restore of earlier celebrations (never automatic): only still-valid, non-historical ones.
create function public.restore_my_earlier_celebrations()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid;
  restored integer;
  restored_id uuid;
  ts timestamptz;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('auto_celebrations') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  if not coalesce((select s.auto_celebrate from app_private.student_recognition_settings as s where s.account_id = me), false) then
    raise exception using errcode = 'AAN01', message = 'automatic celebrations are off';
  end if;
  ts := pg_catalog.clock_timestamp();
  with earlier as (select e.achievement_id from app_private.recognition_earlier_ids(me) as e),
       inserted as (
    insert into app_private.celebration_allowances (account_id, achievement_id, reason, created_at)
    select me, earlier.achievement_id, 'restore', ts from earlier
    on conflict (account_id, achievement_id) do update set reason = 'restore', created_at = excluded.created_at
    returning achievement_id)
  select pg_catalog.count(*) into restored from inserted;
  if restored > 0 then
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, 'recognition.restored', 'student');
    for restored_id in select a.achievement_id from app_private.celebration_allowances as a
                       where a.account_id = me and a.created_at = ts and app_private.recognition_publish_lag(a.achievement_id) loop
      perform app_private.recognition_publish_apply(restored_id);
    end loop;
  end if;
  return restored;
end
$$;

-- The student's own recognition history. Status comes from the authoritative evidence, not the recorded row:
-- a result that is no longer supported is shown as the neutral "withdrawn" correction state with no tier.
create function public.my_recognition()
returns table (tier text, period text, state text, post_id uuid, earned_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('recognition_intake') then
    return;
  end if;
  me := app_private.current_account_id();
  return query
  select listed.tier, listed.period, listed.state, listed.post_id, listed.earned_at
  from (
    select case when desired.state = 'active' then desired.effective_tier end as tier, period.label as period,
      case
        when desired.state <> 'active' then 'withdrawn'
        when visible.post_id is not null then 'public'
        when not (config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff) then null
        when app_private.recognition_tier_weight(desired.effective_tier) < app_private.recognition_tier_weight(config.auto_min_tier) then 'private'
        when not coalesce(settings.auto_celebrate, false) then 'awaiting_consent'
        when achievement.first_earned_at >= settings.consented_at or app_private.recognition_has_allowance(me, achievement.id) then 'private'
        else 'earlier' end as state,
      visible.post_id, achievement.first_earned_at as earned_at
    from app_private.recognition_desired(me) as desired
    join app_private.achievements as achievement on achievement.account_id = desired.account_id and achievement.period_id = desired.period_id
    join app_private.reward_periods as period on period.id = achievement.period_id
    cross join app_private.recognition_config as config
    left join app_private.student_recognition_settings as settings on settings.account_id = achievement.account_id
    left join lateral (
      select v.post_id from app_private.visible_campus_wins as v where v.achievement_id = achievement.id limit 1) as visible on true
  ) as listed
  where listed.state is not null
  order by listed.earned_at desc
  limit 50;
end
$$;

revoke all on function app_private.is_active_student(uuid), app_private.recognition_period_is_new(uuid), app_private.recognition_publishable(uuid),
  app_private.recognition_visible(uuid), app_private.latest_visible_win_at(), app_private.recognition_earlier_ids(uuid), app_private.recognition_has_allowance(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.my_recognition_settings(), public.save_my_recognition_settings(boolean),
  public.restore_my_earlier_celebrations(), public.my_recognition() from public, anon, service_role;
grant execute on function public.my_recognition_settings(), public.save_my_recognition_settings(boolean),
  public.restore_my_earlier_celebrations(), public.my_recognition() to authenticated;
