# Arena: Rise — hosted staging acceptance (executed 2026-12-17; results in section 7)

Staging only. Sections 1 to 6 are the plan as prepared on 2026-12-15; section 7 records what was done on 2026-12-17.
Fictional data only; production was never used. Release plan: [16-release-plan.md](../rise/16-release-plan.md).

## 1. State found (read-only, 2026-12-15)

| Item | Staging (target) | Production (never touched) |
|---|---|---|
| Supabase project | `academic-arena-staging`, `cynfnxlbmthjxgivllkg`, eu-central-1, Postgres 17.12, Free | `academic-arena-prod`, `jhukafyrdredfkzyzggw` |
| Pages project | `academic-arena-staging` (direct upload; latest deployment is branch preview `pr30-46d74ca`) | `academic-arena` |
| Migrations applied | all 27 through `202612110003`; none of the six Rise files | not inspected |
| Pending (dry run) | exactly `202612130001`–`004`, `202612140001`–`002` | |
| Feature switches | all 11 Campus Wins flags off; the five Rise switches do not exist until `202612130001` | |
| Accounts | 31 (30 fictional `.test`, one owner administrator): 3 active, 28 suspended | |
| Lifecycle gate | `allow_fictional_account_lifecycle` is off | |
| Size | 18 MB of the 500 MB Free limit; 53 tables, 3,797 rows | |
| Pages preview secrets | the six required settings are present | |

PR #31: open, ready for review, mergeable, head `dc51077`, `main` unchanged at `47cb18f`, no unrelated production files
in the diff (application, Rise, migrations, tests, docs). CI on that head: the pull-request run passed all four jobs; the
**push run's** live-suite job was stopped by its own 1200 s budget (the passing run took 1023 s). See "Open finding".

## 2. Backup (done)

`scripts/db-backup.sh export linked` against staging, encrypted (scrypt + AES-256-GCM), stored outside the repository in the
owner's backup folder as `staging-2026-12-15-pre-rise.aabk` (+ `.sha256`, verified). The passphrase is in the macOS Keychain
(service `academic-arena-staging-backup-2026-12-15`), not in any file. It sits on the same internal disk as everything
else, so it does **not** protect against loss of that disk. Copy both files and the passphrase elsewhere when you can.

Restore proof: restored into a scratch local stack migrated to `202612110003`, table-by-table counts compared with the hosted
counts taken just before. Identical except the tables the export deliberately omits (live sessions: 254 rows, sign-in
diagnostics: 169 rows) and one extra audit row from the restore itself. Then the six Rise migrations were applied to that
copy: all applied, 31 accounts kept, five Rise switches present and off, 0 seasons. The scratch stack is stopped and
removed. The repository's link to staging was removed again.

## 3. Differences from the committed release plan

1. **Deployment target.** The plan says "deploy to the staging Pages project". Use a **branch preview** of that project
   (`pr31-<sha7>`), as for the last two releases, so the staging production-environment deployment stays as it is. The
   preview environment already has its secrets.
2. **Accounts.** 28 of 30 fictional accounts are suspended, and hosted lifecycle routes are refused
   (`ENVIRONMENT=production`). Fixtures for the run are reactivated, or created, by the owner-operated procedure in the
   identity runbook, and suspended again at the end, as in the Release 2 acceptance. Decide beforehand which: a roster of
   at least 8 fictional students (including both wheelchair-using characters), one staff account with TOTP, one administrator.
3. **No scripted Rise acceptance exists.** The earlier ones were scripts (`v2-staging-acceptance.mjs`); this run is manual
   plus the existing browser and drill tooling against the preview URL. Writing a script is optional follow-up work.
4. **Lifecycle gate** must be turned on only for the moment a season opens (plan step 6), then off.
5. **Capacity.** Plan item "database size" is already baselined here: 18 MB before.

## 4. Procedure (fictional only)

0. ★ Confirm the backup still matches staging (counts unchanged since 2026-12-15), or take another.
1. ★ `node scripts/hosted-sql.mjs cynfnxlbmthjxgivllkg migrate --dry-run` lists exactly the six files; then apply.
   Check: five Rise switches read `false`; the 11 existing flags unchanged; account count 31.
2. ★ `npm run build:production`; `npx wrangler pages deploy dist --project-name academic-arena-staging --branch pr31-<sha7>`.
3. **Feature-off regression** on the preview URL: public page, sign-in, Character Studio, leaderboards, Campus Wins as
   before; no My Arena entry; `/api/me/rise` returns `{"state":"unavailable"}` for a student and 401 anonymously.
4. ★ Switches on one at a time, in this order, checking after each: `rise_import`, `rise_progression`, `rise_rewards`,
   `rise_student_view`, `rise_notifications`. A switch whose prerequisite is off reads as off.
5. ★ Gate on → open a fictional season → gate off. Verify the season stays open.
6. Staff: upload `calendar`, `schedule`, `enrolment`, then activities from `rise/fixtures/examples/`; preview; check
   unmatched rows are reported; commit; finalise.
7. Large cohort: import a 230-student roster (generator in the local live suite / `scripts/rise-workload.mjs`); figures
   over 200 rows must say they are a sample.
8. Student checks with fictional accounts: XP and tier, the bar naming its tier, a reveal once only, equip and reload,
   locked rewards preview-only, banner and title below the character (both wheelchair characters), Season gear,
   The Collection ownership matches the ledger, no grades or attendance anywhere.
