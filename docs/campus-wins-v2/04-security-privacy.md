# 4. Security and privacy model

Nothing here relaxes an existing control. Every new privileged path copies an
existing, reviewed pattern.

## 1. Authorization matrix

Roles: **Anon** = no session; **Student** = active student, `student_sign_in`
on, password changed; **Susp.** = suspended account (sessions revoked at
suspension, so any request is effectively Anon); **Mod** = moderator AAL2;
**Admin** = admin AAL2; **Sys** = `pg_cron` / database owner (recognition sync).

| Operation | Anon | Student | Susp. | Mod | Admin | Sys |
|---|---|---|---|---|---|---|
| Read feed / single post / latest timestamp (projection) | ✓ | ✓ | as Anon | ✓ | ✓ | — |
| See own posts incl. pending/withdrawn (`my_campus_wins`) | — | own | — | — | — | — |
| Submit student win | — | own, limits | — | — | — | — |
| React | — | not own post | — | — | — | — |
| Moderate student/staff/peer posts | — | — | — | ✓ | ✓ | — |
| Hide/remove system post | — | — | — | ✓ | ✓ | — |
| Withdraw/restore system post | — | — | — | — | — | ✓ (sync only) |
| Notifications read/mark | — | own only | — | own | own | — |
| Recognition settings | — | own | — | — | — | — |
| Process rewards (existing) | — | — | — | — | ✓ | — |
| Run recognition sync now (`run_recognition_sync`) | — | — | — | — | ✓ | ✓ |
| Accept/decline celebration invitation | — | own | — | — | — | — |
| Recognition health / retry | — | — | — | — | ✓ | — |
| Set feature flags / config | — | — | — | — | config only (audited) | flags: owner only |
| Staff recognition (R2) | — | — | — | ✓ | ✓ | — |
| Nominate peer (R3) | — | limits | — | — | — | — |
| Accept nomination (R3) | — | recipient only | — | — | — | — |
| Engagement counters write | rate-limited, allowlisted events | ✓ | — | — | — | — |
| Engagement report (aggregates) | — | — | — | — | ✓ | — |

Enforced twice, as today: BFF (`requireStudent`, `requireStaff`,
`hasServerPermission`). Recognition health/retry and the manual sync reuse the
existing `rewards.process` (admin AAL2). R2 adds `campus_wins.recognize`
(moderator/admin AAL2). The database checks (`app_private.has_permission` (`app_private.has_permission`
plus `role_permissions` rows) stay authoritative. New permission keys are inserted in the
migration and added to `ROLE_PERMISSIONS` in `functions/lib/authorization.js`.

## 2. Existing protections reused unchanged
- `__Host-aa_session` cookie (HttpOnly, Secure, SameSite=Strict, ≤ 8 h),
  opaque BFF sessions, provider tokens encrypted (JWE) server-side.
- Every mutation: `sameOriginRequest` + `X-CSRF-Token` (`validCsrfRequest`),
  including the new read-mark and settings endpoints.
- Staff AAL2 requires both the `aal2` claim and a verified TOTP factor.
- API headers `Cache-Control: private, no-store`, `Vary: Cookie`, strict CSP;
  page CSP forbids inline script/style and `data:` images.

## 3. Database rules for new objects
- All new tables in `app_private`, RLS enabled + forced, no grants to browser
  roles or `service_role`.
- Every function: `security definer`, `set search_path = ''`, qualified names,
  `revoke all … from public, anon, authenticated, service_role` then minimal
  `grant execute`. Owner = migration owner (`postgres`); the read-only
  ownership check from the deployment runbook covers the new tables.
- Owner-only functions (`operator_set_feature_flag`, `sync_recognition`)
  have no grants at all.
- pgTAP asserts, per object, `has_table_privilege`/`has_function_privilege`
  for `anon`, `authenticated` and `service_role`, as the existing `v18` file does.

## 4. Recipient isolation
- Notification functions derive the recipient only from
  `app_private.current_account_id()`. No function takes a recipient
  parameter from the browser.
- IDs in requests are only *filters* on the caller's own rows
  (`where recipient_account_id = current_account_id() and id = any(p_ids)`).
- Payloads contain no names, usernames, reactor identities or counts of
  specific people. Only aggregate counts, kinds and the post id.
- Tests: student B cannot read, mark or infer A's notifications (equal 200
  responses with zero rows; no 403/404 oracle).

## 5. Public projection safety
- Feed, home preview, single post, My Wins and notification payloads all
  call `recognition_eligibility` and `public_character`. **Same function,
  same answer** on every surface.
- Hidden reasons (withdrawn, hidden, removed, suspended, consent off,
  revoked) all produce the same 404 or omission; no reason is leaked.
- Projection columns are an explicit allowlist (id, template, source, period
  label, optional level, public name, consented look, counts, published time).
  There are no account ids, usernames, emails, ranks beyond the template tier,
  scores, attendance or link data.
- Celebrations name only the tier (Champion/Podium/Elite) and the period, which
  are already public on the board. Level display is decision D3.

