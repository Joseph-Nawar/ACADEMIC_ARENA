# Campus Wins Release 2 — operations

Voluntary student contributions (Composer V2), staff recognition with student consent, weekly prompts, feed
filters and engagement measures. Everything is **off by default**, fictional data only until the university approves.

## Flags (owner-only `app_private.operator_set_feature_flag`)

| Flag | Covers |
| --- | --- |
| `wins_composer_v2` | the composer, descriptions, new categories, weekly prompts (prompts are part of this flag, decision recorded here), limits |
| `staff_recognition` | staff recognition invitations, acceptance, the staff feed lane |
| `engagement_metrics` | Release 2 measures in the existing summary (prompt exposure/conversion, recognitions, categories) |

The flags have no dependency on each other. Verified combinations: all off; Phase 1 on with Release 2 off; composer only;
staff only; both; notifications off (invitations still show in the student's Mine view); engagement off; rollback after
Release 2 data exists (below).

## Rollback behaviour (data is never deleted)

- Composer off: posts using Release 2 templates and every description disappear from all public surfaces; legacy
  template-only posts stay. Turning it back on restores them unchanged. The legacy 7-day submit rule applies again.
- Staff recognition off: staff posts disappear everywhere. Students can still list and **revoke** an accepted
  recognition (privacy withdrawal is never switched off). New invitations cannot be created, accepted or declined.
- Suspension, consent withdrawal or deletion of a recipient hides their recognition at once.

## Submission limits (final selected values)

One manual contribution per student per **institution-local calendar day** and at most **5 per Monday-based week**; all
statuses count (a rejected one still uses the day). The one-pending rule stays and is not configurable. Automatic
celebrations and staff recognitions never count. Administrators change the two values with `PUT /api/staff/campus-wins/limits`
(AAL2, `rewards.process`); each change is audited as `campus_wins.limits_changed`. Allowed ranges: daily 1–10, weekly ≥ daily and ≤ 30.

## Weekly prompts

38 curated prompts are seeded (`app_private.prompt_bank`, no AI, no external call, no per-prompt notification). One prompt
per Monday-based institution week: a scheduled prompt wins, otherwise the active bank rotates deterministically by ISO
week. Moderators schedule or clear a week (`/api/staff/prompts`). Administrators may define teaching terms; outside the
configured terms (with at least one defined) there is no prompt and the banner is simply absent.

## Staff recognition lifecycle

Moderator/admin at AAL2 (`campus_wins.recognize`) searches students by approved public name (3+ characters), picks one of
8 templates, optionally adds a 140-character plain-text note, previews, confirms. The student receives a private
notification and decides in **Mine**. Only an accepted recognition becomes a public post (`source_kind = staff`). Invitations
expire after 30 days; at most 3 are open per student and one per template; an accepted template has a 30-day cooldown. Retries are
deduplicated by a client request key. A decline is private: staff history shows only invited, published, withdrawn or closed.
No score, XP, cosmetic or rank is implied or granted.

## Moderation

Reason codes: `not_a_fit`, `unclear`, `duplicate`, `other`, `private_info`, `link_or_contact`, `inappropriate`;
"approve without description" uses `description_removed`. There is no bulk approval. Descriptions are human-reviewed only;
no text is written to analytics or logs.

## Backup

`campus_win_templates`, `contribution_config` and `prompt_bank` are migration-seeded and excluded from exports
(`scripts/db-backup.sh`); see `docs/operations/backup-restore.md`.

## Verification evidence (local, fictional data)

- Feed/home/prompt/usage/moderation queries on a synthetic workload (3,001 accounts, 24,000 approved wins, 2,500 staff
  posts, 600 invitations, 1,500 pending), `scripts/perf-release2.sql`: feed first page 41.8 ms, category filter 15.7 ms,
  staff filter 12.7 ms, deep page 22.0 ms, home 29.7 ms, weekly prompt 0.9 ms, usage 0.14 ms, queue 0.02 ms.
- Populated-DB upgrade (`scripts/verify-release2-upgrade.sh`), racing submissions/accepts/invitations
  (`scripts/verify-release2-concurrency.sh`), encrypted backup and restore with Release 2 rows
  (`scripts/verify-backup-restore-drill.mjs`): all pass.
- Mutation tests: 20/20 killed (five are Release 2 invariants).
- WebKit: the Playwright WebKit run cannot execute on a Mac whose display is asleep or absent (the suite detects and
  refuses it); it is covered by GitHub CI.

## Staff recognition policy (final)

Per student, enforced in the database under that student's own lock (so concurrent staff requests cannot race):

| Rule | Value | Notes |
|---|---|---|
| Invitation lifetime | 30 days, then it closes quietly | An expiry is not treated as a decline. |
| Same recognition (student + template) | not while one is open; not within 30 days after the student **accepted** (counted from the acceptance time), **declined** (from the answer) or **removed** it | One error for every case ("sent recently"), so staff cannot tell a decline from an open or accepted one. |
| Staff withdrawal, unanswered expiry | no cooldown | Staff correcting themselves, or no answer at all, is not a signal. |
| Open at once | 3 | Across all staff and templates. |
| Created in any 7 days | 5 (withdrawn ones do not count) | Stops decline-and-resend, or several staff, adding up to pressure. Error text is generic ("several recognitions recently"). |
| Request key | `(staff member, key)` is one operation | Same student, template and note returns the same recognition (HTTP 200, `existing`). The same key with anything different is refused (400), including when two requests race. |

Staff history shows only Invited, Published, Withdrawn and Closed. A recipient can always remove an accepted recognition,
even when `staff_recognition` is off, and a removed recognition never returns when the feature is switched back on.

Lock order (no cycles): create, accept, decline, revoke and withdraw each take the recipient's advisory lock first, then
the recognition row. The expiry sweep inside "create" only touches that student's rows; the daily sweep skips rows another
transaction holds. Moderation of a published staff post touches only the post row.

## Prompt conversion (final)

`prompt_viewers` (students who saw the prompt that week), `prompt_authors` (students whose submission carried that week's
prompt) and `prompt_converted` (students in both, matched inside the report by recomputing the same salted weekly hash).
`prompt_conversion_pct = prompt_converted / prompt_viewers`, shown only when both counts are at least five; it cannot
exceed 100. A submission is attributed to a prompt only when it is the prompt in force and the student kept the template
it suggests. Nothing student-written is recorded. `engagement_metrics` stays off by default.

## Hosted staging acceptance (2026-12-11, staging only)

| Item | Result |
|---|---|
| Target | staging `cynfnxlbmthjxgivllkg`, Pages project `academic-arena-staging`; production `jhukafyrdredfkzyzggw` never used |
| Baseline | migrations through `202612100005`; 31 accounts (30 fictional `.test`, the owner's administrator); all 11 flags off; 0 live publications, 0 public posts |
| Original configuration | all flags off; student switches: sign-in, provisioning, avatars, welcome on; Character Studio v2 and cosmetic rewards off; celebration cutoff `2026-12-09 19:53:43Z` untouched (forward-only) |
| Backup | encrypted export `staging-2026-12-11-pre-release2.aabk` (+ `.sha256`) in the owner's `~/AcademicArena-Backups/`, passphrase in the macOS Keychain (service `academic-arena-staging-backup-2026-12-11`); restored into a scratch local stack with identical counts, the three Release 2 migrations then rehearsed on that copy (flags stay off) |
| Migrations applied | `202612110001`, `202612110002`, `202612110003` only (checked with a dry run first) |
| Deployment | branch preview `pr30-46d74ca` (commit `46d74ca`), static build + Functions; the staging production-environment deployment was not touched |
| Acceptance | 19 steps (20 checks) passed in one uninterrupted run: `AA_STAGING_SITE=… scripts/release2-acceptance.mjs`. Two earlier attempts stopped on test-script issues (a Phase 1 seven-day window on reused fixtures, and a 30-day recognition cooldown left by the interrupted attempt — the policy under test); no application defect was found |
| Engagement | `engagement_metrics` never enabled |
| After the run | all flags off; limits back to 1/5; no prompt schedule or teaching term; moderator fixture back to its administrator role; 6 fixtures suspended + banned, authenticator factors deleted, sessions revoked; 0 public posts, 0 notices, 0 open invitations |
| Retained | 10 fictional `staff_recognitions` rows (accepted/declined/withdrawn/revoked) and 48 additional removed fictional submissions as audit history; their posts are removed and invisible; the fixtures' recognition cooldowns (30 days) remain for the templates used. The celebration cutoff was not moved and nothing was reset |

Test-only database edits during the run (fictional rows, same precedent as Phase 1): already-removed fixture submissions are aged by 8 days so
the Phase 1 seven-day window clears, and one open invitation is back-dated to exercise expiry.
