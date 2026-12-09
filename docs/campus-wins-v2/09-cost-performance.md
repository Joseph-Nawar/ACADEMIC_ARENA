# 9. Infrastructure cost, performance, analytics and configurability

## 1. Cost: $0 additional
| Resource | Used today | Added | Limit (free tier, as documented in `docs/architecture/free-tier-v1.md`; re-check before launch) |
|---|---|---|---|
| Cloudflare Pages Functions | BFF | ~6 new routes | 100 000 requests/day |
| Supabase Postgres | 18 migrations | ~10 small tables | 500 MB database |
| `pg_cron` | 2 jobs (every-minute credential-sync prune, daily history purge) | 2 jobs (5-min recognition sync, daily notification retention) | included; see §7 |
| Supabase Auth | unchanged | none | — |
| Realtime, Edge Functions, Storage, KV, Queues, D1, push, email | not used | **not used** | — |

There are no paid APIs, no AI generation, no external notification service and
no new accounts or subscriptions.

## 2. Request budget (assumption: 300 active students/day, 20 min visible each)
| Source | Requests/day |
|---|---|
| Notification summary poll (120 s while visible) | 300 × 10 = 3 000 |
| Refocus checks | ~1 500 |
| Feed/home preview loads | ~2 000 (anon + students) |
| Reactions, reads, settings | ~1 500 |
| Engagement beacons (batched, ≤ 1 per page view) | ~3 000 |
| **Total added** | **≈ 11 000** (≈ 11 % of the daily Functions allowance) |

Mitigations if it grows:
- the summary call piggybacks on the existing session check;
- the poll interval comes from config;
- polling stops after 15 minutes without input.

## 3. Storage
- Notifications: ~200 B/row. 300 students × 20 per week × 13 weeks (90-day
  retention) is about 78 000 rows, ≈ 16 MB with indexes.
- Achievements, history and reaction ledger: < 5 MB per year.
- Engagement aggregates: < 2 MB per year.
- `recognition_work` holds only failing units (normally empty).

## 4. Performance
- Indexes:
  - feed by `published_at desc, post_id` (new);
  - notifications by `(recipient, updated_at desc)`;
  - open-group partial unique;
  - `recognition_work` primary key (tiny).
- The projection stays `security definer` SQL with lateral `public_character`.
  The consent check adds one primary-key lookup per post (≤ 30 per page).
- Sync: one set-based diff per run, then ≤ 200 units, each in its own
  subtransaction. Normal volume is ≤ 30 changed achievements per publication
  week.
- Reaction trigger: two primary-key inserts plus one upsert. It is bounded
  by the new reaction rate limit.

## 5. Analytics (first-party, privacy-conscious)

**Principles:**
- no third-party scripts or cookies;
- no per-person event log leaves the database;
- counts are aggregated by day;
- uniques are computed from keyed hashes that rotate daily and are deleted after 2 days;
- reports suppress cells smaller than 5.

**Mostly derived from existing tables, so no tracking is needed:**

| Metric | Source |
|---|---|
| Manual student submissions; unique and repeat authors | `campus_wins_submissions` where `source_kind='student'` |
| Unique reactors; post reaction coverage (% of posts with ≥ 1 reaction within 7 days) | `campus_wins_reactions`, `reaction_notice_ledger.first_reacted_at` |
| Time to first reaction | `min(first_reacted_at) - published_at` per post (median by source) |
| Moderation turnaround | `moderated_at - created_at` |
| Opt-ins/outs | counts of `auto_celebrate`, invitation accept/decline, notification preferences (and audit events for changes) |
| Weekly prompt conversion | submissions with `prompt_id` ÷ students who saw the prompt (R2) |

**Needs instrumentation:** unique Campus Wins visitors and home-to-feed
discovery.
- New `POST /api/public/engagement` with event names allowlisted
  (`wins_view`, `home_preview_view`, `home_to_feed`, `prompt_view`) and a
  `source` enum. There are no free-form fields.
- Signed-in students: the uniqueness key is
  `HMAC(daily_salt, account_id)`, stored in
  `engagement_daily_uniques(day, metric, key)` for 2 days, then rolled into
  `engagement_daily(day, metric, segment, count)`.
- Anonymous visitors: counted as views only, with no unique tracking, no IP
  storage and no fingerprinting.

**Primary success metric (D9):** unique students voluntarily submitting
their own wins (`source_kind = 'student'`), per week and per month. Targets
are set only after a real baseline exists.

**Never equate automation with engagement:** every metric is split by
`source_kind`. Organic engagement is measured on `student`, `staff` and `peer`
posts and on reactions by students. System posts are reported separately
("celebrations reacted to").

**Existing baseline:**
- a legitimate baseline can be read in production with aggregate-only,
  read-only SQL run by the owner (counts of submissions by status, reactions,
  distinct reactors and authors, weekly);
- the output is numbers only, and no rows are exported;
- the last recorded state was 0 submissions and 0 posts (2026-11-23), so the
  practical baseline is "near zero";
- no visit data exists to compare discovery against.

## 6. Commercial configurability (without multi-tenancy)
Move EUE-specific constants into configuration, one at a time, as each feature
touches them:

| Constant today | Where | Becomes |
|---|---|---|
| 7-day window, one pending | `submit_campus_win` | `recognition_config` |
| templates and categories | check constraints, `campus-wins.js`, `app.js`, `index.html` | `campus_win_templates` table (key, category, active, sort) feeding constraints via FK; copy and art stay in the frontend bundle keyed by template |
| levels 4/5/6, top 10 | level-only tables | unchanged now (publication schema); documented as a limitation |
| reward tiers | `rank_reward_rules` | already data-driven |
| academic calendar / periods | `canonical_period_key(year, label)` | unchanged; `recognition_config.celebration_cutoff` per period |
| EUE copy and branding | `index.html` | unchanged (UI must be preserved); later, a build-time brand file |
| visibility scope | public feed | `recognition_config.feed_visibility` (`public` / `signed_in`). Default `public` matches today |
| feature availability | flags | `feature_flags` |

## 7. `pg_cron` resource check
- Supabase Free already runs our two jobs (`202611160009`). The new 5-minute
  job adds 288 rows/day to `cron.job_run_details`; the existing daily purge
  keeps 2 days (≈ 600 rows).
- Each run: one private run lock, one set-based diff (milliseconds at our scale), and
  usually zero units. It uses one background connection for well under a
  second, so it is far below the default `cron.max_running_jobs` (32) and the
  Free-tier connection limit.
- It is skipped entirely while `recognition_intake` is off (a single flag read).
- **To verify at gate G4 (read-only, owner):**
  `select jobname, schedule, active from cron.job;` and
  `select jobid, status, max(end_time - start_time) from cron.job_run_details where start_time > now() - interval '1 day' group by 1,2;`
  The hosted cron settings were not queried in Phase 0.1 (no hosted access).
- If a paused project skips runs, the next run catches up. The diff is state-based.
