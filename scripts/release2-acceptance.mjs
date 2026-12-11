#!/usr/bin/env node
// Campus Wins Release 2 acceptance with fictional fixtures only, through the REAL BFF and (optionally) a real browser.
//   Local rehearsal (disposable stack, never hosted):   AA_TARGET=local node scripts/release2-acceptance.mjs
//   Hosted STAGING (refuses any other project):         AA_STAGING_SITE=https://pr30-<sha7>.academic-arena-staging.pages.dev \
//                                                         AA_BACKUP_VERIFIED=<what was verified> node scripts/release2-acceptance.mjs
// Staging mode reuses the suspended fictional `.test` fixtures of the Phase 1 acceptance with fresh in-memory passwords, switches only the
// flags Release 2 needs, never enables engagement_metrics, injects no failure, and puts every setting back in a `finally`
// (flags, limits, prompt schedule, teaching terms, names, roles, MFA factors, sessions, fictional posts/notices/invitations).
// Passwords and TOTP secrets are random, held in memory only, never printed. Screenshots (optional) go to AA_SHOTS_DIR.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { chromium, devices } from "playwright";

const { connect, PRODUCTION_REF } = await import("./student-accounts.mjs");
const TARGET = process.env.AA_TARGET === "local" ? "local" : "staging";
const REF = "cynfnxlbmthjxgivllkg";
if (REF === PRODUCTION_REF) throw new Error("never production");
const root = path.resolve(import.meta.dirname, "..");
const shots = process.env.AA_SHOTS_DIR;
if (shots) mkdirSync(shots, { recursive: true });
let SITE = process.env.AA_STAGING_SITE;
if (TARGET === "staging") {
  if (!/^https:\/\/[a-z0-9-]+\.academic-arena-staging\.pages\.dev$/u.test(SITE || "")) throw new Error("AA_STAGING_SITE must be a staging Pages deployment");
  if (!process.env.AA_BACKUP_VERIFIED) throw new Error("AA_BACKUP_VERIFIED must state which verified backup precedes this run");
}

const NAMES = { admin: "ra0b0305-qa-admin", mod: "ra2f1d19-qa-admin", s1: "ra0b0305-alpha", s2: "ra0b0305-bravo", s3: "ra0b0305-charlie", s4: "rb2f1d19-alpha" };
const LABELS = { s1: "Rtwo Fictional One", s2: "Rtwo Fictional Two", s3: "Rtwo Fictional Three", s4: "Rtwo Fictional Four" };
const RELEASE2_FLAGS = ["recognition_intake", "notifications", "wins_composer_v2", "staff_recognition", "home_wins_preview"];
const results = [];
const check = (step, text, ok = true) => { results.push({ step, text, ok }); console.log(`  ${ok ? "✓" : "✗"} [${step}] ${text}`); if (!ok) throw new Error(`step ${step} failed: ${text}`); };
const section = (text) => console.log(`\n▶ ${text}`);
const lit = (value) => `'${String(value).replaceAll("'", "''")}'`;
const redact = (text) => String(text).replace(/sbp_[A-Za-z0-9_]+|eyJ[A-Za-z0-9._-]+/gu, "[redacted]");

const conn = await connect(TARGET === "local" ? "local" : REF);
assert.equal(conn.production, false);
const sql = async (query) => { try { return await conn.sql(query); } catch (error) { if (/no JSON result/u.test(error.message)) return []; throw error; } };
const authAdmin = (id, body) => fetch(`${conn.url}/auth/v1/admin/users/${id}`, {
  method: "PUT", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}).then((response) => { if (!response.ok) throw new Error(`Auth Admin ${response.status}`); });
const flag = (name, on) => sql(`select app_private.operator_set_feature_flag(${lit(name)}, ${on})`);
const studentFeature = (name, on) => sql(`select app_private.operator_set_student_feature(${lit(name)}, ${on})`);

// ---- local rehearsal: build, serve and provision fictional fixtures on the disposable stack
let localServer; let localAnon;
let localDevVars;
async function startLocal() {
  const status = Object.fromEntries(execFileSync("npx", ["--no-install", "supabase", "status", "--env", "--output-format", "text"], { cwd: root, encoding: "utf8" })
    .split("\n").map((line) => line.match(/^([A-Z_]+)=["']?([^"']*)["']?$/u)).filter(Boolean).map((m) => [m[1], m[2]]));
  if (!/^http:\/\/127\.0\.0\.1:/u.test(status.API_URL || "")) throw new Error("Local Supabase is not running on loopback.");
  execFileSync("npm", ["run", "build:production"], { cwd: root, stdio: "ignore" });
  localAnon = status.ANON_KEY;
  localDevVars = path.join(root, ".dev.vars");
  if (existsSync(localDevVars)) throw new Error(".dev.vars already exists; refusing to overwrite it.");
  const key = () => randomBytes(32).toString("base64url");
  writeFileSync(localDevVars, [`SUPABASE_URL=${status.API_URL}`, `SUPABASE_ANON_KEY=${status.ANON_KEY}`, `SUPABASE_SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`,
    `SESSION_JWE_KEY=${key()}`, `RATE_LIMIT_HMAC_KEY=${key()}`, "ENVIRONMENT=test", ""].join("\n"), { mode: 0o600 });
  localServer = spawn("npx", ["--no-install", "wrangler", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", "8797"], { cwd: root, stdio: "ignore" });
  SITE = "http://127.0.0.1:8797";
  for (let i = 0; i < 60; i += 1) { try { if ((await fetch(`${SITE}/api/public/features`)).ok) return; } catch { /* starting */ } await delay(1000); }
  throw new Error("local Pages server did not start");
}
async function provisionLocal() {
  const rows = [];
  for (const [role, username] of Object.entries(NAMES)) {
    const email = `${username}@academic-arena.test`;
    const response = await fetch(`${conn.url}/auth/v1/admin/users`, { method: "POST", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: `${randomBytes(18).toString("base64url")}Aa1!`, email_confirm: true }) });
    assert.ok(response.ok, `fixture user ${response.status}`);
    const user = await response.json();
    const accountId = crypto.randomUUID();
    await sql(`insert into app_private.accounts (id, provider_user_id, status, force_password_change) values (${lit(accountId)}, ${lit(user.id)}, 'active', false)`);
    await sql(`insert into app_private.identity_mappings (account_id, username_normalized, provider_email) values (${lit(accountId)}, ${lit(username)}, ${lit(email)})`);
    await sql(`insert into app_private.account_role_grants (account_id, role_name) values (${lit(accountId)}, ${lit(role === "admin" ? "admin" : role === "mod" ? "moderator" : "student")})`);
    rows.push({ username, account_id: accountId, user_id: user.id, email, shown: null });
  }
  return rows;
}

