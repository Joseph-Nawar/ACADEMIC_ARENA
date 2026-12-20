// One published leaderboard week is addressed as "<academic year>:<week>", e.g. 2026-27:6.
export function weekKey(academicYear, week) {
  return `${academicYear}:${week}`;
}

export function parseWeekKey(value) {
  const match = /^(20\d{2}-\d{2}):([1-9]\d?)$/u.exec(String(value));
  return match ? { academicYear: match[1], week: Number(match[2]) } : null;
}
