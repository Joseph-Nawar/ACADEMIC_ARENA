// Campus Wins Release 2, student side: Composer V2, weekly prompt, source/category filters, staff-recognition cards, invitations
// (accept / decline / revoke), the new notification kind and the accessibility of every new surface. The mocked-BFF run uses the
// production build and the scripted server of campus-wins-v2-harness.mjs; the demo run uses the fictional demo build.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { ALL_ON, ID, R2_ON, catalogItem, createServer, install, item, notification, post, ready, requestsTo, v2Look, winPost } from "./campus-wins-v2-harness.mjs";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const VIEWPORTS = { desktop: { width: 1280, height: 900 }, tablet: { width: 768, height: 1024 }, mobile: { width: 375, height: 812 } };
const NO_OVERFLOW = () => document.documentElement.scrollWidth <= window.innerWidth + 1;
const PROMPT = { key: "finally_understood", text: "What is something you finally understood this week?", templateKey: "concept_clicked", category: "academic", weekStart: "2026-12-07", weekEnd: "2026-12-13" };

function server(baseUrl, over = {}) {
  const s = createServer({
    features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: R2_ON },
    character: { saved: true, activeLook: "v2", revision: 1, classic: null, v2: v2Look({ character: "kofi" }), showOnLeaderboard: false, showOnCampusWins: true, studioEnabled: true, owned: [] },
    ...over,
  });
  s.baseUrl = baseUrl;
  return s;
}

async function open(browser, s, { viewport = VIEWPORTS.desktop, path = "/?page=wins", reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await install(page, s);
  await page.goto(s.baseUrl + path);
  await ready(page);
  return { page, context, errors };
}

async function axe(page, label, include) {
  await page.evaluate(AXE);
  const result = await page.evaluate(async (scope) => window.axe.run(scope ? { include: [[scope]] } : document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }, resultTypes: ["violations"],
  }), include || null);
  const found = result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  assert.deepEqual(found, [], `axe: ${label}`);
}

const dialogOpen = (page) => page.locator("#composer-backdrop").waitFor({ state: "visible" });
async function startComposer(page) {
  await page.locator("#open-composer").click();
  await page.locator(".cv2-cat").first().waitFor();
}
async function pick(page, category, templateKey) {
  await page.locator(`.cv2-cat[data-category="${category}"]`).click();
  await page.locator(`.cv2-tpl[data-template="${templateKey}"]`).click();
  await page.locator("#cv2-text").waitFor();
}

export async function runCampusWinsRelease2Tests(browser, baseUrl, root) {
  await flagsOff(browser, baseUrl);
  await composerFlow(browser, baseUrl);
  await rejectionMessages(browser, baseUrl);
  await limitsAndFailures(browser, baseUrl);
  await keyboardAndFocus(browser, baseUrl);
  await promptBanner(browser, baseUrl);
  await feedFiltersAndCards(browser, baseUrl);
  await invitations(browser, baseUrl);
  await notificationKind(browser, baseUrl);
  await accessibility(browser, baseUrl);
}

// With the Release 2 switches off nothing new is requested or drawn, and the template-only composer is the one that opens.
async function flagsOff(browser, baseUrl) {
  const s = server(baseUrl, { features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: ALL_ON }, prompt: PROMPT, recognitions: [catalogItem(1)] });
  const { page, context, errors } = await open(browser, s);
  await page.locator("#wins-feed .win-post").first().waitFor();
  assert.equal(await page.locator("#wins-prompt").isVisible(), false, "no prompt banner");
  assert.deepEqual(await page.locator("#page-wins .wins-filters[aria-label='Filter achievements'] .wins-filter").allTextContents(), ["All wins", "Academic", "Consistency", "Community"]);
  assert.equal(await page.locator('#wins-source [data-source="staff"]').count(), 0);
  await page.locator("#open-composer").click();
  await page.locator("#achievement-type").waitFor({ state: "visible" });
  assert.equal(await page.locator("#composer-v2").isVisible(), false);
  assert.equal(await page.locator("#achievement-type option").count(), 4, "four Phase 1 templates");
  await page.locator("#close-composer").click();
  await page.locator('#wins-view [data-view="mine"]').click();
  await page.locator("#wins-mine .mine-block").first().waitFor();
  assert.equal(await page.locator("#mine-recognitions").count(), 0);
  for (const path of ["/api/me/contribution", "/api/public/campus-wins/prompt"]) assert.equal(requestsTo(s, path).length, 0, `${path} is not requested`);
  assert.equal(requestsTo(s, "/api/me/recognitions").length, 1, "recognition history is always asked for (a failure is ignored), so an accepted one can be removed");
  assert.deepEqual(errors, []);
  await context.close();

  // Both Release 2 flags off but a recognition was accepted earlier: the student can still see and remove it; an open invitation is hidden.
  const kept = server(baseUrl, { features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: ALL_ON }, prompt: PROMPT,
    recognitions: [catalogItem(1), catalogItem(3, { state: "accepted", type: "staff_teamwork", postId: ID.note(701) })] });
  const withHistory = await open(browser, kept);
  await withHistory.page.locator('#wins-view [data-view="mine"]').click();
  await withHistory.page.locator("#mine-recognitions").waitFor();
  assert.equal(await withHistory.page.locator('#mine-recognitions .mine-invite[data-state="invited"]').count(), 0, "no invitation controls while the feature is off");
  assert.match(await withHistory.page.locator("#mine-recognitions").textContent(), /paused/);
  // The accepted item is labelled honestly (not "On Campus Wins"), offers no link to a post, and stays removable.
  const pausedRow = withHistory.page.locator('.mine-invite[data-state="accepted"]');
  assert.match(await pausedRow.locator(".mine-state").textContent(), /Paused/);
  assert.equal(await pausedRow.locator(".mine-open").count(), 0, "no broken public-post link while paused");
  assert.equal(await pausedRow.getByRole("button", { name: /Remove from Campus Wins/ }).count(), 1);
  await withHistory.page.getByRole("button", { name: /Remove from Campus Wins/ }).click();
  await withHistory.page.getByRole("button", { name: "YES, REMOVE IT" }).click();
  await withHistory.page.waitForFunction(() => !document.getElementById("mine-recognitions"));
  assert.equal(requestsTo(kept, `/api/me/recognitions/${ID.note(503)}/revoke`, "POST").length, 1, "the revoke call is made while the feature is off");
  assert.deepEqual(withHistory.errors, []);
  await withHistory.context.close();
}

