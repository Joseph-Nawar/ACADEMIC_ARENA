# 1. Current-state audit

Legend: **[C]** confirmed by reading code or running a command on
2026-12-08; **[D]** taken from a committed document and not re-verified;
**[I]** inferred.

## 1. Repository and release baseline

| Item | Finding |
|---|---|
| Repository | `Joseph-Nawar/ACADEMIC_ARENA` (the product, not the landing site) **[C]** |
| Main checkout | `/Users/nawar/Downloads/ACADEMIC_ARENA` on `main` at `9175405`, **19 commits behind** `origin/main`; only `.DS_Store` untracked **[C]** |
| `origin/main` | `04bd5b7` = PR #23 merge, Release A (public character sync). No open PRs **[C]** |
| Active release line | `release/character-studio-v1` at `a85fe3c` (local), **96 commits ahead** of `origin/main`, 0 behind. 6 commits not pushed (`origin` is at `ca25abd`). It contains every Release B commit (`release-b/character-studio-v2`, B1–B3) and all art branches (`art/illustrated-intake`, `art/roster-intake`, `art/hybrid-pilot`) linearly **[C]** |
| Release worktree | `.worktrees/hybrid-pilot`, **dirty**: 2 docs (`character-studio-v1-release.md`, `release-b-deploy.md`, a catalogue count 339 → 367). Last commits are today's staging-acceptance fixes. Not touched by this work **[C]** |
| Other worktrees | `.worktrees/roster-intake` (`art/roster-intake`, contained in the release line); six worktrees on `/Volumes/JOSEPH` are *prunable* (volume not mounted) **[C]**. Not pruned. |
| What "Character Studio V2" is in git | Two names refer to one release: the Release B engine (`release-b/character-studio-v2`) plus the owner-frozen studio, "Character Studio V1" (tag `checkpoint/character-studio-v1` → `c526f1e`). Both ship together from `release/character-studio-v1` **[C]** |
| Production | Frontend deployment `90bc8e06…` = commit `04bd5b7` (Release A); DB `jhukafyrdredfkzyzggw` has 16 migrations, latest `202611230001`; `202611270001` and `202611280001` **absent**; `character_studio_v2`/`cosmetic_rewards` do not exist there yet. Pages uses direct upload (a merge deploys nothing) **[D]** `character-studio-v1-release.md` §3, dated 2026-12-08 |
| Staging | Release B + V1 staging acceptance "executed 2026-12-08"; the result section (§2) is still a placeholder in the committed doc **[D]**. The worktree's uncommitted edits record a staging catalogue count of 367 **[C]** |
| Conclusion | **Character Studio V2 is not deployed to production.** Its two migrations are pending there, and its switches will start off. Campus Wins V2 depends on Release B schema (`show_on_campus_wins`, `public_campus_wins_v2`, rewards), so it cannot branch from `origin/main` today **[C/I]** |

### Migration history (append-only, 18 files) **[C]**

```
202611160001…009  M2 identity, sessions, lifecycle, MFA, credential sync (+ pg_cron jobs)
202611170001      M3 publication + Campus Wins RPCs (submit/moderate/react)
202611180001      level-only boards (published_level_rows, release_label)
202611190001      V1.2 student switches, private row links, opt-in avatars
202611200001-003  reviewed default characters; login limiter; diagnostics
202611230001      Release A publication state          ← production stops here
202611270001      Release B: V2 characters, rewards, Campus Wins consent   (pending in prod)
202611280001      3D character library allowlists                          (pending in prod)
```

Campus Wins V2 migrations must be numbered after `202611280001` and depend on
both pending files.

### Test baseline (this worktree, `a85fe3c`)

| Suite | Result |
|---|---|
| `npm test` | **183/183 pass** **[C]** |
| `npm run test:security` | 4/4 pass **[C]** |
| `npm run check:security` | production build, secret and public-field scans pass **[C]** |
| `npm run test:browser` (Chromium desktop + mobile) | **PASS** **[C]** |
| pgTAP | 14 files, plans sum to **558**; last recorded 558/558 **[D]** (progress 2026-12-03). Not run: starting the local Supabase stack shares Docker containers with the release worktree, which is mid-acceptance |
| Live M2/M3 suite | last recorded 50/50 **[D]**; not run, for the same reason |
| Known unrelated issues | WebKit run flaky (`progress.md` 2026-12-07); CI once hung on `v12-student-accounts` and passed on rerun **[D]** |

