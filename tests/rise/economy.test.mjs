import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { computeSeason, computeWeek, computeMomentum, computeMissions, reconcileLedger, ledgerTotal,
  grantEntitlement, revokeSource, ownsItem, reconcileTierEntitlements } from "../../rise/engine/economy.js";
import { PROVISIONAL_POLICY as P, validatePolicy } from "../../rise/engine/policy.js";
import { facts, season, evenAttendance, runSimulations, renderReport } from "../../rise/engine/simulate.js";

const week = (over) => computeWeek(P, facts(1, over));

test("policy is valid, frozen, and refuses a target unreachable at the attendance target", () => {
  assert.deepEqual(validatePolicy(P), []);
  assert.ok(Object.isFrozen(P.season.tierPercents));
  assert.ok(validatePolicy({ ...P, season: { ...P.season, targetXpPerTeachingWeek: 81 } }).includes("target_unreachable_at_attendance_target"));
  assert.ok(validatePolicy({ ...P, season: { ...P.season, tierPercents: [50, 40] } }).includes("tiers"));
});

test("weekly attendance XP is proportional, integer and rounded up", () => {
  assert.equal(week({ eligible: 5, attended: 5 }).attendanceXp, 100);
  assert.equal(week({ eligible: 5, attended: 4 }).attendanceXp, 80);
  assert.equal(week({ eligible: 3, attended: 2 }).attendanceXp, 67);
  assert.equal(week({ eligible: 3, attended: 0 }).attendanceXp, 0);
  for (let eligible = 1; eligible <= 40; eligible += 1) for (let attended = 0; attended <= eligible; attended += 1) {
    const xp = week({ eligible, attended }).attendanceXp;
    assert.ok(Number.isInteger(xp) && xp >= 0 && xp <= 100);
  }
});

test("the attendance mission is met at exactly 80% and never adds XP", () => {
  assert.equal(week({ eligible: 5, attended: 4 }).met, true);
  assert.equal(week({ eligible: 4, attended: 3 }).met, false);
  const met = week({ eligible: 5, attended: 4 });
  assert.equal(met.attendanceXp + met.activityXp, 80);
  assert.equal(computeMissions(P, met).find((m) => m.id === "attendance").done, true);
});

test("activities are 10 each, capped at 20 a week, and repeated ids count once", () => {
  assert.equal(week({ activities: ["quiz"] }).activityXp, 10);
  const many = week({ activities: ["quiz", "quiz", "workshop", "workshop"] });
  assert.equal(many.activityXp, 20);
  assert.equal(many.activityCapped, true);
  const repeated = facts(1);
  repeated.activities = [1, 2, 3].map(() => ({ id: "quiz-1", kind: "quiz", status: "verified" }));
  assert.equal(computeWeek(P, repeated).activityXp, 10);
  repeated.activities = [{ id: "quiz-2", kind: "quiz", status: "pending" }, { id: "x", kind: "login", status: "verified" }];
  assert.equal(computeWeek(P, repeated).activityXp, 0, "pending and unknown kinds earn nothing");
});

test("excused and cancelled sessions leave the denominator; an empty reported week is exempt", () => {
  assert.equal(week({ eligible: 4, attended: 4, excused: 1 }).attendanceXp, 100);
  const exempt = week({ eligible: 0, excused: 5 });
  assert.deepEqual([exempt.status, exempt.countsTowardTarget], ["exempt", false]);
  assert.equal(week({ eligible: 0, cancelled: 5 }).status, "exempt");
});

test("attendance XP is withheld until the week is finalised and complete for that student", () => {
  assert.deepEqual([week({ eligible: 5, attended: 3, unknown: 2 }).status, week({ eligible: 5, attended: 3, unknown: 2 }).attendanceXp], ["pending", 0]);
  // Even a week that is already on target waits for the unresolved session.
  assert.deepEqual([week({ eligible: 5, attended: 4, unknown: 1 }).status, week({ eligible: 5, attended: 4, unknown: 1 }).attendanceXp], ["pending", 0]);
  const open = week({ eligible: 5, attended: 5, closed: false });
  assert.deepEqual([open.status, open.attendanceXp, open.met], ["open", 0, false]);
  assert.equal(week({ eligible: 5, attended: 5 }).attendanceXp, 100);
  assert.equal(week({ eligible: 3, attended: 3, excused: 2 }).attendanceXp, 100);
  // Verified optional activities do not wait for the register.
  assert.equal(week({ eligible: 5, attended: 3, unknown: 2, activities: ["quiz"] }).activityXp, 10);
});

test("a partial weekly aggregate awards no attendance XP until complete", () => {
  const partial = week({ eligible: 2, attended: 2, completeness: "partial" });
  assert.deepEqual([partial.status, partial.attendanceXp], ["pending", 0]);
});

test("a week with nothing imported is pending when closed and upcoming when not", () => {
  assert.equal(week({ reported: false }).status, "pending");
  assert.equal(week({ reported: false, closed: false }).status, "upcoming");
  assert.equal(week({ reported: false }).countsTowardTarget, true);
});

