# Recommended progression rules

Provisional policy `rise-provisional` v1 ([policy.js](../../rise/engine/policy.js),
[economy.js](../../rise/engine/economy.js)). Evidence: [simulation results](05-simulation-results.md). The numbers are
arithmetic on constructed inputs, not predictions about students.

## Rules

- **Attendance XP:** up to 100 a week, `ceil(100 × attended / eligible)`.
- **Activities:** quiz 10 and workshop 10 per verified activity, capped at 20 a week.
- **Attendance mission and momentum:** met when `attended × 100 ≥ 80 × eligible` (no rounding). No extra XP.
- **Season target:** 80 × eligible teaching weeks. **Tiers** at 5, 15, 25, 35, 45, 55, 65, 75, 85, 100 %, each
  `ceil(target × percent / 100)`.
- **Momentum:** consecutive teaching weeks on target. Breaks, exempt and pending weeks neither extend nor reset it.
  A missed week resets the current run; best runs are permanent.
- **Season transition:** season XP and tiers restart; lifetime XP, achievements and rewards remain.
- **Suspension:** records are kept, nothing new unlocks until reactivation and reconciliation.
- **Never:** negative XP; XP for logging in, clicking, time on site, reactions or customising; paid progress; random
  rewards; public XP ranking. XP does not read or affect Academic Score, rank or grades.

**Rounding.** Integers only. Weekly XP rounds **up**: with round-down, a student at exactly 80 % on a 3, 8 or 12 session
week finished with 796 of 800 and nine tiers.

**Versioning.** Every result and ledger entry records the policy version. A season pins one version; a change mid-season
is a new version plus an explicit, audited recalculation, and never silently removes a reward.

## What the simulation shows

- Steady 80 % with no activities completes 4, 8, 10 and 12 week seasons. 75 % reaches nine tiers, 60 % eight.
- With activities every week, 60 % attendance completes.
- A student attending each session with probability 80 % completes only about half the time (113 of 200 runs).
- With 1 to 4 sessions a week, the weekly mission needs **every** session, although XP is unaffected. Momentum is then
  much stricter than the "80 %" wording suggests.
- Attendance is weighted per week, so a student's pooled percentage can differ slightly from their XP share when weeks
  have different session counts.

## Late enrolment and catch-up (recommendation, not adopted)

Pro-rate the target from the student's first eligible week, with a floor of **half the season's teaching weeks**.

| Option | For | Against |
|---|---|---|
| Pure pro-rating (current default) | simplest, fairest to involuntary late joiners | joining in week 9 makes all ten rewards reachable in two weeks |
| **Pro-rate with half-season floor** | joining up to week 6 costs nothing; very late joiners cannot collect everything | a week-9 joiner reaches 4 to 6 tiers |
| Full target | identical bar for everyone | a week-6 joiner tops out at 5 tiers at 80 % |

The engine has one floor (`minTargetWeeks`) that also applies when excused weeks shrink the target. If excusals must
never be penalised, Batch 2 needs the floor to apply to enrolment only.

No catch-up multipliers: they add pressure and complexity. Permanent rewards from past seasons are not re-offered in this
proposal; that is an owner decision.
