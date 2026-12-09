-- Campus Wins V2 1A-3/1A-4: consent, publication effects, visibility at read time, notifications.
-- Fictional records only.
begin;
set local search_path = public, extensions;
select plan(30);

create function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;
create function pg_temp.uid(n int) returns text language sql as $$ select '10000000-0000-4000-8000-0000000000d' || n $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000d' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'fictional-v22-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 5) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000d' || n)::uuid, ('10000000-0000-4000-8000-0000000000d' || n)::uuid, 'active', false, 'Fictional V22 ' || n
from generate_series(1, 5) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000d' || n)::uuid, 'student' from generate_series(1, 5) as n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select ('20000000-0000-4000-8000-0000000000d' || n)::uuid, 'v22-student' || n, 'fictional-v22-' || n || '@example.test' from generate_series(1, 5) as n;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true;

-- Two new periods (after the cutoff) and one old one; d1 Champion, d2 Podium(new period), d3 Podium(old period).
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'notifications', 'achievement_notifications', 'auto_celebrations', 'celebration_popups']) as f;
select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes');
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values
  ('40000000-0000-4000-8000-0000000000d1', '2026-27:v22-new', 'academic_rank', 'Week 7', now()),
  ('40000000-0000-4000-8000-0000000000d2', '2026-27:v22-old', 'academic_rank', 'Week 1', now() - interval '3 days');
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000d1', 9701, '2026-27', 'Week 7', 'level_only', now(), now(), false, 1, 10);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select '30000000-0000-4000-8000-0000000000d1', 4, p, 'Fictional V22 ' || p from generate_series(1, 3) as p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
select '30000000-0000-4000-8000-0000000000d1', 4, p, ('20000000-0000-4000-8000-0000000000d' || p)::uuid from generate_series(1, 3) as p;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  ('20000000-0000-4000-8000-0000000000d1', 'champion', '40000000-0000-4000-8000-0000000000d1', 4, 1, 9701, now()),
  ('20000000-0000-4000-8000-0000000000d2', 'podium', '40000000-0000-4000-8000-0000000000d1', 4, 2, 9701, now()),
  ('20000000-0000-4000-8000-0000000000d3', 'podium', '40000000-0000-4000-8000-0000000000d2', 4, 3, 9701, now());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000d2', 9702, '2026-27', 'Week 1', 'level_only', now(), now(), false, 1, 10);
insert into public.published_level_rows (snapshot_id, level, position, public_name) values ('30000000-0000-4000-8000-0000000000d2', 4, 3, 'Fictional V22 3');
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values ('30000000-0000-4000-8000-0000000000d2', 4, 3, '20000000-0000-4000-8000-0000000000d3');
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values
  ('30000000-0000-4000-8000-0000000000d1', '40000000-0000-4000-8000-0000000000d1'),
  ('30000000-0000-4000-8000-0000000000d2', '40000000-0000-4000-8000-0000000000d2');
insert into app_private.reward_events (period_id, event_kind, reason_code) values
  ('40000000-0000-4000-8000-0000000000d1', 'processed', 'v9701-grant-g1-r3'),
  ('40000000-0000-4000-8000-0000000000d2', 'processed', 'v9702-grant-g1-r1');

-- 1-3. Without consent nothing is public, but the student is told (with an invitation) and the sync is idempotent.
select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'system'), 0, 'no celebration is public before consent');
select is((select count(*)::int from app_private.notifications where kind = 'achievement.earned' and invitation = 'open'), 2, 'the two new-period achievements get a private notice with an open invitation (historical one gets none)');
select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.notifications where kind = 'achievement.earned'), 2, 'a second sync creates no duplicate notice');

-- 4-8. Consent publishes new achievements only; the earlier (pre-consent) one is not public until restored.
select pg_temp.as_user(pg_temp.uid(1));
select is((select auto_celebrate from public.save_my_recognition_settings(true)), true, 'a student opts in to automatic celebrations');
reset role; select app_private.sync_recognition(200);
select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'system'), 0, 'an achievement earned before consent stays private');
select pg_temp.as_user(pg_temp.uid(1)); set local role authenticated;
select is((select can_restore from public.my_recognition_settings()), 1, 'the student can see one earlier celebration to restore');
select is(public.restore_my_earlier_celebrations(), 1, 'an explicit restore allows exactly that achievement');
reset role;
select is((select tier from app_private.visible_campus_wins where source_kind = 'system'), 'champion', 'the restored celebration is public at the earned tier');
select is((select template_key from app_private.visible_campus_wins where source_kind = 'system'), 'rank_champion', 'it uses the system template and no look');

