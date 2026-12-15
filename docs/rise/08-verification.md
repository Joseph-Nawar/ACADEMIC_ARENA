# Verification (final acceptance corrections)

Run on 2026-12-15 against the rewritten tip `4e3c115` (original `4ea9402`; the run on `01f2575` gave the same results) with an isolated local stack and fictional accounts. The history cleanup ([18](18-history-cleanup.md)) is done and
this run is on its result. All 26 stages passed. Later commits change documentation only.

| Check | Result |
|---|---|
| Unit and frontend | 305 / 305 |
| Fresh clone with no master files: install, tests, demo and production build, secret scans | 304 pass, 1 reported unavailable |
| Live suite (pgTAP and RLS, SQL/JS economy equivalence, BFF/Auth, Rise staff and student in Chromium and WebKit, 230-student import) and lifecycle gate | 65 / 65 and 1 / 1 |
| All 24 characters: every cosmetic, nameplate below the picture, nothing cropped, corner cosmetics clear | 576 combinations per engine, 0 problems |
| Artwork approvals match the artwork (none recorded) | pass |
| Mutation of consent, visibility and authorisation rules | 26 / 26 killed |
| Existing app and Character Studio, Chromium and WebKit | pass |
| Rise prototypes | 26 / 26 |
| Rise, Campus Wins and Release 2 upgrade, backup/restore, restore guard and concurrency drills | pass |
| Legacy FastAPI smoke, secret scans, scanner tests, production build | pass |
| `npm audit`, all and production only | 0 vulnerabilities |
| Performance budgets, phone, high-density phone and desktop | all met, none changed |

Performance against Batch 4: public page +7 KB (was +6), My Arena 290 / 423 KB, Pass 281 KB, no layout shift, slow-link
hero picture 2.1 s (5.0 s on a high-density phone).

## Corrected in this pass

- The champion banner and title covered wheelchairs, hands and belongings; they are now a nameplate below the picture.
- A stricter check then found the frame portrait touching 13 characters on smaller stages; it is now 19 % wide.
- The tier bar did not say it covered one tier; 440 XP is exactly tier 6, so it was correctly empty.
- Momentum of 7 with 4 weekly goals was correct (3 carried from the earlier season) and now says so.
- An archived circuit read as if there had never been one.
- On a 375 × 667 phone the inspection and finale buttons started off screen.
- The art pipeline removed served files before checking that every master was present.

Not verified: real phones, screen readers, Linux WebKit, hosted platforms.

# Verification (Batch 4)

Run on 2026-12-14 against commit `65dbd2e` with an isolated local stack and fictional accounts. Commits after it
change documentation only.

| Check | Result |
|---|---|
| Unit and frontend | 301 / 301 |
| Live suite (`test:m2:local`: pgTAP and RLS, SQL/JS economy equivalence, BFF/Auth, Rise staff and student in Chromium and WebKit, 230-student import) and lifecycle gate | 65 / 65 and 1 / 1 |
| Mutation of consent, visibility and authorisation rules | 26 / 26 killed |
| Existing app, Chromium and WebKit | pass |
| All 24 characters with every cosmetic combination | 528 per engine, 0 problems |
| Rise prototypes | 26 / 26 |
| Rise upgrade, interrupted reconciliation, switch rollback, encrypted backup and restore | pass |
| Campus Wins and Release 2 upgrade, backup/restore, restore guard and concurrency drills | pass |
| Legacy FastAPI smoke, secret scans, secret-scanner tests, production build | pass |
| `npm audit`, all and production only | 0 vulnerabilities |
| Performance budgets, phone, high-density phone and desktop | all met ([14](14-student-experience.md#performance)) |

pgTAP with the new partial-approval cases is 1160 assertions, part of the live suite.

## Found and fixed in Batch 4

- Zone artwork was clamped by the site-wide image width, leaving a hard line at each zone boundary.
- The browser's lazy loading fetched all five zones on opening the Pass.
- The accent looked empty as a small picture; the Collection printed a stray "null"; a finished season still listed
  "not in yet" missions; an archived season lost the final reward's larger card.
- The CI live-suite job installed no WebKit although the Rise tests use it.

## Not verified

No physical iPhone or Android device and no screen reader were available ([manual steps](16-release-plan.md#manual-checks-still-outstanding)).
Linux WebKit and the hosted platforms have not run this code. Performance figures are local, not field data.

# Verification (Batch 3)

Run on 2026-12-13, macOS, Node 24, `feature/arena-rise` against `origin/main` `47cb18f` (unchanged), isolated local
stack, fictional data. Baseline: Batch 2 `3f747be`. The review package records the exact commit tested.

| Check | Command | Result |
|---|---|---|
| Unit and frontend | `npm test` | 297/297 |
| pgTAP/RLS | inside `test:m2:local` | 1157/1157, 25 files (Batch 2: 1134) |
| Live BFF, Auth, concurrency, browser | `node scripts/rise-stack.mjs exec npm run test:m2:local` | 64/64, then lifecycle gate 1/1, none skipped |
| Rise student journey, Chromium and WebKit | inside the live run | pass |
| Rise Staff Desk, Chromium and WebKit | inside the live run | pass; pass |
| All 24 characters with every cosmetic | `npm run test:rise:roster` | 528 combinations per engine, 0 problems |
| Mutation | `… exec npm run test:mutation` (after reset) | 26/26 killed |
| Secrets and production build | `npm run check:security`, `npm run test:security` | pass; pass |
| Existing app, Chromium and WebKit | `npm run test:browser`, `npm run test:browser:webkit` | pass; pass |
| Rise prototypes and build isolation | `npm run test:rise:browser` | 26/26 |
| Upgrade, recovery, rollback, backup (Rise) | `… exec node scripts/verify-rise-drill.mjs <dir>` | pass |
| Earlier drills | phase 1 upgrade and backup, Release 2 upgrade and concurrency, foundation, restore guard | pass |
| Legacy FastAPI smoke | Python 3.12 environment, `python tests/smoke_api.py` | pass |
| `npm audit`, `npm audit --omit=dev` | | 0; 0 |

The WebKit suite of the existing app refuses to run while the display is asleep; it was run with the display awake.
It runs its login-redirect check in Chromium only (a Playwright WebKit limit, unchanged by Rise).

## What Batch 3 adds to the tests

- `tests/m2/rise-student.integration`: staff to student in both engines, reveals, equip, correction, a second source of
  ownership, stale session, network failure, late, excused, returning and new students, two tabs, suspension, closing,
  archival, switch-off, six widths, Axe and touch targets.
- `tests/m2/rise-staff-desk.integration`: now runs in WebKit too.
- `scripts/rise-roster.mjs`: every character, classic and Studio, with every cosmetic on the real stage.
- `supabase/tests/v30_rise`: change note, draft-season week editing, preview purge and retention report.

## Not covered

Real Safari on a phone, a physical Android device, screen-reader speech, hosted latency and a hosted free-tier load.
Import-impact estimates above 200 students are labelled as samples; no test builds a season that large in the browser.

---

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
