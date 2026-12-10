-- Campus Wins V2: feed v3 (two lanes, digests by stable period id, keyset pages, home fill), the consented
-- character on celebrations, and corrected engagement reporting. Fictional records only.
begin;
set local search_path = public, extensions;
select plan(36);

create function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create function pg_temp.uid(n int) returns uuid language sql as $$ select ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select pg_temp.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-v23-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 15) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), pg_temp.uid(n), 'active', false, 'Fictional V23 ' || n from generate_series(1, 15) as n;
insert into app_private.account_role_grants (account_id, role_name) select pg_temp.aid(n), 'student' from generate_series(1, 14) as n;
insert into app_private.account_role_grants (account_id, role_name) values (pg_temp.aid(15), 'admin');
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'v23-student' || n, 'fictional-v23-' || n || '@example.test' from generate_series(1, 15) as n;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true, avatar_personalization = true;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'notifications', 'auto_celebrations', 'home_wins_preview']) as f;
select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes');

-- Two new periods with the SAME display label. P1: students 1-4 (two Champions, two Podiums); P2: students 5-7.
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values
  ('40000000-0000-4000-8000-0000000000a1', '2026-27:v23-a', 'academic_rank', 'Week 9', clock_timestamp()),
  ('40000000-0000-4000-8000-0000000000a2', '2026-27:v23-b', 'academic_rank', 'Week 9', clock_timestamp());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count) values
  ('30000000-0000-4000-8000-0000000000a1', 9801, '2026-27', 'Week 9', 'level_only', now(), now(), false, 2, 20),
  ('30000000-0000-4000-8000-0000000000a2', 9802, '2026-27', 'Week 9', 'level_only', now(), now(), false, 2, 20);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select s.id, l, p, 'Fictional V23 ' || s.version_number || l || p from public.published_leaderboard_snapshots s, generate_series(4, 5) l, generate_series(1, 3) p where s.version_number in (9801, 9802);
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('30000000-0000-4000-8000-0000000000a1', 4, 1, pg_temp.aid(1)), ('30000000-0000-4000-8000-0000000000a1', 4, 2, pg_temp.aid(2)),
  ('30000000-0000-4000-8000-0000000000a1', 4, 3, pg_temp.aid(3)), ('30000000-0000-4000-8000-0000000000a1', 5, 1, pg_temp.aid(4)),
  ('30000000-0000-4000-8000-0000000000a2', 4, 1, pg_temp.aid(5)), ('30000000-0000-4000-8000-0000000000a2', 4, 2, pg_temp.aid(6)),
  ('30000000-0000-4000-8000-0000000000a2', 4, 3, pg_temp.aid(7));
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values
  ('30000000-0000-4000-8000-0000000000a1', '40000000-0000-4000-8000-0000000000a1'), ('30000000-0000-4000-8000-0000000000a2', '40000000-0000-4000-8000-0000000000a2');
insert into app_private.reward_events (period_id, event_kind, reason_code) values
  ('40000000-0000-4000-8000-0000000000a1', 'processed', 'v9801-grant-g1-r4'), ('40000000-0000-4000-8000-0000000000a2', 'processed', 'v9802-grant-g1-r3');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  (pg_temp.aid(1), 'champion', '40000000-0000-4000-8000-0000000000a1', 4, 1, 9801, now()), (pg_temp.aid(2), 'podium', '40000000-0000-4000-8000-0000000000a1', 4, 2, 9801, now()),
  (pg_temp.aid(3), 'podium', '40000000-0000-4000-8000-0000000000a1', 4, 3, 9801, now()), (pg_temp.aid(4), 'champion', '40000000-0000-4000-8000-0000000000a1', 5, 1, 9801, now()),
  (pg_temp.aid(5), 'champion', '40000000-0000-4000-8000-0000000000a2', 4, 1, 9802, now()), (pg_temp.aid(6), 'podium', '40000000-0000-4000-8000-0000000000a2', 4, 2, 9802, now()),
  (pg_temp.aid(7), 'podium', '40000000-0000-4000-8000-0000000000a2', 4, 3, 9802, now());
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at) select pg_temp.aid(n), true, now() - interval '1 hour' from generate_series(1, 7) n;
-- Character consent: students 1 and 5 allow their character on Campus Wins; student 2 has a character but no consent.
insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_campus_wins)
values (pg_temp.aid(1), 'omar', 'cartoon3d', 'gold', '★', true), (pg_temp.aid(5), 'amara', 'cartoon3d', 'mint', '✦', true), (pg_temp.aid(2), 'tariq', 'cartoon3d', 'coral', '⚡', false);
select app_private.sync_recognition(200);
-- Six student wins (students 8-13), newest first by minutes.
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family, created_at)
select pg_temp.aid(7 + n), 'workshop', 'approved', now() - make_interval(mins => n), 'Fictional V23 ' || (7 + n), 'omar', 'cartoon3d', now() - make_interval(mins => n) from generate_series(1, 6) n;
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, template_key, public_author_name, 'omar', 'cartoon3d', moderated_at from app_private.campus_wins_submissions where source_kind = 'student';

