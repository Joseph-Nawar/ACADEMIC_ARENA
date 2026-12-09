// Campus Wins V2 Phase 1 through the real BFF: verified rewards become private achievements, an opt-in
// student's celebration is system-authored and public without a look, reactions notify once per unique
// classmate, a results correction updates it quietly, moderators can hide but never approve it, and
// the reward transaction itself never depends on the recognition sync. Fictional accounts only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { api, json } from "./bff-fixtures.mjs";
import { call, staffSession, studentSession } from "./m3-helpers.mjs";

const example = readFileSync(new URL("../../data/ranking-upload.example.csv", import.meta.url), "utf8");
const csvOf = (rows) => ["level,rank,username", ...rows.map((row) => row.join(","))].join("\n");
const feature = (name, value) => execFileSync(process.execPath,
  ["scripts/student-accounts.mjs", "features", "--target", "local", "--set", `${name}=${value}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sql = (query) => execFileSync("npx", ["--no-install", "supabase", "db", "query", "--local", query],
  { cwd: process.cwd(), env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const feed = async (query = "") => (await json(await api(`/api/public/campus-wins${query}`)));

test("Campus Wins V2: automatic recognition, notifications and moderation", async (context) => {
  const admin = await staffSession(context, "v24-admin", "admin");
  const moderator = await staffSession(context, "v24-mod", "moderator");
  const alpha = await studentSession(context, "v24-alpha"); // Level 4 #1, corrected to #2
  const bravo = await studentSession(context, "v24-bravo"); // Level 4 #2, corrected to #1
  const upload = async (releaseLabel) => (await json(await call(admin, "/api/staff/leaderboards/drafts", {
    method: "POST", body: { academicYear: "2026-27", releaseLabel, csv: example } }))).draft.id;
  const publish = (publicationId) => call(admin, "/api/staff/leaderboards/publish", { method: "POST", body: { publicationId } });
  const links = (publicationId, rows) => call(admin, "/api/staff/leaderboards/links/approve", { method: "POST", body: { publicationId, csv: csvOf(rows) } });
  const process = async (publicationId, mode) => {
    const preview = (await json(await call(admin, "/api/staff/rewards/preview", { method: "POST", body: { publicationId, periodKey: "2026-27:week-24" } }))).preview;
    return call(admin, "/api/staff/rewards/process", { method: "POST",
      body: { publicationId, periodKey: "2026-27:week-24", periodLabel: "Week 24", mode, expectedChanges: preview.expectedChanges[mode] } });
  };

  for (const [session, name] of [[alpha, "Alpha Fictional"], [bravo, "Bravo Fictional"]]) {
    assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: session.identity.username, publicName: name } })).status, 200);
  }

  // Every V2 flag is off by default: the public state says so and nothing is recorded.
  const flagsOff = (await json(await api("/api/public/features"))).campusWins;
  assert.deepEqual(Object.values(flagsOff), [false, false, false, false, false, false]);

  feature("cosmetic_rewards", "on");
  for (const flag of ["recognition_intake", "notifications", "achievement_notifications", "auto_celebrations", "celebration_popups"]) feature(flag, "on");
  sql("select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes')");
  assert.equal((await json(await api("/api/public/features"))).campusWins.autoCelebrations, true);

  const first = await upload("Week 24");
  assert.equal((await publish(first)).status, 200);
  assert.equal((await links(first, [[4, 1, alpha.identity.username], [4, 2, bravo.identity.username]])).status, 200);
  const granted = await process(first, "grant");
  assert.equal(granted.status, 200);
  assert.equal((await json(granted)).recognition, "synced", "the reward commits first; recognition follows it");

  // ---- private by default: a notice with an invitation, nothing public
  const summary = await json(await call(alpha, "/api/me/notifications/summary"));
  assert.deepEqual([summary.enabled, summary.unread, summary.celebration?.tier, summary.popups], [true, 1, "champion", true]);
  const inbox = (await json(await call(alpha, "/api/me/notifications"))).items;
  assert.equal(inbox.length, 1);
  assert.deepEqual([inbox[0].kind, inbox[0].invitation, inbox[0].tier, inbox[0].available], ["achievement.earned", "open", "champion", true]);
  assert.equal((await feed("?source=system")).items.length, 0, "no celebration without consent");
  assert.equal((await json(await call(bravo, "/api/me/notifications"))).items.length, 1, "another student has only their own notice");
  assert.equal((await call(alpha, "/api/me/notifications/" + inbox[0].id + "/celebrated", { method: "POST", body: {} })).status, 200);
  assert.equal((await json(await call(alpha, "/api/me/notifications/summary"))).celebration, null, "a pop-up is shown once");

  // ---- opt in through the invitation: one system-authored post, no look, no free text
  const accepted = await call(alpha, `/api/me/celebrations/${inbox[0].id}/accept`, { method: "POST", body: {} });
  assert.deepEqual(await json(accepted), { autoCelebrate: true, posted: true });
  const celebrations = (await feed("?source=system")).items;
  assert.equal(celebrations.length, 1);
  const win = celebrations[0].post;
  assert.deepEqual([win.source, win.tier, win.period, win.avatar, win.v2], ["system", "champion", "Week 24", undefined, undefined]);
  assert.doesNotMatch(JSON.stringify(win), /username|account|email|v24-/iu);
  assert.equal((await api(`/api/public/campus-wins/${win.id}`)).status, 200);
  assert.equal((await api("/api/public/campus-wins/00000000-0000-4000-8000-000000000000")).status, 404);

  // ---- reactions: unique classmate, self refused, toggles never inflate
  assert.equal((await call(alpha, `/api/public/campus-wins/${win.id}/reaction`, { method: "PUT", body: { reaction: "fire" } })).status, 409);
  for (const reaction of ["fire", "fire", "heart"]) assert.equal((await call(bravo, `/api/public/campus-wins/${win.id}/reaction`, { method: "PUT", body: { reaction } })).status, 200);
  const grouped = (await json(await call(alpha, "/api/me/notifications"))).items.find((item) => item.kind === "reactions.received");
  assert.equal(grouped.count, 1);
  assert.equal(grouped.link, `/?win=${win.id}`);
  assert.equal((await call(alpha, "/api/me/notifications/read", { method: "POST", body: { all: true } })).status, 200);
  assert.equal((await json(await call(alpha, "/api/me/notifications/summary"))).unread, 0);

  // ---- a results correction: the achievement is downgraded in place, quietly
  const second = await upload("Week 24");
  assert.equal((await publish(second)).status, 200);
  assert.equal((await links(second, [[4, 1, bravo.identity.username], [4, 2, alpha.identity.username]])).status, 200);
  assert.equal((await process(second, "reconcile")).status, 200);
  const after = (await feed("?source=system")).items.map((item) => item.post);
  assert.equal(after.length, 1, "bravo never consented, so only alpha's celebration exists");
  assert.equal(after[0].id, win.id, "the same post is kept");
  assert.equal(after[0].tier, "podium");
  assert.equal(after[0].counts.reduce((a, b) => a + b, 0), 1, "reactions are preserved");

  // ---- moderators hide but never approve a celebration
  const pending = await json(await call(moderator, "/api/staff/campus-wins/history"));
  assert.ok(pending.posts.every((post) => post.source === "student" || post.tier));
  assert.equal((await call(moderator, `/api/staff/campus-wins/${win.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 409);
  assert.equal((await call(moderator, `/api/staff/campus-wins/${win.id}/moderation`, { method: "POST", body: { decision: "hidden" } })).status, 200);
  assert.equal((await api(`/api/public/campus-wins/${win.id}`)).status, 404);
  assert.equal((await feed("?source=system")).items.length, 0);
  await call(admin, "/api/staff/recognition/sync", { method: "POST", body: {} });
  assert.equal((await feed("?source=system")).items.length, 0, "a staff decision survives later syncs");

  // ---- operations: counts only
  const health = await json(await call(admin, "/api/staff/recognition/health"));
  assert.equal(health.flags.recognitionIntake, true);
  assert.doesNotMatch(JSON.stringify(health), /v24-|username|email/iu);
  assert.equal((await call(moderator, "/api/staff/recognition/health")).status, 403, "moderators cannot read recognition operations");
  assert.equal((await call(alpha, "/api/staff/recognition/health")).status, 403);

  // ---- engagement metrics stay off until approved: the call always succeeds and records nothing
  const event = await call(alpha, "/api/public/engagement", { method: "POST", body: { event: "wins_view" } });
  assert.equal(event.status, 204);
  // The statement fails (non-zero exit) if anything was recorded, whatever format the CLI prints.
  sql("do $$ begin if exists (select 1 from app_private.engagement_visitors) then raise exception 'engagement recorded while off'; end if; end $$");

  for (const flag of ["celebration_popups", "auto_celebrations", "achievement_notifications", "notifications", "recognition_intake"]) feature(flag, "off");
  feature("cosmetic_rewards", "off");
});
