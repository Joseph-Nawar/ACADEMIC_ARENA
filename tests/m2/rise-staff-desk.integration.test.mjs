// The Rise section of the Staff Desk in the real application: production build, real BFF, local stack, fictional
// accounts, driven in Chromium through the real sign-in and authenticator step. Covers the whole staff workflow,
// desktop and 375 px, Axe, keyboard confirmation and the switched-off state.
// Set AA_RISE_SHOTS=<absolute dir> to also write screenshots.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { chromium, webkit } from "playwright";
import * as OTPAuth from "otpauth";
import { createIdentity, setFictionalAccountRole } from "./bff-fixtures.mjs";
import { psql, setRiseFlags } from "./rise-fixtures.mjs";
import { serveHttps } from "./rise-https.mjs";

const SHOTS = process.env.AA_RISE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const sizes = { desktop: { width: 1280, height: 900 }, mobile: { width: 375, height: 812 } };
const csv = (header, rows) => Buffer.from(`${[header, ...rows].map((row) => row.join(",")).join("\n")}\n`);
const WEEKLY = ["season_id", "teaching_week", "student_ref", "attended_count", "eligible_count", "excused_count", "cancelled_count", "completeness", "correction_reason"];

for (const [engine, launcher, port] of [["chromium", chromium, 8798], ["webkit", webkit, 8799]]) {
test(`Rise Staff Desk (${engine}): season, imports, finalising, correction and closing in the browser`, async (context) => {
  const key = `desk-${engine.slice(0, 2)}-${Date.now().toString(36)}`;
  context.after(() => {
    psql(`update app_private.rise_seasons set status = 'closed' where season_key = '${key}' and status = 'open';`);
    setRiseFlags(false);
  });
  setRiseFlags(true);
  // Closed first, so a failure is reported instead of leaving the process waiting on an open browser.
  let browser = null;
  context.after(() => browser?.close());
  const person = async (label, role) => {
    const identity = await createIdentity(context, label);
    setFictionalAccountRole(identity.accountId, role);
    psql(`update app_private.accounts set force_password_change = false where id = '${identity.accountId}';`);
    return identity;
  };
  const admin = await person("desk-admin", "admin");
  const publisher = await person("desk-publisher", "publisher");
  const students = [await person("desk-one", "student"), await person("desk-two", "student")];
  browser = await launcher.launch();
  const SITE = await serveHttps(context, port);

  const errors = [];
  const signIn = async (identity, size) => {
    const ctx = await browser.newContext({ viewport: sizes[size], reducedMotion: "reduce", acceptDownloads: true, ignoreHTTPSErrors: true });
    await ctx.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
    const page = await ctx.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text()); });
    await page.goto(`${SITE}/`);
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true");
    await page.click("#account-entry");
    await page.fill("#login-username", identity.username);
    await page.fill("#login-password", identity.password);
    await page.click("#login-form button[type=submit]");
    await page.locator("#mfa-panel").waitFor({ state: "visible" });
    await page.locator("#mfa-enroll-form button").click();
    await page.locator("#mfa-secret").waitFor({ state: "visible" });
    const secret = (await page.locator("#mfa-secret").textContent()).trim();
    await page.fill("#mfa-code", new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate());
    await page.locator("#mfa-code-form button[type=submit]").click();
    await page.waitForFunction(() => document.documentElement.dataset.session === "staff" && document.getElementById("mfa-panel").hidden);
    await page.keyboard.press("Escape");
    await page.locator("#staff-nav").evaluate((node) => node.click());
    return page;
  };
  let shot = 0;
  const capture = async (page, name) => {
    if (!SHOTS) return;
    const before = errors.length;
    await page.locator("#staff-rise").screenshot({ path: path.join(SHOTS, `${engine}-${String(++shot).padStart(2, "0")}-${name}.png`) });
    await page.waitForTimeout(100);
    // WebKit refuses the style the screenshot tool itself injects. Only that message, only from this call.
    errors.splice(before, errors.length - before, ...errors.slice(before).filter((text) => !/^Refused to apply a stylesheet/u.test(text)));
  };
  const accessible = async (page, label) => {
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => (await globalThis.axe.run(document.getElementById("staff-rise"),
      { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`));
    assert.deepEqual(violations, [], `Axe: ${label}`);
    const overflow = await page.evaluate(() => [...document.querySelectorAll("#staff-rise *")]
      .filter((node) => node.getBoundingClientRect().right > window.innerWidth + 1).map((node) => node.id || node.tagName));
    assert.deepEqual(overflow, [], `nothing overflows: ${label}`);
    const small = await page.evaluate(() => [...document.querySelectorAll("#staff-rise button, #staff-rise select, #staff-rise summary")]
      .filter((node) => node.offsetParent && node.getBoundingClientRect().height < 43.5).map((node) => node.textContent.slice(0, 30)));
    assert.deepEqual(small, [], `touch targets: ${label}`);
  };

  const page = await signIn(admin, "desktop");
  const said = (pattern) => page.locator("#rise-status").filter({ hasText: pattern }).waitFor();
  const press = (name) => page.locator("#staff-rise").getByRole("button", { name, exact: true }).click();
  await page.locator("#staff-rise").waitFor({ state: "visible" });
  assert.match(await page.locator("#rise-switches").textContent(), /import on, progression on/u);

  await page.click("#rise-new summary");
  await press("CREATE SEASON");
  await said(/Give a short code/u);
  await page.fill("#rise-new-key", key);
  await page.fill("#rise-new-title", "Desk Walkthrough");
  await page.fill("#rise-new-weeks", "4");
  await page.fill("#rise-new-breaks", "4");
  await capture(page, "desktop-new-season");
  await press("CREATE SEASON");
  await said(/Season created/u);

  const upload = async (kind, buffer) => {
    await page.selectOption("#rise-kind", kind);
    await page.setInputFiles("#rise-file", { name: `${kind}.csv`, mimeType: "text/csv", buffer });
    await press("PREVIEW");
    await page.locator("#rise-preview").waitFor({ state: "visible" });
  };
  const commit = async () => {
    await press("COMMIT THESE CHANGES");
    await said(/Saved|Nothing changed/u);
  };

  // A draft season offers no attendance upload yet.
  assert.deepEqual(await page.locator("#rise-kind option").evaluateAll((list) => list.map((o) => o.value)), ["roster"]);
  const download = page.waitForEvent("download");
  await press("DOWNLOAD TEMPLATE");
  const file = await download;
  assert.equal(file.suggestedFilename(), "rise-roster-v1.csv");
  assert.equal(readFileSync(await file.path(), "utf8"), "season_id,student_ref,username,from_week,to_week\n");

  // A draft season's calendar can still be changed.
  await page.click("#rise-weeks-block summary");
  await page.fill("#rise-edit-breaks", "3-4");
  await press("SAVE WEEKS");
  await said(/Teaching weeks saved/u);
  assert.match(await page.locator("#rise-weeks li").nth(2).textContent(), /break/u);
  await page.fill("#rise-edit-breaks", "4");
  await press("SAVE WEEKS");
  await page.waitForFunction(() => /teaching/u.test(document.querySelectorAll("#rise-weeks li")[2]?.textContent ?? ""));
  await accessible(page, "draft");
  await page.click("#rise-weeks-block summary");

  await upload("roster", Buffer.from("wrong,header\n"));
  await said(/Fix the file/u);
  await upload("roster", csv(["season_id", "student_ref", "username", "from_week", "to_week"],
    [[key, `${key}-a`, students[0].username, "1", ""], [key, `${key}-b`, students[1].username, "1", ""], [key, `${key}-c`, "nobody.here", "1", ""]]));
  assert.match(await page.locator("#rise-preview").textContent(), /No student account has that username/u);
  assert.equal(await page.locator("#rise-preview button").count(), 0, "a file with errors cannot be committed");
  await capture(page, "desktop-row-errors");
  await upload("roster", csv(["season_id", "student_ref", "username", "from_week", "to_week"],
    [[key, `${key}-a`, students[0].username, "1", ""], [key, `${key}-b`, students[1].username, "1", ""]]));
  await commit();

  // Opening takes two presses, and works from the keyboard.
  const opener = page.getByRole("button", { name: "Open season", exact: true });
  await opener.focus();
  await page.keyboard.press("Enter");
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Confirm: open Desk Walkthrough/u);
  await capture(page, "desktop-confirm-open");
  await page.keyboard.press("Enter");
  await said(/Saved and processed/u);

  const weekly = (rows) => csv(WEEKLY, rows.map(([week, ref, attended, reason = ""]) => [key, week, `${key}-${ref}`, attended, "5", "0", "0", "complete", reason]));
  await upload("weekly", weekly([[1, "a", "5"], [1, "b", "3"], [1, "zz", "5"]]));
  await press("COMMIT THESE CHANGES");
  await said(/Tick the box/u);
  await capture(page, "desktop-preview-unmatched");
  await page.locator("#rise-preview input[type=checkbox]").check();
  await commit();

  await page.click("#rise-weeks-block summary");
  await press("Check week 1");
  await press("Finalise week 1");
  await capture(page, "desktop-finalise-confirm");
  await press("Confirm: finalise; 0 stay pending");
  await said(/Saved and processed/u);
  assert.match(await page.locator("#rise-weeks li").first().textContent(), /finalised/u);
  assert.match(await page.locator("#rise-tiers").textContent(), /Students per tier/u);

  await upload("weekly", weekly([[1, "b", "5", "late_evidence"]]));
  assert.match(await page.locator("#rise-preview").textContent(), /1 corrected/u);
  await press("COMMIT THESE CHANGES");
  await said(/Choose a reason/u);
  await page.selectOption("#rise-reason", "late_evidence");
  await capture(page, "desktop-correction");
  await commit();

  await page.click("#staff-rise summary:has-text('Import history')");
  await page.click("#staff-rise summary:has-text('Progression policy')");
  assert.match(await page.locator("#rise-history").textContent(), /correction: Late evidence/u);
  assert.match(await page.locator("#rise-policy").textContent(), /Real seasons cannot open/u);
  const shown = await page.locator("#staff-rise").textContent();
  for (const student of students) assert.ok(!shown.includes(student.username), "no student username is displayed after import");
  await accessible(page, "desktop");
  await capture(page, "desktop-overview");

  // A publisher on a phone can load data but not configure.
  const phone = await signIn(publisher, "mobile");
  await phone.locator("#staff-rise").waitFor({ state: "visible" });
  await phone.selectOption("#rise-season", { label: "Desk Walkthrough (open)" });
  assert.equal(await phone.locator("#rise-new").isVisible(), false);
  assert.equal(await phone.locator("#rise-weeks-block").isVisible(), false);
  assert.equal(await phone.getByRole("button", { name: "Close season" }).count(), 0);
  assert.deepEqual(await phone.locator("#rise-kind option").evaluateAll((list) => list.map((o) => o.value)), ["weekly", "activities"]);
  await phone.selectOption("#rise-mode", "replace");
  await phone.locator("#rise-scope-field").waitFor({ state: "visible" });
  await accessible(phone, "mobile");
  await capture(phone, "mobile-publisher");

  for (const [label, confirm, after] of [["Close season", /^Confirm: close/u, "Archive season"], ["Archive season", /^Confirm: archive/u, ""]]) {
    await press(label);
    await page.locator("#staff-rise").getByRole("button", { name: confirm }).click();
    // Wait for the screen that follows, not for the previous status message.
    if (after) await page.locator("#staff-rise").getByRole("button", { name: after, exact: true }).waitFor();
    else await page.locator("#rise-import-block").waitFor({ state: "hidden" });
  }
  assert.equal(await page.locator("#rise-import-block").isVisible(), false, "an archived season takes no more files");
  await accessible(page, "archived");

  // Switched off, the section is not there at all.
  setRiseFlags(false);
  await page.click("#rise-reload");
  await page.locator("#staff-rise").waitFor({ state: "hidden" });
  assert.deepEqual(errors, [], "no page or CSP errors");
});
}
