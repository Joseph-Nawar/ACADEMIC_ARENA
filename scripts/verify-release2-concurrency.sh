#!/usr/bin/env bash
# Real-concurrency check for Campus Wins Release 2 (local, disposable database only). Two separate database sessions race:
#  1. two submissions by one student   -> exactly one is stored (one-pending rule holds under concurrency)
#  2. two accepts of one invitation    -> exactly one public post, both callers get the same post id
#  3. two creates with one request key -> exactly one invitation
#  4. two creates, different keys, same recipient and template -> exactly one invitation (open-invitation rule)
#  5. two creates, ONE key, different recipients -> one succeeds, the other is refused (a key is one operation)
#  6. a recipient's accept racing a staff withdrawal and a new invitation -> no deadlock, consistent end state
# Usage: scripts/verify-release2-concurrency.sh <local-db-url>   (run on a freshly reset local database)
set -euo pipefail
url="${1:?usage: $0 <local-db-url>}"
case "$url" in *127.0.0.1*|*localhost*) ;; *) echo "Refusing a non-local database." >&2; exit 2 ;; esac
q() { psql "$url" -v ON_ERROR_STOP=1 -At -q "$@"; }
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

q >/dev/null <<'SQL'
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
select ('10000000-0000-4000-8000-0000000000c' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fictional-cc' || n || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
from generate_series(1, 4) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000000c' || n)::uuid, ('10000000-0000-4000-8000-0000000000c' || n)::uuid, 'active', false, 'Fictional Race ' || n from generate_series(1, 4) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000000c' || n)::uuid, case when n = 4 then 'moderator' else 'student' end from generate_series(1, 4) as n;
update app_private.student_feature_controls set student_sign_in = true;
select app_private.operator_set_feature_flag('recognition_intake', true);
select app_private.operator_set_feature_flag('wins_composer_v2', true);
select app_private.operator_set_feature_flag('staff_recognition', true);
select app_private.operator_set_feature_flag('notifications', true);
SQL

as_student() { echo "set role authenticated; select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000c$1', true), set_config('request.jwt.claims', '{\"sub\":\"10000000-0000-4000-8000-0000000000c$1\",\"role\":\"authenticated\",\"aal\":\"$2\"}', true);"; }
# Each racer holds its transaction open briefly after the call so the other must wait on the per-account lock.
race() { # name sql(user-context+statement)
  ( psql "$url" -At -q -v ON_ERROR_STOP=0 -c "begin" -c "$2" -c "select pg_sleep(0.6)" -c "commit" >"$work/$1.out" 2>"$work/$1.err" || true ) &
}
wait_all() { wait; }

# 1. two submissions by student 1
race a "$(as_student 1 aal1) select public.submit_campus_win_v2('concept_clicked', 'first', null);"
sleep 0.2
race b "$(as_student 1 aal1) select public.submit_campus_win_v2('top3', 'second', null);"
wait_all
[[ "$(q -c "select count(*) from app_private.campus_wins_submissions where owner_account_id = '20000000-0000-4000-8000-0000000000c1' and status = 'pending'")" == 1 ]] && echo "OK 1: exactly one of two concurrent submissions was stored" || { echo "FAIL (script line $LINENO)"; exit 1; }
grep -qE "already pending|daily limit" "$work/a.err" "$work/b.err" && echo "OK 1: the loser was refused with a pending/daily error" || { echo "FAIL (script line $LINENO)"; exit 1; }

# 2-4. staff recognition races (moderator = account 4)
inv="$(q -c "set role authenticated; select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000c4', true), set_config('request.jwt.claims', '{\"sub\":\"10000000-0000-4000-8000-0000000000c4\",\"role\":\"authenticated\",\"aal\":\"aal2\"}', true); select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c2', 'staff_effort', null, '50000000-0000-4000-8000-0000000000c1')" | tail -1)"
race c "$(as_student 2 aal1) select public.accept_staff_recognition('$inv');"
race d "$(as_student 2 aal1) select public.accept_staff_recognition('$inv');"
wait_all
[[ "$(q -c "select count(*) from app_private.campus_wins_submissions where owner_account_id = '20000000-0000-4000-8000-0000000000c2' and source_kind = 'staff'")" == 1 ]] && echo "OK 2: two concurrent accepts made exactly one post" || { echo "FAIL (script line $LINENO)"; exit 1; }
[[ "$(cat "$work/c.out" "$work/d.out" | grep -E '^[0-9a-f-]{36}$' | sort -u | wc -l | tr -d ' ')" == 1 ]] && echo "OK 2: both callers received the same post id" || { echo "FAIL (script line $LINENO)"; exit 1; }

