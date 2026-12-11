-- Campus Wins V2 1A-2: recognition core. Achievements derive from committed reward state only;
-- the sync is idempotent, bounded, recoverable and never part of a reward transaction.
-- Fictional records only.
begin;
set local search_path = public, extensions;
select plan(51);

create function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.process(p_snapshot uuid, p_mode text) returns jsonb language plpgsql as $$
declare expected int;
begin
  expected := (public.preview_rank_rewards(p_snapshot, '2026-27:week-5') #>> array['expectedChanges', p_mode])::int;
  return public.process_rank_rewards(p_snapshot, '2026-27:week-5', 'Week 5', p_mode, expected);
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000c' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'fictional-v21-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 9) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000c' || n)::uuid, ('10000000-0000-4000-8000-0000000000c' || n)::uuid, 'active', false, 'Fictional V21 ' || n
from generate_series(1, 9) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000c' || n)::uuid, 'student' from generate_series(1, 5) as n;
insert into app_private.account_role_grants (account_id, role_name) values ('20000000-0000-4000-8000-0000000000c9', 'admin');
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select ('20000000-0000-4000-8000-0000000000c' || n)::uuid, 'v21-student' || n, 'fictional-v21-' || n || '@example.test'
from generate_series(1, 5) as n;

insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000c1', 9501, '2026-27', 'Week 5', 'level_only', now(), now(), false, 3, 30),
       ('30000000-0000-4000-8000-0000000000c2', 9502, '2026-27', 'Week 5', 'level_only', now(), now(), false, 3, 30),
       ('30000000-0000-4000-8000-0000000000c3', 9503, '2026-27', 'Week 6', 'level_only', now(), now(), false, 3, 30);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select ('30000000-0000-4000-8000-0000000000c' || s)::uuid, lvl, pos, 'Fictional V21 ' || s || ' ' || chr(64 + lvl) || chr(64 + pos)
from generate_series(1, 3) as s, generate_series(4, 6) as lvl, generate_series(1, 10) as pos;
-- Week 5: c1 L4#1 (Champion), c2 L4#2 (Podium), c3 L5#7 (Elite), c4 L6#1 (Champion). Correction: c2 first, c1 second.
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('30000000-0000-4000-8000-0000000000c1', 4, 1, '20000000-0000-4000-8000-0000000000c1'),
  ('30000000-0000-4000-8000-0000000000c1', 4, 2, '20000000-0000-4000-8000-0000000000c2'),
  ('30000000-0000-4000-8000-0000000000c1', 5, 7, '20000000-0000-4000-8000-0000000000c3'),
  ('30000000-0000-4000-8000-0000000000c1', 6, 1, '20000000-0000-4000-8000-0000000000c4'),
  ('30000000-0000-4000-8000-0000000000c2', 4, 1, '20000000-0000-4000-8000-0000000000c2'),
  ('30000000-0000-4000-8000-0000000000c2', 4, 2, '20000000-0000-4000-8000-0000000000c1'),
  ('30000000-0000-4000-8000-0000000000c2', 5, 7, '20000000-0000-4000-8000-0000000000c3'),
  ('30000000-0000-4000-8000-0000000000c2', 6, 1, '20000000-0000-4000-8000-0000000000c4'),
  ('30000000-0000-4000-8000-0000000000c3', 4, 9, '20000000-0000-4000-8000-0000000000c1');
update public.published_leaderboard_snapshots set is_current = false where is_current;
update public.published_leaderboard_snapshots set is_current = true where id = '30000000-0000-4000-8000-0000000000c1';
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true;

