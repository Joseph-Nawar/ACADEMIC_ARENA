// Weekly leaderboards: workbook parsing, identity reconciliation, the week
// parameter of the public route, and the browser's week handling. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { parseWeekWorkbook, reconcile } from "../../scripts/lib/week-workbook.mjs";
import { parseWeekKey, weekKey } from "../../functions/lib/weeks.js";
import "../../assets/data-access.js";

const { createArenaDataAccess } = globalThis.AcademicArenaDataAccess;

function zip(files) {
  const parts = []; const central = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)); const id = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(id.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(id.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, id, data); central.push(entry, id); offset += 30 + id.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
const HEADER = ["Level Rank", "Original Rank", "Student ID", "Student Name", "Student Email", "Score of weight", "Grade Sum"];
const fixture = () => Object.fromEntries([4, 5, 6].map((level) => [level, Array.from({ length: 10 }, (_, index) =>
  [index + 1, index + level, `${level}000${10 + index}`, `Fictional &amp; ${level} ${index}`, ` S${level}.${index}@Academic-Arena.test `, 10 - index, 70.39 + level])]));
function workbook(levels) {
  const cell = (value, column, row) => `<c r="${String.fromCharCode(66 + column)}${row}"${typeof value === "number" ? "" : ' t="inlineStr"'}>${typeof value === "number" ? `<v>${value}</v>` : `<is><t>${value}</t></is>`}</c>`;
  const files = { "xl/workbook.xml": `<workbook><sheets>${[4, 5, 6].map((level) => `<sheet name="Level ${level}" sheetId="${level}" r:id="rId${level}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${[4, 5, 6].map((level) => `<Relationship Id="rId${level}" Target="/xl/worksheets/s${level}.xml"/>`).join("")}</Relationships>` };
  for (const level of [4, 5, 6]) files[`xl/worksheets/s${level}.xml`] = `<worksheet><sheetData>${[HEADER, ...levels[level]].map((row, index) => `<row r="${index + 6}">${row.map((value, column) => cell(value, column, index + 6)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  return zip(files);
}

test("a workbook is read exactly, with emails normalized and the layout recognized", () => {
  const parsed = parseWeekWorkbook(workbook(fixture()), { expect: [10, 10, 10] });
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.basis, "weight_then_grades");
  assert.deepEqual(parsed.students[0], { level: 4, position: 1, originalRank: 4, studentId: "400010", email: "s4.0@academic-arena.test", name: "Fictional & 4 0", weight: 10, total: 74.39 });
});

test("a workbook with wrong counts, ranks or repeated identities is refused", () => {
  const broken = (change) => { const levels = fixture(); change(levels); return parseWeekWorkbook(workbook(levels), { expect: [10, 10, 10] }); };
  assert.match(broken((levels) => levels[6].pop()).problems.join(), /Level 6: 9 students, expected 10/);
  assert.match(broken((levels) => { levels[5][0][5] = 1; }).problems.join(), /Level 5: ranks do not follow/);
  assert.match(broken((levels) => { levels[4][1][4] = levels[4][0][4]; }).problems.join(), /email appears more than once/);
  assert.match(broken((levels) => { levels[4][1][2] = levels[5][0][2]; }).problems.join(), /student ID appears more than once/);
  const bad = broken((levels) => { levels[4][2][4] = "private-value"; });
  assert.match(bad.problems.join(), /Level 4, sheet row 9: invalid email/);
  assert.doesNotMatch(bad.problems.join(), /private-value/, "errors never quote a value");
  assert.throws(() => parseWeekWorkbook(Buffer.from("not a workbook at all, sorry")), /not an .xlsx/);
});

test("ties on weight and total fall back to the original rank", () => {
  const levels = fixture();
  levels[4][1][5] = levels[4][0][5];
  assert.equal(parseWeekWorkbook(workbook(levels)).ok, true);
  [levels[4][0][1], levels[4][1][1]] = [levels[4][1][1], levels[4][0][1]];
  assert.equal(parseWeekWorkbook(workbook(levels)).ok, false);
});

test("reconciliation matches by email, cross-checks IDs and never matches by name", () => {
  const student = (email, studentId) => ({ level: 4, position: 1, email, studentId, name: "Same Name" });
  const roster = [{ rosterRef: "1001", email: "a@x.test", username: "one" }, { rosterRef: "1002", email: "b@x.test", username: "two" }];
  const clean = reconcile([student("a@x.test", "1001"), student("c@x.test", "1003")], roster);
  assert.deepEqual([clean.returning.length, clean.added.length, clean.absent.length, clean.problems.length], [1, 1, 1, 0]);
  assert.equal(reconcile([student("a@x.test", "9999")], roster).problems.length, 1, "email matches, ID differs");
  assert.equal(reconcile([student("new@x.test", "1002")], roster).problems.length, 1, "known ID under another email");
});

test("week keys are strict", () => {
  assert.equal(weekKey("2026-27", 6), "2026-27:6");
  assert.deepEqual(parseWeekKey("2026-27:12"), { academicYear: "2026-27", week: 12 });
  for (const bad of ["6", "2026-27:0", "2026-27:06", "2026-27:100", "2026-27:6 ", null, "x:6"]) assert.equal(parseWeekKey(bad), null);
});

test("the browser never shows one week's rows as another week", async () => {
  let payload; let asked;
  const api = createArenaDataAccess({ mode: "production", fetchImpl: async (url) => { asked = new URL(url, "https://x.test");
    return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => payload, text: async () => JSON.stringify(payload) }; } });
  const weeks = [{ key: "2026-27:6", year: "2026-27", week: 6, basis: "weight_then_grades", latest: true }, { key: "2026-27:5", year: "2026-27", week: 5, basis: null, latest: false }, { key: "<b>", year: "", week: 1 }];
  payload = { week: "2026-27:5", weeks, rows: [{ position: 1, name: "Fictional", personalized: false }] };
  const right = await api.public.getLeaderboard({ level: "4", week: "2026-27:5" });
  assert.equal(asked.searchParams.get("week"), "2026-27:5");
  assert.deepEqual(right.weeks.map((item) => item.week), [5, 6], "oldest first, malformed weeks dropped");
  payload = { ...payload, week: "2026-27:6" };
  assert.equal((await api.public.getLeaderboard({ level: "4", week: "2026-27:5" })).state, "unavailable");
  payload = { state: "ranked", level: 5, position: 14, weight: 10 };
  assert.deepEqual(await api.student.getStanding("2026-27:6"), { state: "ranked", level: 5, position: 14 });
  payload = { state: "absent" };
  assert.deepEqual(await api.student.getStanding("2026-27:6"), { state: "absent" });
});

test("the weekly migration never writes without a WHERE clause (API sessions refuse it)", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/202612200001_weekly_leaderboards.sql", import.meta.url), "utf8").replace(/--[^\n]*/gu, "");
  const writes = sql.match(/\b(?:delete\s+from|update)\s+(?:app_private|public)\.[^;]*;/giu) ?? [];
  assert.ok(writes.length >= 10);
  for (const write of writes) assert.match(write, /\bwhere\b/iu, write.trim());
});
