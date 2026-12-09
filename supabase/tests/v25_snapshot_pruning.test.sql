-- A published snapshot that a reward period was computed from survives draft pruning (found on hosted staging).
begin;
select plan(3);

select ok(
  pg_catalog.pg_get_functiondef('public.create_level_leaderboard_draft(text,text,jsonb)'::regprocedure)
    like '%reward_period_snapshots%',
  'draft pruning consults the reward period links');
select is(
  (select pg_catalog.has_function_privilege('anon', 'public.create_level_leaderboard_draft(text,text,jsonb)', 'execute')), false,
  'anon still cannot create drafts');
select is(
  (select pg_catalog.has_function_privilege('authenticated', 'public.create_level_leaderboard_draft(text,text,jsonb)', 'execute')), true,
  'authenticated keeps execute (permission is checked inside)');

select * from finish();
rollback;