const run = (statuses, carried, graceWeeks = 0) => computeMomentum(statuses.map((status, i) => ({ week: i + 1, status })), carried, { graceWeeks });
const core = (m) => [m.current, m.best, m.provisional];

test("momentum: misses reset, breaks and exempt weeks do not, best is kept", () => {
  assert.deepEqual(core(run(["met", "met", "break", "exempt", "met"])), [3, 3, null]);
  assert.deepEqual(core(run(["met", "met", "met", "missed", "met"])), [1, 3, null]);
  assert.deepEqual(core(run(["met"], { current: 4, best: 6 })), [5, 6, null]);
  assert.deepEqual(core(run(["missed"], { current: 4, best: 6 })), [0, 6, null]);
  assert.deepEqual(core(run(["met", "met", "upcoming", "open"])), [2, 2, null]);
});

test("one grace week keeps a run without extending it", () => {
  const kept = run(["met", "met", "missed", "met"], undefined, 1);
  assert.deepEqual([kept.current, kept.best, kept.graceAvailable, kept.graceWeek], [3, 3, 0, 3]);
  assert.deepEqual(core(run(["met", "missed", "met", "missed", "met"], undefined, 1)), [1, 2, null]);
  // Exempt weeks and weeks without data never spend it.
  assert.equal(run(["met", "exempt", "break", "pending"], undefined, 1).graceAvailable, 1);
});

test("a gap awaiting data never confirms a run across it, and filling it only raises the confirmed run", () => {
  assert.deepEqual(core(run(["met", "met", "pending"])), [2, 2, null], "a trailing gap changes nothing");
  assert.deepEqual(core(run(["met", "met", "pending", "met"])), [1, 2, 3]);
  const statuses = ["met", "missed", "exempt"];
  for (let n = 0; n < 3 ** 6; n += 1) {
    const base = Array.from({ length: 6 }, (_, i) => ["met", "missed", "pending"][Math.floor(n / 3 ** i) % 3]);
    const gap = base.indexOf("pending");
    if (gap < 0 || !base.slice(gap + 1).some((status) => status !== "pending")) continue;
    const before = run(base, undefined, 1);
    for (const status of statuses) {
      const after = run(base.map((value, i) => (i === gap ? status : value)), undefined, 1);
      assert.ok(after.current >= before.current && after.best >= before.best, `${base} -> ${status}`);
    }
  }
});

test("an optional mission is only missed when an opportunity is known to have existed", () => {
  const state = (over, id) => computeMissions(P, week(over)).find((m) => m.id === id).state;
  assert.equal(state({ eligible: 5, attended: 5 }, "quiz"), "not-applicable");
  assert.equal(computeMissions(P, computeWeek(P, { ...facts(1, { eligible: 5 }), opportunities: ["quiz"] })).find((m) => m.id === "quiz").state, "not-met");
  assert.equal(state({ eligible: 5, activities: ["quiz"] }, "quiz"), "met");
  assert.equal(state({ eligible: 5, attended: 1 }, "attendance"), "not-met");
  assert.equal(state({ eligible: 5, unknown: 1 }, "attendance"), "pending");
  assert.equal(state({ eligible: 0, excused: 5 }, "attendance"), "not-applicable");
});

test("consistent 80% attendance with no activities completes every season length and timetable", () => {
  for (const length of [1, 4, 8, 10, 12, 16]) for (const perWeek of [1, 2, 3, 4, 5, 7, 8, 12, 20]) {
    const attended = evenAttendance(Array(length).fill(perWeek), 80);
    const total = attended.reduce((a, b) => a + b, 0);
    if (total * 100 < 80 * length * perWeek) continue; // whole sessions cannot express 80% here
    const result = computeSeason(P, season(length, (w, i) => facts(w, { eligible: perWeek, attended: attended[i] })));
    assert.ok(result.complete, `${length} weeks x ${perWeek}: ${result.xp}/${result.target}`);
  }
});

test("tiers use the documented thresholds", () => {
  const result = computeSeason(P, season(10, (w) => facts(w, { reported: false, closed: false })));
  assert.equal(result.target, 800);
  assert.deepEqual(result.tiers.map((t) => t.threshold), [40, 120, 200, 280, 360, 440, 520, 600, 680, 800]);
  assert.equal(result.tiersReached, 0);
});

test("late joiners are pro-rated, but never below half the scheduled teaching weeks", () => {
  const weeks = (from) => season(10, (w) => facts(w, w < from ? { reported: false } : { attended: 4 }));
  const target = (from, policy = P) => computeSeason(policy, weeks(from), { eligibleFromWeek: from }).target;
  assert.equal(target(3), 640);
  assert.equal(target(9), 400, "floor: ceil(10 * 50%) weeks");
  assert.equal(target(9, { ...P, season: { ...P.season, lateEnrolmentFloorPercent: 0 } }), 160);
  assert.equal(target(9, { ...P, lateEnrolment: "full-target" }), 800);
  assert.equal(computeSeason(P, season(11, (w) => facts(w, { eligible: 0, reported: false })), { eligibleFromWeek: 9 }).targetWeeks, 6, "odd counts round up");
});

