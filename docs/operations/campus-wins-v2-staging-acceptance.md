# Campus Wins V2 Phase 1 — hosted staging acceptance procedure

**Status: executed once on 2026-12-09 against staging only** (record below). Applying a hosted migration, switching a hosted flag or deploying
needs the owner's explicit authorization (gates G2–G5 in `docs/campus-wins-v2/08-migration-activation-rollback.md` stay mandatory); the
2026-12-09 run was authorized for synthetic staging acceptance only. **No real student record, e-mail or grade is used at any step**; every
account is a fictional `.test` fixture reactivated for the run and suspended + banned again at the end.

**Exact-head deployment without merging.** The PR head is deployed to a *branch preview* of the staging Pages project, so the staging
production-environment deployment (the one other staging work uses) is untouched:

```bash
AA_PAGES_ENV=preview scripts/configure-pages-secrets.sh academic-arena-staging <staging-ref>   # once; preview env of STAGING only
npm run build:production && npx wrangler pages deploy dist --project-name academic-arena-staging \
  --branch pr<N>-<sha7> --commit-hash <full sha> --commit-dirty=false
AA_STAGING_SITE=https://pr<N>-<sha7>.academic-arena-staging.pages.dev node scripts/v2-staging-acceptance.mjs
```

`scripts/v2-staging-acceptance.mjs` automates §3–§12 below (it refuses a non-staging ref, any non-`.test` student, a database with a flag
already on or a live publication; it never enables `engagement_metrics`, injects no failure, and restores everything in a `finally`).
The login limiter is per client IP (15 attempts / ~15 min): repeated runs clear the fictional buckets with
`delete from app_private.login_rate_limit_buckets` on staging.

### Record, 2026-12-09

| Item | Result |
|---|---|
| Target | staging `cynfnxlbmthjxgivllkg` (eu-central-1), Pages project `academic-arena-staging`; production `jhukafyrdredfkzyzggw` never used |
| Baseline | 18 migrations (through `202611280001`) identical to the repo; 31 accounts: 30 `.test` fictional + the owner's admin (no real student); all 11 flags off; 0 live publications |
| Backup | encrypted export taken first, restored into a local stack with identical counts, then the five migrations rehearsed on that copy (flags stay off, no achievements/notifications) |
| Migrations applied | `202612090001`…`202612100004`, then `202612100005` (see below) |
| Deployment | preview `pr29-f29dce9`, commit `f29dce9` (static + Functions identical to the PR head, which differs only in migrations, tests, scripts and docs) |
| Result | 15 checks passed in one uninterrupted run (flags off compatibility; activation order; reward cycle; invitations; one-time pop-up across 6 tabs; consent, withdrawal, restoration; reactions and isolation; correction and revocation; moderation; manual post; flag rollback; existing features; health; scheduled pg_cron run; desktop + mobile) |
| Defect found and fixed | `create_level_leaderboard_draft` pruned published snapshots beyond the newest 20 but `reward_period_snapshots` restricts deleting a snapshot used by a reward period, so every new draft failed (503) once the oldest published snapshot had a reward link. Pre-existing (Release B); would hit production at the 21st weekly publication. Fixed by `202612100005` (referenced snapshots are never pruned). |
| After the run | all flags off (same as before), student switches as before, 6 fixtures suspended + banned with MFA factors deleted and sessions revoked, 0 live publications, 0 public posts, 0 notices; 29 fictional achievements remain (append-only history); the forward-only cutoff stays set |

## 0. Verify the target is staging (stop if any check fails)

```bash
npx supabase projects list                 # the linked ref must be the STAGING ref, never the production one
node scripts/backup-preflight.mjs <staging-ref>    # prints "Ready"
node scripts/student-accounts.mjs features --target staging     # lists the flags; every Campus Wins V2 flag must read off
```

Record the staging ref, the Pages deployment URL and the git commit being deployed. The production ref must appear nowhere in the commands.

## 1. Backup (before any migration)

```bash
scripts/db-backup.sh export linked /secure/offsite/staging-$(date +%F)-pre-v2.aabk
```

