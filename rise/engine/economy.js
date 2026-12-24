// Pure, deterministic progression economy. No clock, no randomness, no I/O:
// the same policy and week facts always give the same result. All arithmetic is
// on integers.
//
// Rounding (documented in docs/rise/06-progression-rules.md):
//   weekly attendance XP = ceil(weeklyMaxXp * attended / eligible)
//   mission met          = attended * 100 >= targetPercent * eligible
//   tier threshold       = ceil(seasonTarget * tierPercent / 100)
//   late-enrolment floor = ceil(scheduled teaching weeks * floorPercent / 100)
//
// "Week facts" are the only input about participation:
//   { week, teaching, closed, reported, completeness,
//     sessions: { attended, absent, excused, cancelled, unknown, missing },
//     activities: [{ id, kind, status }], opportunities?: [kind] }
// "closed" means staff have finalised the week. eligible = attended + absent +
// unknown + missing (excused and cancelled sessions are removed). Attendance XP
// and the weekly mission are awarded only for a finalised week whose data is
// complete for this student: nothing provisional ever earns attendance XP.

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const ceilDiv = (a, b) => Math.floor((a + b - 1) / b);

export function computeWeek(policy, facts, { eligibleFromWeek = 1, eligibleToWeek = Infinity } = {}) {
  const sessions = facts.sessions ?? {};
  const attended = count(sessions.attended);
  const unresolved = count(sessions.unknown) + count(sessions.missing);
  const eligible = attended + count(sessions.absent) + unresolved;
  const base = {
    week: facts.week, attended, eligible, unresolved,
    excused: count(sessions.excused), cancelled: count(sessions.cancelled),
    attendanceXp: 0, activityXp: 0, activityCapped: false, met: false, countsTowardTarget: false, activities: [],
    opportunities: [...(facts.opportunities ?? [])], finalized: Boolean(facts.closed),
  };
  if (!facts.teaching) return { ...base, status: "break" };
  if (facts.week < eligibleFromWeek) return { ...base, status: "not-enrolled" };
  // Eligibility has ended. The week stays in the target (see computeSeason).
  if (facts.week > eligibleToWeek) return { ...base, status: "ended", countsTowardTarget: true };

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

  const complete = Boolean(facts.reported) && facts.completeness !== "partial" && unresolved === 0;
  const verified = base.finalized && complete;
  if (verified && eligible > 0) {
    // Rounded up, so a steady timetable at the target share is never short by
    // fractions (2 of 3 sessions is 67, not 66).
    base.attendanceXp = ceilDiv(policy.attendance.weeklyMaxXp * attended, eligible);
    base.met = attended * 100 >= policy.attendance.targetPercent * eligible;
  }

  // Exempt: the finalised register shows nothing was owed (excused, cancelled or
  // no scheduled session). It leaves the target.
  const exempt = verified && eligible === 0;
  base.countsTowardTarget = !exempt;

  let status;
  if (exempt) status = "exempt";
  else if (base.met) status = "met";
  else if (!base.finalized) status = facts.reported ? "open" : "upcoming";
  else if (!complete) status = "pending";
  else status = "missed";
  return { ...base, status };
}

// Consecutive teaching weeks on target.
//  * Breaks, exempt weeks, weeks outside eligibility and weeks not yet finalised
//    neither extend nor break a run.
//  * A finalised missed week spends a grace week if one is left this season (the
//    run is kept but not extended), otherwise the run ends.
//  * "current"/"best" are confirmed. When a later week is finalised while an
//    earlier one still awaits data, the gap is treated as the worst case (the run
//    ends there and no grace is spent after it), so filling the gap can only
//    raise them. A trailing pending week changes nothing: the run stands as of
//    the last verified week. "provisional" is the run if the gaps turn out neutral.
export function computeMomentum(weeks, carried = { current: 0, best: 0 }, { graceWeeks = 0 } = {}) {
  const run = (strict) => {
    let current = carried.current ?? 0;
    let best = Math.max(carried.best ?? 0, current);
    let grace = graceWeeks;
    let gap = false;
    let unresolved = false;
    let graceWeek = null;
    for (const week of weeks) {
      if (week.status === "pending") { gap = true; continue; }
      if (week.status !== "met" && week.status !== "missed") continue;
      if (strict && gap) { current = 0; unresolved = true; gap = false; }
      if (week.status === "met") best = Math.max(best, (current += 1));
      else if (grace > 0 && !unresolved) { grace -= 1; graceWeek = week.week; }
      else current = 0;
    }
    return { current, best, grace, graceWeek };
  };
  const confirmed = run(true);
  const open = run(false);
  return {
    current: confirmed.current, best: confirmed.best,
    provisional: open.current !== confirmed.current ? open.current : null,
    graceAvailable: open.grace, graceWeek: confirmed.graceWeek,
  };
}

