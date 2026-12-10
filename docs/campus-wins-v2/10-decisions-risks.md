# 10. Decisions, assumptions, risks, gates and blockers

**Final (2026-12-08).** All decisions are resolved; Phases 0 and 0.1 are closed.
No open owner decision blocks Phase 1A.

## A. Decision register

### Resolved by owner approval
| # | Decision | Resolution |
|---|---|---|
| D1 | Automatic celebrations opt-in or opt-out | **Opt-in** (`auto_celebrate` default off); one-tap private invitation when an eligible achievement is earned; later eligible celebrations need no per-item approval; preferences changeable any time |
| D10 | Minimum auto tier | **Podium and Champion** at launch (`auto_min_tier = 'podium'`); Elite supported, disabled by configuration |
| — | Historical achievements | **No automatic backfill** (periods created before the forward-only cutoff are `historical`; an explicit preview + approval backfill is designed, not built) |
| — | Arena Pass / XP | stay frozen and disabled; no hooks built |

### Resolved as ordinary engineering decisions (reversible, simplest secure option)
| # | Decision | Resolution |
|---|---|---|
| D6a | Look snapshot columns | Keep the columns. Replace the obsolete combined check with **source-specific** checks: student posts keep today's rule exactly; non-student posts must have no look. Retire the columns in a later migration after the release has run one cycle in production |
| E1 | Template allowlist mechanism | Widened check constraints plus a source↔template pairing check in 1A-1. A registry table waits for R2, when staff curate templates |
| E2 | Flag storage | New `feature_flags` table with dependencies; the existing `student_feature_controls` is not touched |
| E3 | Feed balance | Per-period digest + interleave cap + time ordering (02 §8); no popularity input |
| E4 | Reaction notification counting | Unique-reactor ledger; no decrement on toggles; new group after read (02 §7.2) |
| E5 | Celebration identity | `(account_id, period_id)`, tier = `least(entitled, reference)` (02 §2) |
| E6 | Delivery | Pull-only (summary poll 120 s while visible, refresh on focus); no Realtime or push |

### Final owner decisions (2026-12-08)
| # | Decision |
|---|---|
| D7 | **State-based synchronization.** No recognition trigger on `reward_events` (or any reward table), no inbox, and no Campus Wins writes in reward transactions. The trigger design is a documented rejected alternative (03 Appendix A). Protecting reward granting and publication outranks instant publication |
| D2 | Celebrations withdrawn by opting out do **not** return automatically on opt-in. A separate explicit **Restore my earlier celebrations** action in the Mine view restores only those still valid, non-historical and eligible under current consent; it is audited |
| D3 | No academic level on celebrations at launch; configurable (`recognition_config.show_level = false`) |
| D4 | Revoked achievements are withdrawn quietly from every public surface. The student's private history (Mine view) keeps a neutral "updated after a results correction" status. No pop-ups, public announcements or punitive wording |
| D5 | Each staff recognition needs the recipient's acceptance before publication (R2) |
| D6b | Posts show the student's **current** staff-approved display name, subject to existing visibility policies (1A-4) |
| D8 | Recognition settings live in the Campus Wins **Mine** view; Character Studio stays frozen |
| D9 | Success targets are set from real baseline data after instrumentation. **Primary metric: unique students voluntarily submitting their own wins.** Automated post volume never counts as organic engagement |
| D11 | University approval is required before activating public automatic celebrations and new engagement analytics in production (gate G5). It does not block local development, automated tests or synthetic staging verification |

The synchronization requirements R1–R7 the owner attached to the approval are
acceptance criteria for 1A-2 (02 §10).

## B. Assumptions
- The Character Studio release merges without schema changes to
  `202611270001`/`202611280001`, and is migrated to production before any
  Campus Wins V2 migration reaches production.
- Staff process rewards after each publication using `process_rank_rewards`
  (grant/reconcile). Without reward processing there are no automatic
  achievements. Notifications and the home preview still work.
- `process_rank_rewards` keeps the reason-code format
  `v<version>-<mode>-g<n>-r<n>`. A pgTAP test pins it; a change makes
  recognition fail safe (`needs_review`), never wrong.
- Rewards stay level-only, one placement per account per period (02 §2.1).
  A future multi-placement source must use one period per competition.
