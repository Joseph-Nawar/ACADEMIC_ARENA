// Mathematical simulation of the progression rules. Attendance patterns here
// are constructed inputs, not observations: nothing in this file says how real
// students attend.
import { computeSeason, reconcileLedger, ledgerTotal } from "./economy.js";
import { PROVISIONAL_POLICY } from "./policy.js";

// Small seeded generator (mulberry32) so "irregular" is reproducible.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Attend exactly `percent` of all sessions over the season, spread as evenly as
// whole sessions allow (cumulative apportionment).
export function evenAttendance(perWeek, percent) {
  let total = 0;
  let given = 0;
  return perWeek.map((eligible) => {
    total += eligible;
    const attended = Math.min(eligible, Math.floor((total * percent) / 100) - given);
    given += attended;
    return attended;
  });
}

export function facts(week, { eligible = 5, attended = 0, excused = 0, cancelled = 0, unknown = 0, activities = [], teaching = true, closed = true, reported = true, completeness = "complete" } = {}) {
  return {
    week, teaching, closed, reported, completeness,
    sessions: { attended, absent: Math.max(0, eligible - attended - unknown), excused, cancelled, unknown, missing: 0 },
    activities: activities.map((kind, i) => ({ id: `${kind}-w${week}-${i}`, kind, status: "verified" })),
  };
}

export function season(length, build) {
  return Array.from({ length }, (_, i) => build(i + 1, i));
}

const completionWeek = (policy, weeks, options) => {
  // First week after which the final tier is reached.
  for (let i = 1; i <= weeks.length; i += 1) {
    const partial = weeks.map((w, index) => (index < i ? w : facts(w.week, { eligible: w.sessions.attended + w.sessions.absent, reported: false, closed: false, teaching: w.teaching })));
    if (computeSeason(policy, partial, options).complete) return i;
  }
  return null;
};

// "Completion at an average weekly rate of 80%": XP is the sum of each week's
// rounded-up rate, so it follows the mean of the weekly shares, not the pooled
// share of all sessions.
function averageRate(policy) {
  const measure = (pairs) => {
    const result = computeSeason(policy, season(pairs.length, (w, i) => facts(w, { eligible: pairs[i][1], attended: pairs[i][0] })));
    const weekly = pairs.reduce((sum, [a, e]) => sum + a / e, 0) / pairs.length;
    const pooled = pairs.reduce((sum, [a]) => sum + a, 0) / pairs.reduce((sum, [, e]) => sum + e, 0);
    return { weekly, pooled, complete: result.complete, xp: result.xp, target: result.target };
  };
  const random = seeded(80);
  let atLeast = 0;
  let shortfalls = 0;
  let below = 0;
  let lowest = 1;
  for (let run = 0; run < 20000; run += 1) {
    const m = measure(Array.from({ length: 10 }, () => {
      const eligible = 1 + Math.floor(random() * 8);
      return [eligible - Math.floor(random() * random() * eligible), eligible];
    }));
    if (m.weekly >= 0.8 - 1e-9) { atLeast += 1; if (!m.complete) shortfalls += 1; }
    else if (m.complete) { below += 1; lowest = Math.min(lowest, m.weekly); }
  }
  const examples = [
    ["Full small week + 60% large week", [[1, 1], [3, 5]]],
    ["Pooled 50%, weekly mean 72%", [[1, 1], [4, 9]]],
    ["Pooled 82%, weekly mean 45%", [[9, 10], [0, 1]]],
    ["Ten 7-session weeks, four at 5 and six at 6", Array.from({ length: 10 }, (_, i) => [i < 4 ? 5 : 6, 7])],
  ].map(([name, pairs]) => ({ name, ...measure(pairs) }));
  return { runs: 20000, atLeast, shortfalls, below, lowest, examples };
}

// Chance of meeting the weekly mission at attendance probability p, under the
// adopted rule and alternatives that are NOT adopted. Exact binomial sums.
function fairness() {
  const choose = (n, k) => (k === 0 ? 1 : (choose(n, k - 1) * (n - k + 1)) / k);
  const atLeast = (n, need, p) => Array.from({ length: n - need + 1 }, (_, i) => need + i).reduce((sum, k) => sum + choose(n, k) * p ** k * (1 - p) ** (n - k), 0);
  const share = (x) => Math.round(x * 100);
  return [1, 2, 3, 4, 5].flatMap((n) => [0.8, 0.9].map((p) => ({
    perWeek: n, p: share(p),
    adopted: share(atLeast(n, Math.ceil((n * 80) / 100), p)),
    oneAbsence: share(atLeast(n, Math.max(1, Math.floor((n * 80) / 100)), p)),
    at75: share(atLeast(n, Math.ceil((n * 75) / 100), p)),
    fortnight: share(atLeast(2 * n, Math.ceil((2 * n * 80) / 100), p)),
  })));
}

