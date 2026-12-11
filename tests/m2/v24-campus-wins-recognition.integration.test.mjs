// Campus Wins V2 Phase 1 through the real BFF: verified rewards become private achievements, an opt-in
// student's celebration is system-authored and shows only their consented look, reactions notify once per unique
// classmate, a results correction updates it quietly, moderators can hide but never approve it, and
// the reward transaction itself never depends on the recognition sync. Fictional accounts only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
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
  assert.deepEqual(Object.values(flagsOff), [false, false, false, false, false, false, false, false]);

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
  const claims = await Promise.all(Array.from({ length: 6 }, () => call(alpha, "/api/me/notifications/" + inbox[0].id + "/claim", { method: "POST", body: {} })));
  assert.deepEqual(claims.map((response) => response.status), Array(6).fill(200));
  assert.equal((await Promise.all(claims.map(json))).filter((body) => body.claimed === true).length, 1, "six concurrent tabs: exactly one may show the celebration");
  assert.equal((await json(await call(alpha, "/api/me/notifications/summary"))).celebration, null, "while it is claimed nobody else is offered it");
  assert.equal((await call(alpha, "/api/me/notifications/" + inbox[0].id + "/celebrated", { method: "POST", body: {} })).status, 200);
  assert.equal((await json(await call(alpha, "/api/me/notifications/summary"))).celebration, null, "a pop-up is shown once");

  // ---- opt in through the invitation: one system-authored post, no look, no free text
  const accepted = await call(alpha, `/api/me/celebrations/${inbox[0].id}/accept`, { method: "POST", body: {} });
  assert.deepEqual(await json(accepted), { autoCelebrate: true, posted: true });
  const celebrations = (await feed("?source=system")).items;
  assert.equal(celebrations.length, 1);
  assert.deepEqual((await feed("?source=celebrations")).items.map((item) => item.post.id), celebrations.map((item) => item.post.id), "the names the browser sends work against the real BFF");
  assert.equal((await feed("?source=students")).items.every((item) => item.post.source === "student"), true);
  assert.equal((await api("/api/public/campus-wins?source=constructor")).status, 400, "unknown sources are refused");
  const win = celebrations[0].post;
  assert.deepEqual([win.source, win.tier, win.period, win.avatar, win.v2], ["system", "champion", "Week 24", undefined, undefined], "no character is shared yet");
  // Character consent is separate: sharing the Campus Wins look changes the card, withdrawing it restores the neutral figure.
  sql(`insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_campus_wins) values ('${alpha.identity.accountId}', 'omar', 'cartoon3d', 'gold', '★', true)`);
  feature("avatar_personalization", "on");
  assert.equal((await json(await api(`/api/public/campus-wins/${win.id}`))).post.avatar, "omar", "the consented look is shown, never a snapshot");
  sql(`update public.student_avatar_configs set show_on_campus_wins = false where account_id = '${alpha.identity.accountId}'`);
  assert.equal((await json(await api(`/api/public/campus-wins/${win.id}`))).post.avatar, undefined, "withdrawn look consent: neutral at once, the celebration stays");
  sql(`delete from public.student_avatar_configs where account_id = '${alpha.identity.accountId}'`);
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
  sql("do $$ begin if exists (select 1 from app_private.engagement_visits) then raise exception 'engagement recorded while off'; end if; end $$");

  for (const flag of ["celebration_popups", "auto_celebrations", "achievement_notifications", "notifications", "recognition_intake"]) feature(flag, "off");
  feature("cosmetic_rewards", "off");
});

