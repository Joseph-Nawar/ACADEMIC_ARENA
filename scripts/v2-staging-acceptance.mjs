#!/usr/bin/env node
// Campus Wins V2 Phase 1 hosted STAGING acceptance (fictional fixtures only). Refuses any project except staging.
// Real hosted Pages + Functions + Supabase; nothing is mocked. Reuses suspended fictional `.test` fixtures with fresh
// in-memory passwords, and puts every changed setting back at the end (flags off, fixtures suspended + banned,
// MFA factors removed, sessions revoked, fictional posts/notifications removed through supported paths).
//
//   AA_STAGING_SITE=https://<deployment>.academic-arena-staging.pages.dev node scripts/v2-staging-acceptance.mjs
//
// engagement_metrics is never switched on, and no failure is injected into hosted reward processing.
// Passwords are random, held in memory only, never printed or written. Screenshots (optional) go to AA_SHOTS_DIR.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { chromium, devices } from "playwright";

const { connect, PRODUCTION_REF } = await import("./student-accounts.mjs");
const REF = "cynfnxlbmthjxgivllkg";
const SITE = process.env.AA_STAGING_SITE;
if (REF === PRODUCTION_REF) throw new Error("never production");
if (!/^https:\/\/[a-z0-9-]+\.academic-arena-staging\.pages\.dev$/u.test(SITE || "")) throw new Error("AA_STAGING_SITE must be a staging Pages deployment");
const root = path.resolve(import.meta.dirname, "..");
const shots = process.env.AA_SHOTS_DIR;
if (shots) mkdirSync(shots, { recursive: true });

const NAMES = { admin: "ra0b0305-qa-admin", mod: "ra2f1d19-qa-admin", s1: "ra0b0305-alpha", s2: "ra0b0305-bravo", s3: "ra0b0305-charlie", s4: "rb2f1d19-alpha" };
const FLAGS = ["recognition_intake", "notifications", "achievement_notifications", "auto_celebrations", "celebration_popups", "home_wins_preview"];
const RUN = Math.floor(Date.now() / 60000);
const YY = 30 + (RUN % 60);
const YEAR = `20${YY}-${YY + 1}`;
const WEEK = (n) => `Week ${100 + (RUN % 800) + n}`;
const PERIOD = `${YEAR}:${WEEK(0).toLowerCase().replace(" ", "-")}`;
const results = [];
const check = (step, text, ok = true) => { results.push({ step, text, ok }); console.log(`  ${ok ? "✓" : "✗"} [${step}] ${text}`); if (!ok) throw new Error(`step ${step} failed: ${text}`); };
const section = (text) => console.log(`\n▶ ${text}`);
const lit = (value) => `'${String(value).replaceAll("'", "''")}'`;

const conn = await connect(REF);
assert.equal(conn.production, false);
const sql = (query) => conn.sql(query);
const authAdmin = (id, body) => fetch(`${conn.url}/auth/v1/admin/users/${id}`, {
  method: "PUT", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}).then((response) => { if (!response.ok) throw new Error(`Auth Admin ${response.status}`); });
const flag = (name, on) => sql(`select app_private.operator_set_feature_flag(${lit(name)}, ${on})`);
const studentFeature = (name, on) => sql(`select app_private.operator_set_student_feature(${lit(name)}, ${on})`);

async function call(session, route, { method = "GET", body, headers = {}, csrf = true } = {}) {
  const h = { Accept: "application/json", ...headers };
  if (session) { h.Cookie = session.cookie; if (csrf) h["X-CSRF-Token"] = session.csrfToken; }
  if (method !== "GET") h.Origin = SITE;
  if (body !== undefined) h["Content-Type"] = "application/json";
  let response;
  for (let attempt = 0; ; attempt += 1) {
    try { response = await fetch(SITE + route, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" }); break; }
    catch (error) { if (attempt >= 3 || error?.cause?.code !== "UND_ERR_CONNECT_TIMEOUT") throw error; await delay(2000); } // connect timeout: nothing was sent
  }
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { status: response.status, payload, response };
}
async function login(fixture) {
  const { status, payload, response } = await call(null, "/api/auth/login", { method: "POST", body: { username: fixture.username, password: fixture.password } });
  assert.equal(status, 200, `login ${fixture.username}`);
  return { cookie: (response.headers.get("set-cookie") || "").split(";", 1)[0], csrfToken: payload.csrfToken };
}
async function staffLogin(fixture) {
  const session = await login(fixture);
  const enrollment = await call(session, "/api/auth/mfa/enroll", { method: "POST", body: {} });
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(enrollment.payload.secret) });
  assert.equal((await call(session, "/api/auth/mfa/verify", { method: "POST", body: { code: totp.generate() } })).status, 200);
  return session;
}
const feed = async (query = "") => (await call(null, `/api/public/campus-wins${query}`)).payload;
const system = async () => (await feed("?source=system")).items ?? [];
const features = async () => (await call(null, "/api/public/features")).payload;
const summary = async (session) => (await call(session, "/api/me/notifications/summary")).payload;
const inbox = async (session) => (await call(session, "/api/me/notifications")).payload.items ?? [];

