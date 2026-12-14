-- Arena: Rise. Fictional records only.
begin;
set local search_path = public, extensions;
select no_plan();

-- 1 admin, 2 publisher, 3 moderator, 4-7 students.
create function pg_temp.uid(n int) returns text language sql as $$ select '10000000-0000-4000-8000-0000000000c' || n $$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000c' || n)::uuid $$;
create function pg_temp.as_user(n int, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n), true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select pg_temp.uid(n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fictional-v30-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 7) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), pg_temp.uid(n)::uuid, 'active', false, 'Fictional V30 ' || n from generate_series(1, 7) as n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'fictional-v30-' || n, 'fictional-v30-' || n || '@example.test' from generate_series(1, 7) as n;
insert into app_private.account_role_grants (account_id, role_name)
select pg_temp.aid(n), (array['admin', 'publisher', 'moderator', 'student', 'student', 'student', 'student'])[n] from generate_series(1, 7) as n;
update app_private.student_feature_controls set student_sign_in = true;
update app_private.runtime_controls set allow_fictional_account_lifecycle = true;

-- ---------------------------------------------------------------------------
-- Closed by default, and to every role.
select is((select count(*)::int || '/' || count(*) filter (where enabled)::int from app_private.feature_flags where flag_key like 'rise\_%'),
  '5/0', 'five Rise switches, all off');
select is((select count(*)::int from pg_class where relnamespace = 'app_private'::regnamespace and relkind = 'r' and relname like 'rise\_%'
  and not (relrowsecurity and relforcerowsecurity)), 0, 'every Rise table has forced RLS');
select is((select count(*)::int from pg_policies where tablename like 'rise\_%'), 0, 'no policy opens a Rise table');
select is((select count(*)::int from pg_class as c, unnest(array['anon', 'authenticated', 'service_role']) as r,
  unnest(array['select', 'insert', 'update', 'delete', 'truncate']) as p
  where c.relnamespace = 'app_private'::regnamespace and c.relkind = 'r' and c.relname like 'rise\_%' and has_table_privilege(r, c.oid, p)),
  0, 'no browser or service role holds any table privilege');
select is((select count(*)::int from pg_proc as f, unnest(array['anon', 'service_role']) as r
  where f.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and (f.proname like '%rise%')
    and has_function_privilege(r, f.oid, 'execute')), 0, 'anon and service_role can execute no Rise function');
select is((select count(*)::int from pg_proc where pronamespace = 'app_private'::regnamespace and proname like '%rise%'
  and has_function_privilege('authenticated', oid, 'execute')), 0, 'authenticated can execute no private Rise function');
select is((select count(*)::int from pg_proc where pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and proname like '%rise%'
  and prosecdef and not coalesce(proconfig @> array['search_path=""'], false)), 0, 'every definer function pins an empty search_path');

-- The API connection loads safeupdate, which refuses UPDATE or DELETE without WHERE.
select is((select count(*)::int from pg_proc as f
  cross join lateral regexp_matches(f.prosrc, '(?:^|\n)\s*((?:update|delete from)\s[^;]*;)', 'gi') as statement(found)
  where f.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and f.proname like '%rise%'
    and statement.found[1] !~* '\mwhere\M'), 0, 'no Rise function updates or deletes without WHERE');

select pg_temp.as_user(4, 'aal1');
select throws_ok('select public.my_rise()', 'AAI12', null, 'student view is off by default');

-- ---------------------------------------------------------------------------
-- Staff permissions.
select pg_temp.as_user(4, 'aal1');
select throws_ok('select public.rise_staff_overview()', '42501', null, 'a student is not staff');
select pg_temp.as_user(1, 'aal1');
select throws_ok('select public.rise_staff_overview()', '42501', null, 'staff need AAL2');
select pg_temp.as_user(3);
select throws_ok('select public.rise_staff_overview()', '42501', null, 'a moderator has no Rise permission');

