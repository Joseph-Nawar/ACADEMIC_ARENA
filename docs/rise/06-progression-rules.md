# Progression rules (implemented, provisional)

Policy `rise-provisional` **v2** ([policy.js](../../rise/engine/policy.js); seeded in migration `202612130001`). The
database is authoritative; [economy.js](../../rise/engine/economy.js) is the reference copy and a live test compares the
two on 3,000 seeded cases. Evidence: [simulation results](05-simulation-results.md), arithmetic on constructed inputs,
not predictions about students. Nothing here is institutionally approved.

## Rules

| Rule | Value |
|---|---|
| Attendance XP | `ceil(100 × verified attended / eligible)` per week |
| Quiz / workshop | 10 each, together at most 20 a week |
| Weekly mission | `attended × 100 ≥ 80 × eligible`, no rounding, no extra XP |
| Season target | 80 × the student's eligible teaching weeks |
| Tiers | 5, 15, 25, 35, 45, 55, 65, 75, 85, 100 % of target, each rounded up |
| Lifetime XP | sum of all seasons; a season reset does not touch it |
| Never | XP for grades, rank, logins, clicks, reactions or customising; deduction as punishment |

XP only falls through an audited correction. A tier or reward earned through attendance is revoked only by a correction,
never by a recalculation, a switch or a policy change.

**Policy versions** are immutable rows. A season pins one when it is created; there is no in-place change.

**Weekly weighting.** XP is weighted by week, not pooled across the season: a light week counts as much as a heavy one.
A student with a mean weekly rate of 80 % or more always completes (0 failures in 16,977 simulated cases); a student's
pooled session percentage can differ from this in either direction.

## Target, late joiners and excusals

| Case | Effect |
|---|---|
| Joins late | owed weeks run from the join week, but never fewer than half the season's teaching weeks (rounded up) |
| Full week excused, cancelled or nothing eligible | leaves the target once finalised; reduces the floor by the same amount |
| Partly excused | only the remaining sessions count that week |
| Eligibility ends | the target does not shrink |
| Nothing owed at all | target 0 and **no tier is granted** |
| Week not finalised or incomplete | no attendance XP yet, never treated as absent |
| Earlier participation found later | authorised import; no catch-up XP, multipliers or invented attendance |

An excusal can lift a student over a tier, because the target falls. That is intended and visible in the import preview.

## Momentum

Consecutive finalised teaching weeks on target. Breaks, exempt and cancelled weeks do nothing. One **grace week** per
season covers one finalised week below target: the run is kept but not extended, with no XP and no mission credit. A
pending week breaks certainty: the response shows a confirmed run and, separately, a provisional one. Personal bests are
kept; a correction removes a momentum achievement only when the streak that earned it never happened.

A run **carries over** from the previous season the student took part in; the grace week does not. My Arena says how
many weeks of the run were carried. The bar under the XP total covers the current tier interval only, not the season.

## The 80 % rule with few sessions

With 1 to 4 sessions a week, 80 % means **every** session for the weekly mission (XP is unaffected). At an 80 %
per-session probability and 4 sessions, the mission is met in about 41 % of weeks, against about 82 % for "one absence
allowed" or a 75 % line. Those alternatives are simulated only. **Owner decision.**

## Optional missions

A quiz or workshop mission shows only when the week records an opportunity or the student has a verified entry;
otherwise it is `not-applicable`, never "failed".
