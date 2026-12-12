// Pure, deterministic progression economy. No clock, no randomness, no I/O:
// the same policy and week facts always give the same result. All arithmetic is
// on integers.
//
// Rounding (documented in docs/rise/06-progression-rules.md):
//   weekly attendance XP = ceil(weeklyMaxXp * attended / eligible)
//   mission met          = attended * 100 >= targetPercent * eligible
//   tier threshold       = ceil(seasonTarget * tierPercent / 100)
//
// "Week facts" are the only input about participation:
//   { week, teaching, closed, reported, completeness,
//     sessions: { attended, absent, excused, cancelled, unknown, missing },
//     activities: [{ id, kind, status }] }
// eligible = attended + absent + unknown + missing (excused and cancelled
// sessions are removed). Unresolved sessions stay in the denominator, so a
// week that is still being verified shows a lower bound that only rises.

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const ceilDiv = (a, b) => Math.floor((a + b - 1) / b);

export function computeWeek(policy, facts, { eligibleFromWeek = 1 } = {}) {
  const sessions = facts.sessions ?? {};
  const attended = count(sessions.attended);
  const unresolved = count(sessions.unknown) + count(sessions.missing);
  const eligible = attended + count(sessions.absent) + unresolved;
  const base = {
    week: facts.week, attended, eligible, unresolved,
    excused: count(sessions.excused), cancelled: count(sessions.cancelled),
    attendanceXp: 0, activityXp: 0, activityCapped: false, met: false, countsTowardTarget: false, activities: [],
  };
  if (!facts.teaching) return { ...base, status: "break" };
  if (facts.week < eligibleFromWeek) return { ...base, status: "not-enrolled" };

  // Verified activities count once per id, whatever an import repeats.
  const seen = new Set();
  let raw = 0;
  for (const activity of facts.activities ?? []) {
    if (activity.status !== "verified" || seen.has(activity.id) || !Object.hasOwn(policy.activities.xp, activity.kind)) continue;
    seen.add(activity.id);
    raw += policy.activities.xp[activity.kind];
    base.activities.push({ id: activity.id, kind: activity.kind });
  }
  base.activityXp = Math.min(raw, policy.activities.weeklyCapXp);
  base.activityCapped = raw > policy.activities.weeklyCapXp;

  // A partial aggregate has no trustworthy denominator: nothing is awarded for
  // attendance until the institution marks the week complete.
  const partialAggregate = facts.completeness === "partial";
  if (!partialAggregate && eligible > 0) {
    // Rounded up, so a steady timetable at the target share is never short by
    // fractions (2 of 3 sessions is 67, not 66).
    base.attendanceXp = ceilDiv(policy.attendance.weeklyMaxXp * attended, eligible);
    base.met = attended * 100 >= policy.attendance.targetPercent * eligible;
  }

  // Exempt: the register is in and nothing was owed (all excused or cancelled).
  const exempt = Boolean(facts.reported) && !partialAggregate && eligible === 0;
  base.countsTowardTarget = !exempt;

  let status;
  if (exempt) status = "exempt";
  else if (base.met) status = "met";
  else if (!facts.closed) status = facts.reported ? "open" : "upcoming";
  else if (!facts.reported || partialAggregate || unresolved > 0) status = "pending";
  else status = "missed";
  return { ...base, status };
}

// Consecutive teaching weeks on target. Breaks, exempt weeks, weeks awaiting
// verification and the week still in progress neither extend nor break a run.
export function computeMomentum(weeks, carried = { current: 0, best: 0 }) {
  let current = carried.current ?? 0;
  let best = Math.max(carried.best ?? 0, current);
  for (const week of weeks) {
    if (week.status === "met") best = Math.max(best, (current += 1));
    else if (week.status === "missed") current = 0;
  }
  return { current, best };
}

export function computeMissions(policy, week) {
  const has = (kind) => week.activities.some((activity) => activity.kind === kind);
  const teaching = !["break", "not-enrolled"].includes(week.status);
  return [
    {
      id: "attendance", xpNote: "Included in attendance XP", done: week.met, available: teaching && week.status !== "exempt",
      progress: week.attended, goal: ceilDiv(week.eligible * policy.attendance.targetPercent, 100), of: week.eligible,
    },
    ...Object.entries(policy.activities.xp).map(([kind, xp]) => ({
      id: kind, xpNote: `${xp} XP once verified`, done: has(kind), available: teaching, progress: has(kind) ? 1 : 0, goal: 1, of: 1,
    })),
  ];
}