create temp table weeks_json as select jsonb_agg(jsonb_build_object('week', n, 'teaching', true, 'opportunities', jsonb_build_array('quiz'))) as j
from generate_series(1, 10) as n;
select pg_temp.as_user(2);
select throws_ok('select public.rise_create_season(''v30-a'', ''Fictional A'', ''sessions'', true, (select j from weeks_json))',
  '42501', null, 'a publisher cannot configure seasons');
select pg_temp.as_user(1);
select throws_ok('select public.rise_staff_overview()', 'AAI01', null, 'the staff surface is closed while imports are off');
select throws_ok('select public.rise_create_season(''v30-a'', ''Fictional A'', ''sessions'', true, (select j from weeks_json))',
  'AAI01', null, 'so is season configuration');
select app_private.operator_set_feature_flag('rise_import', true);
create temp table s as select public.rise_create_season('v30-a', 'Fictional A', 'sessions', true, (select j from weeks_json)) as id;
select is((select count(*)::int from app_private.rise_season_rewards where season_id = (select id from s)), 10, 'ten default rewards');

create temp table real_season as select public.rise_create_season('v30-real', 'Fictional real', 'weekly', false, (select j from weeks_json)) as id;
select throws_ok('select public.rise_set_season_status((select id from real_season), null, ''open'')', 'AAI10', null,
  'a real season cannot open without policy and artwork approval');
-- Every part of the approval is required: the policy and all ten rewards, titles included.
select app_private.operator_approve_rise_policy('rise-provisional', 2, 'TEST ONLY');
select throws_ok('select public.rise_set_season_status((select id from real_season), null, ''open'')', 'AAI10', null,
  'policy approval alone is not enough');
select app_private.operator_approve_rise_artwork(item_key, 'TEST ONLY') from app_private.rise_catalogue where item_key <> 'rise.title.kickoff';
select throws_ok('select public.rise_set_season_status((select id from real_season), null, ''open'')', 'AAI10', null,
  'one unapproved title reward still blocks a real season');
select app_private.operator_approve_rise_artwork('rise.title.kickoff', 'TEST ONLY');
select lives_ok('select public.rise_set_season_status((select id from real_season), null, ''open'')',
  'with the policy and all ten rewards approved, a real season can open');
select public.rise_set_season_status((select id from real_season), null, 'closed');
delete from app_private.rise_policy_approvals;
delete from app_private.rise_artwork_approvals;
update app_private.runtime_controls set allow_fictional_account_lifecycle = false;
select throws_ok('select public.rise_set_season_status((select id from s), null, ''open'')', 'AAI10', null,
  'a synthetic season cannot open where fictional data is not allowed');
update app_private.runtime_controls set allow_fictional_account_lifecycle = true;

-- ---------------------------------------------------------------------------
-- Editing a draft season's weeks: shorten, lengthen, breaks and refusals.
create temp table d as select public.rise_create_season('v30-draft', 'Fictional draft', 'weekly', true, (select j from weeks_json)) as id;
create function pg_temp.draft_rev() returns bigint language sql as $$ select revision from app_private.rise_seasons where id = (select id from d) $$;
create function pg_temp.draft_weeks() returns text language sql as $$
  select string_agg(week_no || case when teaching then '' else 'b' end, ',' order by week_no)
  from app_private.rise_season_weeks where season_id = (select id from d) $$;
select is(public.rise_save_weeks((select id from d), pg_temp.draft_rev(),
  '[{"week":1,"teaching":true},{"week":2,"teaching":false},{"week":3,"teaching":true,"label":"Fictional three","opportunities":["workshop","quiz","quiz"]}]'), 0,
  'a draft calendar can be shortened');
select is(pg_temp.draft_weeks(), '1,2b,3', 'removed weeks are gone and breaks are kept');
select is((select array_to_string(opportunities, ',') || '/' || label from app_private.rise_season_weeks where season_id = (select id from d) and week_no = 3),
  'quiz,workshop/Fictional three', 'activities are de-duplicated and the label kept');
select is(public.rise_save_weeks((select id from d), pg_temp.draft_rev(),
  '[{"week":1,"teaching":true},{"week":2,"teaching":true},{"week":3,"teaching":true},{"week":4,"teaching":true}]'), 0, 'and lengthened again');
