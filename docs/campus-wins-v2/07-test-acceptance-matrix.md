# 7. Test and acceptance matrix

Layers: **P** = pgTAP (`supabase/tests/`), **M** = live BFF + Auth integration
(`tests/m2/`), **U** = node unit/contract (`tests/frontend/`), **B** = Playwright
(`tests/browser/`, Chromium desktop + mobile, WebKit where stable),
**S** = hosted staging acceptance script (fictional fixtures), **R** = existing
suites unchanged (regression).

## 1. Risk-focused matrix

| Risk / behaviour | P | M | U | B | S | Phase |
|---|---|---|---|---|---|---|
| Sync is idempotent: running it twice records nothing new; no reward/publication table is written | ✓ | | | | | 1A-2 |
| A failing sync unit does not affect `process_rank_rewards` or the publication; grant API still 200 with `recognition:"deferred"` | ✓ | ✓ | | | ✓ | 1A-2 |
| Sync: grant → earned; reconcile upgrade → same achievement upgraded; downgrade; revoke; regrant restores the same post id | ✓ | ✓ | | | ✓ | 1A/1B |
| Rank 1 (3 entitlements in one transaction) → one achievement, one notification, one post | ✓ | ✓ | | | ✓ | 1A/1B |
| Concurrent syncs (cron + BFF) → second returns busy; account held by `lock_character` is skipped, picked up next run (two-connection M test) | | ✓ | | | | 1A-2 |
| Late commit: a revocation committed after a sync read is applied by the next run | | ✓ | | | | 1A-2 |
| `least(entitled, reference)` tier, `needs_review` on unparsable reason code, `reconcile_suggested` | ✓ | | | | | 1A-2 |
| Historical rule from `reward_periods.created_at` vs forward-only cutoff; straddling transaction and late commits classified correctly; flag enabled later never publishes earlier periods (02 §10 R6) | ✓ | | | | ✓ | 1A-2/1A-4 |
| Manual revocation racing a reconcile converges to the entitlement state | | ✓ | | | | 1A |
| Bounded retries: SQLSTATE recorded, backoff, stops at max attempts, retry RPC audited | ✓ | | | | | 1A |
| Publication rollback alone changes no achievement until reconcile | ✓ | | | | ✓ | 1A |
| `submit_campus_win` limits ignore system posts; still enforce student limits under concurrency | ✓ | ✓ | | | | 1A |
| Student approval still requires the look snapshot until D6; system posts never carry one | ✓ | | | | | 1A |
| Historical periods (before `celebration_cutoff`) never auto-published | ✓ | | | | ✓ | 1B |
| `auto_celebrate` off → no post (invitation instead); accept publishes that achievement, later ones automatically; withdrawal hides all system posts on next read; re-consent shows only new posts; explicit restore brings back valid earlier ones (D2) | ✓ | ✓ | | ✓ | ✓ | 1B |
| `show_on_campus_wins` off → neutral figure on celebrations too | ✓ | ✓ | | ✓ | | 1B |
| Suspended author: invisible everywhere; no notifications created | ✓ | ✓ | | | | 1B |
| Single-post endpoint returns the same 404 for every hidden reason | ✓ | ✓ | | | | 1A |
| Anon/student privileges on every new table and function (`has_table_privilege`, `has_function_privilege`) | ✓ | | | | | all |
| `search_path = ''` and `security definer` on every new function (catalog query test) | ✓ | | | | | all |
| Notification isolation: B cannot read/mark A's items; no oracle | ✓ | ✓ | | | | 1A |
| Reaction toggling ×10 / emoji switch / remove+re-add → count stays 1 per reactor | ✓ | ✓ | | ✓ | | 1A/1B |
| Self-reaction never notifies; suspended reactor not counted on read | ✓ | | | | | 1A |
| Notification grouping: one open group per post; reading starts a new group | ✓ | | | | | 1A |
| Payloads contain no names/usernames/emails (JSON key allowlist test on BFF output) | | ✓ | ✓ | | | 1A |
| Retention cron deletes expired notifications only; ≤ 200 per recipient | ✓ | | | | | 1A-3 |
| Source-specific constraints: student truth table identical to old check; system/staff/peer rules; limits ignore non-student posts | ✓ | | | | | 1A-1 |
| Feed balance: digest threshold, interleave cap, keyset stability, preview slot rule (exact sequences) | ✓ | ✓ | | | | 1A-4 |
| Flags: owner-only setter, audited; each flag independent; public state shows only public flags | ✓ | ✓ | ✓ | | | 1A |
| CSRF/same-origin required on every new mutation (403 without token) | | ✓ | | | | 1A |
| Staff health/retry need admin AAL2 (AAL1 admin → 403) | | ✓ | | | | 1A |
| Feed pagination stable under inserts; limit ≤ 30 enforced | ✓ | ✓ | | | | 1A |
| Home preview: hidden when flag off (DOM identical to today); reactions update in place | | | ✓ | ✓ | | 1B |
| New-content dot appears/clears; cross-device via server cursor | | ✓ | | ✓ | | 1B |
| Celebration pop-up shown once per achievement across two browsers; deferred while `#v2-dirty` or a dialog is open | | | | ✓ | ✓ | 1B |
| Reduced motion: no confetti/animation (emulated `prefers-reduced-motion`) | | | | ✓ | | 1B |
| Accessibility: axe-core scan (vendored, no network), keyboard-only flows for bell/panel/reactions/composer | | | | ✓ | | 1B/2 |
| Polling: only when visible and signed in; ≥ 60 s; stops on sign-out | | | ✓ (fake timers) | ✓ | | 1B |
| No `innerHTML` with server data in wins/notification code paths (static test like `ui-contract`) | | | ✓ | | | 1B/2 |
| Description XSS / bidi / URL corpus rejected at DB and BFF; rendered as text | ✓ | ✓ | ✓ | ✓ | | 2 |
| Balancing: ≤ k consecutive system posts; deterministic order | ✓ | | | | | 2 |
| Peer nomination limits, self-nomination, decline invisibility | ✓ | ✓ | | ✓ | | 3 |
| Group post shows only consenting recipients | ✓ | ✓ | | ✓ | | 3 |
| Analytics: minimum cell size; no per-student rows leave the DB | ✓ | ✓ | | | | 1B/3 |

