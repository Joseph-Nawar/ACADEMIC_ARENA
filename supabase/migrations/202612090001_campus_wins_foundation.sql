-- Campus Wins V2, slice 1A-1: foundation. No behaviour change.
--   * independent server-side feature flags (all off) with dependencies;
--   * Campus Wins submissions become source-aware (student | system | staff | peer);
--   * source-specific constraints, limits, feed filters and legacy-RPC guards that keep every
--     existing student result identical.
-- No student-facing change, no new browser-role grant, no trigger on any
-- reward table. Fictional data only in tests. The runner wraps this file in a
-- transaction; a violation of any widened constraint aborts it.

-- ---------------------------------------------------------------------------
-- 0. Preconditions: fail closed if the database is not the expected baseline.
-- ---------------------------------------------------------------------------
do $$
declare
  expected record;
  actual text;
begin
  if to_regprocedure('public.public_campus_wins_v2(text[])') is null
    or to_regprocedure('app_private.public_character(uuid,text)') is null
    or to_regclass('app_private.cosmetic_entitlements') is null then
    raise exception using errcode = 'P0001', message = 'Campus Wins foundation: the Release B baseline is not present';
  end if;

  for expected in
    select * from (values
      ('app_private.campus_wins_submissions'::regclass, 'campus_wins_submissions_check',
        $e$CHECK (((status <> 'approved'::text) OR ((moderated_at IS NOT NULL) AND (public_author_name IS NOT NULL) AND (approved_avatar_key IS NOT NULL) AND (approved_avatar_family IS NOT NULL))))$e$),
      ('app_private.campus_wins_submissions'::regclass, 'campus_wins_submissions_status_check',
        $e$CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'hidden'::text, 'removed'::text])))$e$),
      ('app_private.campus_wins_submissions'::regclass, 'campus_wins_submissions_template_key_check',
        $e$CHECK ((template_key = ANY (ARRAY['top3'::text, 'workshop'::text, 'project'::text, 'helped'::text])))$e$),
      ('public.campus_wins_public'::regclass, 'campus_wins_public_template_key_check',
        $e$CHECK ((template_key = ANY (ARRAY['top3'::text, 'workshop'::text, 'project'::text, 'helped'::text])))$e$)
    ) as t(relation, name, definition)
  loop
    select pg_catalog.pg_get_constraintdef(c.oid) into actual
    from pg_catalog.pg_constraint as c
    where c.conrelid = expected.relation and c.conname = expected.name;
    if actual is distinct from expected.definition then
      raise exception using errcode = 'P0001',
        message = 'Campus Wins foundation: constraint ' || expected.name || ' is not the expected baseline';
    end if;
  end loop;

  select pg_catalog.pg_get_indexdef(i.indexrelid) into actual
  from pg_catalog.pg_index as i
  join pg_catalog.pg_class as c on c.oid = i.indexrelid
  where c.relname = 'campus_wins_one_pending_per_account_idx' and c.relnamespace = 'app_private'::regnamespace;
  if actual is null or actual not like '%WHERE (status = ''pending''::text)' then
    raise exception using errcode = 'P0001', message = 'Campus Wins foundation: pending-submission index is not the expected baseline';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. Feature flags: server-side, independent of the student switches, all off.
-- ---------------------------------------------------------------------------
create table app_private.feature_flags (
  flag_key text primary key check (flag_key in (
    'recognition_intake', 'notifications', 'achievement_notifications', 'auto_celebrations',
    'celebration_popups', 'home_wins_preview', 'engagement_metrics',
    'wins_composer_v2', 'staff_recognition', 'peer_shoutouts', 'group_recognition')),
  enabled boolean not null default false,
  enabled_at timestamptz,
  updated_at timestamptz not null default pg_catalog.now(),
  check (not enabled or enabled_at is not null)
);
insert into app_private.feature_flags (flag_key) values
  ('recognition_intake'), ('notifications'), ('achievement_notifications'), ('auto_celebrations'),
  ('celebration_popups'), ('home_wins_preview'), ('engagement_metrics'),
  ('wins_composer_v2'), ('staff_recognition'), ('peer_shoutouts'), ('group_recognition');