select is(pg_temp.draft_weeks(), '1,2,3,4', 'a break can become a teaching week');
select throws_ok($$select public.rise_save_weeks((select id from d), 1, '[{"week":1,"teaching":true}]')$$, 'AAI02', null, 'an out-of-date screen is refused');
select throws_ok($$select public.rise_save_weeks((select id from d), pg_temp.draft_rev(), '[]')$$, '22023', null, 'at least one week');
select throws_ok($$select public.rise_save_weeks((select id from d), pg_temp.draft_rev(), '[{"week":1,"teaching":true},{"week":1,"teaching":false}]')$$, '22023', null, 'no duplicate weeks');
select throws_ok($$select public.rise_save_weeks((select id from d), pg_temp.draft_rev(), '[{"week":61,"teaching":true}]')$$, '22023', null, 'within sixty weeks');
select throws_ok($$select public.rise_save_weeks((select id from d), pg_temp.draft_rev(), '[{"week":1}]')$$, '22023', null, 'teaching or break must be said');
select is(pg_temp.draft_weeks(), '1,2,3,4', 'a refused save changes nothing');
select pg_temp.as_user(2);
select throws_ok($$select public.rise_save_weeks((select id from d), pg_temp.draft_rev(), '[{"week":1,"teaching":true}]')$$, '42501', null, 'a publisher cannot edit weeks');
select pg_temp.as_user(1);

-- ---------------------------------------------------------------------------
-- Imports.
create function pg_temp.preview(p_kind text, p_rows jsonb, p_mode text default 'patch', p_weeks int[] default null) returns jsonb
language sql as $$
  select public.rise_preview_import((select id from s), p_kind, p_mode, p_weeks, md5(p_rows::text) || md5(p_kind), p_rows)
$$;
create function pg_temp.import(p_kind text, p_rows jsonb, p_ack int default 0, p_reason text default null) returns jsonb language plpgsql as $$
declare preview jsonb := pg_temp.preview(p_kind, p_rows);
begin
  return public.rise_commit_import((preview ->> 'previewId')::uuid, p_ack, p_reason)
    || jsonb_build_object('preview', preview);
end $$;
create function pg_temp.roster(n int, p_ref text, p_from int default 1) returns jsonb language sql as $$
  select jsonb_build_object('season_id', 'v30-a', 'student_ref', p_ref, 'username', 'fictional-v30-' || n,
    'from_week', p_from::text, 'to_week', '') $$;
-- One student's five sessions of a week: the first p_attended attended.
create function pg_temp.week(p_week int, p_ref text, p_attended int, p_reason text default '') returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('season_id', 'v30-a', 'teaching_week', p_week::text, 'session_id', 'w' || p_week || '-' || i,
    'student_ref', p_ref, 'status', case when i <= p_attended then 'attended' else 'absent' end, 'correction_reason', p_reason))
  from generate_series(1, 5) as i $$;

select pg_temp.as_user(2);
select throws_ok($$select pg_temp.preview('roster', jsonb_build_array(pg_temp.roster(4, 'stu-a')))$$, '42501', null,
  'a publisher cannot change who takes part');
select pg_temp.as_user(1);

create temp table bad as select pg_temp.preview('roster', jsonb_build_array(
  pg_temp.roster(4, 'stu-a'), pg_temp.roster(3, 'stu-x'), pg_temp.roster(5, '20241234'), pg_temp.roster(6, 'stu-a'),
  pg_temp.roster(7, 'stu-d') || '{"extra": "x"}', jsonb_build_object('season_id', 'other') )) as j;
select is((select j -> 'errors' from bad), '[{"row": 2, "code": "reference_conflict"}, {"row": 3, "code": "unknown_student"},
  {"row": 4, "code": "bad_reference"}, {"row": 5, "code": "reference_conflict"}, {"row": 6, "code": "bad_row"}, {"row": 7, "code": "bad_row"}]'::jsonb,
  'every bad row is reported by number and code');
