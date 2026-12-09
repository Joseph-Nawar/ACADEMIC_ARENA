#!/usr/bin/env node
// Release B + Character Studio V1 hosted staging acceptance (fictional fixtures only). Refuses any
// project except staging. Real hosted Pages + Functions + Supabase; nothing
// is mocked. Reuses suspended fictional fixtures, re-suspends and bans them
// afterwards, deletes their MFA factors and revokes their app sessions.
//
//   node scripts/b3-staging-acceptance.mjs           (hosted: needs the owner's approval)
//   node scripts/b3-staging-acceptance.mjs --plan    (local only: builds and checks the fixture looks, contacts nothing)
//
// Character Studio V1 (2026-12-07): the fixture looks are built from the shipped hybrid manifest (complete approved
// illustrations), and every one is checked locally (catalogue-valid, resolves EXACTLY to an approved look, colour patches
// drawn) before anything hosted is touched. The studio is driven the V1 way: choose a character, then a complete look.
// See docs/operations/character-studio-v1-staging.md for the checklist this script automates.
//
// Passwords are random, held in memory only, never printed or written.
// Screenshots: test-results/b3-staging/. Results: printed, one line per check.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as OTPAuth from "otpauth";
import { chromium, devices, webkit } from "playwright";

// ---- V1 fixture looks, from the shipped manifest (no hosted access needed)
await import("../assets/avatar-v2/catalog.js");
await import("../assets/avatar-v2/render.js");
await import("../assets/avatar-v2/illustrated-manifest.js");
await import("../assets/avatar-v2/hybrid-manifest.js");
await import("../assets/avatar-v2/hybrid.js");
const C = globalThis.AcademicArenaAvatarCatalog;
const H = globalThis.AcademicArenaHybrid;
const BASES = Object.keys(globalThis.AcademicArenaIllustratedManifest.bases);
const lookOf = (character, id) => H.looks(character).find((entry) => entry.id === id);
// `owns`: the collections the fixture will own when it saves this look (the server checks the same thing).
const fixtureLook = (character, id, extra = {}, owns = []) => {
  const config = { ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...H.patch(character, id), ...extra };
  const ownedItems = new Set(owns.flatMap((collection) => C.itemsInCollection(collection)));
  assert.deepEqual(C.validateConfig(config, { ownedItems }).errors ?? [], [], `${character}/${id} validates when owning [${owns}]`);
  assert.deepEqual(C.compatibilityErrors?.(config) ?? [], [], `${character}/${id} compatible`);
  const resolved = H.resolve(config);
  assert.ok(resolved?.exact && resolved.look.id === id, `${character}/${id} resolves exactly to its approved look`);
  return config;
};
const firstPatch = (character, id, field) => Object.keys(lookOf(character, id).materials[field].patches)[0];
const LOOKS = {
  alphaCharacter: "leo",
  alphaStart: lookOf("leo", "denim").label, // chosen in the hosted UI
  alphaStartConfig: fixtureLook("leo", "denim"), // the same look, checked locally: valid with no reward owned
  alphaChampion: lookOf("leo", "reward-coat").label, // Champion: cape (+ Podium medal)
  champion: fixtureLook("leo", "reward-coat", {}, ["elite", "podium", "champion"]),
  later: fixtureLook("leo", "hoodie"),
  later2: fixtureLook("leo", "sweater"),
  bravo: fixtureLook("habiba2", "native", { topColor: firstPatch("habiba2", "native", "topColor"), headwearColor: firstPatch("habiba2", "native", "headwearColor") }),
  charlieElite: fixtureLook("mariam", "reward-varsity", { backdrop: "spotlight" }, ["elite"]),
};
// Colour patches really are drawn for the bravo look (garment and headscarf, independently).
const bravoLayers = H.layers(LOOKS.bravo);
assert.ok(bravoLayers.length >= 3, `bravo look draws the look plus two colour patches: ${bravoLayers.join(" ")}`);
const CHAMPION_ART = H.draw(LOOKS.champion, "full").files[0];
assert.match(CHAMPION_ART, /leo\/looks\/reward-coat/u);
assert.deepEqual([LOOKS.champion.back, LOOKS.champion.neck], ["cape", "medal"]);
if (process.argv.includes("--plan")) {
  console.log(JSON.stringify({ alpha: { character: LOOKS.alphaCharacter, uiLook: LOOKS.alphaStart, champion: LOOKS.alphaChampion, championArt: CHAMPION_ART },
    bravo: { character: "habiba2", topColor: LOOKS.bravo.topColor, headwearColor: LOOKS.bravo.headwearColor, layers: bravoLayers },
    charlie: { character: "mariam", top: LOOKS.charlieElite.top, backdrop: LOOKS.charlieElite.backdrop } }, null, 2));
  console.log("PLAN OK: every fixture look is catalogue-valid and resolves exactly to an approved V1 illustration. Nothing hosted was contacted.");
  process.exit(0);
}
const { connect, PRODUCTION_REF } = await import("./student-accounts.mjs");

