-- Campus Wins V2 1A-4b: feed v3 (digest, source filter, keyset), single post, latest, home, engagement.
-- Fictional records only.
begin;
set local search_path = public, extensions;
select plan(18);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000e' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'fictional-v23-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 6) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, ('10000000-0000-4000-8000-0000000000e' || n)::uuid, 'active', false, 'Fictional V23 ' || n
from generate_series(1, 6) as n;
insert into app_private.account_role_grants (account_id, role_name) select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, 'student' from generate_series(1, 6) as n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, 'v23-student' || n, 'fictional-v23-' || n || '@example.test' from generate_series(1, 6) as n;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'notifications', 'auto_celebrations', 'home_wins_preview', 'engagement_metrics']) as f;
select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes');

-- One new period with three podium/champion students (e1 champion), all consented from the start.
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values ('40000000-0000-4000-8000-0000000000e1', '2026-27:v23', 'academic_rank', 'Week 9', clock_timestamp());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000e1', 9801, '2026-27', 'Week 9', 'level_only', now(), now(), false, 1, 10);
insert into public.published_level_rows (snapshot_id, level, position, public_name) select '30000000-0000-4000-8000-0000000000e1', 4, p, 'Fictional V23 ' || p from generate_series(1, 3) as p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
select '30000000-0000-4000-8000-0000000000e1', 4, p, ('20000000-0000-4000-8000-0000000000e' || p)::uuid from generate_series(1, 3) as p;
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('30000000-0000-4000-8000-0000000000e1', '40000000-0000-4000-8000-0000000000e1');
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000e1', 'processed', 'v9801-grant-g1-r3');
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at)
select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, true, now() - interval '1 hour' from generate_series(1, 3) as n;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  ('20000000-0000-4000-8000-0000000000e1', 'champion', '40000000-0000-4000-8000-0000000000e1', 4, 1, 9801, now()),
  ('20000000-0000-4000-8000-0000000000e2', 'podium', '40000000-0000-4000-8000-0000000000e1', 4, 2, 9801, now()),
  ('20000000-0000-4000-8000-0000000000e3', 'podium', '40000000-0000-4000-8000-0000000000e1', 4, 3, 9801, now());
select app_private.sync_recognition(200);
-- A student post from e4.
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family)
values ('20000000-0000-4000-8000-0000000000e4', 'top3', 'approved', now() - interval '1 minute', 'Fictional V23 4', 'omar', 'cartoon3d');
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, template_key, public_author_name, 'omar', 'cartoon3d', now() - interval '1 minute' from app_private.campus_wins_submissions where owner_account_id = '20000000-0000-4000-8000-0000000000e4';

select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'system'), 3, 'three celebrations are public');
create temp table one_post as select post_id from app_private.visible_campus_wins where source_kind = 'system' limit 1;
grant select on one_post to anon;
set local role anon;
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'all', null)), 2, 'the All feed shows the student post plus ONE digest (3 > threshold 2)');
select is((select digest_count from public.public_campus_wins_v3(null, 'all', null) where kind = 'digest'), 3, 'the digest counts its celebrations');
select is((select digest_champions from public.public_campus_wins_v3(null, 'all', null) where kind = 'digest'), 1, 'and its champions');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'system', null)), 3, 'the Celebrations filter lists them individually');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'student', null)), 1, 'the Mine/student filter excludes celebrations');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'all', 'Week 9')), 3, 'a period filter expands the digest');
select throws_ok($$select * from public.public_campus_wins_v3(null, 'bogus', null)$$, '22023', null, 'an unknown source is refused');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'system', null, now(), null, 2)), 0, 'keyset pagination: nothing is newer-than-cursor beyond now');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'system', null, null, null, 2)), 2, 'the page size is honoured');
select is((select pg_catalog.count(*)::int from public.public_campus_wins_home()), 2, 'home preview: one student post and one celebration here, three slots at most');
select is((select pg_catalog.count(*)::int from public.public_campus_win((select post_id from one_post))), 1, 'a visible post can be read singly');
select is((select pg_catalog.count(*)::int from public.public_campus_win('00000000-0000-4000-8000-000000000000')), 0, 'an unknown post returns nothing');
select ok(public.public_campus_wins_latest() is not null, 'latest returns the newest publication time');
reset role;

-- Revoke one: every public read drops it at once (digest falls back to individual items, count 2 == threshold).
update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error' where account_id = '20000000-0000-4000-8000-0000000000e3';
set local role anon;
select is((select pg_catalog.count(*)::int from public.public_campus_wins_v3(null, 'all', null)), 3, 'after a revocation two celebrations list individually with the student post');
reset role;

-- Engagement: only while approved; aggregates under 5 are suppressed; no identity stored.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000e4'); set local role authenticated;
select public.record_engagement('wins_view', 'all');
reset role;
select is((select pg_catalog.count(*)::int from app_private.engagement_visitors), 1, 'a student view is counted once per day');
select ok(not exists (select 1 from app_private.engagement_visitors where actor_hash !~ '^[0-9a-f]{32}$' or actor_hash = pg_catalog.md5('20000000-0000-4000-8000-0000000000e4')), 'the stored value is a salted 32-hex hash, not the account id or its plain hash');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['engagement_days', 'engagement_visitors']) as t,
  unnest(array['select', 'insert']) as p where has_table_privilege(r, 'app_private.' || t, p)), 'engagement tables are closed to browser roles');

select * from finish();
rollback;
