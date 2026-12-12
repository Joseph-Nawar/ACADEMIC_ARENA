import assert from "node:assert/strict";
import test from "node:test";
import "../../assets/staff-rise.js";

const desk = globalThis.AcademicArenaStaffRise;

test("week lists and season weeks are read strictly", () => {
  assert.deepEqual(desk.parseWeekList("3, 7-8, 3"), [3, 7, 8]);
  assert.deepEqual(desk.parseWeekList(""), []);
  for (const bad of ["0", "61", "4-2", "a", "3;4", "1-"]) assert.equal(desk.parseWeekList(bad), null, bad);
  assert.deepEqual(desk.buildWeeks(3, [2], ["quiz"]).map((w) => [w.week, w.teaching, w.opportunities]),
    [[1, true, ["quiz"]], [2, false, []], [3, true, ["quiz"]]]);
  for (const count of [0, 61, 1.5, Number.NaN]) assert.equal(desk.buildWeeks(count, [], []), null);
  assert.equal(desk.buildWeeks(3, null, []), null);
});

test("offered file types follow the season's state, contract and the staff role", () => {
  const season = (status, contract) => ({ status, contract });
  assert.deepEqual(desk.kindsFor(season("draft", "weekly"), true), ["roster"]);
  assert.deepEqual(desk.kindsFor(season("open", "weekly"), true), ["roster", "weekly", "activities"]);
  assert.deepEqual(desk.kindsFor(season("open", "sessions"), true), ["roster", "schedule", "enrolment", "sessions", "activities"]);
  assert.deepEqual(desk.kindsFor(season("open", "sessions"), false), ["sessions", "activities"]);
  assert.deepEqual(desk.kindsFor(season("draft", "weekly"), false), []);
  assert.deepEqual(desk.kindsFor(season("archived", "weekly"), true), []);
  assert.deepEqual(desk.kindsFor(null, true), []);
});

test("unknown server codes get a safe message, never the raw code", () => {
  assert.equal(desk.failureText("select_secret"), "That did not work. Nothing was changed.");
  assert.equal(desk.rowErrorText("anything"), "The row could not be used.");
});
