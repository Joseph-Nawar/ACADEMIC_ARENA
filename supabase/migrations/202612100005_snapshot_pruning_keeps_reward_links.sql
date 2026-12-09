-- Found by the hosted staging acceptance run (2026-12-09), not caused by Campus Wins V2: the level-only draft function pruned
-- published snapshots beyond the newest 20, but a snapshot used by a reward period cannot be deleted
-- (app_private.reward_period_snapshots.snapshot_id is ON DELETE RESTRICT). Once the oldest published snapshot had a reward
-- link every new draft failed. Same function, same signature and grants; the only change is that referenced snapshots are kept.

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
    );

  select coalesce(pg_catalog.max(snapshot.version_number), 0) + 1 into new_version
  from public.published_leaderboard_snapshots as snapshot;
  insert into public.published_leaderboard_snapshots (
    version_number, academic_year, release_label, board_format, published_at, is_current, board_count
  ) values (new_version, p_academic_year, p_release_label, 'level_only', null, false, 3)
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
