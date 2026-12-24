-- Campus Wins V2 slice 1A-1: feature flags, source-aware submissions, student-only
-- limits and feeds. Fictional records only. Nothing here may change student behaviour.
begin;
set local search_path = public, extensions;
select plan(61);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000b' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'fictional-v20-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 4) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000b' || n)::uuid, ('10000000-0000-4000-8000-0000000000b' || n)::uuid, 'active', false, 'Fictional V20 ' || n
from generate_series(1, 4) as n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select ('20000000-0000-4000-8000-0000000000b' || n)::uuid, 'fictional-v20-' || n, 'fictional-v20-' || n || '@example.test'
from generate_series(1, 4) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000b' || n)::uuid, 'student' from generate_series(1, 4) as n;
update app_private.student_feature_controls set student_sign_in = true;

-- Fixture achievements (1A-2 makes a system post point at its achievement): n -> owner b4,b2,b2,b4,b1,b1.
insert into app_private.reward_periods (id, period_key, source_kind, label)
select ('41000000-0000-4000-8000-00000000000' || n)::uuid, '2026-27:fx-' || n, 'academic_rank', 'Week ' || n from generate_series(1, 6) as n;
insert into app_private.achievements (id, account_id, period_id, kind, entitled_tier, effective_tier, state, first_earned_at)
select ('42000000-0000-4000-8000-00000000000' || n)::uuid, ('20000000-0000-4000-8000-0000000000b' || owner)::uuid,
       ('41000000-0000-4000-8000-00000000000' || n)::uuid, 'academic_rank', 'podium', 'podium', 'active', now()
from (values (1, 4), (2, 2), (3, 2), (4, 4), (5, 1), (6, 1)) as f(n, owner);

-- 1-4. Flag tables are closed to every browser/service role.
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app_private.feature_flags'::regclass),
  'feature_flags has RLS enabled and forced');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['select', 'insert', 'update', 'delete']) as p
  where has_table_privilege(r, 'app_private.feature_flags', p)), 'no browser or service role can touch feature_flags');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app_private.feature_flag_dependencies'::regclass),
  'feature_flag_dependencies has RLS enabled and forced');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['select', 'insert', 'update', 'delete']) as p
  where has_table_privilege(r, 'app_private.feature_flag_dependencies', p)), 'no browser or service role can touch the dependencies');

-- 5-6. All eleven flags exist and are off; the effective state is false everywhere.
select is((select count(*)::int || '/' || count(*) filter (where not enabled)::int from app_private.feature_flags), '16/16', 'sixteen flags (eleven Campus Wins, five Rise), all off');
select ok(not exists (select 1 from app_private.feature_flags where app_private.feature_enabled(flag_key))
  and not app_private.feature_enabled('no_such_flag') and not app_private.feature_enabled(null), 'every effective state is false; unknown and null are false');

-- 7-8. Owner-only functions.
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r
  where has_function_privilege(r, 'app_private.operator_set_feature_flag(text,boolean)', 'execute')), 'operator_set_feature_flag is owner-only');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r
  where has_function_privilege(r, 'app_private.feature_enabled(text)', 'execute')), 'feature_enabled is owner-only');

-- 9-10. Enabling is audited and stamps enabled_at.
select is(app_private.operator_set_feature_flag('recognition_intake', true), true, 'enabling recognition_intake is effective');
select ok((select enabled_at is not null from app_private.feature_flags where flag_key = 'recognition_intake')
  and exists (select 1 from app_private.audit_events where action_key = 'feature.recognition_intake.enabled' and reason_code = 'operator'),
  'enabled_at is set and the change is audited');

-- 11-12. Dependencies: the effective state needs every transitive requirement.
select is(app_private.operator_set_feature_flag('recognition_intake', false), false, 'disabling reports the effective state');
select is(app_private.operator_set_feature_flag('auto_celebrations', true), false, 'auto_celebrations is not effective while recognition_intake is off');
select ok(not app_private.feature_enabled('auto_celebrations'), 'feature_enabled agrees');
select app_private.operator_set_feature_flag('recognition_intake', true);
select app_private.operator_set_feature_flag('achievement_notifications', true);
select is(app_private.operator_set_feature_flag('celebration_popups', true), false, 'popups need notifications as well (transitive)');
select is(app_private.operator_set_feature_flag('notifications', true), true, 'notifications on makes the whole chain effective');
select ok(app_private.feature_enabled('celebration_popups') and app_private.feature_enabled('achievement_notifications'), 'chain effective');

-- 15. enabled_at moves on off-to-on and survives disabling.
create temp table stamp as select enabled_at from app_private.feature_flags where flag_key = 'notifications';
select app_private.operator_set_feature_flag('notifications', false);
select is((select enabled_at from app_private.feature_flags where flag_key = 'notifications'), (select enabled_at from stamp), 'disabling keeps enabled_at');
select app_private.operator_set_feature_flag('notifications', true);
select ok((select enabled_at from app_private.feature_flags where flag_key = 'notifications') > (select enabled_at from stamp), 're-enabling moves enabled_at');