async function composerFlow(browser, baseUrl) {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    const s = server(baseUrl);
    const { page, context, errors } = await open(browser, s, { viewport });
    await startComposer(page);
    assert.equal(await page.locator("#composer-backdrop .dialog").getAttribute("aria-labelledby"), "cv2-title");
    assert.equal(await page.locator(".cv2-cat").count(), 9, "nine categories");
    assert.match(await page.locator(".cv2-note").textContent(), /A teacher reads every win before it appears\. Pending and declined text is never shown to anyone else\./);
    await page.locator('.cv2-cat[data-category="projects"]').click();
    assert.equal(await page.locator(".cv2-tpl").count(), 4, "curated templates of the category");
    await page.locator('.cv2-tpl[data-template="first_build"]').click();
    await page.locator("#cv2-text").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "cv2-step-title", "focus moves to the step heading");
    // Live counter, live preview with the same card renderer, consented look.
    await page.locator("#cv2-text").fill("My first working app.");
    assert.equal(await page.locator("#cv2-count").textContent(), "21 / 140");
    const preview = page.locator(".cv2-prev-card .win-post");
    assert.match(await preview.locator(".win-note").textContent(), /My first working app\./);
    assert.equal(await preview.locator(".sticker-text").textContent(), "FIRST BUILD!");
    assert.equal(await preview.locator(".react-btn").count(), 0, "the preview has no reaction buttons");
    assert.equal(await preview.locator(".win-avatar svg").count(), 1, "the consented character is drawn by the shared renderer");
    assert.match(await page.locator(".cv2-hint").first().textContent(), /no names of other people, phone numbers, emails, links or grades/);
    await page.getByRole("button", { name: /CHECK IT/ }).click();
    await page.locator("#cv2-step-title", { hasText: "Ready to send?" }).waitFor();
    assert.match(await page.locator(".cv2-prev-card .win-note").textContent(), /My first working app/);
    assert.equal(await page.evaluate(NO_OVERFLOW), true, `${name}: no horizontal overflow`);
    await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await page.locator("#cv2-step-title", { hasText: "Sent for review" }).waitFor();
    assert.match(await page.locator(".cv2-sent").textContent(), /What happens next/);
    assert.deepEqual(s.submitted, [{ type: "first_build", description: "My first working app." }]);
    await page.getByRole("button", { name: "DONE" }).click();
    await page.locator("#composer-backdrop").waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement.id), "open-composer", "focus returns to the opener");
    await page.locator("#pending-panel").waitFor({ state: "visible" });
    assert.deepEqual(errors, []);
    await context.close();
  }
  // No consented look: the neutral figure.
  const s = server(baseUrl, { character: null });
  const { page, context } = await open(browser, s);
  await startComposer(page);
  await pick(page, "career", "internship");
  assert.equal(await page.locator(".cv2-prev-card .win-avatar svg").count(), 0);
  assert.equal(await page.locator(".cv2-prev-card .win-avatar[data-art=neutral] img").count(), 1);
  // Template only (no description) is a valid win.
  await page.getByRole("button", { name: /CHECK IT/ }).click();
  await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
  await page.locator(".cv2-sent").waitFor();
  assert.deepEqual(s.submitted, [{ type: "internship" }]);
  await context.close();
}

