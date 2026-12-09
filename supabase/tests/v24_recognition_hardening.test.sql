-- Campus Wins V2 hardening: consent lifecycle (owner decision D2), read-time authority (R4), invitation,
-- notification and one-time-celebration semantics. Fictional records only.
begin;
set local search_path = public, extensions;
select plan(66);

create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(p_n), 2, '0')), true);
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(p_n), 2, '0')), 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('20000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid $$;
create function pg_temp.vis(p_n int) returns int language sql as $$ select count(*)::int from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(p_n) and source_kind = 'system' $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-v24-' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 14) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select pg_temp.aid(n), ('10000000-0000-4000-8000-0000000000' || lpad(to_hex(n), 2, '0'))::uuid, 'active', false, 'Fictional V24 ' || n from generate_series(1, 14) as n;
insert into app_private.account_role_grants (account_id, role_name) select pg_temp.aid(n), 'student' from generate_series(1, 14) as n;
insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
select pg_temp.aid(n), 'v24-student' || n, 'fictional-v24-' || n || '@example.test' from generate_series(1, 14) as n;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true, avatar_personalization = true;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake', 'notifications', 'achievement_notifications', 'auto_celebrations', 'celebration_popups']) as f;
select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes');
select app_private.sync_recognition(10);   -- records when the feature was first on

-- Period P1 (new). Evidence: one publication, linked positions: s1 L4#1 champion, s2 L4#2 podium, s3 L4#3 podium,
-- s4 L5#1 champion, s5 L5#2 podium, s6 L5#3 podium.
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values
  ('40000000-0000-4000-8000-0000000000b1', '2026-27:v24-a', 'academic_rank', 'Week 21', clock_timestamp());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000b1', 9901, '2026-27', 'Week 21', 'level_only', now(), now(), false, 2, 20);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select '30000000-0000-4000-8000-0000000000b1', l, p, 'Fictional V24 ' || l || p from generate_series(4, 5) l, generate_series(1, 3) p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('30000000-0000-4000-8000-0000000000b1', 4, 1, pg_temp.aid(1)), ('30000000-0000-4000-8000-0000000000b1', 4, 2, pg_temp.aid(2)), ('30000000-0000-4000-8000-0000000000b1', 4, 3, pg_temp.aid(3)),
  ('30000000-0000-4000-8000-0000000000b1', 5, 1, pg_temp.aid(4)), ('30000000-0000-4000-8000-0000000000b1', 5, 2, pg_temp.aid(5)), ('30000000-0000-4000-8000-0000000000b1', 5, 3, pg_temp.aid(6));
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('30000000-0000-4000-8000-0000000000b1', '40000000-0000-4000-8000-0000000000b1');
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000b1', 'processed', 'v9901-grant-g1-r6');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  (pg_temp.aid(1), 'champion', '40000000-0000-4000-8000-0000000000b1', 4, 1, 9901, now()), (pg_temp.aid(2), 'podium', '40000000-0000-4000-8000-0000000000b1', 4, 2, 9901, now()),
  (pg_temp.aid(3), 'podium', '40000000-0000-4000-8000-0000000000b1', 4, 3, 9901, now()), (pg_temp.aid(4), 'champion', '40000000-0000-4000-8000-0000000000b1', 5, 1, 9901, now()),
  (pg_temp.aid(5), 'podium', '40000000-0000-4000-8000-0000000000b1', 5, 2, 9901, now()), (pg_temp.aid(6), 'podium', '40000000-0000-4000-8000-0000000000b1', 5, 3, 9901, now());
-- s2, s3, s4, s5 consented BEFORE earning (automatic path); s1 and s6 have not.
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at) select pg_temp.aid(n), true, now() - interval '1 hour' from generate_series(2, 5) n;
select app_private.sync_recognition(200);
create temp table notice as select n.id, n.recipient_account_id from app_private.notifications n where n.kind = 'achievement.earned';
grant select on notice to authenticated;