// What a change to the personal target does to tiers for unchanged XP.
function targetChanges(policy) {
  const at = (attended, eligible = 5) => (w) => facts(w, { eligible, attended });
  const excused = (w) => facts(w, { eligible: 0, excused: 5 });
  const run = (build, options) => computeSeason(policy, season(10, build), options);
  const base = (w) => (w <= 6 ? at(4)(w) : at(0)(w));
  const row = (name, before, after) => ({ name, xp: `${before.xp} -> ${after.xp}`, target: `${before.target} -> ${after.target}`, tiers: `${before.tiersReached} -> ${after.tiersReached}` });
  return [
    row("Missed week 10 later excused", run(base), run((w) => (w === 10 ? excused(w) : base(w)))),
    row("Four missed weeks excused", run(base), run((w) => (w > 6 ? excused(w) : base(w)))),
    row("All but one week excused", run(base), run((w) => (w > 1 ? excused(w) : base(w)))),
    row("Eligibility ends after week 2", run(base), run(base, { eligibleToWeek: 2 })),
    row("Join week corrected from 1 to 5", run((w) => (w < 5 ? at(0)(w) : at(4)(w))), run((w) => (w < 5 ? at(0)(w) : at(4)(w)), { eligibleFromWeek: 5 })),
  ];
}

