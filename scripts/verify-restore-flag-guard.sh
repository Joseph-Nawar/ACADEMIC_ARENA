#!/usr/bin/env bash
# Local drill for scripts/restore-guard.sql (fictional state only, nothing persists).
# Usage: scripts/verify-restore-flag-guard.sh <local-db-url>
set -euo pipefail
url="${1:?usage: $0 <local-db-url>}"
case "$url" in *127.0.0.1*|*localhost*) ;; *) echo "Refusing a non-local database." >&2; exit 2 ;; esac
guard="$(cd "$(dirname "$0")" && pwd)/restore-guard.sql"
run() { psql "$url" -v ON_ERROR_STOP=1 -q -At -c "begin" -c "$1" -f "$guard" -c "rollback" >/dev/null 2>&1; }

run "select 1" && echo "OK all flags off: the guard passes"
if run "select app_private.operator_set_feature_flag('auto_celebrations', true)"; then echo "FAIL a flag was on and the guard passed" >&2; exit 1; fi
echo "OK one flag on: the guard blocks"
if run "select app_private.operator_set_feature_flag('recognition_intake', true)"; then echo "FAIL" >&2; exit 1; fi
echo "OK a different flag on: the guard blocks"
run "alter table app_private.feature_flags rename to feature_flags_absent" && echo "OK older schema without the table: the guard passes"
[[ "$(psql "$url" -At -c "select count(*) from app_private.feature_flags where enabled")" == 0 ]] && echo "OK drill left every flag off"
echo "Restore-guard drill passed."