// Mission states: met | not-met | pending | not-applicable. An optional mission
// is only ever "not-met" when an opportunity is known to have existed.
export function computeMissions(policy, week) {
  const has = (kind) => week.activities.some((activity) => activity.kind === kind);
  const outside = ["break", "not-enrolled", "ended"].includes(week.status);
  const attendance = outside || week.status === "exempt" ? "not-applicable"
    : week.status === "met" ? "met" : week.status === "missed" ? "not-met" : "pending";
  return [
    {
      id: "attendance", xpNote: "Included in attendance XP", state: attendance, done: attendance === "met",
      available: attendance !== "not-applicable",
      progress: week.attended, goal: ceilDiv(week.eligible * policy.attendance.targetPercent, 100), of: week.eligible,
    },
    ...Object.entries(policy.activities.xp).map(([kind, xp]) => {
      const offered = week.opportunities.includes(kind);
      const state = outside ? "not-applicable" : has(kind) ? "met" : !offered ? "not-applicable" : week.finalized ? "not-met" : "pending";
      return { id: kind, xpNote: `${xp} XP once verified`, state, done: has(kind), available: state !== "not-applicable", progress: has(kind) ? 1 : 0, goal: 1, of: 1 };
    }),
  ];
}

// The personal target. Deterministic in the calendar, the eligibility window and
// the finalised exemptions only:
//   owed   = teaching weeks from the join week to the end of the season,
//            minus finalised exempt weeks
//   floor  = (late joiners only) ceil(scheduled teaching weeks * floor%) minus
//            the student's exempt weeks
//   weeks  = owed = 0 ? 0 : max(owed, floor)
// Pending and future weeks count in full. Eligibility ending early does NOT
// shrink the target, so leaving a season can never unlock a tier.
export function computeTarget(policy, weekFacts, weeks, { eligibleFromWeek = 1 } = {}) {
  const teaching = weekFacts.map((facts, i) => ({ facts, week: weeks[i] })).filter(({ facts }) => facts.teaching);
  const from = policy.lateEnrolment === "full-target" ? 1 : eligibleFromWeek;
  const window = teaching.filter(({ facts }) => facts.week >= from);
  const exempt = window.filter(({ week }) => week.status === "exempt").length;
  const owed = window.length - exempt;
  const late = teaching.length > 0 && from > Math.min(...teaching.map(({ facts }) => facts.week));
  const floor = late ? Math.max(0, ceilDiv(teaching.length * policy.season.lateEnrolmentFloorPercent, 100) - exempt) : 0;
  const targetWeeks = owed === 0 ? 0 : Math.max(owed, floor);
  return { targetWeeks, target: policy.season.targetXpPerTeachingWeek * targetWeeks };
}

export function computeSeason(policy, weekFacts, options = {}) {
  const { eligibleFromWeek = 1, eligibleToWeek = Infinity, carriedMomentum, suspended = false } = options;
  const ordered = [...weekFacts].sort((a, b) => a.week - b.week);
  const weeks = ordered.map((facts) => computeWeek(policy, facts, { eligibleFromWeek, eligibleToWeek }));
  const { targetWeeks, target } = computeTarget(policy, ordered, weeks, { eligibleFromWeek });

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
    weeks, xp, attendanceXp, activityXp, target, targetWeeks, tiers,
    tiersReached: reached,
    nextTier: tiers.find((tier) => !tier.reached) ?? null,
    complete: target > 0 && reached === tiers.length,
    // A suspended account keeps its records; nothing is newly unlocked or
    // announced until it is reactivated and reconciled.
    unlocksHeld: suspended,
    momentum: computeMomentum(weeks, carriedMomentum, { graceWeeks: policy.momentum?.graceWeeksPerSeason ?? 0 }),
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