race e "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c3', 'staff_project', null, '50000000-0000-4000-8000-0000000000c2');"
race f "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c3', 'staff_project', null, '50000000-0000-4000-8000-0000000000c2');"
wait_all
[[ "$(q -c "select count(*) from app_private.staff_recognitions where recipient_account_id = '20000000-0000-4000-8000-0000000000c3' and template_key = 'staff_project'")" == 1 ]] && echo "OK 3: a retried request key created one invitation" || { echo "FAIL (script line $LINENO)"; exit 1; }

race g "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c3', 'staff_teamwork', null, '50000000-0000-4000-8000-0000000000c3');"
race h "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c3', 'staff_teamwork', null, '50000000-0000-4000-8000-0000000000c4');"
wait_all
[[ "$(q -c "select count(*) from app_private.staff_recognitions where recipient_account_id = '20000000-0000-4000-8000-0000000000c3' and template_key = 'staff_teamwork'")" == 1 ]] && echo "OK 4: two staff members inviting for one template made one invitation" || { echo "FAIL (script line $LINENO)"; exit 1; }
grep -q "already sent" "$work/g.err" "$work/h.err" && echo "OK 4: the second was told it was already sent" || { echo "FAIL (script line $LINENO)"; exit 1; }

# 5. one request key used for two different recipients at once (different recipient locks, so the unique key arbitrates)
race i "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c1', 'staff_helping', null, '50000000-0000-4000-8000-0000000000c5');"
race j "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c2', 'staff_helping', null, '50000000-0000-4000-8000-0000000000c5');"
wait_all
[[ "$(q -c "select count(*) from app_private.staff_recognitions where request_key = '50000000-0000-4000-8000-0000000000c5'")" == 1 ]] && echo "OK 5: one request key produced exactly one invitation" || { echo "FAIL (script line $LINENO)"; exit 1; }
[[ "$(cat "$work/i.out" "$work/j.out" | grep -cE '^[0-9a-f-]{36}$')" == 1 ]] && echo "OK 5: only one caller was told it succeeded" || { echo "FAIL (script line $LINENO)"; exit 1; }
grep -q "request key already used" "$work/i.err" "$work/j.err" && echo "OK 5: the other was refused (the conflicting request cannot pass as the same operation)" || { echo "FAIL (script line $LINENO)"; exit 1; }
[[ "$(q -c "select count(*) from app_private.notifications where kind = 'recognition.invited' and subject_recognition_id in (select id from app_private.staff_recognitions where request_key = '50000000-0000-4000-8000-0000000000c5')")" == 1 ]] && echo "OK 5: one notification" || { echo "FAIL (script line $LINENO)"; exit 1; }

# 6. accept vs staff withdrawal vs another staff invitation, repeated
for round in 1 2 3; do
  target="$(q -c "set role authenticated; select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-0000000000c4', true), set_config('request.jwt.claims', '{\"sub\":\"10000000-0000-4000-8000-0000000000c4\",\"role\":\"authenticated\",\"aal\":\"aal2\"}', true); select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c1', (array['staff_effort','staff_improvement','staff_initiative'])[$round], null, gen_random_uuid());" | tail -1)"
  race k "$(as_student 1 aal1) select public.accept_staff_recognition('$target');"
  race l "$(as_student 4 aal2) select public.withdraw_staff_recognition('$target');"
  race m "$(as_student 4 aal2) select id from public.create_staff_recognition('20000000-0000-4000-8000-0000000000c3', (array['staff_competition','staff_engagement','staff_improvement'])[$round], null, gen_random_uuid());"
  wait_all
  if grep -qi "deadlock" "$work"/k.err "$work"/l.err "$work"/m.err; then echo "FAIL 6: a deadlock was reported"; exit 1; fi
  [[ "$(q -c "select state from app_private.staff_recognitions where id = '$target'")" =~ ^(withdrawn|accepted)$ ]] || { echo "FAIL 6: unexpected final state"; exit 1; }
  # A withdrawal that lost the race leaves a published post; one that won leaves none. Never a public post without an accepted record.
  [[ "$(q -c "select count(*) from public.campus_wins_public p join app_private.campus_wins_submissions s on s.id = p.post_id where s.source_kind = 'staff' and s.status <> 'approved'")" == 0 ]] || { echo "FAIL 6: a public row for a withdrawn post"; exit 1; }
done
echo "OK 6: three rounds of accept / withdraw / create raced without deadlock or inconsistent state"

q -c "delete from app_private.staff_recognitions; delete from app_private.campus_wins_submissions where owner_account_id::text like '20000000-0000-4000-8000-0000000000c%'" >/dev/null 2>&1 || true
echo "Release 2 concurrency check passed (the disposable database may be reset now)."
