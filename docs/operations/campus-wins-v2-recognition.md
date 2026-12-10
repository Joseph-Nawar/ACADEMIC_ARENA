# Campus Wins V2 Phase 1 — recognition, notifications, operations

Everything here ships **off**. No hosted migration, flag change or deployment is part of the feature branch; each needs the
owner's explicit approval (release gates G2–G5 in `docs/campus-wins-v2/08-migration-activation-rollback.md`).

## What exists (migrations `202612100001`–`202612100004`)

| Layer | Objects |
|---|---|
| Recognition core | `achievements` (one per student + period, DB-unique), `achievement_history` (append-only), `recognition_work` (retries/backoff/stall), `recognition_config`, `recognition_status`; `app_private.sync_recognition(limit)` |
| Consent + visibility | `student_recognition_settings` (separate from character visibility), `celebration_allowances`, view `app_private.visible_campus_wins` (the single read contract) |
| Notifications | `notifications` (grouped, 90 days / 200 per student), `reaction_notice_ledger`, `student_notification_settings`, `feed_cursors`, `reaction_rate_buckets` |
| Reads | `public_campus_wins_v3` (digest, source filter, keyset), `public_campus_win`, `…_latest`, `…_home`, `public_feature_state_v3` |
| Metrics | `engagement_days`/`engagement_visitors` (per-day salt, no identities), `staff_engagement_summary` (cells under 5 suppressed) |

There is **no trigger on any reward table** and no Campus Wins write in a reward or publication transaction. Recognition is
state-based: the sync diffs committed entitlements plus processed publication evidence against `achievements`, so a missed
run is repaired by the next one. It runs (a) once after a successful `rewards/process` (best effort; the response says
`recognition: "synced"|"deferred"`) and (b) every 5 minutes through `pg_cron` (`academic-arena-recognition-sync`).

## Flags (owner CLI, local or hosted with `--confirm-production`)

`recognition_intake` → `notifications` → `achievement_notifications`, `auto_celebrations` → `celebration_popups`, `home_wins_preview`, `engagement_metrics`.

```bash
node scripts/student-accounts.mjs features --target local --set recognition_intake=on
```

Set the forward-only historical cutoff before enabling celebrations: `select app_private.operator_set_celebration_cutoff(now());`
Periods created before it are *historical*: private records, never published, never notified.

## Rules worth knowing

- Published tier = least(tier the student is entitled to now, tier the processed publication evidence shows). A correction
  changes the same achievement (post tier, notification) without a public message; a revocation withdraws the post quietly and
  keeps reactions. Hidden/removed by a moderator stays final. Nothing is restored automatically after withdrawal; the student
  chooses "restore my earlier celebrations".
- Automatic celebrations are opt-in (`auto_celebrate`, default off) and need an approved public name. Earned-before-consent
  achievements stay private until the student restores them.
- Moderators can hide/remove a celebration, never approve one. Students cannot react to their own post (also not notified).
- A reaction notice is created only for a new unique reactor; toggling or switching emoji never inflates the count.

## Staff Desk operations (admin, AAL2)

`GET /api/staff/recognition/health` (counts, opaque refs, no names), `…/preview` (counts only), `POST …/sync`, `…/retry`
(`{ref}`), `…/reconcile` (`{periodKey}`), `GET /api/staff/engagement`. Retries and reconciles are audited.
Stalled work (8 failed attempts, 5 min → 24 h backoff) shows in health; fix the cause, then retry. If `stale` is true the
5-minute job has not succeeded for 30 minutes.

## Rollback

Turn flags off (one by one, reverse order). Every read surface and reaction path checks `auto_celebrations` / `notifications`
at read time, so celebrations disappear immediately; data is retained. Migrations are additive; do not drop tables on rollback.
Backups exclude `recognition_config`/`recognition_status` (migration-seeded) like the flag tables.

## Local demo (fictional data only)

```bash
npm run supabase:start && npm run supabase:reset
node scripts/campus-wins-v2-demo.mjs /abs/path/outside/repo/demo-credentials.json   # http://127.0.0.1:8789
```

## Measured performance (local, fictional load; Supabase Free-class workload)

10,007 entitlements over 334 periods, rolled-back transaction: the full diff `recognition_desired(null)` runs in **48 ms**
(budget 200 ms). One sync pass of 200 changed accounts (record + publish/notify effects) takes 2–3 s; an initial import of a
very large backlog therefore drains over several 5-minute passes (200 per pass) and is a one-time cost. Steady state with no
changes is the 48 ms diff only. Reads go through one view with indexed joins; feed pages are keyset-paginated (24 items).