Synchronization acceptance R1–R7 (consistent reads, concurrency, post-commit, read-time revocation on every surface, recovery, cutoff, efficiency) are specified with their tests in 02 §10.

## 2. Character Studio V2 regression set (run on every slice)
- `tests/browser/v2-character-studio.spec.mjs`, `v2-roster-studio`,
  `v2-illustrated-wardrobe`, `v2-final-rc`, `b2-character-server`,
  `v17-public-character`, `board-characters`;
- `npm run test:visual` (renderer layer checks);
- pgTAP `v18`, `v19`; M2 `v18-character-v2-rewards`;
- the staging acceptance script steps for rewards and studio.
- A Campus Wins change must not alter `assets/avatar-v2/**` (a CI diff guard
  for Phase 1 PRs; any renderer change goes to a separate, owner-approved PR).

## 3. Migration tests
- Fresh reset: `npm run supabase:reset` applies all migrations.
- Upgrade path: restore a fictional dump taken at `202611280001` (with
  existing student posts, reactions and pending submissions), apply new
  migrations, then check that counts are unchanged, existing posts are
  `source_kind='student'`, the feed is identical, and pending submissions can
  still be moderated.
- Ownership: the read-only query from the deployment runbook shows
  `postgres` only.
- `scripts/hosted-sql.mjs` guard parses the new function bodies (dollar quotes).

## 4. Performance tests
- Fictional load fixture: 2 000 accounts, 20 000 posts, 200 000 reactions,
  100 000 notifications.
- `explain analyze` budgets:
  - feed page < 50 ms;
  - single post < 10 ms;
  - summary < 10 ms;
  - full sync diff over 10 000 entitlements < 200 ms; 200 recorded units < 2 s;
  - reaction with notification trigger < 20 ms.
- These run locally only and never against hosted databases.

## 5. Gates
- **Per PR:**
  - `npm test`;
  - `npm run test:security`;
  - `npm run check:security`;
  - `npm run test:browser`;
  - pgTAP;
  - `npm run test:m2:local`;
  - V2 regression set.
- **Before staging:** the full CI set plus WebKit and the upgrade-path test.
- **Before production:**
  - staging acceptance with fictional fixtures;
  - owner review;
  - university approvals (10 §C).
