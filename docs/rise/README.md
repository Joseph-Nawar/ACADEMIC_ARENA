# Arena: Rise

Season progression from verified participation. **Fictional data only.** Branch `feature/arena-rise`, local: nothing is
pushed, merged, deployed or applied to a hosted project, and every Rise switch is off.

- **Batch 1** (`d91f644`): research and three clickable prototypes.
- **Batch 2**: database engine, staff imports and Staff Desk section, private student API.
- **Batch 3**: the student experience (My Arena, Arena Pass, The Collection, Season gear, reveals) and provisional
  artwork. Start with [14-student-experience.md](14-student-experience.md).
- **Batch 4**: the owner's Ascent artwork, visual refinement and release preparation:
  [15](15-artwork-and-release.md), [16 release plan](16-release-plan.md), [17 approvals](17-approvals.md).

## Run the prototypes

From the worktree (`npm ci` once):

```bash
npm run rise:showcase
```

Then open (loopback only):

- A, Athlete's Journey: <http://127.0.0.1:8790/?d=athlete>
- B, The Circuit: <http://127.0.0.1:8790/?d=circuit>
- C, Champion's Vault: <http://127.0.0.1:8790/?d=vault>

The top bar switches direction, scenario and character, simulates a verified import, finishes the season, starts the next
one and resets. State lives in memory; reload clears it.

Other commands: `npm run rise:simulate`, `npm run test:rise:browser` (add `RISE_SHOTS=1` to refresh screenshots),
`npm test`.

## Documents

1. [Technical audit and reuse matrix](01-audit.md)
2. [Artwork and reward compatibility](02-artwork-matrix.md)
3. [Participation data and import contracts](03-participation-data.md)
4. [Research and design rationale](04-research-and-design.md)
5. [Economy simulation results](05-simulation-results.md)
6. [Progression rules](06-progression-rules.md)
7. [Backend architecture, privacy and free-tier assessment](07-batch2-architecture.md)
8. [Verification](08-verification.md)
9. [Decisions needed](09-open-questions.md)
10. [Staff and operator guide: imports, switches, rollback](10-operator-guide.md)
11. [Batch 3 integration contract](11-batch3-integration.md)
12. [Ascent design system and asset contract](12-ascent-design-system.md)
13. [Retention, archival and dependency advisories](13-retention.md)
14. [Student experience: launch, demo, measurements](14-student-experience.md)
15. [Artwork: sources, pipeline, sizes and budgets](15-artwork-and-release.md)
16. [Release plan](16-release-plan.md)
17. [Approvals checklist and artwork approval workflow](17-approvals.md)
18. [Removing the artwork masters from history](18-history-cleanup.md)

## Screenshots

In [screenshots/](screenshots/), named `<direction>-<desktop|mobile>-<view>.jpg`, where view is `arena`, `pass`,
`collection`, `reveal` or `complete`, plus `<direction>-desktop-completion-reveal.jpg`.

## Local backend

```bash
node scripts/rise-stack.mjs start
```

An isolated stack (ports 553xx). Demonstrations of the whole flow are the live tests `tests/m2/rise-*.test.mjs`:

```bash
node scripts/rise-stack.mjs stop
```

```bash
node scripts/rise-stack.mjs exec npm run test:m2:local
```

Staff Desk screenshots: [screenshots/staff/](screenshots/staff/).

## Code

`rise/engine/` (policy, economy, imports, simulator), `rise/fixtures/`, `rise/showcase/`, `scripts/rise-*.mjs`,
`tests/rise/`, `supabase/migrations/20261213*`, `functions/api/{staff,me}/rise/`,
`assets/staff-rise.*`, `tests/m2/rise-*`.
