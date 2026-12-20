// Weekly leaderboards through the real BFF: week selection, own rank, one
// character in every week, rollback, and no private data. Fictional accounts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { api, json } from "./bff-fixtures.mjs";
import { call, staffSession, studentSession } from "./m3-helpers.mjs";

const example = readFileSync(new URL("../../data/ranking-upload.example.csv", import.meta.url), "utf8");
const board = async (level, week) => json(await api(`/api/public/leaderboards?level=${level}${week ? `&week=${week}` : ""}`));

test("weekly leaderboards: selection, continuity, standing, and rollback", async (context) => {
  const admin = await staffSession(context, "v30-admin", "admin");
  const student = await studentSession(context, "v30-student");
  execFileSync(process.execPath, ["scripts/student-accounts.mjs", "features", "--target", "local", "--set", "avatar_personalization=on"], { stdio: "ignore" });
  const post = (path, body) => call(admin, path, { method: "POST", body });
  const release = async (csv, releaseLabel, rank) => {
    const { draft } = await json(await post("/api/staff/leaderboards/drafts", { academicYear: "2026-27", releaseLabel, csv }));
    assert.equal((await post("/api/staff/leaderboards/links/approve", { publicationId: draft.id, csv: `level,rank,username\n4,${rank},${student.identity.username}` })).status, 200);
    assert.equal((await post("/api/staff/leaderboards/publish", { publicationId: draft.id })).status, 200);
    return draft.id;
  };
  const save = (avatar) => call(student, "/api/me/avatar", { method: "PUT", body: { avatar, showOnLeaderboard: true } });
  assert.equal((await save({ base: "tariq", style: "cartoon3d", tone: "coral", badge: "⚡" })).status, 200);

  // Other live test files share this database and can leave a later week published.
  assert.equal((await post("/api/staff/leaderboards/withdraw", {})).status, 200);
  assert.deepEqual((await board(4)).weeks, [], "starts with no live week");
  const week5 = await release(example, "Week 5", 1);
  await release(example.replace(/^4,3,[^\n]+$/mu, "4,3,Fictional Newcomer"), "Week 6", 7);
  const latest = await board(4);
  assert.equal(latest.week, "2026-27:6", "the latest week is the default");
  assert.deepEqual(latest.weeks.map((item) => [item.key, item.latest]), [["2026-27:6", true], ["2026-27:5", false]]);
  assert.equal(latest.rows[6].avatar, "tariq");
  const earlier = await board(4, "2026-27:5");
  assert.equal(earlier.week, "2026-27:5");
  assert.equal(earlier.rows[0].avatar, "tariq", "the same character in the earlier week");
  assert.notEqual(earlier.rows[2].name, "Fictional Newcomer");

  assert.equal((await save({ base: "zein", style: "cartoon3d", tone: "lilac", badge: "★" })).status, 200);
  assert.deepEqual([(await board(4)).rows[6].avatar, (await board(4, "2026-27:5")).rows[0].avatar], ["zein", "zein"], "one change, both weeks");
  assert.deepEqual((await board(4, "2026-27:5")).rows.map((row) => row.name), earlier.rows.map((row) => row.name), "history is unchanged");

  assert.deepEqual((await board(4, "2026-27:9")).rows, [], "an unpublished week has no rows");
  for (const bad of ["6", "2026-27:06", "2026-27:5&week=2026-27:6", "%27"]) assert.equal((await api(`/api/public/leaderboards?level=4&week=${bad}`)).status, 400);
  assert.doesNotMatch(JSON.stringify([latest, earlier]), /weight|total|score|original|email|account|username|v30-/iu, "no private field is public");

  assert.equal((await api("/api/me/standing?week=2026-27:6")).status, 401, "own rank needs a session");
  assert.equal((await call(admin, "/api/me/standing?week=2026-27:6")).status, 403, "and a student");
  assert.equal((await call(student, "/api/me/standing?week=x")).status, 400);
  assert.deepEqual(await json(await call(student, "/api/me/standing?week=2026-27:6")), { state: "unavailable" }, "no complete ranking: no claim");

  assert.equal((await post("/api/staff/leaderboards/publish", { publicationId: week5 })).status, 200, "rollback");
  assert.deepEqual([(await board(4)).week, (await board(4)).weeks.length, (await board(4, "2026-27:6")).rows.length], ["2026-27:5", 1, 0]);
  assert.equal((await post("/api/staff/leaderboards/withdraw", {})).status, 200);
  assert.deepEqual([(await board(4)).rows, (await board(4)).weeks], [[], []], "withdrawal empties every week");
});