select is((select count(*)::int from app_private.visible_campus_wins where source_kind = 'system'), 4, 'only the consenting students are public');
select is((select invitation from app_private.notifications where recipient_account_id = pg_temp.aid(1) and kind = 'achievement.earned'), 'open', 'a non-consenting Champion gets a private invitation');

-- ============ SEQUENCE A: invitation path (owner decision D2) ============
select pg_temp.as_user(1); set local role authenticated;
select is(public.accept_celebration_invitation((select id from notice where recipient_account_id = pg_temp.aid(1))), true, 'A1: accepting the invitation publishes the celebration');
reset role;
select is(pg_temp.vis(1), 1, 'A2: it is public');
select pg_temp.as_user(1); set local role authenticated;
select is((select auto_celebrate from public.save_my_recognition_settings(false)), false, 'A3: the student withdraws automatic recognition');
reset role;
select is(pg_temp.vis(1), 0, 'A4: it disappears from the read contract at once (feed, post, home and reactions all read it)');
select is((select status from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(1) and source_kind = 'system'), 'withdrawn', 'A4b: and the post is quietly withdrawn immediately, not at the next sync');
select app_private.sync_recognition(200);
select is(pg_temp.vis(1), 0, 'A5: a sync does not bring it back');
select pg_temp.as_user(1); set local role authenticated;
select is((select auto_celebrate from public.save_my_recognition_settings(true)), true, 'A6: turning automatic recognition back on');
reset role;
select app_private.sync_recognition(200);
select is(pg_temp.vis(1), 0, 'A7: the earlier celebration stays hidden (the old invitation acceptance does not bypass withdrawal)');
select pg_temp.as_user(1); set local role authenticated;
select is((select state from public.my_recognition() limit 1), 'earlier', 'A7b: it is offered for explicit restore');
select is(public.accept_celebration_invitation((select id from notice where recipient_account_id = pg_temp.aid(1))), false, 'A8: re-accepting the old invitation is idempotent and does not publish');
select is(public.restore_my_earlier_celebrations(), 1, 'A9: explicit restore');
reset role;
select is(pg_temp.vis(1), 1, 'A10: only now is it public again');

-- ============ SEQUENCE B: automatic consent path ============
select is(pg_temp.vis(2), 1, 'B1: an automatically consented celebration is public');
select pg_temp.as_user(2); set local role authenticated;
select public.save_my_recognition_settings(false);
reset role;
select is(pg_temp.vis(2), 0, 'B2: withdrawal hides it');
select pg_temp.as_user(2); set local role authenticated;
select public.save_my_recognition_settings(true);
reset role;
select app_private.sync_recognition(200);
select is(pg_temp.vis(2), 0, 'B3: re-consent does not restore it');
select pg_temp.as_user(2); set local role authenticated;
select is(public.restore_my_earlier_celebrations(), 1, 'B4: explicit restore');
reset role;
select is(pg_temp.vis(2), 1, 'B5: public again, intentionally');
select ok((select count(*) from app_private.audit_events where target_account_id = pg_temp.aid(2) and action_key like 'recognition.%') >= 3, 'B6: consent changes and restore are audited');

-- A future achievement after new consent is celebrated automatically.
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values ('40000000-0000-4000-8000-0000000000b2', '2026-27:v24-b', 'academic_rank', 'Week 22', clock_timestamp());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000b2', 9902, '2026-27', 'Week 22', 'level_only', now(), now(), false, 1, 10);
insert into public.published_level_rows (snapshot_id, level, position, public_name) values ('30000000-0000-4000-8000-0000000000b2', 4, 1, 'Fictional V24 next');
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values ('30000000-0000-4000-8000-0000000000b2', 4, 1, pg_temp.aid(2));
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('30000000-0000-4000-8000-0000000000b2', '40000000-0000-4000-8000-0000000000b2');
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000b2', 'processed', 'v9902-grant-g1-r1');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
values (pg_temp.aid(2), 'champion', '40000000-0000-4000-8000-0000000000b2', 4, 1, 9902, clock_timestamp());
select app_private.sync_recognition(200);
select is(pg_temp.vis(2), 2, 'B7: a later achievement after re-consent is celebrated automatically');
-- Another LIVE period does not invalidate the earlier historical one.
select is((select count(*)::int from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(2) and period_label = 'Week 21'), 1, 'B8: the older period stays valid while a newer period is live');

