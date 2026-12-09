# 2. Architecture and integration design

**Final (2026-12-08). Phases 0 and 0.1 are closed.** The owner approved
this design, including D7: state-based sync, with no trigger on reward
tables. Owner decisions are recorded in 10 §A. The approved synchronization
requirements are in §10. Changes from Phase 0:
- the `reward_events` trigger + inbox is **rejected**, replaced by a state-based
  recognition sync (§3); the trigger design is kept only as a rejected
  alternative (03 Appendix A);
- achievement identity is now specified precisely (§2);
- the notification grouping (§7) and feed balance (§8) rules are now specified.

Principles:
- reuse every existing boundary (BFF, `has_permission`, `public_character`,
  Campus Wins tables, reward engine, `pg_cron`);
- never touch a reward or publication transaction;
- the database is the only authority: a browser request, CSV, animation or
  notification never proves an achievement.

## 1. Components

```
 trusted producers (AAL2 staff transactions, UNCHANGED, no trigger added)
   process_rank_rewards · revoke_cosmetic_entitlement
        │ commit
        ▼
   app_private.cosmetic_entitlements  (+ reward_events, reward_period_snapshots, published_level_row_links)
        │ read-only, committed state
        ▼
   app_private.sync_recognition(p_limit)          ← pg_cron every 5 min, and the BFF right after processing
     step A  diff: desired achievement state vs app_private.achievements   (set-based, cheap)
     step B  per account (single-statement read, savepoint): record achievement + history
     step C  per achievement: apply effects (notification, celebration) with bounded retries
        │
        ├──► app_private.achievements (+ achievement_history, append-only)
        ├──► app_private.notifications
        └──► app_private.campus_wins_submissions (source_kind='system') → public.campus_wins_public
                                                                                 │
           public_campus_wins_v3 / public_campus_win / latest  (consent + eligibility at read time)  ◄┘
```

Student-, staff- and peer-authored posts use the same Campus Wins tables with
their own RPCs and `source_kind`. They are not derived events and never pass
through the sync.

## 2. Achievement identity and hierarchy (verified against the code)

### 2.1 What the reward engine can currently produce
- Rewards come only from **level-only** publications:
  - `app_private.reward_snapshot` refuses any other `board_format`, a
    draft, and a row count other than 30;
  - eligibility is `app_private.rank_reward_eligibility`, which reads
    `published_level_row_links`.
- `published_level_row_links` has `unique (snapshot_id, account_id)`. A
  student can hold **one** position in **one** level per publication.
- `reward_period_snapshots` has `snapshot_id` as primary key. A publication
  feeds **one** earning period. A period can bind several publications (the
  original and its corrections), and `rank_reward_plan` blocks a new period that
  looks like a replacement of an existing one (`likely_replacement`).
- A period belongs to one source (`reward_periods.source_kind`, blocker
  `period_belongs_to_other_source`). Module, cohort, workshop and other
  sources (`module_competition`, `weekly_challenge` …) already exist as
  *values*, but no code grants from them.
- Entitlements are keyed `(account_id, collection_key, period_id)`. Rules
  are cumulative: position 1 → champion + podium + elite; 2–3 → podium + elite;
  4–10 → elite.
- The semester/module boards (`published_leaderboard_rows`, M3) are legacy and
  not a reward source.

### 2.2 Canonical recognition identity
**One academic accomplishment = one student's placement on one reward-bearing
competition, identified by `(account_id, period_id)`.** Today a period is one
level-only weekly competition, and the student holds one placement in it.
Champion, Podium and Elite for the same `(account, period)` are **tiers of the
same accomplishment**. Champion supersedes Podium and Elite only within that
pair.

Different accomplishments are different periods, so they never supersede each
other:
- weeks (`2026-27:week-5` vs `…:week-6`);
- source kinds (a future module competition period vs a level period in the
  same week).

### 2.3 Where entitlement deduplication is broader than accomplishments
The entitlement key has no board or module dimension. If a future reward source
ever granted **two placements in one period** (for example podiums in two
modules recorded under one period key), the entitlement table would collapse
them into one row per collection. **That is a reward-engine limitation, not
something Campus Wins should paper over.** The existing design already avoids
it: each competition gets its own period, there is one period per publication,
and a guard blocks replacements.