9. Correction: submit a correction with a reason; confirm dependent rewards are withdrawn; run reconciliation and confirm
   counts.
10. Close the season, archive it; the Pass shows the archived message and links to The Collection. Open a second
    season; momentum shows the carried-over weeks.
11. Real devices: iPhone Safari, Android Chrome, VoiceOver and TalkBack/NVDA, reduced motion, a 375 × 667 phone
    (checklist in the release plan).
12. ★ Rollback rehearsal: switches off in reverse order; app as before; season data kept. Then record counts, size, and
    suspend the fixtures again. Record results in this file.

## 5. Student demonstration (what to say and do)

Sign in as a fictional student → **My Arena** shows the season, XP, the current tier and its bar ("0 of 80 XP in this
tier" means you just reached the tier). The wheelchair-using characters are Zein and Zahra: open Season gear, equip the
banner and title; they appear on a band **below** the picture. **Arena Pass** is the circuit of ten rewards; tap one to
inspect it. **The Collection** holds everything earned. New rewards reveal once; "Equip it" puts one on your character.
Everything here is private to you and uses invented names; no grades or attendance are shown.

## 6. Open finding and next authorization

- **CI headroom (fixed):** the live suite took about 1,000 s against a 1,200 s budget on the GitHub runner, and the push
  run on `dc51077` timed out while the pull-request run passed. The budget is now 28 min (job limit 35 min); no test
  was changed or skipped.
- **Next authorization needed:** ★ step 1 onward (apply the six migrations to staging), then ★ the preview deployment, then
  the switches, each separately. Merging stays a separate owner decision (regular merge commit).

## 7. Results (2026-12-17, authorized by the owner)

**Outcome: accepted on staging, with manual device checks outstanding.** Everything was turned off again afterwards.

| | |
|---|---|
| Deployed commit | `b4f673e`, branch preview `pr31-b4f673e` of `academic-arena-staging`; the staging production-environment and earlier previews untouched |
| Preview | `https://pr31-b4f673e.academic-arena-staging.pages.dev` |
| Backup | the 2026-12-15 export was still current: checksum OK and all 53 table counts identical to the hosted database. Local, same-disk only |
| Migrations | dry run listed exactly the six; applied. 53 → 77 tables, no existing record changed (only the flag, dependency and permission seed rows added), 24 Rise tables with forced RLS and no API-role access, 14 public functions with no anonymous or service-role execute |
| Size | 18.7 MB → 21.4 MB of 500 MB (part of it is dead space from the rolled-back cohort probe) |

**Acceptance.** Run in three segments (a wrong expectation in the test script, then the app's own sign-in limiter on
repeated staff MFA runs, which was waited out and never reset): 76, 66 and 15 checks passed. Covered: switches one at a
time (including "rewards without progression reads as off"), lifecycle control on only to open each season, publisher,
student and anonymous refusals, CSRF, unmatched and invalid rows, XP and tiers, reveals once only, all five zones,
locked preview, equip and reload, correction with withdrawal and an independent frame kept, idempotent re-import,
completion and the full set on both wheelchair characters (Zein, Zahra), close and archive, carried momentum,
a by-session season (schedule and enrolment), switch-off, and the visitor page asking nothing about Rise. Chromium and
WebKit, 320 to 1440 px; Axe (WCAG 2.1 A/AA) found no violations.

**230 students.** One transaction on the hosted database, rolled back by raising its own report, so no accounts or rows
remain: preview 0.7 s (sample 200 of 230 disclosed in the response), commit 0.3 s, two processing batches 0.34 s, all
230 with XP, repeat import `no_change`, Rise storage +0.96 MB. This exercised the database functions, not HTTP or the
sample wording in the UI (covered locally and in CI). Over HTTP a 230-row file was validated in 0.67 s without commit.

**Timings.** Staff calls median 0.3 to 0.5 s (max 1.0 s), `/api/me/rise` about 0.24 s. Signed-in cold load to My Arena:
2.2 s, or 5.8 s at 1.6 Mbps / 150 ms; Rise artwork 307 KB. 40 of 40 cold loads showed My Arena.

**Findings.**

1. **Staging allows public sign-up** (`disable_signup` is false, e-mail confirmation required; 0 Auth users without an app
   account). The identity runbook says it stays disabled. Not caused by Rise and not changed here. Turn it off, and check
   the same setting on production before any release.
2. **Layout shift 0.106 at sign-in** on a phone (budget 0.1). The same with every Rise switch off (0.105): the leaderboard's
   Campus Wins strip and account buttons move as the session resolves. My Arena itself: 0. A visitor: 0.003.
3. **One unreproduced miss:** in one cold load the My Arena button did not appear within 30 s. 40 further loads and all
   other runs were fine. Cause not established.
4. One never-opened draft season (`…-load`) remains on staging; drafts cannot be archived and nothing was deleted.

**Left as:** all 16 switches off, lifecycle control off, student switches and roles as before, the 10 fixtures used are
suspended and banned with no MFA factor or session, no approval recorded, 3 active accounts as before. Fictional Rise
records (archived seasons, ledger, rewards, audit) are kept. Production: no database access, no deployment.

**Still manual:** real iPhone and Android, VoiceOver and TalkBack/NVDA, reduced motion on a device. To open staging for
this: `node manual.mjs on`, then `node manual.mjs off` the same day (tools kept outside the repository, with the backups).
