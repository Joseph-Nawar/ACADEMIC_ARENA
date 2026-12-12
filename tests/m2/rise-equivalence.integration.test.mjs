// The database is authoritative for Rise progression; rise/engine/economy.js is
// the reference. Both must give the same answer for the same policy and facts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { computeMissions, computeSeason } from "../../rise/engine/economy.js";
import { PROVISIONAL_POLICY, validatePolicy } from "../../rise/engine/policy.js";
import { seeded } from "../../rise/engine/simulate.js";

const databaseUrl = process.env.AA_SUPABASE_DB_URL ?? "";
assert.ok(/@(127\.0\.0\.1|\[::1\])/u.test(databaseUrl), "a loopback database URL is required");

const psql = (sql) => execFileSync("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", "-At", "-q"], { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();

function computeInDatabase(cases) {
  const literal = JSON.stringify(cases);
  assert.ok(!literal.includes("$rise$"));
  return JSON.parse(psql(`select jsonb_agg(app_private.rise_compute(c.value -> 'policy', c.value -> 'facts', c.value -> 'options') order by c.position)
    from jsonb_array_elements($rise$${literal}$rise$::jsonb) with ordinality as c(value, position);`));
}

function reference({ policy, facts, options }) {
  const season = computeSeason(policy, facts, {
    eligibleFromWeek: options.eligibleFromWeek, eligibleToWeek: options.eligibleToWeek ?? Infinity,
    carriedMomentum: { current: options.carriedCurrent, best: options.carriedBest },
  });
  return {
    weeks: season.weeks.map((week) => ({
      week: week.week, status: week.status, attendanceXp: week.attendanceXp, activityXp: week.activityXp,
      missions: Object.fromEntries(computeMissions(policy, week).map((mission) => [mission.id, mission.state])),
    })),
    xp: season.xp, attendanceXp: season.attendanceXp, activityXp: season.activityXp,
    target: season.target, targetWeeks: season.targetWeeks,
    tierThresholds: season.tiers.map((tier) => tier.threshold), tiersReached: season.tiersReached,
    nextThreshold: season.nextTier?.threshold ?? null, complete: season.complete,
    momentum: season.momentum, pendingWeeks: season.pendingWeeks,
  };
}

function randomCase(seed) {
  const random = seeded(seed);
  const int = (min, max) => min + Math.floor(random() * (max - min + 1));
  const chance = (p) => random() < p;
  const pick = (list) => list[int(0, list.length - 1)];
  const policy = structuredClone(PROVISIONAL_POLICY);
  if (chance(0.5)) {
    policy.lateEnrolment = pick(["prorate", "full-target"]);
    policy.season.lateEnrolmentFloorPercent = pick([0, 33, 50, 75, 100]);
    policy.momentum.graceWeeksPerSeason = int(0, 3);
    policy.attendance.targetPercent = pick([60, 75, 80, 90, 100]);
    policy.season.targetXpPerTeachingWeek = int(1, policy.attendance.targetPercent);
    policy.activities.weeklyCapXp = pick([0, 10, 20, 30]);
  }
  assert.deepEqual(validatePolicy(policy), []);
  const length = int(1, 16);
  // Mostly-clean seasons as well as noisy ones, so tiers and runs are reached.
  const noise = pick([0.02, 0.1, 0.35]);
  const facts = Array.from({ length }, (_, i) => {
    const eligible = chance(0.1) ? 0 : int(1, 8);
    const unknown = chance(noise) ? int(0, eligible) : 0;
    const missing = chance(noise) ? int(0, eligible - unknown) : 0;
    const attended = eligible - unknown - missing - (chance(0.5) ? int(0, eligible - unknown - missing) : 0);
    const activities = chance(0.4) ? Array.from({ length: int(1, 4) }, () => ({
      id: `a${int(1, 3)}`, kind: pick(["quiz", "workshop", "login"]), status: pick(["verified", "verified", "pending", "void"]),
    })) : [];
    return {
      week: i + 1, teaching: !chance(0.1), closed: !chance(noise), reported: !chance(noise),
      completeness: chance(noise) ? "partial" : "complete",
      sessions: { attended, absent: eligible - attended - unknown - missing, excused: chance(0.2) ? int(1, 3) : 0, cancelled: chance(0.2) ? 1 : 0, unknown, missing },
      activities, opportunities: chance(0.5) ? pick([["quiz"], ["workshop"], ["quiz", "workshop"]]) : [],
    };
  });
  // Facts arrive in no particular order.
  if (chance(0.3)) facts.reverse();
  const from = chance(0.3) ? int(1, length) : 1;
  return {
    policy, facts,
    options: {
      eligibleFromWeek: from, eligibleToWeek: chance(0.15) ? int(from, length) : null,
      carriedCurrent: chance(0.3) ? int(0, 6) : 0, carriedBest: chance(0.3) ? int(0, 9) : 0,
    },
  };
}

test("SQL and the reference engine agree on seeded random seasons", () => {
  const total = 3000;
  let completed = 0;
  let held = 0;
  for (let start = 0; start < total; start += 500) {
    const cases = Array.from({ length: 500 }, (_, i) => randomCase(start + i + 1));
    const results = computeInDatabase(cases);
    cases.forEach((input, i) => {
      const expected = reference(input);
      if (expected.complete) completed += 1;
      if (expected.momentum.provisional !== null) held += 1;
      assert.deepEqual(results[i], expected, `seed ${start + i + 1}: ${JSON.stringify(input)}`);
    });
  }
  // The generator must actually exercise the interesting outcomes.
  assert.ok(completed > 100, `only ${completed} complete seasons`);
  assert.ok(held > 30, `only ${held} provisional runs`);
});

test("SQL seeded policy equals the reference policy", () => {
  const body = JSON.parse(psql("select body from app_private.rise_policies where policy_id = 'rise-provisional' and version = 2;"));
  assert.deepEqual(body, JSON.parse(JSON.stringify(PROVISIONAL_POLICY)));
});
