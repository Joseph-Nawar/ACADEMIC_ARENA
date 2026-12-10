-- Campus Wins Release 2: staff recognition consent lifecycle, weekly prompts, and the three-lane feed.
-- Fictional records only.
begin;
set local search_path = public, extensions;
select plan(66);

create function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create function pg_temp.uid(n int) returns uuid language sql as $$ select ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-v27-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 8) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), pg_temp.uid(n), 'active', false, case when n = 4 then null else 'Fictional V27 ' || n end from generate_series(1, 8) as n;
insert into app_private.account_role_grants (account_id, role_name) select pg_temp.aid(n), 'student' from generate_series(1, 5) as n;
insert into app_private.account_role_grants (account_id, role_name) values (pg_temp.aid(6), 'moderator'), (pg_temp.aid(7), 'admin'), (pg_temp.aid(8), 'publisher');
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'v27-user' || n, 'fictional-v27-' || n || '@example.test' from generate_series(1, 8) as n;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag('recognition_intake', true);
select app_private.operator_set_feature_flag('notifications', true);

create temp table keys as select n, ('50000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid as k from generate_series(1, 12) as n;
grant select on keys to authenticated;
create function pg_temp.key(n int) returns uuid language sql as $$ select k from keys where keys.n = $1 $$;

-- 1. Permission and flag gating.
select is((select array_agg(role_name order by role_name) from app_private.role_permissions where permission_key = 'campus_wins.recognize'), array['admin', 'moderator'], 'only moderators and admins hold campus_wins.recognize');
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', null, pg_temp.key(1))$$, 'AAW05', null, 'staff recognition is not found while its flag is off');
select throws_ok($$select * from public.search_recognition_students('Fictional')$$, 'AAW05', null, 'search is off too');
reset role;
select app_private.operator_set_feature_flag('staff_recognition', true);
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal1');
set local role authenticated;
select throws_ok($$select * from public.list_staff_recognitions()$$, '42501', null, 'moderators need AAL2');
reset role;
select pg_temp.as_user(pg_temp.uid(8)::text, 'aal2');
set local role authenticated;
select throws_ok($$select * from public.list_staff_recognitions()$$, '42501', null, 'a publisher cannot recognize');
reset role;
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(2), 'staff_effort', null, pg_temp.key(1))$$, '42501', null, 'a student cannot recognize');
select throws_ok($$select * from public.search_recognition_students('Fictional')$$, '42501', null, 'a student cannot search');
reset role;

-- 2. Search is by approved public name only.
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select is((select count(*)::int from public.search_recognition_students('Fictional V27')), 4, 'search finds students with approved names only (not staff, not unnamed)');
select is((select count(*)::int from public.search_recognition_students('Fi')), 0, 'short queries return nothing');
select is((select count(*)::int from public.search_recognition_students('v27-user')), 0, 'usernames are not searchable');

-- 3. Creation, validation, dedupe.
create temp table inv1 as select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', 'Great persistence this month', pg_temp.key(1));
grant select on inv1 to authenticated;
select is((select existing from inv1), false, 'first request creates the invitation');
select is((select existing from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', 'Great persistence this month', pg_temp.key(1))), true, 'a retry with the same key returns the same invitation');
select is((select id from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', 'Great persistence this month', pg_temp.key(1))), (select id from inv1), 'and the same id');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', null, pg_temp.key(2))$$, 'AAW13', null, 'a second open invitation for the same template is refused');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(2), 'staff_project', null, pg_temp.key(1))$$, '22023', null, 'a request key cannot be reused for another recognition');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(2), 'top3', null, pg_temp.key(3))$$, '22023', null, 'only staff templates are valid');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(2), 'staff_effort', 'see https://x.example', pg_temp.key(3))$$, 'AAW10', null, 'context text follows the plain-text rule');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(4), 'staff_effort', null, pg_temp.key(3))$$, 'AAW05', null, 'a student without an approved public name cannot be recognized');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(6), 'staff_effort', null, pg_temp.key(3))$$, 'AAW05', null, 'staff cannot recognize themselves or non-students');
select lives_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_helping', null, pg_temp.key(4))$$, 'a different template is fine');
select lives_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_teamwork', null, pg_temp.key(5))$$, 'a third open invitation is fine');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_project', null, pg_temp.key(6))$$, 'AAW14', null, 'a fourth open invitation is refused');
select is((select status from public.list_staff_recognitions() where id = (select id from inv1)), 'invited', 'history shows invited');
reset role;
select is((select count(*)::int from app_private.notifications where subject_recognition_id = (select id from inv1)), 1, 'exactly one private notification per invitation');
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'an invitation is never public');
select is((select count(*)::int from public.campus_wins_public where template_key like 'staff\_%'), 0, 'no public row exists before acceptance');