const REF = "cynfnxlbmthjxgivllkg";
const SITE = "https://academic-arena-staging.pages.dev";
if (REF === PRODUCTION_REF) throw new Error("never production");
const root = path.resolve(import.meta.dirname, "..");
const shots = path.join(root, "test-results", "b3-staging");
mkdirSync(shots, { recursive: true });
const FIXTURES = { admin: "ra0b0305-qa-admin", alpha: "ra0b0305-alpha", bravo: "ra0b0305-bravo", charlie: "ra0b0305-charlie" };
const results = [];
const EXPECTED_CHECKS = 22;
// Each run is its own fictional competition (a fictional academic year and week), so the run can be
// repeated: reward history is append-only, and the server rightly refuses an earlier run's period and
// flags a same-year publication with the same links as a replacement ("likely_replacement").
const RUN = Math.floor(Date.now() / 60000);
const YY = 30 + (RUN % 60);
const YEAR = `20${YY}-${YY + 1}`;
const WEEK = `Week ${100 + (RUN % 800)}`;
const PERIOD = `${YEAR}:${WEEK.toLowerCase().replace(" ", "-")}`;
const check = (step, text, ok = true) => { results.push({ step, text, ok }); console.log(`  ${ok ? "✓" : "✗"} [${step}] ${text}`); if (!ok) throw new Error(`step ${step} failed: ${text}`); };
const section = (text) => console.log(`\n▶ ${text}`);
const lit = (value) => `'${String(value).replaceAll("'", "''")}'`;

const conn = await connect(REF);
assert.equal(conn.production, false);
assert.ok(conn.anonKey, "anon key available");
const sql = (query) => conn.sql(query);
const authAdmin = (id, body) => fetch(`${conn.url}/auth/v1/admin/users/${id}`, {
  method: "PUT", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
}).then((response) => { if (!response.ok) throw new Error(`Auth Admin ${response.status}`); });
const feature = (name, on) => sql(`select app_private.operator_set_student_feature(${lit(name)}, ${on})`);