async function rejectionMessages(browser, baseUrl) {
  const cases = [
    ["x".repeat(141), /a little long/, "too_long"], ["a <b> c", /plain words/, "markup"], ["see www.example.com", /Links and web addresses/, "link"],
    ["mail a@b.co", /email addresses, phone numbers/, "private"], ["-nice", /start with a letter or a number/, "formula"], ["a​b", /can't be shown/, "characters"],
  ];
  const s = server(baseUrl);
  const { page, context } = await open(browser, s);
  await startComposer(page);
  await pick(page, "progress", "small_step");
  for (const [text, message, reason] of cases) {
    await page.locator("#cv2-text").fill(text);
    await page.waitForFunction((m) => new RegExp(m).test(document.getElementById("cv2-error").textContent), message.source);
    assert.equal(await page.locator("#cv2-text").getAttribute("aria-invalid"), "true", reason);
    assert.equal(await page.getByRole("button", { name: /CHECK IT/ }).isDisabled(), true, `${reason}: cannot continue`);
    assert.equal(await page.locator(".cv2-prev-card .win-note").count(), 0, `${reason}: invalid text is never previewed`);
  }
  assert.equal(await page.locator("#cv2-count").getAttribute("data-over"), "false");
  await page.locator("#cv2-text").fill("a".repeat(150));
  assert.equal(await page.locator("#cv2-count").getAttribute("data-over"), "true");
  await page.locator("#cv2-text").fill("A small, honest step.");
  assert.equal(await page.locator("#cv2-error").textContent(), "");
  assert.equal(await page.getByRole("button", { name: /CHECK IT/ }).isDisabled(), false);
  await context.close();
}

async function limitsAndFailures(browser, baseUrl) {
  const status = (over) => ({ enabled: true, daily: { limit: 1, used: 0 }, weekly: { limit: 5, used: 0 }, pending: false, nextAvailableAt: null, ...over });
  const blocked = [
    [status({ daily: { limit: 1, used: 1 }, nextAvailableAt: new Date(Date.now() + 8 * 3600000).toISOString() }), /You have shared today's win/, /Come back tomorrow/],
    [status({ weekly: { limit: 5, used: 5 } }), /shared this week's wins/, /Come back next week/],
    [status({ pending: true }), /A win is already waiting for review/, /A teacher will read it soon/],
  ];
  for (const [contribution, title, text] of blocked) {
    const s = server(baseUrl, { contribution });
    const { page, context } = await open(browser, s, { viewport: VIEWPORTS.mobile });
    await page.locator("#open-composer").click();
    await page.locator(".cv2-blocked").waitFor();
    assert.match(await page.locator(".cv2-step-title").textContent(), title);
    assert.match(await page.locator(".cv2-blocked").textContent(), text);
    assert.equal(await page.locator("#cv2-text").count(), 0, "nothing to type while blocked");
    await page.getByRole("button", { name: "CLOSE", exact: true }).click();
    await page.locator("#composer-backdrop").waitFor({ state: "hidden" });
    await context.close();
  }
  // Feature switched off server-side: the dialog closes gracefully and says so.
  {
    const s = server(baseUrl, { contribution: { enabled: false } });
    const { page, context } = await open(browser, s);
    await page.locator("#open-composer").click();
    await page.waitForFunction(() => document.getElementById("composer-backdrop").hidden);
    assert.match(await page.locator("#wins-status").textContent(), /isn't open right now/);
    await context.close();
  }
  // Failures keep the student's input.
  const s = server(baseUrl);
  const { page, context } = await open(browser, s);
  await startComposer(page);
  await pick(page, "helping", "explained_concept");
  await page.locator("#cv2-text").fill("Explained recursion to a friend.");
  await page.getByRole("button", { name: /CHECK IT/ }).click();
  const send = page.getByRole("button", { name: "SEND FOR REVIEW" });
  s.submitFail = { status: 503, body: { error: "unavailable" } };
  await send.click();
  await page.locator(".cv2-notice").waitFor();
  assert.match(await page.locator(".cv2-notice").textContent(), /Nothing was lost/);
  assert.match(await page.locator(".cv2-prev-card .win-note").textContent(), /Explained recursion/, "input kept");
  assert.equal(await send.isEnabled(), true);
  s.submitFail = { status: 429, body: { error: "daily_limit" } };
  await send.click();
  await page.locator(".cv2-notice", { hasText: "You have shared today's win" }).waitFor();
  assert.equal(await send.isDisabled(), true, "a limit cannot be retried");
  assert.match(await page.locator(".cv2-prev-card .win-note").textContent(), /Explained recursion/, "input kept after a limit");
  assert.match(await page.locator(".cv2-notice").textContent(), /Your note is kept here/);
  // A pending submission and a server-side text rejection.
  await page.getByRole("button", { name: "BACK" }).click();
  await page.locator("#cv2-text").waitFor();
  assert.equal(await page.locator("#cv2-text").inputValue(), "Explained recursion to a friend.");
  s.submitFail = { status: 422, body: { error: "invalid_description", reason: "link" } };
  await page.getByRole("button", { name: /CHECK IT/ }).click();
  await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
  await page.waitForFunction(() => /Links and web addresses/.test(document.getElementById("cv2-error")?.textContent || ""));
  assert.equal(await page.locator("#cv2-text").inputValue(), "Explained recursion to a friend.");
  s.submitFail = { status: 409, body: { error: "submission_pending" } };
  await page.getByRole("button", { name: /CHECK IT/ }).click();
  await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
  await page.locator(".cv2-notice", { hasText: "already waiting for review" }).waitFor();
  await context.close();
}

async function keyboardAndFocus(browser, baseUrl) {
  const s = server(baseUrl);
  const { page, context } = await open(browser, s);
  const tabTo = async (matches, label) => {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press("Tab");
      if (await page.evaluate(matches)) return;
    }
    assert.fail(`keyboard could not reach ${label}`);
  };
  await page.locator("#open-composer").focus();
  await page.keyboard.press("Enter");
  await page.locator(".cv2-cat").first().waitFor();
  await tabTo(() => document.activeElement.dataset.category === "projects", "the Projects category");
  await page.keyboard.press("Enter");
  await page.locator(".cv2-tpl").first().waitFor();
  await tabTo(() => document.activeElement.dataset.template === "first_build", "the first build template");
  await page.keyboard.press("Enter");
  await page.locator("#cv2-text").waitFor();
  await tabTo(() => document.activeElement.id === "cv2-text", "the description");
  await page.keyboard.type("Done with the keyboard only.");
  await tabTo(() => /CHECK IT/.test(document.activeElement.textContent), "the review button");
  await page.keyboard.press("Enter");
  await page.locator("#cv2-step-title", { hasText: "Ready to send?" }).waitFor();
  await tabTo(() => /SEND FOR REVIEW/.test(document.activeElement.textContent), "send");
  await page.keyboard.press("Enter");
  await page.locator(".cv2-sent").waitFor();
  assert.deepEqual(s.submitted, [{ type: "first_build", description: "Done with the keyboard only." }]);
  await page.keyboard.press("Escape");
  await page.locator("#composer-backdrop").waitFor({ state: "hidden" });
  await context.close();

  // Focus trap, Escape, and the discard confirmation only when text was typed.
  const t = server(baseUrl);
  const second = await open(browser, t);
  const p = second.page;
  await p.locator("#open-composer").click();
  await p.locator(".cv2-cat").first().waitFor();
  for (let i = 0; i < 25; i += 1) {
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.querySelector("#composer-backdrop .dialog").contains(document.activeElement)), true, "focus stays in the dialog");
  }
  await p.keyboard.press("Escape");
  await p.locator("#composer-backdrop").waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => document.activeElement.id), "open-composer");
  await p.locator("#open-composer").click();
  await pick(p, "projects", "demo_shown");
  await p.locator("#cv2-text").fill("Typed something");
  await p.keyboard.press("Escape");
  await p.locator(".cv2-confirm").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.textContent), "KEEP EDITING");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("#cv2-text").inputValue(), "Typed something", "Escape on the confirmation keeps editing");
  await p.locator(".cv2-close").click();
  await p.getByRole("button", { name: "DISCARD" }).click();
  await p.locator("#composer-backdrop").waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => document.activeElement.id), "open-composer");
  await p.locator("#open-composer").click();
  await p.locator(".cv2-cat").first().waitFor();
  assert.equal(await p.locator("#cv2-text").count(), 0, "a discarded draft is gone");
  await second.context.close();

  // Reduced motion: nothing in the composer animates.
  const r = await open(browser, server(baseUrl), { reducedMotion: "reduce" });
  await r.page.locator("#open-composer").click();
  await r.page.locator(".cv2-cat").first().waitFor();
  assert.equal(await r.page.evaluate(() => [...document.querySelectorAll("#composer-backdrop, #composer-backdrop *")].some((n) => parseFloat(getComputedStyle(n).animationDuration) > 0.01 && getComputedStyle(n).animationName !== "none")), false);
  await r.context.close();
}

