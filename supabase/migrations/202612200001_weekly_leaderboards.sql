-- Weekly leaderboard history, additive.
--
-- Reuses the versioned level-only snapshots. New here:
--   * a snapshot may belong to a week (academic year + week number);
--   * app_private.leaderboard_entries keeps the complete private ranking of a
--     week (every student, not just the public top ten), keyed by the existing
--     persistent account. Scores live only here: no API role can read them;
--   * app_private.leaderboard_weeks says which snapshot is live for each week,
--     so earlier weeks stay readable after a newer one is published.
-- is_current keeps its meaning: the one default (newest) public board. Looks are
-- never stored per week: every read resolves them from the student's account.
-- No existing row of a published ranking, account or character is changed.

create function app_private.week_from_label(p_label text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case when p_label ~* '^week[ _.-]*0*[1-9][0-9]?$'
    then pg_catalog.substring(p_label, '([1-9][0-9]?)$')::smallint end
$$;
revoke all on function app_private.week_from_label(text) from public, anon, authenticated, service_role;

alter table public.published_leaderboard_snapshots
  add column week_number smallint check (week_number between 1 and 99),
  add column ranking_basis text check (ranking_basis in ('quizzes_then_scores', 'weight_then_grades'));

create table app_private.leaderboard_entries (
  snapshot_id uuid not null references public.published_leaderboard_snapshots(id) on delete cascade,
  account_id uuid not null references app_private.accounts(id) on delete cascade,
  level smallint not null check (level in (4, 5, 6)),
  position smallint not null check (position between 1 and 2000),
  -- The quiz-related ranking weight and the total score, exactly as supplied.
  weight_score numeric not null check (weight_score between -100000 and 100000),
  total_score numeric not null check (total_score between -100000 and 100000),
  original_rank integer not null check (original_rank between 1 and 10000),
  primary key (snapshot_id, account_id),
  unique (snapshot_id, level, position)
);
create index leaderboard_entries_account_idx on app_private.leaderboard_entries (account_id);
alter table app_private.leaderboard_entries enable row level security;
alter table app_private.leaderboard_entries force row level security;
revoke all on table app_private.leaderboard_entries from public, anon, authenticated, service_role;

create table app_private.leaderboard_weeks (
  academic_year text not null check (academic_year ~ '^20[0-9]{2}-[0-9]{2}$'),
  week_number smallint not null check (week_number between 1 and 99),
  snapshot_id uuid not null unique references public.published_leaderboard_snapshots(id) on delete restrict,
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (academic_year, week_number)
);
alter table app_private.leaderboard_weeks enable row level security;
alter table app_private.leaderboard_weeks force row level security;
revoke all on table app_private.leaderboard_weeks from public, anon, authenticated, service_role;

-- The ranking already live becomes that week's board; nothing else is touched.
-- In a DO block because this is a backfill, not seed data: a freshly migrated
-- project has no snapshots, so leaderboard_weeks stays empty there and must be
-- part of encrypted exports (excluding it would lose the weekly history).
do $$
begin
update public.published_leaderboard_snapshots as snapshot
set week_number = app_private.week_from_label(snapshot.release_label)
where snapshot.board_format = 'level_only' and app_private.week_from_label(snapshot.release_label) is not null;
insert into app_private.leaderboard_weeks (academic_year, week_number, snapshot_id)
select snapshot.academic_year, snapshot.week_number, snapshot.id
from public.published_leaderboard_snapshots as snapshot
where snapshot.is_current and snapshot.revoked_at is null and snapshot.week_number is not null;
end
$$;

-- ---------------------------------------------------------------------------
-- Staff upload: same checks, signature and grants as 202612100005. Two changes:
-- the week is derived from the release label, and a snapshot that is live for
-- a week is never pruned.
create or replace function public.create_level_leaderboard_draft(
  p_academic_year text,
  p_release_label text,
  p_rows jsonb
)
returns table (draft_id uuid, version_number bigint, row_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  new_id uuid;
  new_version bigint;
  inserted_rows integer;
begin
  if not app_private.has_permission('leaderboards.publish') then
    raise exception using errcode = '42501', message = 'authorized AAL2 publisher required';
  end if;
  actor_account_id := app_private.current_account_id();
  if p_academic_year is null or p_academic_year !~ '^20[0-9]{2}-[0-9]{2}$' then
    raise exception using errcode = '22023', message = 'invalid academic year';
  end if;
  if p_release_label is null or p_release_label !~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$' then
    raise exception using errcode = '22023', message = 'invalid release label';
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) <> 30 then
    raise exception using errcode = '22023', message = 'exactly 30 ranking rows are required';
  end if;

  perform app_private.lock_leaderboard_publication();

  -- One unpublished draft at a time (either format); keep the 20 newest published.
  delete from public.published_leaderboard_snapshots as snapshot
  where snapshot.first_published_at is null;
  delete from public.published_leaderboard_snapshots as snapshot
  where snapshot.first_published_at is not null and not snapshot.is_current
    and snapshot.id not in (
      select recent.id from public.published_leaderboard_snapshots as recent
      where recent.first_published_at is not null
      order by recent.version_number desc
      limit 20
    )
    -- A snapshot that a reward period was computed from is permanent history (reward_period_snapshots restricts its
    -- deletion), so it is never pruned: without this the 21st weekly publication failed with "unavailable".
    and not exists (
      select 1 from app_private.reward_period_snapshots as link where link.snapshot_id = snapshot.id
    )
    -- Weekly history: the live version of a week and any complete ranking are kept.
    and not exists (
      select 1 from app_private.leaderboard_weeks as week where week.snapshot_id = snapshot.id
    )
    and not exists (
      select 1 from app_private.leaderboard_entries as entry where entry.snapshot_id = snapshot.id
    );

  select coalesce(pg_catalog.max(snapshot.version_number), 0) + 1 into new_version
  from public.published_leaderboard_snapshots as snapshot;
  insert into public.published_leaderboard_snapshots (
    version_number, academic_year, release_label, board_format, published_at, is_current, board_count, week_number
  ) values (new_version, p_academic_year, p_release_label, 'level_only', null, false, 3, app_private.week_from_label(p_release_label))
  returning id into new_id;

  insert into public.published_level_rows (snapshot_id, level, position, public_name)
  select new_id, row_data.level, row_data.position, row_data.public_name
  from pg_catalog.jsonb_to_recordset(p_rows) as row_data(level smallint, position smallint, public_name text);
  get diagnostics inserted_rows = row_count;

  if (select pg_catalog.count(distinct level_row.level) from public.published_level_rows as level_row
      where level_row.snapshot_id = new_id) <> 3
    or exists (
      select 1 from public.published_level_rows as level_row
      where level_row.snapshot_id = new_id
      group by level_row.level
      having pg_catalog.count(*) <> 10 or pg_catalog.max(level_row.position) <> 10
    ) then
    raise exception using errcode = '22023', message = 'each level needs ranks 1 to 10';
  end if;

  update public.published_leaderboard_snapshots as snapshot
  set row_count = inserted_rows
  where snapshot.id = new_id;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (actor_account_id, 'leaderboard.draft_created', 'v' || new_version::text);
  return query select new_id, new_version, inserted_rows;
end
$$;
revoke all on function public.create_level_leaderboard_draft(text, text, jsonb) from public, anon, service_role;
grant execute on function public.create_level_leaderboard_draft(text, text, jsonb) to authenticated;

-- Publish, correct, or roll back. Same permission, lock and audit as before.
--   newest week (or no week)        -> becomes the default board (as before);
--   an earlier week's live version  -> rollback: later weeks leave the public
--                                      site and this one is the default again;
--   another version of an old week  -> replaces that week only.
create or replace function public.publish_level_leaderboard_snapshot(p_snapshot_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  target public.published_leaderboard_snapshots%rowtype;
  make_default boolean := true;
begin
  if not app_private.has_permission('leaderboards.publish') then
    raise exception using errcode = '42501', message = 'authorized AAL2 publisher required';
  end if;
  actor_account_id := app_private.current_account_id();
  perform app_private.lock_leaderboard_publication();

  select snapshot.* into target
  from public.published_leaderboard_snapshots as snapshot
  where snapshot.id = p_snapshot_id
  for update;
  if not found or target.board_format <> 'level_only' or target.row_count <> 30 then
    raise exception using errcode = '22023', message = 'level-only publication not found';
  end if;
  if target.is_current then
    return target.version_number;
  end if;

  if target.week_number is not null then
    if exists (select 1 from app_private.leaderboard_weeks as week where week.snapshot_id = target.id) then
      delete from app_private.leaderboard_weeks as week
      where (week.academic_year, week.week_number) > (target.academic_year, target.week_number);
    else
      make_default := not exists (
        select 1 from app_private.leaderboard_weeks as week
        where (week.academic_year, week.week_number) > (target.academic_year, target.week_number)
      );
      insert into app_private.leaderboard_weeks as week (academic_year, week_number, snapshot_id)
      values (target.academic_year, target.week_number, target.id)
      on conflict (academic_year, week_number)
      do update set snapshot_id = excluded.snapshot_id, updated_at = pg_catalog.clock_timestamp();
    end if;
  end if;

  if make_default then
    update public.published_leaderboard_snapshots as snapshot
    set is_current = false
    where snapshot.is_current;
  end if;
  update public.published_leaderboard_snapshots as snapshot
  set is_current = make_default,
      revoked_at = null,
      published_at = pg_catalog.clock_timestamp(),
      first_published_at = coalesce(snapshot.first_published_at, pg_catalog.clock_timestamp())
  where snapshot.id = p_snapshot_id;

  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (
    actor_account_id,
    case when target.first_published_at is null then 'leaderboard.published' else 'leaderboard.rolled_back' end,
    'v' || target.version_number::text
  );
  return target.version_number;
end
$$;
revoke all on function public.publish_level_leaderboard_snapshot(uuid) from public, anon, service_role;
grant execute on function public.publish_level_leaderboard_snapshot(uuid) to authenticated;

-- "Withdraw" still means: nothing is public until staff publish again. That now
-- includes the earlier weeks. The data itself is kept.
create or replace function public.withdraw_current_leaderboard()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  withdrawn_version bigint;
begin
  if not app_private.has_permission('leaderboards.publish') then
    raise exception using errcode = '42501', message = 'authorized AAL2 publisher required';
  end if;
  actor_account_id := app_private.current_account_id();
  perform app_private.lock_leaderboard_publication();

  select pg_catalog.max(snapshot.version_number) into withdrawn_version
  from public.published_leaderboard_snapshots as snapshot
  where snapshot.is_current
    or exists (select 1 from app_private.leaderboard_weeks as week where week.snapshot_id = snapshot.id);
  if withdrawn_version is null then
    return false;
  end if;
  update public.published_leaderboard_snapshots as snapshot
  set is_current = false, revoked_at = pg_catalog.clock_timestamp()
  where snapshot.is_current
    or exists (select 1 from app_private.leaderboard_weeks as week where week.snapshot_id = snapshot.id);
  -- API sessions refuse a delete without WHERE (safeupdate), even inside a function.
  delete from app_private.leaderboard_weeks as week where week.week_number is not null;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (actor_account_id, 'leaderboard.withdrawn', 'v' || withdrawn_version::text);
  return true;
end
$$;

-- Staff history: an earlier week that is still public is its own state.
create or replace function public.list_level_leaderboard_publications()
returns table (
  id uuid, version_number bigint, academic_year text, release_label text, board_format text, state text,
  published_at timestamptz, created_at timestamptz, row_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('leaderboards.publish') then
    raise exception using errcode = '42501', message = 'authorized AAL2 publisher required';
  end if;
  return query
  select snapshot.id, snapshot.version_number, snapshot.academic_year, snapshot.release_label, snapshot.board_format,
    case
      when snapshot.is_current then 'live'
      when exists (select 1 from app_private.leaderboard_weeks as week where week.snapshot_id = snapshot.id) then 'week_live'
      when snapshot.first_published_at is null then 'draft'
      when snapshot.revoked_at is not null then 'withdrawn'
      else 'previous'
    end,
    snapshot.published_at, snapshot.created_at, snapshot.row_count
  from public.published_leaderboard_snapshots as snapshot
  order by snapshot.version_number desc
  limit 30;
end
$$;

-- ---------------------------------------------------------------------------
-- Public reads. Names, positions and consented looks only, exactly as v4.
create function public.public_leaderboard_weeks()
returns table (academic_year text, week_number smallint, ranking_basis text, is_default boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select week.academic_year, week.week_number, snapshot.ranking_basis, snapshot.is_current
  from app_private.leaderboard_weeks as week
  join public.published_leaderboard_snapshots as snapshot on snapshot.id = week.snapshot_id and snapshot.revoked_at is null
  order by week.academic_year desc, week.week_number desc
  limit 60
$$;
revoke all on function public.public_leaderboard_weeks() from public;
grant execute on function public.public_leaderboard_weeks() to anon, authenticated;

-- One week's board; without a week, the default board.
create function public.public_level_leaderboard_v5(p_level smallint, p_academic_year text default null, p_week smallint default null)
returns table (
  "position" smallint, public_name text, release_label text, published_at timestamptz,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, default_avatar_key text,
  character_v2 jsonb, academic_year text, week_number smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select level_row.position, level_row.public_name, snapshot.release_label, snapshot.published_at,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, artwork.character_key,
         chosen.character_v2, snapshot.academic_year, snapshot.week_number
  from public.published_leaderboard_snapshots as snapshot
  join public.published_level_rows as level_row on level_row.snapshot_id = snapshot.id
  left join app_private.published_level_row_artwork as artwork
    on artwork.snapshot_id = level_row.snapshot_id and artwork.level = level_row.level and artwork.position = level_row.position
  left join app_private.published_level_row_links as link
    on link.snapshot_id = level_row.snapshot_id and link.level = level_row.level and link.position = level_row.position
  left join lateral app_private.public_character(link.account_id, 'leaderboard') as chosen on true
  where snapshot.revoked_at is null and snapshot.board_format = 'level_only'
    and case when p_academic_year is null and p_week is null then snapshot.is_current
      else exists (
        select 1 from app_private.leaderboard_weeks as week
        where week.snapshot_id = snapshot.id and week.academic_year = p_academic_year and week.week_number = p_week
      ) end
    and level_row.level = p_level and p_level in (4, 5, 6)
  order by level_row.position
  limit 10
$$;
revoke all on function public.public_level_leaderboard_v5(smallint, text, smallint) from public;
grant execute on function public.public_level_leaderboard_v5(smallint, text, smallint) to anon, authenticated;

-- The signed-in student's own level and rank in one published week. Never a
-- score, and never anyone else's rank. 'unavailable': that week is not public
-- or has no complete ranking, so absence cannot be claimed.
create function public.my_week_standing(p_academic_year text, p_week smallint)
returns table (state text, level smallint, "position" smallint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid;
  target_id uuid;
begin
  owner_account_id := app_private.current_student_account();
  select week.snapshot_id into target_id
  from app_private.leaderboard_weeks as week
  where week.academic_year = p_academic_year and week.week_number = p_week;
  if target_id is null
    or not exists (select 1 from app_private.leaderboard_entries as entry where entry.snapshot_id = target_id) then
    return query select 'unavailable'::text, null::smallint, null::smallint;
    return;
  end if;
  return query
  select 'ranked'::text, entry.level, entry.position
  from app_private.leaderboard_entries as entry
  where entry.snapshot_id = target_id and entry.account_id = owner_account_id;
  if not found then
    return query select 'absent'::text, null::smallint, null::smallint;
  end if;
end
$$;
revoke all on function public.my_week_standing(text, smallint) from public, anon, service_role;
grant execute on function public.my_week_standing(text, smallint) to authenticated;

-- "Public" must stay true for a student who is only on an earlier week that can still be viewed.
create or replace function public.my_character_publication_state()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid;
  config record;
begin
  owner_account_id := app_private.current_student_account();
  select avatar.show_on_leaderboard into config
  from public.student_avatar_configs as avatar
  where avatar.account_id = owner_account_id;
  if not found then
    return 'not_saved';
  end if;
  if not app_private.student_feature('avatar_personalization') then
    return 'saved_private';
  end if;
  if not config.show_on_leaderboard then
    return 'display_off';
  end if;
  if exists (
    select 1
    from app_private.published_level_row_links as link
    join public.published_leaderboard_snapshots as snapshot
      on snapshot.id = link.snapshot_id and snapshot.revoked_at is null
    left join app_private.leaderboard_weeks as week on week.snapshot_id = snapshot.id
    where link.account_id = owner_account_id
      and (snapshot.is_current or week.snapshot_id is not null)
      and exists (
        select 1 from public.public_level_leaderboard_v5(link.level, week.academic_year, week.week_number) as board
        where board.position = link.position and (board.avatar_key is not null or board.character_v2 is not null)
      )
  ) then
    return 'public';
  end if;
  return 'awaiting_link';
end
$$;

-- ---------------------------------------------------------------------------
-- Operator import (database owner only, like operator_provision_student).
-- One call is one transaction: it either stores the whole week or nothing.
--
-- p_rows: [{email, name, level, position, weight, total, original_rank}], one
-- per ranked student. Every email must already belong to a student account.
-- Returns what happened:
--   unchanged  this exact ranking is already stored (safe to repeat);
--   attached   the week was live with only its public top ten; the complete
--              ranking was added after checking that all 30 agree;
--   draft      a new unpublished draft, for staff to review and publish.
create function app_private.operator_import_week(
  p_academic_year text, p_week smallint, p_ranking_basis text, p_rows jsonb
)
returns table (result text, version_number bigint, entries integer, artwork_carried integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.published_leaderboard_snapshots%rowtype;
  total integer;
  carried integer := 0;
  previous_id uuid;
begin
  if p_academic_year is null or p_academic_year !~ '^20[0-9]{2}-[0-9]{2}$' or p_week is null or p_week not between 1 and 99
    or p_ranking_basis is null or p_ranking_basis not in ('quizzes_then_scores', 'weight_then_grades')
    or p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) not between 30 and 2000 then
    raise exception using errcode = '22023', message = 'invalid weekly ranking';
  end if;
  perform app_private.lock_leaderboard_publication();

  create temporary table if not exists pg_temp.week_import (
    email text, name text, level smallint, "position" smallint, weight numeric, total numeric, original_rank integer, account_id uuid
  ) on commit drop;
  truncate pg_temp.week_import;
  insert into pg_temp.week_import
  select pg_catalog.lower(pg_catalog.btrim(item.email)), pg_catalog.btrim(item.name), item.level, item.position,
         item.weight, item.total, item.original_rank,
         (select mapping.account_id from app_private.identity_mappings as mapping
          where mapping.provider_email = pg_catalog.lower(pg_catalog.btrim(item.email))
            and exists (select 1 from app_private.account_role_grants as role_grant
                        where role_grant.account_id = mapping.account_id and role_grant.role_name = 'student'))
  from pg_catalog.jsonb_to_recordset(p_rows) as item(
    email text, name text, level smallint, "position" smallint, weight numeric, total numeric, original_rank integer);
  get diagnostics total = row_count;

  if exists (select 1 from pg_temp.week_import as item where item.account_id is null) then
    raise exception using errcode = '22023', message = pg_catalog.format('%s ranked student(s) have no student account',
      (select pg_catalog.count(*) from pg_temp.week_import as item where item.account_id is null));
  end if;
  if (select pg_catalog.count(distinct item.account_id) from pg_temp.week_import as item) <> total then
    raise exception using errcode = '22023', message = 'a student appears more than once';
  end if;
  if (select pg_catalog.count(distinct item.level) from pg_temp.week_import as item) <> 3
    or exists (select 1 from pg_temp.week_import as item group by item.level
               having pg_catalog.count(*) < 10 or pg_catalog.min(item.position) <> 1
                 or pg_catalog.max(item.position) <> pg_catalog.count(*)
                 or pg_catalog.count(distinct item.position) <> pg_catalog.count(*)) then
    raise exception using errcode = '22023', message = 'each level needs at least ten students ranked from 1 without gaps';
  end if;
  if exists (
    select 1 from (
      select item.position, pg_catalog.row_number() over (
        partition by item.level order by item.weight desc, item.total desc, item.original_rank) as expected
      from pg_temp.week_import as item) as ranked
    where ranked.position <> ranked.expected
  ) then
    raise exception using errcode = '22023', message = 'ranks do not follow weight, total score, then original rank';
  end if;

  -- The same complete ranking, in any version of this week, is never stored twice.
  select snapshot.* into target
  from public.published_leaderboard_snapshots as snapshot
  where snapshot.board_format = 'level_only' and snapshot.academic_year = p_academic_year and snapshot.week_number = p_week
    and (select pg_catalog.count(*) from app_private.leaderboard_entries as entry where entry.snapshot_id = snapshot.id) = total
    and not exists (
      select 1 from pg_temp.week_import as item
      left join app_private.leaderboard_entries as entry on entry.snapshot_id = snapshot.id and entry.account_id = item.account_id
      where (entry.level, entry.position, entry.weight_score, entry.total_score, entry.original_rank)
        is distinct from (item.level, item.position, item.weight, item.total, item.original_rank))
    and not exists (
      select 1 from pg_temp.week_import as item
      left join public.published_level_rows as level_row
        on level_row.snapshot_id = snapshot.id and level_row.level = item.level and level_row.position = item.position
      where item.position <= 10 and level_row.public_name is distinct from item.name)
  order by snapshot.version_number desc
  limit 1;
  if found then
    return query select 'unchanged'::text, target.version_number, total, 0;
    return;
  end if;

  -- The week is live but only its public top ten is stored: complete it in place.
  select snapshot.* into target
  from app_private.leaderboard_weeks as week
  join public.published_leaderboard_snapshots as snapshot on snapshot.id = week.snapshot_id
  where week.academic_year = p_academic_year and week.week_number = p_week
    and not exists (select 1 from app_private.leaderboard_entries as entry where entry.snapshot_id = snapshot.id);
  if found then
    if exists (
      select 1 from public.published_level_rows as level_row
      left join pg_temp.week_import as item on item.level = level_row.level and item.position = level_row.position
      left join app_private.published_level_row_links as link
        on link.snapshot_id = level_row.snapshot_id and link.level = level_row.level and link.position = level_row.position
      where level_row.snapshot_id = target.id
        and (item.name is distinct from level_row.public_name or (link.account_id is not null and link.account_id <> item.account_id))
    ) then
      raise exception using errcode = '22023', message = 'the ranking does not match the published top ten of this week';
    end if;
    insert into app_private.leaderboard_entries (snapshot_id, account_id, level, position, weight_score, total_score, original_rank)
    select target.id, item.account_id, item.level, item.position, item.weight, item.total, item.original_rank
    from pg_temp.week_import as item;
    update public.published_leaderboard_snapshots as snapshot set ranking_basis = p_ranking_basis where snapshot.id = target.id;
    insert into app_private.audit_events (action_key, reason_code)
    values ('leaderboard.week_completed', 'v' || target.version_number::text || '-n' || total::text);
    return query select 'attached'::text, target.version_number, total, 0;
    return;
  end if;

  -- A new draft (one at a time, like the staff upload).
  delete from public.published_leaderboard_snapshots as snapshot where snapshot.first_published_at is null;
  insert into public.published_leaderboard_snapshots (
    version_number, academic_year, release_label, board_format, published_at, is_current, board_count, row_count, week_number, ranking_basis
  ) values (
    (select coalesce(pg_catalog.max(snapshot.version_number), 0) + 1 from public.published_leaderboard_snapshots as snapshot),
    p_academic_year, 'Week ' || p_week::text, 'level_only', null, false, 3, 30, p_week, p_ranking_basis
  ) returning * into target;
  insert into app_private.leaderboard_entries (snapshot_id, account_id, level, position, weight_score, total_score, original_rank)
  select target.id, item.account_id, item.level, item.position, item.weight, item.total, item.original_rank
  from pg_temp.week_import as item;
  insert into public.published_level_rows (snapshot_id, level, position, public_name)
  select target.id, item.level, item.position, item.name from pg_temp.week_import as item where item.position <= 10;
  -- Verified by institutional email, never by name.
  insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
  select target.id, item.level, item.position, item.account_id from pg_temp.week_import as item where item.position <= 10;

  -- The default character staff reviewed for the same student (by account, never
  -- by rank or name) on the newest public week. Others start neutral; staff can
  -- review both before publishing.
  select snapshot.id into previous_id
  from public.published_leaderboard_snapshots as snapshot
  where snapshot.is_current and snapshot.board_format = 'level_only';
  insert into app_private.published_level_row_artwork (snapshot_id, level, position, character_key, approved_by)
  select target.id, item.level, item.position, artwork.character_key, artwork.approved_by
  from pg_temp.week_import as item
  join app_private.published_level_row_links as link on link.snapshot_id = previous_id and link.account_id = item.account_id
  join app_private.published_level_row_artwork as artwork
    on artwork.snapshot_id = link.snapshot_id and artwork.level = link.level and artwork.position = link.position
  where item.position <= 10;
  get diagnostics carried = row_count;

  insert into app_private.audit_events (action_key, reason_code)
  values ('leaderboard.week_imported', 'v' || target.version_number::text || '-n' || total::text);
  return query select 'draft'::text, target.version_number, total, carried;
end
$$;
revoke all on function app_private.operator_import_week(text, smallint, text, jsonb) from public, anon, authenticated, service_role;
