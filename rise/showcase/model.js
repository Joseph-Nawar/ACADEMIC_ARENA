// The showcase's fictional world. All numbers come from the real engine and the
// real import pipeline (preview -> commit), so the prototypes cannot show a
// value the rules would not produce. State lives in memory only.
import { computeSeason, computeMissions, reconcileTierEntitlements, ownsItem } from "../engine/economy.js";
import { emptyStore, previewImport, commitImport, weekFactsFor, toCsv } from "../engine/imports.js";
import { PROVISIONAL_POLICY as POLICY } from "../engine/policy.js";

const STUDENT = "demo-s01";
const ROSTER = new Set([STUDENT]);
const SESSIONS = 5;
const BREAK_WEEK = 6;

export const SEASON_NAME = "Ascent";

// One reward per tier. "provisional" art is drawn in code for this prototype;
// "concept" items have no character artwork and cannot be worn.
export const REWARDS = [
  { tier: 1, id: "title.kickoff", type: "title", name: "Kickoff", art: "provisional" },
  { tier: 2, id: "emblem.spark", type: "emblem", name: "Spark crest", art: "provisional" },
  { tier: 3, id: "scene.nightlaps", type: "scene", name: "Night laps", art: "provisional" },
  { tier: 4, id: "title.showingup", type: "title", name: "Showing up", art: "provisional" },
  { tier: 5, id: "frame.relay", type: "frame", name: "Relay frame", art: "provisional" },
  { tier: 6, id: "scene.sunrise", type: "scene", name: "Sunrise stadium", art: "provisional" },
  { tier: 7, id: "apparel.cap", type: "apparel", name: "Ascent cap", art: "concept" },
  { tier: 8, id: "emblem.ridge", type: "emblem", name: "Ridgeline crest", art: "provisional" },
  { tier: 9, id: "apparel.jacket", type: "apparel", name: "Ascent jacket", art: "concept" },
  { tier: 10, id: "scene.summit", type: "scene", name: "The summit", art: "provisional" },
];
export const rewardById = (id) => REWARDS.find((reward) => reward.id === id) ?? null;
export const TYPE_LABEL = { title: "Title", emblem: "Crest", scene: "Scene", frame: "Frame", apparel: "Apparel" };
export const wearable = (reward) => reward.type !== "apparel";

export const CHARACTERS = [
  ["ines", "Ines"], ["mira", "Mira"], ["sara", "Sara"], ["tobi", "Tobi"], ["zahra", "Zahra"], ["leo", "Leo"],
];

export const SCENARIOS = [
  ["new", "New student"],
  ["partway", "Partway through"],
  ["earned", "Newly earned reward"],
  ["complete", "Completed season"],
  ["pending", "Awaiting verification"],
  ["break", "Scheduled break"],
  ["returning", "Returning after a gap"],
];

// calendar week -> [attended, quiz, workshop, unknown]
const HISTORY = {
  new: { now: 1, weeks: {} },
  partway: { now: 7, weeks: { 1: [3], 2: [4, 1], 3: [4], 4: [5, 1, 1], 5: [4] } },
  earned: { now: 7, weeks: { 1: [3], 2: [4, 1], 3: [4], 4: [5, 1, 1], 5: [4] }, thenImport: true },
  complete: { now: 11, closedThrough: 11, weeks: { 1: [5, 1], 2: [4, 1], 3: [4], 4: [5, 1, 1], 5: [4], 7: [5], 8: [4, 1], 9: [5], 10: [4, 0, 1], 11: [5, 1] } },
  pending: { now: 8, weeks: { 1: [3], 2: [4, 1], 3: [4], 4: [5, 1, 1], 5: [4], 7: [3, 1, 0, 2] } },
  break: { now: 6, weeks: { 1: [3], 2: [4, 1], 3: [4], 4: [5, 1, 1], 5: [4] } },
  returning: { now: 7, weeks: { 1: [4, 1], 2: [5], 3: [4, 0, 1], 4: [1], 5: [0] } },
};

const PREVIOUS = { name: "Season zero", xp: 660, target: 800, tiers: 8, best: 3 };

export const teachingNumber = (week) => (week === BREAK_WEEK ? null : week > BREAK_WEEK ? week - 1 : week);
const calendar = (closedThrough) => Array.from({ length: 11 }, (_, i) => ({ week: i + 1, teaching: i + 1 !== BREAK_WEEK, closed: i + 1 <= closedThrough }));
const schedule = Array.from({ length: 11 }, (_, i) => i + 1).filter((w) => w !== BREAK_WEEK)
  .flatMap((week) => Array.from({ length: SESSIONS }, (_, i) => ({ session_id: `w${week}-s${i + 1}`, week, cancelled: false })));