## 2. Campus Wins: schema and relationships **[C]**

```
app_private.accounts ─1:n─ app_private.campus_wins_submissions ─1:1─ public.campus_wins_public
        │                         │ (owner_account_id, template_key,        (post_id PK/FK, template_key,
        │                         │  status, public_author_name,             public_author_name, avatar_* snapshot,
        │                         │  approved_avatar_* snapshot,             published_at, heart/clap/fire_count)
        │                         │  moderated_by/at, moderation_reason_code)
        └─1:n─ app_private.campus_wins_reactions (post_id → submissions, owner_account_id, reaction_key,
                                                  PK (post_id, owner_account_id))
public.student_avatar_configs: show_on_leaderboard, show_on_campus_wins (+ _changed_at), active_look, v2_config
```

- Defined in `202611160001` (tables, RLS forced), extended in `202611170001`
  (RPCs), `202611270001` (consent projection, anon `select` revoked),
  `202611280001` (character-key allowlists widened).
- `template_key` is a **check constraint** on both tables:
  `top3 | workshop | project | helped`. The same list appears in
  `submit_campus_win`, `functions/lib/campus-wins.js` (`TEMPLATE_CATEGORIES`),
  `assets/app.js` (`templates`) and `index.html` (composer `<select>`).
- `status`: `pending | approved | rejected | hidden | removed`.
- Check: `status = 'approved'` requires `moderated_at`, `public_author_name`,
  `approved_avatar_key` and `approved_avatar_family`. Release B stopped
  *reading* the look columns but this constraint still requires them.
- Trigger `campus_wins_public_requires_approval`
  (`app_private.assert_public_campus_win`): a public row must match an
  approved submission, including the avatar snapshot.

## 3. Workflows **[C]**

| Flow | Implementation |
|---|---|
| Submit | `POST /api/me/achievements` → `public.submit_campus_win(p_template_key)`. Requires `campus_wins.submit` (student role, `student_sign_in` on, active, password changed), an approved `public_display_name` (AAW03); locks the account row; refuses a second pending (AAW01) and any submission in the last 7 days (AAW02); audits `campus_wins.submitted` |
| Own history | `GET /api/me/achievements` → `my_campus_wins()`: last 10; `removed`/`hidden` shown as `not_shown` |
| Moderate | Staff Desk → `GET /api/staff/campus-wins/pending`, `…/history?status=`, `POST …/[id]/moderation` → `moderate_campus_win`. `campus_wins.moderate` = moderator or admin + AAL2 (BFF `hasServerPermission` and DB `has_permission`). Transitions: pending→approved/rejected; approved→hidden/removed; hidden→approved/removed. Approve copies name + look snapshot and inserts `campus_wins_public` with current reaction counts; hide/reject deletes the public row; remove also deletes reactions. Every decision audited (`campus_wins.<decision>`) |
| React | `PUT /api/public/campus-wins/[id]/reaction` (student, same-origin + CSRF) → `set_campus_win_reaction`: locks the public row, refuses own post (AAW06), toggles: same key removes, other key replaces, counts maintained on `campus_wins_public` |
| Own reactions | `GET /api/me/campus-win-reactions` → `my_campus_win_reactions()` (last 200) |
| Public feed | `GET /api/public/campus-wins?category=` → `public_campus_wins_v2(p_templates)`: approved + author active; look only via `app_private.public_character(account, 'campus_wins')` (author consent `show_on_campus_wins`, `avatar_personalization` on, V2 only if `character_studio_v2` on); 60 newest; no pagination. Fallback if the RPC is missing: neutral figures from the legacy table |
| Rate limits | Only the submission rules above. Reactions are not rate-limited beyond auth **[D]** progress 2026-11-17 |
| Suspension | `suspend_student_account` changes account status; posts disappear from the feed because the projection joins `status = 'active'`. Post rows are untouched (restored on reactivation) |
| Name | Feed shows `campus_wins_public.public_author_name`, a snapshot at approval; a later staff-approved rename does not propagate (gap noted in the B2 design note) |
| Deletion | `accounts` delete cascades to submissions, reactions and public rows |

