-- Behavioural regression for 202612100005: draft creation prunes old published snapshots but never one a reward period was
-- computed from (reward_period_snapshots restricts its deletion). Found on hosted staging, 2026-12-09. Fictional data only.
begin;
set local search_path = public, extensions;
select plan(16);

create function pg_temp.as_user(p_uid text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid, true);
  select set_config('request.jwt.claims',
    pg_catalog.json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function pg_temp.rows(p_tag text) returns jsonb language sql as $$
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'level', lvl, 'position', pos, 'public_name', 'Fictional ' || p_tag || ' ' || chr(64 + lvl) || chr(64 + pos)))
  from generate_series(4, 6) as lvl, generate_series(1, 10) as pos;
$$;
grant execute on function pg_temp.rows(text) to authenticated;

-- Definition and grants are unchanged.
select ok(pg_catalog.pg_get_functiondef('public.create_level_leaderboard_draft(text,text,jsonb)'::regprocedure) like '%reward_period_snapshots%',
  'draft pruning consults the reward period links');
select is((select pg_catalog.has_function_privilege('anon', 'public.create_level_leaderboard_draft(text,text,jsonb)', 'execute')), false,
  'anon still cannot create drafts');
select is((select pg_catalog.has_function_privilege('authenticated', 'public.create_level_leaderboard_draft(text,text,jsonb)', 'execute')), true,
  'authenticated keeps execute (permission is checked inside)');

-- A fictional AAL2 publisher and a fictional student who earned a reward.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '', now(), '{}', '{}', now(), now(), false, false
from (values
  ('10000000-0000-4000-8000-0000000000a1', 'prune.publisher@academic-arena.test'),
  ('10000000-0000-4000-8000-0000000000a2', 'prune.student@academic-arena.test')
) as fixture(id, email);
insert into app_private.accounts (id, provider_user_id, status, force_password_change) values
  ('20000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', 'active', false),
  ('20000000-0000-4000-8000-0000000000a2', '10000000-0000-4000-8000-0000000000a2', 'active', false);
insert into app_private.account_role_grants (account_id, role_name) values
  ('20000000-0000-4000-8000-0000000000a1', 'publisher'),
  ('20000000-0000-4000-8000-0000000000a2', 'student');

-- 24 published level-only snapshots (versions 1-24); version 24 is the live one.
insert into public.published_leaderboard_snapshots
  (version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, row_count, board_count)
select v, '2026-27', 'Week ' || v, 'level_only', now() - ((25 - v) || ' days')::interval, now() - ((25 - v) || ' days')::interval, v = 24, 30, 3
from generate_series(1, 24) as v;
select is((select count(*)::int from public.published_leaderboard_snapshots where first_published_at is not null), 24, 'fixture: 24 published snapshots');

-- Version 1 (the oldest) fed a reward period that granted a collection; version 2 (also old) did not.
insert into app_private.reward_periods (id, period_key, source_kind, label)
values ('30000000-0000-4000-8000-0000000000a1', '2026-27:week-01', 'academic_rank', 'Week 1');
insert into app_private.reward_period_snapshots (snapshot_id, period_id)
select id, '30000000-0000-4000-8000-0000000000a1' from public.published_leaderboard_snapshots where version_number = 1;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version)
values ('20000000-0000-4000-8000-0000000000a2', 'elite', '30000000-0000-4000-8000-0000000000a1', 4, 7, 1);
insert into app_private.reward_events (period_id, collection_key, event_kind, reason_code)
values ('30000000-0000-4000-8000-0000000000a1', 'elite', 'granted', 'fixture');
create temp table before_rewards as
  select (select count(*) from app_private.reward_periods) as periods,
         (select count(*) from app_private.reward_period_snapshots) as links,
         (select count(*) from app_private.cosmetic_entitlements) as entitlements,
         (select count(*) from app_private.reward_events) as events;

-- Draft creation succeeds although the oldest pruning candidate is reward-linked.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select lives_ok($$create temp table d1 as select * from public.create_level_leaderboard_draft('2026-27', 'Week 25', pg_temp.rows('p'))$$,
  'a new draft is created even though the oldest snapshot is reward-linked');
select is((select version_number from d1), 25::bigint, 'the new draft is version 25');
reset role;

select ok(exists (select 1 from public.published_leaderboard_snapshots where version_number = 1), 'the reward-linked old snapshot survives');
select ok(exists (select 1 from app_private.reward_period_snapshots as link
  join public.published_leaderboard_snapshots as snap on snap.id = link.snapshot_id where snap.version_number = 1), 'its reward link still points at it');
select is((select array_agg(version_number order by version_number) from public.published_leaderboard_snapshots
  where first_published_at is not null and version_number between 2 and 4), null::bigint[],
  'older unreferenced snapshots beyond the newest 20 are pruned');
select is((select array_agg(version_number order by version_number) from public.published_leaderboard_snapshots
  where first_published_at is not null and version_number >= 5), (select array_agg(v::bigint order by v) from generate_series(5, 24) as v),
  'the newest 20 published snapshots are kept');
select is((select count(*)::int from public.published_leaderboard_snapshots where first_published_at is null), 1, 'exactly one unpublished draft remains');
select is((select count(*)::int from public.published_level_rows where snapshot_id = (select draft_id from d1)), 30, 'the new draft stored all 30 rows');
select is((select version_number from public.published_leaderboard_snapshots where is_current), 24::bigint, 'the live snapshot is untouched');

-- Reward records are intact.
select is((select (periods, links, entitlements, events) from before_rewards),
  (select (
    (select count(*) from app_private.reward_periods),
    (select count(*) from app_private.reward_period_snapshots),
    (select count(*) from app_private.cosmetic_entitlements),
    (select count(*) from app_private.reward_events))),
  'periods, links, entitlements and reward events are unchanged');
select is((select revoked_at from app_private.cosmetic_entitlements where account_id = '20000000-0000-4000-8000-0000000000a2'), null::timestamptz,
  'the earned entitlement is not revoked');

-- A second draft replaces the first (one unpublished draft at a time) and still succeeds.
select pg_temp.as_user('10000000-0000-4000-8000-0000000000a1', 'aal2');
set local role authenticated;
select lives_ok($$select * from public.create_level_leaderboard_draft('2026-27', 'Week 25b', pg_temp.rows('q'))$$, 'a repeat draft also succeeds');
reset role;

select * from finish();
rollback;