let batchNumber = 0;
function importWeek(store, season, week, [attended, quiz = 0, workshop = 0, unknown = 0], correctionReason = "") {
  const rows = Array.from({ length: SESSIONS }, (_, i) => ({
    season_id: season, teaching_week: week, session_id: `w${week}-s${i + 1}`, student_ref: STUDENT,
    status: i < attended ? "attended" : i < attended + unknown ? "unknown" : "absent", correction_reason: correctionReason,
  }));
  const activities = [["quiz", quiz], ["workshop", workshop]].filter(([, on]) => on).map(([kind]) => ({
    season_id: season, teaching_week: week, activity_id: `${kind}-w${week}`, kind, student_ref: STUDENT, status: "verified", correction_reason: "",
  }));
  const summary = { creates: 0, updates: 0, unchanged: 0, rows: rows.length + activities.length };
  let next = store;
  for (const [contract, list] of [["sessions", rows], ["activities", activities]]) {
    if (!list.length) continue;
    const preview = previewImport(next, { id: `demo-batch-${(batchNumber += 1)}`, contract, mode: "patch", csv: toCsv(contract, list) }, ROSTER);
    const result = commitImport(next, preview, { actor: "fictional-staff" });
    if (!result.ok) throw new Error(`showcase import failed: ${result.code}`);
    summary.creates += preview.creates.length;
    summary.updates += preview.updates.length;
    summary.unchanged += preview.unchanged;
    next = result.store;
  }
  return { store: next, summary };
}

export function createWorld(scenario) {
  const script = HISTORY[scenario] ?? HISTORY.partway;
  const world = {
    scenario, seasonNumber: 1, seasonId: "demo-s1", now: script.now,
    closedThrough: script.closedThrough ?? script.now - 1,
    store: emptyStore(), entitlements: [], equipped: {}, fresh: [], queue: [], lastImport: null,
    history: scenario === "new" ? [] : [PREVIOUS],
  };
  for (const [week, record] of Object.entries(script.weeks)) world.store = importWeek(world.store, world.seasonId, Number(week), record).store;
  settle(world);
  world.queue = [];
  world.fresh = [];
  // A student already part-way has worn something.
  if (world.scenario !== "new") {
    const owned = (id) => ownsItem(world.entitlements, id);
    if (owned("title.showingup")) world.equipped.title = "title.showingup";
    if (owned("scene.nightlaps")) world.equipped.scene = "scene.nightlaps";
  }
  if (script.thenImport) simulateImport(world);
  return world;
}

function compute(world) {
  const facts = weekFactsFor(world.store, { studentRef: STUDENT, seasonId: world.seasonId, contract: "sessions", calendar: calendar(world.closedThrough), schedule });
  const best = Math.max(0, ...world.history.map((season) => season.best));
  return computeSeason(POLICY, facts, { carriedMomentum: { current: 0, best } });
}

// Grant what the season now supports and queue each new reward for one reveal.
function settle(world) {
  const season = compute(world);
  const rewards = REWARDS.map((reward) => ({ ...reward, id: world.seasonNumber === 1 ? reward.id : `${reward.id}.s${world.seasonNumber}` }));
  const result = reconcileTierEntitlements(world.entitlements, season, { seasonId: world.seasonId, rewards });
  world.entitlements = result.entitlements;
  const unlocked = result.unlocked.map((id) => id.replace(/\.s\d+$/u, ""));
  world.queue.push(...unlocked);
  world.fresh = [...new Set([...world.fresh, ...unlocked])];
}

// The development control: one fictional staff import. Resolves a week that is
// awaiting verification first, otherwise verifies the current teaching week.
export function simulateImport(world, record = [4, 1]) {
  const before = buildView(world);
  if (before.complete && world.closedThrough >= 11) return null;
  const pending = before.form.find((entry) => entry.status === "pending");
  let week;
  if (pending) {
    week = pending.week;
    record = [SESSIONS, record[1]];
  } else {
    week = world.now;
    const reported = before.form.find((entry) => entry.week === week)?.reported;
    if (week === BREAK_WEEK || reported) week += 1;
    if (week === BREAK_WEEK) week += 1;
    if (week > 11) return null;
    world.now = week;
    world.closedThrough = Math.max(world.closedThrough, week);
  }
  const { store, summary } = importWeek(world.store, world.seasonId, week, record, pending ? "late_evidence" : "");
  world.store = store;
  settle(world);
  world.lastImport = { ...summary, week: teachingNumber(week), fromXp: before.xp, toXp: compute(world).xp, fromTrack: before.track, resolved: Boolean(pending) };
  return world.lastImport;
}