-- The read contract enforces the consent epoch by itself, even if a recorded post still says 'approved'.
update app_private.student_recognition_settings set consented_at = clock_timestamp() where account_id = pg_temp.aid(2);
select is(pg_temp.vis(2), 0, 'B9: a post recorded as approved is hidden when its achievement predates the current consent period');
update app_private.student_recognition_settings set consented_at = now() - interval '1 hour' where account_id = pg_temp.aid(2);
select is(pg_temp.vis(2), 2, 'B10: and visible again once the epoch is restored (nothing was lost by the check)');

-- ============ READ-TIME AUTHORITY (R4): between a committed change and the next sync ============
-- s3 (podium): the entitlement is revoked; no sync yet.
update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error' where account_id = pg_temp.aid(3);
select is(pg_temp.vis(3), 0, 'R4-1: a revoked entitlement is invisible on the next read, before any sync');
select is(app_private.notification_available((select id from notice where recipient_account_id = pg_temp.aid(3))), false, 'R4-2: its notification is unavailable');
select pg_temp.as_user(3); set local role authenticated;
select is((select unread from public.my_notification_summary()), 0, 'R4-3: and does not count as unread');
select is((select celebration_id from public.my_notification_summary()), null, 'R4-4: nor is it a pop-up candidate');
select is((select state from public.my_recognition()), 'withdrawn', 'R4-5: private history shows the neutral correction state');
select is((select tier from public.my_recognition()), null, 'R4-5b: with no tier claimed');
reset role;
-- s4 (champion): a processed correction (new publication) moves them to position 2 before the entitlement is reconciled.
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
values ('30000000-0000-4000-8000-0000000000b3', 9903, '2026-27', 'Week 21', 'level_only', now(), now(), false, 2, 20);
insert into public.published_level_rows (snapshot_id, level, position, public_name) select '30000000-0000-4000-8000-0000000000b3', l, p, 'Fictional V24 c' || l || p from generate_series(4, 5) l, generate_series(1, 3) p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('30000000-0000-4000-8000-0000000000b3', 4, 1, pg_temp.aid(1)), ('30000000-0000-4000-8000-0000000000b3', 4, 2, pg_temp.aid(2)), ('30000000-0000-4000-8000-0000000000b3', 4, 3, pg_temp.aid(3)),
  ('30000000-0000-4000-8000-0000000000b3', 5, 1, pg_temp.aid(5)), ('30000000-0000-4000-8000-0000000000b3', 5, 2, pg_temp.aid(4)), ('30000000-0000-4000-8000-0000000000b3', 5, 3, pg_temp.aid(6));
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('30000000-0000-4000-8000-0000000000b3', '40000000-0000-4000-8000-0000000000b1');
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000b1', 'processed', 'v9903-reconcile-g2-r1');
select is((select tier from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(4) and source_kind = 'system'), 'podium', 'R4-6: a processed downgrade shows at once; public recognition never claims more than the evidence');
select is((select template_key from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(4) and source_kind = 'system'), 'rank_podium', 'R4-7: the card template follows the evidence too');
-- s5: missing publication evidence (event points at a version with no snapshot).
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('40000000-0000-4000-8000-0000000000b2', 'processed', 'v9999-grant-g1-r1');
select is((select count(*)::int from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(2) and period_label = 'Week 22'), 0, 'R4-8: missing evidence hides the celebration (neutral, not claimed)');
-- s5: suspension.
update app_private.accounts set status = 'suspended' where id = pg_temp.aid(5);
select is(pg_temp.vis(5), 0, 'R4-9: a suspended account is invisible at once');
select is(app_private.notification_available((select id from notice where recipient_account_id = pg_temp.aid(5))), false, 'R4-10: and its notice is unavailable while suspended');
update app_private.accounts set status = 'active' where id = pg_temp.aid(5);
-- The sync then records the same truths.
select app_private.sync_recognition(200);
select is((select status from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(3) and source_kind = 'system'), 'withdrawn', 'R4-11: the sync later withdraws the revoked post');
select is((select achievement_tier from app_private.campus_wins_submissions where owner_account_id = pg_temp.aid(4) and source_kind = 'system'), 'podium', 'R4-12: and updates the downgraded post in place');

