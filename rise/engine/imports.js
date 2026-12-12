// Participation import contracts: strict parse -> preview -> commit, as pure
// functions over an in-memory store. Contract A is session-level; contract B is
// weekly aggregates. B is never expanded into invented sessions.
//
// Rows carry an opaque student_ref issued by the institution mapping, never a
// name, student number, email or grade.

export const CONTRACTS = Object.freeze({
  sessions: {
    columns: ["season_id", "teaching_week", "session_id", "student_ref", "status", "correction_reason"],
    key: (r) => `${r.season_id}|${r.session_id}|${r.student_ref}`,
    values: ["status"],
  },
  weekly: {
    columns: ["season_id", "teaching_week", "student_ref", "attended_count", "eligible_count", "excused_count", "cancelled_count", "completeness", "correction_reason"],
    key: (r) => `${r.season_id}|${r.teaching_week}|${r.student_ref}`,
    values: ["attended_count", "eligible_count", "excused_count", "cancelled_count", "completeness"],
  },
  activities: {
    columns: ["season_id", "teaching_week", "activity_id", "kind", "student_ref", "status", "correction_reason"],
    key: (r) => `${r.season_id}|${r.activity_id}|${r.student_ref}`,
    values: ["kind", "status", "teaching_week"],
  },
});

export const SESSION_STATUSES = Object.freeze(["attended", "absent", "excused", "cancelled", "unknown"]);
export const ACTIVITY_STATUSES = Object.freeze(["verified", "pending", "void"]);
export const CORRECTION_REASONS = Object.freeze(["register_error", "late_evidence", "excusal_approved", "session_cancelled", "identity_error"]);
export const MAX_ROWS = 20000;

const KEY = /^[a-z0-9][a-z0-9._:-]{0,47}$/u;
const COUNT = /^(0|[1-9][0-9]{0,2})$/u;

export function parseCsv(contractName, text) {
  const contract = CONTRACTS[contractName];
  const errors = [];
  if (!contract) return { rows: [], errors: [{ line: 0, code: "unknown_contract" }] };
  const lines = String(text).replace(/^﻿/u, "").split(/\r?\n/u);
  while (lines.length && lines.at(-1).trim() === "") lines.pop();
  const header = (lines.shift() ?? "").split(",").map((name) => name.trim());
  if (header.join() !== contract.columns.join()) return { rows: [], errors: [{ line: 1, code: "bad_header" }] };
  if (lines.length > MAX_ROWS) return { rows: [], errors: [{ line: 0, code: "too_many_rows" }] };
  const rows = [];
  lines.forEach((line, index) => {
    const number = index + 2;
    const fields = line.split(",");
    if (fields.length !== contract.columns.length) return errors.push({ line: number, code: "field_count" });
    const row = Object.fromEntries(contract.columns.map((name, i) => [name, fields[i].trim()]));
    const problem = validateRow(contractName, row);
    if (problem) errors.push({ line: number, code: problem });
    else rows.push({ ...row, line: number });
    return undefined;
  });
  return { rows, errors };
}

function validateRow(contractName, row) {
  if (!KEY.test(row.season_id)) return "season_id";
  if (!COUNT.test(row.teaching_week) || Number(row.teaching_week) < 1) return "teaching_week";
  if (!KEY.test(row.student_ref)) return "student_ref";
  if (row.correction_reason && !CORRECTION_REASONS.includes(row.correction_reason)) return "correction_reason";
  if (contractName === "sessions") {
    if (!KEY.test(row.session_id)) return "session_id";
    if (!SESSION_STATUSES.includes(row.status)) return "status";
  } else if (contractName === "activities") {
    if (!KEY.test(row.activity_id)) return "activity_id";
    if (!["quiz", "workshop"].includes(row.kind)) return "kind";
    if (!ACTIVITY_STATUSES.includes(row.status)) return "status";
  } else {
    for (const name of ["attended_count", "eligible_count", "excused_count", "cancelled_count"]) if (!COUNT.test(row[name])) return name;
    if (Number(row.attended_count) > Number(row.eligible_count)) return "attended_exceeds_eligible";
    if (!["complete", "partial"].includes(row.completeness)) return "completeness";
  }
  return null;
}

export const emptyStore = () => ({ revision: 0, records: new Map(), batches: [], audit: [] });

const same = (contract, a, b) => contract.values.every((name) => a[name] === b[name]);

