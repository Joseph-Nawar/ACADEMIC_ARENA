# Release plan (not executed)

Nothing here has been run against a hosted project. Every step marked ★ needs the owner's explicit go-ahead at the
time; one approval does not cover the next step.

## What is being released

- Branch `feature/arena-rise`, on `origin/main` `47cb18f` (nothing newer to merge as of 2026-12-14). The verified commit
  and results are in [08-verification.md](08-verification.md).
- **Before the first push:** the artwork masters come out of the branch history ([18-history-cleanup.md](18-history-cleanup.md)).
  Done: original tip `4ea9402`, rewritten `4e3c115`; hashes are mapped in 18 and the original is recoverable from a
  local Git bundle (local only, not an offsite backup).
- Six additive migrations, in order. None edits an earlier one; there is no down-migration. The review corrections added
  none.

| Migration | Adds |
|---|---|
| `202612130001_rise_foundation` | tables (forced RLS, no API-role grants), five switches and their dependencies, approvals, permissions |
| `202612130002_rise_engine` | progression, ledger, reconciliation and reward functions |
| `202612130003_rise_staff_api` | staff functions: seasons, imports, previews, finalising, overview |
| `202612130004_rise_student_api` | student projection, equip, reveal acknowledgement |
| `202612140001_rise_student_journey` | tier thresholds and the change note |
| `202612140002_rise_retention` | owner-only preview purge and retention report |

## Merging

Use a **regular merge commit** (the repository allows it); do not squash or rebase-merge. That keeps the 37 individual
commits and their authorship, which GitHub then counts on the owner's profile after the merge. Merge only on the owner's
explicit go-ahead.

## Artwork approval (before a real season)

Approval is for exact files: a revision hash per reward, recorded in `rise/art/approvals.json` and named in the database
reference. `node scripts/rise-release-check.mjs --require-all --database <export>` must pass immediately before a real
season opens ([17-approvals.md](17-approvals.md)). Nothing is approved.

## Switches

All five are off after migrating. Turn on in this order, off in reverse.

| Order on | Switch | Needs | Turning it off |
|---|---|---|---|
| 1 | `rise_import` | | closes the staff surface; data kept |
| 2 | `rise_progression` | | imports are stored and queued, nothing recalculated |
| 3 | `rise_rewards` | progression | no new grants; owned items stay; corrections still revoke |
| 4 | `rise_student_view` | | students see the app as before; nothing deleted |
| 5 | `rise_notifications` | rewards, student view | no reveals; ownership unaffected |

## Draft pull request (★ push and open)