## 4. Reusable, extend, new

### 4.1 Reuse directly
- Session/CSRF (`functions/lib/route-auth.js` `requireStudent`/`requireStaff`,
  `csrf.js`), `rpcFailure` error mapping, `jsonResponse` (`no-store`, `Vary: Cookie`).
- `app_private.has_permission`, `role_permissions`, `audit_events`.
- `app_private.public_character(account, surface)`: the single consent gate.
- `public_campus_wins_v2` pattern (security-definer projection, no ids leaked
  except the post UUID).
- Reactions table and toggle semantics; Staff Desk moderation panel (`assets/staff.js`).
- Reward engine (§5); `pg_cron` (already used for pruning, Supabase Free).
- Shared renderer `window.AcademicArenaAvatarRenderer.render(config, {context, backdrop, sticker, title, decorative})`
  (`assets/avatar-v2/render.js`, illustrated mode via `renderer.illustrated.supports`),
  used by `setV2Art` in `assets/app.js` for the board and win cards; neutral
  fallback `assets/avatar-v2/illustrated/neutral/{full,portrait}.webp`.
- Non-blocking celebration card `#v2-celebrate` (B3), with confetti disabled
  under reduced motion, focus return and a polite live region (`#v2-announce`).
- `visibilitychange`/`pageshow` refresh pattern in `assets/app.js` start().

### 4.2 Extend
- `campus_wins_submissions`: source kind, source event, tier, system authorship.
- `submit_campus_win`: count only student-authored rows for limits.
- `set_campus_win_reaction`: rate limit; notification hook via a trigger on `campus_wins_reactions`.
- Feature switches: today one column per switch in `student_feature_controls`
  plus three functions to replace per new switch.
- `public_campus_wins_v2`: source kind, celebration fields, pagination, single-post read.

### 4.3 Genuinely new
- Recognition sync (state-based diff of entitlements → achievements, with retry bookkeeping; 02 §3).
- Notifications store, grouping, preferences, unread state.
- Engagement counters (none exist: only `audit_events`).
- A single-post deep link (there is no URL routing; `showPage()` is in-memory).
- Configuration table for limits and calendars.

### 4.4 Infrastructure that does not exist (confirmed absent)
No notification table, toast service, WebSocket/Realtime use, push, analytics,
email sending, Cloudflare KV/D1/Queues/Cron Triggers, or URL router.
Toasts are per-feature `role=status` paragraphs (`#v2-toast`, `#wins-status`).

### 4.9 Blockers for automatic posts in today's code
1. `submit_campus_win`'s 7-day and one-pending checks count **all** submissions
   of the owner: a system post would block a student from sharing their own win.
2. The `approved` check constraint needs `approved_avatar_key/family`, which a
   system post has no reason to set (and must not: no look snapshot).
3. `assert_public_campus_win` compares those snapshot columns too.
4. `template_key` allowlists are check constraints (drop/add in a new migration).
5. `campus_wins_public.public_author_name` is a snapshot; a celebration must
   follow the same rule as student posts (decision D6).

## 5. Reward and publication engine **[C]**

