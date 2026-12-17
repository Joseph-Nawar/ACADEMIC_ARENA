// Release 2 in the REAL application: the production build served by Pages, the real BFF, the local Supabase stack and
// fictional accounts (an AAL2 moderator, an AAL2 administrator and three students). A Chromium browser drives the student
// and Staff Desk screens through the full contribution and staff-recognition flows, including the feature rollback that
// must keep a recipient's removal controls. Set AA_R2_SHOTS=<absolute dir outside the repo> to also write screenshots
// and short screen recordings for owner review. Fictional data only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import * as OTPAuth from "otpauth";
import { api, createIdentity, json, local, setFictionalAccountRole } from "./bff-fixtures.mjs";
import { call, staffSession, studentSession } from "./m3-helpers.mjs";

const SHOTS = process.env.AA_R2_SHOTS;
if (SHOTS && !path.isAbsolute(SHOTS)) throw new Error("AA_R2_SHOTS must be an absolute path");
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SITE = new URL(local.pagesUrl).origin;
const cli = (args) => execFileSync(process.execPath, ["scripts/student-accounts.mjs", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const feature = (name, value) => cli(["features", "--target", "local", "--set", `${name}=${value}`]);
const sql = (statement) => execFileSync("npx", ["--no-install", "supabase", "db", "query", "--local", statement], { cwd: process.cwd(), env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"] });
const totpSecrets = new Map();
const sizes = { desktop: { width: 1280, height: 900 }, mobile: { width: 375, height: 812 } };
const ready = (page) => page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 15000 });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("Release 2 in the real app: contribution, moderation, recognition, prompts and rollback", async (context) => {
  const flags = ["recognition_intake", "notifications", "wins_composer_v2", "staff_recognition"];
  // student_sign_in is shared harness state (later test files rely on it), so it is left as the other files leave it.
  context.after(() => { for (const flag of flags) feature(flag, "off"); });
  feature("student_sign_in", "on");
  const admin = await staffSession(context, "live-admin", "admin");
  const mod = await staffSession(context, "live-mod", "moderator");
  const ben = await studentSession(context, "live-ben");
  const ana = await studentSession(context, "live-ana");
  const modUi = { identity: await createIdentity(context, "live-modui"), staff: true };
  setFictionalAccountRole(modUi.identity.accountId, "moderator");
  const cy = await studentSession(context, "live-cy");
  const dee = await studentSession(context, "live-dee");
  const quietStudent = await studentSession(context, "live-quiet");
  for (const [session, name] of [[ben, "Ben Fictional"], [ana, "Ana Fictional"], [cy, "Cy Fictional"], [dee, "Dee Fictional"], [quietStudent, "Quinn Fictional"]]) {
    assert.equal((await call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: session.identity.username, publicName: name } })).status, 200);
    sql(`update app_private.accounts set force_password_change = false where id = '${session.identity.accountId}'`);
  }
  sql(`update app_private.accounts set force_password_change = false where id = '${modUi.identity.accountId}'`);
  for (const flag of flags) feature(flag, "on");

  const browser = await chromium.launch();
  context.after(() => browser.close());
  let shotNo = 0;
  // Signs in through the real login form (and, for staff, the real authenticator step), exactly as a person would.
  const open = async (person, size = "desktop", { video = false } = {}) => {
    const ctx = await browser.newContext({ viewport: sizes[size], ...(video && SHOTS ? { recordVideo: { dir: path.join(SHOTS, "recordings"), size: sizes[size] } } : {}) });
    await ctx.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
    const identity = person.identity ?? person;
    await page.goto(`${SITE}/`);
    await ready(page);
    await page.click("#account-entry");
    await page.fill("#login-username", identity.username);
    await page.fill("#login-password", identity.password);
    await page.click("#login-form button[type=submit]");
    if (person.staff) {
      await page.locator("#mfa-panel").waitFor({ state: "visible", timeout: 15000 });
      if (await page.locator("#mfa-enroll-form").isVisible()) {
        await page.locator("#mfa-enroll-form button").click();
        await page.locator("#mfa-secret").waitFor({ state: "visible" });
        totpSecrets.set(identity.username, (await page.locator("#mfa-secret").textContent()).trim());
      }
      const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(totpSecrets.get(identity.username)) }).generate();
      await page.fill("#mfa-code", code);
      await page.locator("#mfa-code-form button[type=submit]").click();
      await page.waitForFunction(() => document.documentElement.dataset.session === "staff" && document.getElementById("mfa-panel").hidden, null, { timeout: 15000 });
    } else {
      await page.waitForFunction(() => document.documentElement.dataset.session === "student", null, { timeout: 15000 });
    }
    await page.keyboard.press("Escape");
    return { ctx, page, errors };
  };
  const shot = async (page, name, size, selector) => {
    if (!SHOTS) return;
    const file = path.join(SHOTS, `${String(++shotNo).padStart(2, "0")}-${size}-${name}.png`);
    if (selector) await page.locator(selector).first().screenshot({ path: file }); else await page.screenshot({ path: file });
  };
  const goWins = async (page, query = "") => { await page.goto(`${SITE}/?page=wins${query}`); await ready(page); await page.locator("#wins-feed").waitFor(); };
  const staffDesk = async (page) => { await page.goto(`${SITE}/`); await ready(page); await page.locator("#staff-nav").waitFor({ state: "visible" }); await page.locator("#staff-nav").evaluate((el) => el.click()); };

  for (const size of ["desktop", "mobile"]) {
    const recorded = size === "desktop";
    // ---- Weekly prompt: scheduled in the Staff Desk, shown to students.
    const staff = await open(modUi, size, { video: recorded });
    // The desk loads the schedule both on sign-in and on opening; a late answer redraws the list and
    // closes an open editor, so act only once every schedule request has finished.
    const loading = new Set();
    let answered = 0;
    const schedule = (request) => new URL(request.url()).pathname === "/api/staff/prompts" && request.method() === "GET";
    staff.page.on("request", (request) => { if (schedule(request)) loading.add(request); });
    for (const event of ["requestfinished", "requestfailed"]) staff.page.on(event, (request) => { if (schedule(request)) { loading.delete(request); answered += 1; } });
    await staffDesk(staff.page);
    await staff.page.locator("#prompts-schedule .sw-week").first().waitFor();
    for (let quiet = 0, tries = 0; quiet < 5; tries += 1) {
      assert.ok(tries < 150, "the prompt schedule finishes loading");
      await staff.page.waitForTimeout(100);
      quiet = loading.size === 0 && answered > 0 ? quiet + 1 : 0;
    }
    const week = staff.page.locator("#prompts-schedule .sw-week").first();
    await week.getByRole("button", { name: /Change the prompt/ }).click();
    await week.locator("select").selectOption("finally_understood");
    await week.getByRole("button", { name: "SCHEDULE" }).click();
    await staff.page.waitForFunction(() => document.querySelector("#prompts-schedule .sw-week .staff-state")?.textContent === "Scheduled");
    await shot(staff.page, "staff-prompt-scheduled", size, "#staff-prompts");

    // ---- Student: banner, composer with live preview, sent.
    const who = size === "desktop" ? ben : cy;
    const student = await open(who, size, { video: recorded });
    await goWins(student.page);
    await student.page.locator("#wins-prompt").waitFor({ state: "visible" });
    assert.match(await student.page.locator("#wins-prompt-text").textContent(), /finally understood/);
    await shot(student.page, "feed-with-prompt-banner", size);
    await student.page.locator("#wins-prompt-go").click();
    await student.page.locator("#cv2-text").waitFor();
    const note = size === "desktop" ? "Recursion finally clicked after I drew the call stack." : "Closures made sense today.";
    await student.page.locator("#cv2-text").fill(note);
    assert.match(await student.page.locator(".cv2-prev-card .win-note").textContent(), new RegExp(note.slice(0, 12)));
    if (size === "mobile") {
      // A short viewport stands in for the on-screen keyboard: the primary action must stay reachable.
      await student.page.setViewportSize({ width: 375, height: 420 });
      await student.page.locator("#cv2-text").focus();
      const box = await student.page.getByRole("button", { name: /CHECK IT/ }).boundingBox();
      assert.ok(box && box.y + box.height <= 420 + 1, "the main action stays inside the viewport with the keyboard open");
      await student.page.setViewportSize(sizes.mobile);
    }
    await shot(student.page, "composer-description-live-preview", size);
    await student.page.getByRole("button", { name: /CHECK IT/ }).click();
    await shot(student.page, "composer-review", size);
    await student.page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await student.page.locator(".cv2-sent").waitFor();
    await shot(student.page, "submission-sent", size);
    await student.page.getByRole("button", { name: "DONE" }).click();
    assert.equal(await noOverflow(student.page), true, `${size}: no horizontal overflow`);
    assert.equal(JSON.stringify(await (await api("/api/public/campus-wins")).json()).includes(note), false, "the pending description is not public");

    // ---- Staff Desk: the pending description, then approval.
    await staffDesk(staff.page);
    const row = staff.page.locator(`#moderation-list .sw-row:has(.sw-author:text-is("${size === "desktop" ? "Ben Fictional" : "Cy Fictional"}"))`);
    await row.waitFor();
    assert.equal(await row.locator(".sw-desc").textContent(), note);
    await shot(staff.page, "staff-pending-queue", size);
    await row.getByRole("button", { name: "APPROVE", exact: true }).click();
    await staff.page.waitForFunction(() => /approved|published/i.test(document.getElementById("staff-status")?.textContent || ""));
    await goWins(student.page);
    await student.page.locator("#wins-feed .win-note", { hasText: note }).first().waitFor();
    await shot(student.page, "approved-description-in-feed", size);
    await student.ctx.close();
    {
      const recipientSession = size === "desktop" ? ana : dee;
      const recipientName = size === "desktop" ? "Ana" : "Dee";
      // ---- Staff recognition: create, student invitation, accept, public card, withdraw.
      await staffDesk(staff.page);
      await staff.page.locator("#recog-search").fill(recipientName);
      await staff.page.locator("#recog-results [role=option]").first().click();
      await staff.page.locator(".sw-template", { hasText: "Great effort" }).click();
      await staff.page.locator("#recog-note").fill("Thank you for helping the group in the lab.");
      await shot(staff.page, "staff-recognition-preview", size, "#staff-recognize");
      await staff.page.locator("#recog-review").click();
      await staff.page.locator("#recog-confirm").waitFor({ state: "visible" });
      await shot(staff.page, "staff-recognition-confirm", size, "#staff-recognize");
      await staff.page.locator("#recog-send").click();
      const created = staff.page.locator("#recog-history .sw-rec-row", { hasText: `${recipientName} Fictional` }).filter({ hasText: "Great effort" });
      await created.first().waitFor();
      assert.match(await created.first().textContent(), /Invited/);
      assert.equal(JSON.stringify(await (await api("/api/public/campus-wins?source=staff")).json()).includes("Thank you for helping"), false, "an invitation is never public");

      const recipient = await open(recipientSession, size);
      await goWins(recipient.page);
      await recipient.page.locator('#wins-view [data-view="mine"]').click();
      await recipient.page.locator('#mine-recognitions .mine-invite[data-state="invited"]').waitFor();
      await shot(recipient.page, "recipient-invitation", size);
      await recipient.page.getByRole("button", { name: /Accept recognition/ }).click();
      await recipient.page.locator('#mine-recognitions .mine-invite[data-state="accepted"]').waitFor();
      await shot(recipient.page, "recognition-accepted", size);
      await recipient.page.locator('#wins-view [data-view="feed"]').click();
      await recipient.page.locator('#wins-source [data-source="staff"]').click();
      await recipient.page.locator('#wins-feed .win-post[data-source="staff"]').first().waitFor();
      await recipient.page.waitForFunction(() => !document.querySelector('#wins-feed .win-post:not([data-source="staff"])'), null, { timeout: 15000 });
      await shot(recipient.page, "accepted-recognition-in-feed", size);
      // Staff withdrawal removes it.
      await staffDesk(staff.page);
      staff.page.once("dialog", (dialog) => void dialog.accept());
      await staff.page.getByRole("button", { name: `Withdraw Great effort for ${recipientName} Fictional` }).click();
      await created.first().locator(".staff-state", { hasText: "Withdrawn" }).waitFor();
      await shot(staff.page, "staff-recognition-withdrawn", size, "#staff-recognize");
      assert.equal((await (await api("/api/public/campus-wins?source=staff")).json()).posts?.length ?? 0, 0, "withdrawn: gone from the feed");
      await staff.ctx.close();

      // ---- Rollback: accepted recognition survives a feature switch-off with its removal control.
      const again = await json(await call(mod, "/api/staff/recognitions", { method: "POST", body: {
        studentId: (await json(await call(mod, `/api/staff/recognitions/students?q=${recipientName}`))).students[0].id, type: "staff_teamwork", requestKey: crypto.randomUUID() } }));
      assert.equal((await call(recipientSession, `/api/me/recognitions/${again.id}/accept`, { method: "POST", body: {} })).status, 200);
      feature("wins_composer_v2", "off");
      feature("staff_recognition", "off");
      const paused = await open(recipientSession, size);
      await goWins(paused.page);
      assert.equal(await paused.page.locator("#wins-prompt").isVisible(), false, "no Release 2 controls while off");
      assert.equal(await paused.page.locator('#wins-source [data-source="staff"]').count(), 0);
      await paused.page.locator('#wins-view [data-view="mine"]').click();
      await paused.page.locator("#mine-recognitions").waitFor();
      assert.match(await paused.page.locator("#mine-recognitions").textContent(), /paused/);
      assert.equal(await paused.page.locator('#mine-recognitions .mine-invite[data-state="invited"]').count(), 0);
      await shot(paused.page, "feature-off-privacy-controls-kept", size);
      await paused.page.getByRole("button", { name: /Remove from Campus Wins/ }).click();
      await paused.page.getByRole("button", { name: "YES, REMOVE IT" }).click();
      await paused.page.waitForFunction(() => !document.getElementById("mine-recognitions"));
      assert.equal((await json(await call(recipientSession, "/api/me/recognitions"))).items.length, 0);
      feature("wins_composer_v2", "on");
      feature("staff_recognition", "on");
      assert.equal((await (await api("/api/public/campus-wins?source=staff")).json()).posts?.length ?? 0, 0, "a removed recognition never returns when the feature is switched back on");
      // A student with no recognition history sees nothing about it while the feature is off.
      feature("staff_recognition", "off");
      const quiet = await open(quietStudent, size);
      await goWins(quiet.page);
      await quiet.page.locator('#wins-view [data-view="mine"]').click();
      await quiet.page.locator("#wins-mine .mine-block").first().waitFor();
      assert.equal(await quiet.page.locator("#mine-recognitions").count(), 0, "no recognition block without history");
      feature("staff_recognition", "on");
      await paused.ctx.close();
      await quiet.ctx.close();
      await recipient.ctx.close();
    }
  }
});
