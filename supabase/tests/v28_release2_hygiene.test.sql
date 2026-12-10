-- Campus Wins Release 2: privilege hygiene for every new object, flag combinations, and engagement gating.
begin;
set local search_path = public, extensions;
select plan(22);

-- 1. New public RPCs: never callable by anon (except the public reads), always security definer with an empty search_path.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('submit_campus_win_v2', 'my_contribution_status', 'my_campus_wins_v2', 'list_campus_win_moderation',
    'campus_win_moderation_summary', 'moderate_campus_win', 'get_contribution_limits', 'set_contribution_limits', 'search_recognition_students',
    'create_staff_recognition', 'list_staff_recognitions', 'withdraw_staff_recognition', 'my_staff_recognitions', 'accept_staff_recognition',
    'decline_staff_recognition', 'revoke_staff_recognition', 'list_prompt_schedule', 'list_prompt_bank', 'schedule_weekly_prompt',
    'unschedule_weekly_prompt', 'list_teaching_terms', 'save_teaching_term', 'remove_teaching_term', 'staff_engagement_summary')
    and has_function_privilege('anon', p.oid, 'execute')), 0, 'no student or staff Release 2 RPC is executable by anon');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('submit_campus_win_v2', 'create_staff_recognition', 'accept_staff_recognition', 'moderate_campus_win',
    'current_weekly_prompt', 'public_campus_wins_v4', 'public_feature_state_v4')
    and (not p.prosecdef or not (p.proconfig @> array['search_path=""']))), 0, 'definer functions pin an empty search_path');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('submit_campus_win_v2', 'create_staff_recognition', 'accept_staff_recognition', 'moderate_campus_win')
    and has_function_privilege('service_role', p.oid, 'execute')), 0, 'service_role cannot call the student or staff RPCs');
select is(has_function_privilege('anon', 'public.current_weekly_prompt()', 'execute') and has_function_privilege('anon', 'public.public_campus_wins_v4(text[],text,uuid,timestamptz,uuid,timestamptz,uuid,timestamptz,uuid,integer)', 'execute'), true, 'the public prompt and feed reads are open to anon');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app_private' and p.proname in ('win_text_valid', 'clean_win_text', 'contribution_usage', 'apply_contribution_limits', 'weekly_prompt_at',
    'close_staff_recognition', 'expire_staff_recognitions') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'private helpers are not executable by browser roles');

-- 2. New tables are private and row-level secured.
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'app_private' and c.relname in ('campus_win_templates', 'contribution_config', 'prompt_bank', 'prompt_schedule', 'teaching_terms', 'staff_recognitions')
    and not (c.relrowsecurity and c.relforcerowsecurity)), 0, 'every new table forces row-level security');
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'app_private'
  and table_name in ('campus_win_templates', 'contribution_config', 'prompt_bank', 'prompt_schedule', 'teaching_terms', 'staff_recognitions')
  and grantee in ('anon', 'authenticated', 'public')), 0, 'no browser role holds a table privilege on them');

-- 3. Data shape: descriptions are bounded plain text at rest.
select ok(exists (select 1 from pg_constraint where conrelid = 'app_private.campus_wins_submissions'::regclass and pg_get_constraintdef(oid) like '%win_text_valid%'), 'a database constraint enforces the description rule');
select ok(exists (select 1 from pg_constraint where conrelid = 'app_private.staff_recognitions'::regclass and pg_get_constraintdef(oid) like '%win_text_valid%'), 'staff recognition context is constrained too');
select is((select count(*)::int from app_private.campus_win_templates where source_kind = 'student'), 28, '28 student templates');
select is((select count(*)::int from app_private.campus_win_templates where source_kind = 'staff'), 8, '8 staff templates');
select is((select count(*)::int from app_private.campus_win_templates where source_kind = 'system'), 3, '3 system templates');
select is((select count(*)::int from app_private.prompt_bank), 38, '38 curated prompts');

-- 4. Flags default off and are dependency-checked.
select is((select count(*)::int from app_private.feature_flags where flag_key in ('wins_composer_v2', 'staff_recognition') and enabled), 0, 'Release 2 flags default off');
select is((select count(*)::int from app_private.feature_flag_dependencies where flag_key in ('wins_composer_v2', 'staff_recognition')), 0, 'the Release 2 flags are independent of one another and of notifications');
select is(app_private.operator_set_feature_flag('wins_composer_v2', true), true, 'the composer turns on by itself');
select is(app_private.operator_set_feature_flag('staff_recognition', true), true, 'staff recognition turns on by itself');
select app_private.operator_set_feature_flag('staff_recognition', false);
select app_private.operator_set_feature_flag('wins_composer_v2', false);

-- 5. Engagement stays gated and small groups are suppressed.
select is((select count(*)::int from app_private.feature_flags where flag_key = 'engagement_metrics' and enabled), 0, 'engagement metrics are off by default');
set local role anon;
select is((select count(*)::int from public.current_weekly_prompt()), 0, 'no prompt is served while the composer is off');
select is((select wins_composer_v2 from public.public_feature_state_v4()), false, 'the public state reports the composer off');
reset role;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'record_engagement' and pg_get_functiondef(p.oid) like '%prompt_view%'), 1, 'prompt views are a known engagement event');
select is((select count(*)::int from app_private.audit_events where action_key in ('campus_wins.limits_changed') and reason_code ~ '[^a-z0-9_]'), 0, 'limit audit entries carry only codes');

select * from finish();
rollback;