create table app_private.feature_flag_dependencies (
  flag_key text not null references app_private.feature_flags (flag_key),
  requires_key text not null references app_private.feature_flags (flag_key),
  primary key (flag_key, requires_key),
  check (flag_key <> requires_key)
);
insert into app_private.feature_flag_dependencies (flag_key, requires_key) values
  ('achievement_notifications', 'recognition_intake'),
  ('achievement_notifications', 'notifications'),
  ('auto_celebrations', 'recognition_intake'),
  ('celebration_popups', 'achievement_notifications');

alter table app_private.feature_flags enable row level security;
alter table app_private.feature_flags force row level security;
alter table app_private.feature_flag_dependencies enable row level security;
alter table app_private.feature_flag_dependencies force row level security;
revoke all on table app_private.feature_flags from public, anon, authenticated, service_role;
revoke all on table app_private.feature_flag_dependencies from public, anon, authenticated, service_role;

-- Effective state: the flag and every transitive requirement must be on.
-- UNION makes the closure terminate even if dependency rows ever formed a cycle.
create function app_private.feature_enabled(p_flag_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with recursive closure(flag_key) as (
    select flag.flag_key from app_private.feature_flags as flag where flag.flag_key = p_flag_key
    union
    select dependency.requires_key
    from closure
    join app_private.feature_flag_dependencies as dependency on dependency.flag_key = closure.flag_key
  )
  select coalesce(
    (select pg_catalog.count(*) > 0 and pg_catalog.bool_and(flag.enabled)
     from closure join app_private.feature_flags as flag on flag.flag_key = closure.flag_key),
    false)
$$;

-- Owner-only. Returns the EFFECTIVE state so an operator sees when a
-- dependency is still off.
create function app_private.operator_set_feature_flag(p_flag_key text, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  was_enabled boolean;
begin
  if p_flag_key is null or p_enabled is null then
    raise exception using errcode = '22023', message = 'flag key and value are required';
  end if;
  select flag.enabled into was_enabled from app_private.feature_flags as flag where flag.flag_key = p_flag_key for update;
  if not found then
    raise exception using errcode = '22023', message = 'unknown feature flag';
  end if;
  update app_private.feature_flags
  set enabled = p_enabled,
      enabled_at = case when p_enabled and not was_enabled then pg_catalog.clock_timestamp() else enabled_at end,
      updated_at = pg_catalog.clock_timestamp()
  where flag_key = p_flag_key;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (null, 'feature.' || p_flag_key || case when p_enabled then '.enabled' else '.disabled' end, 'operator');
  return app_private.feature_enabled(p_flag_key);
end
$$;
revoke all on function app_private.feature_enabled(text) from public, anon, authenticated, service_role;
revoke all on function app_private.operator_set_feature_flag(text, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Campus Wins submissions: source awareness.
-- ---------------------------------------------------------------------------
alter table app_private.campus_wins_submissions
  add column source_kind text not null default 'student'
    constraint campus_wins_submissions_source_kind_check
    check (source_kind in ('student', 'system', 'staff', 'peer'));

alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_status_check,
  add constraint campus_wins_submissions_status_check
    check (status in ('pending', 'approved', 'rejected', 'hidden', 'removed', 'withdrawn')),
  add constraint campus_wins_submissions_withdrawn_source_check
    check (status <> 'withdrawn' or source_kind <> 'student');

alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_template_key_check,
  add constraint campus_wins_submissions_template_key_check
    check (template_key in ('top3', 'workshop', 'project', 'helped', 'rank_champion', 'rank_podium', 'rank_elite')),
  add constraint campus_wins_submissions_source_template_check check (
    (source_kind = 'student' and template_key in ('top3', 'workshop', 'project', 'helped'))
    or (source_kind = 'system' and template_key in ('rank_champion', 'rank_podium', 'rank_elite')));

alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_check,
  add constraint campus_wins_submissions_approved_check
    check (status <> 'approved' or (moderated_at is not null and public_author_name is not null)),
  add constraint campus_wins_submissions_student_look_check
    check (source_kind <> 'student' or status <> 'approved'
           or (approved_avatar_key is not null and approved_avatar_family is not null)),
  add constraint campus_wins_submissions_derived_no_look_check
    check (source_kind = 'student' or (approved_avatar_key is null and approved_avatar_family is null));

drop index app_private.campus_wins_one_pending_per_account_idx;
create unique index campus_wins_one_pending_per_account_idx
  on app_private.campus_wins_submissions (owner_account_id)
  where status = 'pending' and source_kind = 'student';
create index campus_wins_submissions_source_idx
  on app_private.campus_wins_submissions (source_kind, status, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Public table: a derived (non-student) post has no look snapshot.
-- ---------------------------------------------------------------------------
alter table public.campus_wins_public
  alter column avatar_key drop not null,
  alter column avatar_family drop not null,
  drop constraint campus_wins_public_template_key_check,
  add constraint campus_wins_public_template_key_check
    check (template_key in ('top3', 'workshop', 'project', 'helped', 'rank_champion', 'rank_podium', 'rank_elite'));
-- The student look is still enforced by campus_wins_submissions_student_look_check
-- and app_private.assert_public_campus_win(), which compares with `is distinct from`.

-- ---------------------------------------------------------------------------
-- 4. Student-facing functions count and return student posts only.
-- ---------------------------------------------------------------------------
create or replace function public.submit_campus_win(p_template_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  approved_name text;
  new_id uuid;
begin
  if not app_private.has_permission('campus_wins.submit') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_template_key is null or p_template_key not in ('top3', 'workshop', 'project', 'helped') then
    raise exception using errcode = '22023', message = 'unknown achievement template';
  end if;
  actor_account_id := app_private.current_account_id();

  -- Serialize submissions per account so both limits hold under concurrency.
  select account.public_display_name into approved_name
  from app_private.accounts as account
  where account.id = actor_account_id
  for update;
  if approved_name is null then
    raise exception using errcode = 'AAW03', message = 'public name not yet approved by staff';
  end if;
  if exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.owner_account_id = actor_account_id and submission.status = 'pending'
      and submission.source_kind = 'student'
  ) then
    raise exception using errcode = 'AAW01', message = 'a submission is already pending review';
  end if;
  if exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.owner_account_id = actor_account_id and submission.source_kind = 'student'
      and submission.created_at > pg_catalog.now() - interval '7 days'
  ) then
    raise exception using errcode = 'AAW02', message = 'one submission per seven days';
  end if;

  insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind)
  values (actor_account_id, p_template_key, 'pending', 'student')
  returning id into new_id;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor_account_id, actor_account_id, 'campus_wins.submitted', p_template_key);
  return new_id;
end
$$;

create or replace function public.my_campus_wins()
returns table (id uuid, template_key text, status text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
begin
  if not app_private.has_permission('campus_wins.submit') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  actor_account_id := app_private.current_account_id();
  return query
  select submission.id, submission.template_key,
    -- A removed post is shown to its owner as not approved; no moderation detail.
    case when submission.status in ('removed', 'hidden') then 'not_shown' else submission.status end,
    submission.created_at
  from app_private.campus_wins_submissions as submission
  where submission.owner_account_id = actor_account_id and submission.source_kind = 'student'
  order by submission.created_at desc
  limit 10;
end
$$;

create or replace function public.public_campus_wins_v2(p_templates text[])
returns table (
  post_id uuid, template_key text, public_author_name text, published_at timestamptz,
  heart_count integer, clap_count integer, fire_count integer,
  avatar_key text, avatar_family text, avatar_tone text, avatar_badge text, character_v2 jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select post.post_id, post.template_key, post.public_author_name, post.published_at,
         post.heart_count, post.clap_count, post.fire_count,
         chosen.avatar_key, chosen.avatar_family, chosen.avatar_tone, chosen.avatar_badge, chosen.character_v2
  from public.campus_wins_public as post
  join app_private.campus_wins_submissions as submission
    on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'student'
  join app_private.accounts as account on account.id = submission.owner_account_id and account.status = 'active'
  left join lateral app_private.public_character(account.id, 'campus_wins') as chosen on true
  where p_templates is not null and post.template_key = any(p_templates)
  order by post.published_at desc
  limit 60
$$;

revoke all on function public.submit_campus_win(text) from public, anon, service_role;
revoke all on function public.my_campus_wins() from public, anon, service_role;
revoke all on function public.public_campus_wins_v2(text[]) from public;
grant execute on function public.submit_campus_win(text) to authenticated;
grant execute on function public.my_campus_wins() to authenticated;
grant execute on function public.public_campus_wins_v2(text[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Legacy moderation and reaction RPCs are student-post-only (defensive).
-- They were written for manually submitted posts. Until their source-aware
-- replacements ship (1A-3 for moderation and reactions, 1A-4 for the
-- moderation list), a non-student post is invisible to them and cannot be
-- changed through them. Student behaviour, errors and grants are identical.
-- ---------------------------------------------------------------------------
create or replace function public.list_campus_win_moderation(p_status text)
returns table (
  id uuid, template_key text, status text, author_name text, avatar_key text, avatar_family text,
  created_at timestamptz, moderated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if p_status is null or p_status not in ('pending', 'approved', 'hidden', 'rejected', 'removed') then
    raise exception using errcode = '22023', message = 'invalid moderation status';
  end if;
  return query
  select submission.id, submission.template_key, submission.status,
    coalesce(submission.public_author_name, account.public_display_name, 'Unapproved name'),
    coalesce(submission.approved_avatar_key, avatar.character_key, 'omar'),
    coalesce(submission.approved_avatar_family, avatar.family, 'ink'),
    submission.created_at, submission.moderated_at
  from app_private.campus_wins_submissions as submission
  join app_private.accounts as account on account.id = submission.owner_account_id
  left join public.student_avatar_configs as avatar on avatar.account_id = submission.owner_account_id
  where submission.status = p_status and submission.source_kind = 'student'
  order by case when p_status = 'pending' then submission.created_at end asc,
    coalesce(submission.moderated_at, submission.created_at) desc
  limit 100;
end
$$;

create or replace function public.moderate_campus_win(p_submission_id uuid, p_decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  current_submission app_private.campus_wins_submissions%rowtype;
  owner_name text;
  owner_avatar_key text;
  owner_avatar_family text;
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  actor_account_id := app_private.current_account_id();
  -- NO KEY UPDATE does not conflict with the KEY SHARE lock a concurrent
  -- reaction insert takes through its foreign key, so the two cannot deadlock.
  select submission.* into current_submission
  from app_private.campus_wins_submissions as submission
  where submission.id = p_submission_id
  for no key update;
  -- A non-student post is reported exactly like a missing one.
  if not found or current_submission.source_kind <> 'student' then
    raise exception using errcode = 'AAW05', message = 'submission not found';
  end if;
  if not (
    (current_submission.status = 'pending' and p_decision in ('approved', 'rejected'))
    or (current_submission.status = 'approved' and p_decision in ('hidden', 'removed'))
    or (current_submission.status = 'hidden' and p_decision in ('approved', 'removed'))
  ) then
    raise exception using errcode = 'AAW04', message = 'invalid moderation transition';
  end if;

  if p_decision = 'approved' then
    select account.public_display_name, coalesce(avatar.character_key, 'omar'), coalesce(avatar.family, 'ink')
    into owner_name, owner_avatar_key, owner_avatar_family
    from app_private.accounts as account
    left join public.student_avatar_configs as avatar on avatar.account_id = account.id
    where account.id = current_submission.owner_account_id and account.status = 'active';
    if owner_name is null then
      raise exception using errcode = 'AAW03', message = 'owner has no approved public name';
    end if;
    update app_private.campus_wins_submissions as submission
    set status = 'approved',
        public_author_name = coalesce(submission.public_author_name, owner_name),
        approved_avatar_key = coalesce(submission.approved_avatar_key, owner_avatar_key),
        approved_avatar_family = coalesce(submission.approved_avatar_family, owner_avatar_family),
        moderated_by = actor_account_id,
        moderated_at = pg_catalog.clock_timestamp()
    where submission.id = p_submission_id
    returning submission.* into current_submission;
    insert into public.campus_wins_public (
      post_id, template_key, public_author_name, avatar_key, avatar_family, published_at,
      heart_count, clap_count, fire_count
    )
    select current_submission.id, current_submission.template_key, current_submission.public_author_name,
      current_submission.approved_avatar_key, current_submission.approved_avatar_family,
      pg_catalog.clock_timestamp(),
      pg_catalog.count(*) filter (where reaction.reaction_key = 'heart'),
      pg_catalog.count(*) filter (where reaction.reaction_key = 'clap'),
      pg_catalog.count(*) filter (where reaction.reaction_key = 'fire')
    from app_private.campus_wins_reactions as reaction
    where reaction.post_id = current_submission.id;
  else
    update app_private.campus_wins_submissions as submission
    set status = p_decision,
        moderated_by = actor_account_id,
        moderated_at = pg_catalog.clock_timestamp()
    where submission.id = p_submission_id;
    delete from public.campus_wins_public as public_post where public_post.post_id = p_submission_id;
    if p_decision = 'removed' then
      delete from app_private.campus_wins_reactions as reaction where reaction.post_id = p_submission_id;
    end if;
  end if;

  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor_account_id, current_submission.owner_account_id, 'campus_wins.' || p_decision, current_submission.template_key);
  return p_decision;
end
$$;

create or replace function public.set_campus_win_reaction(p_post_id uuid, p_reaction text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  previous_reaction text;
  active_reaction text;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_reaction is null or p_reaction not in ('heart', 'clap', 'fire') then
    raise exception using errcode = '22023', message = 'invalid reaction';
  end if;
  actor_account_id := app_private.current_account_id();

  -- Lock the public post first: all count changes for a post are serialized.
  perform 1 from public.campus_wins_public as public_post where public_post.post_id = p_post_id for update;
  if not found then
    raise exception using errcode = 'AAW05', message = 'post not found';
  end if;
  -- Reactions to non-student posts arrive with their own rules (1A-3); until
  -- then such a post is reported exactly like a missing one.
  if not exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.id = p_post_id and submission.source_kind = 'student'
  ) then
    raise exception using errcode = 'AAW05', message = 'post not found';
  end if;
  if exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.id = p_post_id and submission.owner_account_id = actor_account_id
  ) then
    raise exception using errcode = 'AAW06', message = 'students cannot react to their own post';
  end if;
  select reaction.reaction_key into previous_reaction
  from app_private.campus_wins_reactions as reaction
  where reaction.post_id = p_post_id and reaction.owner_account_id = actor_account_id
  for update;

  if previous_reaction = p_reaction then
    delete from app_private.campus_wins_reactions as reaction
    where reaction.post_id = p_post_id and reaction.owner_account_id = actor_account_id;
    active_reaction := null;
  elsif previous_reaction is not null then
    update app_private.campus_wins_reactions as reaction
    set reaction_key = p_reaction, created_at = pg_catalog.clock_timestamp()
    where reaction.post_id = p_post_id and reaction.owner_account_id = actor_account_id;
    active_reaction := p_reaction;
  else
    insert into app_private.campus_wins_reactions (post_id, owner_account_id, reaction_key)
    values (p_post_id, actor_account_id, p_reaction);
    active_reaction := p_reaction;
  end if;

  update public.campus_wins_public as public_post
  set heart_count = public_post.heart_count
        + (case when active_reaction = 'heart' then 1 else 0 end)
        - (case when previous_reaction = 'heart' then 1 else 0 end),
      clap_count = public_post.clap_count
        + (case when active_reaction = 'clap' then 1 else 0 end)
        - (case when previous_reaction = 'clap' then 1 else 0 end),
      fire_count = public_post.fire_count
        + (case when active_reaction = 'fire' then 1 else 0 end)
        - (case when previous_reaction = 'fire' then 1 else 0 end)
  where public_post.post_id = p_post_id;
  return active_reaction;
end
$$;

create or replace function public.my_campus_win_reactions()
returns table (post_id uuid, reaction_key text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  actor_account_id := app_private.current_account_id();
  return query
  select reaction.post_id, reaction.reaction_key
  from app_private.campus_wins_reactions as reaction
  join public.campus_wins_public as public_post on public_post.post_id = reaction.post_id
  join app_private.campus_wins_submissions as submission on submission.id = reaction.post_id and submission.source_kind = 'student'
  where reaction.owner_account_id = actor_account_id
  order by public_post.published_at desc
  limit 200;
end
$$;

revoke all on function public.list_campus_win_moderation(text) from public, anon, service_role;
revoke all on function public.moderate_campus_win(uuid, text) from public, anon, service_role;
revoke all on function public.set_campus_win_reaction(uuid, text) from public, anon, service_role;
revoke all on function public.my_campus_win_reactions() from public, anon, service_role;
grant execute on function public.list_campus_win_moderation(text) to authenticated;
grant execute on function public.moderate_campus_win(uuid, text) to authenticated;
grant execute on function public.set_campus_win_reaction(uuid, text) to authenticated;
grant execute on function public.my_campus_win_reactions() to authenticated;
