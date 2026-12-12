// The whole Rise loop through the real BFF with fictional accounts: a staff
// member sets up a season and imports data, a student sees their own private
// state, earns and equips a reward, and a correction reconciles everything.
// Also: who may call what, and what hostile input gets back.
import assert from "node:assert/strict";
import test from "node:test";
import { api, json } from "./bff-fixtures.mjs";
import { call, headersFor, staffSession, studentSession } from "./m3-helpers.mjs";
import { psql, setRiseFlags } from "./rise-fixtures.mjs";

const key = `flow-${Date.now().toString(36)}`;
const post = (session, path, body, options = {}) => call(session, path, { method: "POST", body, ...options });
const csv = (columns, rows) => `${[columns, ...rows].map((row) => row.join(",")).join("\n")}\n`;

async function expectStatus(response, status, error) {
  const body = await json(response);
  assert.equal(response.status, status, JSON.stringify(body));
  if (error) assert.equal(body.error, error);
  return body;
}

test("Rise: season, imports, private student state, rewards, correction", async (context) => {
  context.after(() => setRiseFlags(false));
  setRiseFlags(false);
  const admin = await staffSession(context, "rise-admin", "admin");
  const publisher = await staffSession(context, "rise-publisher", "publisher");
  const moderator = await staffSession(context, "rise-moderator", "moderator");
  const weakAdmin = await staffSession(context, "rise-aal1", "admin", { mfa: false });
  const student = await studentSession(context, "rise-student");
  const other = await studentSession(context, "rise-other");

  const weeks = Array.from({ length: 6 }, (_, i) => ({ week: i + 1, teaching: true, opportunities: ["quiz"] }));
  const seasonBody = { key, title: "Fictional Flow", contract: "weekly", synthetic: true, weeks };

  // Switched off: no staff surface and no student surface.
  await expectStatus(await call(admin, "/api/staff/rise"), 409, "rise_off");
  await expectStatus(await post(admin, "/api/staff/rise/seasons", seasonBody), 409, "rise_off");
  assert.deepEqual(await expectStatus(await call(student, "/api/me/rise"), 200), { state: "unavailable" });
  await expectStatus(await call(student, "/api/me/rise/equip", { method: "PUT", body: { slot: "title", item: "rise.title.kickoff" } }), 409, "rise_unavailable");
  setRiseFlags(true);

  // Who may call what.
  await expectStatus(await api("/api/staff/rise"), 401, "unauthorized");
  await expectStatus(await api("/api/me/rise"), 401, "unauthorized");
  for (const session of [student, moderator, weakAdmin]) {
    await expectStatus(await call(session, "/api/staff/rise"), 403, "forbidden");
    await expectStatus(await post(session, "/api/staff/rise/seasons", seasonBody), 403, "forbidden");
    await expectStatus(await post(session, "/api/staff/rise/imports/commit", { previewId: crypto.randomUUID(), acknowledgedUnmatched: 0, reason: null }), 403, "forbidden");
  }
  await expectStatus(await post(publisher, "/api/staff/rise/seasons", seasonBody), 403, "forbidden");
  await expectStatus(await call(admin, "/api/me/rise"), 403, "forbidden");
  // CSRF and same origin.
  await expectStatus(await api("/api/staff/rise/seasons", { method: "POST", origin: "https://attacker.example", headers: headersFor(admin), body: seasonBody }), 403, "request_rejected");
  await expectStatus(await api("/api/staff/rise/seasons", { method: "POST", origin: new URL(process.env.AA_PAGES_URL).origin, headers: { Cookie: admin.cookie }, body: seasonBody }), 403, "request_rejected");

  const { seasonId } = await expectStatus(await post(admin, "/api/staff/rise/seasons", seasonBody), 201);
  const overview = async () => (await expectStatus(await call(admin, "/api/staff/rise"), 200)).overview;
  const season = async () => (await overview()).seasons.find((s) => s.id === seasonId);
  const act = async (action, extra = {}, session = admin) => post(session, "/api/staff/rise/season", { action, seasonId, ...extra });
  const preview = async (session, kind, text, mode = "patch", replaceWeeks = []) =>
    post(session, "/api/staff/rise/imports/preview", { seasonId, kind, mode, weeks: replaceWeeks, csv: text });
  const commit = async (session, previewId, acknowledgedUnmatched = 0, reason = null) =>
    post(session, "/api/staff/rise/imports/commit", { previewId, acknowledgedUnmatched, reason });
  const load = async (session, kind, text, ack, reason) => {
    const { preview: shown } = await expectStatus(await preview(session, kind, text), 200);
    assert.equal(shown.errorCount, 0, JSON.stringify(shown.errors));
    return (await expectStatus(await commit(session, shown.previewId, ack, reason), 200)).result;
  };

  const template = await expectStatus(await call(admin, "/api/staff/rise/template?kind=weekly"), 200);
  const weeklyColumns = template.csv.trim().split(",");
  const roster = csv(["season_id", "student_ref", "username", "from_week", "to_week"],
    [[key, `${key}-a`, student.identity.username, "1", ""], [key, `${key}-b`, other.identity.username, "1", ""]]);
  // A publisher loads attendance but cannot decide who takes part.
  await expectStatus(await preview(publisher, "roster", roster), 403, "forbidden");

  // Hostile files are refused before the database sees them.
  for (const text of ["", "season_id,student_ref\n", roster.replace(`${key}-a`, "=cmd|calc"), roster.replace(`${key}-a`, "<script>"),
    roster + "x\n", `${roster.trim()},extra\n`]) {
    await expectStatus(await preview(admin, "roster", text), 400, "invalid_file");
  }
  await expectStatus(await post(admin, "/api/staff/rise/imports/preview", { seasonId: "'; drop table x; --", kind: "roster", mode: "patch", weeks: [], csv: roster }), 400, "invalid_request");
  await expectStatus(await preview(admin, "roster", "x".repeat(600 * 1024)), 400, "invalid_request");
  await expectStatus(await act("status", { revision: 1, status: "deleted" }), 400, "invalid_request");

  assert.equal((await load(admin, "roster", roster)).status, "complete");
  const open = await season();
  assert.equal(open.participants, 2);
  await expectStatus(await act("status", { revision: open.revision + 5, status: "open" }), 409, "preview_out_of_date");
  await expectStatus(await act("status", { revision: open.revision, status: "open" }), 200);

  const attendance = (rows) => csv(weeklyColumns, rows.map(([week, ref, attended, reason = ""]) =>
    [key, week, `${key}-${ref}`, attended, "5", "0", "0", "complete", reason]));
  const finalize = async (week) => {
    const ready = await expectStatus(await act("readiness", { week }), 200);
    await expectStatus(await act("finalize", { revision: ready.revision, week, expectedIncomplete: ready.incomplete }), 200);
  };
  // Weeks 1-3: full attendance for the student, plus a reference nobody has.
  const rows = [1, 2, 3].flatMap((week) => [[week, "a", "5"], [week, "b", "4"]]);
  const withGhost = attendance([...rows, [1, "ghost", "5"]]);
  const { preview: shown } = await expectStatus(await preview(publisher, "weekly", withGhost), 200);
  assert.deepEqual(shown.unmatched, [`${key}-ghost`]);
  assert.ok(!JSON.stringify(shown).includes(student.identity.username), "no username is echoed");
  await expectStatus(await commit(publisher, shown.previewId, 0), 409, "unmatched_not_acknowledged");
  await expectStatus(await commit(publisher, shown.previewId, 1), 200);
  await expectStatus(await commit(publisher, shown.previewId, 1), 409, "preview_out_of_date");
  assert.equal((await load(publisher, "weekly", attendance(rows))).status, "no_change");

  await load(publisher, "activities", csv(["season_id", "teaching_week", "activity_id", "kind", "student_ref", "status", "correction_reason"],
    [[key, "1", "quiz-1", "quiz", `${key}-a`, "verified", ""], [key, "2", "quiz-2", "quiz", `${key}-a`, "verified", ""]]));
  for (const week of [1, 2, 3]) await finalize(week);

  // The student sees only their own, derived state.
  const view = async (session) => expectStatus(await call(session, "/api/me/rise"), 200);
  let mine = await view(student);
  assert.deepEqual([mine.state, mine.progress.xp, mine.lifetimeXp, mine.progress.tier], ["open", 320, 320, 7]);
  assert.equal(mine.weeks[0].attendance, "met");
  assert.equal(mine.weeks[0].quiz, "met");
  assert.equal(mine.weeks[2].quiz, "not-met");
  assert.equal(mine.weeks[5].attendance, "pending");
  assert.equal(mine.progress.momentum.current, 3);
  assert.equal(mine.receipts.length, 7);
  const serialized = JSON.stringify(mine);
  for (const forbidden of ["attended", "eligible", "percent", "studentRef", "student_ref", `${key}-a`, `${key}-b`, student.identity.accountId,
    student.identity.username, other.identity.username, "\"target\""]) {
    assert.ok(!serialized.includes(forbidden), `the response must not contain ${forbidden}`);
  }
  const theirs = await view(other);
  assert.deepEqual([theirs.progress.xp, theirs.progress.tier], [240, 5]);

  // Equip: owned only; the other student's receipts are not theirs to clear.
  const equip = (session, slot, item) => call(session, "/api/me/rise/equip", { method: "PUT", body: { slot, item } });
  assert.equal((await equip(student, "accent", "rise.accent.velocity")).status, 204);
  await expectStatus(await equip(student, "scene", "rise.scene.the-summit"), 403, "item_not_owned");
  await expectStatus(await equip(student, "title", "rise.accent.velocity"), 403, "item_not_owned");
  await expectStatus(await equip(student, "crown", "rise.accent.velocity"), 400, "invalid_request");
  await expectStatus(await api("/api/me/rise/equip", { method: "PUT", origin: new URL(process.env.AA_PAGES_URL).origin, headers: { Cookie: student.cookie }, body: { slot: "accent", item: null } }), 403, "request_rejected");
  const receipts = (session, ids) => post(session, "/api/me/rise/receipts", { ids });
  const ids = mine.receipts.map((r) => r.id);
  assert.equal((await expectStatus(await receipts(other, ids), 200)).acknowledged, 0);
  assert.equal((await expectStatus(await receipts(student, ids), 200)).acknowledged, 7);
  assert.equal((await expectStatus(await receipts(student, ids), 200)).acknowledged, 0);
  mine = await view(student);
  assert.equal(mine.loadout.accent, "rise.accent.velocity");
  assert.equal(mine.owned.length, 7);

  // A correction: only an administrator, with a reason.
  const corrected = attendance([[3, "a", "0", "register_error"]]);
  const { preview: correction } = await expectStatus(await preview(publisher, "weekly", corrected), 200);
  assert.equal(correction.hasCorrections, true);
  assert.equal(correction.impact.tiersDown, 1);
  await expectStatus(await commit(publisher, correction.previewId, 0, "register_error"), 403, "correction_not_allowed");
  await load(admin, "weekly", corrected, 0, "register_error");
  mine = await view(student);
  assert.deepEqual([mine.progress.xp, mine.progress.tier, mine.owned.length], [220, 5, 5]);
  assert.equal(mine.loadout.accent, undefined, "the revoked accent is no longer equipped");
  assert.ok(mine.progress.correctedAt, "the student is told a correction happened");
  await expectStatus(await equip(student, "accent", "rise.accent.velocity"), 403, "item_not_owned");

  const audit = await overview();
  assert.ok(audit.history.some((entry) => entry.season === key && entry.correction && entry.reason === "register_error"));
  assert.ok(!JSON.stringify(audit).includes(student.identity.username));

  const now = await season();
  await expectStatus(await act("status", { revision: now.revision, status: "closed" }), 200);
  mine = await view(student);
  assert.equal(mine.state, "closed");
  assert.equal(mine.history.length, 1);
  assert.equal(psql("select count(*) from app_private.cosmetic_entitlements where account_id in (select id from app_private.accounts where id = '" + student.identity.accountId + "');"), "0",
    "Rise grants no leaderboard reward");
});