The file and its passphrase stay outside the repository. Confirm one restore path works first
(`docs/operations/backup-restore.md`): restore the export into a scratch local stack with `scripts/db-backup.sh` and check the row counts.
The backup script already excludes the migration-seeded tables `recognition_config` and `recognition_status` (like the flag tables); after a
restore they are recreated by the migrations, so they must not be in the export.

## 2. Migration order (staging only)

Apply in this order, one at a time, stopping at the first error. Each is additive; none drops or rewrites production data.

1. `202612090001_campus_wins_foundation.sql` (already applied if PR #28 was deployed; verify, do not repeat)
2. `202612100001_recognition_core.sql`
3. `202612100002_recognition_visibility.sql`
4. `202612100003_notifications_and_celebration_effects.sql`
5. `202612100004_feed_v3_and_engagement.sql`

```bash
npx supabase db push --linked --dry-run     # shows exactly these files and nothing else
npx supabase db push --linked
```

Post-migration checks (all expected true, run with the owner/service connection used for the other staging checks):

- `select count(*) from app_private.feature_flags where enabled` returns **0 new flags on** (every V2 flag still off).
- `select auto_celebrate from app_private.student_recognition_settings` returns no rows; `select count(*) from app_private.achievements` is 0.
- The public site and Character Studio load exactly as before (the V1 features endpoint answers; the board, podium and a student's Character Studio still work).
- `select jobname from cron.job where jobname like 'academic-arena-%'` lists the five-minute recognition sync, notification retention and engagement retention jobs.
- No function in `app_private` is executable by `anon`, `authenticated` or `service_role` (the pgTAP suite pins this; spot check one).

## 3. Deploy the BFF and static build

Deploy the Pages build of the merged commit to the **staging** Pages project only. Verify `/api/public/features` returns
`campusWins` with every value `false`, and `/api/public/campus-wins` returns the student-only feed exactly as before.

## 4. Fixtures (fictional only)

Create five fictional students and one fictional moderator and admin with the identity runbook (`docs/operations/identity-runbook.md`),
labelled `v2-stg-1` … `v2-stg-5`, public names set through the staff endpoint (fictional names only). Give `v2-stg-1`, `v2-stg-2` a Campus Wins
character through Character Studio and tick "show on Campus Wins" for `v2-stg-1` only. Do not import any real roster.

## 5. Flag activation sequence

Each step: switch the flag, run the checks listed, and only then continue. Dependencies are enforced by the database
(a flag whose prerequisite is off reads as off). Set the forward-only celebration cutoff **before** `auto_celebrations`.

| # | Command | Verify |
|---|---|---|
| 1 | `features --target staging --set cosmetic_rewards=on` (if not already) | existing reward behaviour unchanged |
| 2 | `recognition_intake=on` | `/api/staff/recognition/health` shows enabled, no pending |
| 3 | `select app_private.operator_set_celebration_cutoff(now());` | health shows the cutoff; the call cannot be moved backwards |
| 4 | `notifications=on`, `achievement_notifications=on` | bell appears for students, empty |
| 5 | `auto_celebrations=on` | feed unchanged until someone consents |
| 6 | `celebration_popups=on`, `home_wins_preview=on` | preview strip appears only when there are posts |
| 7 | `engagement_metrics=on` **only if the university has approved it** | otherwise leave off; staff endpoint answers `404` while off |

## 6. Synthetic acceptance checks

Use the staff Rewards screen to grant a fictional period (a new period created **after** step 3, e.g. `2026-27:stg-week-1`) to the fixtures:
champion `v2-stg-1`, podium `v2-stg-2`, podium `v2-stg-3`.

**Consent and recognition**
1. Before any consent: no celebration is public; `v2-stg-1` sees a private notice with an invitation; the Mine tab shows "Not shared".
2. `v2-stg-2` turns on automatic celebrations *before* the next grant: a new fictional period celebrates them without further action.
3. `v2-stg-1` accepts the invitation: one celebration appears; with their character consent on it shows the character, with it off it shows the neutral figure.
4. `v2-stg-1` turns automatic celebrations off: the celebration is gone from the feed, home, direct link and reaction targets at once.
5. Turn it on again: it stays hidden; "Restore my earlier celebrations" brings back only that one.
6. Run a results correction (reconcile) that lowers `v2-stg-2` to nothing: their celebration disappears on the next read and the private history shows a neutral correction line.
7. Hide a celebration as the moderator; confirm a later sync never republishes it; confirm the moderator cannot approve one.

**Notifications and isolation**
8. `v2-stg-3` reacts (❤️) to `v2-stg-1`'s celebration: one grouped notice with count 1; toggling and switching emoji does not change it; a second classmate makes it 2.
9. Open the inbox on two devices/tabs: exactly one shows the Champion pop-up; reduced motion is honoured; nothing plays sound; typing in a field is never interrupted.
10. Disable `celebration_popups`, then `notifications`: bell, inbox and pop-ups disappear; consent withdrawal still works; flags back on.
11. Cause a recognition failure on staging (set the failure injection only with owner approval, otherwise skip): the reward process still reports success and `recognition: "deferred"`; staff health lists the item; retry clears it.

**Existing features**
12. Public leaderboard, podium, cohort and module filters, Character Studio (open, edit, save), student Campus Wins submission and moderation, reactions on student posts, sign-in, MFA, CSRF rejection of a mutation without the header: all unchanged.
13. Student wins stay visible after celebrations are added: submit a manual win while 3+ celebrations exist and confirm it is on the first page of the All feed.

**Health**
14. `GET /api/staff/recognition/health`: not stale, nothing stalled, no failures; the five-minute job has a successful run.

## 7. Cleanup

Delete the fictional students and staff through the identity runbook; confirm `select count(*) from app_private.notifications` and
`app_private.campus_wins_submissions where source_kind = 'system'` return no fixture rows; delete the temporary export file securely.

## 8. Rollback

Turn flags off in reverse order (7 → 1). Every read surface checks its flag at read time, so celebrations, bell and preview disappear immediately;
data is retained and migrations are not reverted. To roll back further, restore the pre-migration export into a fresh project (never over production).
Consent withdrawal stays available while a feature is off by design.

## 9. Final health checks

Flags in the intended state; public features endpoint matches; health not stale; leaderboard/podium/Character Studio smoke passes;
the staging backup from step 1 is stored; a short written record (date, commit, who, which checks passed) is added to `docs/progress.md`.

## 10. Post-refinement preview smoke (2026-12-10)

The final visual refinement changed only static assets (no migration, BFF or flag change). Exact head `a656a92` was deployed to the staging
preview branch `pr29-a656a92` (`https://pr29-a656a92.academic-arena-staging.pages.dev`). No migration was reapplied and no hosted flag was
enabled. Smoke result: home and Campus Wins load at 1280 and 375 wide with no page errors or horizontal overflow; `/api/public/features` shows
every V2 flag off; public feed returns an empty list; `/api/me/recognition` is 401 when signed out; the new UI asset is served.

## 11. Production isolation and credential hygiene (2026-12-10)

- **Merging does not deploy.** The Cloudflare Pages project `academic-arena` (production) has no Git source (`source: null` in the Pages API,
  "Git Provider: No" in `wrangler pages project list`); production deployments are manual direct uploads. The repository has no webhooks, and no
  GitHub Actions workflow runs `wrangler`, a deploy, or `supabase db push`. A merge to `main` therefore triggers no production deploy and no hosted migration.
- **`.dev.vars`** holds staging secrets for local `wrangler pages dev`. It is git-ignored and never deployed, but while it sits in the repository folder the
  local production-mode browser test and `check:security` see a configured backend and fail. Keep it outside the working tree
  (e.g. `~/Downloads/campus-wins-v2-staging-env/`, mode 600) and copy it in only for a local staging run. Hosted secrets are Cloudflare bindings.
- **Scan result:** none of the five staging secret values, and no JWT-shaped string, appear in the production build output (`dist`, 2119 files),
  any tracked file, or the branch history. The existing security checks are unchanged.