select ok((select j::text not like '%fictional-v30%' and j::text not like '%20000000-%' from bad), 'no username or account id is echoed');
select throws_ok($$select public.rise_commit_import(((select j from bad) ->> 'previewId')::uuid, 0, null)$$, 'AAI03', null,
  'a file with errors cannot be committed');

select is(pg_temp.import('roster', jsonb_build_array(pg_temp.roster(4, 'stu-a'), pg_temp.roster(5, 'stu-b'), pg_temp.roster(6, 'stu-c'))) ->> 'status',
  'complete', 'roster committed');
select is(pg_temp.import('roster', jsonb_build_array(pg_temp.roster(4, 'stu-a'), pg_temp.roster(5, 'stu-b'), pg_temp.roster(6, 'stu-c'))) ->> 'status',
  'no_change', 'the identical roster changes nothing');
select is(pg_temp.import('schedule', (select jsonb_agg(jsonb_build_object('season_id', 'v30-a', 'teaching_week', w::text,
  'session_id', 'w' || w || '-' || i, 'course_ref', 'c1', 'cancelled', 'no')) from generate_series(1, 10) w, generate_series(1, 5) i)) ->> 'status',
  'complete', 'schedule committed');
select is(pg_temp.import('enrolment', (select jsonb_agg(jsonb_build_object('season_id', 'v30-a', 'student_ref', ref, 'course_ref', 'c1',
  'from_week', '1', 'to_week', '10')) from unnest(array['stu-a', 'stu-b', 'stu-c']) ref)) ->> 'status', 'complete', 'enrolment committed');
select throws_ok($$select pg_temp.preview('sessions', pg_temp.week(1, 'stu-a', 5))$$, 'AAI07', null, 'no attendance before the season opens');
select throws_ok($$select pg_temp.preview('weekly', '[{}]')$$, 'AAI07', null, 'one season uses one attendance contract');

select is(public.rise_set_season_status((select id from s), null, 'open'), 3, 'season opened, processing still to do');
select is((select count(*)::int from app_private.rise_reconcile_queue), 3, 'progression is off: work waits in the queue');
select app_private.operator_set_feature_flag('rise_progression', true);
select is(public.rise_process_season((select id from s)), 0, 'the queue is processed once progression is on');
select app_private.operator_set_feature_flag('rise_rewards', true);

-- Week 1: a all, b four, c nothing yet, plus an unknown reference.
select throws_ok($$select pg_temp.import('sessions', pg_temp.week(1, 'ghost', 5))$$, 'AAI04', null, 'unmatched rows must be acknowledged');
create temp table first_import as select pg_temp.import('sessions',
  pg_temp.week(1, 'stu-a', 5) || pg_temp.week(1, 'stu-b', 4) || pg_temp.week(1, 'ghost', 5), 5) as j;
select is((select j -> 'preview' ->> 'unmatchedRows' from first_import), '5', 'unmatched rows are counted');
select is((select count(*)::int from app_private.rise_records), 10, 'unmatched rows create nothing');
select is((select count(*)::int from app_private.rise_student_refs), 3, 'no reference is invented');
select is((select coalesce(sum(delta), 0)::int from app_private.rise_xp_ledger), 0, 'attendance XP waits for finalisation');

select is(public.rise_week_readiness((select id from s), 1) ->> 'incomplete', '1', 'one participant has no data');
select throws_ok($$select public.rise_finalize_week((select id from s), null, 1, 0)$$, 'AAI09', null, 'the incomplete count must be confirmed');
select throws_ok($$select public.rise_finalize_week((select id from s), null, 2, 3)$$, 'AAI09', null, 'a week with no data cannot be finalised');
select is(public.rise_finalize_week((select id from s), null, 1, 1), 0, 'week 1 finalised');
select is((select string_agg(xp::text, ',' order by account_id) from app_private.rise_season_progress), '100,80,0', 'XP per student');
select is((select status from app_private.rise_week_progress where account_id = pg_temp.aid(6) and week_no = 1), 'pending',
  'missing data is pending, never absent');