-- 16-18. Input checks, cycles.
select throws_ok($$select app_private.operator_set_feature_flag('no_such_flag', true)$$, '22023', null, 'unknown flag key is refused');
select throws_ok($$select app_private.operator_set_feature_flag('notifications', null)$$, '22023', null, 'null value is refused');
select throws_ok($$insert into app_private.feature_flag_dependencies values ('notifications', 'notifications')$$, '23514', null, 'a self-dependency is refused');
insert into app_private.feature_flag_dependencies values ('notifications', 'celebration_popups');  -- two-node cycle with the seeded chain
select lives_ok($$select app_private.feature_enabled('celebration_popups')$$, 'a dependency cycle still terminates');
select ok(app_private.feature_enabled('celebration_popups') is not null, 'and returns a value');
delete from app_private.feature_flag_dependencies where flag_key = 'notifications' and requires_key = 'celebration_popups';

-- 19. Source kind.
create temp table first_row as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status)
  values ('20000000-0000-4000-8000-0000000000b4', 'top3', 'rejected') returning id, source_kind) select * from ins;
select is((select source_kind from first_row), 'student', 'source_kind defaults to student');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind)
  values ('20000000-0000-4000-8000-0000000000b4', 'top3', 'rejected', 'robot')$$, '23514', null, 'an unknown source_kind is refused');

-- 21. Source-specific template pairing (Release 2: enforced by the template registry's composite foreign key, so the rejection is 23503).
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status)
  values ('20000000-0000-4000-8000-0000000000b4', 'rank_podium', 'rejected')$$, '23503', null, 'a student post cannot use a system template');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b4', 'top3', 'rejected', 'system', '42000000-0000-4000-8000-000000000001', 'podium', 'Week 1')$$, '23503', null, 'a system post cannot use a student template');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind)
  values ('20000000-0000-4000-8000-0000000000b4', 'top3', 'rejected', 'staff')$$, '23503', null, 'staff posts have no template yet (student template)');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind)
  values ('20000000-0000-4000-8000-0000000000b4', 'rank_podium', 'rejected', 'peer')$$, '23503', null, 'peer posts have no template yet (system template)');

-- 25. Truth table: for student posts the split checks accept exactly what the old single check did.
create function pg_temp.try_approved(p_moderated boolean, p_name boolean, p_look boolean) returns boolean language plpgsql as $$
begin
  begin
    insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family)
    values ('20000000-0000-4000-8000-0000000000b3', 'top3', 'approved', case when p_moderated then now() end,
            case when p_name then 'Fictional V20 3' end, case when p_look then 'amara' end, case when p_look then 'cartoon3d' end);
    raise exception using errcode = 'P0001', message = 'undo';
  exception
    when check_violation then return false;
    when sqlstate 'P0001' then return true;
  end;
end $$;
select is((select array_agg(pg_temp.try_approved(m, n, l) order by m, n, l) from (values (false), (true)) a(m), (values (false), (true)) b(n), (values (false), (true)) c(l)),
  (select array_agg(m and n and l order by m, n, l) from (values (false), (true)) a(m), (values (false), (true)) b(n), (values (false), (true)) c(l)),
  'student approval accepts exactly the combinations the old check accepted (all 8)');

-- 26-27. System rows: no look; withdrawn only for non-student posts.
select lives_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, moderated_at, public_author_name, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b2', 'rank_podium', 'approved', 'system', now(), 'Fictional V20 2', '42000000-0000-4000-8000-000000000002', 'podium', 'Week 2')$$, 'a system post is approved without a look');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b2', 'rank_champion', 'approved', 'system', now(), 'Fictional V20 2', 'amara', 'cartoon3d', '42000000-0000-4000-8000-000000000003', 'podium', 'Week 3')$$, '23514', null, 'a system post cannot carry a look');
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status) values ('20000000-0000-4000-8000-0000000000b4', 'top3', 'withdrawn')$$,
  '23514', null, 'a student post cannot be withdrawn');
select lives_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b4', 'rank_elite', 'withdrawn', 'system', '42000000-0000-4000-8000-000000000004', 'elite', 'Week 4')$$, 'a system post can be withdrawn');

