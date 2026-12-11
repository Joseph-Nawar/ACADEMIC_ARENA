-- Campus Wins V2, Release 2 (2/3): staff recognition with mandatory recipient consent (owner decision D5).
--   staff create -> recipient is told privately -> recipient reviews -> accepts or declines
--   -> only an accepted recognition can ever be public -> withdrawal, suspension and invalidation hide it at once.
-- Staff recognition is a post with source_kind 'staff'. It never grants score, XP, cosmetics or leaderboard rewards
-- and never implies a verified rank. Every server-side surface goes through the shared visibility view.
-- Gated by the `staff_recognition` flag (off by default); recipient withdrawal keeps working while it is off.

do $$
begin
  if to_regclass('app_private.campus_win_templates') is null then
    raise exception using errcode = 'P0001', message = 'staff recognition: the composer core is not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. The recognition record (private; the public post only exists after acceptance).
-- ---------------------------------------------------------------------------
create table app_private.staff_recognitions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  recipient_account_id uuid not null references app_private.accounts (id) on delete cascade,
  created_by uuid references app_private.accounts (id) on delete set null,
  request_key uuid not null,
  template_key text not null,
  template_source text not null default 'staff' check (template_source = 'staff'),
  context text check (context is null or app_private.win_text_valid(context)),
  state text not null default 'invited' check (state in ('invited', 'accepted', 'declined', 'expired', 'withdrawn', 'revoked')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  expires_at timestamptz not null,
  responded_at timestamptz,
  closed_at timestamptz,
  post_id uuid unique references app_private.campus_wins_submissions (id) on delete set null,
  foreign key (template_key, template_source) references app_private.campus_win_templates (template_key, source_kind),
  unique (created_by, request_key),
  check (state <> 'accepted' or (responded_at is not null and post_id is not null and closed_at is null)),
  check (expires_at > created_at)
);
-- One open invitation per recipient and template, enforced by the database (concurrent retries cannot duplicate it).
create unique index staff_recognitions_one_open_idx
  on app_private.staff_recognitions (recipient_account_id, template_key) where state = 'invited';
create index staff_recognitions_recipient_idx on app_private.staff_recognitions (recipient_account_id, created_at desc);
create index staff_recognitions_created_idx on app_private.staff_recognitions (created_at desc);
alter table app_private.staff_recognitions enable row level security;
alter table app_private.staff_recognitions force row level security;
revoke all on table app_private.staff_recognitions from public, anon, authenticated, service_role;

-- Notifications: one new kind; the open/accepted/declined answer lives in the existing `invitation` column.
alter table app_private.notifications
  add column subject_recognition_id uuid references app_private.staff_recognitions (id) on delete cascade,
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check
    check (kind in ('achievement.earned', 'submission.approved', 'submission.rejected', 'reactions.received', 'recognition.invited'));
create index notifications_recognition_idx on app_private.notifications (subject_recognition_id) where subject_recognition_id is not null;

-- ---------------------------------------------------------------------------
-- 2. The visibility contract: an accepted recognition is public only while the recipient, the flag and the
--    post all still allow it. (The view is re-created with the unchanged student and system legs.)
-- ---------------------------------------------------------------------------
create or replace view app_private.visible_campus_wins as
select post.post_id, submission.owner_account_id, 'student'::text as source_kind, post.template_key,
       null::text as tier, null::text as period_label, null::uuid as period_id, post.public_author_name, post.published_at,
       post.heart_count, post.clap_count, post.fire_count, null::uuid as achievement_id,
       case when (select app_private.feature_enabled('wins_composer_v2')) then submission.description end as description,
       case when (select app_private.feature_enabled('wins_composer_v2')) then submission.prompt_key end as prompt_key
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'student'
join app_private.accounts as account on account.id = submission.owner_account_id and account.status = 'active'
where submission.template_key in ('top3', 'workshop', 'project', 'helped') or (select app_private.feature_enabled('wins_composer_v2'))
union all
select post.post_id, submission.owner_account_id, 'system'::text, 'rank_' || shown.tier, shown.tier, submission.period_label,
       achievement.period_id, account.public_display_name, post.published_at, post.heart_count, post.clap_count, post.fire_count, achievement.id,
       null::text, null::text
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'system'
join app_private.achievements as achievement on achievement.id = submission.source_achievement_id
join app_private.accounts as account
  on account.id = submission.owner_account_id and account.status = 'active' and account.public_display_name is not null