export function runSimulations(policy = PROVISIONAL_POLICY) {
  const lengths = [4, 8, 10, 12];
  const rates = [0, 10, 20, 30, 40, 50, 60, 70, 75, 80, 85, 90, 100];

  const grid = rates.map((rate) => ({
    rate,
    results: lengths.map((length) => {
      const plan = Array(length).fill(5);
      const attended = evenAttendance(plan, rate);
      const result = computeSeason(policy, season(length, (w, i) => facts(w, { eligible: 5, attended: attended[i] })));
      return { length, xp: result.xp, target: result.target, tiers: result.tiersReached };
    }),
  }));

  // Same percentage, different timetables, 10 weeks.
  const loads = [1, 2, 3, 4, 5, 8, 12].map((perWeek) => {
    const run = (rate) => {
      const attended = evenAttendance(Array(10).fill(perWeek), rate);
      return computeSeason(policy, season(10, (w, i) => facts(w, { eligible: perWeek, attended: attended[i] })));
    };
    const at80 = run(80);
    return { perWeek, xp80: at80.xp, tiers80: at80.tiersReached, weeksMet: at80.weeks.filter((w) => w.met).length, xp60: run(60).xp, tiers60: run(60).tiersReached };
  });

  // Irregular: each session attended with probability p (seeded), 200 students.
  const irregular = [50, 70, 80, 90].map((p) => {
    const outcomes = [];
    for (let student = 0; student < 200; student += 1) {
      const random = seeded(1000 * p + student);
      const result = computeSeason(policy, season(10, (w) => {
        let attended = 0;
        for (let s = 0; s < 5; s += 1) if (random() * 100 < p) attended += 1;
        return facts(w, { eligible: 5, attended });
      }));
      outcomes.push(result.tiersReached);
    }
    outcomes.sort((a, b) => a - b);
    return { p, min: outcomes[0], median: outcomes[100], max: outcomes.at(-1), completed: outcomes.filter((t) => t === 10).length };
  });

  const ten = (build, options) => computeSeason(policy, season(10, build), options);
  const summary = (name, result, note = "") => ({ name, xp: result.xp, target: result.target, tiers: result.tiersReached, momentum: `${result.momentum.current}/${result.momentum.best}`, pending: result.pendingWeeks, note });
  const full = (w) => facts(w, { eligible: 5, attended: 4 });

  const cases = [
    summary("80% every week, no activities", ten(full), "Completes the pass."),
    summary("60% + one quiz and one workshop weekly", ten((w) => facts(w, { eligible: 5, attended: 3, activities: ["quiz", "workshop"] })), "Activities lift 60 to 80 XP a week."),
    summary("Four activities in one week (cap)", ten((w) => (w === 1 ? facts(w, { eligible: 5, attended: 4, activities: ["quiz", "quiz", "workshop", "workshop"] }) : full(w)))),
    summary("Two weeks fully excused", ten((w) => (w === 3 || w === 4 ? facts(w, { eligible: 0, excused: 5 }) : full(w))), "Excused weeks leave the target."),
    summary("Half of each week excused", ten((w) => facts(w, { eligible: 2, attended: 2, excused: 3 }))),
    summary("One week of cancelled classes", ten((w) => (w === 5 ? facts(w, { eligible: 0, cancelled: 5 }) : full(w)))),
    summary("Holiday (non-teaching) week", computeSeason(policy, season(11, (w) => (w === 6 ? facts(w, { eligible: 0, teaching: false, reported: false }) : full(w)))), "Momentum carries over the break."),
    summary("Week 10 not yet imported", ten((w) => (w === 10 ? facts(w, { eligible: 5, reported: false }) : full(w))), "Awaiting verification; no deduction."),
    summary("Week 6 has two unresolved sessions", ten((w) => (w === 6 ? facts(w, { eligible: 5, attended: 3, unknown: 2 }) : full(w))), "Nothing for that week until resolved; the run across the gap is only provisional."),
    summary("One missed week", ten((w) => (w === 4 ? facts(w, { eligible: 5, attended: 1 }) : full(w))), "Grace week keeps the run."),
    summary("Interrupted: two missed weeks", ten((w) => (w === 4 || w === 5 ? facts(w, { eligible: 5, attended: 1 }) : full(w)))),
  ];

  // Late enrolment from week 6 or 9 of 10, at 80% from then on.
  const late = [["floor 50% (provisional)", policy], ["no floor", { ...policy, season: { ...policy.season, lateEnrolmentFloorPercent: 0 } }], ["full target", { ...policy, lateEnrolment: "full-target" }]]
    .flatMap(([mode, variant]) => [6, 9].map((from) => {
      const weeks = (build) => season(10, (w) => (w < from ? facts(w, { eligible: 5, reported: false }) : build(w)));
      const at80 = computeSeason(variant, weeks(full), { eligibleFromWeek: from });
      const best = computeSeason(variant, weeks((w) => facts(w, { eligible: 5, attended: 5, activities: ["quiz", "workshop"] })), { eligibleFromWeek: from });
      return { mode, from, target: at80.target, tiers80: at80.tiersReached, tiersBest: best.tiersReached };
    }));

  // Corrections and duplicates through the append-only ledger.
  const before = ten(full);
  let ledger = reconcileLedger([], before, { seasonId: "s1" });
  const entries = ledger.length;
  ledger = reconcileLedger(ledger, before, { seasonId: "s1" });
  const duplicateAdded = ledger.length - entries;
  const corrected = ten((w) => (w === 2 ? facts(w, { eligible: 5, attended: 3 }) : full(w)));
  ledger = reconcileLedger(ledger, corrected, { seasonId: "s1" });
  const corrections = { duplicateAdded, correctionEntries: ledger.length - entries, totalAfter: ledgerTotal(ledger, "s1"), expected: corrected.xp };

  // Season transition: lifetime XP and momentum carry, season XP restarts.
  const first = ten(full);
  const second = ten((w) => (w <= 2 ? full(w) : facts(w, { eligible: 5, reported: false, closed: false })), { carriedMomentum: first.momentum });
  const transition = { season1: first.xp, season2: second.xp, lifetime: first.xp + second.xp, momentum: second.momentum };

  const suspended = ten(full, { suspended: true });

  return {
    average: averageRate(policy), fairness: fairness(), targetChanges: targetChanges(policy),
    policy: { id: policy.id, version: policy.version }, lengths, grid, loads, irregular, cases, late, corrections, transition,
    suspension: { xp: suspended.xp, held: suspended.unlocksHeld },
    completion: lengths.map((length) => ({
      length,
      at80: completionWeek(policy, season(length, (w) => full(w))),
      at100: completionWeek(policy, season(length, (w) => facts(w, { eligible: 5, attended: 5 }))),
      at100all: completionWeek(policy, season(length, (w) => facts(w, { eligible: 5, attended: 5, activities: ["quiz", "workshop"] }))),
    })),
  };
}