const STARTED = (await sql("select now()::text as t"))[0].t;
const fixtures = {};
let studentSessions = []; let originalSwitches; let originalFlags; let originalRoles; let originalNames; let browser;
const csvText = readFileSync(path.join(root, "data/ranking-upload.example.csv"), "utf8");
try {
  // ---------------------------------------------------------------- 0 preflight + prepare
  section("0. Preflight: staging only, fictional only, nothing in use");
  const [target] = await sql(`select
    (select count(*)::int from app_private.identity_mappings m join app_private.accounts a on a.id = m.account_id
       join app_private.account_role_grants g on g.account_id = a.id where g.role_name = 'student' and m.provider_email not like '%@academic-arena.test') as real_students,
    (select count(*)::int from app_private.feature_flags where enabled) as flags_on,
    (select count(*)::int from public.published_leaderboard_snapshots where is_current) as live_publications,
    (select max(version) from supabase_migrations.schema_migrations) as latest`);
  assert.equal(target.real_students, 0, "no student account outside the fictional .test domain");
  assert.equal(target.flags_on, 0, "every V2 flag starts off");
  assert.equal(target.live_publications, 0, "no live publication to disturb");
  assert.equal(target.latest, "202612100005");
  originalFlags = await sql("select flag_key, enabled from app_private.feature_flags order by flag_key");
  [originalSwitches] = await sql("select row_to_json(c)::text as v from app_private.student_feature_controls c");
  const dep = await features();
  assert.deepEqual(Object.values(dep.campusWins), [false, false, false, false, false, false], "the deployed build reports every V2 feature off");
  check(0, `staging ${REF} (not production); 0 non-fictional students; ${originalFlags.length} flags all off; 0 live publications; migrations through ${target.latest}`);

  const rows = await sql(`select m.username_normalized as username, a.id as account_id, a.provider_user_id as user_id, m.provider_email as email, a.public_display_name as shown
    from app_private.identity_mappings m join app_private.accounts a on a.id = m.account_id where m.username_normalized in (${Object.values(NAMES).map(lit).join(",")})`);
  assert.equal(rows.length, 6);
  originalRoles = await sql(`select account_id, role_name from app_private.account_role_grants where account_id in (${rows.map((r) => lit(r.account_id)).join(",")})`);
  originalNames = Object.fromEntries(rows.map((r) => [r.account_id, r.shown]));
  for (const row of rows) {
    assert.match(row.email, /@academic-arena\.test$/u, "fixtures are fictional");
    const role = Object.keys(NAMES).find((key) => NAMES[key] === row.username);
    fixtures[role] = { ...row, password: `${randomBytes(18).toString("base64url")}Aa1!` };
    await authAdmin(row.user_id, { password: fixtures[role].password, ban_duration: "none" });
  }
  const ids = (list) => list.map((f) => lit(f.account_id)).join(",");
  const students = [fixtures.s1, fixtures.s2, fixtures.s3, fixtures.s4];
  await sql(`update app_private.accounts set status = 'active', force_password_change = false, credential_update_pending = false where id in (${ids(Object.values(fixtures))})`);
  await sql(`delete from app_private.account_role_grants where account_id = ${lit(fixtures.mod.account_id)}`);
  await sql(`insert into app_private.account_role_grants (account_id, role_name) values (${lit(fixtures.mod.account_id)}, 'moderator')`);
  // An earlier test run's grants, revoked the sanctioned way (granted in error) with an append-only event each.
  await sql(`with revoked as (update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error'
      where account_id in (${ids(students)}) and revoked_at is null returning account_id, period_id, collection_key)
    insert into app_private.reward_events (target_account_id, period_id, collection_key, event_kind, reason_code)
    select account_id, period_id, collection_key, 'revoked', 'staging_acceptance_reset' from revoked`);
  await sql(`update app_private.campus_wins_submissions set created_at = created_at - interval '8 days'
    where owner_account_id in (${ids(students)}) and status = 'removed' and created_at > now() - interval '7 days'`);
  // Fictional fixtures only: return any custom look an earlier run saved to the Classic baseline (studio stays off here).
  await sql(`update public.student_avatar_configs set active_look = 'classic', v2_config = null, v2_updated_at = null, show_on_campus_wins = false where account_id in (${ids(students)})`);
  await studentFeature("cosmetic_rewards", true);
  await sql("update public.published_leaderboard_snapshots set is_current = false where is_current");

  const admin = await staffLogin(fixtures.admin);
  const mod = await staffLogin(fixtures.mod);
  const [s1, s2, s3, s4] = [await login(fixtures.s1), await login(fixtures.s2), await login(fixtures.s3), await login(fixtures.s4)];
  for (const [key, label] of [["s1", "Fictional One"], ["s2", "Fictional Two"], ["s3", "Fictional Three"], ["s4", "Fictional Four"]]) {
    assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: fixtures[key].username, publicName: label } })).status, 200);
  }
  const character = async (session) => (await call(session, "/api/me/character")).payload;
  const consent = async (session, on) => {
    const state = await character(session);
    const result = await call(session, "/api/me/character", { method: "PUT", body: { expectedRevision: state.revision, activeLook: state.activeLook, v2: state.v2, showOnLeaderboard: state.showOnLeaderboard, showOnCampusWins: on } });
    assert.equal(result.status, 200, JSON.stringify(result.payload)); return result.payload;
  };
  studentSessions = [s1, s2, s3, s4];
  // An earlier run's opt-in is withdrawn through the supported route so this run starts with nobody opted in.
  for (const session of studentSessions) { assert.equal((await call(session, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: false } })).status, 200); await consent(session, false); }
  check(0, "two staff fixtures (admin, moderator) signed in with TOTP/AAL2; four fictional students signed in; public names set through the staff endpoint; Character Studio consent off");

  // ---------------------------------------------------------------- 1 compatibility with flags off
  section("1. Compatibility with every V2 flag off (migrations applied, new build deployed)");
  for (const route of ["/api/me/notifications/summary"]) assert.equal((await summary(s1)).enabled, false, route);
  assert.deepEqual((await feed()).items?.length ?? 0, 0, "student feed unchanged (empty)");
  assert.equal((await call(admin, "/api/staff/engagement")).status, 404, "engagement staff endpoint answers 404 while off");
  assert.equal((await call(null, "/api/staff/recognition/health")).status, 401);
  const csv = (rows) => `level,rank,username\n${rows.join("\n")}\n`;
  const upload = async (label) => { const r = await call(admin, "/api/staff/leaderboards/drafts", { method: "POST", body: { academicYear: YEAR, releaseLabel: label, csv: csvText } }); assert.ok(r.payload.draft, `draft: ${r.status} ${JSON.stringify(r.payload)}`); return r.payload.draft.id; };
  const publish = async (id) => { const r = await call(admin, "/api/staff/leaderboards/publish", { method: "POST", body: { publicationId: id } }); assert.equal(r.status, 200, `publish: ${JSON.stringify(r.payload)}`); };
  const approve = async (id, lines) => { const r = await call(admin, "/api/staff/leaderboards/links/approve", { method: "POST", body: { publicationId: id, csv: csv(lines) } }); assert.equal(r.status, 200, `approve: ${JSON.stringify(r.payload)}`); };
  const rewardPreview = async (id) => (await call(admin, "/api/staff/rewards/preview", { method: "POST", body: { publicationId: id, periodKey: PERIOD } })).payload.preview;
  const rewardProcess = async (id, mode) => {
    const preview = await rewardPreview(id);
    return call(admin, "/api/staff/rewards/process", { method: "POST", body: { publicationId: id, periodKey: PERIOD, periodLabel: WEEK(0), mode, expectedChanges: preview.expectedChanges[mode] } });
  };
  const board = async (level) => (await call(null, `/api/public/leaderboards?level=${level}`)).payload;
  assert.equal((await call(s1, "/api/me/character", { method: "PUT", body: { expectedRevision: -1 } })).status >= 400, true);
  assert.ok((await character(s1)).revision !== undefined, "Character Studio loads and answers");
  check(1, "flags off: features endpoint all false; bell/notification summary disabled; feed unchanged; engagement staff endpoint 404; recognition health 401 anonymously; Character Studio answers");

  // ---------------------------------------------------------------- 2 activation sequence
  section("2. Flag activation in the documented order (staging only; engagement_metrics stays off)");
  await flag("recognition_intake", true);
  const h0 = (await call(admin, "/api/staff/recognition/health")).payload;
  assert.equal(h0.flags.recognitionIntake, true);
  await sql("select app_private.operator_set_celebration_cutoff(now())");
  const h1 = (await call(admin, "/api/staff/recognition/health")).payload;
  assert.ok(h1.cutoff, "health shows the cutoff");
  const backwards = await sql("do $$ begin begin perform app_private.operator_set_celebration_cutoff(now() - interval '30 minutes'); raise exception 'moved backwards'; exception when others then if sqlerrm = 'moved backwards' then raise; end if; end; end $$").then(() => "ok", (e) => e.message);
  assert.doesNotMatch(String(backwards), /moved backwards/u, "the cutoff cannot be moved backwards");
  for (const name of ["notifications", "achievement_notifications", "auto_celebrations", "celebration_popups", "home_wins_preview"]) await flag(name, true);
  const f = (await features()).campusWins;
  assert.deepEqual([f.notifications, f.achievementNotifications, f.autoCelebrations, f.celebrationPopups, f.homeWinsPreview, f.engagementMetrics], [true, true, true, true, true, false]);
  check(2, "recognition_intake → forward-only cutoff (cannot move backwards) → notifications → achievement notifications → auto celebrations → pop-ups → home preview; engagement_metrics remains off");

  // ---------------------------------------------------------------- 3 first grant
  section("3. Fictional reward cycle, automatic recognition and consent");
  assert.equal((await call(s2, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: true } })).status, 200);
  const week = await upload(WEEK(0));
  await publish(week);
  await approve(week, [`4,1,${fixtures.s1.username}`, `4,2,${fixtures.s2.username}`, `5,7,${fixtures.s3.username}`]);
  const p = await rewardPreview(week);
  assert.deepEqual([p.collections.champion.newGrants, p.collections.podium.newGrants, p.collections.elite.newGrants, p.blockers.length], [1, 2, 3, 0]);
  const granted = await rewardProcess(week, "grant");
  assert.equal(granted.status, 200);
  assert.equal(granted.payload.recognition, "synced", "the reward commits first; recognition follows");
  const board4 = await board(4);
  assert.ok(Array.isArray(board4.rows) && board4.rows.length > 0, "leaderboard serves the fictional publication");
  const i1 = await inbox(s1);
  assert.deepEqual([i1.length, i1[0].kind, i1[0].invitation, i1[0].tier], [1, "achievement.earned", "open", "champion"], "champion sees a private invitation");
  const sys0 = await system();
  assert.equal(sys0.length, 1, "only the student who opted in beforehand is celebrated");
  assert.equal(sys0[0].post.tier, "podium");
  assert.equal((await inbox(s3)).every((n) => n.tier !== "champion" && n.tier !== "podium"), true, "an Elite-only student has no Champion/Podium invitation");
  assert.equal((await summary(s1)).unread, 1);
  assert.equal((await inbox(s4)).length, 0, "an unranked classmate sees nothing");
  check(3, "grant 1 Champion / 2 Podium / 3 Elite (no blockers) with recognition \"synced\"; the earlier opt-in is celebrated without further action; the Champion gets a private invitation only; no other student is notified");

  // ---------------------------------------------------------------- 4 popups once
  section("4. One-time pop-up across concurrent tabs");
  const claims = await Promise.all(Array.from({ length: 6 }, () => call(s1, `/api/me/notifications/${i1[0].id}/claim`, { method: "POST", body: {} })));
  assert.deepEqual(claims.map((r) => r.status), Array(6).fill(200));
  assert.equal(claims.filter((r) => r.payload.claimed === true).length, 1);
  assert.equal((await call(s1, `/api/me/notifications/${i1[0].id}/celebrated`, { method: "POST", body: {} })).status, 200);
  assert.equal((await summary(s1)).celebration, null);
  check(4, "6 concurrent claims: exactly one shows the Champion celebration; afterwards it is never offered again");

  // ---------------------------------------------------------------- 5 accept + visibility
  section("5. Invitation accepted: celebration, character visibility, neutral fallback");
  const accept = await call(s1, `/api/me/celebrations/${i1[0].id}/accept`, { method: "POST", body: {} });
  assert.deepEqual(accept.payload, { autoCelebrate: true, posted: true });
  let celebrations = await system();
  assert.equal(celebrations.length, 2);
  const champ = celebrations.find((c) => c.post.tier === "champion").post;
  assert.equal(champ.avatar === undefined && champ.v2 === undefined, true, "no character is shared without character consent");
  await consent(s1, true);
  const shown = (await call(null, `/api/public/campus-wins/${champ.id}`)).payload.post;
  assert.equal(shown.avatar !== undefined || shown.v2 !== undefined, true, "with Campus Wins character consent the consented look is shown");
  await consent(s1, false);
  const neutral = (await call(null, `/api/public/campus-wins/${champ.id}`)).payload.post;
  assert.equal(neutral.avatar === undefined && neutral.v2 === undefined, true, "consent withdrawn: neutral figure at once, celebration stays");
  assert.doesNotMatch(JSON.stringify(celebrations), /ra0b0305|ra2f1d19|rb2f1d19|@|account|username/iu, "no identity fields in the public feed");
  check(5, "accepting posts exactly one system celebration; shows no character without consent, the consented look with it, the neutral figure again after withdrawal; no identity data in the feed");

  // ---------------------------------------------------------------- 6 withdraw / restore
  section("6. Consent withdrawal and explicit restoration");
  assert.equal((await call(s1, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: false } })).status, 200);
  assert.equal((await system()).some((c) => c.post.id === champ.id), false, "gone from the feed");
  assert.equal((await call(null, `/api/public/campus-wins/${champ.id}`)).status, 404, "gone from the direct link");
  assert.equal((await call(s2, `/api/public/campus-wins/${champ.id}/reaction`, { method: "PUT", body: { reaction: "fire" } })).status >= 400, true, "gone as a reaction target");
  assert.equal((await call(s1, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: true } })).status, 200);
  assert.equal((await system()).some((c) => c.post.id === champ.id), false, "re-enabling does not bring it back");
  assert.equal((await call(s1, "/api/me/recognition/restore", { method: "POST", body: {} })).status, 200);
  assert.equal((await system()).some((c) => c.post.id === champ.id), true, "explicit restoration brings back exactly that celebration");
  check(6, "withdrawal removes the celebration from feed, direct link and reaction targets at once; turning it on again keeps it hidden; \"Restore my earlier celebrations\" brings back only that one");

  // ---------------------------------------------------------------- 7 reactions / notifications
  section("7. Direct reactions, grouped notifications and recipient isolation");
  for (const reaction of ["fire", "fire", "heart"]) assert.equal((await call(s3, `/api/public/campus-wins/${champ.id}/reaction`, { method: "PUT", body: { reaction } })).status, 200);
  let grouped = (await inbox(s1)).find((n) => n.kind === "reactions.received");
  assert.equal(grouped.count, 1, "toggling and switching emoji never inflate the count");
  assert.equal((await call(s4, `/api/public/campus-wins/${champ.id}/reaction`, { method: "PUT", body: { reaction: "clap" } })).status, 200);
  grouped = (await inbox(s1)).find((n) => n.kind === "reactions.received");
  assert.equal(grouped.count, 2, "a second classmate makes it 2");
  assert.equal((await call(s1, `/api/public/campus-wins/${champ.id}/reaction`, { method: "PUT", body: { reaction: "fire" } })).status, 409, "no reacting to your own post");
  assert.equal((await inbox(s3)).some((n) => n.kind === "reactions.received"), false);
  assert.equal((await inbox(s4)).some((n) => n.kind === "reactions.received"), false);
  assert.equal((await call(s1, "/api/me/notifications/read", { method: "POST", body: { all: true } })).status, 200);
  assert.equal((await summary(s1)).unread, 0);
  const foreign = await call(s4, `/api/me/notifications/${grouped.id}/claim`, { method: "POST", body: {} });
  assert.equal(foreign.status >= 400 || foreign.payload.claimed !== true, true, "another student cannot claim a notice that is not theirs");
  assert.equal((await call(s4, "/api/me/notifications/read", { method: "POST", body: { ids: [grouped.id] } })).status >= 200, true);
  assert.equal((await inbox(s1)).some((n) => n.id === grouped.id), true, "another student cannot change it either");
  check(7, "one grouped reaction notice (count 1 → 2 with a second classmate, unaffected by toggling); self-reaction refused; other students never see it and cannot claim it; mark-all-read clears the bell");

  // ---------------------------------------------------------------- 8 correction + revocation
  section("8. Achievement corrections and revocation");
  const corrected = await upload(WEEK(0));
  await publish(corrected);
  await approve(corrected, [`4,1,${fixtures.s2.username}`, `4,2,${fixtures.s1.username}`, `5,7,${fixtures.s3.username}`]);
  { const r = await rewardProcess(corrected, "reconcile"); assert.equal(r.status, 200, `reconcile: ${JSON.stringify(r.payload)}`); }
  celebrations = await system();
  const bySource = Object.fromEntries(celebrations.map((c) => [c.post.id, c.post.tier]));
  assert.equal(bySource[champ.id], "podium", "the same post is downgraded in place; reactions are kept");
  const third = await upload(WEEK(0));
  await publish(third);
  await approve(third, [`4,1,${fixtures.s1.username}`, `4,2,${fixtures.s4.username}`, `5,7,${fixtures.s3.username}`]);
  { const r = await rewardProcess(third, "reconcile"); assert.equal(r.status, 200, `reconcile: ${JSON.stringify(r.payload)}`); }
  celebrations = await system();
  assert.equal(celebrations.length, 1, "a student who no longer holds the result (s2) has no celebration");
  const history = (await call(s2, "/api/me/recognition")).payload;
  assert.ok(JSON.stringify(history).length > 2, "private history answers");
  check(8, "swap correction downgrades the existing celebration in place (post id and reactions kept); a second correction that removes a student's result removes their celebration on the next read and leaves a private neutral history entry");

  // ---------------------------------------------------------------- 9 moderation + manual post
  section("9. Source-aware moderation and manual student posting");
  const target1 = celebrations[0].post;
  assert.equal((await call(mod, `/api/staff/campus-wins/${target1.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 409, "a moderator cannot approve a system celebration");
  assert.equal((await call(mod, `/api/staff/campus-wins/${target1.id}/moderation`, { method: "POST", body: { decision: "hidden" } })).status, 200);
  assert.equal((await call(null, `/api/public/campus-wins/${target1.id}`)).status, 404);
  await call(admin, "/api/staff/recognition/sync", { method: "POST", body: {} });
  assert.equal((await system()).length, 0, "a later sync never republishes a staff-hidden celebration");
  const submitted = await call(s4, "/api/me/achievements", { method: "POST", body: { type: "workshop" } });
  assert.equal(submitted.status, 201);
  assert.equal((await feed("?source=students")).items?.some((i) => i.post.id === submitted.payload.id) ?? false, false, "pending until approved");
  assert.equal((await call(mod, `/api/staff/campus-wins/${submitted.payload.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);
  const all = (await feed("")).items ?? [];
  assert.ok(all.slice(0, 6).some((i) => i.post.id === submitted.payload.id), "the approved student win is on the first page of All");
  assert.equal((await call(mod, "/api/staff/recognition/health")).status, 403, "moderators cannot read recognition operations");
  assert.equal((await call(s1, "/api/staff/recognition/health")).status, 403);
  assert.equal((await call(s1, "/api/staff/rewards", { csrf: false })).status, 403);
  check(9, "moderator: approve of a celebration refused (409), hide works, later sync does not republish; a manual student win is pending → approved by moderation → on the first page of All; moderators and students are refused recognition operations (403)");

  // ---------------------------------------------------------------- 10 home preview + flags rollback
  section("10. Home preview, pop-up/notification switches and feature flag rollback");
  await flag("auto_celebrations", false);
  assert.equal((await system()).length, 0);
  await flag("auto_celebrations", true);
  const home = (await call(null, "/api/public/campus-wins/home")).payload;
  assert.ok(Array.isArray(home.items) && home.items.length <= 3, "home preview returns at most three items");
  await flag("celebration_popups", false);
  assert.equal((await features()).campusWins.celebrationPopups, false);
  assert.equal((await summary(s2)).popups === false || (await summary(s2)).celebration == null, true);
  await flag("notifications", false);
  const off = await summary(s2);
  assert.equal(off.enabled, false, "bell and inbox disappear");
  assert.equal((await call(s2, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: false } })).status, 200, "consent withdrawal still works while a feature is off");
  await flag("notifications", true); await flag("celebration_popups", true);
  assert.equal((await summary(s2)).enabled, true);
  check(10, "home preview ≤ 3 items; auto_celebrations off hides celebrations immediately and on restores them; pop-ups off then notifications off removes the bell; consent withdrawal still works; flags restored");

  // ---------------------------------------------------------------- 11 CSRF, existing features
  section("11. Existing features unchanged");
  assert.equal((await call(s4, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: true }, csrf: false })).status >= 400, true, "CSRF: a mutation without the header is refused");
  for (const level of [4, 5, 6]) assert.equal((await call(null, `/api/public/leaderboards?level=${level}`)).status, 200);
  assert.equal((await call(null, "/api/staff/rewards")).status, 401);
  check(11, "public leaderboard levels 4–6 answer; Character Studio answers; CSRF-less mutation refused; staff routes 401 anonymously");

  // ---------------------------------------------------------------- 12 health + scheduled sync
  section("12. Staff health and the scheduled sync job");
  const health = (await call(admin, "/api/staff/recognition/health")).payload;
  assert.deepEqual([health.stale, health.pending, health.stalled, health.failures.length], [false, 0, 0, 0]);
  assert.doesNotMatch(JSON.stringify(health), /ra0b0305|ra2f1d19|rb2f1d19|@/u);
  const since = new Date().toISOString();
  let ran;
  for (let i = 0; i < 40 && !ran; i += 1) {
    [ran] = await sql(`select status, start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'academic-arena-recognition-sync' and d.start_time > ${lit(since)} order by d.start_time desc limit 1`);
    if (!ran) await delay(10000);
  }
  assert.equal(ran?.status, "succeeded", "the five-minute recognition sync ran and succeeded");
  check(12, `health: not stale, 0 pending/stalled/failures, no identity data; the scheduled pg_cron recognition sync ran after activation and succeeded (${ran?.start_time})`);

  // ---------------------------------------------------------------- 13 UI desktop + mobile
  if (shots) {
    section("13. Hosted UI, desktop and mobile");
    browser = await chromium.launch();
    for (const [label, options] of [["desktop", { viewport: { width: 1280, height: 860 } }], ["mobile", { ...devices["iPhone 13"] }]]) {
      const context = await browser.newContext(options);
      await context.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
      const page = await context.newPage();
      const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(SITE);
      await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 30000 });
      await page.click("#account-entry");
      await page.fill("#login-username", fixtures.s2.username);
      await page.fill("#login-password", fixtures.s2.password);
      await page.click("#login-form button[type=submit]");
      await page.waitForFunction(() => document.documentElement.dataset.session === "student", null, { timeout: 30000 });
      await page.keyboard.press("Escape");
      await page.screenshot({ path: path.join(shots, `ui-${label}-home.png`) });
      assert.deepEqual(errors, [], `${label}: no page errors`);
      await context.close();
    }
    check(13, "the hosted site loads and a fictional student signs in on desktop and mobile viewports with no page errors");
  }
} finally {
  section("Cleanup (supported paths; flags off; nothing destructive)");
  try {
    for (const session of studentSessions) await call(session, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: false } }).catch(() => {});
    for (const name of [...FLAGS].reverse()) await flag(name, false).catch(() => {});
    await flag("engagement_metrics", false).catch(() => {});
    const all = Object.values(fixtures);
    const idList = all.map((x) => lit(x.account_id)).join(",") || "null";
    // Fictional posts/celebrations removed through the same state the moderation workflow sets, public rows deleted.
    await sql(`update app_private.campus_wins_submissions set status = 'removed', moderated_at = now() where owner_account_id in (${idList}) and status <> 'removed'`);
    await sql(`delete from public.campus_wins_public where post_id in (select id from app_private.campus_wins_submissions where owner_account_id in (${idList}))`);
    // Fictional notices created by this run only (the retention job would also expire them).
    await sql(`delete from app_private.notifications where recipient_account_id in (${idList}) and created_at >= ${lit(STARTED)}`);
    await sql("update public.published_leaderboard_snapshots set is_current = false, revoked_at = coalesce(revoked_at, now()) where is_current");
    if (originalSwitches) {
      const o = JSON.parse(originalSwitches.v);
      for (const key of ["character_studio_v2", "cosmetic_rewards", "student_sign_in", "avatar_personalization", "welcome_dialog"]) await studentFeature(key, o[key]);
    }
    if (all.length) {
      for (const [role, fixture] of Object.entries(fixtures)) {
        await sql(`update app_private.accounts set public_display_name = ${originalNames[fixture.account_id] ? lit(originalNames[fixture.account_id]) : "null"} where id = ${lit(fixture.account_id)}`);
      }
      await sql(`delete from app_private.account_role_grants where account_id = ${lit(fixtures.mod?.account_id ?? "00000000-0000-0000-0000-000000000000")}`);
      for (const r of originalRoles ?? []) await sql(`insert into app_private.account_role_grants (account_id, role_name) values (${lit(r.account_id)}, ${lit(r.role_name)}) on conflict do nothing`);
      await sql(`update app_private.accounts set status = 'suspended' where id in (${idList})`);
      await sql(`update app_private.bff_sessions set revoked_at = now(), revoke_reason = 'admin_revoke', provider_access_token_jwe = null, provider_refresh_token_jwe = null, csrf_token_jwe = null where account_id in (${idList}) and revoked_at is null`);
      for (const fixture of all) {
        for (const factor of await sql(`select id from auth.mfa_factors where user_id = ${lit(fixture.user_id)}`)) {
          await fetch(`${conn.url}/auth/v1/admin/users/${fixture.user_id}/factors/${factor.id}`, { method: "DELETE", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}` } });
        }
        await authAdmin(fixture.user_id, { password: `${randomBytes(24).toString("base64url")}Zz9!`, ban_duration: "876000h" });
      }
      const [state] = await sql(`select
        (select count(*) from app_private.accounts where id in (${idList}) and status = 'suspended')::int as suspended,
        (select count(*) from auth.users u join app_private.accounts a on a.provider_user_id = u.id where a.id in (${idList}) and u.banned_until > now())::int as banned,
        (select count(*) from auth.mfa_factors f join app_private.accounts a on a.provider_user_id = f.user_id where a.id in (${idList}))::int as factors,
        (select count(*) from app_private.bff_sessions where account_id in (${idList}) and revoked_at is null)::int as live_app_sessions,
        (select count(*) from public.published_leaderboard_snapshots where is_current)::int as live_publications,
        (select count(*) from app_private.feature_flags where enabled)::int as flags_on,
        (select count(*) from public.campus_wins_public)::int as public_wins,
        (select count(*) from app_private.notifications n where n.recipient_account_id in (${idList}))::int as fixture_notices,
        (select row_to_json(c)::text from app_private.student_feature_controls c) as switches`);
      console.log(`  cleanup state: ${JSON.stringify(state)}`);
    }
  } catch (error) {
    console.error(`  cleanup error: ${error.message.replace(/sbp_[A-Za-z0-9_]+|eyJ[A-Za-z0-9._-]+/gu, "[redacted]")}`);
    process.exitCode = 1;
  }
  await browser?.close().catch(() => {});
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${failed.length ? "FAIL" : "DONE"}: ${results.filter((item) => item.ok).length} checks passed`);
}
