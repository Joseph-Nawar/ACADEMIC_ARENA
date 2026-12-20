// Campus Wins Release 2, Staff Desk (moderation queue, staff recognition, weekly prompts, teaching terms, limits, engagement).
// Scripted BFF of campus-wins-v2-harness.mjs (staffR2* block); fictional data only. Set AA_SHOTS=1 to write screenshots to .demo-shots/.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, install, ready, staffR2Id, staffR2Install, staffR2Monday, staffR2State, staffR2Win, STAFF_R2_ADMIN, STAFF_R2_FLAGS, STAFF_R2_MODERATOR, STAFF_R2_PUBLISHER } from "./campus-wins-v2-harness.mjs";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const VIEWPORTS = { desktop: { width: 1280, height: 900 }, tablet: { width: 768, height: 1024 }, mobile: { width: 375, height: 812 } };
const MOD = "/api/staff/campus-wins/";
const moderationPath = (n) => `${MOD}${staffR2Id(n)}/moderation`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function start(browser, baseUrl, { session = STAFF_R2_ADMIN, flags = STAFF_R2_FLAGS, viewport = VIEWPORTS.desktop, state = staffR2State(), reducedMotion = "no-preference" } = {}) {
  const s = createServer({ session, features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: flags } });
  staffR2Install(s, state);
  const errors = [];
  const context = await browser.newContext({ viewport, reducedMotion });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  await install(page, s);
  await page.goto(baseUrl + "/");
  await ready(page);
  await page.locator("#staff-nav").waitFor({ state: "visible" });
  // Activate through the DOM: WebKit reports the root element as intercepting a pointer click on the scrolled mobile nav.
  await page.locator("#staff-nav").evaluate((el) => el.click());
  return { page, context, errors, s, state };
}

async function shot(page, root, name, selector) {
  if (!process.env.AA_SHOTS || !root) return;
  const path = join(root, ".demo-shots", `staff-r2-${name}.png`);
  if (selector) await page.locator(selector).screenshot({ path }); else await page.screenshot({ path, fullPage: true });
}

const FINDINGS = new Set();
async function axe(page, label, include) {
  await page.evaluate(AXE);
  const result = await page.evaluate(async (scope) => window.axe.run({ include: [[scope]] }, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }, resultTypes: ["violations"],
  }), include);
  for (const v of result.violations) {
    FINDINGS.add(`${label}: ${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")} :: ${(v.nodes[0].any[0]?.message || v.nodes[0].failureSummary || "").split("\n")[0]}`);
  }
}

const noOverflow = (page, label) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1).then((ok) => assert.ok(ok, `${label}: no horizontal overflow`));
const rowOf = (page, author) => page.locator(`#moderation-list .sw-row:has(.sw-author:text-is("${author}"))`);
const authors = (page) => page.locator("#moderation-list .sw-row .sw-author").allTextContents();
const posts = (state, path) => state.calls.filter((c) => c.method === "POST" && c.path === path);
const statusText = (page) => page.locator("#staff-status").textContent();
const waitStatus = (page, pattern) => page.waitForFunction((source) => new RegExp(source).test(document.getElementById("staff-status").textContent), pattern.source);
const activeId = (page) => page.evaluate(() => document.activeElement?.dataset?.id || "");

