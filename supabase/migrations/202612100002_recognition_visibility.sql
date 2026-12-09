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

-- Publication decision (used by the sync before it creates or restores a post).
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
    left join app_private.celebration_allowances as allowance
      on allowance.account_id = achievement.account_id and allowance.achievement_id = achievement.id
    where achievement.id = p_achievement_id
      and achievement.state = 'active'
      and app_private.feature_enabled('auto_celebrations')
      and app_private.recognition_tier_weight(achievement.effective_tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
      and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff
      and (allowance.achievement_id is not null
           or (achievement.first_earned_at >= settings.consented_at
               and period.created_at >= coalesce((select flag.enabled_at from app_private.feature_flags as flag where flag.flag_key = 'auto_celebrations'), 'infinity'::timestamptz)))
      and app_private.is_active_student(achievement.account_id)
      and exists (select 1 from app_private.cosmetic_entitlements as entitlement
                  where entitlement.account_id = achievement.account_id and entitlement.period_id = achievement.period_id
                    and entitlement.collection_key = achievement.effective_tier and entitlement.revoked_at is null)
  )
$$;

-- The one visibility contract. Student posts exactly as before; celebrations only while every
-- condition holds RIGHT NOW (flag, consent, status, achievement, live entitlement, not historical).
create view app_private.visible_campus_wins as
select post.post_id, submission.owner_account_id, 'student'::text as source_kind, post.template_key,
       null::text as tier, null::text as period_label, post.public_author_name, post.published_at,
       post.heart_count, post.clap_count, post.fire_count, null::uuid as achievement_id
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'student'
join app_private.accounts as account on account.id = submission.owner_account_id and account.status = 'active'
union all
select post.post_id, submission.owner_account_id, 'system'::text, 'rank_' || shown.tier, shown.tier, submission.period_label,
       account.public_display_name, post.published_at, post.heart_count, post.clap_count, post.fire_count, achievement.id
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'system'
join app_private.achievements as achievement on achievement.id = submission.source_achievement_id and achievement.state = 'active'
join app_private.accounts as account
  on account.id = submission.owner_account_id and account.status = 'active' and account.public_display_name is not null
join app_private.student_recognition_settings as settings on settings.account_id = account.id and settings.auto_celebrate
cross join app_private.recognition_config as config
cross join lateral (
  select case when app_private.recognition_tier_weight(achievement.effective_tier) < app_private.recognition_tier_weight(submission.achievement_tier)
              then achievement.effective_tier else submission.achievement_tier end as tier) as shown
where (select app_private.feature_enabled('auto_celebrations'))
  and app_private.recognition_tier_weight(shown.tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
  and exists (select 1 from app_private.reward_periods as period
              where period.id = achievement.period_id and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff)
  and (achievement.first_earned_at >= settings.consented_at
       or exists (select 1 from app_private.celebration_allowances as allowance
                  where allowance.account_id = account.id and allowance.achievement_id = achievement.id))
  and exists (select 1 from app_private.account_role_grants as role_grant where role_grant.account_id = account.id and role_grant.role_name = 'student')
  and exists (select 1 from app_private.cosmetic_entitlements as entitlement
              where entitlement.account_id = account.id and entitlement.period_id = achievement.period_id
                and entitlement.collection_key = shown.tier and entitlement.revoked_at is null);
revoke all on app_private.visible_campus_wins from public, anon, authenticated, service_role;

create function app_private.recognition_visible(p_post_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from app_private.visible_campus_wins as visible where visible.post_id = p_post_id) $$;

-- ---------------------------------------------------------------------------
-- Student recognition settings (audited). Hidden unless auto_celebrations is effectively on.
-- ---------------------------------------------------------------------------
create function app_private.recognition_earlier_ids(p_account_id uuid)
returns table (achievement_id uuid)
language sql stable security definer set search_path = ''
as $$
  select achievement.id
  from app_private.achievements as achievement
  join app_private.reward_periods as period on period.id = achievement.period_id
  join app_private.student_recognition_settings as settings on settings.account_id = achievement.account_id and settings.auto_celebrate
  cross join app_private.recognition_config as config
  where achievement.account_id = p_account_id and achievement.state = 'active'
    and app_private.recognition_tier_weight(achievement.effective_tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
    and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff
    and achievement.first_earned_at < settings.consented_at
    and not exists (select 1 from app_private.celebration_allowances as allowance
                    where allowance.account_id = achievement.account_id and allowance.achievement_id = achievement.id)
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
  if not app_private.feature_enabled('auto_celebrations') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  return query select coalesce((select s.auto_celebrate from app_private.student_recognition_settings as s where s.account_id = me), false),
                      (select pg_catalog.count(*)::integer from app_private.recognition_earlier_ids(me));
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
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_auto_celebrate is null then
    raise exception using errcode = '22023', message = 'invalid setting';
  end if;
  if not app_private.feature_enabled('auto_celebrations') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  select s.auto_celebrate into was from app_private.student_recognition_settings as s where s.account_id = me for update;
  if not found then
    was := false;
  end if;
  if p_auto_celebrate is distinct from was then
    insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at, updated_at)
    values (me, p_auto_celebrate, case when p_auto_celebrate then pg_catalog.clock_timestamp() end, pg_catalog.clock_timestamp())
    on conflict (account_id) do update
      set auto_celebrate = excluded.auto_celebrate,
          consented_at = case when excluded.auto_celebrate then pg_catalog.clock_timestamp() else app_private.student_recognition_settings.consented_at end,
          updated_at = pg_catalog.clock_timestamp();
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, case when p_auto_celebrate then 'recognition.consent_on' else 'recognition.consent_off' end, 'student');
  end if;
  return query select s.auto_celebrate, (select pg_catalog.count(*)::integer from app_private.recognition_earlier_ids(me))
               from app_private.student_recognition_settings as s where s.account_id = me;