create temp table ids as select owner_account_id, post_id, public_author_name from app_private.visible_campus_wins where source_kind = 'system';
grant select on ids to anon, authenticated;
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'system'), 7, 'seven celebrations are public');

set local role anon;
-- 2. Lanes: two student posts, then a celebration unit, repeating.
select is((select string_agg(lane, ',' order by ord) from (select lane, row_number() over () ord from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 6)) t where ord <= 6),
  'student,student,celebration,student,student,celebration', 'the All feed alternates two student wins with one celebration unit');
-- 3. Digests are per period id, even with identical labels.
select is((select count(*)::int from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48) where kind = 'digest'), 2, 'two same-label periods give two separate digests');
select is((select count(distinct period_id)::int from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48) where kind = 'digest'), 2, 'identified by period id');
select is((select sum(digest_count)::int from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48) where kind = 'digest'), 7, 'digests carry the real counts');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48)), 8, 'all units: six student wins plus two digests');
-- 4-6. Source and period filters.
select is((select count(*)::int from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 48)), 7, 'the Celebrations filter lists every celebration individually');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'student', null, null, null, null, null, 48)), 6, 'the student filter lists only student wins');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'all', '40000000-0000-4000-8000-0000000000a1', null, null, null, null, 48)), 4, 'a period filter (by id) expands exactly that period');
select throws_ok($$select * from public.public_campus_wins_v3(null, 'bogus', null)$$, '22023', null, 'an unknown source is refused');
-- 7. Pagination: walk the whole feed three units at a time with per-lane cursors; nothing duplicated or omitted.
reset role;
create function pg_temp.walk(p_page int) returns table (n int, distinct_n int) language plpgsql as $$
declare
  sb timestamptz; sbi uuid; cb timestamptz; cbi uuid; got int := 0; guard int := 0; rec record; keys text[] := '{}'; more boolean := true; taken int;
begin
  while more and guard < 20 loop
    guard := guard + 1; taken := 0; more := false;
    for rec in select * from (select f.*, row_number() over () r from public.public_campus_wins_v3(null, 'all', null, sb, sbi, cb, cbi, p_page) f) x order by r loop
      if rec.r > p_page then more := true; exit; end if;
      taken := taken + 1;
      keys := keys || (rec.kind || ':' || rec.sort_key::text);
      if rec.lane = 'student' then sb := rec.published_at; sbi := rec.sort_key; else cb := rec.published_at; cbi := rec.sort_key; end if;
    end loop;
  end loop;
  return query select cardinality(keys), (select count(distinct k)::int from unnest(keys) k);
end $$;
select is((select n from pg_temp.walk(3)), 8, 'paging three at a time visits every unit');
select is((select distinct_n from pg_temp.walk(3)), 8, 'and never repeats one');
set local role anon;
-- 8. Home preview: two student wins and one celebration; fills from the other source when one is short.
select is((select count(*) filter (where source_kind = 'student')::int || '/' || count(*) filter (where source_kind = 'system')::int from public.public_campus_wins_home()), '2/1', 'home: two student wins and one celebration');
reset role;
update app_private.campus_wins_submissions set status = 'hidden' where source_kind = 'student';
delete from public.campus_wins_public where post_id in (select id from app_private.campus_wins_submissions where source_kind = 'student');
set local role anon;
select is((select count(*)::int from public.public_campus_wins_home() where source_kind = 'system'), 3, 'home: with no student wins, three celebrations fill the slots');
reset role;
update app_private.campus_wins_submissions set status = 'approved' where source_kind = 'student';
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, template_key, public_author_name, 'omar', 'cartoon3d', moderated_at from app_private.campus_wins_submissions where source_kind = 'student';
select app_private.operator_set_feature_flag('auto_celebrations', false);
set local role anon;
select is((select count(*)::int from public.public_campus_wins_home() where source_kind = 'student'), 3, 'home: with no celebrations, three student wins fill the slots');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'system', null)), 0, 'a disabled feature shows no celebration');
reset role;
select app_private.operator_set_feature_flag('auto_celebrations', true);
select app_private.sync_recognition(200);

-- 9-14. The consented character on celebrations (same public_character contract, nothing snapshotted).
set local role anon;
select is((select avatar_key from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 48) where public_author_name = 'Fictional V23 1'), 'omar',
  'a consenting Champion celebration shows their character');
select is((select avatar_key from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 48) where public_author_name = 'Fictional V23 2'), null, 'a character without Campus Wins consent is neutral');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 48) where public_author_name = 'Fictional V23 3'), 1, 'a student with no character still has the celebration, neutral');
select is((select avatar_key from public.public_campus_win((select post_id from ids where public_author_name = 'Fictional V23 5'))), 'amara', 'the direct post shows the same character');
select is((select count(*)::int from public.public_campus_wins_home() where source_kind = 'system' and avatar_key is not null),
          (select count(*)::int from public.public_campus_wins_home() where source_kind = 'system' and public_author_name in ('Fictional V23 1', 'Fictional V23 5')), 'the home preview follows the same rule');
