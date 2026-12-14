# Student experience: launch, demo, contract and measurements

Fictional data only. Local release candidate: nothing is pushed, merged, deployed or applied to a hosted project.

## What a student gets (with `rise_student_view` on)

| Where | What |
|---|---|
| **My Arena** (default after sign-in) | Their character on the equipped scene, XP, tier, next reward, weekly mission board, momentum and best, lifetime record, "since your last visit" |
| **Arena Pass** | Five zones, ten checkpoints on a route, position, inspect and preview, list alternative, keyboard and button navigation |
| **The Collection** | Owned, equipped, new and locked rewards with filters, achievements, personal bests, season history |
| **My Character** | A "Season gear" panel; character, outfit and public-display choices are untouched |
| Reveals | One dialog for unseen rewards: step, skip, view, equip; a finale for a completed season |

With the switch off, a visitor or a student sees the app exactly as before. Season gear is private: it appears on no
leaderboard and in no Campus Wins post.

Under the XP total, the bar covers the **current tier interval** and says so ("Tier 6, 0 of 80 XP, Tier 7"). Momentum
runs across seasons; My Arena says how many weeks were carried over. After a season is archived, the Arena Pass says
which circuit the student finished or took part in and links to The Collection and season history.

## Run it locally

From the worktree, after `npm ci`, with Docker running:

```bash
node scripts/rise-stack.mjs reset
```

```bash
node scripts/rise-preview.mjs /tmp/rise-preview-accounts.json
```

Open <http://127.0.0.1:8790>. The JSON file (mode 0600, outside the repository) holds the generated sign-ins. Ctrl+C
stops the server; `node scripts/rise-stack.mjs stop` stops the database. Use Chromium or Firefox: Safari and WebKit
need HTTPS for the session cookie (the automated tests serve it that way).

| Sign in as | Shows |
|---|---|
| `demo.layla` | Mid-season, a finished earlier season, unread rewards |
| `demo.sami` | A completed season and the finale |
| `demo.nour` | Joined late (week 5) |
| `demo.karim` | Came back after missed weeks |
| `demo.hana` | One excused week, no character chosen |
| `demo.omar` | No records yet |
| `demo.staff` | Staff Desk (needs an authenticator app at first sign-in) |

## Staff to student demo

1. As `demo.staff`, open **Staff Desk**, section **Arena Rise**, season **Ascent**.
2. Choose "Attendance by week", download the template, add a row for week 8 for a roster reference, **Preview**, commit.
3. **Check week 8** and finalise it (weeks with more than half the students missing are refused).
4. Sign in as that student: XP moves, "Recent progress" appears, a crossed tier opens a reveal.
5. In **Arena Pass**, open a locked checkpoint: preview only. In **The Collection**, equip something owned and reload.
6. As staff, correct the same week with a lower count and a reason: XP and any reward that depended on it are
   withdrawn, and an equipped one falls back.

The same journey, plus suspension, archival and switch-off, is automated in `tests/m2/rise-student.integration.test.mjs`.

## Contract changes since [Batch 3 integration](11-batch3-integration.md)

- New `POST /api/me/rise/journey` (student, CSRF): `{thresholds: [10], change: {previousXp, previousTier, changedAt} | null}`.
  The change note is written only when XP or tier changes and is shown for seven days. Visits are not recorded.
- Migrations `202612140001` (change note) and `202612140002` (preview purge and retention report).
- Pages `arena`, `pass`, `collection` exist only while the server reports Rise for the signed-in student. The frozen
  older Arena Pass tab is hidden only then, so there is never more than one.

## Small weekly schedules

The season target is 80 XP per teaching week a student could attend; tiers sit at 5, 15, 25, 35, 45, 55, 65, 75, 85
and 100 per cent of it. One full week is worth up to 120 XP, so short seasons unlock several rewards a week.

| Teaching weeks | Target | Tier 1 | Tier 5 | Tier 10 | Note |
|---|---|---|---|---|---|
| 4 | 320 | 16 | 144 | 320 | One full week reaches tier 3 |
| 6 | 480 | 24 | 216 | 480 | |
| 10 | 800 | 40 | 360 | 800 | The demo season |
| 14 | 1120 | 56 | 504 | 1120 | |

Attending at the 80 per cent mission level every week completes the pass with no activities. Late joiners are measured
against their own weeks, never fewer than half. The economy was not changed in this batch and stays provisional.

## Privacy and authorisation

- The student API returns XP, tiers, mission states (done, waiting, not reached, not applicable), momentum, owned items
  and receipts. It returns no counts, percentages, sessions, references or account ids; the end-to-end test asserts it.
- Equip and acknowledge are server checked: a locked item or the wrong slot is refused; receipts are only one's own.
- A stale session hides Rise and clears its private content; suspension hides it and keeps everything.
- A visitor makes no private request and downloads no season artwork.

## Performance

Local production build, CPU slowed 4×, gzip for text, Batch 3 (`b804879`) beside Batch 4, measured by
`scripts/rise-perf.mjs`. Phone = 390 px; "3×" is a high-density phone screen.

| Measure | Batch 3 | Batch 4 phone / 3× / desktop | Budget |
|---|---|---|---|
| Public page | 603 KB, 37 requests | the same as Batch 3 | +30 KB over public baseline: met |
| My Arena, extra at sign-in | 102 KB | 290 / 423 / 290 KB | 450 KB |
| Arena Pass, on opening | 1 KB (all loaded at sign-in) | 281 / 281 / 284 KB | 300 KB |
| Arena Pass, the rest of the circuit | 0 | +191 KB as zones come near | |
| Collection | 1 KB | 1 KB | 250 KB |
| Season gear: new season art | 0 | 0 | |
| Repeat visit: season art from network | 0 | 0 | |
| Layout shift at My Arena | 0 | 0 | |
| Reveal frames over 34 ms | 0 | 0 | 10 % |
| 1.6 Mbps, 150 ms: hero text / picture | 0.8 s / 2.5 s | 0.8 s / 2.1 s, 5.0 s at 3×, 2.1 s desktop | |

The painted art costs about 650 KB more than Batch 3's flat art across a whole first Rise visit. It is paid only by a
signed-in student, once (year-long cache). The Character Studio page itself is about 4.9 MB of existing character art,
unchanged by Rise. These are local numbers, not field data.

## Limits

- Headless WebKit on macOS delivers mouse events to the wrong coordinates while the display is asleep (seen on a bare
  page, so not an application fault). Run WebKit suites under `caffeinate -d -u`.
- WebKit refuses the style that Playwright injects for screenshots; the Staff Desk test ignores only that message, only
  during a screenshot.
- Not tested: real Safari on a phone, a physical Android device, screen-reader speech output.