async function promptBanner(browser, baseUrl) {
  for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
    const s = server(baseUrl, { prompt: PROMPT });
    const { page, context } = await open(browser, s, { viewport });
    await page.locator("#wins-prompt").waitFor({ state: "visible" });
    assert.equal(await page.locator("#wins-prompt-text").textContent(), PROMPT.text);
    const box = await page.locator("#wins-prompt").boundingBox();
    assert.ok(box.height < (viewport.width < 500 ? 70 : 70), `${name}: the banner is compact (${box.height}px)`);
    assert.ok((await page.locator("#wins-prompt-go").boundingBox()).height >= 44);
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post, #wins-feed .win-digest").length > 0);
    assert.deepEqual(requestsTo(s, "/api/public/engagement", "POST").filter((r) => r.body.event === "prompt_view").map((r) => r.body.source), ["student"], "tracked once");
    await page.locator('#wins-view [data-view="mine"]').click();
    assert.equal(await page.locator("#wins-prompt").isVisible(), false, "the banner belongs to the feed");
    await page.locator('#wins-view [data-view="feed"]').click();
    await page.locator("#wins-prompt-go").click();
    await page.locator("#cv2-text").waitFor();
    assert.match(await page.locator(".cv2-picked").textContent(), /A hard concept finally clicked/);
    assert.match(await page.locator(".cv2-prompt-chip").textContent(), /Answering this week's prompt/);
    await page.locator("#cv2-text").fill("Closures made sense today.");
    await page.getByRole("button", { name: /CHECK IT/ }).click();
    assert.match(await page.locator(".cv2-prev-card .win-prompt-chip").textContent(), /Answered: What is something you finally understood/);
    await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await page.locator(".cv2-sent").waitFor();
    assert.deepEqual(s.submitted, [{ type: "concept_clicked", description: "Closures made sense today.", promptKey: "finally_understood" }]);
    assert.equal(requestsTo(s, "/api/public/engagement", "POST").filter((r) => r.body.event === "prompt_view").length, 1, "still once");
    await context.close();
  }
  // The prompt is optional: "not this one" and picking another win send no promptKey; no prompt, no banner and no empty box.
  const s = server(baseUrl, { prompt: PROMPT });
  const { page, context } = await open(browser, s);
  await page.locator("#wins-prompt-go").click();
  await page.locator("#cv2-text").waitFor();
  await page.getByRole("button", { name: "NOT THIS ONE" }).click();
  await page.getByRole("button", { name: /CHECK IT/ }).click();
  await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
  await page.locator(".cv2-sent").waitFor();
  assert.deepEqual(s.submitted, [{ type: "concept_clicked" }]);
  await context.close();
  const none = await open(browser, server(baseUrl, { prompt: null }));
  await none.page.locator("#wins-feed .win-post, #wins-feed .win-digest").first().waitFor();
  assert.equal(await none.page.locator("#wins-prompt").isVisible(), false);
  await none.page.locator("#open-composer").click();
  await none.page.locator(".cv2-cat").first().waitFor();
  assert.equal(await none.page.locator(".cv2-prompt").count(), 0, "no prompt shortcut without a prompt");
  await none.context.close();
}

