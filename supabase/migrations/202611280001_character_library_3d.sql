-- Character library: 15 more 3D Cartoon characters (24 in total).
-- Append-only: only the character-key allowlists change. Keys are only ever
-- added, so every existing choice, publication row and Campus Wins post stays
-- valid. Comic Original art for the new keys is deferred (owner direction,
-- 2026-11-28): the browser shows their 3D art in its place. Nothing else
-- (authentication, sessions, links, the public projection, RLS) changes.
alter table public.student_avatar_configs drop constraint student_avatar_configs_character_key_check,
  add constraint student_avatar_configs_character_key_check check (character_key in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari'));
alter table app_private.campus_wins_submissions drop constraint campus_wins_submissions_approved_avatar_key_check,
  add constraint campus_wins_submissions_approved_avatar_key_check check (approved_avatar_key is null or approved_avatar_key in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari'));
alter table public.published_leaderboard_rows drop constraint published_leaderboard_rows_avatar_key_check,
  add constraint published_leaderboard_rows_avatar_key_check check (avatar_key in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari'));
alter table public.campus_wins_public drop constraint campus_wins_public_avatar_key_check,
  add constraint campus_wins_public_avatar_key_check check (avatar_key in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari'));
alter table app_private.published_level_row_artwork drop constraint published_level_row_artwork_character_key_check,
  add constraint published_level_row_artwork_character_key_check check (character_key in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari'));

-- Same function as 202611190001, with only the allowlist extended.
create or replace function public.save_own_avatar_preferences(
  p_character_key text,
  p_family text,
  p_tone text,
  p_badge text,
  p_show_on_leaderboard boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_account_id uuid;
begin
  if not app_private.has_permission('avatar.write') then
    raise exception using errcode = '42501', message = 'active student account required';
  end if;
  owner_account_id := app_private.current_account_id();
  if owner_account_id is null
    or not exists (
      select 1 from app_private.account_role_grants as role_grant
      where role_grant.account_id = owner_account_id and role_grant.role_name = 'student'
    ) then
    raise exception using errcode = '42501', message = 'active student account required';
  end if;
  if p_character_key is null or p_character_key not in ('omar', 'mariam', 'youssef', 'amara', 'tariq', 'habiba2', 'malek', 'nour2', 'zein', 'kofi', 'salwa', 'dina', 'rami', 'amani', 'jude', 'zahra', 'hassan', 'mira', 'tobi', 'rana', 'leo', 'ines', 'sara', 'ari')
    or p_family is null or p_family not in ('ink', 'cartoon3d')
    or p_tone is null or p_tone not in ('mint', 'coral', 'gold', 'paper', 'blue', 'lilac')
    or p_badge is null or p_badge not in ('✦', '⚡', '♥', '★', '')
    or p_show_on_leaderboard is null then
    raise exception using errcode = '22023', message = 'invalid avatar configuration';
  end if;

  insert into public.student_avatar_configs (
    account_id, character_key, family, tone, badge, show_on_leaderboard, show_on_leaderboard_changed_at
  ) values (
    owner_account_id, p_character_key, p_family, p_tone, p_badge, p_show_on_leaderboard, pg_catalog.clock_timestamp()
  )
  on conflict (account_id) do update
  set character_key = excluded.character_key,
      family = excluded.family,
      tone = excluded.tone,
      badge = excluded.badge,
      show_on_leaderboard = excluded.show_on_leaderboard,
      show_on_leaderboard_changed_at = case
        when public.student_avatar_configs.show_on_leaderboard is distinct from excluded.show_on_leaderboard
          then pg_catalog.clock_timestamp()
        else public.student_avatar_configs.show_on_leaderboard_changed_at
      end,
      updated_at = pg_catalog.clock_timestamp();
  return true;
end
$$;
revoke all on function public.save_own_avatar_preferences(text, text, text, text, boolean) from public, anon, service_role;
grant execute on function public.save_own_avatar_preferences(text, text, text, text, boolean) to authenticated;
