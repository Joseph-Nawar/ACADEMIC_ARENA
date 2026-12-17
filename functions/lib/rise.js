// Arena: Rise request parsing and response shaping. The database is the
// authority; this bounds input before it gets there and drops anything a
// response should not carry.
import { UUID_PATTERN } from "./route-auth.js";

export const MAX_FILE_BYTES = 384 * 1024;
export const MAX_ROWS = 5000;
const MAX_ERRORS = 25;

export const RISE_COLUMNS = Object.freeze({
  roster: ["season_id", "student_ref", "username", "from_week", "to_week"],
  schedule: ["season_id", "teaching_week", "session_id", "course_ref", "cancelled"],
  enrolment: ["season_id", "student_ref", "course_ref", "from_week", "to_week"],
  sessions: ["season_id", "teaching_week", "session_id", "student_ref", "status", "correction_reason"],
  weekly: ["season_id", "teaching_week", "student_ref", "attended_count", "eligible_count", "excused_count", "cancelled_count", "completeness", "correction_reason"],
  activities: ["season_id", "teaching_week", "activity_id", "kind", "student_ref", "status", "correction_reason"],
});
export const REASONS = new Set(["register_error", "late_evidence", "excusal_approved", "session_cancelled", "identity_error"]);
export const SLOTS = new Set(["title", "emblem", "scene", "frame", "accent", "banner"]);
export const ITEM_PATTERN = /^[a-z][a-z0-9._-]{2,63}$/u;
export const SEASON_KEY = /^[a-z0-9][a-z0-9-]{2,31}$/u;
export const TITLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .:&-]{0,47}$/u;
// Every value in every Rise file fits this: no quotes, spaces, formulae or markup.
const CELL = /^[a-z0-9._:-]{0,64}$/u;

export const validId = (value) => typeof value === "string" && UUID_PATTERN.test(value);
export const validRevision = (value) => Number.isSafeInteger(value) && value > 0;
export const validWeek = (value) => Number.isSafeInteger(value) && value >= 1 && value <= 60;

export function templateCsv(kind) {
  return Object.hasOwn(RISE_COLUMNS, kind) ? `${RISE_COLUMNS[kind].join(",")}\n` : null;
}

// Returns { rows } (objects of strings, one per data line, in file order) or { errors }.
export function parseRiseCsv(text, kind) {
  const columns = Object.hasOwn(RISE_COLUMNS, kind) ? RISE_COLUMNS[kind] : null;
  const failed = (line, message) => ({ errors: [{ line, message }] });
  if (!columns) return failed(0, "Unknown file type.");
  if (typeof text !== "string" || text.length === 0) return failed(0, "The file is empty.");
  if (new TextEncoder().encode(text).byteLength > MAX_FILE_BYTES) return failed(0, "The file is larger than 384 KB. Split it.");
  const lines = text.replace(/^﻿/u, "").split(/\r?\n/u);
  while (lines.length && lines.at(-1) === "") lines.pop();
  if (lines.length === 0 || lines[0] !== columns.join(",")) return failed(1, `The first line must be exactly: ${columns.join(",")}`);
  if (lines.length - 1 > MAX_ROWS) return failed(0, `The file has more than ${MAX_ROWS} rows. Split it.`);
  const rows = [];
  const errors = [];
  for (let index = 1; index < lines.length && errors.length < MAX_ERRORS; index += 1) {
    const cells = lines[index].split(",");
    if (cells.length !== columns.length) errors.push({ line: index + 1, message: `Expected ${columns.length} values.` });
    else if (!cells.every((cell) => CELL.test(cell))) {
      errors.push({ line: index + 1, message: "Use lowercase letters, numbers, dot, dash, underscore or colon only." });
    } else rows.push(Object.fromEntries(columns.map((name, i) => [name, cells[i]])));
  }
  return errors.length ? { errors } : { rows };
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function validWeeks(weeks) {
  return Array.isArray(weeks) && weeks.length >= 1 && weeks.length <= 60 &&
    new Set(weeks.map((w) => w?.week)).size === weeks.length &&
    weeks.every((w) => w && typeof w === "object" && !Array.isArray(w) &&
      Object.keys(w).every((key) => ["week", "teaching", "label", "opportunities"].includes(key)) &&
      validWeek(w.week) && typeof w.teaching === "boolean" &&
      (w.label === undefined || w.label === "" || (typeof w.label === "string" && TITLE_PATTERN.test(w.label))) &&
      (w.opportunities === undefined || (Array.isArray(w.opportunities) && w.opportunities.every((o) => o === "quiz" || o === "workshop"))));
}

// ---------------------------------------------------------------------------
// The student projection: an allowlist, so a new database field is never
// exposed by accident.
const int = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
const optionalInt = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const text = (value, max = 64) => (typeof value === "string" ? value.slice(0, max) : null);
const MISSION = new Set(["met", "not-met", "pending", "not-applicable"]);
const mission = (value) => (MISSION.has(value) ? value : "pending");
const list = (value, max = 100) => (Array.isArray(value) ? value.slice(0, max) : []);
const item = (row) => ({ item: text(row?.item), slot: SLOTS.has(row?.slot) ? row.slot : null, label: text(row?.label, 48) });

export function studentProjection(data) {
  const progress = data?.progress;
  return {
    state: ["none", "pending", "open", "closed"].includes(data?.state) ? data.state : "none",
    updating: data?.updating === true,
    season: data?.season ? { key: text(data.season.key), title: text(data.season.title, 48), synthetic: data.season.synthetic === true } : null,
    lifetimeXp: int(data?.lifetimeXp),
    progress: progress ? {
      xp: int(progress.xp), tier: int(progress.tier), xpToNextTier: optionalInt(progress.xpToNextTier), complete: progress.complete === true,
      momentum: {
        current: int(progress.momentum?.current), best: int(progress.momentum?.best),
        provisional: optionalInt(progress.momentum?.provisional), graceAvailable: progress.momentum?.graceAvailable === true,
      },
      awaitingVerification: progress.awaitingVerification === true,
      correctedAt: text(progress.correctedAt, 40), updatedAt: text(progress.updatedAt, 40),
    } : null,
    weeks: list(data?.weeks, 60).map((week) => ({
      week: int(week?.week), label: text(week?.label, 48),
      attendance: mission(week?.attendance), quiz: mission(week?.quiz), workshop: mission(week?.workshop),
    })),
    track: list(data?.track).map((row) => ({ tier: int(row?.tier), ...item(row), owned: row?.owned === true, artApproved: row?.artApproved === true })),
    owned: list(data?.owned).map(item),
    loadout: Object.fromEntries(Object.entries(data?.loadout ?? {}).filter(([slot, key]) => SLOTS.has(slot) && typeof key === "string")),
    receipts: list(data?.receipts, 50).map((row) => ({ id: text(row?.id), ...item(row), earnedAt: text(row?.earnedAt, 40) })),
    history: list(data?.history, 24).map((row) => ({
      key: text(row?.key), title: text(row?.title, 48), xp: int(row?.xp), tier: int(row?.tier),
      complete: row?.complete === true, bestMomentum: int(row?.bestMomentum),
    })),
    achievements: list(data?.achievements, 100).map((key) => text(key)).filter(Boolean),
  };
}

export function journeyProjection(data) {
  const change = data?.change;
  return {
    thresholds: list(data?.thresholds, 10).map(int),
    change: change && optionalInt(change.previousXp) !== null
      ? { previousXp: int(change.previousXp), previousTier: int(change.previousTier), changedAt: text(change.changedAt, 40) }
      : null,
  };
}