// batch: { id, contract, mode: "patch" | "replace", scope: { seasonId, weeks: [] }, csv }
// "patch" touches only the rows present. "replace" declares the file to be the
// complete truth for its season and weeks: stored rows in scope that are absent
// are removed (and become "missing", never "absent").
export function previewImport(store, batch, roster) {
  const contract = CONTRACTS[batch.contract];
  const parsed = parseCsv(batch.contract, batch.csv);
  const preview = {
    batchId: batch.id, contract: batch.contract, mode: batch.mode, baseRevision: store.revision,
    errors: [...parsed.errors], creates: [], updates: [], removals: [], unchanged: 0, duplicates: 0, unmatched: [], alreadyCommitted: false,
  };
  if (!contract || !["patch", "replace"].includes(batch.mode)) {
    preview.errors.push({ line: 0, code: "bad_batch" });
    return preview;
  }
  preview.fingerprint = fingerprint(`${batch.contract}|${batch.mode}|${JSON.stringify(batch.scope ?? null)}|${batch.csv}`);
  // The same file again is a no-op only if nothing has changed since.
  const last = store.batches.at(-1);
  if (last && last.fingerprint === preview.fingerprint) preview.alreadyCommitted = true;

  const weeks = new Set((batch.scope?.weeks ?? []).map(Number));
  if (batch.mode === "replace" && (!batch.scope?.seasonId || !weeks.size)) preview.errors.push({ line: 0, code: "replace_needs_scope" });

  const incoming = new Map();
  for (const row of parsed.rows) {
    if (!roster.has(row.student_ref)) { preview.unmatched.push({ line: row.line, studentRef: row.student_ref }); continue; }
    if (batch.mode === "replace" && (row.season_id !== batch.scope?.seasonId || !weeks.has(Number(row.teaching_week)))) {
      preview.errors.push({ line: row.line, code: "outside_scope" });
      continue;
    }
    const key = `${batch.contract}|${contract.key(row)}`;
    const previous = incoming.get(key);
    if (previous) {
      if (same(contract, previous, row)) preview.duplicates += 1;
      else preview.errors.push({ line: row.line, code: "conflicting_duplicate" });
      continue;
    }
    incoming.set(key, row);
  }

  for (const [key, row] of incoming) {
    const existing = store.records.get(key);
    if (!existing) preview.creates.push({ key, row });
    else if (same(contract, existing.row, row) && !existing.removed) preview.unchanged += 1;
    else if (!row.correction_reason && !isResolution(batch.contract, existing, row)) preview.errors.push({ line: row.line, code: "correction_reason_required" });
    else preview.updates.push({ key, row, before: existing.row, revision: existing.revision + 1 });
  }
  if (batch.mode === "replace") {
    for (const [key, existing] of store.records) {
      if (existing.removed || existing.contract !== batch.contract || incoming.has(key)) continue;
      if (existing.row.season_id === batch.scope?.seasonId && weeks.has(Number(existing.row.teaching_week))) preview.removals.push({ key, before: existing.row });
    }
  }
  return preview;
}

// Filling in something that was never determined is not a correction.
function isResolution(contractName, existing, row) {
  if (existing.removed) return true;
  if (contractName === "sessions") return existing.row.status === "unknown";
  if (contractName === "activities") return existing.row.status === "pending";
  return existing.row.completeness === "partial";
}

export function commitImport(store, preview, { actor, acknowledgeUnmatched = false } = {}) {
  if (preview.baseRevision !== store.revision) return { ok: false, code: "preview_out_of_date", store };
  if (preview.errors.length) return { ok: false, code: "preview_has_errors", store };
  if (preview.unmatched.length && !acknowledgeUnmatched) return { ok: false, code: "unmatched_not_acknowledged", store };
  if (!actor) return { ok: false, code: "actor_required", store };
  if (preview.alreadyCommitted || (!preview.creates.length && !preview.updates.length && !preview.removals.length)) {
    return { ok: true, code: "no_change", store };
  }
  const records = new Map(store.records);
  const audit = [...store.audit];
  const revision = store.revision + 1;
  const log = (action, key, before, after) => audit.push(Object.freeze({ revision, batchId: preview.batchId, actor, action, key, before, after }));
  for (const { key, row } of preview.creates) {
    records.set(key, { contract: preview.contract, row, revision: 1, removed: false });
    log("create", key, null, row);
  }
  for (const { key, row, before, revision: rowRevision } of preview.updates) {
    records.set(key, { contract: preview.contract, row, revision: rowRevision, removed: false });
    log("update", key, before, row);
  }
  for (const { key, before } of preview.removals) {
    records.set(key, { ...records.get(key), removed: true, revision: records.get(key).revision + 1 });
    log("remove", key, before, null);
  }
  const batches = [...store.batches, Object.freeze({ id: preview.batchId, revision, fingerprint: preview.fingerprint, actor })];
  return { ok: true, code: "committed", store: { revision, records, batches, audit } };
}