// Real concurrency through the BFF (separate HTTP requests, separate database sessions), not sequential steps.
test("Campus Wins V2: concurrent consent, invitations, sync and reactions stay consistent; reward success never depends on recognition", async (context) => {
  const admin = await staffSession(context, "v24c-admin", "admin");
  const students = [];
  for (const label of ["v24c-one", "v24c-two", "v24c-three"]) students.push(await studentSession(context, label));
  const [one, two, three] = students;
  for (const [session, name] of [[one, "One Fictional"], [two, "Two Fictional"], [three, "Three Fictional"]]) {
    assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: session.identity.username, publicName: name } })).status, 200);
  }
  feature("cosmetic_rewards", "on");
  for (const flag of ["recognition_intake", "notifications", "achievement_notifications", "auto_celebrations", "celebration_popups"]) feature(flag, "on");
  sql("select app_private.operator_set_celebration_cutoff(now() - interval '30 minutes')");
  const upload = async () => (await json(await call(admin, "/api/staff/leaderboards/drafts", { method: "POST", body: { academicYear: "2026-27", releaseLabel: "Week 25", csv: example } }))).draft.id;
  const publicationId = await upload();
  assert.equal((await call(admin, "/api/staff/leaderboards/publish", { method: "POST", body: { publicationId } })).status, 200);
  assert.equal((await call(admin, "/api/staff/leaderboards/links/approve", { method: "POST",
    body: { publicationId, csv: csvOf([[4, 1, one.identity.username], [4, 2, two.identity.username], [4, 3, three.identity.username]]) } })).status, 200);
  const preview = (await json(await call(admin, "/api/staff/rewards/preview", { method: "POST", body: { publicationId, periodKey: "2026-27:week-25" } }))).preview;

  // R3: recognition fails inside the sync; the reward still commits and the response says recognition is deferred.
  sql("do $$ begin create function app_private.v24_fail() returns trigger language plpgsql as $f$ begin raise exception 'injected recognition failure'; end $f$; create trigger v24_fail before insert on app_private.achievements for each row execute function app_private.v24_fail(); end $$");
  const granted = await call(admin, "/api/staff/rewards/process", { method: "POST",
    body: { publicationId, periodKey: "2026-27:week-25", periodLabel: "Week 25", mode: "grant", expectedChanges: preview.expectedChanges.grant } });
  assert.equal(granted.status, 200, "the reward transaction does not depend on recognition");
  assert.equal((await json(granted)).recognition, "deferred");
  assert.equal((await json(await call(one, "/api/me/achievements"))).grants?.length ?? 1, 1, "the student still has the reward");
  assert.equal((await json(await call(one, "/api/me/notifications"))).items.length, 0, "nothing was announced");
  sql("do $$ begin drop trigger v24_fail on app_private.achievements; drop function app_private.v24_fail(); update app_private.recognition_work set next_attempt_at = now() - interval '1 second' where true; end $$");

  // R2: two staff syncs at the same moment: the engine is single-flight (one runs, the other reports busy or follows).
  const syncs = await Promise.all([1, 2, 3].map(() => call(admin, "/api/staff/recognition/sync", { method: "POST", body: {} })));
  assert.deepEqual(syncs.map((response) => response.status), [200, 200, 200]);
  const results = await Promise.all(syncs.map(json));
  assert.ok(results.some((body) => body.result.busy === false), "at least one sync ran");
  assert.equal((await json(await call(one, "/api/me/notifications"))).items.length, 1, "recovered: announced exactly once");
  assert.equal((await json(await call(two, "/api/me/notifications"))).items.length, 1);

  // Concurrent accept of the same invitation by two tabs plus a second student: exactly one post per student.
  const invitation = async (session) => (await json(await call(session, "/api/me/notifications"))).items[0].id;
  const [idOne, idTwo] = [await invitation(one), await invitation(two)];
  const accepts = await Promise.all([
    call(one, `/api/me/celebrations/${idOne}/accept`, { method: "POST", body: {} }),
    call(one, `/api/me/celebrations/${idOne}/accept`, { method: "POST", body: {} }),
    call(two, `/api/me/celebrations/${idTwo}/accept`, { method: "POST", body: {} }),
  ]);
  assert.deepEqual(accepts.map((response) => response.status), [200, 200, 200]);
  assert.equal((await feed("?source=system")).items.length, 2);
  assert.equal((await Promise.all(accepts.map(json))).every((body) => body.autoCelebrate === true), true, "both tabs see the same accepted outcome");
  sql("do $$ begin if exists (select source_achievement_id from app_private.campus_wins_submissions where source_achievement_id is not null group by 1 having count(*) > 1) then raise exception 'duplicate celebration'; end if; end $$");

  // Consent toggles, restore, sync and reactions all at once for one student.
  const storm = [];
  for (let round = 0; round < 4; round += 1) {
    storm.push(call(one, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: round % 2 === 1 } }));
    storm.push(call(one, "/api/me/recognition/restore", { method: "POST", body: {} }));
    storm.push(call(admin, "/api/staff/recognition/sync", { method: "POST", body: {} }));
  }
  const settled = await Promise.all(storm);
  assert.ok(settled.every((response) => [200, 409].includes(response.status)), "no request fails with a server error under contention");
  sql("do $$ begin if exists (select source_achievement_id from app_private.campus_wins_submissions where source_achievement_id is not null group by 1 having count(*) > 1) then raise exception 'duplicate celebration'; end if; end $$");
  // Determinate end state: the last write wins, then withdrawal hides it everywhere at once.
  assert.equal((await call(one, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: false } })).status, 200);
  const publicIds = (await feed("?source=system")).items.map((item) => item.post.id);
  assert.equal((await feed("?source=system")).items.some((item) => item.post.author === "One Fictional"), false);
  assert.equal(publicIds.length, 1, "only the other student remains public");
  assert.equal((await call(one, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: true } })).status, 200);
  assert.equal((await feed("?source=system")).items.some((item) => item.post.author === "One Fictional"), false, "turning consent back on does not restore");
  assert.equal((await json(await call(one, "/api/me/recognition/restore", { method: "POST", body: {} }))).restored, 1);
  assert.equal((await feed("?source=system")).items.length, 2);

  // Two classmates react to the same post at once: two unique reactors, one grouped notice.
  const target = (await feed("?source=system")).items.find((item) => item.post.author === "One Fictional").post;
  const reacts = await Promise.all([two, three].map((session) => call(session, `/api/public/campus-wins/${target.id}/reaction`, { method: "PUT", body: { reaction: "heart" } })));
  assert.deepEqual(reacts.map((response) => response.status), [200, 200]);
  const grouped = (await json(await call(one, "/api/me/notifications"))).items.filter((item) => item.kind === "reactions.received");
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].count, 2);

  for (const flag of ["celebration_popups", "auto_celebrations", "achievement_notifications", "notifications", "recognition_intake"]) feature(flag, "off");
  feature("cosmetic_rewards", "off");
});