Recommendation:
- if module or cohort rewards are ever introduced, they use one period per
  module competition (e.g. `2026-27:week-5:cs101`);
- Campus Wins identity then follows automatically;
- no entitlement semantics change now.

`achievements` therefore carries `(account_id, period_id)` as its key.
`kind` is copied from `reward_periods.source_kind` and is not part of the
key, because a period has exactly one source.

### 2.4 Tier computation (deterministic)
For each `(account, period)`:
1. `entitled_tier` = highest active (non-revoked) collection in
   `cosmetic_entitlements` for the pair, mapped `champion > podium > elite`.
   This is the authority. Recognition never exceeds it.
2. `reference_snapshot` = the publication of the period's **latest `processed`
   reward event**.
   - `reward_events.reason_code` is written as `'v' || version || '-' || mode || …`
     by `process_rank_rewards`, and processing is serialized by the
     `arena.rewards` advisory lock, so `processed` ids are commit-ordered.
   - A pgTAP test pins that format. If it does not parse, the achievement is
     recorded as `needs_review` and nothing is published.
3. `reference_tier` = tier implied by the student's link position in
   `reference_snapshot` (1 → champion, 2–3 → podium, 4–10 → elite, no link → none).
4. **`effective_tier = least(entitled_tier, reference_tier)`.** If they differ,
   the achievement is flagged `reconcile_suggested` in Staff Desk health.
   - Example: staff corrected a publication but ran only `grant`, so the old
     Champion entitlement is still active. The celebration then shows Podium,
     matching the public board, and staff see "reconcile suggested".
   - Public recognition can therefore never claim more than both the reward
     record and the live evidence support.

### 2.5 Effects of reward and publication events

| Event (after a committed reward change) | Achievement | Celebration post | Notification |
|---|---|---|---|
| First grant (tier ≥ `auto_min_tier`) | created `active` | created if consent + flags (§4) | `achievement.earned` |
| First grant below `auto_min_tier` (Elite while disabled) | created `active` | none | `achievement.earned` (private) |
| Reconcile upgrade (Podium → Champion) | tier up, history `upgraded` | same post, tier updated, `published_at` kept | new `achievement.earned` group (upgrade) |
| Correction downgrade | tier down, history `downgraded` | same post, tier updated quietly; withdrawn if below `auto_min_tier` | unread one withdrawn, no new one |
| Revocation (reconcile or manual) | `revoked` | `withdrawn`, public row deleted, reactions kept | unread one withdrawn quietly; private history in the Mine view shows a neutral "updated after a results correction" (D4, approved); no pop-up, no public notice |
| Regrant | `active` again, history `restored` | same post restored (same id, same reactions) if still eligible | none (no repeat celebration) |
| Republish of the same period without processing | none until staff process | — | — |
| Publication rollback without reconcile | none (reward semantics) | — | — |
| New week (new period) | new achievement | new post | new notification |
| Account deleted | cascade | cascade | cascade |

## 3. Transaction boundaries and failure isolation

### 3.1 Review of the Phase 0 trigger design
The Phase 0 plan put an `AFTER INSERT` trigger on `reward_events` that wrote
`recognition_inbox` rows.

- **Why a trigger was proposed:**
  - it captures every event at the moment it commits, in the same transaction,
    so nothing is lost;
  - a consumer reading by `reward_events.id` could miss late-committing rows.
- **What it costs:**
  - the trigger runs inside `process_rank_rewards` /
    `revoke_cosmetic_entitlement`, and any error in it aborts the grant or the
    revocation;
  - it couples the reward rollout to Campus Wins and adds a gate (D7);
  - it captures *events*, while the consumer must re-read *state* anyway (step 1
    of the Phase 0 consumer), so the event payload adds no information.

### 3.2 Simpler reliable alternative already supported: state-based sync
Everything the consumer needs is already committed, durable state:
`cosmetic_entitlements` and the publication tables. A periodic **diff** of
desired versus recorded achievements cannot lose anything:
- a change committed late is simply seen by the next run;
- an intermediate state that was granted and revoked before the sync ran is
  never celebrated, which is the desired behaviour.