// ---------------------------------------------------------------------------------------------------------------------
async function queueSummaryAndFilters(browser, baseUrl, root) {
  const { page, context, errors } = await start(browser, baseUrl);
  await page.locator("#moderation-list .sw-row").first().waitFor();
  // Summary strip.
  const tiles = await page.locator("#mod-summary li").evaluateAll((items) => Object.fromEntries(items.map((li) => [li.querySelector(".sw-tile-label").textContent, li.querySelector(".sw-tile-value").textContent])));
  assert.deepEqual(tiles, { Waiting: "5", "Oldest wait": "10 h", "Median turnaround": "3.5 h", "Decided in 7 days": "12" });
  // Oldest first, with a count.
  assert.deepEqual(await authors(page), ["Fictional Omar", "Fictional Amira", "Fictional Karim", "Fictional Layla", "Fictional Salma"]);
  assert.equal(await page.locator("#mod-count").textContent(), "Showing 5 of 5");
  // Each row: accurate card preview (catalogue title/icon), full description, prompt, author, time, template, category.
  const omar = rowOf(page, "Fictional Omar");
  assert.equal(await omar.locator(".sw-card .sticker-text").textContent(), "BETTER TOGETHER!");
  assert.equal(await omar.locator(".sw-card .sticker-icon").textContent(), "✦");
  assert.equal(await omar.locator(".sw-card .win-sticker").getAttribute("data-theme"), "mint");
  assert.equal(await omar.locator(".sw-desc").textContent(), "Walked a classmate through pointers.");
  const facts = await omar.locator(".sw-facts > div").evaluateAll((items) => Object.fromEntries(items.map((item) => [item.querySelector("dt").textContent, item.querySelector("dd").textContent])));
  assert.match(facts.Submitted, /^10 h ago · /);
  assert.equal(facts.Template, "I helped a classmate");
  assert.equal(facts.Category, "Helping classmates");
  const amira = rowOf(page, "Fictional Amira");
  assert.equal(await amira.locator(".sw-facts").textContent().then((t) => /Prompt answeredWhat clicked for you this week\?/.test(t)), true);
  assert.equal(await rowOf(page, "Fictional Karim").locator(".sw-desc").textContent(), "No description.");
  // "Approve without description" only where there is a description.
  const bare = await page.locator("#moderation-list .sw-row").evaluateAll((rows) => rows.map((row) => [row.querySelector(".sw-author").textContent, Boolean(row.querySelector(".sw-approve-bare"))]));
  assert.deepEqual(bare, [["Fictional Omar", true], ["Fictional Amira", true], ["Fictional Karim", false], ["Fictional Layla", true], ["Fictional Salma", false]]);
  // Nothing in the queue is a bulk action.
  assert.equal(await page.locator("#staff-moderation").getByRole("button", { name: /all|bulk|every/i }).filter({ hasNotText: /all categories|all sources/i }).count(), 0, "no bulk approval anywhere");
  // Private feedback is said up front.
  assert.match(await page.locator("#staff-moderation > .staff-note").textContent(), /private feedback to the student/);
  await shot(page, root, "queue-desktop");

  // Filters: source and category.
  assert.deepEqual(await page.locator("#mod-source button").allTextContents(), ["All sources", "Student", "Automatic celebration", "Staff recognition"]);
  const categories = await page.locator("#mod-category button").allTextContents();
  assert.deepEqual(categories, ["All categories", "Academic (1)", "Projects (1)", "Competitions (1)", "Career (1)", "Helping classmates (1)"]);
  await page.locator("#mod-category button", { hasText: "Career" }).click();
  assert.deepEqual(await authors(page), ["Fictional Salma"]);
  assert.equal(await page.locator("#mod-category button.current").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#mod-count").textContent(), "Showing 1 of 5");
  await page.locator("#mod-source button", { hasText: "Staff recognition" }).click();
  assert.match(await page.locator("#moderation-list .sw-empty").textContent(), /No items match these filters/);
  await page.locator("#moderation-list .sw-empty button", { hasText: "CLEAR FILTERS" }).click();
  assert.equal(await page.locator("#moderation-list .sw-row").count(), 5);
  await page.locator("#mod-source button", { hasText: "Student" }).click();
  assert.equal(await page.locator("#moderation-list .sw-row").count(), 5);
  await page.locator("#mod-source button", { hasText: "Automatic celebration" }).click();
  assert.equal(await page.locator("#moderation-list .sw-row").count(), 0);
  assert.deepEqual(errors, []);
  await context.close();

  // Mobile layout of the same queue.
  const mobile = await start(browser, baseUrl, { viewport: VIEWPORTS.mobile });
  await mobile.page.locator("#moderation-list .sw-row").first().waitFor();
  await noOverflow(mobile.page, "queue mobile");
  await shot(mobile.page, root, "queue-mobile", "#staff-moderation");
  assert.deepEqual(mobile.errors, []);
  await mobile.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function decisions(browser, baseUrl, root) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  await page.locator("#moderation-list .sw-row").first().waitFor();
  // Approve (the oldest): request, removal, announcement, focus on the next row, summary refreshed.
  await rowOf(page, "Fictional Omar").getByRole("button", { name: "APPROVE", exact: true }).click();
  await waitStatus(page, /Approved\./);
  assert.deepEqual(posts(state, moderationPath(4)).map((c) => c.body), [{ decision: "approved" }]);
  assert.deepEqual(await authors(page), ["Fictional Amira", "Fictional Karim", "Fictional Layla", "Fictional Salma"]);
  assert.equal(await activeId(page), staffR2Id(1), "focus moves to the next row");
  await page.waitForFunction(() => document.querySelector("#mod-summary li .sw-tile-value").textContent === "4");

  // Approve without the description.
  await rowOf(page, "Fictional Amira").getByRole("button", { name: "APPROVE WITHOUT DESCRIPTION" }).click();
  await waitStatus(page, /Approved without the description/);
  assert.deepEqual(posts(state, moderationPath(1)).map((c) => c.body), [{ decision: "approved", clearDescription: true }]);

  // Reject: the reason is required and private.
  const karim = rowOf(page, "Fictional Karim");
  await karim.getByRole("button", { name: "REJECT", exact: true }).click();
  const picker = karim.locator(".sw-picker");
  await picker.waitFor();
  assert.deepEqual(await picker.locator(".sw-reason").allTextContents(), ["Not a fit for Campus Wins", "Unclear", "Duplicate", "Other", "Contains private information", "Contains a link or contact detail", "Inappropriate"]);
  assert.match(await picker.locator(".sw-picker-note").textContent(), /private feedback.*never shown publicly/);
  assert.equal(await karim.getByRole("button", { name: "REJECT", exact: true }).getAttribute("aria-expanded"), "true");
  await shot(page, root, "reject-picker-desktop", "#moderation-list .sw-row:has(.sw-picker)");
  await picker.getByRole("button", { name: "CONFIRM REJECT" }).click();
  assert.match(await picker.locator(".sw-error").textContent(), /Choose a reason/);
  assert.equal(posts(state, moderationPath(2)).length, 0, "no request without a reason");
  await picker.getByLabel("Contains private information").check();
  await picker.getByRole("button", { name: "CONFIRM REJECT" }).click();
  await waitStatus(page, /Rejected\. The student sees the reason as private feedback/);
  assert.deepEqual(posts(state, moderationPath(2)).map((c) => c.body), [{ decision: "rejected", reason: "private_info" }]);
  assert.deepEqual(await authors(page), ["Fictional Layla", "Fictional Salma"]);
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function keyboard(browser, baseUrl) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  await page.locator("#moderation-list .sw-row").first().waitFor();
  assert.match(await page.locator("#mod-hint").textContent(), /J \/ K.*A approves.*R opens the reject reasons.*Every shortcut has a button/);
  // Rows are reachable by Tab (roving tabindex) and move with j/k and the arrows.
  await page.locator("#moderation-list .sw-row").first().focus();
  await page.keyboard.press("j");
  assert.equal(await activeId(page), staffR2Id(1));
  await page.keyboard.press("ArrowDown");
  assert.equal(await activeId(page), staffR2Id(2));
  await page.keyboard.press("k");
  assert.equal(await activeId(page), staffR2Id(1));
  await page.keyboard.press("ArrowUp");
  assert.equal(await activeId(page), staffR2Id(4));
  await page.keyboard.press("k");
  assert.equal(await activeId(page), staffR2Id(4), "does not wrap past the first row");
  // Modifiers never trigger a shortcut.
  for (const combo of ["Control+a", "Meta+a", "Alt+a", "Shift+J", "Control+j"]) await page.keyboard.press(combo);
  assert.equal(await activeId(page), staffR2Id(4));
  assert.equal(state.calls.filter((c) => c.path.endsWith("/moderation")).length, 0, "no decision from modified keys");
  // r opens the picker (focus on the first reason); typing in the picker is safe.
  await page.keyboard.press("r");
  const picker = page.locator("#moderation-list .sw-picker");
  await picker.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.type), "radio");
  await page.keyboard.press("a");
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  assert.equal(state.calls.filter((c) => c.path.endsWith("/moderation")).length, 0, "shortcuts do not fire from inside an input");
  assert.equal(await page.evaluate(() => document.activeElement.type), "radio");
  // Escape closes the picker and returns to the Reject button.
  await page.keyboard.press("Escape");
  assert.equal(await picker.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "REJECT");
  // a approves the focused row.
  await page.locator(`#moderation-list .sw-row[data-id="${staffR2Id(4)}"]`).focus();
  await page.keyboard.press("a");
  await waitStatus(page, /Approved\./);
  assert.deepEqual(posts(state, moderationPath(4)).map((c) => c.body), [{ decision: "approved" }]);
  assert.equal(await activeId(page), staffR2Id(1));
  // A text field elsewhere on the desk is not affected either: focus the filter chips and press a.
  await page.locator("#mod-source button").first().focus();
  await page.keyboard.press("a");
  assert.equal(posts(state, moderationPath(1)).length, 0, "shortcuts only act inside the list");
  // Approve is also reachable as a button with its shortcut announced.
  assert.equal(await page.locator(".sw-approve").first().getAttribute("aria-keyshortcuts"), "A");
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function concurrency(browser, baseUrl) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  await page.locator("#moderation-list .sw-row").first().waitFor();
  // Someone else already decided the first row (409 invalid_transition).
  state.conflict.add(staffR2Id(4));
  await rowOf(page, "Fictional Omar").getByRole("button", { name: "APPROVE", exact: true }).click();
  await waitStatus(page, /Already decided by someone else/);
  assert.deepEqual(await authors(page), ["Fictional Amira", "Fictional Karim", "Fictional Layla", "Fictional Salma"]);
  assert.equal(await activeId(page), staffR2Id(1), "focus goes to the next row");
  // Or it no longer exists (404 not_found).
  state.gone.add(staffR2Id(1));
  await rowOf(page, "Fictional Amira").getByRole("button", { name: "APPROVE", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll("#moderation-list .sw-row").length === 3);
  assert.match(await statusText(page), /Already decided by someone else/);
  assert.equal(await page.locator("#mod-count").textContent(), "Showing 3 of 3");
  // A real failure keeps the row, explains, and can be retried.
  state.failures[moderationPath(2)] = { status: 500, once: true };
  const karim = rowOf(page, "Fictional Karim");
  await karim.getByRole("button", { name: "APPROVE", exact: true }).click();
  await karim.locator(".sw-row-msg").filter({ hasText: "Nothing was changed" }).waitFor();
  assert.equal(await karim.getByRole("button", { name: "APPROVE", exact: true }).isEnabled(), true, "controls come back for a retry");
  assert.equal(await page.locator("#moderation-list .sw-row").count(), 3);
  await karim.getByRole("button", { name: "APPROVE", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll("#moderation-list .sw-row").length === 2);
  // Double-click safety: two quick clicks send one request, and the row is busy and disabled meanwhile.
  let release;
  state.holds[moderationPath(3)] = new Promise((resolve) => { release = resolve; });
  const layla = rowOf(page, "Fictional Layla");
  await layla.getByRole("button", { name: "APPROVE", exact: true }).dblclick();
  await layla.locator(".sw-row-msg").filter({ hasText: "Saving" }).waitFor();
  assert.equal(await layla.getAttribute("aria-busy"), "true");
  assert.equal(await layla.getByRole("button", { name: "APPROVE", exact: true }).isDisabled(), true);
  assert.equal(await layla.getByRole("button", { name: "REJECT", exact: true }).isDisabled(), true);
  // The shortcut is also ignored while the row is busy.
  await layla.focus();
  await page.keyboard.press("a");
  release();
  await page.waitForFunction(() => document.querySelectorAll("#moderation-list .sw-row").length === 1);
  assert.equal(posts(state, moderationPath(3)).length, 1, "one request for a double click");
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function queueStates(browser, baseUrl, root) {
  const state = staffR2State({ pending: [] });
  const { page, context, errors } = await start(browser, baseUrl, { state });
  await page.locator("#moderation-list .sw-empty").waitFor();
  assert.match(await page.locator("#moderation-list .sw-empty").textContent(), /Nothing waiting/);
  assert.equal(await page.locator("#mod-filters").isVisible(), false);
  const tiles = await page.locator("#mod-summary li .sw-tile-value").allTextContents();
  assert.deepEqual(tiles, ["0", "None waiting", "3.5 h", "12"]);
  await shot(page, root, "queue-empty", "#staff-moderation");
  // Loading skeleton while a request is pending.
  let release;
  state.holds[`${MOD}history`] = new Promise((resolve) => { release = resolve; });
  await page.locator('[data-queue="approved"]').click();
  assert.equal(await page.locator("#moderation-list .sw-skeleton").count(), 3);
  assert.equal(await page.locator("#moderation-list").getAttribute("aria-busy"), "true");
  await shot(page, root, "queue-loading", "#staff-moderation");
  release();
  await page.locator("#moderation-list .sw-row").first().waitFor();
  // History rows: source chips, reasons, allowed buttons.
  const rows = await page.locator("#moderation-list .sw-row").evaluateAll((items) => items.map((li) => ({ chip: li.querySelector(".source-chip").textContent, state: li.querySelector(".staff-state").textContent, buttons: [...li.querySelectorAll(".sw-actions button")].map((b) => b.textContent) })));
  assert.deepEqual(rows, [{ chip: "Celebration", state: "Published", buttons: ["HIDE", "REMOVE"] }, { chip: "Student", state: "Published", buttons: ["HIDE", "REMOVE"] }]);
  await page.locator('[data-queue="rejected"]').click();
  await page.locator("#moderation-list .sw-row").first().waitFor();
  assert.match(await page.locator("#moderation-list .sw-row").first().locator(".sw-facts").textContent(), /Reason givenUnclear/);
  assert.equal(await page.locator("#moderation-list .sw-actions button").count(), 0);
  await page.locator('[data-queue="removed"]').click();
  await page.locator("#moderation-list .sw-empty").waitFor();
  assert.match(await page.locator("#moderation-list .sw-empty").textContent(), /Nothing here/);
  // Error state with retry.
  state.failures[`${MOD}pending`] = { status: 503, body: { error: "unavailable" } };
  await page.locator('[data-queue="pending"]').click();
  await page.locator("#moderation-list .sw-empty button", { hasText: "TRY AGAIN" }).waitFor();
  assert.match(await page.locator("#moderation-list .sw-empty").textContent(), /could not be loaded/);
  await shot(page, root, "queue-error", "#staff-moderation");
  delete state.failures[`${MOD}pending`];
  state.pending.push(staffR2Win(1));
  await page.locator("#moderation-list .sw-empty button", { hasText: "TRY AGAIN" }).click();
  await page.locator("#moderation-list .sw-row").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function recognitionCreate(browser, baseUrl, root) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  const panel = page.locator("#staff-recognize");
  await panel.waitFor({ state: "visible" });
  const search = page.locator("#recog-search");
  // Fewer than three characters never searches.
  await search.fill("No");
  await page.waitForTimeout(450);
  assert.equal(state.calls.filter((c) => c.path === "/api/staff/recognitions/students").length, 0, "fewer than three characters never searches");
  assert.match(await page.locator("#recog-search-help").textContent(), /at least 3 letters/);
  // Debounced: four quick keystrokes send one request.
  await search.fill("");
  await search.pressSequentially("Nour", { delay: 20 });
  await page.locator("#recog-results [role=option]").first().waitFor();
  assert.equal(state.calls.filter((c) => c.path === "/api/staff/recognitions/students").length, 1, "one debounced search");
  assert.equal(state.calls.find((c) => c.path === "/api/staff/recognitions/students").query, "?q=Nour");
  assert.deepEqual(await page.locator("#recog-results [role=option]").allTextContents(), ["Fictional Nour Hassan", "Fictional Noura Samir"], "names only: no ids or usernames");
  assert.equal(await search.getAttribute("role"), "combobox");
  assert.equal(await search.getAttribute("aria-expanded"), "true");
  assert.match(await page.locator("#recog-search-help").textContent(), /2 students found/);
  // Listbox keyboard pattern.
  await search.press("ArrowDown");
  await search.press("ArrowDown");
  assert.equal(await search.getAttribute("aria-activedescendant"), "recog-opt-1");
  assert.equal(await page.locator("#recog-opt-1").getAttribute("aria-selected"), "true");
  await search.press("ArrowDown");
  assert.equal(await search.getAttribute("aria-activedescendant"), "recog-opt-0", "wraps");
  await search.press("Escape");
  assert.equal(await search.getAttribute("aria-expanded"), "false");
  await search.fill("");
  await search.pressSequentially("Nou", { delay: 20 });
  await page.locator("#recog-results [role=option]").first().waitFor();
  await shot(page, root, "recognition-search-desktop", "#staff-recognize");
  await search.press("ArrowDown");
  await search.press("Enter");
  assert.equal(await search.inputValue(), "Fictional Nour Hassan");
  assert.equal(await page.locator("#recog-selected-name").textContent(), "Fictional Nour Hassan");
  // The eight staff templates, as a radio group with icon and label.
  const templates = await page.locator(".sw-template").evaluateAll((items) => items.map((item) => item.textContent));
  assert.deepEqual(templates, ["💪Great effort", "📈Clear improvement", "🚀A standout project", "🤝Excellent teamwork", "✦Helping others", "🧭Showing initiative", "🏁Competition effort", "🌟Great engagement"]);
  assert.match(await page.locator("#recog-preview-body").textContent(), /Choose a student and a recognition/);
  await page.locator(".sw-template", { hasText: "Great effort" }).click();
  assert.equal(await page.locator("#recog-preview .sw-preview-line").textContent(), "Arena staff → Fictional Nour Hassan: GREAT EFFORT!");
  assert.equal(await page.locator("#recog-preview .sticker-text").textContent(), "GREAT EFFORT!");
  assert.equal(await page.locator("#recog-preview .sw-consent").textContent(), "The student is invited privately. It appears on Campus Wins only if they accept. No points, XP or rank are given.");
  // Note: counter and specific messages.
  await page.locator("#recog-note").fill("see www.example.com");
  assert.match(await page.locator("#recog-note-error").textContent(), /Do not include links/);
  assert.equal(await page.locator("#recog-note").getAttribute("aria-invalid"), "true");
  await page.locator("#recog-review").click();
  assert.match(await page.locator("#recog-error").textContent(), /Do not include links/);
  assert.equal(await page.locator("#recog-confirm").isVisible(), false, "an invalid note cannot reach the confirmation");
  await page.locator("#recog-note").fill("x".repeat(141));
  assert.match(await page.locator("#recog-note-error").textContent(), /140 characters or fewer/);
  assert.equal(await page.locator("#recog-note-count").textContent(), "141");
  await page.locator("#recog-note").fill("Well done in the lab.");
  assert.equal(await page.locator("#recog-note-error").textContent(), "");
  assert.equal(await page.locator("#recog-note-count").textContent(), "21");
  assert.equal(await page.locator("#recog-preview .sw-card-text").textContent(), "Well done in the lab.");
  await shot(page, root, "recognition-preview-desktop", "#staff-recognize");
  // Explicit confirmation step.
  assert.equal(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/recognitions").length, 0);
  await page.locator("#recog-review").click();
  await page.locator("#recog-confirm").waitFor({ state: "visible" });
  assert.match(await page.locator("#recog-confirm-text").textContent(), /Send "Great effort" to Fictional Nour Hassan with the note "Well done in the lab\."\?/);
  assert.equal(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/recognitions").length, 0, "nothing is sent before confirming");
  await shot(page, root, "recognition-confirm-desktop", "#staff-recognize");
  // Errors keep the same confirmation (same request key); then it succeeds without a duplicate.
  state.createErrors.push({ code: "too_many_open", status: 409 }, { code: "duplicate_recognition", status: 409 });
  await page.locator("#recog-send").click();
  await page.waitForFunction(() => /several recognitions recently/.test(document.getElementById("recog-error").textContent));
  assert.equal(await page.locator("#recog-error").textContent(), "This student has had several recognitions recently. Please try again later.");
  await page.locator("#recog-send").click();
  await page.waitForFunction(() => /sent to this student recently/.test(document.getElementById("recog-error").textContent));
  assert.equal(await page.locator("#recog-error").textContent(), "This recognition was sent to this student recently, so it can't be sent again yet.");
  state.failures["/api/staff/recognitions"] = { method: "POST", status: 503, body: { error: "unavailable" }, once: true };
  await page.locator("#recog-send").click();
  await page.waitForFunction(() => /Nothing is duplicated/.test(document.getElementById("recog-error").textContent));
  let release;
  state.holds["/api/staff/recognitions"] = new Promise((resolve) => { release = resolve; });
  await page.locator("#recog-send").dblclick();
  await page.waitForFunction(() => /Sending the invitation/.test(document.getElementById("recog-result").textContent));
  assert.equal(await page.locator("#recog-send").isDisabled(), true);
  release();
  await page.waitForFunction(() => /Invitation sent to Fictional Nour Hassan/.test(document.getElementById("recog-result").textContent));
  const creates = state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/recognitions");
  assert.equal(creates.length, 4, "three failed attempts and one that went through");
  assert.ok(creates.every((c) => UUID.test(c.body.requestKey)));
  assert.equal(new Set(creates.map((c) => c.body.requestKey)).size, 1, "every retry of the same confirmation reuses its key");
  assert.deepEqual({ ...creates[0].body, requestKey: "k" }, { studentId: staffR2Id(101), type: "staff_effort", context: "Well done in the lab.", requestKey: "k" });
  assert.equal(state.created.length, 1, "the server sent one invitation");
  assert.equal(await page.locator("#recog-confirm").isVisible(), false);
  assert.equal(await search.inputValue(), "", "the form resets");
  // The history now lists it.
  await page.waitForFunction(() => document.querySelectorAll("#recog-history .sw-rec-row").length === 5);
  assert.match(await page.locator("#recog-history .sw-rec-row").first().textContent(), /Fictional Nour Hassan.*Great effort.*Invited/);
  // The next confirmation gets a fresh key.
  await search.pressSequentially("Nora", { delay: 20 });
  await page.locator("#recog-results [role=option]").first().click();
  await page.locator(".sw-template", { hasText: "Excellent teamwork" }).click();
  await page.locator("#recog-review").click();
  await page.locator("#recog-send").click();
  await page.waitForFunction(() => /Invitation sent to Fictional Nora Adel/.test(document.getElementById("recog-result").textContent));
  const keys = state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/recognitions").map((c) => c.body.requestKey);
  assert.equal(new Set(keys).size, 2);
  assert.ok(!("context" in state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/recognitions").at(-1).body), "an empty note sends no context");
  // Edits after reviewing close the confirmation.
  await search.pressSequentially("Nour", { delay: 20 });
  await page.locator("#recog-results [role=option]").first().click();
  await page.locator(".sw-template", { hasText: "Great engagement" }).click();
  await page.locator("#recog-review").click();
  await page.locator("#recog-confirm").waitFor({ state: "visible" });
  await page.locator("#recog-note").fill("Changed my mind.");
  assert.equal(await page.locator("#recog-confirm").isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function recognitionHistory(browser, baseUrl, root) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  await page.locator("#recog-history .sw-rec-row").first().waitFor();
  const rows = await page.locator("#recog-history .sw-rec-row").evaluateAll((items) => items.map((li) => ({
    text: li.querySelector(".sw-rec-head").textContent, status: li.querySelector(".staff-state").textContent, withdraw: Boolean(li.querySelector("button")) })));
  assert.deepEqual(rows.map((r) => r.status), ["Invited", "Published", "Closed", "Withdrawn"]);
  assert.deepEqual(rows.map((r) => r.withdraw), [true, true, false, false], "only invited or published can be withdrawn");
  assert.match(rows[0].text, /Fictional Nour Hassan.*Great effort/);
  assert.match(await page.locator("#recog-history .sw-rec-row").first().textContent(), /Great work on the lab\./);
  assert.doesNotMatch(await page.locator("#staff-recognize").textContent(), /declin/i, "a decline is never inferred or shown");
  await shot(page, root, "recognition-history-desktop", "#staff-recognize");
  // Withdraw: dismissed confirmation changes nothing.
  page.once("dialog", (dialog) => { assert.match(dialog.message(), /Withdraw this invitation for Fictional Nour Hassan/); void dialog.dismiss(); });
  await page.getByRole("button", { name: "Withdraw Great effort for Fictional Nour Hassan" }).click();
  assert.equal(state.calls.filter((c) => c.path.endsWith("/withdraw")).length, 0);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Withdraw Great effort for Fictional Nour Hassan" }).click();
  await page.waitForFunction(() => document.querySelector("#recog-history .sw-rec-row .staff-state")?.textContent === "Withdrawn");
  assert.deepEqual(state.calls.filter((c) => c.path.endsWith("/withdraw")).map((c) => c.path), [`/api/staff/recognitions/${staffR2Id(201)}/withdraw`]);
  // Already gone (404): refreshed with a clear message.
  state.recognitions = state.recognitions.filter((r) => r.id !== staffR2Id(202));
  const statusBefore = state.calls.length;
  state.failures[`/api/staff/recognitions/${staffR2Id(202)}/withdraw`] = { status: 404, body: { error: "not_found" }, once: true };
  state.recognitions.push({ id: staffR2Id(202), recipient: "Fictional Nora Adel", type: "staff_teamwork", status: "published", createdAt: new Date().toISOString(), expiresAt: new Date().toISOString(), mine: false });
  await page.locator("#staff-nav").click();
  await page.locator("#recog-history .sw-rec-row:has-text('Nora Adel') button").waitFor();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#recog-history .sw-rec-row:has-text('Nora Adel') button").click();
  await waitStatus(page, /already gone/);
  assert.ok(state.calls.length > statusBefore);
  // Error state with retry and empty state.
  state.failures["/api/staff/recognitions"] = { method: "GET", status: 503, body: { error: "unavailable" } };
  await page.locator("#staff-nav").click();
  await page.locator("#recog-history .sw-empty button", { hasText: "TRY AGAIN" }).waitFor();
  delete state.failures["/api/staff/recognitions"];
  state.recognitions = [];
  await page.locator("#recog-history .sw-empty button", { hasText: "TRY AGAIN" }).click();
  await page.locator("#recog-history .sw-empty").filter({ hasText: "No recognitions yet" }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function prompts(browser, baseUrl, root) {
  const { page, context, errors, state } = await start(browser, baseUrl, { session: STAFF_R2_MODERATOR });
  await page.locator("#prompts-schedule .sw-week").first().waitFor();
  assert.match(await page.locator("#staff-prompts .staff-note").first().textContent(), /Weeks start on Monday in the institution time zone\. With nothing scheduled, prompts rotate automatically through the curated list\. Outside teaching terms no prompt is shown\./);
  assert.equal(await page.locator("#prompts-schedule .sw-week").count(), 12);
  const weeks = await page.locator("#prompts-schedule .sw-week").evaluateAll((items) => items.map((li) => [li.dataset.week, li.querySelector(".staff-state").textContent, li.querySelector(".sw-prompt-text").textContent]));
  assert.equal(weeks[0][0], staffR2Monday(0));
  assert.deepEqual(weeks[1].slice(1), ["Scheduled", "What clicked for you this week?"]);
  assert.deepEqual(weeks[2].slice(1), ["Automatic rotation", "Who helped you this week, and how?"]);
  assert.deepEqual(weeks[3].slice(1), ["None", "No prompt is shown this week."]);
  assert.match(await page.locator("#prompts-schedule .sw-week-head strong").first().textContent(), /^Week of (Mon) \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  // Admin-only blocks are absent for a moderator.
  assert.equal(await page.locator("#prompts-admin").isVisible(), false);
  await shot(page, root, "prompts-desktop", "#staff-prompts");
  // A background reload that answers late never closes a picker the moderator has already opened.
  let release; state.holds["/api/staff/prompts"] = new Promise((resolve) => { release = resolve; });
  const late = page.waitForResponse((response) => response.url().endsWith("/api/staff/prompts"));
  await page.locator("#staff-nav").evaluate((el) => el.click());
  const open = page.locator("#prompts-schedule .sw-week").first();
  await open.getByRole("button", { name: /Change the prompt/ }).click();
  await open.locator("select").selectOption("p_proud");
  delete state.holds["/api/staff/prompts"]; release(); await (await late).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 50)));
  assert.equal(await open.locator("select").count(), 1, "the open picker survives a background reload");
  assert.equal(await open.locator("select").inputValue(), "p_proud");
  await open.getByRole("button", { name: "CANCEL" }).click();
  // Schedule a prompt from the bank.
  const first = page.locator("#prompts-schedule .sw-week").first();
  await first.getByRole("button", { name: /Change the prompt/ }).click();
  const select = first.locator("select");
  await select.waitFor();
  assert.equal(await first.getByRole("button", { name: /Change the prompt/ }).getAttribute("aria-expanded"), "true");
  assert.deepEqual(await select.locator("optgroup").evaluateAll((groups) => groups.map((g) => g.label)), ["Reflection", "Community"]);
  assert.ok((await select.locator("option").allTextContents()).includes("Retired prompt for testing. (not in rotation)"));
  await first.getByRole("button", { name: "SCHEDULE" }).click();
  assert.match(await first.locator(".sw-error").textContent(), /Choose a prompt/);
  assert.equal(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/prompts").length, 0);
  await select.selectOption("p_proud");
  await shot(page, root, "prompts-editor-desktop", "#staff-prompts");
  await first.getByRole("button", { name: "SCHEDULE" }).click();
  await page.waitForFunction(() => document.querySelector("#prompts-schedule .sw-week .staff-state")?.textContent === "Scheduled");
  assert.deepEqual(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/prompts").map((c) => c.body), [{ week: staffR2Monday(0), key: "p_proud" }]);
  assert.equal(await page.locator("#prompts-schedule .sw-week .sw-prompt-text").first().textContent(), "Share one thing you are proud of.");
  assert.equal(await page.evaluate(() => document.activeElement.className), "outline-btn sw-week-change", "focus returns to the week");
  assert.match(await statusText(page), /Prompt scheduled for the week of/);
  // Clear back to automatic.
  await page.locator("#prompts-schedule .sw-week").first().getByRole("button", { name: /Change the prompt/ }).click();
  await page.locator("#prompts-schedule .sw-week").first().getByRole("button", { name: /CLEAR/ }).click();
  await page.waitForFunction(() => document.querySelector("#prompts-schedule .sw-week .staff-state")?.textContent === "Automatic rotation");
  assert.deepEqual(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/prompts").at(-1).body, { week: staffR2Monday(0) });
  // Only scheduled weeks offer Clear; a failed save explains.
  await page.locator("#prompts-schedule .sw-week").nth(2).getByRole("button", { name: /Change the prompt/ }).click();
  assert.equal(await page.locator("#prompts-schedule .sw-week").nth(2).getByRole("button", { name: /CLEAR/ }).count(), 0);
  state.failures["/api/staff/prompts"] = { method: "POST", status: 500, once: true };
  await page.locator("#prompts-schedule .sw-week").nth(2).locator("select").selectOption("p_helped");
  await page.locator("#prompts-schedule .sw-week").nth(2).getByRole("button", { name: "SCHEDULE" }).click();
  await page.locator("#prompts-schedule .sw-week").nth(2).locator(".sw-error").filter({ hasText: "Not scheduled" }).waitFor();
  // Error state of the whole list.
  state.failures["/api/staff/prompts"] = { method: "GET", status: 503, body: { error: "unavailable" } };
  await page.locator("#staff-nav").click();
  await page.locator("#prompts-schedule .sw-empty button", { hasText: "TRY AGAIN" }).waitFor();
  delete state.failures["/api/staff/prompts"];
  await page.locator("#prompts-schedule .sw-empty button", { hasText: "TRY AGAIN" }).click();
  await page.locator("#prompts-schedule .sw-week").first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

async function adminBlocks(browser, baseUrl, root) {
  const { page, context, errors, state } = await start(browser, baseUrl);
  await page.locator("#prompts-admin").waitFor({ state: "visible" });
  // Teaching terms.
  await page.locator("#terms-list .sw-term").first().waitFor();
  assert.match(await page.locator("#terms-list .sw-term").first().textContent(), /Autumn 2026.*5 Oct 2026 – 22 Jan 2027/);
  await page.locator("#term-save").click();
  assert.match(await page.locator("#term-error").textContent(), /Give the term a name/);
  await page.locator("#term-label").fill("Spring 2027");
  await page.locator("#term-start").fill("2027-02-01");
  await page.locator("#term-end").fill("2027-01-01");
  await page.locator("#term-save").click();
  assert.match(await page.locator("#term-error").textContent(), /on or after/);
  assert.equal(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/prompts/terms").length, 0);
  await page.locator("#term-end").fill("2027-05-28");
  await page.locator("#term-save").click();
  await page.waitForFunction(() => document.querySelectorAll("#terms-list .sw-term").length === 2);
  assert.deepEqual(state.calls.filter((c) => c.method === "POST" && c.path === "/api/staff/prompts/terms").map((c) => c.body), [{ label: "Spring 2027", start: "2027-02-01", end: "2027-05-28" }]);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Remove teaching term Spring 2027" }).click();
  await page.waitForFunction(() => document.querySelectorAll("#terms-list .sw-term").length === 1);
  // Limits.
  await page.waitForFunction(() => /Currently 1 per day and 5 per week/.test(document.getElementById("limits-current").textContent));
  assert.equal(await page.locator("#limit-daily").inputValue(), "1");
  assert.equal(await page.locator("#limit-weekly").inputValue(), "5");
  assert.match(await page.locator("#prompts-admin .staff-note").textContent(), /audited and take effect immediately.*Composer V2 is off/);
  await page.locator("#limit-daily").fill("11");
  await page.locator("#limits-save").click();
  assert.match(await page.locator("#limits-error").textContent(), /1 to 10/);
  await page.locator("#limit-daily").fill("6");
  await page.locator("#limit-weekly").fill("4");
  await page.locator("#limits-save").click();
  assert.match(await page.locator("#limits-error").textContent(), /from 6/);
  assert.equal(state.calls.filter((c) => c.method === "PUT").length, 0);
  await page.locator("#limit-daily").fill("2");
  await page.locator("#limit-weekly").fill("10");
  await page.locator("#limits-save").click();
  await waitStatus(page, /Limits saved: 2 per day, 10 per week\. They apply immediately/);
  assert.deepEqual(state.calls.filter((c) => c.method === "PUT").map((c) => c.body), [{ daily: 2, weekly: 10 }]);
  assert.match(await page.locator("#limits-current").textContent(), /Currently 2 per day and 10 per week/);
  await shot(page, root, "admin-limits-desktop", "#prompts-admin");
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function visibility(browser, baseUrl) {
  const visible = (page, ids) => Promise.all(ids.map((id) => page.locator(id).isVisible()));
  const panels = ["#staff-moderation", "#staff-recognize", "#staff-prompts", "#prompts-admin", "#staff-recognition"];
  // Administrator: everything.
  let run = await start(browser, baseUrl);
  await run.page.locator("#staff-recognize").waitFor({ state: "visible" });
  assert.deepEqual(await visible(run.page, panels), [true, true, true, true, true]);
  await run.context.close();
  // Moderator: moderation, recognition, prompts; no limits/terms, no recognition health.
  run = await start(browser, baseUrl, { session: STAFF_R2_MODERATOR });
  await run.page.locator("#staff-recognize").waitFor({ state: "visible" });
  assert.deepEqual(await visible(run.page, panels), [true, true, true, false, false]);
  assert.equal(run.state.calls.some((c) => c.path.includes("/limits") || c.path.includes("/terms")), false, "a moderator never asks for limits or terms");
  await run.context.close();
  // Publisher: none of the Release 2 panels.
  run = await start(browser, baseUrl, { session: STAFF_R2_PUBLISHER });
  await run.page.locator("#staff-rankings").waitFor({ state: "visible" });
  assert.deepEqual(await visible(run.page, panels), [false, false, false, false, false]);
  assert.equal(run.state.calls.some((c) => c.path.includes("/campus-wins") || c.path.includes("/recognitions") || c.path.includes("/prompts")), false);
  await run.context.close();
  // Staff recognition flag off: the panel is hidden (the rest stays) and its endpoints are never called.
  run = await start(browser, baseUrl, { flags: { ...STAFF_R2_FLAGS, staffRecognition: false } });
  await run.page.locator("#staff-moderation").waitFor({ state: "visible" });
  await run.page.locator("#moderation-list .sw-row").first().waitFor();
  assert.deepEqual(await visible(run.page, panels), [true, false, true, true, true]);
  assert.equal(run.state.calls.some((c) => c.path.startsWith("/api/staff/recognitions")), false);
  await run.context.close();
}

async function engagement(browser, baseUrl, root) {
  const { page, context, errors } = await start(browser, baseUrl);
  await page.locator("#rec-engagement-r2 tbody tr").first().waitFor();
  const cells = await page.locator("#rec-engagement-r2 tbody tr").first().locator("th, td").allTextContents();
  assert.deepEqual(cells, ["2026-W49", "7", "31", "9", "7", "29%", "8", "<5", "64.5%", "Academic 12, Projects 8, Helping classmates 6"]);
  assert.equal(await page.locator("#rec-engagement-r2 tbody tr").first().locator("th").getAttribute("scope"), "row");
  assert.equal(await page.locator("#rec-engagement-r2 thead th[scope=col]").count(), 10);
  assert.equal(await page.locator("#rec-engagement-r2 caption").textContent(), "Campus Wins Release 2 measures by week");
  assert.equal(await page.locator("#rec-engagement-r2").evaluate((table) => table.closest("[role=region]").getAttribute("aria-label")), "Campus Wins Release 2 measures by week");
  const first = await page.locator("#rec-engagement tbody tr").first().locator("th, td").allTextContents();
  assert.deepEqual(first, ["2026-W49", "40", "<5", "6", "<5", "9", "5", "12", "1.5", "–"], "the Phase 1 table is unchanged");
  await shot(page, root, "engagement-desktop", "#staff-recognition");
  assert.deepEqual(errors, []);
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function layoutAndAccessibility(browser, baseUrl, root) {
  FINDINGS.clear();
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    const mobile = viewport.width < 500;
    const { page, context, errors } = await start(browser, baseUrl, { viewport });
    await page.locator("#moderation-list .sw-row").first().waitFor();
    await page.locator("#recog-history .sw-rec-row").first().waitFor();
    await page.locator("#prompts-schedule .sw-week").first().waitFor();
    await page.locator("#terms-list .sw-term").first().waitFor();
    await page.locator("#rec-engagement-r2 tbody tr").first().waitFor();
    await page.waitForFunction(() => /Currently/.test(document.getElementById("limits-current").textContent));
    await noOverflow(page, `${name} staff desk`);
    // Moderation with the picker open.
    await rowOf(page, "Fictional Amira").getByRole("button", { name: "REJECT", exact: true }).click();
    await page.locator(".sw-picker").waitFor();
    await axe(page, `${name} moderation`, "#staff-moderation");
    await shot(page, root, `queue-picker-${name}`, "#staff-moderation");
    await page.keyboard.press("Escape");
    // Recognition with results, preview and confirmation.
    await page.locator("#recog-search").pressSequentially("Nou", { delay: 20 });
    await page.locator("#recog-results [role=option]").first().waitFor();
    await axe(page, `${name} recognition search`, "#staff-recognize");
    await page.locator("#recog-results [role=option]").first().click();
    await page.locator(".sw-template", { hasText: "Great effort" }).click();
    await page.locator("#recog-note").fill("Well done in the lab.");
    await page.locator("#recog-review").click();
    await page.locator("#recog-confirm").waitFor({ state: "visible" });
    await axe(page, `${name} recognition confirm`, "#staff-recognize");
    await shot(page, root, `recognition-${name}`, "#staff-recognize");
    // Prompts with an open editor, admin blocks, engagement.
    await page.locator("#prompts-schedule .sw-week").first().getByRole("button", { name: /Change the prompt/ }).click();
    await axe(page, `${name} prompts`, "#staff-prompts");
    await shot(page, root, `prompts-${name}`, "#staff-prompts");
    await axe(page, `${name} engagement`, "#staff-recognition");
    await noOverflow(page, `${name} staff desk after interaction`);
    // Touch targets: every control of the new panels.
    const small = await page.evaluate((min) => [...document.querySelectorAll("#staff-moderation, #staff-recognize, #staff-prompts")]
      .flatMap((panel) => [...panel.querySelectorAll("button, .sw-reason, .sw-template, .sw-option, select, textarea, input:not([type=radio])")])
      .filter((node) => node.getClientRects().length)
      .map((node) => [node.className || node.id || node.tagName, Math.round(node.getBoundingClientRect().width), Math.round(node.getBoundingClientRect().height)])
      .filter(([, w, h]) => w < min || h < min), 44);
    assert.deepEqual(small, [], `${name}: every control is at least 44px`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Empty and loading states, and reduced motion (the skeleton does not animate).
  const reduced = await start(browser, baseUrl, { reducedMotion: "reduce", state: staffR2State({ pending: [] }) });
  await reduced.page.locator("#moderation-list .sw-empty").waitFor();
  await axe(reduced.page, "empty queue", "#staff-moderation");
  await reduced.page.evaluate(() => { const item = document.createElement("li"); item.className = "sw-skeleton"; item.innerHTML = '<span class="sw-skeleton-line"></span>'; document.getElementById("moderation-list").append(item); });
  assert.equal(await reduced.page.locator(".sw-skeleton-line").evaluate((line) => getComputedStyle(line).animationName), "none", "reduced motion: no shimmer");
  await reduced.context.close();
  if (FINDINGS.size) console.log("AXE FINDINGS (staff release 2):\n" + [...FINDINGS].join("\n"));
  assert.equal(FINDINGS.size, 0, "axe found accessibility violations (listed above)");
}

// ---------------------------------------------------------------------------------------------------------------------
export async function runCampusWinsRelease2StaffTests(browser, baseUrl, root) {
  await queueSummaryAndFilters(browser, baseUrl, root);
  await decisions(browser, baseUrl, root);
  await keyboard(browser, baseUrl);
  await concurrency(browser, baseUrl);
  await queueStates(browser, baseUrl, root);
  await recognitionCreate(browser, baseUrl, root);
  await recognitionHistory(browser, baseUrl, root);
  await prompts(browser, baseUrl, root);
  await adminBlocks(browser, baseUrl, root);
  await visibility(browser, baseUrl);
  await engagement(browser, baseUrl, root);
  await layoutAndAccessibility(browser, baseUrl, root);
}
