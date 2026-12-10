# 6. Phased implementation backlog

Each slice is a small PR, reviewed and merged on its own, with every new
switch off. Order matters: later slices assume earlier migrations.

## Phase 0: audit and architecture (this document set)
- **Done when:** owner reviews these documents and answers D1–D10 (10 §A).
- No code, no migration.

## Phase 1A: shared infrastructure (nothing visible to students)

Full specification: [11-phase-1a-spec.md](11-phase-1a-spec.md).

| Slice | Content | Student-visible |
|---|---|---|
| **1A-1 Campus Wins foundation** | `feature_flags` (+ dependencies, `feature_enabled`, owner-only setter); `source_kind`; source-specific template/approval/withdrawn constraints replacing `campus_wins_submissions_check`; student-only pending index; nullable look on `campus_wins_public` for non-student posts; `submit_campus_win`, `public_campus_wins_v2`, `my_campus_wins` restricted to student posts; backup exclusions | no |
| **1A-2 Recognition core** | `recognition_config`, `achievements` (+ history), `recognition_work`, `recognition_status`; state-based `sync_recognition` (cron + after reward processing); health/retry for admins; flag CLI | no |
| **1A-3 Notification core** | notifications, reaction ledger, preferences, feed cursor, reaction rate limit; source-aware `moderate_campus_win`; `my_*` RPCs and BFF routes; achievement notifications behind `achievement_notifications` | no (no UI yet) |
| **1A-4 Celebration publication + feed v3** | recognition consent and invitations; system posts behind `auto_celebrations`; `recognition_visible`; feed v3 with digests and interleave; single post; latest | no (flags off) |

- **Dependencies:** the Character Studio release merged to `main` (gate G1).
  - 1A-1 does not need it in production.
  - 1A-2 activation needs gate G4 (a verified live reward cycle).
- **Flags:** 1A-1 creates all keys, off. 1A-2 uses `recognition_intake`; 1A-3
  uses `notifications`, `achievement_notifications`; 1A-4 uses
  `auto_celebrations`.
- **Acceptance (whole phase):**
  - with every flag off, all existing suites are unchanged and public API
    output is identical;
  - with `recognition_intake` on (staging, fictional), every row of
    02 §2.5 holds;
  - no post exists while `auto_celebrations` is off.
- **Staging:**
  - the owner applies the migrations;
  - turns on `recognition_intake` only;
  - processes a fictional period, a reconcile correction and a manual
    revocation;
  - checks health counts by read-only query.
- **Production activation:**
  - migrate each slice when merged (guarded); all flags stay off;
  - `recognition_intake` on only after gate G4.
- **Rollback:**
  - flags off: the cron job is a no-op and the tables stay (additive);
  - frontend rollback is safe because the v2 feed RPC is kept.

## Phase 1B: first student-facing release (Release 1)

| Slice | Content |
|---|---|
| **1B-1 Celebrations** | UI for celebration cards (from 1A-4 contracts); invitation UI; celebration card variant; source chip; consent switch and notification settings in the Campus Wins **Mine** view (the studio stays frozen) |
| **1B-2 Home preview + indicator** | `.wins-sneak` → compact preview with reactions and share shortcut; nav dot; feed-seen cursor |
| **1B-3 Notification centre** | bell, panel/sheet, grouping copy, read state, preferences, polling and refocus |
| **1B-4 Celebration pop-ups** | generalized B3 card, once-per-achievement, defer rules, reduced motion |
| **1B-5 Instrumentation v1** | `engagement_metrics` counters (09 §5), staff aggregate view |

- **Flags:** `auto_celebrations`, `home_wins_preview`, `notifications`,
  `achievement_notifications`, `celebration_popups`, `engagement_metrics`.
  Each can be turned on alone, within its dependencies (02 §6).