Scale check:
- at most 30 linked rows per period and about 40 periods a year, so fewer than
  4 000 entitlement rows after three years;
- the diff is one set-based query, at most tens of milliseconds;
- a full diff every run is cheaper than maintaining a cursor.

**Decision (D7, approved): no trigger on `reward_events` or any reward
table, no `recognition_inbox`, and no Campus Wins writes in reward
transactions.**
The durable record is `app_private.achievements` plus its append-only history;
the work queue is "achievements whose applied effects lag their desired state".
This satisfies the approved intent (durable, idempotent, no lost events)
with a strictly smaller transaction footprint.

### 3.3 Sync responsibilities and isolation
`app_private.sync_recognition(p_limit integer)`, `security definer`, owned by
the migration owner, no grants to browser roles:

0. **Run gating.**
   - Return immediately unless `recognition_intake` is effectively on.
   - Take the private run lock
     `pg_advisory_xact_lock(hashtextextended('arena.recognition', 0))` under
     `set local lock_timeout = '5s'`. One run at a time. A caller that times out
     returns "busy" (the BFF reports `deferred`; cron simply runs again in 5 min).
     No reward function ever takes this lock.
   - The cron job (`*/5 * * * *`) and the BFF call after
     `POST /api/staff/rewards/process` run the same code.
1. **Diff (read-only).** Compute the desired `(account, period, effective_tier,
   state)` for every pair present in entitlements or achievements. Select the
   pairs whose recorded state differs, ordered by `(account_id, period_id)`,
   at most `p_limit` (default 200).
2. **Record (per account, own subtransaction).**
   - Re-read the desired state of the account in **one SQL statement** (one
     snapshot covering entitlements, `reward_events`, period bindings, links
     and account status; §10 R1), then upsert `achievements` with a
     compare-and-set on its `revision` and append `achievement_history`.
   - No reward lock is taken, `lock_character` included. A reward change that
     commits after this read is simply seen by the next run (§10 R2).
3. **Effects (per achievement, own subtransaction).**
   - Notifications (1A-3) and celebrations (1A-4) compare the applied state
     (`notified_tier`, `published_tier` on the achievement) with the desired
     state, apply the difference, and update the applied state.
   - Each effect is idempotent: unique keys on the post (`source_achievement_id`)
     and on the open notification group.
4. **Failure handling.**
   - Each step-2 and step-3 unit runs in a `begin … exception when others` block.
   - The SQLSTATE (never a message containing data) is written to
     `app_private.recognition_work` `(account_id, period_id)`: `attempts`,
     `last_error`, `next_attempt_at` (backoff 5 min, 30 min, 2 h, 12 h, 24 h),
     `state` (`retrying` | `stalled` after 8 attempts).
   - The underlying difference stays in the diff, so **nothing is lost**. A
     `stalled` item is only skipped automatically. It is never discarded, and
     it shows in Staff Desk health until an admin retries it.
   - Infrastructure failures outside a unit (connection loss, statement
     timeout, a paused project) fail the whole run. `cron.job_run_details`
     records it, and the next run starts from the same diff.
   - `recognition_status` (singleton) records `last_run_at`,
     `last_success_at`, `last_result` counts. Health reports **stale** when
     `recognition_intake` is on and `last_success_at` is more than 30 minutes old.

### 3.4 Why the reward and publication workflows cannot be affected
- The sync **only reads** reward and publication tables. It writes only
  recognition, notification and Campus Wins tables.
- It never holds a lock that the reward functions wait for: the run lock is
  private, no `lock_character` or publication lock is taken, and row locks are
  on recognition tables only.
  - It reads entitlements without `for update`.
- The BFF calls the sync *after* the reward RPC has returned and committed.
  The call is best-effort. Its error is logged, the response to staff still
  reports the successful grant, and it adds `"recognition":"deferred"` so staff
  know the cron run will pick it up.
- Publication functions (`publish_level_leaderboard_snapshot`,
  `withdraw_current_leaderboard`, link approval) are untouched.

### 3.5 Flags off and enabling later (no accidental history)
Historical status is a **property of the period**, decided from committed
database facts. It never depends on when a sync happens to run:

- a period is *new* iff `reward_periods.created_at ≥ recognition_config.celebration_cutoff`;
- `created_at` is the start time of the staff transaction that created the
  period;
- everything else is *historical*.

| Situation | Behaviour |
|---|---|
| `celebration_cutoff` null (default) | every period is historical; nothing publishes, whatever the flags say |
| Setting the cutoff | owner-only, audited, **forward-only**. The setter refuses a value earlier than the current one, or earlier than `now() - 1 hour`. Set it at a quiet time (no reward processing running) |
| `recognition_intake` off | the sync returns at once; nothing is recorded or lost (state stays in entitlements) |
| `recognition_intake` first turned on | historical achievements are recorded privately with `historical = true`: no notification, no invitation, never published |
| A processing transaction that starts before the cutoff and commits after it | its new period has `created_at` < cutoff, so it is **historical** (conservative). A boundary period is never published by accident, and the owner can release it with the backfill operation below. Tested explicitly |
| Late commit / sync timing | irrelevant to classification, because `first_earned_at` is informational only |
| `auto_celebrations` off | achievements and private notifications still work; no system post; the projection hides all system posts |
| `auto_celebrations` turned on later | it publishes only achievements of periods with `created_at ≥ greatest(celebration_cutoff, auto_celebrations.enabled_at)`. Periods processed while the flag was off stay private unless the student accepts that achievement's invitation (§4.2) |
| Historical backfill | **never automatic.** It needs an explicit owner/admin AAL2 operation per period: a count-only preview, then a typed confirmation and an audit entry. Even then it is still subject to current consent and validity. Designed, not built |

## 4. Consent and visibility

### 4.1 Separate consents
| Consent | Stored | Default | Meaning |
|---|---|---|---|
| `show_on_leaderboard` | `student_avatar_configs` (existing) | off | look on boards |
| `show_on_campus_wins` | `student_avatar_configs` (existing) | off | look on any Campus Wins post; otherwise neutral figure |
| `auto_celebrate` | `app_private.student_recognition_settings` (new, 1A-4) | off | automatic celebrations may be public |
| notification categories, pop-ups | same table | on | private in-app only |

### 4.2 Opt-in and invitation (approved behaviour)
- When an eligible, non-historical achievement is recorded for a student
  without `auto_celebrate`, the achievement notification carries a private
  invitation: **Celebrate on Campus Wins** / **Keep private** (equal weight).
- Accepting sets `auto_celebrate = true` and `consented_at = now()`, records
  `invited_achievement_id`, and publishes that achievement in the same
  transaction if it is still eligible.
- Later eligible achievements publish without asking.
- **Opting out and back in (D2, approved):** turning `auto_celebrate` off
  hides every system post immediately. Turning it on again publishes only
  achievements earned after the new consent. Earlier celebrations come back
  only through a separate, explicit **Restore my earlier celebrations** action
  in the Mine view. It restores only those that are still valid, non-historical
  and above the minimum tier, and it is audited.
- Declining records `invitation_declined_at` for that achievement. The student
  is not re-invited for it, but is invited again for a later achievement.
- Settings live in the Campus Wins **Mine** view (`?page=wins&mine=1`) and
  are linked from the notification panel. They are not in My Character, because
  the studio is owner-frozen. They are changeable at any time.

### 4.3 Enforcement points
Eligibility is decided by one function,
`app_private.recognition_visible(post_id)`, which applies every condition below.
It is used by the sync before publishing and by every read path: the feed, home
preview, single post, latest timestamp, notification payloads and My Wins.

A system post is publicly visible only if all of these hold:
- the post status is `approved`;
- the author is `active` and has the student role;
- `auto_celebrations` is effectively on;
- the author has `auto_celebrate`;
- the post's achievement was earned after the current `consented_at`, or it
  was explicitly restored after that consent, or it is the accepted
  `invited_achievement`;
- the achievement is `active` and its effective tier is at or above
  `auto_min_tier`;
- **live entitlement check:** an unrevoked `cosmetic_entitlements` row
  exists for `(author, period, collection = post tier)`. This is a
  primary-key lookup, so a revocation hides the post on the very next read,
  before any sync (§10 R4);
- the period is not historical (unless released by an authorized backfill).

The author's look is decided separately by
`public_character(account, 'campus_wins')`.

