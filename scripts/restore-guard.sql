-- Run against the restore TARGET before any data is applied (scripts/db-backup.sh).
-- The flag tables are excluded from exports, so a restore never changes them:
-- the target keeps whatever it has. The supported procedure restores into a
-- freshly migrated project, where every flag is off. This guard refuses to
-- restore student data into a target where any Campus Wins feature flag is on.
-- A target without the flag table (older schema) has no flags to be on.
-- Read-only: it changes nothing and prints no data.
do $guard$
declare
  enabled_count integer := 0;
begin
  if to_regclass('app_private.feature_flags') is not null then
    execute 'select count(*) from app_private.feature_flags where enabled' into enabled_count;
  end if;
  if enabled_count > 0 then
    raise exception 'restore blocked: % Campus Wins feature flag(s) are on in the target', enabled_count
      using errcode = 'P0001';
  end if;
end
$guard$;
