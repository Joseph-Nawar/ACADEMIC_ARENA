-- Campus Wins Release 2 hardening: recognition cooldown from the acceptance time, decline-spam bounds that never reveal a
-- decline, request-key idempotency, flag combinations, prompt attribution and the true prompt-conversion measure. Fictional records only.
begin;
set local search_path = public, extensions;
select plan(60);

create function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create function pg_temp.uid(n int) returns uuid language sql as $$ select ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create temp table keys as select n, ('60000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid as k from generate_series(1, 40) as n;
grant select on keys to authenticated;
create function pg_temp.key(n int) returns uuid language sql as $$ select k from keys where keys.n = $1 $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-v29-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 16) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), pg_temp.uid(n), 'active', false, 'Fictional V29 ' || n from generate_series(1, 16) as n;
insert into app_private.account_role_grants (account_id, role_name) select pg_temp.aid(n), 'student' from generate_series(1, 16) as n where n not in (6, 7, 8);
insert into app_private.account_role_grants (account_id, role_name) values (pg_temp.aid(6), 'moderator'), (pg_temp.aid(7), 'admin'), (pg_temp.aid(8), 'moderator');
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'v29-user' || n, 'fictional-v29-' || n || '@example.test' from generate_series(1, 16) as n;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag('recognition_intake', true);
select app_private.operator_set_feature_flag('notifications', true);
select app_private.operator_set_feature_flag('staff_recognition', true);

-- Helpers that act as a role and return the single value asked for.
create function pg_temp.invite(p_staff int, p_student int, p_template text, p_key int, p_note text default null) returns uuid language plpgsql as $$
declare r uuid;
begin
  perform pg_temp.as_user(pg_temp.uid(p_staff)::text, 'aal2');
  set local role authenticated;
  select id into r from public.create_staff_recognition(pg_temp.aid(p_student), p_template, p_note, pg_temp.key(p_key));
  reset role;
  return r;
end $$;
create function pg_temp.answer(p_student int, p_fn text, p_id uuid) returns void language plpgsql as $$
begin
  perform pg_temp.as_user(pg_temp.uid(p_student)::text);
  set local role authenticated;
  if p_fn = 'accept' then perform public.accept_staff_recognition(p_id);
  elsif p_fn = 'decline' then perform public.decline_staff_recognition(p_id);
  else perform public.revoke_staff_recognition(p_id); end if;
  reset role;
end $$;

-- ---- A. The cooldown after an accepted recognition runs from the acceptance, not from when it was created.
create temp table a1 as select pg_temp.invite(6, 1, 'staff_effort', 1) as id;
grant select on a1 to authenticated;
select pg_temp.answer(1, 'accept', (select id from a1));
update app_private.staff_recognitions set created_at = now() - interval '40 days', expires_at = now() - interval '10 days' where id = (select id from a1);
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(1), 'staff_effort', null, pg_temp.key(2))$$, 'AAW13', 'this recognition was already sent',
  'accepted 0 days ago but created 40 days ago: still inside the cooldown');
reset role;
update app_private.staff_recognitions set responded_at = now() - interval '31 days' where id = (select id from a1);
select lives_ok($$select pg_temp.invite(6, 1, 'staff_effort', 2)$$, 'more than 30 days after the acceptance the same recognition can be offered again');

-- ---- B. A decline starts the same cooldown, and the refusal reads exactly like an open or accepted one.
create temp table b1 as select pg_temp.invite(6, 2, 'staff_helping', 3) as id;
grant select on b1 to authenticated;
select throws_ok($$select pg_temp.invite(6, 2, 'staff_helping', 4)$$, 'AAW13', 'this recognition was already sent', 'an open invitation: refused');
select pg_temp.answer(2, 'decline', (select id from b1));
select throws_ok($$select pg_temp.invite(6, 2, 'staff_helping', 5)$$, 'AAW13', 'this recognition was already sent', 'right after a decline: refused with the identical message');
select lives_ok($$select pg_temp.invite(6, 2, 'staff_effort', 6)$$, 'a different recognition is still allowed');
update app_private.staff_recognitions set responded_at = now() - interval '31 days', closed_at = now() - interval '31 days' where id = (select id from b1);
select lives_ok($$select pg_temp.invite(6, 2, 'staff_helping', 7)$$, 'after 30 days the declined one can be offered once more');
select is((select count(*)::int from app_private.notifications where recipient_account_id = pg_temp.aid(2) and kind = 'recognition.invited' and withdrawn_at is null and read_at is null), 2,
  'the refused attempts created no notification');