export function computeSeason(policy, weekFacts, options = {}) {
  const { eligibleFromWeek = 1, carriedMomentum, suspended = false } = options;
  const ordered = [...weekFacts].sort((a, b) => a.week - b.week);
  const from = policy.lateEnrolment === "full-target" ? 1 : eligibleFromWeek;
  const weeks = ordered.map((facts) => computeWeek(policy, facts, { eligibleFromWeek }));
  const targetWeeks = ordered.filter((facts, i) => facts.teaching && facts.week >= from
    && (weeks[i].status === "not-enrolled" || weeks[i].countsTowardTarget)).length;
  const teachingWeeks = ordered.filter((facts) => facts.teaching).length;
  const floor = Math.min(policy.season.minTargetWeeks, teachingWeeks);
  const usedWeeks = targetWeeks === 0 ? 0 : Math.max(targetWeeks, floor);
  const target = policy.season.targetXpPerTeachingWeek * usedWeeks;

  const attendanceXp = weeks.reduce((sum, week) => sum + week.attendanceXp, 0);
  const activityXp = weeks.reduce((sum, week) => sum + week.activityXp, 0);
  const xp = attendanceXp + activityXp;

  const tiers = policy.season.tierPercents.map((percent, index) => {
    const threshold = ceilDiv(target * percent, 100);
    return { tier: index + 1, percent, threshold, reached: target > 0 && xp >= threshold };
  });
  const reached = tiers.filter((tier) => tier.reached).length;
  return {
    policy: { id: policy.id, version: policy.version },
    weeks, xp, attendanceXp, activityXp, target, targetWeeks: usedWeeks, tiers,
    tiersReached: reached,
    nextTier: tiers.find((tier) => !tier.reached) ?? null,
    complete: target > 0 && reached === tiers.length,
    // A suspended account keeps its records; nothing is newly unlocked or
    // announced until it is reactivated and reconciled.
    unlocksHeld: suspended,
    momentum: computeMomentum(weeks, carriedMomentum),
    pendingWeeks: weeks.filter((week) => week.status === "pending").length,
  };
}

// ---------------------------------------------------------------------------
// Append-only XP ledger. Reconciliation appends the difference between what the
// facts now support and what has been recorded; running it twice appends nothing.
export function reconcileLedger(ledger, season, { seasonId }) {
  const balance = new Map();
  for (const entry of ledger) if (entry.seasonId === seasonId) balance.set(entry.key, (balance.get(entry.key) ?? 0) + entry.delta);
  const next = [...ledger];
  const append = (week, source, desired) => {
    const key = `${week}:${source}`;
    const current = balance.get(key) ?? 0;
    const delta = desired - current;
    if (delta === 0) return;
    next.push(Object.freeze({
      seq: next.length + 1, seasonId, key, week, source, delta,
      reason: !balance.has(key) ? "award" : delta > 0 ? "recalculated_up" : "correction",
      policyVersion: season.policy.version,
    }));
  };
  for (const week of season.weeks) {
    append(week.week, "attendance", week.attendanceXp);
    append(week.week, "activity", week.activityXp);
  }
  return next;
}

export const ledgerTotal = (ledger, seasonId) => ledger.reduce((sum, entry) => (seasonId === undefined || entry.seasonId === seasonId ? sum + entry.delta : sum), 0);

// ---------------------------------------------------------------------------
// Item-level entitlements with independent sources. An item is owned while any
// source is active; revoking one source never removes another's.
const sameSource = (a, b) => a.itemId === b.itemId && a.sourceKind === b.sourceKind && a.sourceRef === b.sourceRef;

export function grantEntitlement(entitlements, grant) {
  if (entitlements.some((existing) => sameSource(existing, grant) && !existing.revokedReason)) return entitlements;
  return [...entitlements.filter((existing) => !sameSource(existing, grant)), Object.freeze({ ...grant, revokedReason: null })];
}

export function revokeSource(entitlements, { sourceKind, sourceRef, itemId }, reason) {
  return entitlements.map((existing) => (existing.sourceKind === sourceKind && existing.sourceRef === sourceRef
    && (itemId === undefined || existing.itemId === itemId) && !existing.revokedReason
    ? Object.freeze({ ...existing, revokedReason: reason }) : existing));
}

export const ownsItem = (entitlements, itemId) => entitlements.some((e) => e.itemId === itemId && !e.revokedReason);

// Tier rewards are permanent. A tier that stops being reached is revoked only
// when the change came from an audited correction, never from a calendar or
// policy change.
export function reconcileTierEntitlements(entitlements, season, { seasonId, rewards, correction = false }) {
  if (season.unlocksHeld) return { entitlements, unlocked: [], revoked: [] };
  let next = entitlements;
  const unlocked = [];
  const revoked = [];
  for (const tier of season.tiers) {
    for (const reward of rewards.filter((r) => r.tier === tier.tier)) {
      const source = { itemId: reward.id, sourceKind: "arena_pass", sourceRef: `${seasonId}:tier-${tier.tier}` };
      const has = next.some((e) => sameSource(e, source) && !e.revokedReason);
      if (tier.reached && !has) { next = grantEntitlement(next, source); unlocked.push(reward.id); }
      if (!tier.reached && has && correction) { next = revokeSource(next, source, "participation_corrected"); revoked.push(reward.id); }
    }
  }
  return { entitlements: next, unlocked, revoked };
}