end
$$;

-- Explicit, audited restore of earlier celebrations (never automatic). Only valid, non-historical ones.
create function public.restore_my_earlier_celebrations()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid;
  restored integer;
  restored_id uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('auto_celebrations') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  if not coalesce((select s.auto_celebrate from app_private.student_recognition_settings as s where s.account_id = me), false) then
    raise exception using errcode = 'AAN01', message = 'automatic celebrations are off';
  end if;
  with inserted as (
    insert into app_private.celebration_allowances (account_id, achievement_id, reason)
    select me, earlier.achievement_id, 'restore' from app_private.recognition_earlier_ids(me) as earlier
    on conflict do nothing returning achievement_id)
  select pg_catalog.count(*) into restored from inserted;
  if restored > 0 then
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, 'recognition.restored', 'student');
    -- Publish right away; the scheduled sync would also catch them.
    for restored_id in select a.achievement_id from app_private.celebration_allowances as a
                       where a.account_id = me and a.reason = 'restore' and app_private.recognition_publish_lag(a.achievement_id) loop
      perform app_private.recognition_publish_apply(restored_id);
    end loop;
  end if;
  return restored;
end
$$;

-- The student's own recognition history (private view of their achievements and what is public).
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
    select coalesce(visible.tier, achievement.effective_tier, achievement.entitled_tier) as tier, period.label as period,
      case
        when achievement.state = 'revoked' then 'withdrawn'
        when achievement.state <> 'active' then null
        when visible.post_id is not null then 'public'
        when not (config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff) then null
        when app_private.recognition_tier_weight(achievement.effective_tier) < app_private.recognition_tier_weight(config.auto_min_tier) then 'private'
        when not coalesce(settings.auto_celebrate, false) then 'awaiting_consent'
        when allowance.achievement_id is not null or achievement.first_earned_at >= settings.consented_at then 'private'
        else 'earlier' end as state,
      visible.post_id, achievement.first_earned_at as earned_at
    from app_private.achievements as achievement
    join app_private.reward_periods as period on period.id = achievement.period_id
    cross join app_private.recognition_config as config
    left join app_private.student_recognition_settings as settings on settings.account_id = achievement.account_id
    left join app_private.celebration_allowances as allowance on allowance.account_id = achievement.account_id and allowance.achievement_id = achievement.id
    left join lateral (
      select v.post_id, v.tier from app_private.visible_campus_wins as v where v.achievement_id = achievement.id limit 1) as visible on true
    where achievement.account_id = me
  ) as listed
  where listed.state is not null
  order by listed.earned_at desc
  limit 50;
end
$$;

revoke all on function app_private.is_active_student(uuid), app_private.recognition_period_is_new(uuid), app_private.recognition_publishable(uuid),
  app_private.recognition_visible(uuid), app_private.recognition_earlier_ids(uuid) from public, anon, authenticated, service_role;
revoke all on function public.my_recognition_settings(), public.save_my_recognition_settings(boolean),
  public.restore_my_earlier_celebrations(), public.my_recognition() from public, anon, service_role;
grant execute on function public.my_recognition_settings(), public.save_my_recognition_settings(boolean),
  public.restore_my_earlier_celebrations(), public.my_recognition() to authenticated;
