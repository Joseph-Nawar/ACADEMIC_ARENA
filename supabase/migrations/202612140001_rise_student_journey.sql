-- Arena: Rise, student journey: the tier thresholds the Arena Pass draws and a
-- "what changed" note for My Arena. Additive only.
--
-- The note is stored only when the student's own XP or tier differs from the
-- one last shown. No visit, sign-in or time on page is recorded and nothing is
-- awarded for looking.

create table app_private.rise_student_marks (
  account_id uuid not null references app_private.accounts (id) on delete cascade,
  season_id uuid not null references app_private.rise_seasons (id) on delete cascade,
  xp integer not null check (xp >= 0),
  tier smallint not null check (tier between 0 and 10),
  previous_xp integer,
  previous_tier smallint,
  changed_at timestamptz,
  primary key (account_id, season_id)
);
alter table app_private.rise_student_marks enable row level security;
alter table app_private.rise_student_marks force row level security;
revoke all on table app_private.rise_student_marks from public, anon, authenticated, service_role;

create function public.rise_journey()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid := app_private.rise_current_student();
  season app_private.rise_seasons%rowtype;
  progress app_private.rise_season_progress%rowtype;
  mark app_private.rise_student_marks%rowtype;
  thresholds jsonb;
begin
  -- The same season my_rise() describes.
  select item.* into season from app_private.rise_seasons as item
  join app_private.rise_participants as participant on participant.season_id = item.id and participant.account_id = owner_account_id
  where item.status in ('open', 'closed')
  order by (item.status = 'open') desc, item.opened_at desc limit 1;
  if season.id is not null then
    select * into progress from app_private.rise_season_progress
    where season_id = season.id and account_id = owner_account_id;
  end if;
  if progress.account_id is null then
    return pg_catalog.jsonb_build_object('thresholds', '[]'::jsonb, 'change', null);
  end if;

  select pg_catalog.jsonb_agg(app_private.rise_ceil_div(progress.target::bigint * step.value::integer, 100) order by step.position)
  into thresholds
  from app_private.rise_policies as policy
  cross join lateral pg_catalog.jsonb_array_elements_text(policy.body -> 'season' -> 'tierPercents') with ordinality as step(value, position)
  where policy.policy_id = season.policy_id and policy.version = season.policy_version;

  insert into app_private.rise_student_marks (account_id, season_id, xp, tier)
  values (owner_account_id, season.id, progress.xp, progress.tiers_reached)
  on conflict (account_id, season_id) do update
    set previous_xp = rise_student_marks.xp, previous_tier = rise_student_marks.tier,
        xp = excluded.xp, tier = excluded.tier, changed_at = pg_catalog.clock_timestamp()
    where rise_student_marks.xp <> excluded.xp or rise_student_marks.tier <> excluded.tier;
  select * into mark from app_private.rise_student_marks where account_id = owner_account_id and season_id = season.id;

  return pg_catalog.jsonb_build_object(
    'thresholds', coalesce(thresholds, '[]'::jsonb),
    'change', case when mark.changed_at > pg_catalog.clock_timestamp() - interval '7 days' then pg_catalog.jsonb_build_object(
      'previousXp', mark.previous_xp, 'previousTier', mark.previous_tier, 'changedAt', mark.changed_at) end);
end
$$;

revoke all on function public.rise_journey() from public, anon, service_role;
grant execute on function public.rise_journey() to authenticated;