-- ---- C. Removing, withdrawing and letting one expire.
create temp table c1 as select pg_temp.invite(6, 3, 'staff_project', 8) as id;
grant select on c1 to authenticated;
select pg_temp.answer(3, 'accept', (select id from c1));
select pg_temp.answer(3, 'revoke', (select id from c1));
select throws_ok($$select pg_temp.invite(6, 3, 'staff_project', 9)$$, 'AAW13', 'this recognition was already sent', 'a recognition the student removed is not offered again at once');
update app_private.staff_recognitions set closed_at = now() - interval '31 days' where id = (select id from c1);
select lives_ok($$select pg_temp.invite(6, 3, 'staff_project', 9)$$, 'after 30 days it may be offered again');
create temp table c2 as select pg_temp.invite(6, 3, 'staff_teamwork', 10) as id;
grant select on c2 to authenticated;
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select lives_ok($$select public.withdraw_staff_recognition((select id from c2))$$, 'staff withdraw their own invitation');
reset role;
select lives_ok($$select pg_temp.invite(6, 3, 'staff_teamwork', 11)$$, 'a staff withdrawal starts no cooldown');
update app_private.staff_recognitions set created_at = now() - interval '40 days', expires_at = now() - interval '10 days'
  where recipient_account_id = pg_temp.aid(3) and template_key = 'staff_teamwork' and state = 'invited';
select lives_ok($$select pg_temp.invite(6, 3, 'staff_teamwork', 12)$$, 'an invitation that expired unanswered starts no cooldown');
select is((select state from app_private.staff_recognitions where recipient_account_id = pg_temp.aid(3) and request_key = pg_temp.key(11)), 'expired', 'and the stale one was closed by the creation itself');

-- ---- D. Bounds per student across all staff: three open at once, five in seven days.
create temp table d as select pg_temp.invite(6, 4, t, k) as id from (values ('staff_effort', 13), ('staff_helping', 14), ('staff_teamwork', 15)) as v(t, k);
grant select on d to authenticated;
select throws_ok($$select pg_temp.invite(8, 4, 'staff_project', 16)$$, 'AAW14', null, 'a second staff member cannot exceed three open invitations');
select pg_temp.answer(4, 'decline', id) from d;
select lives_ok($$select pg_temp.invite(8, 4, 'staff_project', 16)$$, 'after declines, a fourth is allowed (three created so far)');
select lives_ok($$select pg_temp.invite(6, 4, 'staff_improvement', 17)$$, 'and a fifth');
select throws_ok($$select pg_temp.invite(8, 4, 'staff_initiative', 18)$$, 'AAW14', null, 'a sixth within seven days is refused although only two are open: decline-and-resend cannot add up');
update app_private.staff_recognitions set created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' where recipient_account_id = pg_temp.aid(4);
select lives_ok($$select pg_temp.invite(8, 4, 'staff_initiative', 18)$$, 'a week later the student can be recognized again');

-- ---- E. Request keys: the same request returns the same recognition; anything else is refused.
create temp table e1 as select pg_temp.invite(6, 5, 'staff_effort', 19, 'Nice work') as id;
grant select on e1 to authenticated;
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select is((select id from public.create_staff_recognition(pg_temp.aid(5), 'staff_effort', 'Nice work', pg_temp.key(19))), (select id from e1), 'the same request returns the same recognition');
select is((select existing from public.create_staff_recognition(pg_temp.aid(5), 'staff_effort', '  Nice   work ', pg_temp.key(19))), true, 'a re-typed identical note is the same request');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(5), 'staff_effort', 'Different note', pg_temp.key(19))$$, '22023', null, 'a different note under the same key is refused');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(5), 'staff_helping', 'Nice work', pg_temp.key(19))$$, '22023', null, 'a different template is refused');
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(9), 'staff_effort', 'Nice work', pg_temp.key(19))$$, '22023', null, 'a different recipient is refused');
reset role;
select is((select count(*)::int from app_private.staff_recognitions where request_key = pg_temp.key(19)), 1, 'only one recognition exists for the key');
select is((select count(*)::int from app_private.notifications where subject_recognition_id = (select id from e1)), 1, 'and one notification');
-- Another staff member may use the same key value for their own request.
select lives_ok($$select pg_temp.invite(8, 5, 'staff_helping', 19)$$, 'keys are per staff member');

