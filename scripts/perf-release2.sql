-- Read/write-path performance evidence for Campus Wins Release 2 (local stack, fictional synthetic data, rolled back).
--   psql "$DB_URL" -X -f scripts/perf-release2.sql
-- 3,000 students; 24,000 approved student wins with descriptions across 28 templates; 2,500 accepted staff recognitions;
-- 600 open invitations; 1,500 pending reviews. Descriptions are generated filler, never real text.
\set ON_ERROR_STOP on
\timing on
begin;
set local search_path = public, extensions;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-perf2-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 3001) n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'active', false, 'Fictional Perf ' || n from generate_series(1, 3001) n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, case when n = 3001 then 'moderator' else 'student' end from generate_series(1, 3001) n;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'wins_composer_v2', 'staff_recognition', 'home_wins_preview', 'engagement_metrics']) as f;

create temp table tpl as select template_key, row_number() over (order by template_key) as n from app_private.campus_win_templates where source_kind = 'student';
create temp table stf as select template_key, row_number() over (order by template_key) as n from app_private.campus_win_templates where source_kind = 'staff';
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, created_at, moderated_at, description, public_author_name, approved_avatar_key, approved_avatar_family)
select ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad(((i % 3000) + 1)::text, 12, '0'))::uuid,
       (select template_key from tpl where n = (i % 28) + 1), 'approved', now() - (i || ' minutes')::interval, now() - ((i - 1) || ' minutes')::interval,
       case when i % 3 = 0 then 'Filler description number ' || i || ' about my week' end, 'Fictional Perf ' || ((i % 3000) + 1), 'amara', 'cartoon3d'
from generate_series(1, 24000) i;
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, template_key, public_author_name, 'amara', 'cartoon3d', moderated_at from app_private.campus_wins_submissions where status = 'approved';
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, created_at)
select ('31000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad((3000 - (i % 1500))::text, 12, '0'))::uuid,
       (select template_key from tpl where n = (i % 28) + 1), 'pending', now() - (i || ' seconds')::interval
from generate_series(1, 1500) i
on conflict do nothing;
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, source_kind, created_at, moderated_at, description, public_author_name, moderated_by)
select ('32000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad((i % 3000 + 1)::text, 12, '0'))::uuid,
       (select template_key from stf where n = (i % 8) + 1), 'approved', 'staff', now() - (i || ' minutes')::interval, now() - (i || ' minutes')::interval, null, 'Fictional Perf ' || (i % 3000 + 1),
       '20000000-0000-4000-8000-000000003001'
from generate_series(1, 2500) i;
insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
select id, template_key, public_author_name, moderated_at from app_private.campus_wins_submissions where source_kind = 'staff';
insert into app_private.staff_recognitions (recipient_account_id, created_by, request_key, template_key, state, post_id, responded_at, created_at, expires_at)
select owner_account_id, '20000000-0000-4000-8000-000000003001', gen_random_uuid(), template_key, 'accepted', id, moderated_at, created_at - interval '1 hour', created_at + interval '30 days'
from app_private.campus_wins_submissions where source_kind = 'staff';
insert into app_private.staff_recognitions (recipient_account_id, created_by, request_key, template_key, expires_at)
select ('20000000-0000-4000-8000-' || lpad((i + 1)::text, 12, '0'))::uuid, '20000000-0000-4000-8000-000000003001', gen_random_uuid(),
       (select template_key from stf where n = (i % 8) + 1), now() + interval '20 days'
from generate_series(1, 600) i on conflict do nothing;
analyze;

\echo === public feed, first page, All (three lanes)
explain (analyze, timing, summary) select * from public.public_campus_wins_v4(null, 'all', null, null, null, null, null, null, null, 24);
\echo === public feed, category filter (projects), first page
explain (analyze, timing, summary) select * from public.public_campus_wins_v4(array['project','first_build','demo_shown','team_shipped'], 'student', null, null, null, null, null, null, null, 24);
\echo === public feed, Staff recognition filter
explain (analyze, timing, summary) select * from public.public_campus_wins_v4(null, 'staff', null, null, null, null, null, null, null, 24);
\echo === deep page (student cursor 10,000 posts back)
explain (analyze, timing, summary) select * from public.public_campus_wins_v4(null, 'all', null, now() - interval '10000 minutes', 'ffffffff-ffff-ffff-ffff-ffffffffffff', null, null, now() - interval '10000 minutes', 'ffffffff-ffff-ffff-ffff-ffffffffffff', 24);
\echo === home preview
explain (analyze, timing, summary) select * from public.public_campus_wins_home();
\echo === weekly prompt
explain (analyze, timing, summary) select * from public.current_weekly_prompt();
\echo === contribution status and limits for one student
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000042', true);
explain (analyze, timing, summary) select * from app_private.contribution_usage('20000000-0000-4000-8000-000000000042');
\echo === moderation queue (oldest pending first, 100 rows)
explain (analyze, timing, summary) select s.id from app_private.campus_wins_submissions s where s.status = 'pending' and s.source_kind = 'student' order by s.created_at limit 100;
\echo === moderation summary
explain (analyze, timing, summary) select * from (select count(*) from app_private.campus_wins_submissions where status = 'pending' and source_kind = 'student') q;
rollback;
