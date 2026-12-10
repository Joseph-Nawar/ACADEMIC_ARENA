# Campus Wins V2: Celebrate Together. Planning (Phase 0 + 0.1, closed)

Status: **planning closed 2026-12-08 (owner-approved); implementation-ready for 1A-1, which waits for gate G1.** No feature code, no
migration applied, nothing pushed, merged or deployed.
- Branch: local `plan/campus-wins-v2`, worktree `.worktrees/campus-wins-v2-plan`.
- Base: the committed tip of the release line `release/character-studio-v1`
  (`a85fe3c`). The release worktree (`.worktrees/hybrid-pilot`) was only read.

| # | Document | What it answers |
|---|---|---|
| 1 | [01-current-state-audit.md](01-current-state-audit.md) | Repository/release baseline, what exists today, test baseline |
| 2 | [02-architecture.md](02-architecture.md) | Achievement identity, transaction boundaries, consent, notifications, feed balance |
| 3 | [03-schema-and-event-contracts.md](03-schema-and-event-contracts.md) | Tables, functions and API contracts per slice; trigger alternative |
| 4 | [04-security-privacy.md](04-security-privacy.md) | Authorization matrix, consent propagation, abuse controls |
| 5 | [05-ui-integration.md](05-ui-integration.md) | Exact frontend integration points, accessibility, motion |
| 6 | [06-backlog.md](06-backlog.md) | Phased backlog (1A → 4) with flags and acceptance |
| 7 | [07-test-acceptance-matrix.md](07-test-acceptance-matrix.md) | Tests per risk, per phase |
| 8 | [08-migration-activation-rollback.md](08-migration-activation-rollback.md) | Branching, migration order, switches, rollback |
| 9 | [09-cost-performance.md](09-cost-performance.md) | Free-tier budget, analytics, configurability, `pg_cron` check |
| 10 | [10-decisions-risks.md](10-decisions-risks.md) | Decision register, risks, release gates G1–G5, readiness |
| 11 | [11-phase-1a-spec.md](11-phase-1a-spec.md) | 1A-1 implementation spec; 1A-2/1A-3/1A-4 boundaries |

## Summary
- **Achievement source:** `cosmetic_entitlements` (authority) and
  `reward_events` (history), written only by AAL2 staff processing of a live,
  verified level-only publication.
- **Canonical achievement:** `(account, earning period)`. One placement per
  student per period, by construction. Champion > Podium > Elite are tiers of
  that one accomplishment. Other weeks and future competitions are other
  periods. The published tier is `least(entitlement tier, live-evidence tier)`.
- **Approved (D7):** a **state-based recognition sync** replaces the
  `reward_events` trigger (rejected).
  - It only reads committed reward state and installs nothing on reward tables.
  - It cannot lose a change, and retries are bounded and visible.
  - It runs on the existing `pg_cron` and right after reward processing.
- **Campus Wins reuse:** `source_kind` on the existing tables;
  source-specific constraints; manual posting limits count student posts only.
- **Opt-in automatic celebrations** with a one-tap private invitation; Podium
  and Champion at launch; Elite configurable; no historical backfill.
- **First slice:** 1A-1 Campus Wins foundation, which starts after gate G1
  (release merged to `main`).
