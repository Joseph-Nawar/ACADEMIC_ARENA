-- Weekly leaderboard history: import, idempotency, atomicity, privacy,
-- character continuity, correction, rollback and withdrawal. Fictional data only.
begin;
set local search_path = public, extensions;
select no_plan();

create function pg_temp.as_user(p_n int, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', ('10000000-0000-4000-8000-' || lpad(p_n::text, 12, '0')), true);
  select set_config('request.jwt.claims', json_build_object('sub', '10000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'), 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.account(p_n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $$;
-- Students 1..45 (15 per level); 99 is a publisher. Student order is shifted by p_shift, so ranks differ between weeks.
create function pg_temp.week(p_shift int, p_size int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('email', 'WEEK.student' || ((lvl - 4) * 15 + 1 + (pos - 1 + p_shift) % 15) || '@academic-arena.test ',
    'name', 'Fictional ' || chr(64 + lvl) || ' ' || chr(65 + (pos - 1 + p_shift) % 15), 'level', lvl, 'position', pos,
    'weight', 10 - pos / 4, 'total', 100.25 - pos, 'original_rank', pos))
  from generate_series(4, 6) lvl, generate_series(1, p_size) pos;
$$;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'week.student' || n || '@academic-arena.test', '', now(), '{}', '{}', now(), now(), false, false
from (select generate_series(1, 45) union all select 99) s(n);
insert into app_private.accounts (id, provider_user_id, status, force_password_change)
select pg_temp.account(n), ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'active', false from (select generate_series(1, 45) union all select 99) s(n);
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.account(n), 'week-user-' || n, 'week.student' || n || '@academic-arena.test' from (select generate_series(1, 45) union all select 99) s(n);
insert into app_private.account_role_grants (account_id, role_name)
select pg_temp.account(n), case n when 99 then 'publisher' else 'student' end from (select generate_series(1, 45) union all select 99) s(n);
update app_private.student_feature_controls set student_sign_in = true, avatar_personalization = true;

-- Week 5 as it is live today: thirty public rows with links, label in lower case, no complete ranking.
insert into public.published_leaderboard_snapshots (version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, row_count, board_count, week_number)
values (1, '2026-27', 'week 5', 'level_only', now(), now(), true, 30, 3, app_private.week_from_label('week 5'));
insert into app_private.leaderboard_weeks select '2026-27', 5, id from public.published_leaderboard_snapshots;
insert into public.published_level_rows select s.id, (r->>'level')::smallint, (r->>'position')::smallint, r->>'name'
from public.published_leaderboard_snapshots s, jsonb_array_elements(pg_temp.week(0, 10)) r;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
select s.id, (r->>'level')::smallint, (r->>'position')::smallint, m.account_id
from public.published_leaderboard_snapshots s, jsonb_array_elements(pg_temp.week(0, 10)) r
join app_private.identity_mappings m on m.provider_email = lower(btrim(r->>'email'));
insert into app_private.published_level_row_artwork (snapshot_id, level, position, character_key) select id, 4, 4, 'omar' from public.published_leaderboard_snapshots;
insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_leaderboard) values (pg_temp.account(3), 'mariam', 'cartoon3d', 'gold', '♥', true);
create temp table before_rows as select * from public.published_level_rows;
create temp table before_links as select * from app_private.published_level_row_links;
create temp table before_avatar as select * from public.student_avatar_configs;

select is(app_private.week_from_label('Week 05'), 5::smallint, 'week labels are recognized');
select is(app_private.week_from_label('Midterm 5'), null, 'other labels are not weeks');
select ok(not has_table_privilege(r, t, 'select'), r || ' cannot read ' || t)
from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['app_private.leaderboard_entries', 'app_private.leaderboard_weeks']) t;
select ok(not has_function_privilege(r, 'app_private.operator_import_week(text,smallint,text,jsonb)', 'execute'), r || ' cannot import a week')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select ok(not has_function_privilege('anon', 'public.my_week_standing(text,smallint)', 'execute'), 'anonymous visitors have no standing');

-- Completing Week 5 in place.
select throws_ok($$select * from app_private.operator_import_week('2026-27', 5::smallint, 'quizzes_then_scores', pg_temp.week(1, 15))$$, '22023',
  'the ranking does not match the published top ten of this week', 'a different ranking cannot be attached to the live week');
select is((select result from app_private.operator_import_week('2026-27', 5::smallint, 'quizzes_then_scores', pg_temp.week(0, 15))), 'attached', 'Week 5 is completed in place');
select is((select result from app_private.operator_import_week('2026-27', 5::smallint, 'quizzes_then_scores', pg_temp.week(0, 15))), 'unchanged', 'repeating it changes nothing');
select is((select count(*)::int from app_private.leaderboard_entries), 45, 'one entry per student');
select results_eq('select * from public.published_level_rows order by 1,2,3', 'select * from before_rows order by 1,2,3', 'the published Week 5 rows are untouched');

-- Refused imports leave nothing behind.
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', jsonb_set(pg_temp.week(2, 12), '{0,email}', '"nobody@academic-arena.test"'))$$, '22023', '1 ranked student(s) have no student account', 'an unknown student stops the import');
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', jsonb_set(pg_temp.week(2, 12), '{0,email}', '"week.student99@academic-arena.test"'))$$, '22023', null, 'staff accounts cannot be ranked');
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', jsonb_set(pg_temp.week(2, 12), '{0,email}', pg_temp.week(2, 12) -> 1 -> 'email'))$$, '22023', 'a student appears more than once', 'duplicates are refused');
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', jsonb_set(pg_temp.week(2, 12), '{0,weight}', '0'))$$, '22023', 'ranks do not follow weight, total score, then original rank', 'wrong ranks are refused');
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', pg_temp.week(2, 12) - 5)$$, '22023', null, 'a gap is refused');
select throws_ok($$select * from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', jsonb_set(pg_temp.week(2, 12), '{0,name}', '"<b>x</b>"'))$$, '23514', null, 'a late failure (public name) also stops it');
select is((select count(*)::int from public.published_leaderboard_snapshots), 1, 'no partial version was left');
select is((select count(*)::int from app_private.leaderboard_entries), 45, 'no partial entries were left');

-- Week 6: twelve per level, so some students are absent.
select results_eq($$select result, version_number, entries, artwork_carried from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', pg_temp.week(2, 12))$$, $$values ('draft', 2::bigint, 36, 1)$$, 'Week 6 becomes a draft; the one reviewed default follows its student');
select is((select result from app_private.operator_import_week('2026-27', 6::smallint, 'weight_then_grades', pg_temp.week(2, 12))), 'unchanged', 're-importing Week 6 is a no-op');
select is((select count(*)::int from app_private.leaderboard_entries), 81, 'and creates no duplicates');
select is((select position from app_private.published_level_row_artwork a join public.published_leaderboard_snapshots s on s.id = a.snapshot_id where s.version_number = 2), 2::smallint, 'the default character moved with the student (rank 4 to 2), not with the rank');
set local role anon;
select is((select count(*)::int from public.public_leaderboard_weeks()), 1, 'a draft is not public');
select is((select count(*)::int from public.public_level_leaderboard_v5(4::smallint, '2026-27', 6::smallint)), 0, 'nor are its rows');
reset role;

select pg_temp.as_user(3, 'aal2');
set local role authenticated;
select throws_ok($$select public.publish_level_leaderboard_snapshot('00000000-0000-4000-8000-000000000000')$$, '42501', null, 'students cannot publish');
select is((select state from public.my_week_standing('2026-27', 6::smallint)), 'unavailable', 'a draft week has no standing');
reset role;
create temp table versions as select version_number v, id from public.published_leaderboard_snapshots;
grant select on versions to authenticated;
select pg_temp.as_user(99, 'aal2');
set local role authenticated;
select is(public.publish_level_leaderboard_snapshot((select id from versions where v = 2)), 2::bigint, 'staff publish Week 6');
select results_eq('select version_number, state from public.list_level_leaderboard_publications()', $$values (2::bigint, 'live'), (1::bigint, 'week_live')$$, 'both weeks are live; Week 6 is the default');
reset role;

set local role anon;
select results_eq('select week_number, ranking_basis, is_default from public.public_leaderboard_weeks()', $$values (6::smallint, 'weight_then_grades', true), (5::smallint, 'quizzes_then_scores', false)$$, 'weeks are listed newest first');
select is((select distinct week_number from public.public_level_leaderboard_v5(4::smallint)), 6::smallint, 'the default board is the latest week');
select is((select position from public.public_level_leaderboard_v5(4::smallint, '2026-27', 5::smallint) where avatar_key = 'mariam'), 3::smallint, 'Week 5 shows the student''s character at their Week 5 rank');
select is((select position from public.public_level_leaderboard_v5(4::smallint, '2026-27', 6::smallint) where avatar_key = 'mariam'), 1::smallint, 'Week 6 shows the same character at their Week 6 rank');
select is((select count(*)::int from public.public_level_leaderboard_v4(4::smallint)), 10, 'the previous site version keeps working');
reset role;
update public.student_avatar_configs set character_key = 'zein', tone = 'lilac' where account_id = pg_temp.account(3);
set local role anon;
select is((select count(*)::int from unnest(array[5, 6]) w, lateral public.public_level_leaderboard_v5(4::smallint, '2026-27', w::smallint) b where b.avatar_key = 'zein' and b.avatar_tone = 'lilac'), 2, 'one change appears in both weeks');
reset role;
select results_eq('select * from public.published_level_rows where snapshot_id in (select snapshot_id from before_rows) order by 1,2,3', 'select * from before_rows order by 1,2,3', 'and no historical rank changed');

select pg_temp.as_user(3, 'aal1');
set local role authenticated;
select results_eq($$select * from public.my_week_standing('2026-27', 5::smallint)$$, $$values ('ranked', 4::smallint, 3::smallint)$$, 'own rank in Week 5');
select results_eq($$select * from public.my_week_standing('2026-27', 6::smallint)$$, $$values ('ranked', 4::smallint, 1::smallint)$$, 'own rank in Week 6');
reset role;
select pg_temp.as_user(1, 'aal1');
set local role authenticated;
select is((select state from public.my_week_standing('2026-27', 6::smallint)), 'absent', 'a student missing from Week 6 is told so');
select is((select position from public.my_week_standing('2026-27', 5::smallint)), 1::smallint, 'and keeps the Week 5 result');
select is((select state from public.my_week_standing('2026-27', 9::smallint)), 'unavailable', 'an unknown week makes no claim');
reset role;
insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_leaderboard) values (pg_temp.account(1), 'omar', 'cartoon3d', 'mint', '✦', true);
set local role authenticated;
select is(public.my_character_publication_state(), 'public', 'a character visible only on an earlier week is still reported as public');
reset role;

-- A corrected Week 5 replaces Week 5 only; republishing the original restores it; rollback takes Week 6 down.
select is((select result from app_private.operator_import_week('2026-27', 5::smallint, 'quizzes_then_scores', pg_temp.week(1, 15))), 'draft', 'a correction is a new draft');
insert into versions select version_number, id from public.published_leaderboard_snapshots where version_number = 3;
select pg_temp.as_user(99, 'aal2');
set local role authenticated;
select lives_ok($$select public.publish_level_leaderboard_snapshot((select id from versions where v = 3))$$, 'publish the correction');
select results_eq('select version_number, state from public.list_level_leaderboard_publications()', $$values (3::bigint, 'week_live'), (2::bigint, 'live'), (1::bigint, 'previous')$$, 'Week 6 stays the default');
select lives_ok($$select public.publish_level_leaderboard_snapshot((select id from versions where v = 1))$$, 'restore the original Week 5');
select lives_ok($$select public.publish_level_leaderboard_snapshot((select id from versions where v = 1))$$, 'roll back to it');
select results_eq('select version_number, state from public.list_level_leaderboard_publications()', $$values (3::bigint, 'previous'), (2::bigint, 'previous'), (1::bigint, 'live')$$, 'rollback: only Week 5 is public');
select lives_ok($$select public.publish_level_leaderboard_snapshot((select id from versions where v = 2))$$, 'Week 6 can be published again');
select is((select count(*)::int from public.public_leaderboard_weeks()), 2, 'both weeks are back');
select is(public.withdraw_current_leaderboard(), true, 'withdraw');
select is((select count(*)::int from public.public_leaderboard_weeks()), 0, 'withdrawal takes every week down');
select is((select count(*)::int from public.public_level_leaderboard_v5(4::smallint, '2026-27', 5::smallint)), 0, 'including earlier ones');
reset role;
select is((select count(*)::int from app_private.leaderboard_entries), 126, 'no stored ranking was lost');
select results_eq('select * from app_private.published_level_row_links where snapshot_id in (select snapshot_id from before_links) order by 1,2,3', 'select * from before_links order by 1,2,3', 'Week 5 links are unchanged');
select results_eq('select account_id, show_on_leaderboard from public.student_avatar_configs where account_id in (select account_id from before_avatar)', 'select account_id, show_on_leaderboard from before_avatar', 'imports never touch saved characters');
select * from finish();
rollback;
