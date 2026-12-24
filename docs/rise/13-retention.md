# Retention, archival and dependency advisories

## What is held, and for how long (proposed, not approved)

| Data | Where | Proposed retention | Today |
|---|---|---|---|
| Import previews (abandoned or not) | `rise_import_previews` | 30 minutes | Expire after 30 min; removed at the next preview by anyone, or by the owner purge below |
| Participation records, correction history, sessions, enrolments | `rise_records`, `rise_record_history`, … | One academic year after the season closes, then delete | **Kept indefinitely** |
| Import batch log | `rise_import_batches` | As long as the audit log | Kept |
| XP ledger, season results, achievements | ledger and progress tables | Life of the account | Kept |
| Owned rewards, loadout, reveal receipts | entitlement tables | Life of the account | Kept |
| Change note | `rise_student_marks` | Life of the account | One row per student per season; no visit times |

Deleting an account removes its Rise rows (foreign keys cascade). Archiving a
season hides it from the staff workflow and keeps results and ownership.

## Owner controls (database owner only; no API or browser path)

```sql
select app_private.operator_purge_expired_rise_previews();  -- safe on a schedule
select * from app_private.operator_rise_retention_report(); -- counts only, read-only
```

There is deliberately **no** pruning of canonical participation, ledger or
entitlement data. Before one is written the university must approve a retention
period, and a restore of a pre-deletion backup must have been rehearsed.
Note that deleting participation records while keeping the ledger means a
season could no longer be recalculated.

## Dependency advisories (checked 2026-12-13)

`npm audit` reported three high findings, all one issue: `ws` 8.21.0
([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr),
memory-exhaustion denial of service) pulled in by `miniflare`, pulled in by
`wrangler` 4.162.0.

- **Relevance:** `wrangler` is a development dependency. It runs the local
  preview and tests on loopback; nothing from `ws` ships to the browser or to
  Cloudflare. Exploiting it needs a connection to the local dev server.
- **Remediation:** `wrangler` pinned at 4.171.0 (`miniflare`
  5.20261201.0-beta, `ws` 8.23.1), the oldest release that resolves it.
- **Result:** `npm audit` reports 0 vulnerabilities. Nothing is left open.
