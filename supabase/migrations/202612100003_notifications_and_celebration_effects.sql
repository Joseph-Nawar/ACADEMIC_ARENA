-- Campus Wins V2, slice 1A-3 + publication effects: a reusable, recipient-private notification
-- backend (grouped reactions, achievements, moderation), source-aware reactions and moderation,
-- and the sync effects that publish/withdraw celebrations and notify students.
-- Everything is gated by server flags (off by default); no browser role can read these tables.

do $$
begin
  if to_regclass('app_private.visible_campus_wins') is null then
    raise exception using errcode = 'P0001', message = 'notifications: the recognition visibility slice is not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Tables.
-- ---------------------------------------------------------------------------
create table app_private.notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  recipient_account_id uuid not null references app_private.accounts (id) on delete cascade,
  category text not null check (category in ('achievements', 'moderation', 'reactions', 'recognition', 'nominations')),
  kind text not null check (kind in ('achievement.earned', 'submission.approved', 'submission.rejected', 'reactions.received')),
  group_key text not null check (group_key ~ '^[a-z]+:[0-9a-f-]{36}$'),
  subject_post_id uuid references app_private.campus_wins_submissions (id) on delete cascade,
  subject_achievement_id uuid references app_private.achievements (id) on delete cascade,
  event_count integer not null default 1 check (event_count between 1 and 100000),
  invitation text check (invitation in ('open', 'accepted', 'declined')),
  reason_code text check (reason_code is null or reason_code in ('not_a_fit', 'unclear', 'duplicate', 'other')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  read_at timestamptz,
  celebrated_at timestamptz,
  celebration_claimed_at timestamptz,
  withdrawn_at timestamptz,
  expires_at timestamptz not null
);
create unique index notifications_open_group_idx
  on app_private.notifications (recipient_account_id, group_key) where read_at is null and withdrawn_at is null;
create index notifications_recipient_idx on app_private.notifications (recipient_account_id, updated_at desc, id desc);
create index notifications_post_idx on app_private.notifications (subject_post_id) where subject_post_id is not null;
create index notifications_achievement_idx on app_private.notifications (subject_achievement_id) where subject_achievement_id is not null;
create index notifications_expiry_idx on app_private.notifications (expires_at);