-- ---- F. Flag combinations.
-- F1 notifications off: an invitation is created without a notice and the student still finds it in Mine.
select app_private.operator_set_feature_flag('notifications', false);
create temp table f1 as select pg_temp.invite(6, 9, 'staff_effort', 20) as id;
grant select on f1 to authenticated;
select is((select count(*)::int from app_private.notifications where subject_recognition_id = (select id from f1)), 0, 'notifications off: no notice is created');
select pg_temp.as_user(pg_temp.uid(9)::text);
set local role authenticated;
select is((select count(*)::int from public.my_notifications()), 0, 'notifications off: the bell is empty');
select is((select count(*)::int from public.my_staff_recognitions() where state = 'invited'), 1, 'but the student can still see and answer the invitation');
reset role;
-- F2 notifications switched off after the invitation exists.
select app_private.operator_set_feature_flag('notifications', true);
create temp table f2 as select pg_temp.invite(6, 10, 'staff_effort', 21) as id;
grant select on f2 to authenticated;
select app_private.operator_set_feature_flag('notifications', false);
select pg_temp.as_user(pg_temp.uid(10)::text);
set local role authenticated;
select is((select count(*)::int from public.my_notifications()), 0, 'notifications switched off after the invitation: no notices are listed');
select lives_ok($$select public.accept_staff_recognition((select id from f2))$$, 'the invitation can still be accepted');
reset role;
select app_private.operator_set_feature_flag('notifications', true);
-- F3 staff recognition and the composer are independent switches.
select is((select enabled from app_private.feature_flags where flag_key = 'wins_composer_v2'), false, 'the composer is off while recognition is on');
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 2, 'the two accepted recognitions are visible with the composer off');
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select app_private.operator_set_feature_flag('staff_recognition', false);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff'), 0, 'recognition off with the composer on: staff posts leave every surface');
select pg_temp.as_user(pg_temp.uid(11)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2('concept_clicked', 'Pointers finally made sense', null)$$, 'the composer works with recognition off');
reset role;
-- F4 both off after Release 2 data exists; direct RPC access is refused; the recipient can still remove an accepted recognition.
select app_private.operator_set_feature_flag('wins_composer_v2', false);
select pg_temp.as_user(pg_temp.uid(6)::text, 'aal2');
set local role authenticated;
select throws_ok($$select * from public.create_staff_recognition(pg_temp.aid(9), 'staff_project', null, pg_temp.key(22))$$, 'AAW05', null, 'direct create is refused while the feature is off');
select throws_ok($$select * from public.list_staff_recognitions()$$, 'AAW05', null, 'so is staff history');
reset role;
select pg_temp.as_user(pg_temp.uid(11)::text);
set local role authenticated;
select throws_ok($$select public.submit_campus_win_v2('first_build', null, null)$$, 'AAW11', null, 'direct composer submission is refused while it is off');
select is((select description from public.my_campus_wins_v2() limit 1), null, 'a pending description is not returned while the composer is off');
reset role;
select is((select description from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(11) and description is not null), 'Pointers finally made sense', 'it is kept in storage, never lost');
select pg_temp.as_user(pg_temp.uid(10)::text);
set local role authenticated;
select is((select count(*)::int from public.my_staff_recognitions() where state = 'accepted'), 1, 'the accepted recognition is still listed with the feature off');
select throws_ok($$select public.decline_staff_recognition((select id from f2))$$, 'AAW05', null, 'new answers are refused while it is off');
select lives_ok($$select public.revoke_staff_recognition((select id from f2))$$, 'but the recipient can remove it');
reset role;
-- F5 reactivation never brings a removed recognition back.
select app_private.operator_set_feature_flag('staff_recognition', true);
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'staff' and owner_account_id = pg_temp.aid(10)), 0, 'after reactivation a removed recognition stays removed');
select pg_temp.as_user(pg_temp.uid(11)::text);
set local role authenticated;
select is((select description from public.my_campus_wins_v2() limit 1), 'Pointers finally made sense', 'a pending description reappears with the composer');
reset role;

