// Arena: Rise progression policy. Versioned data, not code paths: the engine
// reads every number from a policy object, and every derived result records the
// policy id and version it was computed with. Nothing here names an
// institution, a date or an academic level; those arrive as calendar input.

export const PROVISIONAL_POLICY = deepFreeze({
  id: "rise-provisional",
  version: 2,
  attendance: { weeklyMaxXp: 100, targetPercent: 80 },
  activities: { xp: { quiz: 10, workshop: 10 }, weeklyCapXp: 20 },
  season: {
    targetXpPerTeachingWeek: 80,
    // Percent of the season target at which each of the ten tiers unlocks.
    tierPercents: [5, 15, 25, 35, 45, 55, 65, 75, 85, 100],
    // A student who joins after the first teaching week is pro-rated, but never
    // below this share of the season's scheduled teaching weeks (rounded up).
    // Excused, cancelled and empty weeks still come off that floor, one for one.
    lateEnrolmentFloorPercent: 50,
  },
  momentum: { graceWeeksPerSeason: 1 },
  lateEnrolment: "prorate", // "prorate" | "full-target"
});

export function validatePolicy(policy) {
  const errors = [];
  const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  if (!policy || typeof policy !== "object") return ["policy_missing"];
  if (typeof policy.id !== "string" || !int(policy.version, 1, 1_000_000)) errors.push("identity");
  if (!int(policy.attendance?.weeklyMaxXp, 1, 10_000)) errors.push("weekly_max");
  if (!int(policy.attendance?.targetPercent, 1, 100)) errors.push("target_percent");
  if (!Object.values(policy.activities?.xp ?? {}).every((xp) => int(xp, 0, 1000))) errors.push("activity_xp");
  if (!int(policy.activities?.weeklyCapXp, 0, 10_000)) errors.push("activity_cap");
  if (!int(policy.season?.targetXpPerTeachingWeek, 1, 10_000)) errors.push("season_target");
  // A consistent student at the attendance target must be able to finish.
  const atTarget = Math.floor((policy.attendance?.weeklyMaxXp * policy.attendance?.targetPercent) / 100);
  if (!(policy.season?.targetXpPerTeachingWeek <= atTarget)) errors.push("target_unreachable_at_attendance_target");
  const tiers = policy.season?.tierPercents;
  if (!Array.isArray(tiers) || !tiers.length || !tiers.every((p, i) => int(p, 1, 100) && (i === 0 || p > tiers[i - 1]))) errors.push("tiers");
  if (!int(policy.season?.lateEnrolmentFloorPercent, 0, 100)) errors.push("late_floor");
  if (!int(policy.momentum?.graceWeeksPerSeason, 0, 4)) errors.push("grace_weeks");
  if (!["prorate", "full-target"].includes(policy.lateEnrolment)) errors.push("late_enrolment");
  return errors;
}

export function deepFreeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