-- One row per (post, reactor): toggling or switching emoji can never inflate a count.
create table app_private.reaction_notice_ledger (
  post_id uuid not null references app_private.campus_wins_submissions (id) on delete cascade,
  reactor_account_id uuid not null references app_private.accounts (id) on delete cascade,
  first_reacted_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (post_id, reactor_account_id)
);
create table app_private.student_notification_settings (
  account_id uuid primary key references app_private.accounts (id) on delete cascade,
  notify_achievements boolean not null default true,
  notify_moderation boolean not null default true,
  notify_reactions boolean not null default true,
  celebration_popups boolean not null default true,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
create table app_private.feed_cursors (
  account_id uuid primary key references app_private.accounts (id) on delete cascade,
  wins_seen_at timestamptz not null
);
create table app_private.reaction_rate_buckets (
  account_id uuid primary key references app_private.accounts (id) on delete cascade,
  window_started_at timestamptz not null,
  write_count integer not null check (write_count > 0)
);
alter table app_private.notifications enable row level security;
alter table app_private.notifications force row level security;
alter table app_private.reaction_notice_ledger enable row level security;
alter table app_private.reaction_notice_ledger force row level security;
alter table app_private.student_notification_settings enable row level security;
alter table app_private.student_notification_settings force row level security;
alter table app_private.feed_cursors enable row level security;
alter table app_private.feed_cursors force row level security;
alter table app_private.reaction_rate_buckets enable row level security;
alter table app_private.reaction_rate_buckets force row level security;
revoke all on table app_private.notifications, app_private.reaction_notice_ledger, app_private.student_notification_settings,
  app_private.feed_cursors, app_private.reaction_rate_buckets from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Producer entry point (reusable): respects flags, preferences, suspended recipients; groups by key.
-- ---------------------------------------------------------------------------
create function app_private.notify(
  p_recipient uuid, p_category text, p_kind text, p_group_key text, p_post_id uuid, p_achievement_id uuid,
  p_reason_code text default null, p_invitation text default null, p_increment boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings app_private.student_notification_settings%rowtype;
  config app_private.recognition_config%rowtype;
  wanted boolean;
  new_id uuid;
begin
  if not app_private.feature_enabled('notifications')
    or (p_kind = 'achievement.earned' and not app_private.feature_enabled('achievement_notifications'))
    or not app_private.is_active_student(p_recipient) then
    return null;
  end if;
  select s.* into settings from app_private.student_notification_settings as s where s.account_id = p_recipient;
  wanted := case p_category
    when 'achievements' then coalesce(settings.notify_achievements, true)
    when 'moderation' then coalesce(settings.notify_moderation, true)
    when 'reactions' then coalesce(settings.notify_reactions, true)
    else true end;
  if not wanted then
    return null;
  end if;
  select c.* into config from app_private.recognition_config as c;
  insert into app_private.notifications as n (recipient_account_id, category, kind, group_key, subject_post_id, subject_achievement_id,
    invitation, reason_code, expires_at)
  values (p_recipient, p_category, p_kind, p_group_key, p_post_id, p_achievement_id, p_invitation, p_reason_code,
    pg_catalog.clock_timestamp() + pg_catalog.make_interval(days => config.notification_retention_days))
  on conflict (recipient_account_id, group_key) where read_at is null and withdrawn_at is null do update
    set event_count = case when p_increment then least(n.event_count + 1, 100000) else n.event_count end,
        updated_at = pg_catalog.clock_timestamp(),
        celebrated_at = case when n.kind = 'achievement.earned' then null else n.celebrated_at end,
        invitation = coalesce(n.invitation, excluded.invitation),
        reason_code = coalesce(excluded.reason_code, n.reason_code)
  returning n.id into new_id;
  -- Bounded per recipient: unread ones are kept longest.
  delete from app_private.notifications as old
  where old.id in (
    select candidate.id from app_private.notifications as candidate where candidate.recipient_account_id = p_recipient
    order by (candidate.read_at is null) desc, candidate.updated_at desc, candidate.id desc
    offset config.notifications_per_recipient);
  return new_id;
end
$$;

create function app_private.withdraw_post_notifications(p_post_id uuid)
returns void language sql security definer set search_path = ''
as $$
  update app_private.notifications as n set withdrawn_at = pg_catalog.clock_timestamp()
  where n.subject_post_id = p_post_id and n.kind in ('reactions.received', 'submission.approved')
    and n.read_at is null and n.withdrawn_at is null
$$;

-- ---------------------------------------------------------------------------
-- Reactions: grouped notice for a NEW unique reactor only.
-- ---------------------------------------------------------------------------
create function app_private.campus_wins_reaction_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
begin
  -- The ledger (one row per post and reactor) also feeds engagement reporting, so it is kept while either is on.
  if not (app_private.feature_enabled('notifications') or app_private.feature_enabled('engagement_metrics')) then
    return new;
  end if;
  select submission.owner_account_id into owner_id from app_private.campus_wins_submissions as submission where submission.id = new.post_id;
  if owner_id is null or owner_id = new.owner_account_id then
    return new;
  end if;
  -- The caller holds the public post's row lock, so "first time this student reacted" cannot race. The notice is
  -- created BEFORE the ledger row so the ledger time is never earlier than its group's start.
  if not exists (select 1 from app_private.reaction_notice_ledger as l where l.post_id = new.post_id and l.reactor_account_id = new.owner_account_id) then
    perform app_private.notify(owner_id, 'reactions', 'reactions.received', 'reactions:' || new.post_id::text, new.post_id, null, null, null, true);
    insert into app_private.reaction_notice_ledger (post_id, reactor_account_id) values (new.post_id, new.owner_account_id) on conflict do nothing;
  end if;
  return new;
end
$$;
create trigger campus_wins_reaction_notice
after insert on app_private.campus_wins_reactions
for each row execute function app_private.campus_wins_reaction_notice();

-- set_campus_win_reaction: now source-aware (a post must be visible RIGHT NOW) and rate-limited.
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
  writes integer;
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
  if not found or not app_private.recognition_visible(p_post_id) then
    raise exception using errcode = 'AAW05', message = 'post not found';
  end if;
  if exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.id = p_post_id and submission.owner_account_id = actor_account_id
  ) then
    raise exception using errcode = 'AAW06', message = 'students cannot react to their own post';
  end if;

  -- 60 reaction writes per 10 minutes per student (bounds notification churn).
  insert into app_private.reaction_rate_buckets as bucket (account_id, window_started_at, write_count)
  values (actor_account_id, pg_catalog.clock_timestamp(), 1)
  on conflict (account_id) do update
    set window_started_at = case when bucket.window_started_at <= pg_catalog.clock_timestamp() - interval '10 minutes'
                                 then pg_catalog.clock_timestamp() else bucket.window_started_at end,
        write_count = case when bucket.window_started_at <= pg_catalog.clock_timestamp() - interval '10 minutes'
                           then 1 else bucket.write_count + 1 end
  returning bucket.write_count into writes;
  if writes > 60 then
    raise exception using errcode = 'AAW07', message = 'too many reactions; try again shortly';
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

-- my_campus_win_reactions: only reactions on posts that are visible now.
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
  join app_private.visible_campus_wins as visible on visible.post_id = reaction.post_id
  where reaction.owner_account_id = actor_account_id
  order by visible.published_at desc
  limit 200;
end
$$;

-- ---------------------------------------------------------------------------
-- Moderation: source-aware. Moderators never approve a celebration; they can hide or remove one.
-- ---------------------------------------------------------------------------
create or replace function public.moderate_campus_win(p_submission_id uuid, p_decision text, p_reason_code text)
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
  if p_reason_code is not null and (p_decision <> 'rejected' or p_reason_code not in ('not_a_fit', 'unclear', 'duplicate', 'other')) then
    raise exception using errcode = '22023', message = 'invalid feedback code';
  end if;
  actor_account_id := app_private.current_account_id();
  -- NO KEY UPDATE does not conflict with the KEY SHARE lock a concurrent
  -- reaction insert takes through its foreign key, so the two cannot deadlock.
  select submission.* into current_submission
  from app_private.campus_wins_submissions as submission
  where submission.id = p_submission_id
  for no key update;
  if not found then
    raise exception using errcode = 'AAW05', message = 'submission not found';
  end if;
  if not (
    (current_submission.source_kind = 'student' and (
      (current_submission.status = 'pending' and p_decision in ('approved', 'rejected'))
      or (current_submission.status = 'approved' and p_decision in ('hidden', 'removed'))
      or (current_submission.status = 'hidden' and p_decision in ('approved', 'removed'))))
    or (current_submission.source_kind <> 'student' and (
      (current_submission.status = 'approved' and p_decision in ('hidden', 'removed'))
      or (current_submission.status in ('hidden', 'withdrawn') and p_decision = 'removed')))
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
    perform app_private.notify(current_submission.owner_account_id, 'moderation', 'submission.approved',
      'submission:' || current_submission.id::text, current_submission.id, null);
  else
    update app_private.campus_wins_submissions as submission
    set status = p_decision,
        moderation_reason_code = case when p_decision = 'rejected' then p_reason_code else submission.moderation_reason_code end,
        moderated_by = actor_account_id,
        moderated_at = pg_catalog.clock_timestamp()
    where submission.id = p_submission_id;
    delete from public.campus_wins_public as public_post where public_post.post_id = p_submission_id;
    if p_decision = 'removed' then
      delete from app_private.campus_wins_reactions as reaction where reaction.post_id = p_submission_id;
    end if;
    if p_decision = 'rejected' then
      perform app_private.notify(current_submission.owner_account_id, 'moderation', 'submission.rejected',
        'submission:' || current_submission.id::text, current_submission.id, null, p_reason_code);
    else
      perform app_private.withdraw_post_notifications(p_submission_id);
    end if;
  end if;

  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor_account_id, current_submission.owner_account_id, 'campus_wins.' || p_decision, current_submission.template_key);
  return p_decision;
end
$$;
create or replace function public.moderate_campus_win(p_submission_id uuid, p_decision text)
returns text language sql security definer set search_path = ''
as $$ select public.moderate_campus_win(p_submission_id, p_decision, null::text) $$;

-- The moderation list now shows the source, and (for celebrations) the tier and period; no look for them.
drop function public.list_campus_win_moderation(text);
create function public.list_campus_win_moderation(p_status text)
returns table (
  id uuid, template_key text, status text, author_name text, avatar_key text, avatar_family text,
  created_at timestamptz, moderated_at timestamptz, source_kind text, tier text, period text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if p_status is null or p_status not in ('pending', 'approved', 'hidden', 'rejected', 'removed', 'withdrawn') then
    raise exception using errcode = '22023', message = 'invalid moderation status';
  end if;
  return query
  select submission.id, submission.template_key, submission.status,
    coalesce(case when submission.source_kind = 'system' then account.public_display_name end, submission.public_author_name,
             account.public_display_name, 'Unapproved name'),
    case when submission.source_kind = 'student' then coalesce(submission.approved_avatar_key, avatar.character_key, 'omar') end,
    case when submission.source_kind = 'student' then coalesce(submission.approved_avatar_family, avatar.family, 'ink') end,
    submission.created_at, submission.moderated_at, submission.source_kind, submission.achievement_tier, submission.period_label
  from app_private.campus_wins_submissions as submission
  join app_private.accounts as account on account.id = submission.owner_account_id
  left join public.student_avatar_configs as avatar on avatar.account_id = submission.owner_account_id
  where submission.status = p_status
    and (submission.source_kind = 'student' or p_status in ('approved', 'hidden', 'removed', 'withdrawn'))
  order by case when p_status = 'pending' then submission.created_at end asc,
    coalesce(submission.moderated_at, submission.created_at) desc
  limit 100;
end
$$;

-- ---------------------------------------------------------------------------
-- Sync effects: publish / withdraw celebrations, notify students.
-- ---------------------------------------------------------------------------
create or replace function app_private.recognition_publish_lag(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when app_private.recognition_publishable(achievement.id)
      then post.id is null or post.status = 'withdrawn'
           or (post.status = 'approved' and post.achievement_tier is distinct from achievement.effective_tier)
    else coalesce(post.status = 'approved', false) end
  from app_private.achievements as achievement
  left join app_private.campus_wins_submissions as post on post.source_achievement_id = achievement.id
  where achievement.id = p_achievement_id
$$;

create or replace function app_private.recognition_publish_apply(p_achievement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  achievement app_private.achievements%rowtype;
  post app_private.campus_wins_submissions%rowtype;
  author_name text;
  wanted boolean;
  post_time timestamptz;
  shown_tier text;
begin
  select a.* into achievement from app_private.achievements as a where a.id = p_achievement_id;
  if not found then
    return;
  end if;
  -- Lock order everywhere: student account -> achievement -> submission -> public row. Moderation and reactions
  -- take submission (no key update / key share) before or compatibly with the public row, so none can deadlock.
  perform app_private.lock_recognition_account(achievement.account_id);
  select a.* into achievement from app_private.achievements as a where a.id = p_achievement_id for no key update;
  wanted := app_private.recognition_publishable(p_achievement_id);
  shown_tier := app_private.authoritative_tier(achievement.account_id, achievement.period_id);
  select s.* into post from app_private.campus_wins_submissions as s where s.source_achievement_id = p_achievement_id for no key update;
  if wanted then
    if post.id is not null and post.status in ('hidden', 'removed') then
      return;   -- a staff decision is final
    end if;
    select account.public_display_name into author_name from app_private.accounts as account where account.id = achievement.account_id;
    if post.id is null then
      insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, public_author_name,
        moderated_at, source_achievement_id, achievement_tier, period_label)
      select achievement.account_id, 'rank_' || shown_tier, 'approved', 'system', author_name,
        pg_catalog.clock_timestamp(), achievement.id, shown_tier, period.label
      from app_private.reward_periods as period where period.id = achievement.period_id
      returning * into post;
      post_time := post.moderated_at;
    else
      update app_private.campus_wins_submissions as s
      set status = 'approved', template_key = 'rank_' || shown_tier, achievement_tier = shown_tier,
          public_author_name = author_name
      where s.id = post.id returning * into post;
      post_time := coalesce(post.moderated_at, pg_catalog.clock_timestamp());
    end if;
    -- The public row is recreated with the live reaction counts when a post comes back.
    delete from public.campus_wins_public as public_post where public_post.post_id = post.id;
    insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at, heart_count, clap_count, fire_count)
    select post.id, post.template_key, post.public_author_name, post_time,
      pg_catalog.count(*) filter (where reaction.reaction_key = 'heart'),
      pg_catalog.count(*) filter (where reaction.reaction_key = 'clap'),
      pg_catalog.count(*) filter (where reaction.reaction_key = 'fire')
    from app_private.campus_wins_reactions as reaction where reaction.post_id = post.id;
    update app_private.achievements set published_tier = shown_tier where id = achievement.id;
  elsif post.id is not null and post.status = 'approved' then
    -- Quiet withdrawal: no public notice; reactions are kept.
    update app_private.campus_wins_submissions set status = 'withdrawn' where id = post.id;
    delete from public.campus_wins_public as public_post where public_post.post_id = post.id;
    perform app_private.withdraw_post_notifications(post.id);
    update app_private.achievements set published_tier = null where id = achievement.id;
  end if;
end
$$;

create or replace function app_private.recognition_notify_lag(p_achievement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when achievement.state = 'active' then
      app_private.feature_enabled('achievement_notifications')
      and app_private.recognition_period_is_new(achievement.period_id)
      and app_private.recognition_tier_weight(achievement.effective_tier) > app_private.recognition_tier_weight(achievement.notified_tier)
      and app_private.is_active_student(achievement.account_id)
    else exists (select 1 from app_private.notifications as n
                 where n.subject_achievement_id = achievement.id and n.read_at is null and n.withdrawn_at is null) end
  from app_private.achievements as achievement where achievement.id = p_achievement_id
$$;

create or replace function app_private.recognition_notify_apply(p_achievement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  achievement app_private.achievements%rowtype;
  config app_private.recognition_config%rowtype;
  invite text;
begin
  select a.* into achievement from app_private.achievements as a where a.id = p_achievement_id for update;
  if not found then
    return;
  end if;
  if achievement.state = 'active' then
    select c.* into config from app_private.recognition_config as c;
    invite := case when not coalesce((select s.auto_celebrate from app_private.student_recognition_settings as s where s.account_id = achievement.account_id), false)
                        and app_private.feature_enabled('auto_celebrations')
                        and app_private.recognition_tier_weight(achievement.effective_tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
                   then 'open' end;
    perform app_private.notify(achievement.account_id, 'achievements', 'achievement.earned', 'achievement:' || achievement.id::text,
      null, achievement.id, null, invite);
    update app_private.achievements set notified_tier = achievement.effective_tier where id = achievement.id;
  else
    update app_private.notifications as n set withdrawn_at = pg_catalog.clock_timestamp()
    where n.subject_achievement_id = achievement.id and n.read_at is null and n.withdrawn_at is null;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Student notification RPCs (own rows only; every one needs the student permission).
-- Disabled features fail closed: reads return the inert (empty) answer, mutations change nothing.
-- The one deliberate exception is withdrawing automatic-celebration consent (see 02).
-- ---------------------------------------------------------------------------
-- Reaction notices count UNIQUE classmates who first reacted since this notice began and STILL hold a reaction
-- now, on an active account. Toggling, switching emoji or repeating a request cannot raise it; removal lowers it.
create function app_private.reaction_notice_count(p_notification_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select pg_catalog.count(*)::integer
  from app_private.notifications as n
  join app_private.campus_wins_submissions as submission on submission.id = n.subject_post_id
  join app_private.reaction_notice_ledger as ledger on ledger.post_id = n.subject_post_id and ledger.first_reacted_at >= n.created_at
  join app_private.campus_wins_reactions as reaction on reaction.post_id = ledger.post_id and reaction.owner_account_id = ledger.reactor_account_id
  join app_private.accounts as reactor on reactor.id = ledger.reactor_account_id and reactor.status = 'active'
  where n.id = p_notification_id and ledger.reactor_account_id <> submission.owner_account_id
$$;

create function app_private.notification_available(p_notification_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp()
    and app_private.is_active_student(n.recipient_account_id)
    and case n.kind
      when 'reactions.received' then app_private.recognition_visible(n.subject_post_id) and app_private.reaction_notice_count(n.id) > 0
      when 'submission.approved' then app_private.recognition_visible(n.subject_post_id)
      when 'submission.rejected' then true
      when 'achievement.earned' then exists (
        select 1 from app_private.achievements as a
        where a.id = n.subject_achievement_id and app_private.authoritative_tier(a.account_id, a.period_id) is not null)
      else false end
  from app_private.notifications as n where n.id = p_notification_id
$$;

create function public.my_notifications(p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 30)
returns table (
  id uuid, kind text, category text, event_count integer, updated_at timestamptz, is_read boolean, available boolean,
  tier text, period text, post_id uuid, invitation text, reason_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('notifications') then
    return;
  end if;
  me := app_private.current_account_id();
  return query
  select page.id, page.kind, page.category,
         case when page.kind = 'reactions.received' then greatest(app_private.reaction_notice_count(page.id), case when page.is_available then 1 else 0 end) else page.event_count end,
         page.updated_at, page.read_at is not null, page.is_available,
         case when page.is_available and page.kind = 'achievement.earned' then app_private.authoritative_tier(achievement.account_id, achievement.period_id) end,
         case when page.kind = 'achievement.earned' then period.label end,
         case when page.is_available and page.kind in ('reactions.received', 'submission.approved') then page.subject_post_id end,
         case when page.is_available then page.invitation end, page.reason_code
  from (
    select n.*, app_private.notification_available(n.id) as is_available
    from app_private.notifications as n
    where n.recipient_account_id = me and n.expires_at > pg_catalog.clock_timestamp()
      and (p_before is null or (n.updated_at, n.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by n.updated_at desc, n.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 31)
  ) as page
  left join app_private.achievements as achievement on achievement.id = page.subject_achievement_id
  left join app_private.reward_periods as period on period.id = achievement.period_id
  order by page.updated_at desc, page.id desc;
end
$$;

-- A celebration is "pending" for the pop-up only while the evidence still supports Podium or better, it has
-- not been shown, and no other session currently holds the (short) claim on it.
create function public.my_notification_summary()
returns table (enabled boolean, unread integer, latest_win_at timestamptz, wins_seen_at timestamptz,
               celebration_id uuid, celebration_tier text, celebration_period text, popups boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
  popups_on boolean;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  if not app_private.feature_enabled('notifications') then
    return query select false, 0, null::timestamptz, null::timestamptz, null::uuid, null::text, null::text, false;
    return;
  end if;
  popups_on := app_private.feature_enabled('celebration_popups')
    and coalesce((select s.celebration_popups from app_private.student_notification_settings as s where s.account_id = me), true);
  return query
  select true,
    (select pg_catalog.count(*)::integer from app_private.notifications as n
     where n.recipient_account_id = me and n.read_at is null and n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp()
       and app_private.notification_available(n.id)),
    app_private.latest_visible_win_at(),
    (select c.wins_seen_at from app_private.feed_cursors as c where c.account_id = me),
    pick.id, pick.tier, pick.label, popups_on
  from (select 1) as one
  left join lateral (
    select n.id, authority.tier, period.label
    from app_private.notifications as n
    join app_private.achievements as achievement on achievement.id = n.subject_achievement_id
    join app_private.reward_periods as period on period.id = achievement.period_id
    cross join lateral (select app_private.authoritative_tier(achievement.account_id, achievement.period_id) as tier) as authority
    where popups_on and n.recipient_account_id = me and n.kind = 'achievement.earned' and n.celebrated_at is null
      and (n.celebration_claimed_at is null or n.celebration_claimed_at < pg_catalog.clock_timestamp() - interval '2 minutes')
      and n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp()
      and app_private.recognition_tier_weight(authority.tier) >= 2
    order by n.updated_at, n.id limit 1) as pick on true;
end
$$;

create function public.mark_notifications_read(p_ids uuid[], p_all boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if coalesce(p_all, false) is false and (p_ids is null or pg_catalog.cardinality(p_ids) = 0 or pg_catalog.cardinality(p_ids) > 100) then
    raise exception using errcode = '22023', message = 'between 1 and 100 notifications, or all';
  end if;
  if not app_private.feature_enabled('notifications') then
    return 0;
  end if;
  me := app_private.current_account_id();
  update app_private.notifications as n set read_at = pg_catalog.clock_timestamp()
  where n.recipient_account_id = me and n.read_at is null and (coalesce(p_all, false) or n.id = any (p_ids));
  return (select pg_catalog.count(*)::integer from app_private.notifications as n
          where n.recipient_account_id = me and n.read_at is null and n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp()
            and app_private.notification_available(n.id));
end
$$;

-- Claim a celebration for presentation. Exactly one session wins a 2-minute lease; the winner shows it and then
-- calls mark_celebration_shown. A session that dies before showing it releases the celebration when the lease ends.
create function public.claim_celebration(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not (app_private.feature_enabled('notifications') and app_private.feature_enabled('celebration_popups')) then
    return false;
  end if;
  update app_private.notifications as n set celebration_claimed_at = pg_catalog.clock_timestamp()
  where n.id = p_notification_id and n.recipient_account_id = app_private.current_account_id()
    and n.kind = 'achievement.earned' and n.celebrated_at is null and n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp()
    and (n.celebration_claimed_at is null or n.celebration_claimed_at < pg_catalog.clock_timestamp() - interval '2 minutes')
    and app_private.notification_available(n.id)
    and coalesce((select s.celebration_popups from app_private.student_notification_settings as s where s.account_id = n.recipient_account_id), true);
  get diagnostics changed = row_count;
  return changed = 1;
end
$$;

create function public.mark_celebration_shown(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('notifications') then
    return false;
  end if;
  update app_private.notifications as n set celebrated_at = pg_catalog.clock_timestamp()
  where n.id = p_notification_id and n.recipient_account_id = app_private.current_account_id() and n.celebrated_at is null;
  get diagnostics changed = row_count;
  return changed = 1;
end
$$;

create function public.set_wins_seen(p_seen_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_seen_at is null then
    raise exception using errcode = '22023', message = 'a time is required';
  end if;
  if not app_private.feature_enabled('notifications') then
    return false;
  end if;
  me := app_private.current_account_id();
  -- Monotonic and never in the future.
  insert into app_private.feed_cursors as cursor (account_id, wins_seen_at) values (me, least(p_seen_at, pg_catalog.clock_timestamp()))
  on conflict (account_id) do update set wins_seen_at = greatest(cursor.wins_seen_at, least(p_seen_at, pg_catalog.clock_timestamp()));
  return true;
end
$$;

create function public.my_notification_settings()
returns table (achievements boolean, moderation boolean, reactions boolean, popups boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  if not app_private.feature_enabled('notifications') then
    return query select true, true, true, true;
    return;
  end if;
  return query select coalesce(s.notify_achievements, true), coalesce(s.notify_moderation, true), coalesce(s.notify_reactions, true),
                      coalesce(s.celebration_popups, true)
               from (select 1) as one left join app_private.student_notification_settings as s on s.account_id = me;
end
$$;

create function public.save_my_notification_settings(p_achievements boolean, p_moderation boolean, p_reactions boolean, p_popups boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if p_achievements is null or p_moderation is null or p_reactions is null or p_popups is null then
    raise exception using errcode = '22023', message = 'all four settings are required';
  end if;
  if not app_private.feature_enabled('notifications') then
    return false;
  end if;
  me := app_private.current_account_id();
  insert into app_private.student_notification_settings (account_id, notify_achievements, notify_moderation, notify_reactions, celebration_popups, updated_at)
  values (me, p_achievements, p_moderation, p_reactions, p_popups, pg_catalog.clock_timestamp())
  on conflict (account_id) do update set notify_achievements = excluded.notify_achievements, notify_moderation = excluded.notify_moderation,
    notify_reactions = excluded.notify_reactions, celebration_popups = excluded.celebration_popups, updated_at = excluded.updated_at;
  return true;
end
$$;

-- Invitation: "Celebrate on Campus Wins" / "Keep private". Idempotent for the same decision, refused (identically
-- to "not found") when expired, withdrawn, foreign, declined or when the evidence no longer supports a celebration.
create function public.accept_celebration_invitation(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  notice app_private.notifications%rowtype;
  achievement app_private.achievements%rowtype;
  config app_private.recognition_config%rowtype;
  tier text;
  ts timestamptz;
  was_on boolean;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not (app_private.feature_enabled('auto_celebrations') and app_private.feature_enabled('notifications')) then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  select n.* into notice from app_private.notifications as n where n.id = p_notification_id and n.recipient_account_id = me for update;
  if not found or notice.kind <> 'achievement.earned' or notice.withdrawn_at is not null or notice.expires_at <= pg_catalog.clock_timestamp()
    or notice.invitation is null or notice.invitation = 'declined' then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select a.* into achievement from app_private.achievements as a where a.id = notice.subject_achievement_id and a.account_id = me;
  select c.* into config from app_private.recognition_config as c;
  tier := case when found then app_private.authoritative_tier(achievement.account_id, achievement.period_id) end;
  if tier is null
    or app_private.recognition_tier_weight(tier) < app_private.recognition_tier_weight(config.auto_min_tier)
    or not app_private.recognition_period_is_new(achievement.period_id)
    or not app_private.is_active_student(me)
    or not exists (select 1 from app_private.accounts as account where account.id = me and account.public_display_name is not null) then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if notice.invitation = 'open' then
    ts := pg_catalog.clock_timestamp();
    select s.auto_celebrate into was_on from app_private.student_recognition_settings as s where s.account_id = me for update;
    if coalesce(was_on, false) is false then
      insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at, updated_at)
      values (me, true, ts, ts)
      on conflict (account_id) do update set auto_celebrate = true, consented_at = ts, updated_at = ts;
      insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
      values (me, me, 'recognition.consent_on', 'invitation');
    end if;
    insert into app_private.celebration_allowances (account_id, achievement_id, reason, created_at)
    values (me, notice.subject_achievement_id, 'invitation', pg_catalog.clock_timestamp())
    on conflict (account_id, achievement_id) do update set reason = 'invitation', created_at = excluded.created_at;
    update app_private.notifications set invitation = 'accepted', read_at = coalesce(read_at, pg_catalog.clock_timestamp()) where id = notice.id;
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, 'recognition.invitation_accepted', 'student');
  end if;
  -- 'accepted' already: no new write, same answer (idempotent). The notice is current but consent may have been
  -- withdrawn since: an accepted invitation alone never re-publishes (it needs a live consent period allowance).
  if app_private.recognition_publish_lag(notice.subject_achievement_id) then
    perform app_private.recognition_publish_apply(notice.subject_achievement_id);
  end if;
  return exists (select 1 from app_private.visible_campus_wins as v where v.achievement_id = notice.subject_achievement_id);
end
$$;

create function public.decline_celebration_invitation(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  current_invitation text;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not (app_private.feature_enabled('auto_celebrations') and app_private.feature_enabled('notifications')) then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  select n.invitation into current_invitation from app_private.notifications as n
  where n.id = p_notification_id and n.recipient_account_id = me and n.kind = 'achievement.earned'
    and n.withdrawn_at is null and n.expires_at > pg_catalog.clock_timestamp() for update;
  if not found or current_invitation is null or current_invitation = 'accepted' then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if current_invitation = 'open' then
    update app_private.notifications set invitation = 'declined', read_at = coalesce(read_at, pg_catalog.clock_timestamp()) where id = p_notification_id;
    insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
    values (me, me, 'recognition.invitation_declined', 'student');
  end if;
  return true;
end
$$;

-- Retention: expired rows are removed daily (the per-recipient cap is applied on write).
select cron.schedule('academic-arena-notification-retention', '23 3 * * *',
  $$delete from app_private.notifications where expires_at < pg_catalog.now()$$);

-- ---------------------------------------------------------------------------
-- Grants.
-- ---------------------------------------------------------------------------
revoke all on function app_private.notify(uuid, text, text, text, uuid, uuid, text, text, boolean), app_private.withdraw_post_notifications(uuid),
  app_private.campus_wins_reaction_notice(), app_private.notification_available(uuid), app_private.reaction_notice_count(uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_campus_win_reaction(uuid, text), public.my_campus_win_reactions(),
  public.moderate_campus_win(uuid, text, text), public.moderate_campus_win(uuid, text), public.list_campus_win_moderation(text),
  public.my_notifications(timestamptz, uuid, integer), public.my_notification_summary(), public.mark_notifications_read(uuid[], boolean),
  public.mark_celebration_shown(uuid), public.claim_celebration(uuid), public.set_wins_seen(timestamptz), public.my_notification_settings(),
  public.save_my_notification_settings(boolean, boolean, boolean, boolean), public.accept_celebration_invitation(uuid),
  public.decline_celebration_invitation(uuid) from public, anon, service_role;
grant execute on function public.set_campus_win_reaction(uuid, text), public.my_campus_win_reactions(),
  public.moderate_campus_win(uuid, text, text), public.moderate_campus_win(uuid, text), public.list_campus_win_moderation(text),
  public.my_notifications(timestamptz, uuid, integer), public.my_notification_summary(), public.mark_notifications_read(uuid[], boolean),
  public.mark_celebration_shown(uuid), public.claim_celebration(uuid), public.set_wins_seen(timestamptz), public.my_notification_settings(),
  public.save_my_notification_settings(boolean, boolean, boolean, boolean), public.accept_celebration_invitation(uuid),
  public.decline_celebration_invitation(uuid) to authenticated;