- **Acceptance:**
  - a fictional Champion with consent gets exactly one post and one
    notification after grant;
  - a reconcile upgrade (Podium → Champion) changes the same post;
  - revoke hides it everywhere within one fetch;
  - a student without consent gets a notification and a prompt, but no post;
  - toggling a reaction 10 times produces a count of 1;
  - pop-up shown once across two browsers;
  - axe checks pass desktop/mobile;
  - studio editing is never interrupted.
- **Staging:**
  - fictional fixtures (the existing staging acceptance harness pattern,
    extended);
  - two browsers;
  - reduced-motion emulation.
- **Production activation order:**
  1. `notifications` (moderation + reactions only);
  2. `home_wins_preview`;
  3. set `celebration_cutoff` = next period;
  4. `auto_celebrations`;
  5. `celebration_popups`.
  Each step needs owner approval and the university approval in 10 §C.
- **Rollback:** each flag off independently. Withdrawing all celebrations in
  bulk uses the audited `operator_withdraw_system_posts(period_key)` (owner-only).

## Phase 2: contribution features (Release 2)
- **Composer v2:**
  - category chips, guided templates, live preview;
  - expanded template allowlist (new migration widening the check
    constraints);
  - `recognition_config` limits.
- **Descriptions:**
  - optional, ≤ 140 chars, moderated, no URLs;
  - new column with a check constraint and normalization;
  - moderation shows the text and offers reason codes (`moderation_reason_code`
    already exists).
- **Moderation UX:**
  - queue filters by source;
  - keyboard approve/reject;
  - turnaround timer;
  - bulk-safe single actions only.
- **Staff recognition:** `campus_wins.recognize` (moderator/admin AAL2), staff
  posts with `source_kind='staff'`, recipient notification, consent still
  governs public display (per-recognition acceptance, decision D5).
- **Weekly prompts:** `app_private.weekly_prompts` (curated, staff-scheduled,
  template-linked); a submission records `prompt_id` for conversion metrics.
- **Feed filters + source-aware balancing:** v3 `p_sources`; interleave rule;
  digest cards for bursts of system posts.
- **Flags:** `wins_composer_v2`, `staff_recognition`.
- **Tests:**
  - XSS corpus on descriptions (DB, BFF, render);
  - limits under concurrency;
  - balancing determinism and pagination stability.

## Phase 3: community features (Release 3)
- **Campus Shoutouts:**
  - `peer_nominations` (nominator, recipient, template, state
    `invited|accepted|declined|expired|approved|rejected`);
  - recipient acceptance, then moderation, then a post with `source_kind='peer'`;
  - limits as in 04 §9.
- **Group achievements:**
  - `campus_wins_post_recipients (post_id, account_id, consent_state)`;
  - a post is public only with ≥ 1 consenting recipient and shows only the
    consenting recipients' names;
  - the owner column stays for the creator.
- **My Wins timeline:** read-only RPC over achievements, posts and
  recognitions.
- **Community summaries:** weekly aggregate card ("This week: 12 wins, 40
  cheers"), computed on read with a minimum cell size.
- **Staff analytics:** Staff Desk aggregates (§07).
- **Integration hooks:**
  - document how a future producer adds a `source_kind` and an
    `achievements.kind`;
  - no producers are built.
- **Flags:** `peer_shoutouts`, `group_recognition`.

## Phase 4: measurement and optimization
- Collect 4–6 weeks of baseline after each activation step.
- Review metrics against the targets set with the owner (10 §D9).
- Tune:
  - prompts;
  - the balance ratio;
  - the auto minimum tier;
  - polling intervals.
- Retire the Campus Wins look snapshot columns (D6).
- Retire `public_campus_wins_v2` after one release with v3 live.
- Performance review of the projection with production-like volumes (fictional load fixture).

## Recommended first implementation slice
**1A-1 Campus Wins foundation** ([11 §1A-1](11-phase-1a-spec.md)).
- It is small and removes the schema blockers for every non-student source.
- It introduces independent flags without touching existing switches.
- It changes no visible behaviour and is fully testable with pgTAP.
- It needs only gate G1 (release merged to `main`).