-- 28-31. Limits count student posts only (system row for b2 exists and is approved, created now).
select pg_temp.as_user('10000000-0000-4000-8000-0000000000b2');
set local role authenticated;
create temp table sub_one as select public.submit_campus_win('workshop') as id;
select ok((select id is not null from sub_one), 'a student with a fresh system post can still submit (no AAW02)');
select throws_ok($$select public.submit_campus_win('helped')$$, 'AAW01', null, 'a second pending student post is refused');
select is((select count(*)::int from public.my_campus_wins()), 1, 'my_campus_wins lists only the student post');
reset role;
update app_private.campus_wins_submissions set status = 'rejected' where id = (select id from sub_one);
select pg_temp.as_user('10000000-0000-4000-8000-0000000000b2');
set local role authenticated;
select throws_ok($$select public.submit_campus_win('helped')$$, 'AAW02', null, 'the seven-day limit still applies to student posts');
reset role;

-- 32. One pending student post per account, by index; non-student rows do not count.
select throws_ok($$insert into app_private.campus_wins_submissions (owner_account_id, template_key, status) values
  ('20000000-0000-4000-8000-0000000000b1', 'top3', 'pending'), ('20000000-0000-4000-8000-0000000000b1', 'helped', 'pending')$$, '23505', null, 'two pending student posts are refused by the index');
select alike((select pg_get_indexdef('app_private.campus_wins_one_pending_per_account_idx'::regclass)), '%source_kind = ''student''%', 'the pending index covers student posts only');

-- 34-35. Public rows: a null look only for non-student posts.
create temp table approved_student as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family, created_at)
  values ('20000000-0000-4000-8000-0000000000b3', 'project', 'approved', now(), 'Fictional V20 3', 'amara', 'cartoon3d', now() - interval '30 days') returning id) select * from ins;
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, 'project', 'Fictional V20 3', 'amara', 'cartoon3d', now() from approved_student;
create temp table approved_student_two as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family, created_at)
  values ('20000000-0000-4000-8000-0000000000b1', 'helped', 'approved', now(), 'Fictional V20 1', 'omar', 'ink', now() - interval '40 days') returning id) select * from ins;
select throws_ok($$insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
  select id, 'helped', 'Fictional V20 1', now() from approved_student_two$$,
  '23514', null, 'a student public row without its look is refused');
create temp table approved_system as select id from app_private.campus_wins_submissions where source_kind = 'system' and status = 'approved';
select lives_ok($$insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
  select id, 'rank_podium', 'Fictional V20 2', now() from approved_system$$, 'a system public row may have a null look');

-- 36-37. Feed output: student posts exactly as before; system posts never.
select is((select row(post_id, template_key, public_author_name, heart_count, clap_count, fire_count)::text from public.public_campus_wins_v2(array['project', 'rank_podium', 'top3', 'workshop', 'helped'])),
  (select row((select id from approved_student), 'project', 'Fictional V20 3', 0, 0, 0)::text), 'the v2 feed returns the student post and never the system post');
select is((select count(*)::int from public.public_campus_wins_v2(array['rank_podium', 'rank_champion', 'rank_elite'])), 0, 'system templates cannot be requested through the v2 feed');

-- 38-39. Grants and function hygiene.
select ok(has_function_privilege('authenticated', 'public.submit_campus_win(text)', 'execute') and not has_function_privilege('anon', 'public.submit_campus_win(text)', 'execute')
  and not has_function_privilege('service_role', 'public.submit_campus_win(text)', 'execute')
  and has_function_privilege('authenticated', 'public.my_campus_wins()', 'execute') and not has_function_privilege('anon', 'public.my_campus_wins()', 'execute')
  and has_function_privilege('anon', 'public.public_campus_wins_v2(text[])', 'execute') and has_function_privilege('authenticated', 'public.public_campus_wins_v2(text[])', 'execute'),
  'grants on the replaced functions are unchanged');
select is((select count(*)::int from pg_proc where oid in ('app_private.feature_enabled(text)'::regprocedure, 'app_private.operator_set_feature_flag(text,boolean)'::regprocedure,
    'public.submit_campus_win(text)'::regprocedure, 'public.my_campus_wins()'::regprocedure, 'public.public_campus_wins_v2(text[])'::regprocedure)
  and prosecdef and proconfig @> array['search_path=""']), 5, 'every new or replaced function is security definer with an empty search_path');

-- 40-41. Constraint names.
select is((select count(*)::int from pg_constraint where conrelid = 'app_private.campus_wins_submissions'::regclass and conname in (
  'campus_wins_submissions_status_check', 'campus_wins_submissions_template_fkey',
  'campus_wins_submissions_approved_check', 'campus_wins_submissions_student_look_check', 'campus_wins_submissions_derived_no_look_check',
  'campus_wins_submissions_withdrawn_source_check', 'campus_wins_submissions_source_kind_check')), 7, 'the expected submission constraints exist');
select ok(not exists (select 1 from pg_constraint where conname = 'campus_wins_submissions_check')
  and exists (select 1 from pg_constraint where conname = 'campus_wins_public_template_fkey')
  and not exists (select 1 from pg_constraint where conname in ('campus_wins_submissions_template_key_check', 'campus_wins_submissions_source_template_check', 'campus_wins_public_template_key_check')),
  'the old combined approval check is gone and templates are governed by the registry');