test("exempt weeks come off the late floor too, and an all-exempt window owes nothing", () => {
  const excused = (w) => facts(w, { eligible: 0, excused: 5 });
  const one = season(10, (w) => (w === 10 ? excused(w) : facts(w, { attended: 4 })));
  assert.equal(computeSeason(P, one, { eligibleFromWeek: 9 }).targetWeeks, 4);
  const both = season(10, (w) => (w >= 9 ? excused(w) : facts(w, { attended: 4 })));
  assert.deepEqual([computeSeason(P, both, { eligibleFromWeek: 9 }).target, computeSeason(P, both, { eligibleFromWeek: 9 }).tiersReached], [0, 0]);
});

test("eligibility ending never shrinks the target or unlocks a tier", () => {
  const weeks = season(10, (w) => facts(w, { attended: 4 }));
  const left = computeSeason(P, weeks, { eligibleToWeek: 2 });
  assert.deepEqual([left.xp, left.target, left.tiersReached], [160, 800, 2]);
  assert.equal(left.weeks[5].status, "ended");
});

test("a season with nothing owed has no target and unlocks nothing", () => {
  const result = computeSeason(P, season(4, (w) => facts(w, { eligible: 0, excused: 5 })));
  assert.deepEqual([result.target, result.tiersReached, result.complete], [0, 0, false]);
});

test("the ledger is append-only, idempotent and records corrections as new entries", () => {
  const full = season(4, (w) => facts(w, { attended: 4, activities: ["quiz"] }));
  let ledger = reconcileLedger([], computeSeason(P, full), { seasonId: "s" });
  const length = ledger.length;
  assert.equal(reconcileLedger(ledger, computeSeason(P, full), { seasonId: "s" }).length, length);
  const corrected = full.map((w) => (w.week === 2 ? facts(2, { attended: 3 }) : w));
  const next = reconcileLedger(ledger, computeSeason(P, corrected), { seasonId: "s" });
  assert.deepEqual(next.slice(0, length), ledger, "earlier entries are untouched");
  assert.deepEqual(next.slice(length).map((e) => [e.key, e.delta, e.reason]), [["2:attendance", -20, "correction"], ["2:activity", -10, "correction"]]);
  assert.equal(ledgerTotal(next, "s"), computeSeason(P, corrected).xp);
});

test("revoking one source never removes an item another source still grants", () => {
  let owned = grantEntitlement([], { itemId: "scene.a", sourceKind: "arena_pass", sourceRef: "s1:tier-3" });
  owned = grantEntitlement(owned, { itemId: "scene.a", sourceKind: "workshop", sourceRef: "w-7" });
  owned = grantEntitlement(owned, { itemId: "scene.a", sourceKind: "workshop", sourceRef: "w-7" });
  assert.equal(owned.length, 2, "a repeated grant is not a second entitlement");
  owned = revokeSource(owned, { sourceKind: "arena_pass", sourceRef: "s1:tier-3" }, "participation_corrected");
  assert.equal(ownsItem(owned, "scene.a"), true);
  owned = revokeSource(owned, { sourceKind: "workshop", sourceRef: "w-7" }, "granted_in_error");
  assert.equal(ownsItem(owned, "scene.a"), false);
});

test("tier rewards survive a bigger target, are revoked only by correction, and are held while suspended", () => {
  const rewards = [{ id: "title.a", tier: 1 }, { id: "scene.b", tier: 2 }];
  const good = computeSeason(P, season(4, (w) => facts(w, w === 1 ? { attended: 5 } : { reported: false, closed: false })));
  const first = reconcileTierEntitlements([], good, { seasonId: "s", rewards });
  assert.deepEqual(first.unlocked, ["title.a", "scene.b"].slice(0, good.tiersReached));
  const nothing = computeSeason(P, season(4, (w) => facts(w, { reported: false, closed: false })));
  assert.equal(reconcileTierEntitlements(first.entitlements, nothing, { seasonId: "s", rewards }).revoked.length, 0);
  assert.deepEqual(reconcileTierEntitlements(first.entitlements, nothing, { seasonId: "s", rewards, correction: true }).revoked, first.unlocked);
  const held = reconcileTierEntitlements([], { ...good, unlocksHeld: true }, { seasonId: "s", rewards });
  assert.deepEqual([held.entitlements.length, held.unlocked.length], [0, 0]);
});

test("results do not depend on the order of the week facts", () => {
  const weeks = season(10, (w) => facts(w, { attended: w % 6, activities: w % 2 ? ["quiz"] : [] }));
  assert.deepEqual(computeSeason(P, [...weeks].reverse()), computeSeason(P, weeks));
});

test("the committed simulation report matches the engine", async () => {
  const committed = await readFile(new URL("../../docs/rise/05-simulation-results.md", import.meta.url), "utf8");
  assert.equal(committed, renderReport(runSimulations()), "run npm run rise:simulate");
});