create temp table ledger_before as select count(*)::int as n from app_private.rise_xp_ledger;
select is(pg_temp.import('sessions', pg_temp.week(1, 'stu-a', 5)) ->> 'status', 'no_change', 'an identical import is a no-op');
select is(public.rise_recalculate_season((select id from s)), 0, 'recalculation runs');
select is((select count(*)::int from app_private.rise_xp_ledger), (select n from ledger_before), 'and appends nothing');

-- Stale preview: another commit in between.
create temp table stale as select pg_temp.preview('sessions', pg_temp.week(2, 'stu-a', 5)) as j;
select pg_temp.as_user(2);
select is(pg_temp.import('sessions', pg_temp.week(2, 'stu-b', 5)) ->> 'status', 'complete', 'a publisher may load attendance');
select pg_temp.as_user(1);
select throws_ok($$select public.rise_commit_import(((select j from stale) ->> 'previewId')::uuid, 0, null)$$, 'AAI02', null,
  'a preview taken before another commit is refused');
select pg_temp.as_user(2);
select throws_ok($$select public.rise_commit_import(((select j from stale) ->> 'previewId')::uuid, 0, null)$$, 'AAI02', null,
  'another staff member cannot commit your preview');
select pg_temp.as_user(1);

-- Weeks 2-4 at full attendance for a.
select is(pg_temp.import('sessions', pg_temp.week(2, 'stu-a', 5) || pg_temp.week(3, 'stu-a', 5) || pg_temp.week(4, 'stu-a', 5)
  || pg_temp.week(3, 'stu-b', 5) || pg_temp.week(4, 'stu-b', 5)) ->> 'status', 'complete', 'weeks 2 to 4 loaded');
select is(public.rise_finalize_week((select id from s), null, 2, 1) + public.rise_finalize_week((select id from s), null, 3, 1)
  + public.rise_finalize_week((select id from s), null, 4, 1), 0, 'weeks 2 to 4 finalised');
select is((select xp || '/' || target || '/' || tiers_reached from app_private.rise_season_progress where account_id = pg_temp.aid(4)),
  '400/800/5', 'half the season target is five tiers');
select is((select count(*)::int from app_private.rise_entitlements where account_id = pg_temp.aid(4) and revoked_at is null), 5, 'five items');
select is((select count(*)::int from app_private.rise_unlock_receipts where account_id = pg_temp.aid(4)), 5, 'five receipts');
select ok(exists (select 1 from app_private.rise_account_achievements where account_id = pg_temp.aid(4) and achievement_key = 'momentum-4'),
  'four weeks in a row is an achievement');

-- ---------------------------------------------------------------------------
-- The student view and equipping.
select app_private.operator_set_feature_flag('rise_student_view', true);
select app_private.operator_set_feature_flag('rise_notifications', true);
select pg_temp.as_user(4, 'aal1');
create temp table mine as select public.my_rise() as j;
select is((select j -> 'progress' ->> 'tier' from mine), '5', 'own tier');
select is((select j ->> 'lifetimeXp' from mine), '400', 'lifetime XP');
select is((select jsonb_array_length(j -> 'receipts') from mine), 5, 'five reveals waiting');
select ok((select j::text !~* '(attended|absent|eligible|percent|session|student_ref|stu-|20000000-|10000000-|fictional-v30|"target"|attendanceXp)' from mine),
  'the projection carries no register detail, reference, identifier or target');
select is((select array(select jsonb_object_keys(j -> 'progress') order by 1) from mine),
  array['awaitingVerification', 'complete', 'correctedAt', 'momentum', 'tier', 'updatedAt', 'xp', 'xpToNextTier'], 'progress keys are fixed');
select lives_ok($$select public.rise_equip('title', 'rise.title.kickoff')$$, 'an owned title can be equipped');
select lives_ok($$select public.rise_equip('frame', 'rise.frame.relay')$$, 'an owned frame can be equipped');
select throws_ok($$select public.rise_equip('scene', 'rise.scene.the-summit')$$, 'AAC01', null, 'a locked item cannot be equipped');
select throws_ok($$select public.rise_equip('emblem', 'rise.title.kickoff')$$, 'AAC01', null, 'nor an owned item in the wrong slot');
select throws_ok($$insert into app_private.rise_loadouts (account_id, slot, item_key) values (pg_temp.aid(5), 'scene', 'rise.scene.the-summit')$$,
  'AAC01', null, 'the table itself refuses an unowned item');