-- 9-12. The historical achievement is never published, even with consent and restore.
select pg_temp.as_user(pg_temp.uid(3)); set local role authenticated;
select public.save_my_recognition_settings(true);
reset role; select app_private.sync_recognition(200);
select ok(not exists (select 1 from app_private.campus_wins_submissions where owner_account_id = '20000000-0000-4000-8000-0000000000d3' and source_kind = 'system'), 'a pre-cutoff achievement is never published');
select ok(not exists (select 1 from app_private.notifications where recipient_account_id = '20000000-0000-4000-8000-0000000000d3'), 'and never notifies');

-- 13-17. Reactions: unique eligible reactor, self ignored, toggles do not inflate, grouped.
create temp table win as select post_id from app_private.visible_campus_wins where source_kind = 'system';
grant select on win to authenticated;
select pg_temp.as_user(pg_temp.uid(1)); set local role authenticated;
select throws_ok($$select public.set_campus_win_reaction((select post_id from win), 'fire')$$, 'AAW06', null, 'self reaction is refused');
select pg_temp.as_user(pg_temp.uid(4));
select is(public.set_campus_win_reaction((select post_id from win), 'fire'), 'fire', 'another student reacts');
select public.set_campus_win_reaction((select post_id from win), 'fire');
select public.set_campus_win_reaction((select post_id from win), 'heart');
select pg_temp.as_user(pg_temp.uid(5));
select public.set_campus_win_reaction((select post_id from win), 'clap');
reset role;
select is((select event_count from app_private.notifications where kind = 'reactions.received'), 2, 'two unique reactors make one grouped notice of count 2 despite toggling');
select pg_temp.as_user(pg_temp.uid(1)); set local role authenticated;
select is((select unread from public.my_notification_summary()), 2, 'the unread count is the grouped notice plus the achievement notice');
select is((select pg_catalog.count(*)::int from public.my_notifications()), 2, 'the inbox lists them, recipient-only');
select pg_temp.as_user(pg_temp.uid(4));
select is((select pg_catalog.count(*)::int from public.my_notifications()), 0, 'another student sees none of them');

-- 18-20. Read state, one-time celebration acknowledgement.
select pg_temp.as_user(pg_temp.uid(1));
select is((select celebration_tier from public.my_notification_summary()), 'champion', 'a Champion celebration is pending for the popup');
select public.mark_celebration_shown((select celebration_id from public.my_notification_summary()));
select is((select celebration_id from public.my_notification_summary()), null, 'it is shown once only');
select is(public.mark_notifications_read(null, true), 0, 'mark all read leaves zero unread');

-- 21-24. Revocation withdraws quietly: post gone from every read surface, notices unavailable, reactions kept.
reset role;
update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error' where account_id = '20000000-0000-4000-8000-0000000000d1';
select ok(not exists (select 1 from app_private.visible_campus_wins where source_kind = 'system'), 'a revoked entitlement hides the celebration at read time, before any sync');
select app_private.sync_recognition(200);
select is((select status from app_private.campus_wins_submissions where source_kind = 'system' and owner_account_id = '20000000-0000-4000-8000-0000000000d1'), 'withdrawn', 'the sync then records a quiet withdrawal');
select is((select pg_catalog.count(*)::int from app_private.campus_wins_reactions where post_id = (select post_id from win)), 2, 'reactions are retained');
select pg_temp.as_user(pg_temp.uid(1)); set local role authenticated;
select is((select unread from public.my_notification_summary()), 0, 'no unread count for unavailable content');

-- 25-27. Moderators can hide a celebration but never approve one; decline invitation; settings.
reset role;
select pg_temp.as_user(pg_temp.uid(2)); set local role authenticated;
select public.save_my_notification_settings(true, true, false, false);
select is((select reactions from public.my_notification_settings()), false, 'preferences persist');
select is((select count(*)::int from public.my_notifications() where invitation = 'open'), 1, 'the other student has an open invitation');
select is(public.decline_celebration_invitation((select id from public.my_notifications() where invitation = 'open')), true, 'declining is allowed and final');
reset role;

-- 28-30. Privacy and flag-off.
select ok(not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r, unnest(array['notifications', 'reaction_notice_ledger', 'student_notification_settings', 'student_recognition_settings', 'celebration_allowances', 'feed_cursors']) as t,
    unnest(array['select', 'insert', 'update', 'delete']) as p where has_table_privilege(r, 'app_private.' || t, p)), 'all new tables are closed to browser roles');
select app_private.operator_set_feature_flag('auto_celebrations', false);
select ok(not exists (select 1 from app_private.visible_campus_wins where source_kind = 'system'), 'turning the flag off hides every celebration immediately');
select app_private.operator_set_feature_flag('notifications', false);
select pg_temp.as_user(pg_temp.uid(2)); set local role authenticated;
select is((select enabled from public.my_notification_summary()), false, 'with the flag off the summary is empty and disabled');

select * from finish();
rollback;
