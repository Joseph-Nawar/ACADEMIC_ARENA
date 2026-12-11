-- Campus Wins Release 2, composer core: plain-text descriptions, submission limits (boundaries, pending, concurrency
-- primitives, limit changes, non-student sources), flag combinations, rollback, and moderation. Fictional records only.
begin;
set local search_path = public, extensions;
select plan(48);

create function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.day_start() returns timestamptz language sql as $$ select date_trunc('day', now() at time zone (select institution_timezone from app_private.recognition_config)) at time zone (select institution_timezone from app_private.recognition_config) $$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create function pg_temp.uid(n int) returns uuid language sql as $$ select ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-v26-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 6) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), pg_temp.uid(n), 'active', false, case when n = 4 then null else 'Fictional V26 ' || n end from generate_series(1, 6) as n;
insert into app_private.account_role_grants (account_id, role_name) select pg_temp.aid(n), 'student' from generate_series(1, 4) as n;
insert into app_private.account_role_grants (account_id, role_name) values (pg_temp.aid(5), 'moderator'), (pg_temp.aid(6), 'admin');
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'v26-user' || n, 'fictional-v26-' || n || '@example.test' from generate_series(1, 6) as n;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag('recognition_intake', true);

-- 1. Defaults and flag gating: Release 2 is off until enabled, and the legacy path is unchanged.
select is((select manual_daily_limit::int || '/' || manual_weekly_limit::int from app_private.contribution_config), '1/5', 'default limits: 1 per day, 5 per week');
select is((select count(*)::int from app_private.feature_flags where flag_key in ('wins_composer_v2', 'staff_recognition') and enabled), 0, 'both Release 2 flags are off by default');
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select throws_ok($$select public.submit_campus_win_v2('concept_clicked', 'x', null)$$, 'AAW11', null, 'the composer RPC is not found while the flag is off');
reset role;

-- 2. Text validation (database level) with the composer on.
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select is(app_private.win_text_valid('Finished my first build today'), true, 'plain text is valid');
select is(app_private.win_text_valid('<b>hi</b>'), false, 'markup is refused');
select is(app_private.win_text_valid('see https://example.com'), false, 'links are refused');
select is(app_private.win_text_valid('mail me a@b.co'), false, 'emails are refused');
select is(app_private.win_text_valid('call 0123 456 789'), false, 'phone-like runs are refused');
select is(app_private.win_text_valid('=SUM(A1)'), false, 'spreadsheet formulas are refused');
select is(app_private.normalize_win_text('  a   b '), 'a b', 'whitespace is normalized');
select throws_ok($$select app_private.clean_win_text(repeat('a', 141))$$, 'AAW10', null, 'over 140 characters is refused');
select is(app_private.clean_win_text('   '), null, 'blank text becomes null');

-- 3. Submission, snapshot of the description, pending rule.
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
create temp table first_win as select public.submit_campus_win_v2('concept_clicked', '  Recursion   finally clicked  ', null) as id;
grant select on first_win to authenticated;
reset role;
select is((select description from app_private.campus_wins_submissions where id = (select id from first_win)), 'Recursion finally clicked', 'the description is stored normalized');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, description) values ('20000000-0000-4000-8000-000000000001', 'top3', 'rejected', '<i>x</i>')$$, '23514', null, 'the table refuses markup directly');
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select throws_ok($$select public.submit_campus_win_v2('top3', null, null)$$, 'AAW01', null, 'a second pending submission is refused');
select throws_ok($$select public.submit_campus_win_v2('rank_champion', null, null)$$, '22023', null, 'a system template cannot be submitted');
select throws_ok($$select public.submit_campus_win_v2('top3', 'visit www.example.com', null)$$, 'AAW10', null, 'a link in the description is refused');
reset role;
select pg_temp.as_user(pg_temp.uid(4)::text);
set local role authenticated;
select throws_ok($$select public.submit_campus_win_v2('top3', null, null)$$, 'AAW03', null, 'a public name must be approved first');
reset role;

-- 4. Limits: the daily boundary follows the institution's local calendar day; all statuses count; resolving pending does not reset it.
reset role;
update app_private.campus_wins_submissions set status = 'rejected', moderated_at = now() where id = (select id from first_win);
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select throws_ok($$select public.submit_campus_win_v2('top3', null, null)$$, 'AAW08', null, 'the daily limit holds even after the first is resolved');
select is((select daily_used from public.my_contribution_status()), 1, 'status reports usage');
reset role;
-- Move yesterday: back-date beyond the local day boundary.
update app_private.campus_wins_submissions set created_at = pg_temp.day_start() - interval '1 second' where id = (select id from first_win);
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select is((select daily_used from public.my_contribution_status()), 0, 'a submission one second before local midnight does not count today');
create temp table second_win as select public.submit_campus_win_v2('top3', null, null) as id;
reset role;
update app_private.campus_wins_submissions set created_at = pg_temp.day_start() where id = (select id from second_win);
select is((select daily_used from app_private.contribution_usage(pg_temp.aid(1))), 1, 'a submission at local midnight counts today');
select app_private.operator_set_contribution_limits(2, 5);
select is((select manual_daily_limit::int from app_private.contribution_config), 2, 'an operator can raise the daily limit');
select is((select count(*)::int from app_private.audit_events where action_key = 'campus_wins.limits_changed'), 1, 'the change is audited');
update app_private.campus_wins_submissions set status = 'rejected', moderated_at = now() where id = (select id from second_win);
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2('helped', null, null)$$, 'the raised limit allows another');
reset role;
select throws_ok($$select app_private.apply_contribution_limits(null, 0, 5)$$, '22023', null, 'a zero daily limit is refused');
select throws_ok($$select app_private.apply_contribution_limits(null, 3, 2)$$, '22023', null, 'weekly may not be below daily');