select is((select public.rise_acknowledge_receipts(array(select (r ->> 'id')::uuid from jsonb_array_elements((select j -> 'receipts' from mine)) r))), 5, 'seen');
select is((select public.rise_acknowledge_receipts(array(select (r ->> 'id')::uuid from jsonb_array_elements((select j -> 'receipts' from mine)) r))), 0,
  'acknowledging again changes nothing');
select is(jsonb_array_length(public.my_rise() -> 'owned'), 5, 'seeing a reveal never removes the item');
-- Journey: thresholds come from the policy; a change is noted only when progress moves.
create temp table journey as select public.rise_journey() as j;
select is((select jsonb_array_length(j -> 'thresholds') from journey), 10, 'ten tier thresholds');
select ok((select (j -> 'change') = 'null'::jsonb from journey), 'a first look notes no change');
select ok((public.rise_journey() -> 'change') = 'null'::jsonb, 'looking again notes nothing: visits are not tracked');
update app_private.rise_student_marks set xp = xp + 1 where account_id = pg_temp.aid(4);
select ok((public.rise_journey() -> 'change' ->> 'previousXp') is not null, 'a moved total is noted');
select is((select count(*)::int from app_private.rise_student_marks), 1, 'one mark per student and season, only the caller');
select pg_temp.as_user(1);
select throws_ok('select public.rise_journey()', '42501', null, 'staff have no student journey');
select pg_temp.as_user(4, 'aal1');
select pg_temp.as_user(5, 'aal1');
select is((select public.rise_acknowledge_receipts(array(select id from app_private.rise_unlock_receipts where account_id = pg_temp.aid(4)))), 0,
  'another student cannot acknowledge them');

select ok((public.my_rise() -> 'loadout') = '{}'::jsonb, 'and sees only their own loadout');

-- A second, independent source for the frame.
select app_private.operator_grant_rise_item('fictional-v30-4', 'rise.frame.relay', 'workshop:fictional-1');

-- ---------------------------------------------------------------------------
-- Corrections.
select pg_temp.as_user(2);
select is(pg_temp.preview('sessions', pg_temp.week(4, 'stu-a', 0)) -> 'errors' -> 0 ->> 'code', 'reason_required',
  'changing verified attendance needs a reason');
create temp table correction as select pg_temp.preview('sessions', pg_temp.week(4, 'stu-a', 0, 'register_error')) as j;
select is((select j -> 'impact' ->> 'tiersDown' from correction), '1', 'the preview shows the tier that would be lost');
select is((select xp from app_private.rise_season_progress where account_id = pg_temp.aid(4)), 400, 'a preview changes nothing');
select throws_ok($$select public.rise_commit_import(((select j from correction) ->> 'previewId')::uuid, 0, null)$$, 'AAI06', null,
  'a publisher cannot change verified data');
select pg_temp.as_user(1);
select is(pg_temp.import('sessions', pg_temp.week(4, 'stu-a', 0, 'register_error')) ->> 'status', 'complete', 'an administrator can');
select is((select xp || '/' || tiers_reached from app_private.rise_season_progress where account_id = pg_temp.aid(4)), '300/4', 'recalculated');
select ok(exists (select 1 from app_private.rise_xp_ledger where account_id = pg_temp.aid(4) and reason = 'correction' and delta = -100),
  'the ledger records the correction');