export function renderReport(sim) {
  const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
  return `# Economy simulation results

Generated by \`npm run rise:simulate\` from policy \`${sim.policy.id}\` v${sim.policy.version}. Do not edit by hand.

**This is arithmetic, not evidence about students.** Every attendance pattern below is a constructed input. No real
attendance distribution exists in this repository, so none of these tables predicts how many students would finish.

## Attendance rate by season length
5 sessions a week, attendance spread evenly, no activities. Cells: season XP / target (tiers of 10).

${table(["Attendance", ...sim.lengths.map((l) => `${l} weeks`)], sim.grid.map((row) => [`${row.rate}%`, ...row.results.map((r) => `${r.xp}/${r.target} (${r.tiers})`)]))}

## Different timetables, 10 weeks
The season-long percentage is identical in each row; only the number of sessions a week differs.

${table(["Sessions/week", "XP at 80%", "Tiers at 80%", "Weeks meeting 80%", "XP at 60%", "Tiers at 60%"], sim.loads.map((r) => [r.perWeek, r.xp80, r.tiers80, `${r.weeksMet}/10`, r.xp60, r.tiers60]))}

Finding: XP (and therefore tiers) depends only on the attendance share, but the weekly mission and momentum need
whole sessions. With 1 to 4 sessions a week, "80%" means attending every session in that week.

## Average weekly rate against pooled rate
XP is the sum of each week's rounded-up attendance share, so completion follows the **mean of the weekly shares**, not
the share of all sessions pooled together. ${sim.average.runs} seeded seasons of 10 weeks with 1 to 8 sessions a week:

- ${sim.average.atLeast} had a weekly mean of at least 80%; ${sim.average.shortfalls} of those failed to complete.
- ${sim.average.below} completed with a weekly mean below 80% (rounding up); the lowest was ${(sim.average.lowest * 100).toFixed(2)}%.

${table(["Case", "Weekly mean", "Pooled", "XP / target", "Completes"], sim.average.examples.map((e) => [e.name, `${(e.weekly * 100).toFixed(1)}%`, `${(e.pooled * 100).toFixed(1)}%`, `${e.xp}/${e.target}`, e.complete ? "yes" : "no"]))}

## The weekly mission with 1 to 5 sessions a week
Chance (%) of meeting the week when each session is attended with probability p. Only the first rule is implemented;
the others are shown for the institution to choose from and change nothing.

${table(["Sessions/week", "p", "80% (implemented)", "One absence allowed", "75%", "80% over two weeks"], sim.fairness.map((r) => [r.perWeek, `${r.p}%`, r.adopted, r.oneAbsence, r.at75, r.fortnight]))}

## What a change of target does (XP unchanged)

${table(["Change", "XP", "Target", "Tiers"], sim.targetChanges.map((r) => [r.name, r.xp, r.target, r.tiers]))}

Excusals raise tiers because they are legitimate reductions of what was owed; an all-but-one excusal shows the extreme,
which staff see in the import preview before committing. Ending eligibility leaves the target unchanged.

## Irregular attendance
10 weeks, 5 sessions a week, each session attended independently with probability p, 200 seeded runs.

${table(["p", "Fewest tiers", "Median", "Most", "Runs completing"], sim.irregular.map((r) => [`${r.p}%`, r.min, r.median, r.max, `${r.completed}/200`]))}

Finding: completion depends on the realised share of sessions; a student whose true rate is exactly 80% finishes only
about half the time, because chance decides which side of the line they land on.

## Special cases (10 teaching weeks, 5 sessions a week)

${table(["Case", "XP", "Target", "Tiers", "Momentum now/best", "Pending weeks", "Note"], sim.cases.map((c) => [c.name, c.xp, c.target, c.tiers, c.momentum, c.pending, c.note]))}

## Late enrolment (joins at week 6 or week 9 of 10)

${table(["Rule", "Joins week", "Personal target", "Tiers at 80%", "Tiers at 100% + activities"], sim.late.map((r) => [r.mode, r.from, r.target, r.tiers80, r.tiersBest]))}

## Earliest completion week

${table(["Season", "80% attendance", "100% attendance", "100% + both activities"], sim.completion.map((r) => [`${r.length} weeks`, r.at80 ?? "never", r.at100 ?? "never", r.at100all ?? "never"]))}

## Imports, corrections, transitions, suspension
- Reconciling the same facts twice appended ${sim.corrections.duplicateAdded} ledger entries.
- Correcting one week appended ${sim.corrections.correctionEntries} entry; ledger total ${sim.corrections.totalAfter}, recomputed total ${sim.corrections.expected}.
- Season 1 ${sim.transition.season1} XP, then two weeks of season 2 = ${sim.transition.season2} XP; lifetime ${sim.transition.lifetime}; momentum ${sim.transition.momentum.current} (best ${sim.transition.momentum.best}).
- Suspended account: XP still computed (${sim.suspension.xp}); unlocks held = ${sim.suspension.held}.
`;
}
