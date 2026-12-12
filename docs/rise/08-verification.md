# Verification

Run on 2026-12-12, macOS, Node 24, in the `feature/arena-rise` worktree.

| Check | Baseline (`47cb18f`) | Final |
|---|---|---|
| `npm test` | 259/259 | 289/289 (30 new in `tests/rise/`) |
| `npm run check:security` (production build and secret scans) | pass | pass |
| `npm run test:security` | not recorded | 4/4 |
| `npm run test:browser` (Chromium, existing app) | pass | pass |
| `npm run test:rise:browser` | n/a | 29/29 with screenshots |
| `npm audit --omit=dev` | not recorded | 0 vulnerabilities |

`test:rise:browser` covers, for each direction: navigation, locked and unlocked rewards, preview and equip, import,
reveal, completion, next season and reset; all seven scenarios; keyboard only; reduced motion; no horizontal overflow at
320, 390, 768, 1024 and 1440; axe (WCAG 2.2 AA and best practice); no console errors, CSP violations or external
requests; and that a production build contains nothing from Rise.

WebKit: a one-off smoke (three directions, 390 and 1440, navigation and one import) passed. It is not part of the
committed suite. WebKit reports CSP style errors during Playwright screenshots; they disappear without screenshots.

**Existing behaviour:** outside new Rise files, the diff against `origin/main` is `package.json` (scripts; `npm test` now
includes `tests/rise/`) and `docs/progress.md`. No file under `assets/`, `functions/` or `supabase/` changed.

## Not verified

- pgTAP (`supabase test db`) and live `tests/m2/`: Docker was not running. No SQL or BFF code changed.
- No hosted system was accessed; release facts come from repository branches.
- No real devices, screen readers, students or staff. Automated accessibility checks do not replace these.
- The full WebKit and mutation suites were not run here.
- The economy is tested on constructed data only.

## Known limitations

- Reward art is provisional; the two apparel rewards are concepts without character artwork.
- The showcase shows one fictional student using contract A. Contract B is tested but has no interface.
- There is no staff import interface; the "Simulate verified import" button runs the real preview and commit functions.
- Entitlement, ledger and import logic are in-memory models, not database behaviour: concurrency is untested.