-- The point-lookup authority and the whole-set desired state never disagree, for any (student, period).
select is((select count(*)::int from (
  select d.account_id, d.period_id, d.state, d.effective_tier from app_private.recognition_desired(null) as d
  where d.effective_tier is distinct from app_private.authoritative_tier(d.account_id, d.period_id)
    and not (d.state <> 'active' and app_private.authoritative_tier(d.account_id, d.period_id) is null)) as mismatch), 0,
  'R4-13: authoritative_tier agrees with the full desired-state computation for every pair');

-- ============ Reactions, notices, invitations, flags ============
create temp table win as select post_id from app_private.visible_campus_wins where owner_account_id = pg_temp.aid(4) and source_kind = 'system';
grant select on win to authenticated;
select pg_temp.as_user(4); set local role authenticated;
select throws_ok($$select public.set_campus_win_reaction((select post_id from win), 'fire')$$, 'AAW06', null, 'N1: self reaction is refused');
select pg_temp.as_user(7);
select public.set_campus_win_reaction((select post_id from win), 'fire');
select public.set_campus_win_reaction((select post_id from win), 'fire');   -- toggle off
select public.set_campus_win_reaction((select post_id from win), 'heart'); -- back on, different emoji
select pg_temp.as_user(8);
select public.set_campus_win_reaction((select post_id from win), 'clap');
select pg_temp.as_user(4);
select is((select event_count from public.my_notifications() where kind = 'reactions.received'), 2, 'N2: two unique classmates, however much they toggled or switched');
select pg_temp.as_user(8);
select public.set_campus_win_reaction((select post_id from win), 'clap');    -- s8 removes
select pg_temp.as_user(4);
select is((select event_count from public.my_notifications() where kind = 'reactions.received'), 1, 'N3: a removed reaction lowers the count (current eligible reactors)');
reset role;
update app_private.accounts set status = 'suspended' where id = pg_temp.aid(7);
select pg_temp.as_user(4); set local role authenticated;
select is((select available from public.my_notifications() where kind = 'reactions.received'), false, 'N4: a suspended reactor is not counted, and with none left the notice is unavailable');
reset role;
update app_private.accounts set status = 'active' where id = pg_temp.aid(7);
select pg_temp.as_user(4); set local role authenticated;
select public.mark_notifications_read(null, true);
select pg_temp.as_user(8);
select public.set_campus_win_reaction((select post_id from win), 'fire');   -- s8 returns: ledger row exists, so no new unique reactor
select pg_temp.as_user(9);
select public.set_campus_win_reaction((select post_id from win), 'fire');
select pg_temp.as_user(4);
select is((select event_count from public.my_notifications() where kind = 'reactions.received' and not is_read), 1, 'N5: after reading, only a genuinely new classmate starts the next group; a returning reactor cannot manufacture an event');

-- Preferences: reactions notices off.
select public.save_my_notification_settings(true, true, false, true);
select pg_temp.as_user(10);
select public.set_campus_win_reaction((select post_id from win), 'heart');
select pg_temp.as_user(4);
select is((select count(*)::int from public.my_notifications() where kind = 'reactions.received' and not is_read), 1, 'N6: with reaction notices off, a new reactor adds nothing');