-- 1-2. Everything private; the staff surfaces are authenticated-only and the sync is owner-only.
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['recognition_config', 'achievements', 'achievement_history', 'recognition_work', 'recognition_status']) as t,
    unnest(array['select', 'insert', 'update', 'delete']) as p where has_table_privilege(r, 'app_private.' || t, p)), 'recognition tables are closed to every browser and service role');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['app_private.sync_recognition(integer)', 'app_private.recognition_desired(uuid,uuid)',
    'app_private.operator_set_celebration_cutoff(timestamptz)', 'app_private.recognition_record_failure(uuid,uuid,text,text,text)']) as f where has_function_privilege(r, f, 'execute'))
  and has_function_privilege('authenticated', 'public.run_recognition_sync()', 'execute') and not has_function_privilege('anon', 'public.run_recognition_sync()', 'execute')
  and not has_function_privilege('service_role', 'public.recognition_health()', 'execute'), 'the sync and its helpers are owner-only; staff RPCs are authenticated-only');

-- Grant Week 5 the way staff do, as an admin at AAL2.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select is((pg_temp.process('30000000-0000-4000-8000-0000000000c1', 'grant') ->> 'granted')::int, 9, 'staff grant the Week 5 rewards');
reset role;
-- 4. Pin the processed-event format the sync parses.
select matches((select reason_code from app_private.reward_events where event_kind = 'processed' order by id desc limit 1), '^v9501-grant-g9-r0$', 'the processed reason code keeps the format the sync relies on');

-- 5-6. With the flag off nothing is recorded; the reward state is untouched.
select is(app_private.sync_recognition(200), '{"enabled": false}'::jsonb, 'the sync is a no-op while recognition_intake is off');
select is((select count(*)::int from app_private.achievements), 0, 'no achievement exists while intake is off');
select is((select count(*)::int from app_private.recognition_desired(null) where state = 'active'), 4, 'the desired state has four active achievements (derived, not stored)');
select is((select string_agg(effective_tier, ',' order by account_id) from app_private.recognition_desired(null)), 'champion,podium,elite,champion', 'Champion, Podium, Elite and Champion for c1..c4');

-- 7. Turn intake on: the sync records exactly the four, with history, and is idempotent.
select app_private.operator_set_feature_flag('recognition_intake', true);
select is((app_private.sync_recognition(200) ->> 'recorded')::int, 4, 'the first run records four achievements');
select is((select count(*)::int from app_private.achievement_history where change = 'earned'), 4, 'each has an earned history entry');
create temp table before_rerun as select id, revision from app_private.achievements;
select is(app_private.sync_recognition(200) - 'enabled' - 'busy', '{"examined": 0, "recorded": 0, "effects": 0, "failed": 0, "stalled": 0}'::jsonb, 'a second run examines and writes nothing');
select is((select count(*)::int from app_private.achievements a join before_rerun b using (id, revision)), 4, 'no revision changed');