// R6 under real concurrency: separate database sessions (one long-running psql transaction each), not sequential statements.
// The period's created_at is the reward transaction's START (default now()); the cutoff compares against it. So a reward
// transaction that began before the cutoff and commits after it is historical (nothing is announced), one that began after
// the cutoff is celebrated exactly once however late it commits, and a cutoff moved while a sync runs can never leave a
// celebration visible for an earlier period.
test("Campus Wins V2: the historical cutoff holds for late commits and concurrent cutoff changes", async () => {
  const url = process.env.AA_SUPABASE_DB_URL;
  assert.match(url || "", /@127\.0\.0\.1:/u, "a local database");
  const session = (statements) => new Promise((resolve, reject) => {
    const child = spawn("psql", [url, "-v", "ON_ERROR_STOP=1", "-q", "-At"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err))));
    child.stdin.end(statements);
  });
  const one = async (query) => (await session(query)).split("\n").pop();
  const U = (n) => `7a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const accounts = [1, 2, 3];
  await session(`
    ${accounts.map((n) => `
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
      values ('${U(100 + n)}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v24r6-${n}@example.test', '', now(), '{}', '{}', now(), now(), false, false);
    insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name) values ('${U(200 + n)}', '${U(100 + n)}', 'active', false, 'R6 Fictional ${n}');
    insert into app_private.account_role_grants (account_id, role_name) values ('${U(200 + n)}', 'student');
    insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at) values ('${U(200 + n)}', true, now() - interval '1 hour');`).join("")}`);
  for (const flag of ["recognition_intake", "notifications", "achievement_notifications", "auto_celebrations", "celebration_popups"]) feature(flag, "on");
  feature("cosmetic_rewards", "on");
  const rewardSql = (n, sleepSeconds) => `
    begin;
    insert into app_private.reward_periods (id, period_key, source_kind, label) values ('${U(300 + n)}', '2026-27:r6-${n}', 'academic_rank', 'R6 week ${n}');
    insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
      values ('${U(400 + n)}', ${97000 + n}, '2026-27', 'R6 ${n}', 'level_only', now(), now(), false, 1, 1);
    insert into public.published_level_rows (snapshot_id, level, position, public_name) values ('${U(400 + n)}', 4, 1, 'R6 ${n}');
    insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values ('${U(400 + n)}', 4, 1, '${U(200 + n)}');
    insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('${U(400 + n)}', '${U(300 + n)}');
    insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
      values ('${U(200 + n)}', 'champion', '${U(300 + n)}', 4, 1, ${97000 + n}, now());
    insert into app_private.reward_events (period_id, event_kind, reason_code) values ('${U(300 + n)}', 'processed', 'v${97000 + n}-grant-g1-r1');
    select pg_sleep(${sleepSeconds});
    commit;`;
  const publicCelebrations = (n) => one(`select count(*) from app_private.visible_campus_wins v where v.period_id = '${U(300 + n)}'`);
  const notices = (n) => one(`select count(*) from app_private.notifications where recipient_account_id = '${U(200 + n)}'`);
  const sync = () => one("select app_private.sync_recognition(200)::text");
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // A: the reward transaction STARTS before the cutoff and COMMITS after it.
  await one("select app_private.operator_set_celebration_cutoff(now() - interval '20 minutes')"); // first a real, earlier cutoff
  const late = session(rewardSql(1, 6));
  await sleep(1500);                                              // A is open and uncommitted
  await one("select app_private.operator_set_celebration_cutoff(now())");   // the cutoff moves forward and commits while A is open
  assert.match(await sync(), /"recorded": 0/u, "a sync cannot see the uncommitted reward");
  await late;                                                     // A commits after the cutoff
  await sync();
  assert.equal(await one(`select count(*) from app_private.achievements where period_id = '${U(301)}' and state = 'active'`), "1", "the late-committed reward is a real, active achievement");
  assert.equal(await publicCelebrations(1), "0", "a reward transaction that began before the cutoff stays historical although it committed after it");
  assert.equal(await notices(1), "0", "and announces nothing");

  // B: starts after the cutoff, commits late relative to two syncs.
  const lateB = session(rewardSql(2, 5));
  await sleep(1500);
  await Promise.all([sync(), sync()]);                            // two syncs while B is open: nothing to do, no error
  await lateB;
  await Promise.all([sync(), sync(), sync()]);                    // three concurrent syncs after the late commit
  assert.equal(await publicCelebrations(2), "1", "a reward that began after the cutoff is celebrated exactly once, however late it commits");
  assert.equal(await one(`select count(*) from public.campus_wins_public p join app_private.campus_wins_submissions s on s.id = p.post_id join app_private.achievements a on a.id = s.source_achievement_id where a.period_id = '${U(302)}'`), "1", "one public post");
  assert.equal(await notices(2), "1", "one notification");

  // C: the cutoff moves forward while a sync is busy with a newly committed reward; the end state never shows an earlier period.
  await session(rewardSql(3, 0));                                 // committed after the current cutoff
  const mover = session("begin; select app_private.operator_set_celebration_cutoff(now() + interval '1 second'); select pg_sleep(3); commit;");
  await sleep(800);
  const racing = sync();                                          // runs while the cutoff change is uncommitted
  await Promise.all([mover, racing]);
  await sleep(1500);                                              // the new cutoff has passed: period 3 (and 2) are now before it
  await sync();
  assert.equal(await publicCelebrations(3), "0", "a celebration for a period created before the moved cutoff is not visible");
  assert.equal(await publicCelebrations(2), "0", "…and neither is an earlier celebration, after the cutoff moved past it (withdrawn, never republished)");
  await sync();
  assert.equal(await publicCelebrations(3), "0", "a repeated sync does not republish");

  for (const flag of ["celebration_popups", "auto_celebrations", "achievement_notifications", "notifications", "recognition_intake"]) feature(flag, "off");
  feature("cosmetic_rewards", "off");
});
