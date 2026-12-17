// Arena: Rise end to end, in the real application: staff set up and import a
// fictional season through the BFF, students sign in and use My Arena, the
// Arena Pass, The Collection and the Studio in Chromium and WebKit.
//
// The app is served again over local HTTPS for this file: WebKit refuses the
// Secure session cookie and upgrades asset requests on plain http.
// Set AA_RISE_SHOTS=<absolute dir> to write screenshots and recordings.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { createIdentity, json, setFictionalAccountRole } from "./bff-fixtures.mjs";
import { call, staffSession } from "./m3-helpers.mjs";
import { psql, setRiseFlags, weeksJson } from "./rise-fixtures.mjs";
import { serveHttps } from "./rise-https.mjs";

const SHOTS = process.env.AA_RISE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const key = `e2e-${Date.now().toString(36)}`;
const ENGINES = { chromium, webkit };
const HEADERS = {
  weekly: ["season_id", "teaching_week", "student_ref", "attended_count", "eligible_count", "excused_count", "cancelled_count", "completeness", "correction_reason"],
  activities: ["season_id", "teaching_week", "activity_id", "kind", "student_ref", "status", "correction_reason"],
  roster: ["season_id", "student_ref", "username", "from_week", "to_week"],
};

test("Rise end to end: staff to student, both engines, corrections, completion and switch-off", { timeout: 600_000 }, async (context) => {
  context.after(() => {
    psql(`update app_private.rise_seasons set status = 'archived' where season_key like '${key}%' and status in ('open', 'closed');`);
    setRiseFlags(false);
  });
  const browsers = {};
  context.after(async () => { for (const browser of Object.values(browsers)) await browser.close(); });
  setRiseFlags(true);
  psql(`select app_private.operator_set_student_feature('student_sign_in', true);
        select app_private.operator_set_student_feature('avatar_personalization', true);`);
  const SITE = await serveHttps(context, 8797);
  for (const [name, engine] of Object.entries(ENGINES)) browsers[name] = await engine.launch();

  // ---------- 1–3: staff configure, import, preview and commit ----------
  const admin = await staffSession(context, "e2e-admin", "admin");
  const person = async (label) => {
    const identity = await createIdentity(context, label);
    setFictionalAccountRole(identity.accountId, "student");
    psql(`update app_private.accounts set force_password_change = false where id = '${identity.accountId}';`);
    return { ...identity, ref: `ref-${label}-${key}` };
  };
  const students = {};
  for (const name of ["main", "fresh", "late", "back", "excused", "finisher"]) students[name] = await person(`e2e-${name}`);
  const outsider = await person("e2e-outsider"); // never in any roster

  const ok = async (response, status = 200) => {
    const body = await json(response).catch(() => null);
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  };
  const post = (session, url, body) => call(session, url, { method: "POST", body });
  const { seasonId } = await ok(await post(admin, "/api/staff/rise/seasons", { key, title: "Ascent", contract: "weekly", synthetic: true, weeks: weeksJson(10) }), 201);
  const season = async () => (await ok(await call(admin, "/api/staff/rise"))).overview.seasons.find((item) => item.id === seasonId);
  const action = async (name, extra = {}) => ok(await post(admin, "/api/staff/rise/season", { action: name, seasonId, ...extra }));
  const upload = async (kind, rows, reason = null) => {
    const csv = `${[HEADERS[kind], ...rows].map((row) => row.join(",")).join("\n")}\n`;
    const { preview } = await ok(await post(admin, "/api/staff/rise/imports/preview", { seasonId, kind, mode: "patch", weeks: [], csv }));
    assert.equal(preview.errorCount, 0, JSON.stringify(preview.errors));
    const { result } = await ok(await post(admin, "/api/staff/rise/imports/commit", { previewId: preview.previewId, acknowledgedUnmatched: 0, reason }));
    if (result.remaining > 0) await action("process");
    return preview;
  };
  const weekly = (student, week, attended, eligible = 5, reason = "") =>
    [key, week, student.ref, attended, eligible, eligible === 0 ? 5 : 0, 0, "complete", reason];
  const activity = (student, week, kind) => [key, week, `${kind}-${week}`, kind, student.ref, "verified", ""];
  // f: attended + quiz. F: + workshop. m: missed. e: excused. ".": no record.
  const records = async (patterns) => {
    const attendance = [];
    const extras = [];
    for (const [name, pattern] of Object.entries(patterns)) {
      [...pattern].forEach((mark, index) => {
        if (mark === ".") return;
        attendance.push(weekly(students[name], index + 1, mark === "m" ? 1 : mark === "e" ? 0 : 5, mark === "e" ? 0 : 5));
        for (const kind of mark === "F" ? ["quiz", "workshop"] : mark === "f" ? ["quiz"] : []) extras.push(activity(students[name], index + 1, kind));
      });
    }
    await upload("weekly", attendance);
    if (extras.length) await upload("activities", extras);
  };
  const finalise = async (from, to) => {
    for (let week = from; week <= to; week += 1) {
      const ready = await action("readiness", { week });
      await action("finalize", { revision: ready.revision, week, expectedIncomplete: ready.incomplete });
    }
    for (let i = 0; i < 20 && (await season()).queued > 0; i += 1) await action("process");
  };

  await upload("roster", Object.entries(students).map(([name, s]) => [key, s.ref, s.username, name === "late" ? 5 : 1, ""]));
  await action("status", { revision: (await season()).revision, status: "open" });
  await records({ main: "ffff", late: "....ff", back: "fffmmf", excused: "ffeff", finisher: "FFFFFFF" });
  await finalise(1, 4);

  // ---------- student helpers ----------
  const errors = [];
  const open = async (engine, student, { width = 1280, height = 900, motion = "reduce", video } = {}) => {
    const ctx = await browsers[engine].newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, reducedMotion: motion,
      ...(video && SHOTS ? { recordVideo: { dir: path.join(SHOTS, video), size: { width, height } } } : {}) });
    await ctx.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
    const page = await ctx.newPage();
    page.on("pageerror", (error) => errors.push(`${engine}: ${error.message}`));
    await page.goto(`${SITE}/`);
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true");
    if (student) await signIn(page, student);
    return page;
  };
  const signIn = async (page, student) => {
    await page.click("#account-entry");
    await page.fill("#login-username", student.username);
    await page.fill("#login-password", student.password);
    await page.click("#login-form button[type=submit]");
    await page.waitForFunction(() => document.documentElement.dataset.session === "student");
    if (await page.locator("#login-backdrop").isVisible()) await page.keyboard.press("Escape");
  };
  const mine = (page) => page.evaluate(async () => (await fetch("/api/me/rise", { cache: "no-store" })).json());
  const arena = async (page) => { await page.locator("#page-arena:not([hidden]) .rs-hero").waitFor(); return page.locator("#arena-body"); };
  const tab = async (page, name) => { await page.locator(".page:not([hidden]) .rs-tabs button", { hasText: name }).click(); };
  const dismissReveal = async (page) => {
    if (await page.locator("#rise-reveal[open]").count()) await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#rise-reveal[open]"));
  };
  let shot = 0;
  const capture = async (page, name, fullPage = true) => {
    if (SHOTS) await page.screenshot({ caret: "initial", path: path.join(SHOTS, `${String(++shot).padStart(2, "0")}-${name}.png`), fullPage });
  };
  const accessible = async (page, label, selector) => {
    // Measure the settled page, not a frame of an entrance animation.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    await page.evaluate(AXE);
    const violations = await page.evaluate(async (target) => (await globalThis.axe.run(document.querySelector(target),
      { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), selector);
    assert.deepEqual(violations, [], `Axe: ${label}`);
  };
  const fits = async (page, label) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
    const small = await page.evaluate(() => [...document.querySelectorAll(".page:not([hidden]).rs-page button, dialog[open] button")]
      .filter((node) => node.offsetParent && !node.closest(".rp-map") && node.getBoundingClientRect().height < 43.5).map((node) => node.textContent.slice(0, 30)));
    assert.deepEqual(small, [], `touch targets: ${label}`);
  };

  const plated = async (view, label) => {
    const found = await view.evaluate(() => [...document.querySelectorAll(".rs-look")].filter((node) => node.offsetParent || node.closest("dialog[open]")).map((node) => {
      const stage = node.querySelector(":scope > .rs-stage").getBoundingClientRect();
      const plate = node.querySelector(":scope > .rs-nameplate").getBoundingClientRect();
      return { gap: plate.top - stage.bottom, inside: node.querySelector(".rs-stage .rs-plate") !== null };
    }));
    assert.ok(found.length, `a nameplate is on screen: ${label}`);
    for (const { gap, inside } of found) assert.ok(gap >= -0.5 && !inside, `nameplate below the character: ${label} (${gap})`);
  };
  // Every button of an open dialog can be used without scrolling.
  const reachable = async (view, label) => {
    const hidden = await view.evaluate(() => [...document.querySelectorAll("dialog[open] button")].filter((node) => {
      const r = node.getBoundingClientRect();
      return r.top < 0 || r.bottom > innerHeight + 0.5;
    }).map((node) => node.textContent));
    assert.deepEqual(hidden, [], `dialog actions in view: ${label}`);
  };

  // ---------- 4–9: first visit, in both engines ----------
  for (const engine of Object.keys(ENGINES)) {
    // Each engine gets its own first visit (fixture only: make the reveals unseen again).
    psql(`update app_private.rise_unlock_receipts set acknowledged_at = null where account_id = '${students.main.accountId}';`);
    const page = await open(engine, students.main, { motion: "no-preference", video: `${engine}-reveal` });
    await arena(page);
    // 7: the reveal opens with a major reward and can be stepped or skipped.
    await page.locator("#rise-reveal[open]").waitFor();
    assert.match(await page.locator("#rise-reveal").textContent(), /Sunrise Stadium/u, `${engine}: leads with the biggest reward`);
    assert.ok(await page.evaluate(() => document.getElementById("rise-reveal").contains(document.activeElement)), "focus is in the reveal");
    await page.waitForTimeout(700);
    await capture(page, `${engine}-reveal`, false);
    await accessible(page, `${engine} reveal`, "#rise-reveal");
    if (engine === "chromium") {
      await page.locator("#rise-reveal button", { hasText: /Next/u }).click();
      await page.waitForTimeout(300);
      // Interrupted half way: what wasn't seen is offered again, what was seen is not.
      const unseen = (await mine(page)).receipts.length;
      await page.reload();
      await arena(page);
      await page.locator("#rise-reveal[open]").waitFor();
      assert.equal((await mine(page)).receipts.length, unseen);
      await dismissReveal(page);
      await page.waitForFunction(async () => (await (await fetch("/api/me/rise")).json()).receipts.length === 0);
      await page.reload();
      await arena(page);
      assert.equal(await page.locator("#rise-reveal[open]").count(), 0, "acknowledged rewards are not replayed");
    } else {
      await dismissReveal(page);
    }

    // 5, 6: authoritative totals and automatic ownership.
    const data = await mine(page);
    assert.equal(data.progress.xp, 440);
    assert.equal(data.progress.tier, 6);
    assert.equal(data.owned.length, 6);
    const text = await (await arena(page)).textContent();
    assert.match(text, /440\s*Season XP/u);
    assert.match(text, /80 XP to tier 7/u);
    // 440 XP is exactly tier 6: the bar is this tier's stretch, and says so.
    assert.match(await page.locator("#arena-body .rs-tier-span").textContent(), /Tier 6\s*0 of 80 XP in this tier\s*Tier 7/u);
    assert.equal(await page.locator("#arena-body .rs-meter").getAttribute("aria-valuenow"), "0");
    assert.equal(await page.locator("#arena-body .rs-carried").count(), 0, "nothing carried over in a first season");
    assert.doesNotMatch(text, /@|ref-e2e|\d+%|attended|sessions?\b/iu, "no identity or raw attendance on My Arena");
    for (const forbidden of ["attended", "eligible", "percent", "studentRef", "accountId"]) assert.ok(!JSON.stringify(data).includes(forbidden), forbidden);
    await capture(page, `${engine}-my-arena`);
    await accessible(page, `${engine} My Arena`, "#page-arena");

    // 8, 9: the circuit, by keyboard; locked rewards preview but never equip.
    await tab(page, "Arena Pass");
    assert.equal(await page.locator("#page-pass .rp-stop").count(), 10);
    await capture(page, `${engine}-arena-pass`);
    await accessible(page, `${engine} Arena Pass`, "#page-pass");
    await page.locator("#page-pass .rp-stop[data-tier='9']").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tier), "10", "arrow keys walk the route");
    await page.keyboard.press("Enter");
    const inspect = page.locator("#rise-inspect[open]");
    await inspect.waitFor();
    assert.match(await inspect.textContent(), /Preview only[\s\S]*The Summit[\s\S]*Locked · 360 XP to go/u);
    assert.equal(await inspect.getByRole("button", { name: "Equip" }).count(), 0);
    await capture(page, `${engine}-locked-preview`, false);
    await accessible(page, `${engine} inspect`, "#rise-inspect");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.dataset.tier === "10");
    assert.deepEqual((await mine(page)).loadout, {}, "a preview changes nothing");
    await page.context().close();
  }

  // ---------- 10–12: equip, reload, Collection, Studio ----------
  const page = await open("chromium", students.main);
  await arena(page);
  await tab(page, "The Collection");
  assert.equal(await page.locator(".rc-case[data-state='owned']").count(), 6);
  assert.equal(await page.locator(".rc-case[data-state='locked']").count(), 4);
  await page.locator(".rc-case[data-item='rise.scene.sunrise-stadium']").click();
  await page.locator("#rise-inspect").getByRole("button", { name: "Equip" }).click();
  await page.locator("#rise-inspect .rs-state[data-state='equipped']").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".rc-case[data-item='rise.scene.sunrise-stadium'][data-state='equipped']").waitFor();
  await capture(page, "collection");
  await accessible(page, "Collection", "#page-collection");

  await page.locator(".nav-link[data-page=avatar]").click();
  const gear = page.locator("#rise-gear");
  await gear.waitFor();
  for (const [slot, item] of [["title", "rise.title.showing-up"], ["frame", "rise.frame.relay"], ["emblem", "rise.emblem.spark-crest"]]) {
    await gear.locator(`[data-choice='${slot}:${item}']`).click();
    await gear.locator(`[data-choice='${slot}:${item}'][aria-pressed='true']`).waitFor();
  }
  await gear.locator("[data-choice='banner:rise.banner.ascent-champion']").click();
  await page.locator("#rise-inspect[open]").waitFor();
  await page.keyboard.press("Escape");
  await capture(page, "studio-gear");
  await accessible(page, "Studio gear", "#rise-gear");

  await page.reload();
  await arena(page);
  assert.deepEqual((await mine(page)).loadout, { scene: "rise.scene.sunrise-stadium", title: "rise.title.showing-up", frame: "rise.frame.relay", emblem: "rise.emblem.spark-crest" });
  assert.match(await page.locator("#arena-body .rs-scene").getAttribute("src"), /^assets\/rise\/scene-sunrise-stadium-480\.[0-9a-f]{10}\.webp$/u);
  await capture(page, "my-arena-equipped");

  // ---------- 13: a later import moves the student on ----------
  await records({ main: "....F", late: "....f.", back: "......", excused: "....f" });
  await records({ finisher: "....F" });
  await finalise(5, 5);
  await page.reload();
  await arena(page);
  let data = await mine(page);
  assert.equal(data.progress.xp, 560);
  assert.equal(data.progress.tier, 7);
  await page.locator(".rs-change").waitFor();
  assert.match(await page.locator(".rs-change").textContent(), /\+120 XP and 1 new tier/u);
  await dismissReveal(page);
  await tab(page, "The Collection");
  await page.locator(".rc-case[data-item='rise.accent.velocity']").click();
  await page.locator("#rise-inspect").getByRole("button", { name: "Equip" }).click();
  await page.locator("#rise-inspect .rs-state[data-state='equipped']").waitFor();
  await page.keyboard.press("Escape");

  // ---------- 14–16: a correction reconciles; other sources keep their items ----------
  psql(`select app_private.operator_grant_rise_item('${students.main.username}', 'rise.frame.relay', 'workshop:fictional-e2e');`);
  await upload("weekly", [3, 4, 5].map((week) => weekly(students.main, week, 1, 5, "register_error")), "register_error");
  for (let i = 0; i < 20 && (await season()).queued > 0; i += 1) await action("process");
  await page.reload();
  await arena(page);
  data = await mine(page);
  assert.equal(data.progress.xp, 320, "one of five attended is still 20 XP a week");
  assert.equal(data.progress.tier, 4);
  assert.ok(!data.owned.some((row) => row.item === "rise.accent.velocity"), "the corrected-away reward is withdrawn");
  assert.ok(data.owned.some((row) => row.item === "rise.frame.relay"), "a second source keeps the frame");
  assert.deepEqual(Object.keys(data.loadout).sort(), ["emblem", "frame", "title"]);
  assert.ok(!data.loadout.scene && !data.loadout.accent, "withdrawn equipped rewards fall back");
  assert.match(await page.locator("#arena-body .rs-scene").getAttribute("src"), /scene-warm-up/u);
  assert.match(await page.locator("#arena-body").textContent(), /Staff corrected some records/u);
  await capture(page, "after-correction");

  // Direct requests: locked item, wrong slot, another student's receipts.
  const direct = (body, url, method) => page.evaluate(async ([target, verb, payload]) => {
    const session = await (await fetch("/api/auth/session")).json();
    const response = await fetch(target, { method: verb, headers: { "Content-Type": "application/json", "X-CSRF-Token": session.csrfToken }, body: JSON.stringify(payload) });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, [url, method, body]);
  assert.deepEqual(await direct({ slot: "scene", item: "rise.scene.the-summit" }, "/api/me/rise/equip", "PUT"), { status: 403, body: { error: "item_not_owned" } });
  assert.equal((await direct({ slot: "emblem", item: "rise.title.kickoff" }, "/api/me/rise/equip", "PUT")).status, 403);

  // Network failure keeps what was shown and never turns it into zero.
  await page.route("**/api/me/rise", (route) => route.abort());
  await page.locator(".nav-link[data-page=leaderboard]").click();
  await page.locator(".nav-link[data-page=arena]").click();
  await page.waitForTimeout(800);
  assert.match(await page.locator("#arena-body").textContent(), /320\s*Season XP/u);
  await page.unroute("**/api/me/rise");

  // A stale session cannot change anything and leaves no private content behind.
  await tab(page, "The Collection");
  await page.context().clearCookies();
  await page.locator(".rc-case[data-item='rise.title.kickoff']").click();
  await page.locator("#rise-inspect").getByRole("button", { name: /Equip|Remove/u }).click();
  await page.waitForFunction(() => document.getElementById("rise-nav").hidden);
  assert.equal(await page.locator("#collection-body").textContent(), "");
  assert.equal(await page.locator("#rise-gear").textContent(), "");
  await page.context().close();

  // ---------- 17, 18 and the other student situations ----------
  await records({ back: "......f", excused: ".....ff", late: "......f", finisher: ".....FF" });
  await finalise(6, 7);
  const visit = async (name, engine = "chromium") => {
    const view = await open(engine, students[name], { width: 390, height: 844 });
    await arena(view);
    await view.waitForTimeout(300);
    return view;
  };
  let other = await visit("fresh");
  data = await mine(other);
  assert.ok(data.state === "pending" || data.progress.xp === 0);
  assert.equal(await other.locator("#arena-body [data-state='not-met']:not(.rs-legend *)").count(), 0, "no missed weeks invented for a student with no records");
  assert.doesNotMatch(await other.locator("#arena-body .rs-missions").textContent(), /Not reached/u);
  assert.equal(await other.locator("#rise-reveal[open]").count(), 0);
  assert.deepEqual([data.owned, data.receipts, data.history], [[], [], []], "nothing of another student's");
  await capture(other, "mobile-new-student");
  await fits(other, "new student");
  await other.context().close();

  other = await visit("late");
  data = await mine(other);
  assert.deepEqual(data.weeks.filter((week) => week.week < 5).map((week) => week.attendance), ["not-applicable", "not-applicable", "not-applicable", "not-applicable"]);
  await other.context().close();

  other = await visit("excused");
  data = await mine(other);
  assert.equal(data.weeks.find((week) => week.week === 3).attendance, "not-applicable");
  assert.ok(data.progress.momentum.current >= 4, "an excused week does not break momentum");
  await other.context().close();

  other = await visit("back", "webkit");
  data = await mine(other);
  assert.equal(data.progress.momentum.current, 2, "back on a run after the break");
  assert.equal(data.progress.momentum.best, 3);
  assert.equal(data.progress.momentum.graceAvailable, false);
  await dismissReveal(other);
  await capture(other, "mobile-returning-webkit");
  await other.context().close();

  // ---------- 19: completion, seen in two tabs ----------
  const done = await open("chromium", students.finisher, { width: 390, height: 844, motion: "no-preference", video: "season-completion" });
  await arena(done);
  await done.locator("#rise-reveal[open].rs-finale").waitFor();
  const second = await done.context().newPage();
  await second.goto(`${SITE}/`);
  await second.locator("#rise-reveal[open].rs-finale").waitFor();
  await done.waitForTimeout(900);
  assert.match(await done.locator("#rise-reveal").textContent(), /You reached the summit/u);
  await capture(done, "mobile-season-finale", false);
  await fits(done, "finale");
  for (const [width, height] of [[375, 667], [1366, 768], [390, 844]]) {
    await done.setViewportSize({ width, height });
    await reachable(done, `finale at ${width}x${height}`);
  }
  await done.locator("#rise-reveal").getByRole("button", { name: "Equip it" }).click();
  await done.locator("#rise-reveal .rs-equipped-word").waitFor();
  await done.locator("#rise-reveal").getByRole("button", { name: "Skip all" }).click();
  await done.waitForFunction(async () => (await (await fetch("/api/me/rise")).json()).receipts.length === 0);
  await second.locator("#rise-reveal").getByRole("button", { name: "Skip all" }).click();
  assert.equal((await mine(second)).owned.length, 10, "acknowledging twice never removes a reward");
  await second.close();
  data = await mine(done);
  assert.equal(data.progress.complete, true);
  assert.ok(await done.evaluate(() => [...document.querySelectorAll("#page-arena .rs-tabs")].every((tabs) => tabs.scrollWidth <= tabs.clientWidth + 1)), "all three tabs are in view");
  assert.equal(data.loadout.scene, "rise.scene.the-summit");
  // Wear the banner and check every place the character appears with it.
  await tab(done, "The Collection");
  await done.locator(".rc-case[data-item='rise.banner.ascent-champion']").click();
  await done.locator("#rise-inspect[open]").waitFor();
  await plated(done, "inspection");
  await done.locator("#rise-inspect").getByRole("button", { name: "Equip" }).click();
  await done.locator("#rise-inspect .rs-state[data-state='equipped']").waitFor();
  for (const [width, height] of [[390, 844], [375, 667], [1366, 768]]) {
    await done.setViewportSize({ width, height });
    await reachable(done, `inspection at ${width}x${height}`);
  }
  await done.setViewportSize({ width: 390, height: 844 });
  await done.keyboard.press("Escape");
  await plated(done, "Collection showcase");
  await tab(done, "My Arena");
  await plated(done, "My Arena");
  await done.locator(".nav-link[data-page=avatar]").click();
  await done.locator("#rise-gear").waitFor();
  await plated(done, "Season gear");
  await done.locator(".nav-link[data-page=arena]").click();
  await done.waitForTimeout(600);
  await capture(done, "mobile-completed-arena");

  // Every width, on every page.
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await done.setViewportSize({ width, height: 844 });
    for (const [name, label] of [["My Arena", "arena"], ["Arena Pass", "pass"], ["The Collection", "collection"]]) {
      await tab(done, name);
      await done.waitForTimeout(150);
      await fits(done, `${label} at ${width}`);
      if (width === 390) { await capture(done, `mobile-${label}`); await accessible(done, `mobile ${label}`, `#page-${label}`); }
    }
    await tab(done, "My Arena");
  }

  // ---------- suspended, then reactivated ----------
  psql(`select app_private.operator_set_student_status('${students.finisher.username}', 'suspended', 'fictional_test');`);
  await done.reload();
  await done.waitForFunction(() => document.documentElement.dataset.appReady === "true");
  assert.equal(await done.locator("#rise-nav").isVisible(), false);
  psql(`select app_private.operator_set_student_status('${students.finisher.username}', 'active', 'fictional_test');`);
  await done.context().clearCookies();
  await done.reload();
  await done.waitForFunction(() => document.documentElement.dataset.appReady === "true");
  await signIn(done, students.finisher);
  await arena(done);
  assert.equal((await mine(done)).owned.length, 10, "reactivation keeps everything");

  // ---------- 20: closed, then archived ----------
  await action("status", { revision: (await season()).revision, status: "closed" });
  await done.reload();
  await arena(done);
  assert.match(await done.locator("#arena-body").textContent(), /This season has ended/u);
  await capture(done, "mobile-season-closed");
  await action("status", { revision: (await season()).revision, status: "archived" });
  await done.reload();
  await arena(done);
  data = await mine(done);
  assert.equal(data.state, "none");
  assert.equal(data.owned.length, 10);
  assert.match(await done.locator("#arena-body").textContent(), /No season is running for you/u);
  await tab(done, "The Collection");
  assert.match(await done.locator(".rc-history").textContent(), /Ascent[\s\S]*every tier reached/u);
  await capture(done, "mobile-archived-collection");

  // The Pass says which circuit was completed and where it is kept.
  await tab(done, "Arena Pass");
  const archivedPass = done.locator("#pass-body .rp-archived");
  assert.match(await archivedPass.textContent(), /Ascent is archived[\s\S]*You completed the circuit/u);
  assert.equal(await done.locator("#pass-body .rp-map").count(), 0, "no archived map");
  await fits(done, "archived pass");
  await accessible(done, "archived pass", "#page-pass");
  await capture(done, "mobile-archived-pass");
  await archivedPass.getByRole("button", { name: "View season history" }).click();
  await done.waitForFunction(() => document.activeElement?.id === "rc-history-title");
  await tab(done, "Arena Pass");
  await done.locator("#pass-body .rp-archived").getByRole("button", { name: "Open The Collection" }).click();
  await done.locator("#page-collection:not([hidden]) .rc-case").first().waitFor();
  // Part way through is told apart from completed, and from never having had a season.
  for (const [student, wanted] of [[students.main, /Ascent is archived[\s\S]*You finished at tier 4 of 10 with 320 XP/u], [outsider, /No circuit yet/u]]) {
    const view = await open("webkit", student, { width: 390, height: 844 });
    await arena(view);
    await dismissReveal(view);
    await tab(view, "Arena Pass");
    assert.match(await view.locator("#pass-body").textContent(), wanted);
    await view.context().close();
  }

  // ---------- a second season: the run carries over and says so ----------
  const nextKey = `${key}-next`;
  const next = await ok(await post(admin, "/api/staff/rise/seasons", { key: nextKey, title: "Next Season", contract: "weekly", synthetic: true, weeks: weeksJson(10) }), 201);
  const inNext = async (name, extra = {}) => ok(await post(admin, "/api/staff/rise/season", { action: name, seasonId: next.seasonId, ...extra }));
  const nextSeason = async () => (await ok(await call(admin, "/api/staff/rise"))).overview.seasons.find((item) => item.id === next.seasonId);
  const nextUpload = async (kind, rows) => {
    const csv = `${[HEADERS[kind], ...rows].map((row) => row.join(",")).join("\n")}\n`;
    const { preview } = await ok(await post(admin, "/api/staff/rise/imports/preview", { seasonId: next.seasonId, kind, mode: "patch", weeks: [], csv }));
    const { result } = await ok(await post(admin, "/api/staff/rise/imports/commit", { previewId: preview.previewId, acknowledgedUnmatched: 0, reason: null }));
    if (result.remaining > 0) await inNext("process");
  };
  await nextUpload("roster", [[nextKey, students.finisher.ref, students.finisher.username, 1, ""]]);
  await inNext("status", { revision: (await nextSeason()).revision, status: "open" });
  await nextUpload("weekly", [[nextKey, 1, students.finisher.ref, 5, 5, 0, 0, "complete", ""]]);
  const ready = await inNext("readiness", { week: 1 });
  await inNext("finalize", { revision: ready.revision, week: 1, expectedIncomplete: ready.incomplete });
  for (let i = 0; i < 20 && (await nextSeason()).queued > 0; i += 1) await inNext("process");
  await done.reload();
  await arena(done);
  await dismissReveal(done);
  data = await mine(done);
  assert.equal(data.progress.momentum.current, 8, "seven carried weeks and one new one");
  assert.match(await done.locator("#arena-body .rs-carried").textContent(), /Includes 7 weeks carried over/u);
  await capture(done, "mobile-carried-momentum");

  // ---------- switches: reveals off, then Rise off entirely ----------
  psql("select app_private.operator_set_feature_flag('rise_notifications', false);");
  await done.reload();
  await arena(done);
  assert.deepEqual((await mine(done)).receipts, []);
  psql("select app_private.operator_set_feature_flag('rise_student_view', false);");
  await done.reload();
  await done.waitForFunction(() => document.documentElement.dataset.appReady === "true" && document.documentElement.dataset.session === "student");
  await done.waitForTimeout(800);
  assert.equal(await done.locator("#rise-nav").isVisible(), false);
  assert.equal(await done.locator("#page-leaderboard").isVisible(), true, "the existing app is where it was");
  assert.equal(await done.locator("#page-arena").isVisible(), false);
  assert.deepEqual(await mine(done), { state: "unavailable" });
  await done.locator(".nav-link[data-page=avatar]").click();
  assert.equal(await done.locator("#rise-gear").isVisible(), false);
  await capture(done, "mobile-rise-off");
  await done.context().close();

  // The public page never asks about Rise.
  const anonymous = await browsers.webkit.newContext({ ignoreHTTPSErrors: true });
  const publicPage = await anonymous.newPage();
  const asked = [];
  publicPage.on("request", (request) => { if (/\/api\/me\/|assets\/rise\//u.test(request.url())) asked.push(request.url()); });
  await publicPage.goto(`${SITE}/`);
  await publicPage.waitForFunction(() => document.documentElement.dataset.appReady === "true");
  assert.equal(await publicPage.locator("#rise-nav").isVisible(), false);
  assert.deepEqual(asked, [], "no private call and no season art for a visitor");
  await anonymous.close();

  assert.deepEqual(errors, []);
});
