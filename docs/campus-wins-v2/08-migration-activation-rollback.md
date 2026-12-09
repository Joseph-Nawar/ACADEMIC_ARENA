# 8. Migration, activation and rollback strategy

## 1. Branching (recommendation)

Facts (01 §1):
- `origin/main` = Release A (`04bd5b7`);
- production frontend = `04bd5b7`;
- production DB lacks Release B;
- the release line `release/character-studio-v1` is 96 commits ahead, 6
  unpushed, under staging acceptance, and its worktree is dirty.

Recommendation:
1. **Do not branch feature work from `main` now.** `main` lacks the Release B
   schema that Campus Wins V2 depends on (`show_on_campus_wins`,
   `public_campus_wins_v2`, rewards).
2. **Do not branch from the release branch while it is still changing.** A
   rebase after every acceptance fix would be wasteful, and pushing a branch
   based on unpushed commits would publish them indirectly.
3. **Wait for the release PR to merge to `main`** (merge commit, per
   `character-studio-v1-release.md` §4 step 0). Then create
   `feature/campus-wins-v2-1a` from the merged `origin/main`, in a new worktree.
   This planning branch (`plan/campus-wins-v2`, docs only) can be rebased onto
   that `main` and opened as a docs PR.
4. If implementation must start before the merge, use a **local-only** branch
   from the release tip, push nothing, rebase onto `main` when the release
   lands. Migrations would be authored against `202611280001`, which is
   already final in the release branch.
5. One Campus Wins slice per PR, each merged to `main` before the next starts.
   Production deploys only from `main` through `scripts/release-production.mjs`.

## 2. Migration rules
- Append-only, timestamped after `202611280001`; never edit an applied file.
- Each migration in an explicit transaction, guarded by
  `release-production.mjs migrate --expect <file>…`.
- Additive: new tables/columns with defaults; constraint changes widen only
  (drop + add of a check constraint with a superset). Any narrowing is a
  separate, later migration after verification.
- No data backfill. Existing posts get `source_kind='student'` through the
  column default. Historical achievements are recorded privately by the
  sync as `historical` (period created before the forward-only cutoff) and are
  never notified or published. A later explicit backfill RPC (`preview_recognition_backfill(period)`
  → counts only; `apply_recognition_backfill(period, expected)` → admin AAL2,
  audited, still subject to consent) is designed but not built.
- Preflight before each production migration: encrypted backup
  (`db-backup.sh`), `backup-preflight.mjs`, read-only object-ownership query.

## 3. Activation (server-controlled, independent)

| Step | Switch / config | Visible effect | Approval |
|---|---|---|---|
| 0 | migrate 1A | none | owner |
| 1 | `recognition_intake` on, only after a verified live reward-grant cycle | none (historical achievements recorded privately, then new achievements recorded) | owner |
| 2 | `notifications` on | bell for students: moderation + reactions | owner + university notice |
| 3 | `home_wins_preview` on | home strip | owner |
| 4 | `celebration_cutoff` = start of next period; `auto_min_tier` | none yet | owner |
| 5 | `auto_celebrations` on | consenting students' celebrations | owner + university approval of public celebration wording |
| 6 | `celebration_popups` on | personal pop-ups | owner |
| 7 | `engagement_metrics` on | none (aggregates) | owner + privacy notice update |

Flags are set with the owner-only operator function through the existing CLI
(`scripts/student-accounts.mjs features … --confirm-production`, extended to the new keys).

## 4. Rollback and recovery

| Problem | Action | Data |
|---|---|---|
| Celebration shown wrongly | `auto_celebrations` off (seconds) → projection hides system posts when the flag is off | kept |
| One period wrong | `operator_withdraw_system_posts(period_key)`, audited | posts → `withdrawn` |
| Wrong reward | existing `reconcile` / `revoke_cosmetic_entitlement` → next sync withdraws automatically | — |
| Notifications noisy/wrong | `notifications` off; `operator_withdraw_notifications(kind, since)` | rows marked withdrawn |
| Sync failing | `recognition_intake` off (entitlements unaffected); fix forward; on again → the diff catches up; `stalled` units retried by `retry_recognition_work` | no loss |
| Frontend regression | Cloudflare Pages rollback to previous deployment; the old frontend keeps using `public_campus_wins_v2` (kept) | — |
| Migration defect | never revert; fix forward with a new migration; restore from the pre-migration backup only if data was damaged | — |

**Invariant:** none of these actions touches publications, links,
entitlements or `reward_events`. A Campus Wins failure can never invalidate a
leaderboard publication.

## 5. Coexistence with the Character Studio V2 rollout
- No Campus Wins V2 migration is applied anywhere until Release B is in production.
- No changes to `assets/avatar-v2/**`, studio save RPCs, catalogue tables,
  reward functions or publication functions, and **no trigger on reward
  tables** (revision 0.1). The sync only reads reward state.
- The approved gate still applies to its activation: `recognition_intake`
  stays off in production until a live Character Studio V2 reward-grant cycle
  has been verified (10 §E, gate G4).