select ok((select corrected_at is not null from app_private.rise_season_progress where account_id = pg_temp.aid(4)), 'the student is told');
select ok(app_private.rise_owns(pg_temp.aid(4), 'rise.frame.relay'), 'the item stays owned through its other source');
select ok(exists (select 1 from app_private.rise_loadouts where account_id = pg_temp.aid(4) and slot = 'frame'), 'and stays equipped');
select app_private.operator_grant_rise_item('fictional-v30-4', 'rise.frame.relay', 'workshop:fictional-1', true);
select ok(not app_private.rise_owns(pg_temp.aid(4), 'rise.frame.relay'), 'revoking the last source removes it');
select ok(not exists (select 1 from app_private.rise_loadouts where account_id = pg_temp.aid(4) and slot = 'frame'), 'and unequips it');
select ok(exists (select 1 from app_private.rise_loadouts where account_id = pg_temp.aid(4) and slot = 'title'), 'other items are untouched');
select is((select count(*)::int from app_private.rise_record_history where account_id = pg_temp.aid(4) and reason = 'register_error'), 5,
  'history keeps what changed and why');
select throws_ok('update app_private.rise_xp_ledger set delta = 1', '42501', null, 'the ledger is append-only');
select throws_ok('delete from app_private.rise_record_history', '42501', null, 'record history is append-only');
select throws_ok('update app_private.rise_policies set version = 3', '42501', null, 'policies are immutable');

-- Restoring the data restores the item without a second receipt.
select is(pg_temp.import('sessions', pg_temp.week(4, 'stu-a', 5, 'late_evidence')) ->> 'status', 'complete', 'corrected back');
select ok(app_private.rise_owns(pg_temp.aid(4), 'rise.frame.relay'), 'owned again');
select is((select count(*)::int from app_private.rise_unlock_receipts where account_id = pg_temp.aid(4)), 5, 'no duplicate receipt');

-- Replace mode removes what the new file omits.
create temp table replace_preview as select pg_temp.preview('sessions', pg_temp.week(1, 'stu-a', 5), 'replace', array[1]) as j;
select is((select j -> 'counts' ->> 'removed' from replace_preview), '5', 'the other student''s week 1 would be removed');
select throws_ok($$select public.rise_commit_import(((select j from replace_preview) ->> 'previewId')::uuid, 0, null)$$, 'AAI06', null,
  'removal needs a reason');
select is(public.rise_commit_import(((select j from replace_preview) ->> 'previewId')::uuid, 0, 'register_error') ->> 'status', 'complete', 'removed');
select is((select status from app_private.rise_week_progress where account_id = pg_temp.aid(5) and week_no = 1), 'pending',
  'a removed record leaves the week awaiting data');

-- ---------------------------------------------------------------------------
-- Suspension holds unlocks; reactivation applies them.
update app_private.accounts set status = 'suspended' where id = pg_temp.aid(6);
select is(pg_temp.import('sessions', pg_temp.week(2, 'stu-c', 5) || pg_temp.week(3, 'stu-c', 5)) ->> 'status', 'complete', 'data still loads');
select is((select tiers_reached || ':' || unlocks_held from app_private.rise_season_progress where account_id = pg_temp.aid(6)), '3:true', 'progress is computed');
select is((select count(*)::int from app_private.rise_entitlements where account_id = pg_temp.aid(6)), 0, 'nothing is unlocked while suspended');
select pg_temp.as_user(6, 'aal1');
select throws_ok('select public.my_rise()', '42501', null, 'a suspended student cannot read');
update app_private.accounts set status = 'active' where id = pg_temp.aid(6);
select is((select count(*)::int from app_private.rise_entitlements where account_id = pg_temp.aid(6) and revoked_at is null), 3,
  'held unlocks arrive on reactivation');
select is((select unlocks_held::text from app_private.rise_season_progress where account_id = pg_temp.aid(6)), 'false', 'and are no longer held');

-- ---------------------------------------------------------------------------
-- Switching off.
select app_private.operator_set_feature_flag('rise_rewards', false);
select pg_temp.as_user(1);
select is(pg_temp.import('sessions', pg_temp.week(5, 'stu-a', 5) || pg_temp.week(6, 'stu-a', 5)
  || pg_temp.week(5, 'stu-b', 5) || pg_temp.week(6, 'stu-b', 5)) ->> 'status', 'complete', 'data loads with rewards off');