// Short deterministic content hash (FNV-1a). Identity for idempotency only;
// Batch 2 uses SHA-256 in the database.
export function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------------------
// Week facts for one student. calendar: [{ week, teaching, closed }].
// schedule (contract A): [{ session_id, week, cancelled }] this student is
// enrolled for; a scheduled session with no record is "missing", not "absent".
export function weekFactsFor(store, { studentRef, seasonId, contract, calendar, schedule = [] }) {
  const rows = [...store.records.values()].filter((r) => !r.removed && r.row.season_id === seasonId && r.row.student_ref === studentRef);
  return calendar.map(({ week, teaching, closed }) => {
    const inWeek = rows.filter((r) => Number(r.row.teaching_week) === week);
    const activities = inWeek.filter((r) => r.contract === "activities").map((r) => ({ id: r.row.activity_id, kind: r.row.kind, status: r.row.status }));
    const sessions = { attended: 0, absent: 0, excused: 0, cancelled: 0, unknown: 0, missing: 0 };
    let reported = false;
    let completeness = "complete";
    if (contract === "sessions") {
      const recorded = new Map(inWeek.filter((r) => r.contract === "sessions").map((r) => [r.row.session_id, r.row.status]));
      const planned = schedule.filter((s) => s.week === week);
      for (const session of planned) {
        if (session.cancelled) sessions.cancelled += 1;
        else if (recorded.has(session.session_id)) sessions[recorded.get(session.session_id)] += 1;
        else sessions.missing += 1;
      }
      reported = recorded.size > 0 || (planned.length > 0 && planned.every((s) => s.cancelled));
    } else {
      const record = inWeek.find((r) => r.contract === "weekly")?.row;
      if (record) {
        reported = true;
        completeness = record.completeness;
        sessions.attended = Number(record.attended_count);
        sessions.absent = Number(record.eligible_count) - Number(record.attended_count);
        sessions.excused = Number(record.excused_count);
        sessions.cancelled = Number(record.cancelled_count);
      }
    }
    return { week, teaching, closed, reported, completeness, sessions, activities };
  });
}

export const toCsv = (contractName, rows) => [CONTRACTS[contractName].columns.join(","), ...rows.map((row) => CONTRACTS[contractName].columns.map((c) => row[c] ?? "").join(","))].join("\n") + "\n";

// ---------------------------------------------------------------------------
// Supporting inputs for contract A: the teaching calendar, the timetable and
// enrolment. All three are needed to tell "missing" from "not expected".
export const SUPPORT_COLUMNS = Object.freeze({
  calendar: ["season_id", "teaching_week", "teaching", "label"],
  schedule: ["season_id", "teaching_week", "session_id", "course_ref", "cancelled"],
  enrolment: ["season_id", "student_ref", "course_ref", "from_week", "to_week"],
});

export function parseSupport(kind, text) {
  const columns = SUPPORT_COLUMNS[kind];
  const lines = String(text).replace(/^﻿/u, "").split(/\r?\n/u).filter((line) => line.trim() !== "");
  if (!columns || lines.shift() !== columns.join()) throw new Error(`bad_header:${kind}`);
  return lines.map((line) => {
    const fields = line.split(",");
    if (fields.length !== columns.length) throw new Error(`field_count:${kind}`);
    return Object.fromEntries(columns.map((name, i) => [name, fields[i].trim()]));
  });
}

export function studentSchedule({ schedule, enrolment }, studentRef) {
  const mine = enrolment.filter((e) => e.student_ref === studentRef);
  return schedule.filter((s) => mine.some((e) => e.course_ref === s.course_ref && e.season_id === s.season_id
    && Number(s.teaching_week) >= Number(e.from_week) && Number(s.teaching_week) <= Number(e.to_week)))
    .map((s) => ({ session_id: s.session_id, week: Number(s.teaching_week), cancelled: s.cancelled === "yes" }));
}