join app_private.student_recognition_settings as settings on settings.account_id = account.id and settings.auto_celebrate
cross join app_private.recognition_config as config
cross join lateral (select app_private.authoritative_tier(achievement.account_id, achievement.period_id) as tier) as authority
cross join lateral (
  select case when authority.tier is null then null
              when app_private.recognition_tier_weight(authority.tier) < app_private.recognition_tier_weight(submission.achievement_tier)
              then authority.tier else submission.achievement_tier end as tier) as shown
where shown.tier is not null
  and (select app_private.feature_enabled('auto_celebrations'))
  and app_private.recognition_tier_weight(shown.tier) >= app_private.recognition_tier_weight(config.auto_min_tier)
  and exists (select 1 from app_private.reward_periods as period
              where period.id = achievement.period_id and config.celebration_cutoff is not null and period.created_at >= config.celebration_cutoff)
  and (achievement.first_earned_at >= settings.consented_at
       or app_private.recognition_has_allowance(account.id, achievement.id))
  and exists (select 1 from app_private.account_role_grants as role_grant where role_grant.account_id = account.id and role_grant.role_name = 'student')
union all
select post.post_id, submission.owner_account_id, 'staff'::text, post.template_key, null::text, null::text, null::uuid,
       account.public_display_name, post.published_at, post.heart_count, post.clap_count, post.fire_count, null::uuid,
       submission.description, null::text
from public.campus_wins_public as post
join app_private.campus_wins_submissions as submission
  on submission.id = post.post_id and submission.status = 'approved' and submission.source_kind = 'staff'
join app_private.staff_recognitions as recognition on recognition.post_id = submission.id and recognition.state = 'accepted'
join app_private.accounts as account
  on account.id = submission.owner_account_id and account.status = 'active' and account.public_display_name is not null
where (select app_private.feature_enabled('staff_recognition'))
  and exists (select 1 from app_private.account_role_grants as role_grant where role_grant.account_id = account.id and role_grant.role_name = 'student');
revoke all on app_private.visible_campus_wins from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Notification availability and the notification list know the new kind.
-- ---------------------------------------------------------------------------
create or replace function app_private.notification_available(p_notification_id uuid)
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
      when 'recognition.invited' then app_private.feature_enabled('staff_recognition') and exists (
        select 1 from app_private.staff_recognitions as r
        where r.id = n.subject_recognition_id
          and ((r.state = 'invited' and r.expires_at > pg_catalog.clock_timestamp())
               or r.state = 'declined'
               or (r.state = 'accepted' and app_private.recognition_visible(r.post_id))))
      else false end
  from app_private.notifications as n where n.id = p_notification_id
$$;

