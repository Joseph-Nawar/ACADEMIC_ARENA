-- Arena: Rise, part 4 of 4: the signed-in student's own progression.
-- The projection is deliberately small: XP, tier, mission states, momentum,
-- rewards and notices. No attendance count, percentage, session, per-week XP,
-- reference, account id or anything about another student.
--
-- Errors: AAC01 item not owned, AAI12 Rise is not available.

create function app_private.rise_current_student()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid := app_private.current_student_account();
begin
  if not app_private.feature_enabled('rise_student_view') then
    raise exception using errcode = 'AAI12', message = 'Rise is not available';
  end if;
  return owner_account_id;
end
$$;

create function public.my_rise()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid := app_private.rise_current_student();
  season app_private.rise_seasons%rowtype;
  progress app_private.rise_season_progress%rowtype;
  state text;
begin
  -- The open season the student takes part in, else the latest closed one.
  select item.* into season from app_private.rise_seasons as item
  join app_private.rise_participants as participant on participant.season_id = item.id and participant.account_id = owner_account_id
  where item.status in ('open', 'closed')
  order by (item.status = 'open') desc, item.opened_at desc limit 1;
  if season.id is not null then
    select * into progress from app_private.rise_season_progress
    where season_id = season.id and account_id = owner_account_id;
  end if;
  state := case
    when season.id is null then 'none'
    when progress.account_id is null then 'pending'
    when season.status = 'closed' then 'closed'
    else 'open' end;

  return pg_catalog.jsonb_build_object(
    'state', state,
    'updating', exists (select 1 from app_private.rise_reconcile_queue as queued
                        where queued.account_id = owner_account_id and queued.season_id = season.id),
    'season', case when season.id is not null then pg_catalog.jsonb_build_object(
      'key', season.season_key, 'title', season.title, 'synthetic', season.synthetic) end,
    'lifetimeXp', (select coalesce(sum(delta), 0)::integer from app_private.rise_xp_ledger where account_id = owner_account_id),
    'progress', case when progress.account_id is not null then pg_catalog.jsonb_build_object(
      'xp', progress.xp,
      'tier', progress.tiers_reached,
      'xpToNextTier', case when progress.next_threshold is not null and progress.target > 0 then progress.next_threshold - progress.xp end,
      'complete', progress.complete,
      'momentum', pg_catalog.jsonb_build_object('current', progress.momentum_current, 'best', progress.momentum_best,
        'provisional', progress.momentum_provisional, 'graceAvailable', progress.grace_available > 0),
      'awaitingVerification', progress.pending_weeks > 0,
      'correctedAt', progress.corrected_at,
      'updatedAt', progress.updated_at) end,
    'weeks', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'week', week.week_no, 'label', definition.label,
        'attendance', week.missions ->> 'attendance', 'quiz', week.missions ->> 'quiz', 'workshop', week.missions ->> 'workshop')
        order by week.week_no)
      from app_private.rise_week_progress as week
      join app_private.rise_season_weeks as definition on definition.season_id = week.season_id and definition.week_no = week.week_no
      where week.season_id = season.id and week.account_id = owner_account_id and definition.teaching), '[]'::jsonb),
    'track', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'tier', reward.tier, 'item', item.item_key, 'slot', item.slot, 'label', item.label,
        'owned', app_private.rise_owns(owner_account_id, item.item_key),
        'artApproved', exists (select 1 from app_private.rise_artwork_approvals as art where art.item_key = item.item_key))
        order by reward.tier, item.sort_order)
      from app_private.rise_season_rewards as reward
      join app_private.rise_catalogue as item on item.item_key = reward.item_key
      where reward.season_id = season.id), '[]'::jsonb),
    'owned', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('item', item.item_key, 'slot', item.slot, 'label', item.label)
        order by item.sort_order)
      from app_private.rise_catalogue as item where app_private.rise_owns(owner_account_id, item.item_key)), '[]'::jsonb),
    'loadout', coalesce((
      select pg_catalog.jsonb_object_agg(loadout.slot, loadout.item_key)
      from app_private.rise_loadouts as loadout
      where loadout.account_id = owner_account_id and app_private.rise_owns(owner_account_id, loadout.item_key)), '{}'::jsonb),
    'receipts', case when app_private.feature_enabled('rise_notifications') then coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', receipt.id, 'item', item.item_key, 'slot', item.slot,
        'label', item.label, 'earnedAt', receipt.created_at) order by receipt.created_at, item.sort_order)
      from app_private.rise_unlock_receipts as receipt
      join app_private.rise_catalogue as item on item.item_key = receipt.item_key
      where receipt.account_id = owner_account_id and receipt.acknowledged_at is null
        and app_private.rise_owns(owner_account_id, receipt.item_key)), '[]'::jsonb)
      else '[]'::jsonb end,
    'history', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'key', past.season_key, 'title', past.title, 'xp', result.xp, 'tier', result.tiers_reached, 'complete', result.complete,
        'bestMomentum', result.momentum_best) order by past.opened_at desc)
      from app_private.rise_seasons as past
      join app_private.rise_season_progress as result on result.season_id = past.id and result.account_id = owner_account_id
      where past.status in ('closed', 'archived')), '[]'::jsonb),
    'achievements', coalesce((
      select pg_catalog.jsonb_agg(achievement.achievement_key order by achievement.awarded_at, achievement.achievement_key)
      from app_private.rise_account_achievements as achievement
      where achievement.account_id = owner_account_id and achievement.revoked_at is null), '[]'::jsonb)
  );
