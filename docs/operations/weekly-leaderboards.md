# Weekly leaderboards runbook

Each published week stays readable. The page defaults to the newest week and
builds its selector from the database. No schema change is needed for new weeks.

## How it works

- `app_private.leaderboard_entries`: the complete ranking of a week, one row per
  student account (level, rank, weight, total, original rank). **Private:** no API
  role can read it, and scores never leave the database.
- `app_private.leaderboard_weeks`: which version is live for each week.
- `published_level_rows`: the public top ten per level (names and ranks), as before.
- Characters belong to the account. Every week reads the same saved look.
- A signed-in student sees only their own level and rank for the chosen week.

## Publish a week

Run on the operator's device. Output is counts, levels and ranks only. Keep
workbooks, rosters and exports outside every repository.

```bash
node scripts/import-week.mjs check     --workbook W.xlsx --week 7 --expect 33,25,18
node scripts/import-week.mjs baseline  --target <ref> --out ~/private/before.json
node scripts/import-week.mjs reconcile --workbook W.xlsx --week 7 --expect 33,25,18 --roster R.csv --target <ref> --new-roster ~/private/new.csv
```

Students are matched by normalized email, and the university ID must agree.
Any conflict stops the run. If there are new students, provision only those
(`student-accounts.md`), then pass both rosters:

```bash
node scripts/student-accounts.mjs provision --target <ref> --roster ~/private/new.csv --email-domain <domain> --export ~/private/new.aacred
node scripts/import-week.mjs import --workbook W.xlsx --week 7 --expect 33,25,18 --year 2026-27 --roster R.csv --roster ~/private/new.csv --target <ref> --confirm-production
node scripts/import-week.mjs compare --target <ref> --baseline ~/private/before.json
```

The import is one transaction and can be repeated: the same ranking is never
stored twice. It creates an **unpublished draft**. In Staff Desk, review the
draft's names, links and board characters (defaults follow the same student's
previous row; others start neutral), then publish it.

Do not upload a ranking CSV between the import and publishing: there is one
draft at a time, and an upload replaces it (rerun the import).

## Correct or roll back

- **Correction:** import the corrected workbook with the same `--week`, then
  publish the draft. Only that week changes.
- **Roll back to an earlier week:** Publication history → *Roll back to this* on
  that week. Later weeks leave the public site; their data is kept, and
  publishing them again restores them.
- **Withdraw live rankings** hides every week until staff publish again.

## First release (Week 5 + Week 6)

Production: `jhukafyrdredfkzyzggw`. Every step needs the owner's approval.

1. Merge the reviewed PR; run `release-production.mjs verify --tree <tree>`.
2. Encrypted backup: `scripts/db-backup.sh export linked <file>` (`backup-restore.md`).
3. `import-week.mjs baseline`, then
   `release-production.mjs migrate --tree <tree> --expect 202612200001_weekly_leaderboards.sql`,
   then `compare`. The site already deployed keeps working on the new schema.
4. `release-production.mjs deploy --tree <tree>`, then `smoke`.
5. Import Week 5 (`--expect 33,27,22`) from the **ReRanked** workbook, the
   version that was published. It is attached only if all 30 public rows match.
6. Reconcile Week 6, provision the 3 new accounts, import, `compare`.
7. Review and publish Week 6 in Staff Desk. Check both weeks signed out.

**Rollback:** Week 6 only: *Roll back to this* on Week 5. Site: Cloudflare Pages
→ previous deployment → *Rollback* (it shows the newest week only). Leave the
additive migration in place. Restore the backup only for data loss, after taking
a fresh one.

`compare` reports credential or character changes that students make themselves
meanwhile, so run it right after each step.