## 6. Consent
| Consent | Default | Controls | Withdrawal effect |
|---|---|---|---|
| `show_on_leaderboard` (existing) | off | look on boards | next read |
| `show_on_campus_wins` (existing) | off | look on any Campus Wins post | next read: neutral figure |
| `auto_celebrate` (new) | **off** | automatic celebrations are public | next read: every system post hidden; re-consent publishes only new ones; earlier ones only via explicit restore (D2) |
| notification categories (new) | on | in-app notifications only | future notifications suppressed; existing kept until read/expiry |
| `celebration_popups` (new) | on | personal pop-ups | immediate |

A student who has never decided sees a one-time, dismissible prompt in the
achievement notification: "Celebrate this on Campus Wins?" with **Yes, share
it** / **Keep it private**. Choosing yes sets `auto_celebrate` and publishes
that achievement; later eligible ones publish without asking (approved). No dark
patterns: equal-weight buttons, no re-prompt for the same achievement.

## 7. Revoked achievements, suspension, removal
- Revoked (correction or granted in error): post → `withdrawn`, public row
  deleted, unread achievement notification `withdrawn_at` set, no pop-up.
  The student sees in My Wins: "This celebration was withdrawn after a
  results correction." (generic copy).
- Suspended: invisible everywhere through the projection; the sync still
  records achievements (matches the reward rule) but publishes nothing while
  suspended; notifications are not created for a suspended recipient.
- Deleted account: cascades remove posts, reactions, ledger, notifications,
  achievements, settings.

## 8. Moderation and free text (Release 2)
- Descriptions: plain text, NFKC-normalized, max length from config (default
  140), the same forbidden-character set as `published_level_rows.public_name`
  (controls, bidi/invisible marks, `<>"\`{}[]|;=`, formula prefixes), and **no
  URLs** (scheme, `www.`, domain-like patterns refused). Check constraint and
  server validation; client preview mirrors it.
- Always moderated before publication; editing after approval returns the
  post to `pending`.
- Rendered only with `textContent` (the existing `renderWinCard` pattern) and
  covered by a test that forbids `innerHTML` in win/notification rendering
  code paths.
- Guided templates first; free text is optional and secondary.

## 9. Peer nominations (Release 3)
Abuse controls:
- nominator and recipient both active students;
- no self-nomination;
- ≤ 2 open nominations per nominator per week, ≤ 3 pending per recipient,
  ≤ 1 per pair per 30 days;
- template-only reason in R3.0;
- the recipient must accept privately before staff see it; a declined
  nomination is never shown or counted publicly;
- moderators see the nominator name, but the public post shows the nominator
  only if the nominator opts in;
- no public counts of nominations received.

## 10. Rate limiting
- Submissions: config window and pending limit (database-enforced).
- Reactions (new): ≤ 60 reaction writes per student per 10 min, enforced in the
  DB with a per-account counter row (same window pattern as
  `login_rate_limit_buckets`). This bounds notification churn too.
- Engagement beacons: per-session/IP bucket, 30 per minute; excess dropped
  silently.
- Notification polling: server returns `Retry-After` hints; client minimum
  interval 60 s.

## 11. Idempotency and concurrency
Summarized from 02 §3 and §7.2. State-based sync (no event to duplicate or
lose); one achievement per `(account, period)`; one post per achievement
(unique partial index); one open notification per `(recipient, group_key)`
(partial unique index); ledger PK for reactors; a private run lock
(5 s timeout), compare-and-set on achievements, and no reward or publication
lock at all (02 §10 R1–R2). Read-mark is
idempotent; `celebrated_at` is set once with `where celebrated_at is null`.

## 12. Stale and cached data
- API responses stay `no-store`. The single-post page refetches on open; the
  feed refetches on `visibilitychange` after ≥ 60 s.
- After withdrawal, a cached card in an open tab can show until the next fetch
  (≤ 2 min while visible). A reaction to it returns 404 and the card is
  removed. This is accepted and documented.
- Service workers are not used (none exist), so there is no offline cache to purge.

## 13. Audit and retention
| Data | Audit | Retention |
|---|---|---|
| flag/config changes, consent `auto_celebrate` changes, invitation answers, staff recognition, retries, moderation | `audit_events` | as today |
| achievement changes | `achievement_history` (append-only) | lifetime of account |
| `recognition_work` failure rows | deleted when the step succeeds; `stalled` kept until an admin retry | — |
| notifications | `expires_at` = created + `notification_retention_days` (90) | daily cron |
| reaction ledger | with the post | — |
| engagement counters | daily aggregates 400 days; daily unique sets 2 days | daily cron |
Backups: classify every new table explicitly in `scripts/db-backup.sh`
(include or exclude, as was done for `student_feature_controls` in V1.2) and
extend `tests/frontend/backup-excludes.test.mjs` so an unclassified table fails
the test. Short-lived engagement unique sets are candidates for exclusion;
achievements, consent settings and moderation state must be included.
