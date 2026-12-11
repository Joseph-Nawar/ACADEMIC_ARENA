-- Campus Wins V2, Release 2 (1/3): Composer V2 core.
--   * a template registry (categories + guided templates) replacing hard-coded check lists;
--   * an optional, moderated, plain-text description (database-level validation and normalization);
--   * configurable manual-contribution limits, concurrency-safe, applied only to student submissions;
--   * the weekly prompt data model (curated bank, staff schedule, teaching terms) and its deterministic selection;
--   * the `campus_wins.recognize` permission (moderator and admin, AAL2);
--   * moderation upgrades (description, reason codes, template-only approval, turnaround summary);
--   * the visibility view carries the approved description, and hides Release 2 content while its flag is off.
-- Everything is gated by the existing `wins_composer_v2` flag (off by default). Weekly prompts are covered by the same
-- flag: a prompt only exists to lead into the composer, so it is rolled out and rolled back together with it.
-- Forward-only; no applied migration is edited.

do $$
begin
  if to_regclass('app_private.visible_campus_wins') is null or to_regclass('app_private.notifications') is null
    or to_regprocedure('public.moderate_campus_win(uuid,text,text)') is null then
    raise exception using errcode = 'P0001', message = 'composer core: the Phase 1 recognition schema is not present';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. Template registry. One row per guided template; the source pairing is declarative (foreign key).
-- ---------------------------------------------------------------------------
create table app_private.campus_win_templates (
  template_key text primary key check (template_key ~ '^[a-z][a-z0-9_]{1,31}$'),
  source_kind text not null check (source_kind in ('student', 'system', 'staff')),
  category_key text not null,
  sort_order smallint not null check (sort_order between 0 and 999),
  is_legacy boolean not null default false,
  unique (template_key, source_kind),
  check (
    (source_kind = 'student' and category_key in ('academic', 'projects', 'certifications', 'progress', 'competitions',
                                                  'career', 'helping', 'campus', 'other'))
    or (source_kind = 'staff' and category_key = 'recognition')
    or (source_kind = 'system' and category_key = 'celebration'))
);
insert into app_private.campus_win_templates (template_key, source_kind, category_key, sort_order, is_legacy) values
  ('top3',             'student', 'academic',       10, true),
  ('concept_clicked',  'student', 'academic',       20, false),
  ('assessment_done',  'student', 'academic',       30, false),
  ('steady_study',     'student', 'academic',       40, false),
  ('project',          'student', 'projects',       10, true),
  ('first_build',      'student', 'projects',       20, false),
  ('demo_shown',       'student', 'projects',       30, false),
  ('team_shipped',     'student', 'projects',       40, false),
  ('cert_earned',      'student', 'certifications', 10, false),
  ('course_finished',  'student', 'certifications', 20, false),
  ('cert_started',     'student', 'certifications', 30, false),
  ('small_step',       'student', 'progress',       10, false),
  ('kept_going',       'student', 'progress',       20, false),
  ('tried_new',        'student', 'progress',       30, false),
  ('hackathon',        'student', 'competitions',   10, false),
  ('contest_entered',  'student', 'competitions',   20, false),
  ('contest_placed',   'student', 'competitions',   30, false),
  ('interview_landed', 'student', 'career',         10, false),
  ('internship',       'student', 'career',         20, false),
  ('portfolio_live',   'student', 'career',         30, false),
  ('helped',           'student', 'helping',        10, true),
  ('explained_concept','student', 'helping',        20, false),
  ('study_group',      'student', 'helping',        30, false),
  ('workshop',         'student', 'campus',         10, true),
  ('event_joined',     'student', 'campus',         20, false),
  ('volunteered',      'student', 'campus',         30, false),
  ('proud_moment',     'student', 'other',          10, false),
  ('personal_goal',    'student', 'other',          20, false),
  ('rank_champion',    'system',  'celebration',    10, false),
  ('rank_podium',      'system',  'celebration',    20, false),
  ('rank_elite',       'system',  'celebration',    30, false),
  ('staff_effort',     'staff',   'recognition',    10, false),
  ('staff_improvement','staff',   'recognition',    20, false),
  ('staff_project',    'staff',   'recognition',    30, false),
  ('staff_teamwork',   'staff',   'recognition',    40, false),
  ('staff_helping',    'staff',   'recognition',    50, false),
  ('staff_initiative', 'staff',   'recognition',    60, false),
  ('staff_competition','staff',   'recognition',    70, false),
  ('staff_engagement', 'staff',   'recognition',    80, false);