-- ---- G. Prompt attribution: only the prompt in force and the template it suggests.
create temp table pr as select p.prompt_key, bank.template_key, p.week_start from app_private.weekly_prompt_at() as p join app_private.prompt_bank as bank on bank.prompt_key = p.prompt_key;
grant select on pr to authenticated;
select pg_temp.as_user(pg_temp.uid(12)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2((select template_key from pr), null, (select prompt_key from pr))$$, 'a submission answering the prompt');
reset role;
select is((select prompt_key from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(12)), (select prompt_key from pr), 'is attributed to it');
select pg_temp.as_user(pg_temp.uid(13)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2((select case when template_key = 'first_build' then 'small_step' else 'first_build' end from pr), null, (select prompt_key from pr))$$, 'a different template with the prompt key');
reset role;
select is((select prompt_key from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(13)), null, 'is not attributed to the prompt');
select pg_temp.as_user(pg_temp.uid(14)::text);
set local role authenticated;
select lives_ok($$select public.submit_campus_win_v2((select template_key from pr), null, 'a_prompt_from_last_year')$$, 'a stale prompt key');
reset role;
select is((select prompt_key from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(14)), null, 'is dropped without an error');

-- ---- H. The prompt conversion rate is a true intersection and respects small-group suppression.
select app_private.operator_set_feature_flag('engagement_metrics', true);
insert into app_private.engagement_weeks (week_start) values ((select week_start from pr)) on conflict do nothing;
delete from app_private.staff_recognitions where recipient_account_id in (select pg_temp.aid(n) from generate_series(1, 16) n);
delete from app_private.campus_wins_submissions where owner_account_id in (select pg_temp.aid(n) from generate_series(1, 16) n);
-- Eight students saw the prompt; six of them answered it; two more answered it without a recorded view.
insert into app_private.engagement_visits (week_start, actor_hash, day, event, source)
select (select week_start from pr), pg_catalog.md5(w.salt || pg_temp.aid(n)::text), current_date, 'prompt_view', 'all'
from generate_series(1, 11) n cross join app_private.engagement_weeks w where w.week_start = (select week_start from pr) and n in (1, 2, 3, 4, 5, 9, 10, 11);
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, prompt_key, prompt_week)
select pg_temp.aid(n), 'concept_clicked', 'pending', 'student', (select prompt_key from pr), (select week_start from pr) from unnest(array[1, 2, 3, 4, 5, 9, 12, 13]) n;
select pg_temp.as_user(pg_temp.uid(7)::text, 'aal2');
set local role authenticated;
create temp table m1 as select * from public.staff_engagement_summary(1);
reset role;
select is((select prompt_viewers from m1), '8', 'eight students saw the prompt');
select is((select prompt_authors from m1), '8', 'eight students answered it, with or without a recorded view');
select is((select prompt_converted from m1), '6', 'six did both');
select is((select prompt_conversion_pct from m1), 75.0, 'conversion is converted over viewers: 75.0, not 100');
-- Fewer than five viewers: counts and the rate are suppressed.
delete from app_private.engagement_visits where actor_hash in (select pg_catalog.md5(w.salt || pg_temp.aid(n)::text) from app_private.engagement_weeks w, unnest(array[3, 4, 5, 9, 10]) n where w.week_start = (select week_start from pr));
select pg_temp.as_user(pg_temp.uid(7)::text, 'aal2');
set local role authenticated;
create temp table m2 as select * from public.staff_engagement_summary(1);
reset role;
select is((select prompt_viewers from m2), '<5', 'three viewers read <5');
select ok((select prompt_conversion_pct from m2) is null, 'and no rate is published');
select is((select prompt_converted from m2), '<5', 'two converted read <5');
select is((select count(*)::int from information_schema.columns where table_schema = 'app_private' and table_name = 'engagement_visits' and column_name in ('description', 'text', 'body', 'note', 'prompt_key')), 0,
  'analytics store no student-written text or prompt choice');
select app_private.operator_set_feature_flag('engagement_metrics', false);
select pg_temp.as_user(pg_temp.uid(7)::text, 'aal2');
set local role authenticated;
select throws_ok($$select * from public.staff_engagement_summary(1)$$, 'AAW05', null, 'engagement off: the report is not found');
reset role;

select * from finish();
rollback;