select is(public.rise_finalize_week((select id from s), null, 5, 1) + public.rise_finalize_week((select id from s), null, 6, 1), 0, 'finalised');
select is((select count(*)::int from app_private.rise_entitlements where account_id = pg_temp.aid(4) and revoked_at is null and source_kind = 'arena_pass'), 5,
  'no new items while earning is paused, none removed');
select pg_temp.as_user(4, 'aal1');
select is(public.my_rise() -> 'receipts', '[]'::jsonb, 'reveals are off with rewards');
select lives_ok($$select public.rise_equip('emblem', 'rise.emblem.spark-crest')$$, 'owned items can still be equipped');
select app_private.operator_set_feature_flag('rise_student_view', false);
select throws_ok('select public.my_rise()', 'AAI12', null, 'the view switches off');
select throws_ok($$select public.rise_equip('title', null)$$, 'AAI12', null, 'so does equipping');
select ok(app_private.rise_owns(pg_temp.aid(4), 'rise.title.kickoff'), 'ownership is unaffected by any switch');
select is((select count(*)::int from app_private.cosmetic_entitlements), 0, 'no leaderboard reward was created');
select is((select cosmetic_rewards from app_private.student_feature_controls), false, 'leaderboard rewards stay off');

-- ---------------------------------------------------------------------------
-- Closing.
select app_private.operator_set_feature_flag('rise_rewards', true);
select app_private.operator_set_feature_flag('rise_student_view', true);
select pg_temp.as_user(1);
select is(public.rise_recalculate_season((select id from s)), 0, 'recalculation grants what was missed while paused');
select ok((select count(*) > 5 from app_private.rise_entitlements where account_id = pg_temp.aid(4) and revoked_at is null), 'more items');
select is(public.rise_set_season_status((select id from s), null, 'closed'), 0, 'closed');
select is(pg_temp.import('sessions', pg_temp.week(1, 'stu-b', 4, 'late_evidence'), 0, 'late_evidence') ->> 'status', 'complete',
  'late evidence can still arrive');
select pg_temp.as_user(4, 'aal1');
select is(public.my_rise() ->> 'state', 'closed', 'closed state');
select is(jsonb_array_length(public.my_rise() -> 'history'), 1, 'season history');
select pg_temp.as_user(7, 'aal1');
select is(public.my_rise() ->> 'state', 'none', 'a student who takes no part sees an empty state');
select pg_temp.as_user(1);
select is(public.rise_set_season_status((select id from s), null, 'archived'), 0, 'archived');
select throws_ok($$select pg_temp.preview('sessions', pg_temp.week(1, 'stu-a', 1, 'register_error'))$$, 'AAI07', null,
  'an archived season takes no more imports');
select ok((public.rise_staff_overview() -> 'history')::text not like '%20000000-%', 'audit history exposes no account id');
select ok((select count(*) >= 10 from app_private.audit_events where action_key like 'rise.%'), 'staff actions are audited');

-- Retention: only abandoned previews are removed; participation is untouched.
insert into app_private.rise_import_previews (season_id, actor_account_id, kind, mode, base_revision, file_sha256, changes, summary,
  error_count, unmatched_count, has_corrections, expires_at)
select (select id from s), pg_temp.aid(1), 'weekly', 'patch', 1, repeat('a', 64), '[]', '{}', 0, 0, false, now() - interval '1 minute';
create temp table kept as select count(*) as n from app_private.rise_records;
select ok(app_private.operator_purge_expired_rise_previews() >= 1, 'expired previews are cleared');
select is((select count(*)::int from app_private.rise_import_previews where expires_at < now()), 0, 'none left');
select is((select count(*) from app_private.rise_records), (select n from kept), 'participation records are kept');
select ok((select detailed_rows > 0 from app_private.operator_rise_retention_report() where season_key = 'v30-a'), 'the report counts what is held');
select ok(not has_function_privilege('authenticated', 'app_private.operator_purge_expired_rise_previews()', 'execute'), 'only the owner purges');

select * from finish();
rollback;