drop function public.my_notifications(timestamptz, uuid, integer);
create function public.my_notifications(p_before timestamptz default null, p_before_id uuid default null, p_limit integer default 30)
returns table (
  id uuid, kind text, category text, event_count integer, updated_at timestamptz, is_read boolean, available boolean,
  tier text, period text, post_id uuid, invitation text, reason_code text, recognition_id uuid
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
         case when page.is_available and page.kind in ('reactions.received', 'submission.approved') then page.subject_post_id
              when page.is_available and page.kind = 'recognition.invited' and recognition.state = 'accepted' then recognition.post_id end,
         case when page.is_available then
                case when page.kind = 'recognition.invited' then
                       case recognition.state when 'invited' then 'open' when 'accepted' then 'accepted' when 'declined' then 'declined' end
                     else page.invitation end end,
         page.reason_code,
         case when page.is_available and page.kind = 'recognition.invited' then page.subject_recognition_id end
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
  left join app_private.staff_recognitions as recognition on recognition.id = page.subject_recognition_id
  order by page.updated_at desc, page.id desc;
end
$$;

-- ---------------------------------------------------------------------------
-- 4. Expiry (an invitation that is never answered closes quietly) and shared helpers.
-- ---------------------------------------------------------------------------
-- With a recipient it closes only that student's stale invitations (used under that student's lock, so it never contends with
-- other students); without one it is the daily sweep, which skips rows another transaction is holding.
create function app_private.expire_staff_recognitions(p_recipient uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  closed integer;
begin
  with stale as (
    select r.id from app_private.staff_recognitions as r
    where r.state = 'invited' and r.expires_at <= pg_catalog.clock_timestamp()
      and (p_recipient is null or r.recipient_account_id = p_recipient)
    for update skip locked),
  expired as (
    update app_private.staff_recognitions as r
    set state = 'expired', closed_at = pg_catalog.clock_timestamp()
    from stale where r.id = stale.id
    returning r.id)
  update app_private.notifications as n set withdrawn_at = pg_catalog.clock_timestamp()
  from expired where n.subject_recognition_id = expired.id and n.withdrawn_at is null;
  get diagnostics closed = row_count;
  return closed;
end
$$;
select cron.schedule('academic-arena-recognition-expiry', '17 3 * * *', $$select app_private.expire_staff_recognitions()$$);

-- Withdraws a recognition in whatever state it is in (staff withdrawal or recipient revocation). The caller holds the
-- recipient lock. Returns false when there was nothing to close.
create function app_private.close_staff_recognition(p_id uuid, p_to text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec app_private.staff_recognitions%rowtype;
begin
  select r.* into rec from app_private.staff_recognitions as r where r.id = p_id for update;
  if not found or rec.state not in ('invited', 'accepted') then
    return false;
  end if;
  if rec.post_id is not null then
    update app_private.campus_wins_submissions as s set status = 'withdrawn' where s.id = rec.post_id and s.status = 'approved';
    delete from public.campus_wins_public as p where p.post_id = rec.post_id;
    perform app_private.withdraw_post_notifications(rec.post_id);
  end if;
  update app_private.staff_recognitions set state = p_to, closed_at = pg_catalog.clock_timestamp() where id = p_id;
  update app_private.notifications set withdrawn_at = pg_catalog.clock_timestamp()
  where subject_recognition_id = p_id and withdrawn_at is null;
  return true;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. Staff functions (moderator or admin, AAL2: campus_wins.recognize).
-- ---------------------------------------------------------------------------
create function public.search_recognition_students(p_query text)
returns table (account_id uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  needle text := pg_catalog.btrim(coalesce(p_query, ''));
begin
  if not app_private.has_permission('campus_wins.recognize') then
    raise exception using errcode = '42501', message = 'authorized AAL2 staff required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if pg_catalog.char_length(needle) < 3 or pg_catalog.char_length(needle) > 60 then
    return;
  end if;
  return query
  select account.id, account.public_display_name
  from app_private.accounts as account
  where account.public_display_name is not null and app_private.is_active_student(account.id)
    and account.id is distinct from app_private.current_account_id()
    and account.public_display_name ilike '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(needle, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by account.public_display_name, account.id
  limit 8;
end
$$;

create function public.create_staff_recognition(p_recipient uuid, p_template_key text, p_context text, p_request_key uuid)
returns table (id uuid, existing boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  actor uuid;
  cleaned text;
  made app_private.staff_recognitions%rowtype;
  prior app_private.staff_recognitions%rowtype;
  invitation_days smallint;
  notice_id uuid;
begin
  if not app_private.has_permission('campus_wins.recognize') then
    raise exception using errcode = '42501', message = 'authorized AAL2 staff required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if p_recipient is null or p_request_key is null or p_template_key is null or not exists (
    select 1 from app_private.campus_win_templates as t where t.template_key = p_template_key and t.source_kind = 'staff') then
    raise exception using errcode = '22023', message = 'invalid recognition';
  end if;
  cleaned := app_private.clean_win_text(p_context);
  actor := app_private.current_account_id();

  -- One writer per recipient: duplicate, cooldown and open-invitation checks cannot race.
  perform app_private.lock_recognition_account(p_recipient);

  -- The same logical request (same recipient, template and note) returns the same recognition; a key reused for anything else is refused.
  select r.* into prior from app_private.staff_recognitions as r where r.created_by = actor and r.request_key = p_request_key;
  if found then
    if prior.recipient_account_id <> p_recipient or prior.template_key <> p_template_key or prior.context is distinct from cleaned then
      raise exception using errcode = '22023', message = 'request key already used for another recognition';
    end if;
    return query select prior.id, true;
    return;
  end if;

  if actor is null or p_recipient = actor or not app_private.is_active_student(p_recipient) or not exists (
    select 1 from app_private.accounts as a where a.id = p_recipient and a.public_display_name is not null) then
    raise exception using errcode = 'AAW05', message = 'recipient not found';
  end if;
  -- Bounded protection against unwanted repeats. For one student and template, no new invitation while one is open or within
  -- 30 days after the student answered it (accepted or declined) or removed it. The error is the same in every case, so
  -- staff cannot tell a decline from an open or accepted one. A staff withdrawal or an unanswered expiry starts no cooldown.
  if exists (select 1 from app_private.staff_recognitions as r
             where r.recipient_account_id = p_recipient and r.template_key = p_template_key
               and ((r.state = 'invited' and r.expires_at > pg_catalog.clock_timestamp())
                    or (r.state in ('accepted', 'declined') and r.responded_at > pg_catalog.clock_timestamp() - interval '30 days')
                    or (r.state = 'revoked' and r.closed_at > pg_catalog.clock_timestamp() - interval '30 days'))) then
    raise exception using errcode = 'AAW13', message = 'this recognition was already sent';
  end if;
  -- At most three open invitations, and at most five created in any seven days, per student across all staff and templates
  -- (withdrawn ones do not count), so repeated decline-and-resend cannot add up to pressure.
  if (select pg_catalog.count(*) from app_private.staff_recognitions as r
      where r.recipient_account_id = p_recipient and r.state = 'invited' and r.expires_at > pg_catalog.clock_timestamp()) >= 3
     or (select pg_catalog.count(*) from app_private.staff_recognitions as r
         where r.recipient_account_id = p_recipient and r.state <> 'withdrawn'
           and r.created_at > pg_catalog.clock_timestamp() - interval '7 days') >= 5 then
    raise exception using errcode = 'AAW14', message = 'too many recent recognitions for this student';
  end if;
  -- A stale open row (past expiry, not yet swept) must not block the unique open-invitation index.
  perform app_private.expire_staff_recognitions(p_recipient);

  select c.recognition_invitation_days into invitation_days from app_private.contribution_config as c;
  insert into app_private.staff_recognitions (recipient_account_id, created_by, request_key, template_key, context, expires_at)
  values (p_recipient, actor, p_request_key, p_template_key, cleaned,
          pg_catalog.clock_timestamp() + pg_catalog.make_interval(days => invitation_days))
  on conflict (created_by, request_key) do nothing
  returning * into made;
  if made.id is null then
    -- A concurrent request with the same key won the insert: it is the same operation only if it is the same recognition.
    select r.* into made from app_private.staff_recognitions as r where r.created_by = actor and r.request_key = p_request_key;
    if made.recipient_account_id <> p_recipient or made.template_key <> p_template_key or made.context is distinct from cleaned then
      raise exception using errcode = '22023', message = 'request key already used for another recognition';
    end if;
    return query select made.id, true;
    return;
  end if;

  notice_id := app_private.notify(p_recipient, 'recognition', 'recognition.invited', 'recognition:' || made.id::text, null, null, null, 'open');
  if notice_id is not null then
    update app_private.notifications set subject_recognition_id = made.id where id = notice_id;
  end if;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor, p_recipient, 'recognition.staff_created', p_template_key);
  return query select made.id, false;
end
$$;

-- Staff history. A recipient's private answer is never disclosed: declined, expired and revoked all read "closed".
create function public.list_staff_recognitions()
returns table (id uuid, recipient_name text, template_key text, context text, status text, created_at timestamptz, expires_at timestamptz, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid;
begin
  if not app_private.has_permission('campus_wins.recognize') then
    raise exception using errcode = '42501', message = 'authorized AAL2 staff required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  actor := app_private.current_account_id();
  return query
  select r.id, account.public_display_name, r.template_key, r.context,
    case when r.state = 'invited' and r.expires_at > pg_catalog.clock_timestamp() then 'invited'
         when r.state = 'accepted' and post.status = 'approved' then 'published'
         when r.state = 'withdrawn' or (r.state = 'accepted' and post.status in ('hidden', 'removed', 'withdrawn')) then 'withdrawn'
         else 'closed' end,
    r.created_at, r.expires_at, r.created_by = actor
  from app_private.staff_recognitions as r
  join app_private.accounts as account on account.id = r.recipient_account_id
  left join app_private.campus_wins_submissions as post on post.id = r.post_id
  order by r.created_at desc, r.id
  limit 100;
end
$$;

create function public.withdraw_staff_recognition(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec app_private.staff_recognitions%rowtype;
  actor uuid;
begin
  if not app_private.has_permission('campus_wins.recognize') then
    raise exception using errcode = '42501', message = 'authorized AAL2 staff required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select r.* into rec from app_private.staff_recognitions as r where r.id = p_id;
  if not found then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  perform app_private.lock_recognition_account(rec.recipient_account_id);
  actor := app_private.current_account_id();
  if not app_private.close_staff_recognition(p_id, 'withdrawn') then
    raise exception using errcode = 'AAW04', message = 'nothing to withdraw';
  end if;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor, rec.recipient_account_id, 'recognition.staff_withdrawn', rec.template_key);
  return true;
end
$$;

-- ---------------------------------------------------------------------------
-- 6. Student functions (own records only).
-- ---------------------------------------------------------------------------
create function public.my_staff_recognitions()
returns table (id uuid, template_key text, context text, state text, created_at timestamptz, expires_at timestamptz, post_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid;
  on_now boolean := app_private.feature_enabled('staff_recognition');
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  -- An accepted recognition stays listed (so it can be removed) even while the feature is switched off.
  return query
  select r.id, r.template_key, r.context, r.state, r.created_at, r.expires_at, r.post_id
  from app_private.staff_recognitions as r
  left join app_private.campus_wins_submissions as post on post.id = r.post_id
  where r.recipient_account_id = me
    and ((on_now and r.state = 'invited' and r.expires_at > pg_catalog.clock_timestamp())
         or (r.state = 'accepted' and post.status = 'approved'))
  order by r.created_at desc, r.id
  limit 20;
end
$$;

create function public.accept_staff_recognition(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  rec app_private.staff_recognitions%rowtype;
  display text;
  post uuid;
  moment timestamptz;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  select r.* into rec from app_private.staff_recognitions as r where r.id = p_id and r.recipient_account_id = me for update;
  if not found then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if rec.state = 'accepted' then
    return rec.post_id;                      -- idempotent: a retry or a second tab gets the same answer
  end if;
  if rec.state <> 'invited' or rec.expires_at <= pg_catalog.clock_timestamp() or not app_private.is_active_student(me) then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  select a.public_display_name into display from app_private.accounts as a where a.id = me;
  if display is null then
    raise exception using errcode = 'AAW03', message = 'public name required';
  end if;
  moment := pg_catalog.clock_timestamp();
  insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description,
                                                   public_author_name, moderated_by, moderated_at)
  values (me, rec.template_key, 'approved', 'staff', rec.context, display, rec.created_by, moment)
  returning id into post;
  insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
  values (post, rec.template_key, display, moment);
  update app_private.staff_recognitions set state = 'accepted', responded_at = moment, post_id = post where id = rec.id;
  update app_private.notifications set read_at = coalesce(read_at, moment)
  where subject_recognition_id = rec.id and withdrawn_at is null;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (me, me, 'recognition.staff_accepted', rec.template_key);
  return post;
end
$$;

create function public.decline_staff_recognition(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  rec app_private.staff_recognitions%rowtype;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('staff_recognition') then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  select r.* into rec from app_private.staff_recognitions as r where r.id = p_id and r.recipient_account_id = me for update;
  if not found then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if rec.state = 'declined' then
    return true;                             -- idempotent
  end if;
  if rec.state = 'accepted' then
    raise exception using errcode = 'AAW04', message = 'already accepted';
  end if;
  if rec.state <> 'invited' or rec.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  update app_private.staff_recognitions set state = 'declined', responded_at = pg_catalog.clock_timestamp(), closed_at = pg_catalog.clock_timestamp()
  where id = rec.id;
  update app_private.notifications set read_at = coalesce(read_at, pg_catalog.clock_timestamp())
  where subject_recognition_id = rec.id and withdrawn_at is null;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (me, me, 'recognition.staff_declined', rec.template_key);
  return true;
end
$$;

-- Always available (even with the feature off): a student can take an accepted recognition down at any time.
create function public.revoke_staff_recognition(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid;
  rec app_private.staff_recognitions%rowtype;
begin
  if not app_private.has_permission('campus_wins.react') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  perform app_private.lock_recognition_account(me);
  select r.* into rec from app_private.staff_recognitions as r where r.id = p_id and r.recipient_account_id = me;
  if not found then
    raise exception using errcode = 'AAW05', message = 'not found';
  end if;
  if rec.state = 'revoked' then
    return true;
  end if;
  if not app_private.close_staff_recognition(p_id, 'revoked') then
    raise exception using errcode = 'AAW04', message = 'nothing to remove';
  end if;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (me, me, 'recognition.staff_revoked', rec.template_key);
  return true;
end
$$;

revoke all on function app_private.expire_staff_recognitions(uuid), app_private.close_staff_recognition(uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.search_recognition_students(text), public.create_staff_recognition(uuid, text, text, uuid),
  public.list_staff_recognitions(), public.withdraw_staff_recognition(uuid), public.my_staff_recognitions(),
  public.accept_staff_recognition(uuid), public.decline_staff_recognition(uuid), public.revoke_staff_recognition(uuid),
  public.my_notifications(timestamptz, uuid, integer) from public, anon, service_role;
grant execute on function public.search_recognition_students(text), public.create_staff_recognition(uuid, text, text, uuid),
  public.list_staff_recognitions(), public.withdraw_staff_recognition(uuid), public.my_staff_recognitions(),
  public.accept_staff_recognition(uuid), public.decline_staff_recognition(uuid), public.revoke_staff_recognition(uuid),
  public.my_notifications(timestamptz, uuid, integer) to authenticated;
