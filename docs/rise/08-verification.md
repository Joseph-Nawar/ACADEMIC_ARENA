# Verification (Batch 2)

Run on 2026-12-12, macOS, Node 24, `feature/arena-rise`, isolated local stack, fictional data. Baseline: Batch 1
`d91f644` (on `origin/main` `47cb18f`).

| Check | Command | Result |
|---|---|---|
| Unit and frontend | `npm test` | 297/297 |
| pgTAP/RLS | inside `test:m2:local` | 1134/1134, 25 files (Batch 1 baseline: 1014) |
| Live BFF, Auth, browser | `node scripts/rise-stack.mjs exec npm run test:m2:local` | 62/62, then lifecycle gate 1/1, none skipped |
| Mutation | `… exec npm run test:mutation` (after reset) | 26/26 killed |
| Secrets and production build | `npm run check:security`, `npm run test:security` | pass; 4/4 |
| Existing app, Chromium and WebKit | `npm run test:browser`, `npm run test:browser:webkit` | pass; pass |
| Rise prototypes | `npm run test:rise:browser` | 26/26 |
| Upgrade, recovery, rollback, backup | `… exec node scripts/verify-rise-drill.mjs <dir>` | 22/22 |
| Earlier drills on the same stack | phase 1 upgrade and backup, Release 2, foundation, restore guard | pass |
| `npm audit --omit=dev` | | 0 |
| `npm audit` | | 3 high in the `wrangler` development tool (`ws`); dependencies unchanged by Rise |

The last change (editing a draft season's weeks in the Staff Desk) came after the full run; `npm test`,
`check:security`, `test:browser` and the Rise live files (8/8, pgTAP 1134) were run again on it.

## What the Rise tests cover

- `tests/m2/rise-equivalence`: database and JavaScript engines agree on 3,000 seeded cases.
- `tests/m2/rise-concurrency`: double commit, concurrent processing, equip against revocation and related races.
- `tests/m2/rise-flow`: staff to student loop through the real BFF, correction, authorisation, CSRF, origin, hostile
  files, switched-off behaviour, no leaderboard reward granted.
- `tests/m2/rise-staff-desk`: the Staff Desk in Chromium at 1280 and 375 px: import, errors, confirm, finalise, correct,
  close, archive, keyboard, Axe (WCAG 2.1 A/AA), no overflow, 44 px targets, switched off.
- `supabase/tests/v30_rise`: permissions, forced RLS, function grants, lifecycle, ownership sources, suspension, grace,
  pending weeks, late joiners.

## Problems found and fixed during testing

- Commits failed through the API (which refuses `UPDATE` without `WHERE`) although database tests passed; fixed and
  covered by a check.
- The staff script crashed on an empty response and would have shown a broken section on a database without Rise.
- Season facts overflowed sideways on desktop.
- Preview and finalise took 5 s at 3,000 to 5,000 rows; now under 1.2 s. Storage fell from 74 MB to 30 MB per 1,000
  students.
- The Batch 1 isolation check now allows exactly the two Staff Desk files and still refuses prototypes, engine and
  fixtures.
- Test expectations changed in one existing test (`v20`): the flag count is 16, still asserting all are off.

## Workload (`scripts/rise-workload.mjs 1000 12`, 5 sessions a week)

| Call | median / max ms |
|---|---|
| attendance week preview | 436 / 1103 |
| attendance week commit | 146 / 340 |
| process 100 students | 96 / 289 |
| week readiness / finalise | 280 / 294, 349 / 548 |

29.5 MB per season of 1,000 students; 60,000 records, 12,000 ledger rows. A 3,000 × 4-week run finalised in under
0.3 s. Local hardware: hosted Free-tier timings are unknown.

## Not verified

- Nothing hosted: no migration, switch or deployment was touched.
- The retained FastAPI baseline (`tests/smoke_api.py`): its Python packages are not installed here. No Python changed.
- The Staff Desk section in WebKit, on real devices or with a screen reader; no staff or student has used it.
- Real institutional exports: no spreadsheet format is known.