-- 42-52. Legacy moderation and reaction RPCs cannot see or change non-student posts
-- (adversarial), and behave exactly as before for student posts.
insert into app_private.account_role_grants (account_id, role_name) values ('20000000-0000-4000-8000-0000000000b4', 'moderator');
create function pg_temp.as_aal2(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
$$;
-- A pending system post, an approved system post (with its public row from above) and a pending student post.
create temp table pending_system as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b1', 'rank_champion', 'pending', 'system', '42000000-0000-4000-8000-000000000005', 'champion', 'Week 5') returning id) select * from ins;
create temp table reactable_system as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, moderated_at, public_author_name, source_achievement_id, achievement_tier, period_label)
  values ('20000000-0000-4000-8000-0000000000b1', 'rank_elite', 'approved', 'system', now(), 'Fictional V20 1', '42000000-0000-4000-8000-000000000006', 'elite', 'Week 6') returning id) select * from ins;
insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
  select id, 'rank_elite', 'Fictional V20 1', now() from reactable_system;
create temp table pending_student as
  with ins as (insert into app_private.campus_wins_submissions (owner_account_id, template_key, status)
  values ('20000000-0000-4000-8000-0000000000b3', 'workshop', 'pending') returning id) select * from ins;
grant select on pending_system, pending_student, approved_system, approved_student, reactable_system to authenticated;
select pg_temp.as_aal2('10000000-0000-4000-8000-0000000000b4');
set local role authenticated;
select is((select count(*)::int from public.list_campus_win_moderation('pending') where template_key like 'rank\_%'), 0, 'the moderation queue never lists a system post');
select is((select count(*)::int from public.list_campus_win_moderation('approved') where template_key like 'rank\_%' and source_kind <> 'system'), 0, 'the approved list marks every celebration with its source (1A-3: moderators may hide them)');
select ok(exists (select 1 from public.list_campus_win_moderation('pending') where id = (select id from pending_student)), 'student posts are still listed');
select throws_ok($$select public.moderate_campus_win((select id from pending_system), 'approved')$$, 'AAW04', null, 'a moderator can never approve a system post');
select throws_ok($$select public.moderate_campus_win((select id from approved_system), 'approved')$$, 'AAW04', null, 'a moderator cannot re-approve a system post');
select is(public.moderate_campus_win((select id from pending_student), 'approved'), 'approved', 'a student post is still approved as before');
reset role;
select ok(exists (select 1 from app_private.campus_wins_submissions where id = (select id from approved_system) and status = 'approved')
  and exists (select 1 from public.campus_wins_public where post_id = (select id from approved_system))
  and exists (select 1 from app_private.campus_wins_submissions where id = (select id from pending_system) and status = 'pending'),
  'the refused calls changed nothing');
select pg_temp.as_user('10000000-0000-4000-8000-0000000000b4');
set local role authenticated;
select throws_ok($$select public.set_campus_win_reaction((select id from reactable_system), 'heart')$$, 'AAW05', null, 'a reaction to a system post is refused like a missing post');
select is(public.set_campus_win_reaction((select id from approved_student), 'heart'), 'heart', 'a reaction to a student post still works');
reset role;
insert into app_private.campus_wins_reactions (post_id, owner_account_id, reaction_key)
  values ((select id from reactable_system), '20000000-0000-4000-8000-0000000000b4', 'fire');   -- a stray row written around the RPC
select pg_temp.as_user('10000000-0000-4000-8000-0000000000b4');
set local role authenticated;
select is((select array_agg(post_id) from public.my_campus_win_reactions()), array[(select id from approved_student)], 'reaction history never includes a system post');
reset role;
select ok((select clap_count + heart_count + fire_count from public.campus_wins_public where post_id = (select id from reactable_system)) = 0
  and not exists (select 1 from app_private.campus_wins_reactions where post_id = (select id from reactable_system) and reaction_key <> 'fire'),
  'no system-post counter moved');
select ok(not exists (select 1 from unnest(array['list_campus_win_moderation(text)', 'moderate_campus_win(uuid,text)', 'set_campus_win_reaction(uuid,text)', 'my_campus_win_reactions()']) as f
  where not has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute') or has_function_privilege('service_role', 'public.' || f, 'execute')),
  'grants on the four legacy RPCs are unchanged');
select is((select count(*)::int from pg_proc where oid in ('public.list_campus_win_moderation(text)'::regprocedure, 'public.moderate_campus_win(uuid,text)'::regprocedure,
  'public.set_campus_win_reaction(uuid,text)'::regprocedure, 'public.my_campus_win_reactions()'::regprocedure) and prosecdef and proconfig @> array['search_path=""']), 4,
  'the four legacy RPCs are security definer with an empty search_path');

select * from finish();
rollback;