### 4.4 Races
| Race | Outcome |
|---|---|
| Consent withdrawn while a sync is publishing | The read-time check hides the post on the next fetch, whatever order the commits happen in. The sync re-checks consent under the account lock before inserting |
| Suspension during sync | The read path filters on `status = 'active'`; the sync does not publish or notify for a suspended account (it re-checks under lock) |
| Revocation committed after the sync read | **Hidden immediately** by the read-time live entitlement check on every surface. The next run then withdraws the post and its notifications (durable state) |
| Cached feed in an open tab | Up to the next refetch (on refocus after 60 s, or 2 min polling while visible). A reaction then returns 404 and the card is removed client-side |
| Two syncs (cron + BFF) | Private run lock: the second waits ≤ 5 s, then returns busy |
| Student toggles consent rapidly | Each change is audited; visibility follows the last committed value |

### 4.5 What never appears in public posts or notifications
- No account id, username, email, student number, period id or snapshot id.
- No version number, link data, scores, attendance or position beyond the tier.
- Public post fields: post UUID, template, tier, period **label**,
  approved public name, consented look, counts, publish date.
- No level at launch (D3, approved: `show_level = false`, configurable).
- Author name: the student's **current** staff-approved display name
  (D6b, approved), subject to the same visibility rules.

## 5. Deterministic celebration templates
- System templates: `rank_champion`, `rank_podium`, `rank_elite`. The copy
  and artwork live in the frontend, keyed by template.
- Parameters:
  - the period label from `reward_periods.label` (validated
    `^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$`);
  - optionally the level (D3).
- No free text, no AI.

## 6. Feature flags (independent, server-side, default off)

`app_private.feature_flags (flag_key, enabled, enabled_at, updated_at)`. It is
separate from the existing `student_feature_controls`, which is unchanged.
Effective state = own `enabled` AND every dependency effective:

| Flag | Depends on | Effect |
|---|---|---|
| `recognition_intake` | — | sync runs |
| `notifications` | — | notification centre, moderation/reaction notifications |
| `achievement_notifications` | `recognition_intake`, `notifications` | personal achievement notifications and invitations |
| `auto_celebrations` | `recognition_intake` | system posts may be public |
| `celebration_popups` | `achievement_notifications` | one-time personal pop-ups |
| `home_wins_preview` | — | home strip and new-content indicator |
| `engagement_metrics` | — | first-party counters |
| `wins_composer_v2`, `staff_recognition` (R2); `peer_shoutouts`, `group_recognition` (R3) | — | later |

- `enabled_at` is the time of the last off→on change. It is used for the
  "earned after enabling" rule in §3.5.
- Student-facing flags also require the existing `student_sign_in`, because
  student permissions already require it through `has_permission`.
- Configuration (`recognition_config`, 1A-2):
  - `auto_min_tier = 'podium'` (approved: Podium and Champion; Elite
    supported, disabled);
  - `celebration_cutoff = null`;
  - `show_level = false`;
  - `notification_retention_days = 90`;
  - `feed_digest_threshold = 2`.

## 7. Notifications

### 7.1 Producers and when they fire
| Kind | Producer | Group key |
|---|---|---|
| `achievement.earned` (+ invitation) | sync step 3 | `achievement:<achievement_id>` (an upgrade opens a new group after the previous one is read) |
| `submission.approved` / `submission.rejected` | `moderate_campus_win` (replaced in 1A-3) | `submission:<post_id>` |
| `reactions.received` | `AFTER INSERT OR UPDATE` trigger on `campus_wins_reactions` | `reactions:<post_id>` |
| `staff.recognition` (R2), `nomination.invited` (R3) | their RPCs | `recognition:<id>`, `nomination:<id>` |

- No notification is created for new posts by others. Ordinary activity
  appears only in the home preview and the new-content indicator.
- "Celebration published" is merged into the achievement notification (its
  link changes to the post).
- The reaction trigger lives on a Campus Wins table, not a reward table. Its
  failure would abort a *reaction*, which is acceptable and covered by tests.
  It is kept minimal in the same way (§7.2).