// ---- BFF client
async function call(session, route, { method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  if (session) Object.assign(headers, { Cookie: session.cookie, "X-CSRF-Token": session.csrfToken });
  if (method !== "GET") headers.Origin = SITE;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(SITE + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { status: response.status, payload, response };
}
async function login(fixture) {
  const { status, payload, response } = await call(null, "/api/auth/login", { method: "POST", body: { username: fixture.username, password: fixture.password } });
  assert.equal(status, 200, `login ${fixture.username}`);
  return { cookie: (response.headers.get("set-cookie") || "").split(";", 1)[0], csrfToken: payload.csrfToken };
}
const board = async (level) => (await call(null, `/api/public/leaderboards?level=${level}`)).payload;
const feed = async () => (await call(null, "/api/public/campus-wins?category=all")).payload.posts;

let browsers = [];
const fixtures = {};
let originalSwitches;
try {
  // ---------------------------------------------------------------- prepare fixtures
  section("Prepare: reactivate four suspended fictional fixtures with fresh in-memory passwords");
  const rows = await sql(`select m.username_normalized as username, a.id as account_id, a.provider_user_id as user_id, m.provider_email as email
    from app_private.identity_mappings m join app_private.accounts a on a.id = m.account_id
    where m.username_normalized in (${Object.values(FIXTURES).map(lit).join(",")})`);
  assert.equal(rows.length, 4);
  for (const row of rows) {
    assert.match(row.email, /@academic-arena\.test$/u, "fixtures are fictional");
    const role = Object.keys(FIXTURES).find((key) => FIXTURES[key] === row.username);
    fixtures[role] = { ...row, password: `${randomBytes(18).toString("base64url")}Aa1!` };
    await authAdmin(row.user_id, { password: fixtures[role].password, ban_duration: "none" });
  }
  await sql(`update app_private.accounts set status = 'active', force_password_change = false, credential_update_pending = false
    where id in (${rows.map((row) => lit(row.account_id)).join(",")})`);
  // Fictional fixtures only (checked above). An earlier run's grants would make this run's correction
  // (step 13) find the student still owning the Champion collection, so they are revoked the sanctioned
  // way, as granted in error by a test run, with an append-only audit event for each.
  const studentIds = rows.filter((row) => row.username !== FIXTURES.admin).map((row) => lit(row.account_id)).join(",");
  await sql(`with revoked as (
      update app_private.cosmetic_entitlements set revoked_at = now(), revoke_reason = 'granted_in_error'
      where account_id in (${studentIds}) and revoked_at is null returning account_id, period_id, collection_key)
    insert into app_private.reward_events (target_account_id, period_id, collection_key, event_kind, reason_code)
    select account_id, period_id, collection_key, 'revoked', 'staging_acceptance_reset' from revoked`);
  // An earlier run's Campus Win (already removed by its cleanup) would trip the one-per-seven-days limit
  // in step 11: move only those removed test submissions outside the window. The limit is unchanged.
  await sql(`update app_private.campus_wins_submissions set created_at = created_at - interval '8 days'
    where owner_account_id in (${studentIds}) and status = 'removed' and created_at > now() - interval '7 days'`);
  // Return any custom look an earlier run saved to the Classic baseline. Classic looks and leaderboard
  // consent are not touched.
  await sql(`update public.student_avatar_configs set active_look = 'classic', v2_config = null, v2_updated_at = null,
    show_on_campus_wins = false where account_id in (${rows.filter((row) => row.username !== FIXTURES.admin).map((row) => lit(row.account_id)).join(",")})`);
  [originalSwitches] = await sql("select student_sign_in, avatar_personalization, welcome_dialog, character_studio_v2, cosmetic_rewards from app_private.student_feature_controls");
  await feature("character_studio_v2", false);
  await feature("cosmetic_rewards", false);
  await sql("update public.published_leaderboard_snapshots set is_current = false where is_current"); // staging had none live
  check(0, "fixtures active, studio and rewards switches off, no live publication");

  const admin = await login(fixtures.admin);
  const enrollment = await call(admin, "/api/auth/mfa/enroll", { method: "POST", body: {} });
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(enrollment.payload.secret) });
  assert.equal((await call(admin, "/api/auth/mfa/verify", { method: "POST", body: { code: totp.generate() } })).status, 200);
  const alpha = await login(fixtures.alpha);
  const bravo = await login(fixtures.bravo);
  const charlie = await login(fixtures.charlie);
  const me = async (session) => (await call(session, "/api/me/character")).payload;
  check(0, "admin signed in with TOTP (AAL2); three students signed in through the hosted BFF");

  // ---------------------------------------------------------------- 1. classic intact
  section("1. Existing Classic characters are intact after the migration");
  const before = { "ra0b0305-alpha": ["zein", "cartoon3d", "lilac", "★"], "ra0b0305-bravo": ["mariam", "cartoon3d", "gold", "♥"], "ra0b0305-charlie": ["amara", "ink", "mint", "✦"] };
  for (const [role, session] of [["alpha", alpha], ["bravo", bravo], ["charlie", charlie]]) {
    const state = await me(session);
    const c = state.classic;
    assert.deepEqual([c.base, c.style, c.tone, c.badge], before[fixtures[role].username]);
    assert.deepEqual([state.activeLook, state.v2, state.showOnLeaderboard, state.showOnCampusWins], ["classic", null, true, false]);
  }
  check(1, "3/3 classic looks identical to the pre-migration snapshot; activeLook classic; leaderboard consent kept; Campus Wins consent off");

  // ---------------------------------------------------------------- 2. create V2 (UI)
  section("2. Student A chooses a character and a complete look in the hosted V1 studio (Chromium)");
  await feature("character_studio_v2", true);
  const chromiumBrowser = await chromium.launch();
  const webkitBrowser = await webkit.launch();
  browsers = [chromiumBrowser, webkitBrowser];
  const studentContext = await chromiumBrowser.newContext({ viewport: { width: 1440, height: 900 } });
  const student = await studentContext.newPage();
  const pageErrors = [];
  student.on("pageerror", (error) => pageErrors.push(error.message));
  student.on("response", (response) => { if (response.status() >= 400 && /\/assets\//u.test(response.url())) pageErrors.push(`${response.status()} ${response.url()}`); });
  const looksSection = (page) => page.locator("#v2-options .v2-section").filter({ has: page.locator("h3", { hasText: /^Complete looks$/u }) });
  const lookButton = (page, label) => looksSection(page).getByRole("button", { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`, "u") });
  const chooseCharacter = async (page, character) => {
    await page.click("#v2-cat-character");
    const names = await page.locator("#v2-options button").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") || ""));
    assert.ok(!names.some((name) => /build your own|code-built/iu.test(name)), "procedural (code-built) artwork is not offered");
    await page.locator("#v2-options button").nth(BASES.indexOf(character)).click();
  };
  const ready = async (page) => {
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 20000 });
    if (await page.locator("#welcome-backdrop").isVisible()) await page.click("#welcome-close");
  };
  // Before a screenshot: every character image on the page (HTML <img> and
  // SVG <image>) must actually decode, so the evidence shows the drawn art
  // rather than a frame captured mid-load. A file that fails is a failure.
  const artDrawn = async (page, label) => {
    const broken = await page.evaluate(async () => {
      const hrefs = new Set();
      for (const node of document.querySelectorAll("main img, main image")) {
        const href = node.getAttribute("src") || node.getAttribute("href");
        if (href && !href.startsWith("data:")) hrefs.add(href);
      }
      const results = await Promise.all([...hrefs].map(async (href) => {
        const image = new Image();
        image.src = href;
        try { await image.decode(); return null; } catch { return href; }
      }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return results.filter(Boolean);
    });
    assert.deepEqual(broken, [], `${label}: every character image decodes`);
  };
  await student.goto(SITE);
  await ready(student);
  await student.click("#account-entry");
  await student.fill("#login-username", fixtures.alpha.username);
  await student.fill("#login-password", fixtures.alpha.password);
  // The studio shows its controls before the saved state arrives (a save in that window is refused by the
  // revision check). Wait for the student's saved character, as a person would see it, before interacting.
  const characterLoaded = student.waitForResponse((r) => r.url().endsWith("/api/me/character") && r.request().method() === "GET" && r.status() === 200, { timeout: 30000 });
  await student.click("#login-form button[type=submit]");
  await student.waitForFunction(() => document.documentElement.dataset.session === "student", null, { timeout: 20000 });
  await characterLoaded;
  await student.keyboard.press("Escape");
  await student.click("[data-page=avatar]");
  await student.waitForSelector("#look-switch:not([hidden])");
  await student.click("[data-look=v2]");
  await student.waitForSelector("#studio-v2:not([hidden]) #v2-stage svg");
  assert.equal(await student.locator("#v2-tab-pass").isHidden(), true, "Arena Pass stays frozen: no tab");
  assert.equal(await student.locator("#v2-pass").isHidden(), true, "Arena Pass stays frozen: no panel");
  await chooseCharacter(student, LOOKS.alphaCharacter);
  await student.click("#v2-cat-looks");
  await lookButton(student, LOOKS.alphaStart).click();
  const stageArt = await student.locator("#v2-stage-art image").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") || ""));
  assert.ok(stageArt.some((href) => /illustrated\/leo\/looks\/denim/u.test(href)), `the studio draws the approved look: ${stageArt.join(" ")}`);
  assert.equal(await student.locator("#v2-show-public").isChecked(), true, "the existing consent is shown");
  await student.click("#v2-save");
  await student.waitForFunction(() => /Saved/.test(document.getElementById("v2-toast").textContent), null, { timeout: 15000 });
  await student.screenshot({ path: path.join(shots, "02-student-created-chromium.png") });
  let alphaState = await me(alpha);
  assert.deepEqual([alphaState.activeLook, alphaState.v2.character, alphaState.v2.hair, alphaState.v2.top, alphaState.classic.base], ["v2", "leo", "bun", "denim", "zein"]);
  const bravoLook = LOOKS.bravo;
  let bravoState = await me(bravo);
  bravoState = (await call(bravo, "/api/me/character", { method: "PUT", body: { expectedRevision: bravoState.revision, activeLook: "v2", v2: bravoLook, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  assert.equal(bravoState.activeLook, "v2");
  check(2, "Leo's denim look chosen and saved in the hosted V1 UI (classic kept alongside, Arena Pass hidden, no procedural option); a second student saved a headscarf look with two colour patches through the BFF");

  // ---------------------------------------------------------------- 3. ranking + links
  section("3. Verified fictional ranking and identity links approved by the AAL2 admin");
  const csv = readFileSync(path.join(root, "data/ranking-upload.example.csv"), "utf8");
  const upload = async (label) => (await call(admin, "/api/staff/leaderboards/drafts", { method: "POST", body: { academicYear: YEAR, releaseLabel: label, csv } })).payload.draft.id;
  const publish = async (id) => assert.equal((await call(admin, "/api/staff/leaderboards/publish", { method: "POST", body: { publicationId: id } })).status, 200);
  const approve = async (id, lines) => assert.equal((await call(admin, "/api/staff/leaderboards/links/approve", { method: "POST", body: { publicationId: id, csv: `level,rank,username\n${lines.join("\n")}\n` } })).status, 200);
  const week5 = await upload(WEEK);
  await publish(week5);
  await approve(week5, [`4,1,${fixtures.alpha.username}`, `4,2,${fixtures.bravo.username}`, `5,7,${fixtures.charlie.username}`]);
  let l4 = await board(4);
  assert.deepEqual([l4.rows[0].v2?.character, l4.rows[0].v2?.top, l4.rows[1].v2?.character, l4.rows[1].v2?.topColor, l4.rows[1].v2?.headwearColor], ["leo", "denim", "habiba2", LOOKS.bravo.topColor, LOOKS.bravo.headwearColor]);
  assert.equal((await board(5)).rows[6].avatar, "amara", "a classic student still shows their classic look");
  check(3, `${WEEK} published; 3 verified links; the board shows both custom looks and the classic one`);

  // ---------------------------------------------------------------- 4. preview + process
  section("4. Staff previews and processes fictional rewards");
  const preview = async (id) => (await call(admin, "/api/staff/rewards/preview", { method: "POST", body: { publicationId: id, periodKey: PERIOD } })).payload.preview;
  const processRewards = (id, mode, expectedChanges) => call(admin, "/api/staff/rewards/process", { method: "POST", body: { publicationId: id, periodKey: PERIOD, periodLabel: WEEK, mode, expectedChanges } });
  let p = await preview(week5);
  assert.deepEqual([p.canonicalKey, p.collections.elite.newGrants, p.collections.podium.newGrants, p.collections.champion.newGrants, p.expectedChanges.grant, p.blockers.length], [PERIOD, 3, 2, 1, 6, 0]);
  assert.equal((await processRewards(week5, "grant", 6)).status, 409, "refused while the switch is off");
  await feature("cosmetic_rewards", true);
  const granted = (await processRewards(week5, "grant", 6)).payload.result;
  assert.equal(granted.granted, 6);
  check(4, "preview 3 Elite / 2 Podium / 1 Champion (6 changes, no blockers); refused while switched off; then granted 6");

  // ---------------------------------------------------------------- 5. celebration
  section("5. Student receives the cosmetics and the unlock celebration (Chromium)");
  await student.reload();
  await ready(student);
  await student.click("[data-page=avatar]");
  await student.waitForSelector("#v2-celebrate:not([hidden])", { timeout: 15000 });
  assert.match(await student.locator("#v2-celebrate-text").textContent(), /Champion Collection/);
  await student.waitForTimeout(700);
  await student.screenshot({ path: path.join(shots, "05-unlock-celebration-chromium.png") });
  alphaState = await me(alpha);
  assert.deepEqual(alphaState.owned, ["champion", "elite", "essentials", "podium"]);
  check(5, "celebration shown once; owned = Champion, Elite, Essentials, Podium");

  // ---------------------------------------------------------------- 6. equip + save (UI)
  section("6. Student wears the earned Champion look and saves (Chromium UI)");
  await student.keyboard.press("Escape");
  await student.click("#v2-cat-looks");
  const championButton = lookButton(student, LOOKS.alphaChampion);
  assert.doesNotMatch(await championButton.getAttribute("aria-label"), /locked/u, "the Champion look is unlocked once earned");
  await championButton.click();
  await student.click("#v2-save");
  await student.waitForFunction(() => /Saved/.test(document.getElementById("v2-toast").textContent), null, { timeout: 15000 });
  await student.screenshot({ path: path.join(shots, "06-student-equipped-chromium.png") });
  alphaState = await me(alpha);
  assert.deepEqual([alphaState.v2.character, alphaState.v2.back, alphaState.v2.neck], ["leo", "cape", "medal"]);
  check(6, "the earned Champion look (coat and cape, Podium medal) saved through the UI");

  // ---------------------------------------------------------------- 7. signed-out browsers
  section("7. Separate signed-out browsers see the complete look (WebKit and Chromium, desktop and mobile)");
  const visitors = [
    ["webkit-desktop", webkitBrowser, { viewport: { width: 1440, height: 900 } }],
    ["webkit-iphone", webkitBrowser, devices["iPhone 13"]],
    ["chromium-desktop", chromiumBrowser, { viewport: { width: 1440, height: 900 } }],
    ["chromium-pixel", chromiumBrowser, devices["Pixel 7"]],
  ];
  const visitorPages = {};
  for (const [name, browser, options] of visitors) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.goto(SITE);
    await ready(page);
    // The podium's DOM order is 2nd, 1st, 3rd: read the rank-1 figure explicitly.
    await page.waitForSelector(".competitor.first .champion-v2 svg");
    const podium = await page.locator(".competitor.first .champion-v2 svg").innerHTML();
    assert.ok(podium.includes(CHAMPION_ART), `${name}: the earned Champion look is on the podium`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${name}: no horizontal overflow`);
    await artDrawn(page, `07-visitor-${name}`);
    await page.screenshot({ path: path.join(shots, `07-visitor-${name}.png`) });
    visitorPages[name] = page;
  }
  check(7, "4/4 signed-out browsers (WebKit desktop + iPhone, Chromium desktop + Pixel) show the earned look; no overflow");

  // ---------------------------------------------------------------- 8. later change propagates
  section("8. A later change appears with no new staff approval");
  const linksBefore = (await call(admin, `/api/staff/leaderboards/links?publicationId=${week5}`)).payload.links;
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: LOOKS.later, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  await visitorPages["webkit-desktop"].reload();
  await ready(visitorPages["webkit-desktop"]);
  assert.equal((await board(4)).rows[0].v2.hair, LOOKS.later.hair);
  assert.deepEqual((await call(admin, `/api/staff/leaderboards/links?publicationId=${week5}`)).payload.links, linksBefore);
  await artDrawn(visitorPages["webkit-desktop"], "08-visitor-after-change-webkit");
  await visitorPages["webkit-desktop"].screenshot({ path: path.join(shots, "08-visitor-after-change-webkit.png") });
  check(8, "a change to another approved look is public on the next load; links untouched");

  // ---------------------------------------------------------------- 9. unearned refused (API + DB)
  section("9. Unearned cosmetics are refused at the API and the database");
  let charlieState = await me(charlie);
  charlieState = (await call(charlie, "/api/me/character", { method: "PUT", body: { expectedRevision: charlieState.revision, activeLook: "v2", v2: LOOKS.charlieElite, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  assert.equal(charlieState.saved, true, "Elite items (earned) can be saved");
  const bffAttempt = await call(charlie, "/api/me/character", { method: "PUT", body: { expectedRevision: charlieState.revision, activeLook: "v2", v2: { ...charlieState.v2, back: "cape" }, showOnLeaderboard: true, showOnCampusWins: false } });
  assert.deepEqual([bffAttempt.status, bffAttempt.payload.error], [403, "item_not_owned"]);
  const providerLogin = await fetch(`${conn.url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: conn.anonKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: fixtures.charlie.email, password: fixtures.charlie.password }) });
  const providerToken = (await providerLogin.json()).access_token;
  const direct = (route, init) => fetch(`${conn.url}${route}`, { ...init, headers: { apikey: conn.anonKey, Authorization: `Bearer ${providerToken}`, "Content-Type": "application/json", Accept: "application/json" } });
  const rpc = await direct("/rest/v1/rpc/save_own_character_v2", { method: "POST", body: JSON.stringify({ p_expected_revision: charlieState.revision, p_v2_config: { ...charlieState.v2, back: "cape" }, p_active_look: "v2", p_show_on_leaderboard: true, p_show_on_campus_wins: false }) });
  assert.equal((await rpc.json()).code, "AAC01");
  const table = await direct(`/rest/v1/student_avatar_configs?account_id=eq.${fixtures.charlie.account_id}`, { method: "PATCH", body: JSON.stringify({ v2_config: { ...charlieState.v2, back: "cape" } }) });
  assert.ok([401, 403].includes(table.status));
  const legacyWins = await fetch(`${conn.url}/rest/v1/campus_wins_public?select=post_id,avatar_key`, { headers: { apikey: conn.anonKey, Authorization: `Bearer ${conn.anonKey}` } });
  assert.ok([401, 403].includes(legacyWins.status));
  assert.deepEqual((await me(charlie)).v2, charlieState.v2, "the stored look is unchanged by every refused write (V1 looks may carry their own backpack)");
  assert.notEqual((await me(charlie)).v2.back, "cape");
  await fetch(`${conn.url}/auth/v1/logout?scope=global`, { method: "POST", headers: { apikey: conn.anonKey, Authorization: `Bearer ${providerToken}` } });
  check(9, "BFF 403 item_not_owned; direct Supabase RPC AAC01; direct table write refused; legacy Campus Wins table refused to the anon key; stored look unchanged");

  // ---------------------------------------------------------------- 10. opt-out
  section("10. Opting out removes the personalized public appearance");
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: null, showOnLeaderboard: false, showOnCampusWins: false } })).payload;
  l4 = await board(4);
  assert.equal(l4.rows[0].personalized, false);
  assert.equal(alphaState.publication, "display_off");
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: null, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  assert.equal((await board(4)).rows[0].v2.hair, LOOKS.later.hair);
  check(10, "opt-out → default/neutral on the next load (state display_off); opting back in restores it, no approval needed");

  // ---------------------------------------------------------------- 11. Campus Wins
  section("11. Campus Wins respects its separate consent and later changes");
  assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: fixtures.alpha.username, publicName: "Fictional Alpha" } })).status, 200);
  const submitted = await call(alpha, "/api/me/achievements", { method: "POST", body: { type: "workshop" } });
  assert.equal(submitted.status, 201);
  const winId = submitted.payload.id;
  assert.equal((await call(admin, `/api/staff/campus-wins/${winId}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);
  let post = (await feed()).find((item) => item.id === winId);
  assert.deepEqual(Object.keys(post).sort(), ["author", "counts", "created", "id", "type"], "leaderboard consent alone: neutral");
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: null, showOnLeaderboard: true, showOnCampusWins: true } })).payload;
  post = (await feed()).find((item) => item.id === winId);
  assert.equal(post.v2.hair, LOOKS.later.hair);
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: LOOKS.later2, showOnLeaderboard: true, showOnCampusWins: true } })).payload;
  assert.equal((await feed()).find((item) => item.id === winId).v2.hair, LOOKS.later2.hair);
  const winsPage = await (await webkitBrowser.newContext(devices["iPhone 13"])).newPage();
  await winsPage.goto(SITE);
  await ready(winsPage);
  await winsPage.click("[data-page=wins]");
  await winsPage.waitForSelector(".win-avatar .win-v2 svg");
  await artDrawn(winsPage, "11-campus-wins-webkit-iphone");
  await winsPage.screenshot({ path: path.join(shots, "11-campus-wins-webkit-iphone.png") });
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: null, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  assert.equal((await feed()).find((item) => item.id === winId).v2, undefined);
  check(11, "neutral without Campus Wins consent; latest look with it (two changes followed); neutral again after withdrawal");

  // ---------------------------------------------------------------- 12. duplicates
  section("12. Duplicate processing creates no duplicate entitlements");
  p = await preview(week5);
  assert.equal(p.expectedChanges.grant, 0);
  assert.equal((await processRewards(week5, "grant", 0)).payload.result.granted, 0);
  assert.equal((await processRewards(week5, "grant", 1)).payload.error, "preview_out_of_date");
  const [{ total }] = await sql(`select count(*)::int as total from app_private.cosmetic_entitlements e join app_private.reward_periods p on p.id = e.period_id where p.period_key = ${lit(PERIOD)}`);
  assert.equal(total, 6);
  check(12, "re-processing grants 0; a mismatched confirmation is refused; 6 entitlements in the period");

  // ---------------------------------------------------------------- 13. correction
  section("13. An academic correction reconciles rewards safely");
  alphaState = (await call(alpha, "/api/me/character", { method: "PUT", body: { expectedRevision: alphaState.revision, activeLook: "v2", v2: LOOKS.champion, showOnLeaderboard: true, showOnCampusWins: false } })).payload;
  assert.equal(alphaState.v2.back, "cape", "the student wears the Champion look again before the correction");
  const corrected = await upload(WEEK);
  await publish(corrected);
  await approve(corrected, [`4,1,${fixtures.bravo.username}`, `4,2,${fixtures.alpha.username}`, `5,7,${fixtures.charlie.username}`]);
  p = await preview(corrected);
  assert.deepEqual([p.collections.champion.newGrants, p.collections.champion.wouldRevoke, p.revocation.students, p.revocation.equippedFallbacks, p.expectedChanges.reconcile], [1, 1, 1, 1, 2]);
  assert.equal((await processRewards(corrected, "reconcile", 1)).payload.error, "preview_out_of_date");
  const reconciled = (await processRewards(corrected, "reconcile", 2)).payload.result;
  assert.deepEqual([reconciled.granted, reconciled.revoked, reconciled.equippedFallbacks], [1, 1, 1]);
  l4 = await board(4);
  assert.deepEqual([l4.rows[1].v2.character, l4.rows[1].v2.back, l4.rows[1].v2.neck], ["leo", "none", "medal"], "only the Champion cape fell back; the Podium medal stays");
  const [{ reason }] = await sql(`select e.revoke_reason as reason from app_private.cosmetic_entitlements e join app_private.reward_periods p on p.id = e.period_id
    where p.period_key = ${lit(PERIOD)} and e.collection_key = 'champion' and e.account_id = ${lit(fixtures.alpha.account_id)}`);
  assert.equal(reason, "result_corrected");
  check(13, "preview 1 grant + 1 revocation (1 student, 1 worn-item fallback); stale confirmation refused; reconcile granted 1, revoked 1 (audited), Champion items fell back, Podium medal kept");

  // ---------------------------------------------------------------- 14/15. switch off and on
  section("14. Disabling V2 keeps saved V2 looks and restores Classic/default rendering");
  const saved = await sql(`select account_id, v2_config::text as v from public.student_avatar_configs where account_id in (${[fixtures.alpha, fixtures.bravo, fixtures.charlie].map((f) => lit(f.account_id)).join(",")}) order by 1`);
  await feature("character_studio_v2", false);
  l4 = await board(4);
  assert.deepEqual([l4.rows[0].avatar, l4.rows[0].v2, l4.rows[1].avatar, l4.rows[1].v2], ["mariam", undefined, "zein", undefined]);
  assert.equal((await me(alpha)).studioEnabled, false);
  const savedAfter = await sql(`select account_id, v2_config::text as v from public.student_avatar_configs where account_id in (${[fixtures.alpha, fixtures.bravo, fixtures.charlie].map((f) => lit(f.account_id)).join(",")}) order by 1`);
  assert.deepEqual(savedAfter, saved);
  const offPage = visitorPages["chromium-desktop"];
  await offPage.reload();
  await ready(offPage);
  await artDrawn(offPage, "14-visitor-v2-off-chromium");
  await offPage.screenshot({ path: path.join(shots, "14-visitor-v2-off-chromium.png") });
  check(14, "with V2 off the board shows each student's Classic look; all 3 saved V2 configs unchanged");
  section("15. Re-enabling V2 restores the saved custom configuration");
  await feature("character_studio_v2", true);
  l4 = await board(4);
  assert.deepEqual([l4.rows[0].v2.character, l4.rows[0].v2.headwearColor], ["habiba2", LOOKS.bravo.headwearColor]);
  assert.deepEqual([l4.rows[1].v2.character, l4.rows[1].v2.neck], ["leo", "medal"]);
  await offPage.reload();
  await ready(offPage);
  await offPage.waitForSelector(".champion-v2 svg");
  await artDrawn(offPage, "15-visitor-v2-on-chromium");
  await offPage.screenshot({ path: path.join(shots, "15-visitor-v2-on-chromium.png") });
  check(15, "custom looks back exactly as saved");

  // Student studio on a phone (WebKit): the preview stays visible while customizing.
  const phone = await (await webkitBrowser.newContext(devices["iPhone 13"])).newPage();
  await phone.goto(SITE);
  await ready(phone);
  await phone.click("#account-entry");
  await phone.fill("#login-username", fixtures.bravo.username);
  await phone.fill("#login-password", fixtures.bravo.password);
  await phone.click("#login-form button[type=submit]");
  await phone.waitForFunction(() => document.documentElement.dataset.session === "student", null, { timeout: 20000 });
  await phone.keyboard.press("Escape");
  await phone.click("[data-page=avatar]");
  await phone.waitForSelector("#studio-v2:not([hidden]) #v2-stage svg");
  await phone.evaluate(() => window.scrollTo(0, 900));
  await delay(300);
  const stuck = await phone.locator(".v2-preview").boundingBox();
  assert.ok(stuck && stuck.y >= -1 && stuck.y < 120, "preview stays in view while scrolling the options");
  await phone.screenshot({ path: path.join(shots, "16-student-studio-webkit-iphone.png") });
  assert.equal(await phone.locator("#v2-tab-pass").isHidden(), true, "Arena Pass hidden on the phone");
  check("mobile", "WebKit iPhone studio: preview sticky while scrolling; Arena Pass hidden");
  assert.deepEqual(pageErrors, [], "no page errors and no failed artwork requests");
  check("assets", "no page errors and no 4xx on /assets/ in the student session");

  // ---------------------------------------------------------------- release checks (2026-12-08)
  section("16. Comic Original retired: a saved Comic look is kept as data and drawn in 3D");
  // Charlie switched to a custom look in step 9; she shows her Classic (Comic) look again the way the
  // studio's "use classic" does it (her custom look stays saved).
  // Step 9 revoked Charlie's provider session globally, so she signs in again first.
  const charlieAgain = await login(fixtures.charlie);
  const charlieNow = await me(charlieAgain);
  const backToClassic = await call(charlieAgain, "/api/me/character", { method: "PUT", body: { expectedRevision: charlieNow.revision, activeLook: "classic", v2: null, showOnLeaderboard: true, showOnCampusWins: false } });
  assert.equal(backToClassic.status, 200);
  assert.deepEqual([backToClassic.payload.classic.base, backToClassic.payload.classic.style], ["amara", "ink"], "the stored Comic choice is unchanged");
  const l5 = await board(5);
  assert.deepEqual([l5.rows[6].avatar, l5.rows[6].style, l5.rows[6].personalized], ["amara", "ink", true], "the stored ink choice is served unchanged");
  const comicPage = visitorPages["chromium-desktop"];
  const comicRequests = [];
  comicPage.on("request", (request) => { if (/characters\/[a-z0-9]+-(ink|face)\.png/u.test(request.url())) comicRequests.push(request.url()); });
  await comicPage.reload();
  await ready(comicPage);
  await comicPage.click('.tab[data-level="5"]');
  await comicPage.waitForFunction(() => document.querySelectorAll(".rank-row").length >= 4);
  const rank7 = await comicPage.locator(".rank-row").nth(3).locator(".pic img").getAttribute("src");
  assert.match(rank7 || "", /characters\/amara-3d-face\.jpg/u, `rank 7 draws Amara in 3D: ${rank7}`);
  assert.equal(await comicPage.locator('#style-options [data-style="ink"]').count(), 0, "Comic is not offered");
  assert.deepEqual(comicRequests, [], "no Comic file is requested");
  const comicFile = await fetch(`${SITE}/assets/characters/amara-ink.png`);
  assert.doesNotMatch(comicFile.headers.get("content-type") || "", /^image\//u, "the Comic file is not deployed");
  await artDrawn(comicPage, "17-comic-fallback-level5");
  await comicPage.screenshot({ path: path.join(shots, "17-comic-fallback-level5.png") });
  check(16, "stored ink served unchanged; rank 7 drawn as Amara 3D; Comic not offered, not requested, not deployed");

  section("17. All 24 characters: every complete look and colour patch is deployed");
  const files = [...new Set(H.files())];
  const bases = Object.keys(globalThis.AcademicArenaIllustratedManifest.bases);
  assert.equal(bases.length, 24);
  const classic = bases.flatMap((key) => [`characters/${key}-3d.png`, `characters/${key}-3d-face.jpg`]);
  const missing = [];
  for (let i = 0; i < files.length + classic.length; i += 24) {
    await Promise.all([...files, ...classic].slice(i, i + 24).map(async (file) => {
      const response = await fetch(`${SITE}/assets/${file}`, { method: "HEAD" });
      if (response.status !== 200 || !/^image\//u.test(response.headers.get("content-type") || "")) missing.push(`${response.status} ${file}`);
    }));
  }
  assert.deepEqual(missing, [], "every look file is served as an image");
  check(17, `24 characters; ${files.length} look and patch files plus ${classic.length} classic 3D files served as images (HTTP 200)`);

  section("18. Public data minimisation and staff authorization");
  const publicText = JSON.stringify([await board(4), l5, await board(6), await feed(), (await call(null, "/api/public/features")).payload]);
  assert.doesNotMatch(publicText, /@|ra0b0305|account_?id|user_?id|username|email|grade|score|attendance|student_?id|roster/iu, "public responses carry no identities or academic data");
  for (const route of ["/api/staff/rewards", `/api/staff/leaderboards/links?publicationId=${week5}`]) {
    assert.equal((await call(alpha, route)).status, 403, `a student is refused ${route}`);
    assert.equal((await call(null, route)).status, 401, `signed out is refused ${route}`);
  }
  check(18, "public boards, feed and features expose no identity, score or roster fields; staff routes refuse students (403) and visitors (401)");
} finally {
  // ---------------------------------------------------------------- cleanup
  section("Cleanup");
  try {
    await sql("update public.published_leaderboard_snapshots set is_current = false, revoked_at = coalesce(revoked_at, now()) where is_current");
    await sql(`update app_private.campus_wins_submissions set status = 'removed', moderated_at = now() where owner_account_id in (${Object.values(fixtures).map((f) => lit(f.account_id)).join(",") || "null"})`);
    await sql(`delete from public.campus_wins_public where post_id in (select id from app_private.campus_wins_submissions where owner_account_id in (${Object.values(fixtures).map((f) => lit(f.account_id)).join(",") || "null"}))`);
    if (originalSwitches) {
      await feature("character_studio_v2", false);
      await feature("cosmetic_rewards", false);
    }
    const ids = Object.values(fixtures).map((f) => lit(f.account_id)).join(",");
    if (ids) {
      await sql(`update app_private.accounts set status = 'suspended' where id in (${ids})`);
      await sql(`update app_private.bff_sessions set revoked_at = now(), revoke_reason = 'admin_revoke', provider_access_token_jwe = null, provider_refresh_token_jwe = null, csrf_token_jwe = null where account_id in (${ids}) and revoked_at is null`);
      for (const fixture of Object.values(fixtures)) {
        const factors = await sql(`select id from auth.mfa_factors where user_id = ${lit(fixture.user_id)}`);
        for (const factor of factors) {
          await fetch(`${conn.url}/auth/v1/admin/users/${fixture.user_id}/factors/${factor.id}`, { method: "DELETE", headers: { apikey: conn.serviceKey, Authorization: `Bearer ${conn.serviceKey}` } });
        }
        await authAdmin(fixture.user_id, { password: `${randomBytes(24).toString("base64url")}Zz9!`, ban_duration: "876000h" });
      }
      const [state] = await sql(`select
        (select count(*) from app_private.accounts where id in (${ids}) and status = 'suspended')::int as suspended,
        (select count(*) from auth.users u join app_private.accounts a on a.provider_user_id = u.id where a.id in (${ids}) and u.banned_until > now())::int as banned,
        (select count(*) from auth.mfa_factors f join app_private.accounts a on a.provider_user_id = f.user_id where a.id in (${ids}))::int as factors,
        (select count(*) from app_private.bff_sessions where account_id in (${ids}) and revoked_at is null)::int as live_app_sessions,
        (select count(*) from auth.sessions s join app_private.accounts a on a.provider_user_id = s.user_id where a.id in (${ids}))::int as provider_session_rows,
        (select count(*) from public.published_leaderboard_snapshots where is_current)::int as live_publications,
        (select row_to_json(c) from app_private.student_feature_controls c)::text as switches`);
      console.log(`  cleanup state: ${JSON.stringify(state)}`);
    }
  } catch (error) {
    console.error(`  cleanup error: ${error.message.replace(/sbp_[A-Za-z0-9_]+|eyJ[A-Za-z0-9._-]+/gu, "[redacted]")}`);
    process.exitCode = 1;
  }
  for (const browser of browsers) await browser.close().catch(() => {});
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${failed.length ? "FAIL" : results.length >= EXPECTED_CHECKS ? "PASS" : "INCOMPLETE"}: ${results.filter((item) => item.ok).length} of ${EXPECTED_CHECKS} checks passed`);
  if (results.length < EXPECTED_CHECKS) process.exitCode = 1;
}