> **Arena: Rise, Season 01 "Ascent" (behind five switches, all off)**
>
> Private, participation-based season progression: staff CSV imports with preview and audit, a Postgres progression
> engine, My Arena / Arena Pass / The Collection / Season gear / reveals, and the Ascent artwork.
>
> **Database.** Additive migrations `202612130001`–`004` and `202612140001`–`002`. Forced RLS, no API-role table
> access. All five switches are off. Real seasons cannot open without recorded policy and artwork approval.
>
> **Privacy.** No grades, scores or attendance counts reach a student's browser. Season cosmetics are private.
>
> **Artwork.** Owner-supplied (generated with ChatGPT), accepted for fictional-data testing, **not** approved for
> production. Only the optimised WebP files are in the repository. The original PNG masters are kept in an external
> archive whose hashes are in `rise/art/intake-manifest.json`; builds and CI do not need them.
>
> **CI.** The live-suite job now installs WebKit as well as Chromium.
>
> **Evidence.** `docs/rise/08-verification.md`. **Release steps.** `docs/rise/16-release-plan.md`.
>
> **Not verified.** Real phones, screen readers, hosted platforms.
>
> 🤖 Generated with [Claude Code](https://claude.com/claude-code)

## CI acceptance (Linux)

All jobs in `.github/workflows/ci.yml` green on the pull request: local Supabase + live suite, build / security /
baseline tests, mutation tests, WebKit smoke. In particular:

- The live suite runs the Rise student and Staff Desk journeys in **Linux WebKit**, which has never run them. Treat a
  first failure as a finding, not as flakiness.
- The unit tests must report exactly one skip, "master files … UNAVAILABLE". Any other skip or a master-file failure is
  a problem.
- `test:rise:roster`, `test:rise:browser`, `rise-perf.mjs` and the drills are local only.
- No security test may be weakened to pass.

## Staging (fictional data only)

1. ★ Backup first: `node scripts/backup-preflight.mjs <staging-ref>`, then
   `scripts/db-backup.sh export linked <absolute path outside the repository>.aabk`
   ([runbook](../operations/backup-restore.md)). Record row counts for comparison.
2. ★ Migrate: `node scripts/hosted-sql.mjs <staging-ref> migrate --dry-run` must list exactly the six files above;
   then run without `--dry-run`. Check that all five switches read `false`.
3. ★ Deploy the build to the staging Pages project only.
4. Smoke test with switches off: public page, sign-in, Character Studio, leaderboards, Campus Wins unchanged; no
   My Arena entry; `/api/me/rise` answers `{"state":"unavailable"}` for a student and 401 anonymously.
5. ★ Switch on 1, then 2, 3, 4, 5, checking after each with fictional accounts.
6. ★ Opening a fictional season needs `runtime_controls.allow_fictional_account_lifecycle = true` **at the moment of
   opening**. It is off on hosted projects. Set it, open the season, and set it back to `false` immediately; the open
   season is unaffected. Hosted account-lifecycle routes stay refused regardless, because `ENVIRONMENT=production`.
   Never do this on production, and never record a placeholder approval instead.
7. Acceptance with fictional students: roster; an import preview (and one with more than 200 rows: the figures must
   say they are a sample); unmatched rows; finalise; XP and tiers; a reveal once only; equip and reload; a locked
   reward stays preview-only; a correction withdraws what depended on it; close; archive; a second season.
   Also: the banner and title sit below the character (try both wheelchair characters); the XP bar names its tier; a
   second season shows carried momentum; an archived season's Pass links to The Collection.
8. Check on a real iPhone (Safari), a real Android phone and with a screen reader (below).
9. ★ Switch everything off in reverse order. Verify the app is as before and the season data is kept.

## Manual checks still outstanding

No physical phone or screen reader was available. With staging (or the local preview through a trusted HTTPS
certificate):

- **iPhone Safari and Android Chrome:** sign in as a fictional student. Scroll My Arena; open Arena Pass, swipe the
  circuit, use each overview button and "Jump to my position"; open a locked and an owned checkpoint; equip from
  Season gear; reload. Watch for blank zones, jank, clipped buttons in the reveal, and text too small to read.
- **VoiceOver (iOS or macOS) and TalkBack or NVDA:** move by headings through My Arena; reach every checkpoint by
  swiping; each must announce tier, reward and state; open and close a dialog and confirm focus returns; a reveal
  must announce its title and be dismissible.
- **Reduced motion** on the device: no drifting accent, seal or light sweep.
- **Small phone** (375 × 667 or less): every reveal and inspection button is reachable.

## Free-tier checks (after staging acceptance)

- Database size before and after a full-size fictional season (limit 500 MB); compare with the estimate in
  [07-batch2-architecture.md](07-batch2-architecture.md).
- Pages Functions requests: Rise adds two per signed-in student page load (`/api/me/rise`, `/journey`), plus actions.
- Static artwork is served by Pages at no request cost, cached for a year. Supabase egress is unchanged by artwork.
- No new service, scheduler, plan or paid feature.

## Production

Prerequisites, all of them: every item in [17-approvals.md](17-approvals.md) signed; staging acceptance passed; the
device checks done; the owner's explicit go-ahead.

1. ★ Encrypted backup of production, verified restorable.
2. ★ Migration dry run, then migrate. Confirm all switches are off and the lifecycle gate is `false`.
3. ★ Merge and deploy. Smoke test: nothing about the app has changed.
4. ★ Record the policy and artwork approvals.
5. ★ Switches on in order, with a real season, watching the Staff Desk counts.

## Emergency rollback

| Problem | Action |
|---|---|
| Anything student-facing | `rise_student_view` off (immediate; app as before) |
| Wrong rewards | `rise_rewards` off; correct the data; recalculate |
| Everything | switches off in reverse order |
| Bad deployment | Cloudflare → previous production deployment → Rollback. Migrations stay; the older app ignores them |
| Data damage | restore the encrypted backup into a freshly migrated project ([runbook](../operations/backup-restore.md)); switches come back off |

Rollback never deletes records, XP, rewards or equip choices.