export function finishSeason(world) {
  for (let guard = 0; guard < 16; guard += 1) if (!simulateImport(world, [5, guard % 2])) break;
  world.closedThrough = 11;
  world.now = 11;
  settle(world);
  world.lastImport = null;
}

export function startNextSeason(world) {
  const view = buildView(world);
  if (!view.complete) return false;
  world.history = [...world.history, { name: `Season ${view.seasonNumber}: ${SEASON_NAME}`, xp: view.xp, target: view.target, tiers: view.tiersReached, best: view.momentum.best }];
  Object.assign(world, { seasonNumber: world.seasonNumber + 1, seasonId: `demo-s${world.seasonNumber + 1}`, now: 1, closedThrough: 0, store: emptyStore(), queue: [], fresh: [], lastImport: null });
  return true;
}

export function equip(world, id) {
  const reward = rewardById(id);
  if (!reward || !wearable(reward) || !world.entitlements.some((e) => e.itemId.replace(/\.s\d+$/u, "") === id && !e.revokedReason)) return false;
  if (world.equipped[reward.type] === id) delete world.equipped[reward.type];
  else world.equipped[reward.type] = id;
  return true;
}

// Position along a ten-checkpoint route: 0 at the start, n at checkpoint n.
function trackPosition(xp, tiers) {
  let previous = 0;
  for (const tier of tiers) {
    if (xp < tier.threshold) return tier.tier - 1 + (xp - previous) / (tier.threshold - previous || 1);
    previous = tier.threshold;
  }
  return tiers.length;
}

export function buildView(world) {
  const season = compute(world);
  const owned = new Set(world.entitlements.filter((e) => !e.revokedReason).map((e) => e.itemId.replace(/\.s\d+$/u, "")));
  const tiers = season.tiers.map((tier) => {
    const reward = REWARDS[tier.tier - 1];
    return { ...tier, reward, owned: owned.has(reward.id), fresh: world.fresh.includes(reward.id) };
  });
  const form = season.weeks.map((week) => ({
    week: week.week, label: teachingNumber(week.week), status: week.status, xp: week.attendanceXp + week.activityXp,
    attended: week.attended, eligible: week.eligible, unresolved: week.unresolved, current: week.week === world.now,
    reported: ![ "upcoming", "break" ].includes(week.status) && (week.eligible > week.unresolved || week.activityXp > 0),
  }));
  const current = season.weeks.find((week) => week.week === world.now);
  const lifetimeXp = world.history.reduce((sum, s) => sum + s.xp, 0) + season.xp;
  const nextTier = tiers.find((tier) => !tier.reached) ?? null;
  const met = form.filter((entry) => entry.status === "met").length;
  const quizzes = season.weeks.reduce((n, w) => n + w.activities.filter((a) => a.kind === "quiz").length, 0);
  const workshops = season.weeks.reduce((n, w) => n + w.activities.filter((a) => a.kind === "workshop").length, 0);
  const past = world.history.length > 0;
  return {
    scenario: world.scenario, seasonNumber: world.seasonNumber, seasonName: SEASON_NAME,
    now: world.now, weekNumber: teachingNumber(world.now), onBreak: world.now === BREAK_WEEK, teachingWeeks: 10,
    xp: season.xp, target: season.target, progress: season.target ? Math.min(1, season.xp / season.target) : 0,
    track: trackPosition(season.xp, season.tiers),
    tiers, tiersReached: season.tiersReached, complete: season.complete,
    next: nextTier ? { ...nextTier, toGo: nextTier.threshold - season.xp } : null,
    missions: computeMissions(POLICY, current), weekStatus: current.status,
    momentum: season.momentum, form, pendingWeeks: form.filter((entry) => entry.status === "pending"),
    lifetimeXp, history: world.history, equipped: { ...world.equipped }, fresh: [...world.fresh],
    achievements: [
      { id: "first-week", name: "First week on the board", how: "One verified week on target", earned: met > 0 || past },
      { id: "run-3", name: "Three in a row", how: "Three teaching weeks on target", earned: season.momentum.best >= 3 },
      { id: "run-6", name: "Six in a row", how: "Six teaching weeks on target", earned: season.momentum.best >= 6 },
      { id: "workshop", name: "Hands on", how: "A verified workshop", earned: workshops > 0 || past },
      { id: "quiz-5", name: "Quiz regular", how: "Five verified quizzes in one season", earned: quizzes >= 5 },
      { id: "finisher", name: "Season finisher", how: "Reach tier 10", earned: season.complete || world.history.some((s) => s.tiers >= 10) },
    ],
    canImport: !(world.closedThrough >= 11 && !form.some((entry) => entry.status === "pending")),
    lastImport: world.lastImport,
  };
}
