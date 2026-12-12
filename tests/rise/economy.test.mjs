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

test("unresolved sessions give a lower bound that only rises as they resolve", () => {
  const pending = week({ eligible: 5, attended: 3, unknown: 2 });
  assert.deepEqual([pending.status, pending.attendanceXp], ["pending", 60]);
  assert.equal(week({ eligible: 5, attended: 5 }).attendanceXp, 100);
  assert.equal(week({ eligible: 5, attended: 3 }).attendanceXp, 60);
  assert.equal(week({ eligible: 3, attended: 3, excused: 2 }).attendanceXp, 100);
  // Already on target despite an unresolved session: it can only stay met.
  assert.equal(week({ eligible: 5, attended: 4, unknown: 1 }).status, "met");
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

test("momentum: misses reset, breaks, exempt and pending weeks do not, best is kept", () => {
  const run = (statuses, carried) => computeMomentum(statuses.map((status) => ({ status })), carried);
  assert.deepEqual(run(["met", "met", "break", "exempt", "pending", "met"]), { current: 3, best: 3 });
  assert.deepEqual(run(["met", "met", "met", "missed", "met"]), { current: 1, best: 3 });
  assert.deepEqual(run(["met"], { current: 4, best: 6 }), { current: 5, best: 6 });
  assert.deepEqual(run(["missed"], { current: 4, best: 6 }), { current: 0, best: 6 });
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

test("late enrolment pro-rates, full-target and a floor behave as configured", () => {
  const weeks = season(10, (w) => facts(w, w < 6 ? { reported: false } : { attended: 4 }));
  assert.equal(computeSeason(P, weeks, { eligibleFromWeek: 6 }).target, 400);
  assert.equal(computeSeason({ ...P, lateEnrolment: "full-target" }, weeks, { eligibleFromWeek: 6 }).target, 800);
  const floored = { ...P, season: { ...P.season, minTargetWeeks: 7 } };
  assert.equal(computeSeason(floored, weeks, { eligibleFromWeek: 6 }).target, 560);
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