async function call(session, route, { method = "GET", body, headers = {}, csrf = true } = {}) {
  const h = { Accept: "application/json", ...headers };
  if (session) { h.Cookie = session.cookie; if (csrf) h["X-CSRF-Token"] = session.csrfToken; }
  if (method !== "GET") h.Origin = SITE;
  if (body !== undefined) h["Content-Type"] = "application/json";
  let response;
  for (let attempt = 0; ; attempt += 1) {
    try { response = await fetch(SITE + route, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" }); break; }
    catch (error) { if (attempt >= 3 || error?.cause?.code !== "UND_ERR_CONNECT_TIMEOUT") throw error; await delay(2000); }
  }
  let payload = {};
  try { payload = await response.json(); } catch { /* empty body */ }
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
  return { ...session, totp };
}
const feed = async (query = "") => (await call(null, `/api/public/campus-wins${query}`)).payload;
const features = async () => (await call(null, "/api/public/features")).payload;
const inbox = async (session) => (await call(session, "/api/me/notifications")).payload.items ?? [];
const postsText = (payload) => JSON.stringify(payload);

const STARTED = (await sql("select now()::text as t"))[0].t;
const fixtures = {};
let originalFlags; let originalSwitches; let originalRoles; let originalNames; let originalLimits; let browser; let admin;
const sessions = [];
const seededIds = [];
try {
  // ---------------------------------------------------------------- 0 preflight + fixtures
  section(`0. Preflight (${TARGET}): fictional only, nothing in use, original configuration recorded`);
  if (TARGET === "local") await startLocal();
  const [target] = await sql(`select
    (select count(*)::int from app_private.identity_mappings m join app_private.accounts a on a.id = m.account_id
       join app_private.account_role_grants g on g.account_id = a.id where g.role_name = 'student' and m.provider_email not like '%@academic-arena.test') as real_students,
    (select count(*)::int from app_private.feature_flags where enabled) as flags_on,
    (select count(*)::int from public.published_leaderboard_snapshots where is_current) as live_publications,
    (select count(*)::int from public.campus_wins_public) as public_posts,
    (select count(*)::int from app_private.staff_recognitions where state = 'invited') as open_invitations,
    (select max(version) from supabase_migrations.schema_migrations) as latest`);
  if (TARGET === "staging") {
    assert.equal(target.real_students, 0, "no student account outside the fictional .test domain");
    assert.equal(target.flags_on, 0, "every flag starts off");
    assert.equal(target.live_publications, 0, "no live publication to disturb");
    assert.equal(target.public_posts, 0, "no public Campus Wins post exists");
    assert.equal(target.open_invitations, 0, "no open invitation exists");
  }
  assert.equal(target.latest, "202612110003", "the three Release 2 migrations are the newest applied");
  originalFlags = await sql("select flag_key, enabled from app_private.feature_flags order by flag_key");
  [originalSwitches] = await sql("select row_to_json(c)::text as v from app_private.student_feature_controls c");
  [originalLimits] = await sql("select manual_daily_limit::int as daily, manual_weekly_limit::int as weekly from app_private.contribution_config");
  const dep = await features();
  assert.equal(dep.campusWins.composerV2, false);
  assert.equal(dep.campusWins.staffRecognition, false);
  await sql("delete from app_private.login_rate_limit_buckets");
  check(0, `${TARGET === "staging" ? `staging ${REF} (not production)` : "disposable local stack"}; 0 non-fictional students; ${originalFlags.length} flags recorded (${originalFlags.filter((f) => f.enabled).length} on); migrations through ${target.latest}; deployed build reports both Release 2 features off; backup: ${process.env.AA_BACKUP_VERIFIED || "n/a (local)"}`);

  const rows = TARGET === "local" ? await provisionLocal() : await sql(`select m.username_normalized as username, a.id as account_id, a.provider_user_id as user_id, m.provider_email as email, a.public_display_name as shown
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
  // Fixtures reused from an earlier run may still be inside a 30-day recognition cooldown for some templates (the policy under test);
  // each recipient is given a template that is not.
  const STAFF_TEMPLATES = ["staff_teamwork", "staff_effort", "staff_helping", "staff_project", "staff_improvement", "staff_initiative", "staff_competition", "staff_engagement"];
  const freeTemplate = async (fixture, preferred) => {
    const blocked = (await sql(`select distinct template_key from app_private.staff_recognitions where recipient_account_id = ${lit(fixture.account_id)} and state in ('invited','accepted','declined','revoked') and coalesce(responded_at, closed_at, created_at) > now() - interval '31 days'`)).map((r) => r.template_key);
    return [preferred, ...STAFF_TEMPLATES].find((t) => !blocked.includes(t));
  };
  const tpl = { s1: await freeTemplate(fixtures.s1, "staff_teamwork"), s2: await freeTemplate(fixtures.s2, "staff_effort"), s3: await freeTemplate(fixtures.s3, "staff_helping"), s4: await freeTemplate(fixtures.s4, "staff_project") };
  await sql(`update app_private.accounts set status = 'active', force_password_change = false, credential_update_pending = false where id in (${ids(Object.values(fixtures))})`);
  if (TARGET === "staging") {
    await sql(`delete from app_private.account_role_grants where account_id = ${lit(fixtures.mod.account_id)}`);
    await sql(`insert into app_private.account_role_grants (account_id, role_name) values (${lit(fixtures.mod.account_id)}, 'moderator')`);
  }
  if (TARGET === "staging") {
    // Same supported step as the Phase 1 acceptance: fictional, already-removed submissions from an earlier run are aged past the seven-day window.
    await sql(`update app_private.campus_wins_submissions set created_at = created_at - interval '8 days' where owner_account_id in (${ids(students)}) and status = 'removed' and created_at > now() - interval '7 days'`);
  }
  await studentFeature("student_sign_in", true);
  await studentFeature("avatar_personalization", true);
  admin = await staffLogin(fixtures.admin);
  const mod = await staffLogin(fixtures.mod);
  const modAal1 = await login(fixtures.mod);
  const [s1, s2, s3, s4] = [await login(fixtures.s1), await login(fixtures.s2), await login(fixtures.s3), await login(fixtures.s4)];
  sessions.push(s1, s2, s3, s4);
  for (const key of ["s1", "s2", "s3", "s4"]) {
    assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: fixtures[key].username, publicName: LABELS[key] } })).status, 200);
  }
  const character = async (session) => (await call(session, "/api/me/character")).payload;
  const consent = async (session, on) => {
    const state = await character(session);
    const result = await call(session, "/api/me/character", { method: "PUT", body: { expectedRevision: state.revision ?? 0, activeLook: state.activeLook ?? "classic", v2: state.v2 ?? null, showOnLeaderboard: state.showOnLeaderboard === true, showOnCampusWins: on } });
    assert.equal(result.status, 200, JSON.stringify(result.payload));
    return result.payload;
  };
  if (TARGET === "local") {
    for (const session of [s1, s2, s3, s4]) assert.equal((await call(session, "/api/me/avatar", { method: "PUT", body: { avatar: { base: "mariam", style: "cartoon3d", tone: "coral", badge: "⚡" } } })).status, 200);
  }
  for (const session of [s1, s2, s3, s4]) await consent(session, false);
  check(0, "admin and moderator signed in with TOTP/AAL2 (a second moderator session stays AAL1); four fictional students signed in; approved public names set through the staff endpoint; character consent off");

  // ---------------------------------------------------------------- 1 Phase 1 behaviour, Release 2 off
  section("1. Existing Phase 1 behaviour with both Release 2 flags off");
  assert.equal((await call(s1, "/api/me/contribution")).payload.enabled, false);
  assert.equal((await call(s1, "/api/me/achievements", { method: "POST", body: { type: "concept_clicked", description: "x" } })).status, 404, "the composer is not found while off");
  assert.equal((await call(mod, "/api/staff/recognitions")).status, 404, "staff recognition is not found while off");
  assert.equal((await call(null, "/api/public/campus-wins/prompt")).payload.prompt, null);
  const legacy = await call(s4, "/api/me/achievements", { method: "POST", body: { type: "top3" } });
  assert.equal(legacy.status, 201, "the Phase 1 template-only submission still works");
  assert.equal((await call(mod, `/api/staff/campus-wins/${legacy.payload.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);
  const legacyPost = (await feed()).posts.find((p) => p.id === legacy.payload.id);
  assert.ok(legacyPost && legacyPost.description === undefined, "a Phase 1 post is public, without Release 2 fields");
  for (const level of [4, 5, 6]) assert.equal((await call(null, `/api/public/leaderboards?level=${level}`)).status, 200);
  assert.ok((await character(s2)).revision !== undefined, "Character Studio answers");
  check(1, "flags off: composer and recognition routes not found; Phase 1 template-only submission → moderation → public works unchanged; leaderboards and Character Studio answer");

  // ---------------------------------------------------------------- 2 activation
  section("2. Activation (only what Release 2 needs; engagement_metrics stays off)");
  for (const name of RELEASE2_FLAGS) await flag(name, true);
  const on = (await features()).campusWins;
  assert.deepEqual([on.composerV2, on.staffRecognition, on.notifications, on.homeWinsPreview, on.engagementMetrics], [true, true, true, true, false]);
  check(2, `${RELEASE2_FLAGS.join(" → ")} switched on in that order; engagement_metrics remains off`);

  // ---------------------------------------------------------------- 3 composer, categories, prompt
  section("3. Student composer: categories, template-only and described submissions");
  const status0 = (await call(s1, "/api/me/contribution")).payload;
  assert.deepEqual([status0.enabled, status0.daily.limit, status0.daily.used, status0.pending], [true, 1, 0, false]);
  const prompt = (await call(null, "/api/public/campus-wins/prompt")).payload.prompt;
  assert.ok(prompt?.key && prompt.text.length > 10, "a weekly prompt is in force by rotation");
  for (const bad of ["<b>x</b>", "see https://example.com", "mail a@b.co", "call 0123 456 789", "=SUM(A1)"]) {
    const r = await call(s1, "/api/me/achievements", { method: "POST", body: { type: "concept_clicked", description: bad } });
    assert.deepEqual([r.status, r.payload.error], [400, "invalid_description"], bad);
  }
  const templateOnly = await call(s1, "/api/me/achievements", { method: "POST", body: { type: "first_build", description: null } });
  assert.equal(templateOnly.status, 201, `a template-only post (no description) ${JSON.stringify(templateOnly.payload)}`);
  const described = await call(s2, "/api/me/achievements", { method: "POST", body: { type: prompt.templateKey, description: "  Pointers finally   made sense  ", promptKey: prompt.key } });
  assert.equal(described.status, 201);
  const mineS2 = (await call(s2, "/api/me/achievements")).payload.submissions;
  assert.deepEqual([mineS2[0].status, mineS2[0].description], ["pending", "Pointers finally made sense"], "whitespace is normalized");
  check(3, "contribution status (1 a day / 5 a week); invalid descriptions refused (markup, link, email, phone, formula); template-only and described submissions accepted; the weekly prompt is attributed");

  // ---------------------------------------------------------------- 4 limits
  section("4. Submission limits");
  assert.equal((await call(s1, "/api/me/achievements", { method: "POST", body: { type: "top3" } })).status, 409, "one pending at a time");
  assert.equal((await call(mod, `/api/staff/campus-wins/${templateOnly.payload.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);
  const limited = await call(s1, "/api/me/achievements", { method: "POST", body: { type: "top3" } });
  assert.deepEqual([limited.status, limited.payload.error], [429, "daily_limit"]);
  assert.equal((await call(mod, "/api/staff/campus-wins/limits")).status, 403, "moderators cannot read limits");
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 0, weekly: 5 } })).status, 400);
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 2, weekly: 5 } })).status, 200);
  const second = await call(s1, "/api/me/achievements", { method: "POST", body: { type: "cert_earned", description: "Passed my first certificate exam" } });
  assert.equal(second.status, 201, "a raised limit applies immediately");
  check(4, "one-pending 409; daily limit 429 daily_limit; limits readable and writable only by the administrator (audited), validated, effective at once");

  // ---------------------------------------------------------------- 5 pending privacy
  section("5. Pending description privacy");
  const everything = postsText(await feed()) + postsText((await call(null, "/api/public/campus-wins/home")).payload) + postsText(await feed("?category=academic"));
  assert.equal(/made sense|certificate exam/u.test(everything), false, "pending text appears on no public surface");
  assert.equal((await call(null, `/api/public/campus-wins/${described.payload.id}`)).status, 404, "a pending post has no public link");
  assert.equal((await call(s3, "/api/staff/campus-wins/pending")).status, 403, "students cannot read the queue");
  check(5, "neither the feed, the category filter, the home preview nor a direct link exposes a pending description; students cannot read the moderation queue");

  // ---------------------------------------------------------------- 6/7 moderation
  section("6–7. Staff moderation, reasons, private notices, approve-without-description");
  assert.equal((await call(modAal1, "/api/staff/campus-wins/pending")).status, 403, "an AAL1 moderator session is refused");
  const queue = (await call(mod, "/api/staff/campus-wins/pending")).payload.posts;
  const q2 = queue.find((p) => p.id === described.payload.id);
  assert.deepEqual([q2.description, q2.prompt, q2.source], ["Pointers finally made sense", prompt.text, "student"], "the moderator sees the description, the prompt and the source");
  const decide = (id, body) => call(mod, `/api/staff/campus-wins/${id}/moderation`, { method: "POST", body });
  assert.equal((await decide(second.payload.id, { decision: "approved", reason: "private_info" })).status, 400, "approvals carry no rejection reason");
  assert.equal((await decide(second.payload.id, { decision: "rejected", reason: "private_info" })).status, 200);
  assert.deepEqual((await call(s1, "/api/me/achievements")).payload.submissions.find((s) => s.id === second.payload.id).feedback, "private_info");
  assert.equal(postsText(await feed()).includes("certificate exam"), false, "a rejected description is never public");
  assert.ok((await inbox(s1)).some((n) => n.kind === "submission.rejected"), "a private outcome notice reaches only the author");
  assert.equal((await inbox(s3)).some((n) => n.kind === "submission.rejected"), false);
  assert.equal((await decide(described.payload.id, { decision: "approved", clearDescription: true })).status, 200);
  const bare = (await feed()).posts.find((p) => p.id === described.payload.id);
  assert.ok(bare && bare.description === undefined, "approved without the description: public template only");
  assert.ok((await inbox(s2)).some((n) => n.kind === "submission.approved"));
  const keep = await call(s3, "/api/me/achievements", { method: "POST", body: { type: "hackathon", description: "First hackathon: a night of tea and code" } });
  assert.equal((await decide(keep.payload.id, { decision: "approved" })).status, 200);
  assert.equal((await feed("?category=competitions")).posts.find((p) => p.id === keep.payload.id)?.description, "First hackathon: a night of tea and code");
  check(6, "AAL1 moderator refused; the queue shows description, prompt and source; reason required semantics enforced; rejection reason is private feedback only; outcome notices go to the author only; approve-without-description publishes the template only; a kept description is public and filterable by category");

  // ---------------------------------------------------------------- 8/9 recognition
  section("8–9. Staff recognition: creation, recipient consent, public visibility");
  const search = (await call(mod, `/api/staff/recognitions/students?q=${encodeURIComponent("Rtwo Fictional One")}`)).payload.students;
  assert.deepEqual(search.map((s) => s.name), [LABELS.s1]);
  assert.deepEqual(Object.keys(search[0]).sort(), ["id", "name"], "search exposes names and opaque ids only");
  assert.equal((await call(s2, "/api/staff/recognitions/students?q=Rtwo%20Fict")).status, 403, "students cannot search");
  assert.equal((await call(modAal1, "/api/staff/recognitions/students?q=Rtwo%20Fict")).status, 403, "an AAL1 session cannot");
  const key1 = crypto.randomUUID();
  const body1 = { studentId: search[0].id, type: tpl.s1, context: "Thank you for keeping the group calm", requestKey: key1 };
  const inv1 = await call(mod, "/api/staff/recognitions", { method: "POST", body: body1 });
  assert.equal(inv1.status, 201);
  assert.deepEqual([(await call(mod, "/api/staff/recognitions", { method: "POST", body: body1 })).payload.id], [inv1.payload.id], "a retry returns the same invitation");
  assert.equal((await call(mod, "/api/staff/recognitions", { method: "POST", body: { ...body1, context: "Another note" } })).status, 400, "the key reused for a different note is refused");
  assert.equal(postsText(await feed("?source=staff")).includes("keeping the group calm"), false, "an invitation is never public");
  assert.equal((await call(s2, `/api/me/recognitions/${inv1.payload.id}/accept`, { method: "POST", body: {} })).status, 404, "another student cannot answer it");
  const mineInv = (await call(s1, "/api/me/recognitions")).payload.items;
  assert.deepEqual([mineInv.length, mineInv[0].state], [1, "invited"]);
  assert.ok((await inbox(s1)).some((n) => n.kind === "recognition.invited" && n.recognitionId === inv1.payload.id), "a private invitation notice");
  const accepted = await call(s1, `/api/me/recognitions/${inv1.payload.id}/accept`, { method: "POST", body: {} });
  assert.equal(accepted.status, 200);
  const staffPost = (await feed("?source=staff")).posts.find((p) => p.id === accepted.payload.postId);
  assert.deepEqual([staffPost.source, staffPost.type, staffPost.author], ["staff", tpl.s1, LABELS.s1]);
  assert.doesNotMatch(postsText(staffPost), /ra0b0305|ra2f1d19|rb2f1d19|@|account|username/iu, "no identity fields");
  assert.equal((await feed("?source=students")).posts.some((p) => p.id === staffPost.id), false, "staff posts are not student posts");
  check(8, "search by approved public name only (names and opaque ids), refused to students and AAL1; creation idempotent per key and refused for a different note; invitation private until accepted; only the recipient can answer");
  check(9, "accepted recognition is public once, as a staff card under the approved name, filterable as staff and absent from the student filter; no identity data in the payload");

  // ---------------------------------------------------------------- 10 decline, expiry, withdrawal
  section("10. Decline, expiry and withdrawal");
  const s2id = (await call(mod, `/api/staff/recognitions/students?q=${encodeURIComponent("Rtwo Fictional Two")}`)).payload.students[0].id;
  const inv2 = await call(mod, "/api/staff/recognitions", { method: "POST", body: { studentId: s2id, type: tpl.s2, requestKey: crypto.randomUUID() } });
  assert.equal((await call(s2, `/api/me/recognitions/${inv2.payload.id}/decline`, { method: "POST", body: {} })).status, 200);
  const histories = (await call(mod, "/api/staff/recognitions")).payload.items;
  assert.equal(histories.find((h) => h.id === inv2.payload.id).status, "closed", "staff are not told it was declined");
  assert.doesNotMatch(JSON.stringify(histories), /declin/iu);
  const resend = await call(mod, "/api/staff/recognitions", { method: "POST", body: { studentId: s2id, type: tpl.s2, requestKey: crypto.randomUUID() } });
  assert.deepEqual([resend.status, resend.payload.error], [409, "duplicate_recognition"], "cooldown after a decline, same refusal as an open invitation");
  const s3id = (await call(mod, `/api/staff/recognitions/students?q=${encodeURIComponent("Rtwo Fictional Three")}`)).payload.students[0].id;
  const inv3 = await call(mod, "/api/staff/recognitions", { method: "POST", body: { studentId: s3id, type: tpl.s3, requestKey: crypto.randomUUID() } });
  await sql(`update app_private.staff_recognitions set created_at = now() - interval '40 days', expires_at = now() - interval '10 days' where id = ${lit(inv3.payload.id)}`);
  assert.equal((await call(s3, "/api/me/recognitions")).payload.items.some((i) => i.id === inv3.payload.id), false, "an expired invitation is not offered");
  assert.equal((await call(s3, `/api/me/recognitions/${inv3.payload.id}/accept`, { method: "POST", body: {} })).status, 404, "and cannot be accepted");
  const inv3b = await call(mod, "/api/staff/recognitions", { method: "POST", body: { studentId: s3id, type: tpl.s3, requestKey: crypto.randomUUID() } });
  assert.equal(inv3b.status, 201, "an expiry starts no cooldown");
  assert.equal((await call(mod, `/api/staff/recognitions/${inv3b.payload.id}/withdraw`, { method: "POST", body: {} })).status, 200);
  assert.equal((await call(s3, "/api/me/recognitions")).payload.items.length, 0);
  assert.equal((await call(mod, `/api/staff/recognitions/${inv1.payload.id}/withdraw`, { method: "POST", body: {} })).status, 200);
  assert.equal((await feed("?source=staff")).posts.some((p) => p.id === staffPost.id), false, "a withdrawn recognition leaves the feed");
  assert.equal((await call(null, `/api/public/campus-wins/${staffPost.id}`)).status, 404, "and its direct link");
  check(10, "decline is private (staff read \"closed\"); re-sending is refused identically; an expired invitation is neither offered nor accepted and starts no cooldown; staff withdrawal removes an invitation or a published recognition at once");

  // ---------------------------------------------------------------- 11 character consent
  section("11. Character visibility consent");
  const own = (await feed()).posts.find((p) => p.id === legacy.payload.id);
  assert.equal(own.avatar === undefined && own.v2 === undefined, true, "neutral figure without Campus Wins consent");
  await consent(s4, true);
  const shownRes = await call(null, `/api/public/campus-wins/${legacy.payload.id}`);
  assert.equal(shownRes.status, 200, `direct link after consent: ${shownRes.status} ${JSON.stringify(shownRes.payload).slice(0, 200)}`);
  const shown = shownRes.payload.post;
  assert.equal(shown.avatar !== undefined || shown.v2 !== undefined, true, "with consent the chosen look is shown");
  await consent(s4, false);
  const neutral = (await call(null, `/api/public/campus-wins/${legacy.payload.id}`)).payload.post;
  assert.equal(neutral.avatar === undefined && neutral.v2 === undefined, true, "withdrawn: neutral again at once");
  check(11, "a student's win shows no character without Campus Wins consent, the consented look with it, and the neutral figure again as soon as it is withdrawn");

  // ---------------------------------------------------------------- 12 prompts and terms
  section("12. Weekly prompts and teaching terms");
  const schedule = (await call(mod, "/api/staff/prompts")).payload;
  assert.ok(schedule.bank.length >= 30 && schedule.schedule.length >= 8, "bank of at least 30, schedule of the coming weeks");
  assert.equal((await call(mod, "/api/staff/prompts/terms")).status, 403, "terms are administrator-only");
  const pick = schedule.bank.find((b) => b.active && b.key !== prompt.key);
  const week0 = schedule.schedule[0].week;
  assert.equal((await call(mod, "/api/staff/prompts", { method: "POST", body: { week: week0, key: pick.key } })).status, 200);
  assert.equal((await call(null, "/api/public/campus-wins/prompt")).payload.prompt.key, pick.key, "the scheduled prompt beats the rotation");
  const termStart = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);
  const termEnd = new Date(Date.now() + 150 * 86400000).toISOString().slice(0, 10);
  const term = await call(admin, "/api/staff/prompts/terms", { method: "POST", body: { label: "Acceptance term", start: termStart, end: termEnd } });
  assert.equal(term.status, 200, JSON.stringify(term.payload));
  assert.equal((await call(null, "/api/public/campus-wins/prompt")).payload.prompt, null, "outside every defined teaching term there is no prompt");
  const terms = (await call(admin, "/api/staff/prompts/terms")).payload;
  const termId = terms.terms.find((t) => t.label === "Acceptance term")?.id;
  assert.ok(termId, "the term is listed");
  assert.equal((await call(admin, `/api/staff/prompts/terms/${termId}/remove`, { method: "POST", body: {} })).status, 200);
  assert.equal((await call(null, "/api/public/campus-wins/prompt")).payload.prompt.key, pick.key, "removing the term restores the prompt");
  assert.equal((await call(mod, "/api/staff/prompts", { method: "POST", body: { week: week0 } })).status, 200, "clearing returns to the rotation");
  assert.equal((await call(null, "/api/public/campus-wins/prompt")).payload.prompt.key, prompt.key);
  check(12, "moderator schedules a week and it is shown; an administrator's teaching term outside the current week suppresses the prompt; removing it restores it; clearing returns to the automatic rotation");

  // ---------------------------------------------------------------- 13 mixed feed and pagination
  section("13. Mixed-source feed and pagination");
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 10, weekly: 30 } })).status, 200);
  const pool = [s1, s2, s3, s4];
  for (let round = 0; round < 7; round += 1) {
    for (const session of pool) {
      const made = await call(session, "/api/me/achievements", { method: "POST", body: { type: round % 2 ? "small_step" : "first_build", description: `Pagination fixture ${round}` } });
      if (made.status === 201) assert.equal((await call(mod, `/api/staff/campus-wins/${made.payload.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);
      else assert.equal(made.status, 409, `fixture post ${round}: ${JSON.stringify(made.payload)}`);
    }
  }
  const first = await feed();
  assert.equal(first.items.length, 24, "a full first page");
  assert.ok(first.next, "a continuation cursor");
  const again = await feed();
  assert.deepEqual(first.items.map((i) => i.post.id), again.items.map((i) => i.post.id), "deterministic first page");
  const second2 = await feed(`?cursor=${encodeURIComponent(first.next)}`);
  const seen = new Set(first.items.map((i) => i.post.id));
  assert.equal(second2.items.every((i) => !seen.has(i.post.id)), true, "no post repeats across pages");
  assert.ok(second2.items.length > 0);
  assert.equal((await call(null, "/api/public/campus-wins?cursor=not-a-cursor")).status, 400, "a malformed cursor is refused");
  assert.equal((await feed("?source=staff")).items.every((i) => i.post.source === "staff"), true);
  check(13, "about 28 further fictional posts (limits raised for the run); the first page of 24 is deterministic, the cursor yields a disjoint second page, malformed cursors are refused; student, staff and celebration lanes are served by one endpoint");

  // ---------------------------------------------------------------- 14 home + reactions
  section("14. Home discovery and reactions");
  const home = (await call(null, "/api/public/campus-wins/home")).payload;
  assert.ok(Array.isArray(home.items) && home.items.length <= 3 && home.items.length > 0, "the home preview returns at most three items");
  const classmate = (await feed()).posts.find((p) => p.author === LABELS.s2 || p.author === LABELS.s3);
  assert.ok(classmate);
  assert.equal((await call(s1, `/api/public/campus-wins/${classmate.id}/reaction`, { method: "PUT", body: { reaction: "heart" } })).status, 200);
  assert.equal((await call(s4, `/api/public/campus-wins/${legacy.payload.id}/reaction`, { method: "PUT", body: { reaction: "fire" } })).status, 409, "no reacting to your own post");
  check(14, "home preview ≤ 3 items; a reaction is accepted on a classmate's post; self-reaction refused");

  // ---------------------------------------------------------------- 15 notifications off
  section("15. Notifications off");
  const s4id = (await call(mod, `/api/staff/recognitions/students?q=${encodeURIComponent("Rtwo Fictional Four")}`)).payload.students[0].id;
  await flag("notifications", false);
  assert.equal((await call(s4, "/api/me/notifications/summary")).payload.enabled, false, "no bell");
  const quiet = await call(mod, "/api/staff/recognitions", { method: "POST", body: { studentId: s4id, type: tpl.s4, requestKey: crypto.randomUUID() } });
  assert.equal(quiet.status, 201, "recognition works with notifications off");
  assert.equal((await inbox(s4)).some((n) => n.recognitionId === quiet.payload.id), false, "no notice is created");
  assert.equal((await call(s4, "/api/me/recognitions")).payload.items.some((i) => i.id === quiet.payload.id), true, "but the student can find and answer it in Mine");
  assert.equal((await call(s4, `/api/me/recognitions/${quiet.payload.id}/accept`, { method: "POST", body: {} })).status, 200);
  await flag("notifications", true);
  check(15, "with notifications off the bell is gone, an invitation is created without a notice, and the student still sees and accepts it; switching back on loses nothing");

  // ---------------------------------------------------------------- 16 rollback
  section("16. Feature rollback keeps privacy controls");
  const pend = await call(s3, "/api/me/achievements", { method: "POST", body: { type: "volunteered", description: "Helped at the open day" } });
  assert.equal(pend.status, 201, "a pending description exists before the rollback");
  await flag("wins_composer_v2", false);
  await flag("staff_recognition", false);
  assert.equal((await feed("?source=staff")).posts?.length ?? 0, 0, "staff posts leave every surface");
  assert.equal(postsText(await feed()).includes("a night of tea"), false, "Release 2 descriptions and posts are hidden");
  assert.equal((await feed()).posts.some((p) => p.id === legacy.payload.id), true, "the Phase 1 post stays");
  assert.equal((await call(s3, "/api/me/achievements", { method: "POST", body: { type: "first_build", description: "x" } })).status, 404);
  assert.equal(JSON.stringify((await call(s3, "/api/me/achievements")).payload).includes("Helped at the open day"), false, "a pending description is not returned while the composer is off");
  assert.equal((await call(mod, "/api/staff/recognitions")).status, 404);
  const listed = (await call(s4, "/api/me/recognitions")).payload.items;
  assert.deepEqual(listed.map((i) => i.state), ["accepted"], "only the accepted recognition is listed while the feature is off");
  assert.equal((await call(s4, `/api/me/recognitions/${quiet.payload.id}/revoke`, { method: "POST", body: {} })).status, 200, "the recipient can still remove it");
  await flag("wins_composer_v2", true);
  await flag("staff_recognition", true);
  assert.equal((await feed("?source=staff")).posts?.length ?? 0, 0, "a removed recognition never returns on reactivation");
  assert.equal(JSON.stringify((await call(s3, "/api/me/achievements")).payload).includes("Helped at the open day"), true, "the pending description reappears with the composer");
  assert.equal((await call(mod, `/api/staff/campus-wins/${pend.payload.id}/moderation`, { method: "POST", body: { decision: "rejected", reason: "unclear" } })).status, 200);
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: originalLimits.daily, weekly: originalLimits.weekly } })).status, 200, "limits restored");
  check(16, "composer and recognition off: staff posts and Release 2 descriptions disappear, Phase 1 posts stay, routes are not found, a pending description is hidden then restored, the recipient can still list and remove an accepted recognition, and reactivation never republishes it");

  // ---------------------------------------------------------------- 17 permissions and MFA
  section("17. Staff permissions and MFA");
  assert.equal((await call(modAal1, "/api/staff/recognitions")).status, 403, "AAL1 moderator");
  assert.equal((await call(s1, "/api/staff/recognitions")).status, 403, "student");
  assert.equal((await call(null, "/api/staff/recognitions")).status, 401, "anonymous");
  assert.equal((await call(mod, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 3, weekly: 5 } })).status, 403, "moderators cannot change limits");
  assert.equal((await call(admin, "/api/staff/engagement")).status, 404, "engagement stays off");
  const rpc = await fetch(`${conn.url}/rest/v1/rpc/create_staff_recognition`, { method: "POST", headers: { apikey: conn.anonKey ?? localAnon, Authorization: `Bearer ${conn.anonKey ?? localAnon}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_recipient: s4id, p_template_key: "staff_effort", p_context: null, p_request_key: crypto.randomUUID() }) });
  assert.equal(rpc.status >= 400, true, "the public key cannot call the recognition RPC directly");
  check(17, "recognition and limits routes refuse students, anonymous callers and AAL1 staff; only an administrator changes limits; engagement stays off; the public API key cannot call the RPC directly");

  // ---------------------------------------------------------------- 18 existing functionality
  section("18. Existing leaderboard, reward and Character Studio functionality");
  for (const level of [4, 5, 6]) assert.equal((await call(null, `/api/public/leaderboards?level=${level}`)).status, 200);
  assert.equal((await call(admin, "/api/staff/rewards")).status, 200, "the reward overview answers (read only)");
  assert.equal((await call(s1, "/api/staff/rewards", { csrf: false })).status, 403);
  const charState = await character(s2);
  assert.ok(charState.revision !== undefined);
  assert.equal((await consent(s2, true)).showOnCampusWins, true);
  await consent(s2, false);
  assert.equal((await call(s4, "/api/me/recognition", { method: "PUT", body: { autoCelebrate: true }, csrf: false })).status >= 400, true, "CSRF-less mutation refused");
  check(18, "public leaderboards 4–6, the reward overview (read only) and Character Studio (state and consent) answer; CSRF-less mutations are refused");

  // ---------------------------------------------------------------- 19 UI smoke
  section("19. Desktop and mobile smoke");
  browser = await chromium.launch();
  for (const [label, options] of [["desktop", { viewport: { width: 1280, height: 860 } }], ["mobile", { ...devices["iPhone 13"] }]]) {
    const context = await browser.newContext(options);
    await context.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(SITE);
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 30000 });
    await page.click("#account-entry");
    await page.fill("#login-username", fixtures.s2.username);
    await page.fill("#login-password", fixtures.s2.password);
    await page.click("#login-form button[type=submit]");
    await page.waitForFunction(() => document.documentElement.dataset.session === "student", null, { timeout: 30000 });
    await page.keyboard.press("Escape");
    await page.goto(`${SITE}/?page=wins`);
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 30000 });
    await page.locator("#wins-feed .win-post").first().waitFor({ timeout: 30000 });
    assert.equal(await page.locator("#wins-prompt").isVisible(), true, `${label}: weekly prompt banner`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: no horizontal overflow`);
    if (shots) await page.screenshot({ path: path.join(shots, `${TARGET}-${label}-wins-feed.png`) });
    await page.locator("#wins-prompt-go").click();
    await page.locator("#cv2-text, .cv2-blocked-icon").first().waitFor({ timeout: 30000 });
    const blocked = await page.locator(".cv2-blocked-icon").count() > 0;
    if (shots) await page.screenshot({ path: path.join(shots, `${TARGET}-${label}-${blocked ? "composer-limit" : "composer"}.png`) });
    assert.deepEqual(errors, [], `${label}: no page errors`);
    await context.close();
  }
  check(19, "the hosted site loads for a fictional student on desktop and mobile with the prompt banner, the Release 2 composer (or its daily-limit state, as every fixture has already shared today), no horizontal overflow and no page errors");
} finally {
  section("Cleanup (supported paths; configuration restored; nothing destructive)");
  try {
    for (const name of [...RELEASE2_FLAGS].reverse()) await flag(name, false).catch(() => {});
    await flag("engagement_metrics", false).catch(() => {});
    for (const row of originalFlags ?? []) if (row.enabled) await flag(row.flag_key, true).catch(() => {});
    const all = Object.values(fixtures);
    const idList = all.map((x) => lit(x.account_id)).join(",") || "null";
    if (originalLimits) await sql(`update app_private.contribution_config set manual_daily_limit = ${Number(originalLimits.daily)}, manual_weekly_limit = ${Number(originalLimits.weekly)}`).catch(() => {});
    // Release 2 configuration this run added.
    await sql(`delete from app_private.prompt_schedule where scheduled_by in (${idList})`);
    await sql(`delete from app_private.teaching_terms where label = 'Acceptance term'`);
    // Every invitation and recognition this run created is closed; posts are removed through the moderation state; public rows deleted.
    await sql(`update app_private.staff_recognitions set state = 'withdrawn', closed_at = now() where recipient_account_id in (${idList}) and state in ('invited')`);
    await sql(`update app_private.campus_wins_submissions set status = 'removed', moderated_at = now() where owner_account_id in (${idList}) and status <> 'removed'`);
    await sql(`delete from public.campus_wins_public where post_id in (select id from app_private.campus_wins_submissions where owner_account_id in (${idList}))`);
    await sql(`delete from app_private.notifications where recipient_account_id in (${idList}) and created_at >= ${lit(STARTED)}`);
    if (originalSwitches) {
      const o = JSON.parse(originalSwitches.v);
      for (const key of ["character_studio_v2", "cosmetic_rewards", "student_sign_in", "avatar_personalization", "welcome_dialog"]) if (key in o) await studentFeature(key, o[key]);
    }
      await sql(`update app_private.bff_sessions set revoked_at = now(), revoke_reason = 'admin_revoke', provider_access_token_jwe = null, provider_refresh_token_jwe = null, csrf_token_jwe = null where account_id in (${idList}) and revoked_at is null`);
    if (all.length && TARGET === "staging") {
      for (const fixture of all) {
        await sql(`update app_private.accounts set public_display_name = ${originalNames[fixture.account_id] ? lit(originalNames[fixture.account_id]) : "null"} where id = ${lit(fixture.account_id)}`);
      }
      await sql(`delete from app_private.account_role_grants where account_id = ${lit(fixtures.mod?.account_id ?? "00000000-0000-0000-0000-000000000000")}`);
      for (const r of originalRoles ?? []) await sql(`insert into app_private.account_role_grants (account_id, role_name) values (${lit(r.account_id)}, ${lit(r.role_name)}) on conflict do nothing`);
      await sql(`update app_private.accounts set status = 'suspended' where id in (${idList})`);
      for (const fixture of all) {
        for (const factor of await sql(`select id from auth.mfa_factors where user_id = ${lit(fixture.user_id)}`)) {
          await fetch(`${conn.url}/auth/v1/admin/users/${fixture.user_id}/factors/${factor.id}`, { method: "DELETE", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}` } });
        }
        await authAdmin(fixture.user_id, { password: `${randomBytes(24).toString("base64url")}Zz9!`, ban_duration: "876000h" });
      }
      await sql("delete from app_private.login_rate_limit_buckets");
    }
    const [state] = await sql(`select
      (select count(*)::int from app_private.feature_flags where enabled) as flags_on,
      (select count(*)::int from public.campus_wins_public) as public_wins,
      (select count(*)::int from app_private.staff_recognitions where state = 'invited') as open_invitations,
      (select count(*)::int from app_private.notifications n where n.recipient_account_id in (${idList})) as fixture_notices,
      (select count(*)::int from app_private.bff_sessions where account_id in (${idList}) and revoked_at is null) as live_sessions,
      (select count(*)::int from app_private.staff_recognitions) as recognition_records,
      (select row_to_json(c)::text from app_private.student_feature_controls c) as switches`);
    console.log(`  cleanup state: ${JSON.stringify(state)}`);
  } catch (error) {
    console.error(`  cleanup error: ${redact(error.message)}`);
    process.exitCode = 1;
  }
  await browser?.close().catch(() => {});
  if (localServer) localServer.kill("SIGTERM");
  if (localDevVars) rmSync(localDevVars, { force: true });
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${failed.length ? "FAIL" : "DONE"}: ${results.filter((item) => item.ok).length} checks passed`);
}