| Concept | Implementation |
|---|---|
| Publication | `public.published_leaderboard_snapshots` (versioned, one current via unique partial index, `release_label`, `board_format='level_only'`, `first_published_at`). `publish_level_leaderboard_snapshot` publishes or **rolls back** (re-current an older version) under `lock_leaderboard_publication()`; `withdraw_current_leaderboard` sets `revoked_at`. Rows: `public.published_level_rows` (30 = 3 levels × 10) |
| Verified identity | `app_private.published_level_row_links` (snapshot, level, position → account), replaced atomically per snapshot by AAL2 admin (`approve_level_row_links`), usernames only, never names |
| Qualification | `app_private.rank_reward_rules`: Elite ≤ 10, Podium ≤ 3, Champion = 1. **Cumulative**: rank 1 earns champion + podium + elite. Only `earnable` collections; student role required; **account status is not a condition** (suspended students keep earning) |
| Earning period | `app_private.reward_periods.period_key`, canonical `<year>:<label>` (e.g. `2026-27:week-5`) via `canonical_period_key`; `reward_period_snapshots` binds each publication to one period, so republish/rollback/correction stay in the same period |
| Achievement identity | PK `cosmetic_entitlements (account_id, collection_key, period_id)` |
| Granting | `process_rank_rewards(snapshot, period_key, label, mode, expected_changes)`: AAL2 admin, `cosmetic_rewards` on, live publication only, preview-confirmed change count (AAR06), publication lock + advisory lock `arena.rewards`, per-account `lock_character` in fixed order. `grant` never revokes; `reconcile` regrants and revokes (`result_corrected`) and applies equipped fallbacks |
| Manual revocation | `revoke_cosmetic_entitlement(username, collection, period, reason)`, works with the switch off. Note: it takes `lock_character` but **not** the `arena.rewards` advisory lock **[C]** |
| History | `reward_events` append-only (statement trigger refuses update/delete/truncate), kinds `granted`, `regranted`, `revoked`, `equipped_fallback`, `processed`, with `target_account_id`, `period_id`, `collection_key` |
| Transaction boundary | Publication, link approval and reward processing are **separate staff transactions**. Publishing grants nothing. Rewards are processed later and explicitly |
| Staff UI | Staff Desk → Verified rewards (`assets/staff.js` ~L557): publication picker, preview (aggregate counts only), grant/reconcile, period history (`list_reward_periods`) |
| Rollback effect | Rolling back a publication changes nothing in rewards until a staff `reconcile` on the now-live snapshot **[C]** |

**Answer to "do existing records give durable event semantics?"** Yes for
individual rank achievements: each `reward_events` row is durable, ordered by
`id`, immutable and produced only by trusted AAL2 paths. Missing: (a) a
consumer cursor that is safe against out-of-order commits (identity values are
assigned before commit, and manual revocation does not take the rewards lock),
and (b) a per-consumer processing state. Revision 0.1 solves both without
any event cursor: a state-based sync over `cosmetic_entitlements` (02 §3),
without touching the reward functions or their transactions.

## 6. Frontend and navigation **[C]**

- `index.html`: rail nav (Leaderboards, Campus Wins, My Character
  `data-requires-student`, Staff Desk, How it works); topbar has account entry
  and profile chip. Home = `#page-leaderboard`; it already ends with a
  `.wins-sneak` promo (button `#see-wins`), which is the natural slot for the
  home preview.
- Campus Wins page `#page-wins`: category filters (all/academic/consistency/
  community), composer `#composer-backdrop` (template select only), pending
  panel, `#wins-feed` rendered by `renderWinCard()` in `assets/app.js` with
  `textContent` only (no HTML injection), reactions with optimistic counts
  and a full reload after each reaction.
- Studio: `assets/studio-v2.js` (dirty state `#v2-dirty`, `#v2-celebrate`
  unlock card, localStorage for demo state and "new items").
- Staff Desk: `assets/staff.js` (publication, board characters, links,
  rewards, accounts, moderation).
- Session/state events: `arena:session`, `arena:v2-saved`; features from
  `GET /api/public/features` → `public_feature_state_v2()`.
- CSP: `script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'`
  (`public/_headers`): inline SVG strings only, no `data:` images.
- Arena Pass: build switch `ARENA_CONFIG.arenaPass = false`; XP off **[D]** `arena-pass-freeze.md`.

## 7. Metrics today
None beyond `app_private.audit_events` (actions such as `campus_wins.submitted`,
`campus_wins.approved`, `rewards.processed`) and reaction/submission
timestamps. No page or visit instrumentation exists. Last recorded production
usage: **0 submissions, 0 public posts** on 2026-11-23 **[D]**; current
counts were not queried (read-only hosted access needs the owner's keychain;
see 10 §B).
