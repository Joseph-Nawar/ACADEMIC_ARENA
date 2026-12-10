-- Read-path and sync performance evidence for Campus Wins V2 recognition (local stack, fictional synthetic data, rolled back).
--   psql "$DB_URL" -X -f scripts/perf-recognition.sql
-- 5 years of weekly periods (200), 9 recognised positions each = 1,800 achievements, 1,500 students, 1,000 consented.
\set ON_ERROR_STOP on
\timing on
begin;
set local search_path = public, extensions;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-perf-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 1500) n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'active', false, 'Fictional Perf ' || n from generate_series(1, 1500) n;
insert into app_private.account_role_grants (account_id, role_name) select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'student' from generate_series(1, 1500) n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'perf-student' || n, 'fictional-perf-' || n || '@example.test' from generate_series(1, 1500) n;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true, avatar_personalization = true;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'notifications', 'achievement_notifications', 'auto_celebrations', 'home_wins_preview']) as f;
select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes');
select app_private.sync_recognition(10);
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at)
select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, true, now() - interval '1 hour' from generate_series(1, 1000) n;
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at)
select ('40000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, '2026-27:perf-' || p, 'academic_rank', 'Week ' || p, clock_timestamp() from generate_series(1, 200) p;
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
select ('30000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, 50000 + p, '2026-27', 'Week ' || p, 'level_only', now(), now(), false, 3, 30 from generate_series(1, 200) p;
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select ('30000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, 4 + (k / 3), (k % 3) + 1, 'Fictional Perf ' || p || '-' || k from generate_series(1, 200) p, generate_series(0, 8) k;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
select ('30000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, 4 + (k / 3), (k % 3) + 1, ('20000000-0000-4000-8000-' || lpad((((p * 9 + k) % 1500) + 1)::text, 12, '0'))::uuid
from generate_series(1, 200) p, generate_series(0, 8) k;
insert into app_private.reward_period_snapshots (snapshot_id, period_id)
select ('30000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, ('40000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid from generate_series(1, 200) p;
insert into app_private.reward_events (period_id, event_kind, reason_code)
select ('40000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, 'processed', 'v' || (50000 + p) || '-grant-g1-r9' from generate_series(1, 200) p;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
select ('20000000-0000-4000-8000-' || lpad((((p * 9 + k) % 1500) + 1)::text, 12, '0'))::uuid, case when k % 3 = 0 then 'champion' else 'podium' end,
       ('40000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid, 4 + (k / 3), (k % 3) + 1, 50000 + p, clock_timestamp()
from generate_series(1, 200) p, generate_series(0, 8) k;

analyze;   -- production tables are analysed by autovacuum
\echo === sync of 1,800 new achievements (4 calls of up to 500 accounts)
select app_private.sync_recognition(500);
select app_private.sync_recognition(500);
select app_private.sync_recognition(500);
select app_private.sync_recognition(500);
select count(*) as public_celebrations from app_private.visible_campus_wins where source_kind = 'system';
analyze;
\echo === the authoritative evidence of one student (per private read)
explain (analyze, timing, summary) select * from app_private.recognition_desired('20000000-0000-4000-8000-000000000042');
\echo === the visibility view, whole table (worst case, never run per request)
explain (analyze, timing, summary) select count(*) from app_private.visible_campus_wins;
\echo === public feed, first page, All sources
explain (analyze, timing, summary) select * from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 24);
\echo === public feed, Celebrations filter, first page
explain (analyze, timing, summary) select * from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 24);
\echo === one period expanded
explain (analyze, timing, summary) select * from public.public_campus_wins_v3(null, 'all', '40000000-0000-4000-8000-000000000150', null, null, null, null, 24);
\echo === home preview, latest marker, single post
explain (analyze, timing, summary) select * from public.public_campus_wins_home();
explain (analyze, timing, summary) select public.public_campus_wins_latest();
explain (analyze, timing, summary) select * from public.public_campus_win((select post_id from app_private.visible_campus_wins limit 1));
\echo === the notification summary of one student
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000042', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000042","role":"authenticated","aal":"aal1"}', true);
set local role authenticated;
explain (analyze, timing, summary) select * from public.my_notification_summary();
explain (analyze, timing, summary) select * from public.my_notifications();
explain (analyze, timing, summary) select * from public.my_recognition();
reset role;
rollback;