### 7.2 Grouped reaction semantics
- **Unique eligible reactor:**
  - an active student other than the post author, on a post owned by a
    student;
  - recorded once per `(post, reactor)` in `app_private.reaction_notice_ledger`
    (`insert … on conflict do nothing`);
  - only a *new* ledger row adds to a notification.
- **Toggles and changes:** removing, re-adding or switching emoji never adds a
  ledger row, so counts cannot be inflated. Displayed counts on the post
  remain the live reaction counts.
- **Self-reactions:** impossible (`AAW06`). The trigger also ignores
  `reactor = owner` defensively.
- **System posts:** reactions to a celebration notify its student like any
  other post they own.
- **Read notifications receiving more reactions:**
  - the open group is unique on `(recipient, group_key) where read_at is null`;
  - after it is read, the next new reactor opens a new group ("2 more
    classmates cheered your win");
  - unread groups accumulate `event_count`.
- **Removed, hidden, withdrawn or no-longer-visible posts:**
  - no new reaction notifications;
  - existing unread ones get `withdrawn_at` (excluded from unread counts,
    shown as "no longer available", no link);
  - a restored post does not resurrect withdrawn notifications;
  - removal deletes reactions; the ledger is kept so a later re-approval does
    not double-notify.
- **Recipient preferences:** if `notify_reactions` is off, the ledger is still
  written but no notification is created. Turning it on later does not
  back-fill.
- **Suspended recipient:** no notifications are created.
- **Cross-device read state:** `read_at` is stored on the server, and the
  unread count is computed on the server.
- **Concurrency:**
  - the upsert `insert … on conflict (recipient_account_id, group_key) where read_at is null do update set event_count = event_count + 1, updated_at = now()`
    is atomic;
  - a concurrent mark-read just means the next event opens a new group;
  - `set_campus_win_reaction` already serializes per post by locking the
    public row.
- **Volume bound:**
  - the reaction rate limit (1A-3) caps ledger and notification writes;
  - each student holds at most 200 notifications; the oldest read ones are
    pruned first.
- **Retention:**
  - `expires_at = created_at + notification_retention_days` (90);
  - the daily cron deletes expired rows;
  - ledger rows live as long as the post.
- **Deep links:**
  - built by the BFF at read time, and only when `recognition_visible` /
    the projection currently shows the post: `/?win=<post uuid>`;
  - achievement notifications link to `/?page=wins&mine=1` (My celebrations
    view, which also holds the celebration and notification settings);
  - links are never stored and never carry account data;
  - the client router validates the UUID and page against allowlists.

## 8. Feed balance (deterministic, no popularity)

**Rule set (R1 already, because the auto tiers produce bursts):**
1. **Per-period digest.** System posts of the same period are one feed item when
   more than `feed_digest_threshold` (default 2) are visible.
   - The item is a digest card ("5 students reached the podium in Week 5"),
     showing at most 3 consented looks or neutral figures.
   - It sorts at `max(published_at)` of its members, tie-broken by `period_id`.
   - At or under the threshold, the individual celebration cards appear
     directly.
2. **Interleave cap.**
   - In the "All" feed, no more than `max_consecutive_system` (default 1)
     system items (digests count as one) appear in a row while a human-authored
     post (student, staff, peer) newer than 14 days exists further down the
     page window.
   - The displaced system item moves below the next human post.
   - The placement depends only on timestamps and ids.
3. **Access to individual celebrations.**
   - The digest opens the **Celebrations** filter for that period
     (`?page=wins&source=celebrations&period=<label>`). There every
     celebration is its own card with its own reactions.
   - A single-post link always works for a visible post.
4. **Home preview** (3 slots):
   - the newest human post;
   - the newest system item (a digest or a single celebration);
   - the next newest item of either kind not yet shown.
   - Fewer slots if nothing qualifies.
   - Ordered by time.
5. **Pagination.** Keyset `(sort_at, sort_kind, sort_id)`. Digests use the
   period's max time.
   - The interleave cap is applied within the page, so the order is
     deterministic for a given dataset and page size.
   - The tests pin exact sequences.

Reaction counts are never a sort input.

## 9. Integration points (files)

| Area | Files |
|---|---|
| DB | `supabase/migrations/2026121?0001_campus_wins_foundation.sql` (1A-1), later 1A-2/1A-3/1A-4 files; `supabase/tests/v20_campus_wins_foundation.test.sql`, `v21_recognition_sync`, `v22_notifications`, `v23_celebrations_feed_v3` |
| BFF | 1A-1: none. 1A-2: `functions/api/staff/rewards/process.js`, new `functions/api/staff/recognition/{health,retry}.js`, `functions/lib/authorization.js`. 1A-3: `functions/api/me/notifications/*`, `functions/lib/route-auth.js`. 1A-4: `functions/api/public/campus-wins/*`, `functions/api/me/recognition-settings.js`, `functions/api/public/features.js` |
| Frontend | 1B: `index.html`, `assets/app.js`, `assets/data-access.js`, new `assets/notifications.js`, `assets/staff.js`, `assets/app.css`; Staff Desk health line in 1A-2 |
| Ops | `scripts/student-accounts.mjs features` (new flag keys, 1A-2), `scripts/db-backup.sh` + `tests/frontend/backup-excludes.test.mjs` |

## 10. Approved synchronization requirements (acceptance criteria for 1A-2)
| # | Requirement | Design | Required tests |
|---|---|---|---|
| R1 | Consistent authoritative reads | Per account, the desired state is computed by **one SQL statement**: entitlements, the period's latest `processed` event, the reference snapshot's links and the account status are all read from one snapshot. Under `READ COMMITTED`, a single statement sees one consistent snapshot. The reward engine commits entitlements and its `processed` event atomically (same transaction, `arena.rewards` lock), so the statement sees either before or after a processing, never a mix | Two-connection M2 test: hold `process_rank_rewards` (reconcile) open mid-transaction while the sync runs, and assert the sync records the pre-commit state. After commit, the next run records the post-commit state. Repeat for `revoke_cosmetic_entitlement` and for `approve_level_row_links` on the reference snapshot |
| R2 | Concurrent synchronization | Private run lock (one writer). Unique keys: achievement `(account, period)`, post `source_achievement_id`, open notification group. Achievement upsert with compare-and-set on `revision`. No reward or publication lock is ever taken | Cron and immediate sync started together: one waits or returns busy; no duplicate post or notification; final state equals a single run. Assert (via `pg_locks`) that reward processing is never blocked by a running sync |
| R3 | Post-commit execution | `POST /api/staff/rewards/process` calls `run_recognition_sync()` as a **separate RPC after** `process_rank_rewards` has returned. Its failure or timeout changes only the `recognition` field (`deferred`) | M2: a sync forced to fail still yields 200 for the grant with `deferred`; entitlements and publication unchanged |
| R4 | Revocation and consent before the next sync | `recognition_visible()` includes the live entitlement check, consent, status, achievement state and historical rule; used by every read path | pgTAP/M2: revoke without running the sync, then the post is absent from the feed, home preview data, single post (404), notification payload (`available:false`, no link) and Mine view (state `withdrawn`). Same for consent off and suspension |
| R5 | Recovery and retries | `recognition_work` stores `input_hash` of the desired state. A **changed** desired state resets attempts. 8 failures → `stalled`. `retry_recognition_work(ref)` and `reconcile_recognition(period_key)` (admin AAL2, audited) re-run units | Failure injection to `stalled`; an authoritative change after stalling is processed; audited retry succeeds; nothing is dropped |
| R6 | Historical cutoff | Classification from `reward_periods.created_at` vs a forward-only cutoff (§3.5); publication also needs `auto_celebrations.enabled_at` | Grants just before and after the cutoff; a transaction straddling the cutoff → historical; late commit after activation of an old period → historical; a new period processed while the sync is down → new; cutoff moved backward → refused |
| R7 | Operational efficiency | The diff joins indexed keys: entitlements PK and `cosmetic_entitlements_period_idx`; achievements unique `(account, period)`; new partial index on `reward_events (period_id, id desc) where event_kind = 'processed'`. ≤ 200 units per run. No high-water mark: the diff covers all pairs, so convergence is guaranteed. Measured cost is recorded in the PR | `explain analyze` on a 10 000-entitlement fictional fixture: diff < 200 ms, no sequential scan over `reward_events`; repeated runs over unchanged data write nothing; convergence after a simulated paused period |
