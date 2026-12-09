-- Character library (24 3D characters) and the V2 "character" field:
-- new keys are accepted everywhere the classic allowlist applies, unknown
-- keys are still refused, an illustrated V2 look saves like any other, and
-- reward ownership is unchanged. Fictional records only.
begin;
set local search_path = public, extensions;
select plan(12);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000f' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'v19.s' || n || '@academic-arena.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 2) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000f' || n)::uuid, ('10000000-0000-4000-8000-0000000000f' || n)::uuid, 'active', false, 'Fictional V19 ' || n
from generate_series(1, 2) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000f' || n)::uuid, 'student' from generate_series(1, 2) as n;
update app_private.student_feature_controls set student_sign_in = true, avatar_personalization = true, character_studio_v2 = true, cosmetic_rewards = false;

create temporary table cfg as
select jsonb_set(app_private.character_v2_default(), '{character}', '"zahra"') as zahra,
       jsonb_set(app_private.character_v2_default(), '{character}', '"nobody"') as unknown,
       jsonb_set(jsonb_set(app_private.character_v2_default(), '{character}', '"kofi"'), '{backdrop}', '"hall"') as kofi_hall;
grant select on cfg to authenticated;

-- 1. Every character-key constraint lists all 24 keys.
select is((select count(*)::int from pg_catalog.pg_constraint
  where conname in ('student_avatar_configs_character_key_check', 'campus_wins_submissions_approved_avatar_key_check',
    'published_leaderboard_rows_avatar_key_check', 'campus_wins_public_avatar_key_check', 'published_level_row_artwork_character_key_check')
    and pg_catalog.pg_get_constraintdef(oid) like '%''omar''%' and pg_catalog.pg_get_constraintdef(oid) like '%''ari''%'
    and pg_catalog.pg_get_constraintdef(oid) like '%''zahra''%'), 5, 'all five character-key constraints include the new keys');
select is((select default_value from app_private.character_v2_fields where field = 'character'), '"none"'::jsonb,
  'the V2 character field defaults to none (the code-drawn figure)');
select is((select count(*)::int from app_private.character_v2_values where field = 'character' and collection_key = 'essentials'), 25,
  'all 24 characters and none are free');

-- 2. Classic looks: new keys save, unknown keys are refused.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000f1');
set local role authenticated;
select ok(public.save_own_avatar_preferences('zahra', 'cartoon3d', 'mint', '★', false), 'a new 3D character can be chosen as a classic look');
select throws_ok($$select public.save_own_avatar_preferences('nobody', 'cartoon3d', 'mint', '★', false)$$, '22023', null, 'an unknown key is refused');
select is((select character_key from public.student_avatar_configs), 'zahra', 'the choice is stored');

-- 3. Illustrated V2 looks save like any other; unknown characters and unowned rewards are refused.
select is(public.save_own_character_v2(1, (select zahra from cfg), 'v2', false, false), 2::bigint, 'an illustrated V2 look saves');
select is(public.my_character_v2() #>> '{v2,character}', 'zahra', 'and reads back with its character');
select throws_ok($$select public.save_own_character_v2(2, (select unknown from cfg), 'v2', false, false)$$, '22023', null, 'an unknown character is refused as an invalid configuration');
select throws_ok($$select public.save_own_character_v2(2, (select kofi_hall from cfg), 'v2', false, false)$$, 'AAC01', null,
  'a Champion scene on a 3D character still needs the Champion collection');
select throws_ok($$update public.student_avatar_configs set v2_config = (select kofi_hall from cfg)$$, '42501', null, 'and cannot be written directly');
reset role;
select is(pg_catalog.cardinality(app_private.character_v2_errors((select zahra from cfg), '20000000-0000-4000-8000-0000000000f2')), 0,
  'the database validator accepts an illustrated look for any student');

select * from finish();
rollback;
