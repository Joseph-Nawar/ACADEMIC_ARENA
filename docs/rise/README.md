# Arena: Rise, Batch 1

Foundation, research and three playable prototypes. **Fictional data only.** Nothing is pushed, merged or deployed, no
migration was applied anywhere, and no existing page, API, asset or feature switch changed.

| | |
|---|---|
| Baseline | `origin/main` `47cb18f` |
| Branch | `feature/arena-rise` (local only) |
| Worktree | `.worktrees/arena-rise` |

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
6. [Recommended progression rules](06-progression-rules.md)
7. [Batch 2 architecture and acceptance criteria](07-batch2-architecture.md)
8. [Verification](08-verification.md)
9. [Decisions needed](09-open-questions.md)

## Screenshots

In [screenshots/](screenshots/), named `<direction>-<desktop|mobile>-<view>.jpg`, where view is `arena`, `pass`,
`collection`, `reveal` or `complete`, plus `<direction>-desktop-completion-reveal.jpg`.

## Code

`rise/engine/` (policy, economy, imports, simulator), `rise/fixtures/`, `rise/showcase/`, `scripts/rise-*.mjs`,
`tests/rise/`.