-- Invitations: expiry, withdrawal, foreign, ineligible, flags.
reset role;
create temp table inv as select id, recipient_account_id from app_private.notifications where kind = 'achievement.earned' and recipient_account_id in (pg_temp.aid(6), pg_temp.aid(1));
grant select on inv to authenticated;
select pg_temp.as_user(7); set local role authenticated;
select throws_ok($$select public.accept_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6)))$$, 'AAW05', null, 'I1: another student cannot use my invitation');
select pg_temp.as_user(6);
reset role;
update app_private.notifications set expires_at = now() - interval '1 minute' where id = (select id from inv where recipient_account_id = pg_temp.aid(6));
select pg_temp.as_user(6); set local role authenticated;
select throws_ok($$select public.accept_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6)))$$, 'AAW05', null, 'I2: an expired invitation is refused');
reset role;
update app_private.notifications set expires_at = now() + interval '1 day', withdrawn_at = now() where id = (select id from inv where recipient_account_id = pg_temp.aid(6));
select pg_temp.as_user(6); set local role authenticated;
select throws_ok($$select public.accept_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6)))$$, 'AAW05', null, 'I3: a withdrawn invitation is refused');
reset role;
update app_private.notifications set withdrawn_at = null where id = (select id from inv where recipient_account_id = pg_temp.aid(6));
update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error' where account_id = pg_temp.aid(6);
select pg_temp.as_user(6); set local role authenticated;
select throws_ok($$select public.accept_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6)))$$, 'AAW05', null, 'I4: an invitation whose achievement is no longer supported is refused');
select is(public.decline_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6))), true, 'I5: declining is allowed');
select is(public.decline_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6))), true, 'I6: and idempotent');
select throws_ok($$select public.accept_celebration_invitation((select id from inv where recipient_account_id = pg_temp.aid(6)))$$, 'AAW05', null, 'I7: a declined invitation cannot be accepted');
reset role;

-- One-time celebration claim (cross-device / concurrent tab).
update app_private.cosmetic_entitlements set revoked_at = null, revoke_reason = null where account_id = pg_temp.aid(6);
create temp table pop as select id from app_private.notifications where recipient_account_id = pg_temp.aid(5) and kind = 'achievement.earned';
grant select on pop to authenticated;
select pg_temp.as_user(5); set local role authenticated;
select is((select celebration_id from public.my_notification_summary()), (select id from pop), 'C1: a pending celebration is offered');
select is(public.claim_celebration((select id from pop)), true, 'C2: the first session claims it');
select is(public.claim_celebration((select id from pop)), false, 'C3: a second session cannot claim it while the lease is live');
select is((select celebration_id from public.my_notification_summary()), null, 'C4: and the summary no longer offers it');
reset role;
update app_private.notifications set celebration_claimed_at = now() - interval '5 minutes' where id = (select id from pop);
select pg_temp.as_user(5); set local role authenticated;
select is(public.claim_celebration((select id from pop)), true, 'C5: if the claiming session died, the lease expires and it can be claimed again');
select is(public.mark_celebration_shown((select id from pop)), true, 'C6: showing it finalizes it');
select is(public.claim_celebration((select id from pop)), false, 'C7: a shown celebration can never be claimed again');
select pg_temp.as_user(7);
select is(public.claim_celebration((select id from pop)), false, 'C8: nobody else can claim my celebration');
reset role;

-- Disabled features fail closed; withdrawal stays available.
select app_private.operator_set_feature_flag('notifications', false);
select pg_temp.as_user(4); set local role authenticated;
select is(public.mark_notifications_read(null, true), 0, 'F1: marking read with notifications off changes nothing');
select is(public.set_wins_seen(now()), false, 'F2: the seen cursor is not written');
select is(public.save_my_notification_settings(false, false, false, false), false, 'F3: settings are not written');
select is((select count(*)::int from public.my_notifications()), 0, 'F4: the inbox is inert');
reset role;
select app_private.operator_set_feature_flag('auto_celebrations', false);
select pg_temp.as_user(2); set local role authenticated;
select throws_ok($$select public.restore_my_earlier_celebrations()$$, 'AAW05', null, 'F5: restoring is refused while the feature is off');
select is((select auto_celebrate from public.save_my_recognition_settings(false)), false, 'F6: withdrawing consent still works while the feature is off (documented privacy exception)');
select throws_ok($$select public.save_my_recognition_settings(true)$$, 'AAW05', null, 'F7: turning it on is refused while the feature is off');
reset role;

select * from finish();
rollback;