-- 4. Only the recipient can answer.
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
select throws_ok($$select public.accept_staff_recognition((select id from inv1))$$, 'AAW05', null, 'another student cannot accept');
select is((select count(*)::int from public.my_staff_recognitions()), 0, 'another student does not see it');
reset role;
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select is((select count(*)::int from public.my_staff_recognitions() where state = 'invited'), 3, 'the recipient sees three invitations');
select is((select count(*)::int from public.my_notifications() where kind = 'recognition.invited' and recognition_id is not null), 3, 'and three notifications that carry the invitation id');
create temp table accepted as select public.accept_staff_recognition((select id from inv1)) as post_id;
grant select on accepted to authenticated, anon;
select ok((select post_id from accepted) is not null, 'the recipient accepts and a post is created');
select is(public.accept_staff_recognition((select id from inv1)), (select post_id from accepted), 'accepting twice is idempotent');
reset role;
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff' and description = 'Great persistence this month'), 1, 'only the accepted recognition is public, with its context');
select is((select source_kind || '/' || status from app_private.campus_wins_submissions where id = (select post_id from accepted)), 'staff/approved', 'the post is source staff');
select is((select count(*)::int from app_private.contribution_usage(pg_temp.aid(1)) where daily_used > 0), 0, 'a staff recognition does not consume the student allowance');
set local role anon;
reset role;
select app_private.operator_set_feature_flag('home_wins_preview', true);
set local role anon;
select is((select count(*)::int from public.public_campus_wins_v4(null, 'all', null) where source_kind = 'staff'), 1, 'the three-lane feed carries the accepted recognition');
select is((select count(*)::int from public.public_campus_wins_v4(null, 'staff', null)), 1, 'the staff source filter returns it');
select is((select count(*)::int from public.public_campus_wins_v4(null, 'student', null) where source_kind = 'staff'), 0, 'the student filter does not');
select is((select count(*)::int from public.public_campus_wins_home() where source_kind = 'staff'), 1, 'the home preview can show it');
select is((select count(*)::int from public.public_campus_win((select post_id from accepted))), 1, 'the direct post resolves');
reset role;

-- 5. Decline stays private and cannot be undone by a late accept.
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select is(public.decline_staff_recognition((select id from public.my_staff_recognitions() where template_key = 'staff_helping')), true, 'the recipient declines');
select throws_ok($$select public.accept_staff_recognition((select id from public.my_staff_recognitions() where template_key = 'staff_helping' limit 1))$$, 'AAW05', null, 'a declined invitation cannot be accepted');
reset role;
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select is((select status from public.list_staff_recognitions() where template_key = 'staff_helping'), 'closed', 'staff only see "closed" for a declined invitation');
reset role;
select is((select count(*)::int from app_private.notifications where kind = 'recognition.invited' and subject_recognition_id = (select id from app_private.staff_recognitions where template_key = 'staff_helping') and read_at is null), 0, 'the answered invitation is marked read for the student');

-- 6. Staff withdrawal hides the post everywhere; a second withdrawal is refused.
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select is(public.withdraw_staff_recognition((select id from inv1)), true, 'staff can withdraw an accepted recognition');
select throws_ok($$select public.withdraw_staff_recognition((select id from inv1))$$, 'AAW04', null, 'withdrawing twice is refused');
select is((select status from public.list_staff_recognitions() where id = (select id from inv1)), 'withdrawn', 'history shows withdrawn');
reset role;
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'a withdrawn recognition is not visible');
select is((select count(*)::int from public.campus_wins_public where post_id = (select post_id from accepted)), 0, 'its public row is removed');