reset role;
update public.student_avatar_configs set character_key = 'malek' where account_id = pg_temp.aid(1);
set local role anon;
select is((select avatar_key from public.public_campus_win((select post_id from ids where public_author_name = 'Fictional V23 1'))), 'malek', 'a changed character is shown as it is now');
reset role;
update public.student_avatar_configs set show_on_campus_wins = false where account_id = pg_temp.aid(1);
set local role anon;
select is((select avatar_key from public.public_campus_win((select post_id from ids where public_author_name = 'Fictional V23 1'))), null, 'withdrawing character consent restores the neutral figure at once');
select is((select count(*)::int from public.public_campus_win((select post_id from ids where public_author_name = 'Fictional V23 1'))), 1, 'while the celebration stays public (recognition consent is separate)');
reset role;
update public.student_avatar_configs set show_on_campus_wins = true where account_id = pg_temp.aid(1);
update app_private.accounts set status = 'suspended' where id = pg_temp.aid(1);
set local role anon;
select is((select count(*)::int from public.public_campus_win((select post_id from ids where public_author_name = 'Fictional V23 1'))), 0, 'a suspended account disappears from every surface');
select is((select jsonb_array_length(digest_faces) from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48) where kind = 'digest' and period_id = '40000000-0000-4000-8000-0000000000a2'), 3, 'a digest shows up to three faces');
select is((select count(*)::int from public.public_campus_wins_v3(null, 'all', null, null, null, null, null, 48) f, jsonb_array_elements(f.digest_faces) e where f.kind = 'digest' and e ->> 'avatar_key' = 'tariq'), 0, 'a digest never includes an unconsented character');
reset role;
update app_private.accounts set status = 'active' where id = pg_temp.aid(1);

-- 15-: Engagement. Off by default, enforced inside the RPCs.
select pg_temp.as_user(pg_temp.uid(15)::text, 'aal2'); set local role authenticated;
select throws_ok($$select * from public.staff_engagement_summary(4)$$, 'AAW05', null, 'direct staff access fails closed while engagement_metrics is off');
reset role;
select pg_temp.as_user(pg_temp.uid(8)::text); set local role authenticated;
select public.record_engagement('wins_view', 'all');
reset role;
select is((select count(*)::int from app_private.engagement_visits), 0, 'nothing is recorded while engagement_metrics is off');
select app_private.operator_set_feature_flag('engagement_metrics', true);
select pg_temp.as_user(pg_temp.uid(8)::text); set local role authenticated;
select public.record_engagement('wins_view', 'all');
select public.record_engagement('wins_view', 'all');
reset role;
select is((select count(*)::int from app_private.engagement_visits), 1, 'a repeat visit on the same day is one row');
select pg_temp.as_user(pg_temp.uid(15)::text, 'aal2'); set local role authenticated;
-- Synthetic: six students each visiting on seven separate days of the current week (42 student-days).
reset role;
delete from app_private.engagement_visits;
insert into app_private.engagement_weeks (week_start) values (date_trunc('week', app_private.institution_local(now()))::date) on conflict do nothing;
insert into app_private.engagement_visits (week_start, actor_hash, day, event, source)
select date_trunc('week', app_private.institution_local(now()))::date, md5('salt' || s), (date_trunc('week', app_private.institution_local(now()))::date + d), 'wins_view', 'all'
from generate_series(1, 6) s, generate_series(0, 6) d;
select pg_temp.as_user(pg_temp.uid(15)::text, 'aal2'); set local role authenticated;
select is((select visitors_week from public.staff_engagement_summary(1)), '6', 'six students visiting on seven days each are SIX weekly visitors, not 42');
select is((select student_days from public.staff_engagement_summary(1)), '42', 'and 42 student-days, labelled separately');
reset role;
-- One student alone is suppressed rather than exposed.
delete from app_private.engagement_visits where actor_hash <> md5('salt1');
select pg_temp.as_user(pg_temp.uid(15)::text, 'aal2'); set local role authenticated;
select is((select visitors_week from public.staff_engagement_summary(1)), '<5', 'a group under five is suppressed');
reset role;
-- Hash identity: weekly, salted, not the account id.
select ok(not exists (select 1 from app_private.engagement_visits where actor_hash = md5(pg_temp.aid(8)::text) or actor_hash = md5(pg_temp.uid(8)::text)), 'stored identifiers are salted, not plain hashes of the account');
-- Cairo is UTC+2 in December: 22:30 UTC on Sunday is already 00:30 Monday there; 21:30 UTC is still Sunday evening.
select is(date_trunc('week', app_private.institution_local(timestamptz '2026-12-06 22:30+00'))::date, date '2026-12-07', 'week boundaries follow the institutional timezone: Monday 00:30 Cairo');
select is(date_trunc('week', app_private.institution_local(timestamptz '2026-12-06 21:30+00'))::date, date '2026-11-30', 'and Sunday 23:30 Cairo is still the previous week');

select * from finish();
rollback;