-- 9. Correction published but only granted (not reconciled): Podium is shown for c1, with a reconcile hint.
update public.published_leaderboard_snapshots set is_current = false where is_current;
update public.published_leaderboard_snapshots set is_current = true where id = '30000000-0000-4000-8000-0000000000c2';
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select pg_temp.process('30000000-0000-4000-8000-0000000000c2', 'grant');
reset role;
select app_private.sync_recognition(200);
select is((select row(entitled_tier, effective_tier, reference_tier, reconcile_suggested)::text from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c1'),
  row('champion', 'podium', 'podium', true)::text, 'a stale Champion entitlement is capped by the live evidence and flagged for reconcile');
select is((select effective_tier from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c2'), 'champion', 'the corrected winner is Champion');
-- 11. Reconcile: same achievements, tiers moved, history upgraded/downgraded.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select pg_temp.process('30000000-0000-4000-8000-0000000000c2', 'reconcile');
reset role;
select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.achievements), 4, 'a correction creates no second achievement for the same period');
select is((select string_agg(change, ',' order by id) from app_private.achievement_history where achievement_id = (select id from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c1')),
  'earned,downgraded', 'c1 earned Champion then was downgraded by the correction');
select is((select string_agg(change, ',' order by id) from app_private.achievement_history where achievement_id = (select id from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c2')),
  'earned,upgraded', 'c2 was upgraded by the correction (same achievement)');
select is((select reconcile_suggested from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c1'), false, 'the hint clears once reconciled');

-- 15-17. Revocation and regrant.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select public.revoke_cosmetic_entitlement('v21-student3', 'elite', '2026-27:week-5', 'granted_in_error');
reset role;
select app_private.sync_recognition(200);
select is((select state from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c3'), 'revoked', 'a revoked entitlement revokes the achievement');
select is((select effective_tier from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c3'), null, 'a revoked achievement has no effective tier');
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select pg_temp.process('30000000-0000-4000-8000-0000000000c2', 'reconcile');
reset role;
select app_private.sync_recognition(200);
select is((select string_agg(change, ',' order by id) from app_private.achievement_history where achievement_id = (select id from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c3')),
  'earned,revoked,restored', 'a regrant restores the same achievement');

-- 18. An intermediate state that was granted and revoked before any sync is never recorded.
insert into app_private.reward_periods (id, period_key, source_kind, label) values ('40000000-0000-4000-8000-0000000000c1', '2026-27:week-9', 'academic_rank', 'Week 9');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at, revoked_at, revoke_reason)
values ('20000000-0000-4000-8000-0000000000c5', 'podium', '40000000-0000-4000-8000-0000000000c1', 4, 2, 9501, now(), now(), 'granted_in_error');
select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c5'), 0, 'granted-then-revoked before the sync ran is never celebrated');

-- 19-20. Unparseable or missing evidence is held for review, never published.
update app_private.cosmetic_entitlements set revoked_at = null, revoke_reason = null, granted_at = now()
where account_id = '20000000-0000-4000-8000-0000000000c5' and period_id = '40000000-0000-4000-8000-0000000000c1';
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000c1', 'processed', 'weird-format');
select app_private.sync_recognition(200);
select is((select state from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c5'), 'needs_review', 'unverifiable evidence is held as needs_review');
select is((select effective_tier from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c5'), null, 'and carries no tier');

-- 21-25. Failure isolation, backoff, stall, change resets, audited retry.
alter table app_private.achievements add constraint inject_failure check (period_id <> '40000000-0000-4000-8000-0000000000c2');
insert into app_private.reward_periods (id, period_key, source_kind, label) values ('40000000-0000-4000-8000-0000000000c2', '2026-27:week-10', 'academic_rank', 'Week 10');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
values ('20000000-0000-4000-8000-0000000000c4', 'elite', '40000000-0000-4000-8000-0000000000c2', 4, 9, 9503, now());
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000c2', 'processed', 'v9503-grant-g1-r0');
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('30000000-0000-4000-8000-0000000000c3', '40000000-0000-4000-8000-0000000000c2');
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values ('30000000-0000-4000-8000-0000000000c3', 4, 8, '20000000-0000-4000-8000-0000000000c4');
create temp table failing as select app_private.sync_recognition(200) as r;
select is((select (r ->> 'failed')::int from failing), 1, 'one failing unit is isolated and counted');
select ok((select state = 'retrying' and attempts = 1 and last_error = '23514' and next_attempt_at > now() from app_private.recognition_work), 'it is retried later, recording only the SQLSTATE');
select is((app_private.sync_recognition(200) ->> 'examined')::int, 0, 'the backoff keeps the failing unit out of the next run');
do $$ begin for i in 1..8 loop
  update app_private.recognition_work set next_attempt_at = pg_catalog.clock_timestamp() - interval '1 minute';
  perform app_private.sync_recognition(200);
end loop; end $$;
select is((select state || attempts::text from app_private.recognition_work), 'stalled8', 'eight failures stall the unit');
update app_private.recognition_work set next_attempt_at = pg_catalog.clock_timestamp() - interval '1 minute';
select is((app_private.sync_recognition(200) ->> 'examined')::int, 0, 'a stalled unit is skipped automatically, never discarded');
-- An authoritative change (new desired state) is processed again and restarts the count.
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
values ('20000000-0000-4000-8000-0000000000c4', 'podium', '40000000-0000-4000-8000-0000000000c2', 4, 8, 9503, now());
select app_private.sync_recognition(200);
select is((select attempts::int from app_private.recognition_work), 1, 'a changed desired state resets the attempts');
alter table app_private.achievements drop constraint inject_failure;
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select ok(public.retry_recognition_work((public.recognition_health() -> 'failures' -> 0 ->> 'ref')), 'an admin retries the failing item by its opaque reference');
reset role;
select is((select count(*)::int from app_private.audit_events where action_key = 'recognition.retry'), 1, 'the retry is audited');
select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.recognition_work), 0, 'the work item is cleared once the unit succeeds');
select ok(exists (select 1 from app_private.achievements where account_id = '20000000-0000-4000-8000-0000000000c4' and period_id = '40000000-0000-4000-8000-0000000000c2'), 'and the achievement is now recorded');

-- 31-34. Staff surfaces: health shows counts and opaque references only; students and AAL1 are refused.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c1');
set local role authenticated;
select throws_ok($$select public.recognition_health()$$, '42501', null, 'students cannot read recognition health');
select throws_ok($$select public.run_recognition_sync()$$, '42501', null, 'students cannot run the sync');
reset role;
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal1');
set local role authenticated;
select throws_ok($$select public.recognition_health()$$, '42501', null, 'an administrator at AAL1 is refused');
reset role;
select pg_temp.as_user('10000000-0000-4000-8000-0000000000c9', 'aal2');
set local role authenticated;
select ok((select (public.recognition_health() ->> 'stale')::boolean = false and (public.recognition_health() -> 'flags' ->> 'recognitionIntake')::boolean), 'health reports a fresh, enabled run');
select ok(public.recognition_health()::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-' and public.recognition_health()::text !~ 'Fictional', 'health contains no account ids or names');
select is((public.run_recognition_sync() ->> 'enabled')::boolean, true, 'an administrator can run the sync now');
reset role;

-- 37-41. The cutoff is owner-only and forward-only.
select is(app_private.operator_set_celebration_cutoff(now() + interval '1 hour')::timestamptz > now(), true, 'the owner sets a forward cutoff');
select throws_ok($$select app_private.operator_set_celebration_cutoff(now())$$, '22023', null, 'the cutoff cannot move backward');
select throws_ok($$select app_private.operator_set_celebration_cutoff(now() - interval '2 hours')$$, '22023', null, 'nor into the past');
select throws_ok($$select app_private.operator_set_celebration_cutoff(null)$$, '22023', null, 'a time is required');
select is((select count(*)::int from app_private.audit_events where action_key = 'recognition.cutoff_set'), 1, 'setting it is audited');

-- 42-45. No trigger on any reward table; reward history stays append-only; the schedule is installed.
select is((select count(*)::int from pg_trigger where tgrelid in ('app_private.cosmetic_entitlements'::regclass, 'app_private.reward_period_snapshots'::regclass,
  'app_private.reward_periods'::regclass, 'app_private.published_level_row_links'::regclass) and not tgisinternal), 0, 'no trigger exists on the entitlement or publication tables');
select is((select array_agg(tgname::text order by tgname) from pg_trigger where tgrelid = 'app_private.reward_events'::regclass and not tgisinternal), array['reward_events_append_only'], 'reward_events keeps only its append-only guard');
select is((select schedule from cron.job where jobname = 'academic-arena-recognition-sync'), '*/5 * * * *', 'the five-minute fallback is scheduled');
select ok(not exists (select 1 from app_private.feature_flags where enabled and flag_key not in ('recognition_intake')), 'only the flag this test turned on is on');

-- 46-47. Achievements never expose scores or account data through any browser-callable function.
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like '%recognition%'
  and p.proname <> 'search_recognition_students' -- Release 2: AAL2 recognizers pick a student by approved public name; covered by the Release 2 suite
  and pg_get_function_result(p.oid) ~* 'account_id|score|attendance'), 'no public recognition function returns account ids, scores or attendance');
select is((select count(*)::int from app_private.achievements where state = 'active' and effective_tier is null), 0, 'an active achievement always has a tier');

select * from finish();
rollback;