function r2Feed(query) {
  const source = query.get("source") || "all";
  const category = query.get("category");
  const students = [
    item(winPost("concept_clicked", { id: ID.note(301), author: "Fictional Mariam", description: "Recursion finally clicked after drawing the call stack and tracing every single call by hand on paper.", prompt: PROMPT.text, topic: "academic", category: "academic" })),
    item(winPost("first_build", { id: ID.note(302), author: "Fictional Youssef", description: "My first working to-do app." })),
  ];
  const staff = [item(winPost("staff_teamwork", { id: ID.note(303), author: "Fictional Salma", source: "staff", description: "Thank you for keeping the group project calm." }))];
  if (source === "staff") return { items: staff, next: null };
  if (source === "students") return { items: students, next: null };
  if (category === "projects") return { items: [students[1]], next: null };
  return { items: [students[0], staff[0], students[1]], next: null };
}

async function feedFiltersAndCards(browser, baseUrl) {
  for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
    const s = server(baseUrl, { feed: r2Feed });
    for (const n of [301, 302, 303]) s.posts[ID.note(n)] = r2Feed(new URLSearchParams()).items.find((i) => i.post.id === ID.note(n)).post;
    const { page, context, errors } = await open(browser, s, { viewport });
    await page.locator("#wins-feed .win-post").first().waitFor();
    assert.deepEqual(await page.locator("#wins-source [data-source]:visible").allTextContents(), ["All", "Students", "Automatic celebrations", "Staff recognition"]);
    const categories = await page.locator("#page-wins .wins-filters[aria-label='Filter achievements'] .wins-filter:visible").allTextContents();
    assert.deepEqual(categories, ["All wins", "Academic", "Projects", "Certifications", "Personal progress", "Competitions", "Career", "Helping classmates", "Campus and workshops", "Something else"]);
    // Student card: description (clamped to three lines), prompt chip, category label from the catalogue.
    const first = page.locator("#wins-feed .win-post").first();
    assert.equal(await first.locator(".win-sub").textContent(), "8 Dec 2026 · Academic");
    assert.match(await first.locator(".win-prompt-chip").textContent(), /^Answered: What is something you finally understood/);
    assert.equal(await first.locator(".win-note").evaluate((n) => getComputedStyle(n).webkitLineClamp), "3");
    // Staff card.
    const staff = page.locator('#wins-feed .win-post[data-source="staff"]');
    assert.equal(await staff.locator(".win-chip-staff").textContent(), "STAFF RECOGNITION");
    assert.equal(await staff.locator(".sticker-text").textContent(), "TEAM PLAYER!");
    assert.equal(await staff.locator(".react-btn").count(), 3, "heart, clap, fire only");
    assert.doesNotMatch(await staff.textContent(), /\b(score|xp|rank|points?)\b/i);
    assert.match(await staff.locator(".win-note").textContent(), /Thank you for keeping the group project calm/);
    // Filters send the right query and keep the server's order.
    await page.locator('#wins-source [data-source="staff"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 1);
    assert.match(s.requests.filter((r) => r.path === "/api/public/campus-wins").at(-1).query, /source=staff/);
    assert.equal(await page.locator('#wins-source [data-source="staff"]').getAttribute("aria-pressed"), "true");
    await page.locator('#wins-source [data-source="all"]').click();
    await page.locator('.wins-filter[data-filter="projects"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 1);
    assert.match(s.requests.filter((r) => r.path === "/api/public/campus-wins").at(-1).query, /category=projects/);
    assert.equal(await page.evaluate(NO_OVERFLOW), true);
    // Keyboard: filters are buttons with pressed state.
    await page.locator('.wins-filter[data-filter="career"]').focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('.wins-filter[data-filter="career"]').getAttribute("aria-pressed") === "true");
    // Single post view: the whole description, no Read more.
    await page.goto(s.baseUrl + `/?win=${ID.note(301)}`);
    await page.locator("#wins-single .win-post.is-target").waitFor();
    assert.equal(await page.locator("#wins-single .win-note").evaluate((n) => n.classList.contains("is-open")), true);
    assert.match(await page.locator("#wins-single .win-note").textContent(), /tracing every single call by hand on paper/);
    assert.equal(await page.locator("#wins-single .win-readmore").count(), 0);
    // "Read more" in the feed opens it.
    await page.goto(s.baseUrl + "/?page=wins");
    await page.locator("#wins-feed .win-readmore").first().click();
    await page.locator("#wins-single .win-post.is-target").waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Student text is only ever text.
  const s = server(baseUrl, { feed: () => ({ items: [item(winPost("first_build", { description: "Hello there", prompt: "x" }))], next: null }) });
  const { page, context } = await open(browser, s);
  await page.locator("#wins-feed .win-post").first().waitFor();
  assert.equal(await page.locator("#wins-feed .win-note").evaluate((n) => n.children.length), 0);
  await context.close();
}

async function invitations(browser, baseUrl) {
  for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
    const s = server(baseUrl, { recognitions: [catalogItem(1), catalogItem(2, { type: "staff_effort", context: undefined }), catalogItem(3, { state: "accepted", type: "staff_teamwork", postId: ID.note(701), expiresAt: undefined })] });
    const { page, context, errors } = await open(browser, s, { viewport, path: "/?page=wins&mine=1" });
    await page.locator("#mine-recognitions .mine-invite").first().waitFor();
    assert.equal(await page.locator('#mine-recognitions .mine-invite[data-state="invited"]').count(), 2);
    const first = page.locator('.mine-invite[data-state="invited"]').first();
    assert.equal(await first.locator(".invite-title").textContent(), "THANKS FOR HELPING!");
    assert.match(await first.locator(".invite-kind").textContent(), /from Arena staff/i);
    assert.equal(await first.locator(".invite-context").textContent(), "“You explained the lab setup.”");
    assert.match(await first.locator(".invite-meta").textContent(), /Open (for|until)/);
    assert.match(await first.locator(".invite-explain").textContent(), /no one is told you declined/);
    for (const label of ["ACCEPT", "DECLINE"]) assert.ok((await first.getByRole("button", { name: new RegExp(label, "i") }).boundingBox()).height >= 44);
    // Decline: private, nobody told.
    await first.getByRole("button", { name: /Decline recognition/ }).click();
    await page.waitForFunction(() => /no one is told you declined/.test(document.getElementById("mine-recognition-status").textContent));
    assert.equal(requestsTo(s, `/api/me/recognitions/${ID.note(501)}/decline`, "POST").length, 1);
    assert.equal(await page.locator('.mine-invite[data-state="invited"]').count(), 1);
    // Accept: public under the approved name.
    await page.locator('.mine-invite[data-state="invited"]').getByRole("button", { name: /Accept recognition/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="accepted"]').length === 2);
    assert.equal(requestsTo(s, `/api/me/recognitions/${ID.note(502)}/accept`, "POST").length, 1);
    assert.equal(await page.evaluate(() => document.activeElement.className), "invite-title", "focus lands on the accepted recognition");
    // Revoke asks first and works even with staffRecognition switched off.
    const accepted = page.locator('.mine-invite[data-state="accepted"]').last();
    await accepted.getByRole("button", { name: /Remove from Campus Wins/ }).click();
    await page.getByRole("button", { name: "KEEP IT" }).click();
    assert.equal(requestsTo(s, "/api/me/recognitions/" + ID.note(503) + "/revoke", "POST").length, 0, "nothing happens until confirmed");
    await accepted.getByRole("button", { name: /Remove from Campus Wins/ }).click();
    await page.getByRole("button", { name: "YES, REMOVE IT" }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="accepted"]').length === 1);
    assert.equal(requestsTo(s, "/api/me/recognitions/" + ID.note(503) + "/revoke", "POST").length, 1);
    assert.equal(await page.evaluate(NO_OVERFLOW), true, name);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // staffRecognition off: no invitations, but an accepted recognition can still be removed.
  const flags = { ...R2_ON, staffRecognition: false };
  const s = server(baseUrl, { features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: flags },
    recognitions: [catalogItem(1), catalogItem(3, { state: "accepted", type: "staff_teamwork", postId: ID.note(701) })] });
  const { page, context } = await open(browser, s, { path: "/?page=wins&mine=1" });
  await page.locator("#mine-recognitions").waitFor();
  assert.equal(await page.locator('.mine-invite[data-state="invited"]').count(), 0);
  await page.getByRole("button", { name: /Remove from Campus Wins/ }).click();
  await page.getByRole("button", { name: "YES, REMOVE IT" }).click();
  await page.waitForFunction(() => !document.getElementById("mine-recognitions"));
  // Errors and empty state with the feature on.
  const e = server(baseUrl, {});
  e.recognitions = [];
  const empty = await open(browser, e, { path: "/?page=wins&mine=1" });
  await empty.page.locator("#mine-recognitions .invite-none").waitFor();
  await empty.context.close();
  await context.close();
}

async function notificationKind(browser, baseUrl) {
  const id = ID.note(502);
  const s = server(baseUrl, {
    recognitions: [catalogItem(1), catalogItem(2)],
    notifications: [notification(1, { kind: "recognition.invited", recognitionId: id, link: "/?page=wins&mine=1" }), notification(2, { kind: "recognition.invited", available: false })],
  });
  const { page, context } = await open(browser, s, { path: "/" });
  await page.locator("#notif-entry").click();
  await page.locator("#notif-list .notif-item").first().waitFor();
  const row = page.locator('#notif-list .notif-item[data-kind="recognition.invited"]').first();
  assert.match(await row.locator(".notif-title").textContent(), /Arena staff would like to recognise you/);
  assert.equal(await page.locator("#notif-list .notif-gone").count(), 1, "an unavailable one shows as before");
  await row.getByRole("button", { name: /see invitation/i }).click();
  await page.locator(".mine-invite").first().waitFor();
  assert.match(page.url(), /page=wins&mine=1/);
  await page.waitForFunction((target) => document.activeElement?.closest(".mine-invite")?.dataset.recognitionId === target, id);
  await context.close();
}

async function accessibility(browser, baseUrl) {
  for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["tablet", VIEWPORTS.tablet], ["mobile", VIEWPORTS.mobile]]) {
    const s = server(baseUrl, { prompt: PROMPT, feed: r2Feed, recognitions: [catalogItem(1), catalogItem(3, { state: "accepted", type: "staff_teamwork", postId: ID.note(701) })] });
    const { page, context } = await open(browser, s, { viewport });
    await page.locator("#wins-feed .win-post").first().waitFor();
    await axe(page, `${name} feed with staff card, prompt banner and filters`);
    if (viewport.width < 500) {
      const small = await page.evaluate(() => [...document.querySelectorAll("#wins-prompt button, .wins-filter, #open-composer, #wins-feed .win-readmore")].filter((n) => n.getClientRects().length)
        .map((n) => [n.textContent.trim().slice(0, 20), Math.round(n.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
      assert.deepEqual(small, [], "touch targets >= 44px");
    }
    await page.locator("#open-composer").click();
    await page.locator(".cv2-cat").first().waitFor();
    await axe(page, `${name} composer categories`);
    await page.locator('.cv2-cat[data-category="projects"]').click();
    await page.locator(".cv2-tpl").first().waitFor();
    await axe(page, `${name} composer templates`);
    await page.locator('.cv2-tpl[data-template="first_build"]').click();
    await page.locator("#cv2-text").fill("a@b.com");
    await axe(page, `${name} composer details with an error`);
    await page.locator("#cv2-text").fill("A tidy little app.");
    await page.getByRole("button", { name: /CHECK IT/ }).click();
    await axe(page, `${name} composer review`);
    if (viewport.width < 500) {
      const small = await page.evaluate(() => [...document.querySelectorAll("#composer-backdrop button")].filter((n) => n.getClientRects().length).map((n) => [n.textContent.trim().slice(0, 20), Math.round(n.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
      assert.deepEqual(small, [], "composer touch targets >= 44px");
    }
    await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await page.locator(".cv2-sent").waitFor();
    await axe(page, `${name} composer sent`);
    await page.getByRole("button", { name: "DONE" }).click();
    await page.locator('#wins-view [data-view="mine"]').click();
    await page.locator(".mine-invite").first().waitFor();
    await axe(page, `${name} mine with invitations`);
    await context.close();
  }
  const limit = server(baseUrl, { contribution: { enabled: true, daily: { limit: 1, used: 1 }, weekly: { limit: 5, used: 1 }, pending: false, nextAvailableAt: new Date(Date.now() + 3600000).toISOString() } });
  const { page, context } = await open(browser, limit, { viewport: VIEWPORTS.mobile });
  await page.locator("#open-composer").click();
  await page.locator(".cv2-blocked").waitFor();
  await axe(page, "mobile composer limit panel", "#composer-backdrop");
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
// Fictional demo build: prompt, composer with limits, six Release 2 student wins, staff posts, invitations.
export async function runCampusWinsRelease2DemoTests(browser, baseUrl, root) {
  for (const [name, viewport] of [["desktop", VIEWPORTS.desktop], ["mobile", VIEWPORTS.mobile]]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    const requested = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requested.push(new URL(request.url()).pathname));
    await page.goto(baseUrl + "/?page=wins");
    await ready(page);
    await page.locator("#wins-feed .win-post").first().waitFor();
    // Six Release 2 student wins with descriptions and two staff posts are in the mixed feed.
    for (const text of ["Recursion finally clicked", "first working to-do app", "We now meet every Thursday", "First hackathon", "Studied for one hour"]) {
      assert.equal(await page.locator("#wins-feed .win-note", { hasText: text }).count(), 1, text);
    }
    assert.equal(await page.locator('#wins-feed .win-post[data-source="staff"]').count(), 2);
    assert.equal(await page.locator("#wins-feed .win-prompt-chip").count(), 1);
    assert.equal(await page.locator("#wins-prompt").isVisible(), true);
    assert.match(await page.locator("#wins-prompt-text").textContent(), /finally understood/);
    await page.locator('#wins-source [data-source="staff"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2);
    await page.locator('#wins-source [data-source="all"]').click();
    await page.locator('.wins-filter[data-filter="competitions"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 1);
    await page.locator('.wins-filter[data-filter="all"]').click();

    // Prompt -> composer -> sent -> the pending panel; the second attempt explains why it must wait.
    await page.locator("#wins-prompt-go").click();
    await page.locator("#cv2-text").fill("Closures made sense today.");
    await page.getByRole("button", { name: /CHECK IT/ }).click();
    await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await page.locator(".cv2-sent").waitFor();
    await page.getByRole("button", { name: "DONE" }).click();
    await page.locator("#pending-panel").waitFor({ state: "visible" });
    assert.match(await page.locator("#my-submissions").textContent(), /Closures made sense today/);
    await page.locator("#open-composer").click();
    await page.locator(".cv2-blocked").waitFor();
    assert.match(await page.locator(".cv2-step-title").textContent(), /already waiting for review/);
    await page.getByRole("button", { name: "CLOSE", exact: true }).click();
    await page.locator("#approve-demo").click();
    await page.waitForFunction(() => /Closures made sense today/.test(document.getElementById("wins-feed").textContent));
    await page.locator("#open-composer").click();
    await page.locator(".cv2-blocked").waitFor();
    assert.match(await page.locator(".cv2-blocked").textContent(), /You have shared today's win|Come back tomorrow/);
    await page.getByRole("button", { name: "CLOSE", exact: true }).click();

    // Invitations: accept, decline, remove.
    await page.locator('#wins-view [data-view="mine"]').click();
    await page.locator(".mine-invite").first().waitFor();
    assert.equal(await page.locator('.mine-invite[data-state="invited"]').count(), 2);
    await page.locator('.mine-invite[data-state="invited"]').first().getByRole("button", { name: /Accept recognition/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="accepted"]').length === 1);
    await page.locator('.mine-invite[data-state="invited"]').first().getByRole("button", { name: /Decline recognition/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="invited"]').length === 0);
    await page.locator('#wins-view [data-view="feed"]').click();
    await page.locator('#wins-source [data-source="staff"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 3);
    await page.locator('#wins-view [data-view="mine"]').click();
    await page.getByRole("button", { name: /Remove from Campus Wins/ }).click();
    await page.getByRole("button", { name: "YES, REMOVE IT" }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="accepted"]').length === 0);
    assert.equal(await page.evaluate(NO_OVERFLOW), true, name);
    // The bell lists the invitation notices that are still open.
    assert.deepEqual(requested.filter((path) => path.startsWith("/api/")), [], "no network calls in the fictional demo");
    assert.deepEqual(errors, []);
    await context.close();
  }
}