-- 7. Recipient revoke works even with the flag off; flag off hides accepted posts without deleting them.
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
create temp table inv2 as select id from public.my_staff_recognitions() limit 0;
reset role;
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
create temp table inv3 as select * from public.create_staff_recognition(pg_temp.aid(3), 'staff_initiative', null, pg_temp.key(7));
grant select on inv3 to authenticated;
reset role;
select pg_temp.as_user(pg_temp.uid(3)::text);
set local role authenticated;
select public.accept_staff_recognition((select id from inv3));
reset role;
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 1, 'a second accepted recognition is visible');
select app_private.operator_set_feature_flag('staff_recognition', false);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'staff recognition off: it leaves every surface');
select pg_temp.as_user(pg_temp.uid(3)::text);
set local role authenticated;
select is((select count(*)::int from public.my_staff_recognitions() where state = 'accepted'), 1, 'the recipient can still see (and remove) it');
select is(public.revoke_staff_recognition((select id from inv3)), true, 'the recipient can revoke with the flag off');
reset role;
select app_private.operator_set_feature_flag('staff_recognition', true);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'a revoked recognition never returns');

-- 8. Suspension hides a recipient's accepted recognition.
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
create temp table inv5 as select * from public.create_staff_recognition(pg_temp.aid(5), 'staff_competition', null, pg_temp.key(8));
grant select on inv5 to authenticated;
reset role;
select pg_temp.as_user(pg_temp.uid(5)::text);
set local role authenticated;
select public.accept_staff_recognition((select id from inv5));
reset role;
update app_private.accounts set status = 'suspended' where id = pg_temp.aid(5);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'a suspended recipient disappears from every surface');
update app_private.accounts set status = 'active' where id = pg_temp.aid(5);

-- 9. Expiry: an overdue invitation cannot be accepted and is swept.
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
create temp table inv2b as select * from public.create_staff_recognition(pg_temp.aid(2), 'staff_engagement', null, pg_temp.key(9));
grant select on inv2b to authenticated;
reset role;
update app_private.staff_recognitions set created_at = now() - interval '2 minutes', expires_at = now() - interval '1 minute' where id = (select id from inv2b);
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
select throws_ok($$select public.accept_staff_recognition((select id from inv2b))$$, 'AAW05', null, 'an expired invitation cannot be accepted');
reset role;
select app_private.expire_staff_recognitions();
select is((select state from app_private.staff_recognitions where id = (select id from inv2b)), 'expired', 'the sweep marks it expired');

-- 10. Weekly prompts.
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select is((select count(*)::int from app_private.prompt_bank where active), 38, 'the curated bank has 38 prompts');
select ok(not exists (select 1 from app_private.prompt_bank where body ~ 'https?:|@|<|>'), 'no prompt contains a link, address or markup');
select is((select count(*)::int from app_private.weekly_prompt_at()), 1, 'a prompt is in force by rotation when nothing is scheduled');
select is((select prompt_key from app_private.weekly_prompt_at('2026-12-09 10:00+00')), (select prompt_key from app_private.weekly_prompt_at('2026-12-07 00:30+00')), 'every moment in one Monday-based local week selects the same prompt');
select is((select origin from app_private.weekly_prompt_at()), 'rotation', 'origin is rotation by default');
insert into app_private.teaching_terms (label, start_date, end_date) values ('Fictional term', '2027-01-04', '2027-03-26');
select is((select count(*)::int from app_private.weekly_prompt_at('2026-12-09 10:00+00')), 0, 'outside every configured term there is no prompt');
select is((select count(*)::int from app_private.weekly_prompt_at('2027-01-06 10:00+00')), 1, 'inside a term there is one');
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select throws_ok($$select public.save_teaching_term('x', '2027-01-04', '2027-03-26')$$, '42501', null, 'a moderator cannot manage teaching terms (admin only)');
select is((select count(*)::int from public.list_prompt_bank()), 38, 'moderators can read the bank');
reset role;

select * from finish();
rollback;