- Supabase Free keeps `pg_cron`; a paused project only delays the sync.

## C. Approvals outside engineering
- University: public automatic celebrations (wording, tiers, level display
  D3); notifications and first-party analytics in the privacy notice.
- Still pending from earlier releases: real identities and public display of
  chosen characters (`progress.md` owner checklists).

## D. Risks and mitigations
| Risk | L | I | Mitigation |
|---|---|---|---|
| Automatic posts bury student posts | M | M | Podium minimum; per-period digest; interleave cap; Celebrations filter keeps every card reachable |
| Opt-in keeps the feed quiet | M | M | Invitation at the moment of achievement; home preview; weekly prompts (R2); measure in Phase 4 |
| Recognition over-claims after a partial correction | L | H | `least(entitled, reference)`; `reconcile_suggested` health flag |
| Recognition affects a reward grant | L→none | H | No trigger on reward tables (D7); the sync only reads and takes no reward lock; best-effort BFF call after commit |
| Lost or duplicated celebrations | L | M | State-based diff (nothing to lose); unique post per achievement; unique open notification group |
| Historical achievements published by enabling a flag | L | H | Baseline `historical`; `enabled_at` and cutoff rules; null cutoff publishes nothing |
| Consent withdrawal not honoured | L | H | Read-time `recognition_visible` on every surface; re-check under lock before publishing |
| Stale card after withdrawal | M | L | ≤ 2 min while visible; reaction 404 removes it; `no-store` APIs |
| Notification fatigue | M | M | No per-post notifications; grouping; preferences; rate limit |
| 1A-1 constraint swap breaks existing data | L | H | Precondition guard on exact constraint text; truth-table pgTAP; upgrade-path fixture test; transaction aborts on violation |
| Character Studio regression | L | H | No renderer or studio changes; V2 regression set and path guard on every PR |
| Free-tier limits | L | L | ≈ 11 % of daily Functions requests; tiny storage; cron check at G4 |
| Long-running dependent branch | M | M | No feature branch before G1; slices merged one at a time |

## E. Character Studio V2 release gates for Campus Wins V2
| Gate | Condition | Unlocks |
|---|---|---|
| **G1** | The `release/character-studio-v1` PR is merged to `main` with a merge commit; CI green on the merge commit; `main` contains `202611270001` and `202611280001` unchanged | branch 1A-1 from `origin/main`; local Docker work once no acceptance run is using it |
| **G2** | Production migrated with both release migrations; `release-production.mjs smoke` all `ok`; the read-only check from `release-b-deploy.md` §3 passes | applying 1A-1 (and later slices) to staging and then production |
| **G3** | `character_studio_v2` on in production without rollback triggers (`character-studio-v1-release.md` §5) | 1B UI work that shows V2 looks on celebration cards in production |
| **G4** | At least one successful **live** reward-grant cycle in production: preview → grant with `cosmetic_rewards`, `list_reward_periods` shows the period, no rollback; plus the read-only `pg_cron` check (09 §7) | turning on `recognition_intake` in production |
| **G5** | University approvals (§C, D11) | `auto_celebrations`, `engagement_metrics` in production (not needed for local, CI or synthetic staging) |

## F. Readiness
- **1A-1 is ready to start the moment G1 is satisfied** (spec in 11; no open decision).
- 1A-2 follows 1A-1's merge; its acceptance includes R1–R7.
- 1A-3 and 1A-4 have fixed boundaries and no open decisions.

## G. Not verified in Phase 0 / 0.1
- Hosted state (production/staging migrations, switches, `pg_cron` jobs):
  from the 2026-12-08 release document only; no hosted access was used.
- pgTAP and live M2 suites were not re-run (Docker is shared with the release
  acceptance). Recorded baseline: 558/558 and 50/50.
- Current production Campus Wins usage (last recorded 0 posts, 2026-11-23).

## Verification runs
- **Phase 0** (worktree at `a85fe3c`): `npm test` 183/183, `test:security`
  4/4, `check:security` pass, Chromium browser smoke PASS.
- **Phase 0.1:** existing constraint names and definitions confirmed by loading
  the `202611160001` Campus Wins DDL (and the `202611280001` changes) into a
  throwaway local PostgreSQL 18 in the session scratchpad. It ran on a
  private socket with no Docker and was deleted afterwards.
