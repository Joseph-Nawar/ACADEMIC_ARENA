-- Arena: Rise, retention controls (docs/rise/13-retention.md). Additive only.
--
-- Import previews hold participation changes and are abandoned whenever staff
-- close the page, so the owner can clear expired ones on a schedule. Nothing
-- here deletes participation records, the XP ledger or what anyone owns: that
-- needs an approved retention period and a tested recovery first.

create function app_private.operator_purge_expired_rise_previews()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from app_private.rise_import_previews where expires_at < pg_catalog.clock_timestamp();
  get diagnostics removed = row_count;
  if removed > 0 then
    insert into app_private.audit_events (action_key, reason_code) values ('rise.preview.purged', 'operator');
  end if;
  return removed;
end
$$;

-- What each season still holds, as counts only, so the owner can apply a
-- retention decision. Read-only: it changes nothing.
create function app_private.operator_rise_retention_report()
returns table (season_key text, status text, ended_days_ago integer, detailed_rows bigint, correction_rows bigint, batches bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select season.season_key, season.status,
    (extract(epoch from pg_catalog.clock_timestamp() - season.closed_at) / 86400)::integer,
    (select count(*) from app_private.rise_records as item where item.season_id = season.id),
    (select count(*) from app_private.rise_record_history as old where old.season_id = season.id),
    (select count(*) from app_private.rise_import_batches as batch where batch.season_id = season.id)
  from app_private.rise_seasons as season
  order by season.created_at
$$;

revoke all on function app_private.operator_purge_expired_rise_previews() from public, anon, authenticated, service_role;
revoke all on function app_private.operator_rise_retention_report() from public, anon, authenticated, service_role;