alter table app_private.campus_win_templates enable row level security;
alter table app_private.campus_win_templates force row level security;
revoke all on table app_private.campus_win_templates from public, anon, authenticated, service_role;

-- Replace the hard-coded lists with the registry (existing rows are all registered above).
alter table app_private.campus_wins_submissions
  drop constraint campus_wins_submissions_template_key_check,
  drop constraint campus_wins_submissions_source_template_check,
  add constraint campus_wins_submissions_template_fkey
    foreign key (template_key, source_kind) references app_private.campus_win_templates (template_key, source_kind);
alter table public.campus_wins_public
  drop constraint campus_wins_public_template_key_check,
  add constraint campus_wins_public_template_fkey
    foreign key (template_key) references app_private.campus_win_templates (template_key);

-- ---------------------------------------------------------------------------
-- 2. Plain-text descriptions: one normalization, one validity rule, used by the check constraint, the RPCs
--    and (mirrored with a shared corpus) the BFF and the browser.
-- ---------------------------------------------------------------------------
create function app_private.normalize_win_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(pg_catalog.btrim(pg_catalog.regexp_replace(normalize(p_text, NFKC), '[[:space:]]+', ' ', 'g')), '')
$$;

-- Valid = already normalized, 1..140 characters, no control/format/bidi/private-use/invisible characters, no markup or
-- script punctuation, no links, handles, e-mail addresses or long digit runs (phone and ID numbers), no formula prefix.
create function app_private.win_text_valid(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_text is not null
    and pg_catalog.char_length(p_text) between 1 and 140
    and p_text = app_private.normalize_win_text(p_text)
    and p_text !~ '[\u0001-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4-\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff0-\uffff\ue000-\uf8ff\U000e0000-\U000e0fff\U0001d173-\U0001d17a\U000f0000-\U0010ffff]'
    and p_text !~ '[<>"`{}\[\]|\\;=]'
    and p_text !~ '^[=+@-]'
    and p_text !~ '@'
    and p_text !~* '(://|\mwww[. ]|\m(https?|ftp|file|mailto|javascript|data|vbscript)[[:space:]]*:)'
    and p_text !~* '[[:alnum:]-]\.(com|net|org|edu|gov|io|co|me|app|dev|eg|ai|gg|tv|ly|xyz|info|biz|us|uk|de|fr|link|site|online|store|tech|page|live|ws|cc|to|sh|ru|cn|in)\M'
    and p_text !~ '([0-9\u0660-\u0669\u06f0-\u06f9][ -]?){7,}'
$$;

-- Raises 'AAW10' for an invalid text; returns the normalized text, or null when blank.
create function app_private.clean_win_text(p_text text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  cleaned text;
begin
  if p_text is null then
    return null;
  end if;
  if pg_catalog.char_length(p_text) > 400 then
    raise exception using errcode = 'AAW10', message = 'description is not valid';
  end if;
  cleaned := app_private.normalize_win_text(p_text);
  if cleaned is null then
    return null;
  end if;
  if not app_private.win_text_valid(cleaned) then
    raise exception using errcode = 'AAW10', message = 'description is not valid';
  end if;
  return cleaned;
end
$$;

alter table app_private.campus_wins_submissions
  add column description text,
  add constraint campus_wins_submissions_description_check
    check (description is null or (app_private.win_text_valid(description) and source_kind in ('student', 'staff')));

-- ---------------------------------------------------------------------------
-- 3. Configuration: manual-contribution limits (one row). Defaults: one a day, five a week, one waiting for review.
--    The one-pending-per-student index from the foundation migration stays; it is not configurable.
-- ---------------------------------------------------------------------------
create table app_private.contribution_config (
  singleton boolean primary key default true check (singleton),
  manual_daily_limit smallint not null default 1 check (manual_daily_limit between 1 and 10),
  manual_weekly_limit smallint not null default 5 check (manual_weekly_limit between 1 and 30),
  prompt_rotation boolean not null default true,
  recognition_invitation_days smallint not null default 30 check (recognition_invitation_days between 3 and 90),
  updated_at timestamptz not null default pg_catalog.now(),
  check (manual_weekly_limit >= manual_daily_limit)
);
insert into app_private.contribution_config (singleton) values (true);
alter table app_private.contribution_config enable row level security;
alter table app_private.contribution_config force row level security;
revoke all on table app_private.contribution_config from public, anon, authenticated, service_role;

-- Student-authored submissions counted per institution-local day and Monday-based week (any status, so a rejection
-- loop cannot be used to get around the limit). Boundaries are inclusive at the start of the day or week.
create function app_private.contribution_usage(p_account_id uuid, p_now timestamptz default pg_catalog.clock_timestamp())
returns table (daily_used integer, weekly_used integer, day_end timestamptz, week_end timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  local_now timestamp;
  day_start timestamptz;
  week_start timestamptz;
begin
  select c.institution_timezone into zone from app_private.recognition_config as c;
  local_now := p_now at time zone zone;
  day_start := pg_catalog.date_trunc('day', local_now) at time zone zone;
  week_start := pg_catalog.date_trunc('week', local_now) at time zone zone;
  day_end := (pg_catalog.date_trunc('day', local_now) + interval '1 day') at time zone zone;
  week_end := (pg_catalog.date_trunc('week', local_now) + interval '7 days') at time zone zone;
  select (pg_catalog.count(*) filter (where s.created_at >= day_start))::integer, pg_catalog.count(*)::integer
  into daily_used, weekly_used
  from app_private.campus_wins_submissions as s
  where s.owner_account_id = p_account_id and s.source_kind = 'student' and s.created_at >= week_start and s.created_at <= p_now;
  return next;
end
$$;

create function app_private.apply_contribution_limits(p_actor uuid, p_daily integer, p_weekly integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_daily is null or p_weekly is null or p_daily not between 1 and 10 or p_weekly not between 1 and 30 or p_weekly < p_daily then
    raise exception using errcode = '22023', message = 'limits out of range';
  end if;
  update app_private.contribution_config
  set manual_daily_limit = p_daily, manual_weekly_limit = p_weekly, updated_at = pg_catalog.clock_timestamp()
  where singleton;
  insert into app_private.audit_events (actor_account_id, action_key, reason_code)
  values (p_actor, 'campus_wins.limits_changed', 'd' || p_daily || '_w' || p_weekly);
end
$$;

create function app_private.operator_set_contribution_limits(p_daily integer, p_weekly integer)
returns void language sql security definer set search_path = ''
as $$ select app_private.apply_contribution_limits(null, p_daily, p_weekly) $$;

-- ---------------------------------------------------------------------------
-- 4. Weekly prompts: a curated bank (migration-seeded), a staff schedule, optional teaching terms.
-- ---------------------------------------------------------------------------
create table app_private.prompt_bank (
  prompt_key text primary key check (prompt_key ~ '^[a-z][a-z0-9_]{2,47}$'),
  body text not null check (pg_catalog.char_length(body) between 12 and 110 and body !~ '[[:cntrl:]<>"`\\]'),
  template_key text not null,
  template_source text not null default 'student' check (template_source = 'student'),
  sort_order smallint not null check (sort_order between 0 and 999),
  active boolean not null default true,
  foreign key (template_key, template_source) references app_private.campus_win_templates (template_key, source_kind)
);
insert into app_private.prompt_bank (prompt_key, body, template_key, sort_order) values
  ('finally_understood',  'What is something you finally understood this week?',                 'concept_clicked',  10),
  ('built_proud',         'Built something you are proud of?',                                    'first_build',      20),
  ('classmate_helped_me', 'Did a classmate help you get past a tricky problem?',                  'study_group',      30),
  ('small_improvement',   'What is one small improvement you made this week?',                    'small_step',       40),
  ('tried_new_thing',     'Tried something new outside your usual coursework?',                   'tried_new',        50),
  ('finished_putoff',     'Finished something you had been putting off?',                         'kept_going',       60),
  ('explained_to_friend', 'Explained an idea to a friend until it clicked for both of you?',      'explained_concept',70),
  ('bug_beaten',          'Beaten a stubborn bug or problem set question?',                       'concept_clicked',  80),
  ('showed_someone',      'Shown your project to someone for the first time?',                    'demo_shown',       90),
  ('course_progress',     'Finished a lesson, module or online course this week?',                'course_finished', 100),
  ('cert_step',           'Taken a step towards a certification?',                                'cert_started',    110),
  ('asked_good_question', 'Asked a question that opened up a whole topic?',                       'concept_clicked', 120),
  ('team_moment',         'Had a team moment that went really well?',                             'team_shipped',    130),
  ('kept_going_hard_week','Kept going in a week that was harder than expected?',                  'kept_going',      140),
  ('workshop_taken',      'Joined a workshop, talk or lab session this week?',                    'workshop',        150),
  ('club_event',          'Took part in a club, society or campus event?',                        'event_joined',    160),
  ('volunteer_hour',      'Gave some time to help on campus?',                                    'volunteered',     170),
  ('career_step',         'Taken a step towards the career you want?',                            'portfolio_live',  180),
  ('portfolio_update',    'Added something new to your portfolio or CV?',                         'portfolio_live',  190),
  ('contest_attempt',     'Entered a contest, hackathon or challenge?',                           'contest_entered', 200),
  ('study_routine',       'Found a study habit that actually works for you?',                     'steady_study',    210),
  ('exam_prepared',       'Got through a tough assessment or presentation?',                      'assessment_done', 220),
  ('mentored_junior',     'Helped a student from an earlier level?',                              'explained_concept',230),
  ('second_attempt',      'Tried again after something did not work the first time?',             'kept_going',      240),
  ('learned_tool',        'Learned a new tool, language or technique?',                           'tried_new',       250),
  ('personal_best',       'Hit a personal goal this week?',                                       'personal_goal',   260),
  ('shared_notes',        'Shared notes or resources that helped others?',                        'study_group',     270),
  ('presented_idea',      'Presented an idea to a group and lived to tell the tale?',             'demo_shown',      280),
  ('led_something',       'Took the lead on something with your team?',                           'team_shipped',    290),
  ('first_time_ever',     'Did something for the very first time?',                               'tried_new',       300),
  ('idea_to_prototype',   'Turned an idea into a first rough prototype?',                         'first_build',     310),
  ('good_feedback',       'Got useful feedback and used it?',                                     'small_step',      320),
  ('curious_dive',        'Followed your curiosity down a rabbit hole?',                          'proud_moment',    330),
  ('thanks_to_someone',   'Someone made your week easier? Share what you achieved with them.',    'study_group',     340),
  ('proud_of_effort',     'What effort this week are you proud of, even if it was not perfect?',  'proud_moment',    350),
  ('finish_strong',       'Finished the week stronger than it started?',                          'small_step',      360),
  ('competition_lesson',  'Learned something from a competition, win or not?',                    'contest_entered', 370),
  ('internship_progress', 'Moved forward on an internship or work experience?',                   'internship',      380);
create table app_private.prompt_schedule (
  week_start date primary key check (extract(isodow from week_start) = 1),
  prompt_key text not null references app_private.prompt_bank (prompt_key),
  scheduled_by uuid references app_private.accounts (id) on delete set null,
  created_at timestamptz not null default pg_catalog.now()
);
-- Optional academic calendar: with no terms every week counts as a teaching week; with terms, prompts run only inside them.
create table app_private.teaching_terms (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  label text not null check (pg_catalog.char_length(label) between 1 and 48 and label !~ '[[:cntrl:]<>"`\\]'),
  start_date date not null,
  end_date date not null,
  check (end_date >= start_date),
  exclude using gist (pg_catalog.daterange(start_date, end_date, '[]') with &&)
);
alter table app_private.prompt_bank enable row level security;
alter table app_private.prompt_bank force row level security;
alter table app_private.prompt_schedule enable row level security;
alter table app_private.prompt_schedule force row level security;
alter table app_private.teaching_terms enable row level security;
alter table app_private.teaching_terms force row level security;
revoke all on table app_private.prompt_bank, app_private.prompt_schedule, app_private.teaching_terms from public, anon, authenticated, service_role;

-- Deterministic: a scheduled prompt wins; otherwise, when rotation is on, the bank rotates by ISO week; outside a
-- configured teaching term (or with nothing to show) there is no prompt. Weeks begin Monday in the institution's zone.
create function app_private.weekly_prompt_at(p_at timestamptz default pg_catalog.clock_timestamp())
returns table (prompt_key text, week_start date, origin text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  zone text;
  wk date;
  picked text;
  bank_size integer;
begin
  select c.institution_timezone into zone from app_private.recognition_config as c;
  wk := pg_catalog.date_trunc('week', p_at at time zone zone)::date;
  if exists (select 1 from app_private.teaching_terms)
    and not exists (select 1 from app_private.teaching_terms as t where t.start_date <= wk + 6 and t.end_date >= wk) then
    return;
  end if;
  select s.prompt_key into picked from app_private.prompt_schedule as s where s.week_start = wk;
  if picked is not null then
    return query select picked, wk, 'scheduled'::text;
    return;
  end if;
  if not (select c.prompt_rotation from app_private.contribution_config as c) then
    return;
  end if;
  select pg_catalog.count(*)::integer into bank_size from app_private.prompt_bank as b where b.active;
  if bank_size = 0 then
    return;
  end if;
  select ranked.prompt_key into picked
  from (select b.prompt_key, (pg_catalog.row_number() over (order by b.sort_order, b.prompt_key) - 1) as position
        from app_private.prompt_bank as b where b.active) as ranked
  where ranked.position = (((wk - date '2024-01-01') / 7) % bank_size);
  return query select picked, wk, 'rotation'::text;
end
$$;

-- ---------------------------------------------------------------------------
-- 5. Submissions: prompt attribution; permission for staff recognition (moderator and admin, AAL2 via has_permission).
-- ---------------------------------------------------------------------------
alter table app_private.campus_wins_submissions
  add column prompt_key text references app_private.prompt_bank (prompt_key),
  add column prompt_week date,
  add constraint campus_wins_submissions_prompt_check
    check ((prompt_key is null) = (prompt_week is null) and (prompt_key is null or source_kind = 'student'));
create index campus_wins_submissions_prompt_idx on app_private.campus_wins_submissions (prompt_week) where prompt_key is not null;
create index campus_wins_submissions_template_idx on app_private.campus_wins_submissions (created_at) where source_kind = 'student';

insert into app_private.role_permissions (role_name, permission_key)
values ('moderator', 'campus_wins.recognize'), ('admin', 'campus_wins.recognize')
on conflict do nothing;

-- Notifications: feedback codes widen (reviewer reasons are fixed codes, never free text).
alter table app_private.notifications
  drop constraint notifications_reason_code_check,
  add constraint notifications_reason_code_check
    check (reason_code is null or reason_code in ('not_a_fit', 'unclear', 'duplicate', 'other', 'private_info', 'link_or_contact',
                                                  'inappropriate', 'description_removed'));

-- ---------------------------------------------------------------------------
-- 6. The visibility contract carries the approved description and the prompt; with Composer V2 off, Release 2
--    student content (new templates, descriptions) is not shown, so the product is exactly Phase 1 after a rollback.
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
  and exists (select 1 from app_private.account_role_grants as role_grant where role_grant.account_id = account.id and role_grant.role_name = 'student');
revoke all on app_private.visible_campus_wins from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Student submission.
-- ---------------------------------------------------------------------------
create function public.submit_campus_win_v2(p_template_key text, p_description text default null, p_prompt_key text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_account_id uuid;
  approved_name text;
  cleaned text;
  new_id uuid;
  config app_private.contribution_config%rowtype;
  usage_row record;
  prompt_now record;
  attributed_key text;
  attributed_week date;
begin
  if not app_private.has_permission('campus_wins.submit') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    raise exception using errcode = 'AAW11', message = 'composer not enabled';
  end if;
  if p_template_key is null or not exists (
    select 1 from app_private.campus_win_templates as t where t.template_key = p_template_key and t.source_kind = 'student') then
    raise exception using errcode = '22023', message = 'unknown achievement template';
  end if;
  cleaned := app_private.clean_win_text(p_description);
  actor_account_id := app_private.current_account_id();

  -- Serialize submissions per account so the pending rule and both limits hold under concurrency.
  select account.public_display_name into approved_name
  from app_private.accounts as account where account.id = actor_account_id for update;
  if approved_name is null then
    raise exception using errcode = 'AAW03', message = 'public name not yet approved by staff';
  end if;
  if exists (
    select 1 from app_private.campus_wins_submissions as submission
    where submission.owner_account_id = actor_account_id and submission.status = 'pending' and submission.source_kind = 'student'
  ) then
    raise exception using errcode = 'AAW01', message = 'a submission is already pending review';
  end if;
  select c.* into config from app_private.contribution_config as c;
  select * into usage_row from app_private.contribution_usage(actor_account_id);
  if usage_row.daily_used >= config.manual_daily_limit then
    raise exception using errcode = 'AAW08', message = 'daily limit reached';
  end if;
  if usage_row.weekly_used >= config.manual_weekly_limit then
    raise exception using errcode = 'AAW09', message = 'weekly limit reached';
  end if;

  -- A prompt is attributed only while it is the active one; a stale choice is quietly dropped (never an error).
  if p_prompt_key is not null then
    select p.prompt_key, p.week_start, bank.template_key into prompt_now
    from app_private.weekly_prompt_at() as p join app_private.prompt_bank as bank on bank.prompt_key = p.prompt_key;
    -- Attributed only for the prompt in force this week and the template that prompt suggests.
    if prompt_now.prompt_key is not null and prompt_now.prompt_key = p_prompt_key and prompt_now.template_key = p_template_key then
      attributed_key := prompt_now.prompt_key;
      attributed_week := prompt_now.week_start;
    end if;
  end if;

  insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description, prompt_key, prompt_week)
  values (actor_account_id, p_template_key, 'pending', 'student', cleaned, attributed_key, attributed_week)
  returning id into new_id;
  insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
  values (actor_account_id, actor_account_id, 'campus_wins.submitted', p_template_key);
  return new_id;
end
$$;

-- The original RPC: unchanged while Composer V2 is off; with it on, a template-only submission follows the new limits.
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
  if app_private.feature_enabled('wins_composer_v2') then
    return public.submit_campus_win_v2(p_template_key, null, null);
  end if;
  if p_template_key is null or p_template_key not in ('top3', 'workshop', 'project', 'helped') then
    raise exception using errcode = '22023', message = 'unknown achievement template';
  end if;
  actor_account_id := app_private.current_account_id();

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

-- What the composer needs to be honest before a student types anything.
create function public.my_contribution_status()
returns table (enabled boolean, daily_limit integer, daily_used integer, weekly_limit integer, weekly_used integer,
               has_pending boolean, next_available_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid;
  config app_private.contribution_config%rowtype;
  usage_row record;
  pending boolean;
  blocked_until timestamptz;
begin
  if not app_private.has_permission('campus_wins.submit') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  if not app_private.feature_enabled('wins_composer_v2') then
    return query select false, null::integer, null::integer, null::integer, null::integer, false, null::timestamptz;
    return;
  end if;
  me := app_private.current_account_id();
  select c.* into config from app_private.contribution_config as c;
  select * into usage_row from app_private.contribution_usage(me);
  pending := exists (select 1 from app_private.campus_wins_submissions as s
                     where s.owner_account_id = me and s.status = 'pending' and s.source_kind = 'student');
  if usage_row.weekly_used >= config.manual_weekly_limit then
    blocked_until := usage_row.week_end;
  elsif usage_row.daily_used >= config.manual_daily_limit then
    blocked_until := usage_row.day_end;
  end if;
  return query select true, config.manual_daily_limit::integer, usage_row.daily_used, config.manual_weekly_limit::integer,
    usage_row.weekly_used, pending, blocked_until;
end
$$;

create function public.my_campus_wins_v2()
returns table (id uuid, template_key text, status text, created_at timestamptz, description text, reason_code text, prompt_key text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid;
begin
  if not app_private.has_permission('campus_wins.submit') then
    raise exception using errcode = '42501', message = 'eligible student account required';
  end if;
  me := app_private.current_account_id();
  return query
  select s.id, s.template_key,
    case when s.status in ('removed', 'hidden') then 'not_shown' else s.status end,
    s.created_at,
    case when app_private.feature_enabled('wins_composer_v2') then s.description end,
    case when s.status = 'rejected' then s.moderation_reason_code end,
    case when app_private.feature_enabled('wins_composer_v2') then s.prompt_key end
  from app_private.campus_wins_submissions as s
  where s.owner_account_id = me and s.source_kind = 'student'
  order by s.created_at desc
  limit 10;
end
$$;

-- ---------------------------------------------------------------------------
-- 8. Moderation: full description for the authorized reviewer, reason codes, template-only approval, turnaround.
-- ---------------------------------------------------------------------------
drop function public.list_campus_win_moderation(text);
create function public.list_campus_win_moderation(p_status text)
returns table (
  id uuid, template_key text, status text, author_name text, avatar_key text, avatar_family text,
  created_at timestamptz, moderated_at timestamptz, source_kind text, tier text, period text,
  description text, category_key text, prompt_text text, reason_code text
)
language plpgsql
stable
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
    coalesce(case when submission.source_kind <> 'student' then account.public_display_name end, submission.public_author_name,
             account.public_display_name, 'Unapproved name'),
    case when submission.source_kind = 'student' then coalesce(submission.approved_avatar_key, avatar.character_key, 'omar') end,
    case when submission.source_kind = 'student' then coalesce(submission.approved_avatar_family, avatar.family, 'ink') end,
    submission.created_at, submission.moderated_at, submission.source_kind, submission.achievement_tier, submission.period_label,
    submission.description, template.category_key, prompt.body, submission.moderation_reason_code
  from app_private.campus_wins_submissions as submission
  join app_private.campus_win_templates as template on template.template_key = submission.template_key
  join app_private.accounts as account on account.id = submission.owner_account_id
  left join public.student_avatar_configs as avatar on avatar.account_id = submission.owner_account_id
  left join app_private.prompt_bank as prompt on prompt.prompt_key = submission.prompt_key
  where submission.status = p_status
    and (submission.source_kind = 'student' or p_status in ('approved', 'hidden', 'removed', 'withdrawn'))
  order by case when p_status = 'pending' then submission.created_at end asc,
    coalesce(submission.moderated_at, submission.created_at) desc
  limit 100;
end
$$;

create function public.campus_win_moderation_summary()
returns table (pending integer, oldest_pending_at timestamptz, decided_7d integer, median_turnaround_hours numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  return query
  select (select pg_catalog.count(*)::integer from app_private.campus_wins_submissions as s where s.status = 'pending' and s.source_kind = 'student'),
         (select pg_catalog.min(s.created_at) from app_private.campus_wins_submissions as s where s.status = 'pending' and s.source_kind = 'student'),
         decided.n,
         case when decided.n >= 3 then pg_catalog.round(decided.median::numeric, 1) end
  from (select pg_catalog.count(*)::integer as n,
               pg_catalog.percentile_cont(0.5) within group (order by extract(epoch from (s.moderated_at - s.created_at)) / 3600.0) as median
        from app_private.campus_wins_submissions as s
        where s.source_kind = 'student' and s.moderated_at >= pg_catalog.clock_timestamp() - interval '7 days'
          and s.status in ('approved', 'rejected', 'hidden', 'removed')) as decided;
end
$$;

create function public.moderate_campus_win(p_submission_id uuid, p_decision text, p_reason_code text, p_clear_description boolean)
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
  notice_code text;
begin
  if not app_private.has_permission('campus_wins.moderate') then
    raise exception using errcode = '42501', message = 'authorized AAL2 moderator required';
  end if;
  if p_reason_code is not null and not (
       (p_decision = 'rejected' and p_reason_code in ('not_a_fit', 'unclear', 'duplicate', 'other', 'private_info', 'link_or_contact', 'inappropriate'))
    or (p_decision = 'approved' and p_clear_description is true and p_reason_code = 'description_removed')) then
    raise exception using errcode = '22023', message = 'invalid feedback code';
  end if;
  if coalesce(p_clear_description, false) and p_decision <> 'approved' then
    raise exception using errcode = '22023', message = 'a description can only be removed when approving';
  end if;
  actor_account_id := app_private.current_account_id();
  -- NO KEY UPDATE does not conflict with the KEY SHARE lock a concurrent reaction insert takes through its foreign key.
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
        description = case when coalesce(p_clear_description, false) then null else submission.description end,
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
    notice_code := case when coalesce(p_clear_description, false) then 'description_removed' end;
    perform app_private.notify(current_submission.owner_account_id, 'moderation', 'submission.approved',
      'submission:' || current_submission.id::text, current_submission.id, null, notice_code);
    if coalesce(p_clear_description, false) then
      insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
      values (actor_account_id, current_submission.owner_account_id, 'campus_wins.description_removed', current_submission.template_key);
    end if;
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
create or replace function public.moderate_campus_win(p_submission_id uuid, p_decision text, p_reason_code text)
returns text language sql security definer set search_path = ''
as $$ select public.moderate_campus_win(p_submission_id, p_decision, p_reason_code, false) $$;

-- ---------------------------------------------------------------------------
-- 9. Operator limits (admin AAL2, audited) and grants.
-- ---------------------------------------------------------------------------
create function public.get_contribution_limits()
returns table (daily_limit integer, weekly_limit integer, prompt_rotation boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  return query select c.manual_daily_limit::integer, c.manual_weekly_limit::integer, c.prompt_rotation from app_private.contribution_config as c;
end
$$;

create function public.set_contribution_limits(p_daily integer, p_weekly integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission('rewards.process') then
    raise exception using errcode = '42501', message = 'administrator authorization required';
  end if;
  perform app_private.apply_contribution_limits(app_private.current_account_id(), p_daily, p_weekly);
  return true;
end
$$;

revoke all on function app_private.normalize_win_text(text), app_private.win_text_valid(text), app_private.clean_win_text(text),
  app_private.contribution_usage(uuid, timestamptz), app_private.apply_contribution_limits(uuid, integer, integer),
  app_private.operator_set_contribution_limits(integer, integer), app_private.weekly_prompt_at(timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.submit_campus_win_v2(text, text, text), public.my_contribution_status(), public.my_campus_wins_v2(),
  public.list_campus_win_moderation(text), public.campus_win_moderation_summary(),
  public.moderate_campus_win(uuid, text, text, boolean), public.moderate_campus_win(uuid, text, text),
  public.get_contribution_limits(), public.set_contribution_limits(integer, integer)
  from public, anon, service_role;
grant execute on function public.submit_campus_win_v2(text, text, text), public.my_contribution_status(), public.my_campus_wins_v2(),
  public.list_campus_win_moderation(text), public.campus_win_moderation_summary(),
  public.moderate_campus_win(uuid, text, text, boolean), public.moderate_campus_win(uuid, text, text),
  public.get_contribution_limits(), public.set_contribution_limits(integer, integer)
  to authenticated;
