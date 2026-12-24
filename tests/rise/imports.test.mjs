import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { CONTRACTS, emptyStore, parseCsv, previewImport, commitImport, weekFactsFor, parseSupport, studentSchedule, toCsv } from "../../rise/engine/imports.js";
import { computeSeason } from "../../rise/engine/economy.js";
import { PROVISIONAL_POLICY as P } from "../../rise/engine/policy.js";

const fixtures = new URL("../../rise/fixtures/", import.meta.url);
const read = (name) => readFile(new URL(name, fixtures), "utf8");
const roster = new Set(["demo-s01", "demo-s02", "demo-s03", "demo-s04", "demo-s05"]);
const scope = { seasonId: "demo-s1", weeks: [2] };
const batch = (contract, csv, mode = "patch", id = "b1", extra = {}) => ({ id, contract, mode, csv, ...extra });

async function loaded() {
  let store = emptyStore();
  for (const [contract, file] of [["sessions", "sessions"], ["activities", "activities"]]) {
    const preview = previewImport(store, batch(contract, await read(`examples/${file}.weeks1-5.csv`), "patch", file), roster);
    assert.deepEqual(preview.errors, []);
    ({ store } = commitImport(store, preview, { actor: "staff-demo" }));
  }
  return store;
}
const support = async () => ({
  schedule: parseSupport("schedule", await read("examples/schedule.csv")),
  enrolment: parseSupport("enrolment", await read("examples/enrolment.csv")),
  calendar: parseSupport("calendar", await read("examples/calendar.csv"))
    .map((w) => ({ week: Number(w.teaching_week), teaching: w.teaching === "yes", closed: Number(w.teaching_week) <= 5 })),
});

test("templates are exactly the contract headers", async () => {
  for (const name of Object.keys(CONTRACTS)) assert.equal(await read(`templates/${name}.template.csv`), `${CONTRACTS[name].columns.join(",")}\n`);
});

test("fixtures use only opaque fictional references", async () => {
  for (const name of await readdir(new URL("examples/", fixtures))) {
    const text = await read(`examples/${name}`);
    assert.ok(!/@|\b\d{6,}\b/u.test(text), `${name} must not carry emails or long identifiers`);
  }
});

test("strict parsing rejects bad headers, values and counts", () => {
  assert.equal(parseCsv("sessions", "student,status\n").errors[0].code, "bad_header");
  const head = CONTRACTS.weekly.columns.join(",");
  assert.equal(parseCsv("weekly", `${head}\ns,1,demo-s01,6,5,0,0,complete,\n`).errors[0].code, "attended_exceeds_eligible");
  assert.equal(parseCsv("weekly", `${head}\ns,1,demo-s01,-1,5,0,0,complete,\n`).errors[0].code, "attended_count");
  assert.equal(parseCsv("sessions", `${CONTRACTS.sessions.columns.join(",")}\ns,1,x,demo-s01,present,\n`).errors[0].code, "status");
});

test("preview changes nothing; commit is atomic, audited and idempotent", async () => {
  const csv = await read("examples/sessions.weeks1-5.csv");
  const store = emptyStore();
  const preview = previewImport(store, batch("sessions", csv), roster);
  assert.ok(preview.creates.length > 50);
  assert.equal(store.records.size, 0);
  const first = commitImport(store, preview, { actor: "staff-demo" });
  assert.equal(first.code, "committed");
  assert.equal(first.store.audit.length, preview.creates.length);
  const again = previewImport(first.store, batch("sessions", csv, "patch", "b2"), roster);
  assert.deepEqual([again.creates.length, again.updates.length, again.alreadyCommitted], [0, 0, true]);
  assert.equal(commitImport(first.store, again, { actor: "staff-demo" }).code, "no_change");
});

test("a stale preview is refused", async () => {
  const csv = await read("examples/sessions.weeks1-5.csv");
  const store = emptyStore();
  const a = previewImport(store, batch("sessions", csv, "patch", "a"), roster);
  const b = previewImport(store, batch("sessions", csv, "patch", "b"), roster);
  const next = commitImport(store, a, { actor: "staff-demo" }).store;
  assert.equal(commitImport(next, b, { actor: "staff-demo" }).code, "preview_out_of_date");
});

test("duplicates collapse, conflicts block, unmatched students need acknowledgement", async () => {
  const store = emptyStore();
  const duplicate = previewImport(store, batch("sessions", await read("examples/sessions.duplicate-rows.csv")), roster);
  assert.deepEqual([duplicate.creates.length, duplicate.duplicates, duplicate.errors.length], [2, 1, 0]);
  const conflict = previewImport(store, batch("sessions", await read("examples/sessions.conflicting-rows.csv")), roster);
  assert.equal(commitImport(store, conflict, { actor: "x" }).code, "preview_has_errors");
  const unmatched = previewImport(store, batch("sessions", await read("examples/sessions.unmatched-student.csv")), roster);
  assert.equal(unmatched.unmatched[0].studentRef, "demo-s99");
  assert.equal(commitImport(store, unmatched, { actor: "x" }).code, "unmatched_not_acknowledged");
  const ok = commitImport(store, unmatched, { actor: "x", acknowledgeUnmatched: true });
  assert.equal(ok.store.records.size, 1);
});