end
$$;

-- Put an owned item in its slot, or clear the slot with a null item.
create function public.rise_equip(p_slot text, p_item_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid := app_private.rise_current_student();
begin
  if p_slot is null or p_slot not in ('title', 'emblem', 'scene', 'frame', 'accent', 'banner') then
    raise exception using errcode = '22023', message = 'unknown slot';
  end if;
  perform app_private.rise_lock_account(owner_account_id);
  if p_item_key is null then
    delete from app_private.rise_loadouts where account_id = owner_account_id and slot = p_slot;
    return;
  end if;
  -- The table trigger refuses an unowned item or the wrong slot.
  insert into app_private.rise_loadouts (account_id, slot, item_key) values (owner_account_id, p_slot, p_item_key)
  on conflict (account_id, slot) do update set item_key = excluded.item_key, updated_at = pg_catalog.clock_timestamp();
end
$$;

-- Marks reveals as seen. Idempotent; never affects ownership.
create function public.rise_acknowledge_receipts(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid := app_private.rise_current_student();
  changed integer;
begin
  if p_ids is null or pg_catalog.cardinality(p_ids) not between 1 and 50 then
    raise exception using errcode = '22023', message = 'invalid receipts';
  end if;
  update app_private.rise_unlock_receipts set acknowledged_at = pg_catalog.clock_timestamp()
  where account_id = owner_account_id and id = any(p_ids) and acknowledged_at is null;
  get diagnostics changed = row_count;
  return changed;
end
$$;

revoke all on function app_private.rise_current_student() from public, anon, authenticated, service_role;
revoke all on function public.my_rise() from public, anon, service_role;
revoke all on function public.rise_equip(text, text) from public, anon, service_role;
revoke all on function public.rise_acknowledge_receipts(uuid[]) from public, anon, service_role;
grant execute on function public.my_rise() to authenticated;
grant execute on function public.rise_equip(text, text) to authenticated;
grant execute on function public.rise_acknowledge_receipts(uuid[]) to authenticated;

-- Owner-only: a non-Arena-Pass source (a future workshop or a manual grant).
-- Ownership is the union of sources; revoking one leaves the others.
create function app_private.operator_grant_rise_item(p_username text, p_item_key text, p_source_ref text, p_revoke boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  select account_id into target from app_private.identity_mappings where username_normalized = pg_catalog.lower(p_username);
  if target is null then
    raise exception using errcode = '22023', message = 'unknown account';
  end if;
  perform app_private.rise_lock();
  perform app_private.rise_lock_account(target);
  if p_revoke then
    update app_private.rise_entitlements set revoked_at = pg_catalog.clock_timestamp(), revoke_reason = 'granted_in_error'
    where account_id = target and item_key = p_item_key and source_kind = 'staff_grant' and source_ref = p_source_ref and revoked_at is null;
    perform app_private.rise_drop_unowned_loadout(target);
  else
    insert into app_private.rise_entitlements (account_id, item_key, source_kind, source_ref)
    values (target, p_item_key, 'staff_grant', p_source_ref)
    on conflict (account_id, item_key, source_kind, source_ref) do update set revoked_at = null, revoke_reason = null;
  end if;
  insert into app_private.audit_events (target_account_id, action_key, reason_code)
  values (target, case when p_revoke then 'rise.item.revoked' else 'rise.item.granted' end, 'operator');
end
$$;
revoke all on function app_private.operator_grant_rise_item(text, text, text, boolean) from public, anon, authenticated, service_role;