-- 5. Non-student sources never consume the allowance.
insert into app_private.reward_periods (id, period_key, source_kind, label) values ('41000000-0000-4000-8000-0000000000e1', '2026-27:v26-e1', 'academic_rank', 'Week 1');
insert into app_private.achievements (id, account_id, period_id, kind, entitled_tier, effective_tier, state, first_earned_at)
  values ('42000000-0000-4000-8000-0000000000e1', pg_temp.aid(2), '41000000-0000-4000-8000-0000000000e1', 'academic_rank', 'champion', 'champion', 'active', now());
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, moderated_at, public_author_name, source_achievement_id, achievement_tier, period_label)
  values (pg_temp.aid(2), 'rank_champion', 'approved', 'system', now(), 'Fictional V26 2', '42000000-0000-4000-8000-0000000000e1', 'champion', 'Week 1');
select is((select daily_used + weekly_used from app_private.contribution_usage(pg_temp.aid(2))), 0, 'a system celebration does not count as a manual contribution');
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2('top3', null, null)$$, 'the student can still share today');
reset role;

-- 6. Legacy path while Composer V2 is off is unchanged (weekly seven-day rule, legacy templates only).
select app_private.operator_set_feature_flag('wins_composer_v2', false);
select pg_temp.as_user(pg_temp.uid(3)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win('workshop')$$, 'legacy submission works with the composer off');
select throws_ok($$select public.submit_campus_win_v2('workshop', null, null)$$, 'AAW11', null, 'the composer RPC stays closed');
reset role;

-- 7. Rollback: with the composer off, new-category posts and descriptions disappear from the visibility contract.
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
reset role;
update app_private.campus_wins_submissions set status = 'rejected', moderated_at = now() where owner_account_id = pg_temp.aid(2) and source_kind = 'student';
update app_private.campus_wins_submissions set created_at = pg_temp.day_start() - interval '2 hours' where owner_account_id = pg_temp.aid(2) and source_kind = 'student';
select pg_temp.as_user(pg_temp.uid(2)::text);
set local role authenticated;
create temp table described_win as select public.submit_campus_win_v2('concept_clicked', 'Shared note about recursion', null) as id;
grant select on described_win to authenticated;
reset role;
create temp table legacy_pending as select id from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(3) and status = 'pending';
grant select on legacy_pending to authenticated;
select pg_temp.as_user(pg_temp.uid(5)::text, 'aal2');
set local role authenticated;
select public.moderate_campus_win((select id from described_win), 'approved', null, false);
select public.moderate_campus_win((select id from legacy_pending), 'approved', null);
reset role;
select is((select description from app_private.visible_campus_wins where template_key = 'concept_clicked'), 'Shared note about recursion', 'composer on: an approved description is visible');
select is((select count(*)::int from app_private.visible_campus_wins where template_key = 'workshop'), 1, 'composer on: a legacy-template post is visible');
select app_private.operator_set_feature_flag('wins_composer_v2', false);
select is((select count(*)::int from app_private.visible_campus_wins where template_key = 'concept_clicked'), 0, 'composer off: new-template posts leave every surface');
select is((select count(*)::int from app_private.visible_campus_wins where template_key = 'workshop'), 1, 'composer off: legacy posts remain');
select is((select count(*)::int from app_private.visible_campus_wins where description is not null), 0, 'composer off: no description is ever visible');
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select is((select count(*)::int from app_private.visible_campus_wins where template_key = 'concept_clicked'), 1, 'composer on again: the post returns unchanged');

-- 8. Pending and rejected text is never public.
select is((select count(*)::int from app_private.visible_campus_wins where description is not null and post_id not in (select id from app_private.campus_wins_submissions where status = 'approved')), 0, 'only approved descriptions are visible');
select is(has_table_privilege('anon', 'app_private.campus_wins_submissions', 'select'), false, 'anon cannot read submissions');
select is(has_table_privilege('authenticated', 'app_private.campus_wins_submissions', 'select'), false, 'authenticated cannot read submissions');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'campus_wins_public' and column_name = 'description'), 0, 'the public projection table has no description column');

-- 9. Moderation: reason codes, template-only approval, and permission.
select pg_temp.as_user(pg_temp.uid(5)::text, 'aal2');
set local role authenticated;
select is((select count(*)::int from public.list_campus_win_moderation('approved') where description is not null), 1, 'the moderator sees the full description');
select throws_ok($$select public.moderate_campus_win('00000000-0000-4000-8000-000000000000', 'approved', 'private_info', false)$$, '22023', null, 'an approval cannot carry a rejection reason');
reset role;
select pg_temp.as_user(pg_temp.uid(5)::text, 'aal1');
set local role authenticated;
select throws_ok($$select public.list_campus_win_moderation('pending')$$, '42501', null, 'AAL1 staff cannot moderate');
reset role;
select pg_temp.as_user(pg_temp.uid(1)::text);
set local role authenticated;
select throws_ok($$select public.list_campus_win_moderation('pending')$$, '42501', null, 'a student cannot moderate');
select throws_ok($$select public.set_contribution_limits(3, 5)$$, '42501', null, 'a student cannot change limits');
reset role;
select pg_temp.as_user(pg_temp.uid(5)::text, 'aal2');
set local role authenticated;
select throws_ok($$select public.set_contribution_limits(3, 5)$$, '42501', null, 'a moderator cannot change limits');
reset role;
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select lives_ok($$select public.set_contribution_limits(1, 5)$$, 'an admin at AAL2 can change limits');
reset role;

select * from finish();
rollback;