test("changing a determined value requires a reason and keeps the old value in the audit", async () => {
  const store = await loaded();
  const bare = previewImport(store, batch("sessions", await read("examples/sessions.correction-without-reason.csv")), roster);
  assert.equal(bare.errors[0].code, "correction_reason_required");
  const fixed = previewImport(store, batch("sessions", await read("examples/sessions.correction.csv")), roster);
  assert.equal(fixed.updates.length, 1);
  const result = commitImport(store, fixed, { actor: "staff-demo" });
  const entry = result.store.audit.at(-1);
  assert.deepEqual([entry.action, entry.before.status, entry.after.status], ["update", "absent", "attended"]);
});

test("patch leaves other rows alone; replace removes rows in scope only, and they become missing", async () => {
  const store = await loaded();
  const csv = await read("examples/sessions.week2-replacement.csv");
  assert.equal(previewImport(store, batch("sessions", csv), roster).removals.length, 0);
  const replace = previewImport(store, batch("sessions", csv, "replace", "r", { scope }), roster);
  assert.ok(replace.removals.length > 0 && replace.removals.every((r) => r.before.teaching_week === "2" && r.before.student_ref === "demo-s03"));
  const next = commitImport(store, replace, { actor: "staff-demo" }).store;
  const { calendar, ...inputs } = await support();
  const week2 = weekFactsFor(next, { studentRef: "demo-s03", seasonId: "demo-s1", contract: "sessions", calendar, schedule: studentSchedule(inputs, "demo-s03") })[1];
  assert.deepEqual([week2.sessions.absent, week2.sessions.missing], [0, 5]);
  assert.equal(previewImport(store, batch("sessions", csv, "replace"), roster).errors[0].code, "replace_needs_scope");
});

test("missing, unknown, excused, cancelled and absent stay distinct", async () => {
  const store = await loaded();
  const { calendar, ...inputs } = await support();
  const of = (studentRef) => weekFactsFor(store, { studentRef, seasonId: "demo-s1", contract: "sessions", calendar, schedule: studentSchedule(inputs, studentRef) });
  assert.equal(of("demo-s01")[4].sessions.missing, 1);
  assert.equal(of("demo-s03")[4].sessions.unknown, 2);
  assert.equal(of("demo-s02")[2].sessions.excused, 5);
  assert.equal(of("demo-s01")[3].sessions.cancelled, 1);
  const result = computeSeason(P, of("demo-s02"));
  assert.equal(result.weeks[2].status, "exempt");
  assert.equal(result.weeks[5].status, "break");
});

test("a late enrolee is measured only from their eligibility week", async () => {
  const { calendar, ...inputs } = await support();
  assert.ok(studentSchedule(inputs, "demo-s05").every((s) => s.week >= 7));
  assert.equal(computeSeason(P, weekFactsFor(emptyStore(), { studentRef: "demo-s05", seasonId: "demo-s1", contract: "sessions", calendar, schedule: [] }), { eligibleFromWeek: 7 }).targetWeeks, 5);
});

test("weekly aggregates never become sessions, and partial weeks await completion", async () => {
  const preview = previewImport(emptyStore(), batch("weekly", await read("examples/weekly.weeks1-5.csv")), roster);
  const { store } = commitImport(emptyStore(), preview, { actor: "staff-demo" });
  assert.equal([...store.records.values()].filter((r) => r.contract === "sessions").length, 0);
  const { calendar } = await support();
  const result = computeSeason(P, weekFactsFor(store, { studentRef: "demo-s01", seasonId: "demo-s1", contract: "weekly", calendar }));
  assert.equal(result.weeks[4].status, "pending");
  assert.equal(result.weeks[4].attendanceXp, 0);
  const completed = toCsv("weekly", [{ season_id: "demo-s1", teaching_week: 5, student_ref: "demo-s01", attended_count: 5, eligible_count: 5, excused_count: 0, cancelled_count: 0, completeness: "complete", correction_reason: "" }]);
  assert.equal(previewImport(store, batch("weekly", completed, "patch", "w5"), roster).errors.length, 0, "completing a partial week is not a correction");
});

test("an invalid file commits nothing", async () => {
  const store = emptyStore();
  const preview = previewImport(store, batch("sessions", await read("examples/sessions.invalid.csv")), roster);
  assert.equal(commitImport(store, preview, { actor: "x" }).ok, false);
});
