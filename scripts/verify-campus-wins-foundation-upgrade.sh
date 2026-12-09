#!/usr/bin/env bash
# Upgrade-path check for the Campus Wins foundation migration (1A-1), local only.
# Run against a local stack that is migrated up to (not including) the foundation
# migration. Seeds fictional Campus Wins rows, applies the migration, and checks
# that counts and the public feed are identical and every row is a student post.
# Usage: scripts/verify-campus-wins-foundation-upgrade.sh <local-db-url>
set -euo pipefail
url="${1:?usage: $0 <local-db-url>}"
case "$url" in *127.0.0.1*|*localhost*) ;; *) echo "Refusing a non-local database." >&2; exit 2 ;; esac
root="$(cd "$(dirname "$0")/.." && pwd)"
migration="$(ls "$root"/supabase/migrations/*_campus_wins_foundation.sql)"
q() { psql "$url" -v ON_ERROR_STOP=1 -At -q "$@"; }

if [[ "$(q -c "select count(*) from information_schema.columns where table_schema='app_private' and table_name='campus_wins_submissions' and column_name='source_kind'")" != 0 ]]; then
  echo "The foundation migration is already applied; reset to the previous migration first." >&2; exit 2
fi

q <<'SQL'
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000e' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fictional-up' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 6) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, ('10000000-0000-4000-8000-0000000000e' || n)::uuid, 'active', false, 'Fictional Upgrade ' || n
from generate_series(1, 6) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000e' || n)::uuid, 'student' from generate_series(1, 6) as n;
-- pending, approved (x2, with reactions), hidden, rejected, removed
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, created_at, public_author_name, approved_avatar_key, approved_avatar_family, moderated_at)
values
 ('30000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-0000000000e1', 'top3',     'pending',  now() - interval '1 day', null, null, null, null),
 ('30000000-0000-4000-8000-0000000000e2', '20000000-0000-4000-8000-0000000000e2', 'workshop', 'approved', now() - interval '20 days', 'Fictional Upgrade 2', 'amara', 'cartoon3d', now() - interval '19 days'),
 ('30000000-0000-4000-8000-0000000000e3', '20000000-0000-4000-8000-0000000000e3', 'project',  'approved', now() - interval '15 days', 'Fictional Upgrade 3', 'omar', 'ink', now() - interval '14 days'),
 ('30000000-0000-4000-8000-0000000000e4', '20000000-0000-4000-8000-0000000000e4', 'helped',   'hidden',   now() - interval '12 days', 'Fictional Upgrade 4', 'zein', 'cartoon3d', now() - interval '11 days'),
 ('30000000-0000-4000-8000-0000000000e5', '20000000-0000-4000-8000-0000000000e5', 'top3',     'rejected', now() - interval '10 days', null, null, null, now() - interval '9 days'),
 ('30000000-0000-4000-8000-0000000000e6', '20000000-0000-4000-8000-0000000000e6', 'helped',   'removed',  now() - interval '9 days', 'Fictional Upgrade 6', 'mariam', 'cartoon3d', now() - interval '8 days');
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
values ('30000000-0000-4000-8000-0000000000e2', 'workshop', 'Fictional Upgrade 2', 'amara', 'cartoon3d', now() - interval '19 days'),
       ('30000000-0000-4000-8000-0000000000e3', 'project',  'Fictional Upgrade 3', 'omar', 'ink', now() - interval '14 days');
insert into app_private.campus_wins_reactions (post_id, owner_account_id, reaction_key) values
 ('30000000-0000-4000-8000-0000000000e2', '20000000-0000-4000-8000-0000000000e3', 'heart'),
 ('30000000-0000-4000-8000-0000000000e2', '20000000-0000-4000-8000-0000000000e4', 'fire'),
 ('30000000-0000-4000-8000-0000000000e3', '20000000-0000-4000-8000-0000000000e2', 'clap');
SQL

snapshot() {
  q -c "select status, count(*) from app_private.campus_wins_submissions where id::text like '30000000-0000-4000-8000-0000000000e%' group by 1 order by 1"
  q -c "select md5(coalesce(json_agg(f order by f.post_id)::text, '')) from public.public_campus_wins_v2(array['top3','workshop','project','helped']) f"
  q -c "select count(*) from public.campus_wins_public"
  q -c "select post_id, heart_count, clap_count, fire_count from public.campus_wins_public order by post_id"
}
snapshot >"${TMPDIR:-/tmp}/aa-upgrade-before.txt"
psql "$url" -v ON_ERROR_STOP=1 -q --single-transaction -f "$migration"
snapshot >"${TMPDIR:-/tmp}/aa-upgrade-after.txt"
diff "${TMPDIR:-/tmp}/aa-upgrade-before.txt" "${TMPDIR:-/tmp}/aa-upgrade-after.txt" && echo "OK counts, feed hash and reaction counters identical"

[[ "$(q -c "select count(*) from app_private.campus_wins_submissions where source_kind <> 'student'")" == 0 ]] && echo "OK every row is a student post"
[[ "$(q -c "select count(*) from app_private.feature_flags where enabled")" == 0 ]] && echo "OK every flag is off"

# Reactions still work through the real function (local fictional switches, rolled back).
q <<'SQL'
begin;
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = false;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-0000000000e5","role":"authenticated","aal":"aal1"}', true);
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000e5', true);
select public.set_campus_win_reaction('30000000-0000-4000-8000-0000000000e2', 'clap');
reset role;
do $do$ begin
  if (select clap_count from public.campus_wins_public where post_id = '30000000-0000-4000-8000-0000000000e2') is distinct from 1 then
    raise exception 'reaction counter not updated';
  end if;
end $do$;
rollback;
SQL
echo "OK reactions still work after the migration"
# Cleanup of the fictional rows.
q -c "delete from app_private.accounts where id::text like '20000000-0000-4000-8000-0000000000e%'; delete from auth.users where id::text like '10000000-0000-4000-8000-0000000000e%'"
echo "Upgrade-path check passed."
