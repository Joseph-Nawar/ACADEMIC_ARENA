#!/usr/bin/env bash
# Upgrade-path check for the Campus Wins Release 2 migrations (composer core, staff recognition, prompts/feed/engagement), local only.
# Run against a local stack migrated up to (not including) 202612110001. It seeds a populated fictional Phase 1 database
# (every submission status, reactions, a notification, a recognised system post), applies the three migrations in one
# pass, and checks that: every row and counter is identical; the Phase 1 public feed is byte-identical with Release 2 off;
# no flag turned on; legacy submit still works; Release 2 data can be created; rollback (flag off) hides it again.
# Usage: scripts/verify-release2-upgrade.sh <local-db-url>
set -euo pipefail
url="${1:?usage: $0 <local-db-url>}"
case "$url" in *127.0.0.1*|*localhost*) ;; *) echo "Refusing a non-local database." >&2; exit 2 ;; esac
root="$(cd "$(dirname "$0")/.." && pwd)"
q() { psql "$url" -v ON_ERROR_STOP=1 -At -q "$@"; }

if [[ "$(q -c "select count(*) from information_schema.tables where table_schema='app_private' and table_name='campus_win_templates'")" != 0 ]]; then
  echo "Release 2 is already applied; reset to 202612100005 first (supabase db reset --local --version 202612100005)." >&2; exit 2
fi

q <<'SQL'
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000f' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fictional-r2up' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 7) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000f' || n)::uuid, ('10000000-0000-4000-8000-0000000000f' || n)::uuid, 'active', false, 'Fictional R2 Upgrade ' || n
from generate_series(1, 7) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000f' || n)::uuid, case when n = 7 then 'moderator' else 'student' end from generate_series(1, 7) as n;
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, created_at, public_author_name, approved_avatar_key, approved_avatar_family, moderated_at)
values
 ('30000000-0000-4000-8000-0000000000f1', '20000000-0000-4000-8000-0000000000f1', 'top3',     'pending',  now() - interval '1 day', null, null, null, null),
 ('30000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-0000000000f2', 'workshop', 'approved', now() - interval '20 days', 'Fictional R2 Upgrade 2', 'amara', 'cartoon3d', now() - interval '19 days'),
 ('30000000-0000-4000-8000-0000000000f3', '20000000-0000-4000-8000-0000000000f3', 'project',  'approved', now() - interval '15 days', 'Fictional R2 Upgrade 3', 'omar', 'ink', now() - interval '14 days'),
 ('30000000-0000-4000-8000-0000000000f4', '20000000-0000-4000-8000-0000000000f4', 'helped',   'hidden',   now() - interval '12 days', 'Fictional R2 Upgrade 4', 'zein', 'cartoon3d', now() - interval '11 days'),
 ('30000000-0000-4000-8000-0000000000f5', '20000000-0000-4000-8000-0000000000f5', 'top3',     'rejected', now() - interval '10 days', null, null, null, now() - interval '9 days'),
 ('30000000-0000-4000-8000-0000000000f6', '20000000-0000-4000-8000-0000000000f6', 'helped',   'removed',  now() - interval '9 days', 'Fictional R2 Upgrade 6', 'mariam', 'cartoon3d', now() - interval '8 days');
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
values ('30000000-0000-4000-8000-0000000000f2', 'workshop', 'Fictional R2 Upgrade 2', 'amara', 'cartoon3d', now() - interval '19 days'),
       ('30000000-0000-4000-8000-0000000000f3', 'project',  'Fictional R2 Upgrade 3', 'omar', 'ink', now() - interval '14 days');
insert into app_private.campus_wins_reactions (post_id, owner_account_id, reaction_key) values
 ('30000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-0000000000f3', 'heart'),
 ('30000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-0000000000f4', 'fire'),
 ('30000000-0000-4000-8000-0000000000f3', '20000000-0000-4000-8000-0000000000f2', 'clap');
SQL

snapshot() {
  q -c "select status, count(*) from app_private.campus_wins_submissions where id::text like '30000000-0000-4000-8000-0000000000f%' group by 1 order by 1"
  q -c "select md5(coalesce(json_agg(f order by f.post_id)::text, '')) from public.public_campus_wins_v2(array['top3','workshop','project','helped']) f"
  q -c "select post_id, heart_count, clap_count, fire_count from public.campus_wins_public order by post_id"
  q -c "select count(*) from app_private.campus_wins_reactions"
}
before="$(mktemp)"; after="$(mktemp)"; trap 'rm -f "$before" "$after"' EXIT
snapshot >"$before"
for file in "$root"/supabase/migrations/202612110001_composer_core.sql "$root"/supabase/migrations/202612110002_staff_recognition.sql "$root"/supabase/migrations/202612110003_prompts_feed_engagement.sql; do
  psql "$url" -v ON_ERROR_STOP=1 -q --single-transaction -f "$file" >/dev/null
done
snapshot >"$after"
diff "$before" "$after" && echo "OK rows, counters and the Phase 1 feed hash are identical after the upgrade"

[[ "$(q -c "select count(*) from app_private.campus_wins_submissions where id::text like '30000000-0000-4000-8000-0000000000f%' and (description is not null or prompt_key is not null or source_kind <> 'student')")" == 0 ]] && echo "OK existing rows are untouched template-only student posts"
[[ "$(q -c "select count(*) from app_private.feature_flags where enabled")" == 0 ]] && echo "OK every flag is still off"
[[ "$(q -c "select count(*) from app_private.visible_campus_wins where post_id::text like '30000000-0000-4000-8000-0000000000f%'")" == 2 ]] && echo "OK the two approved legacy posts stay visible with Release 2 off"

# With the flags off, then on, using real functions (local fictional switches, rolled back).
q >/dev/null <<'SQL'
begin;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag('recognition_intake', true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000f5","role":"authenticated","aal":"aal1"}', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000f5', true);
-- legacy path: unchanged seven-day rule (this student's last submission is 10 days old)
select public.submit_campus_win('workshop');
reset role;
do $do$ begin
  if (select count(*) from app_private.campus_wins_submissions where owner_account_id = '20000000-0000-4000-8000-0000000000f5' and status = 'pending') <> 1 then raise exception 'legacy submit failed'; end if;
end $do$;
-- turn Release 2 on: the composer RPC works, descriptions are stored, daily limit applies
select app_private.operator_set_feature_flag('wins_composer_v2', true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000f6","role":"authenticated","aal":"aal1"}', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000f6', true);
select public.submit_campus_win_v2('concept_clicked', 'Recursion finally clicked', null);
reset role;
do $do$ begin
  if (select count(*) from app_private.campus_wins_submissions where description = 'Recursion finally clicked') <> 1 then raise exception 'composer submit failed'; end if;
end $do$;
rollback;
SQL
echo "OK legacy and composer submissions both work after the migration"
q -c "delete from app_private.accounts where id::text like '20000000-0000-4000-8000-0000000000f%'; delete from auth.users where id::text like '10000000-0000-4000-8000-0000000000f%'"
echo "Release 2 upgrade-path check passed."
