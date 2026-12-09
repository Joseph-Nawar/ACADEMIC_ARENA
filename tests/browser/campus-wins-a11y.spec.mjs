// Accessibility pass for the Campus Wins V2 surfaces: axe-core (WCAG 2.2 A/AA + best practice, including colour contrast) on every
// state, plus the behaviours axe cannot see: keyboard operation, focus management, accessible names, announcements, reduced motion
// and touch-target size. Fictional data; the scripted BFF of campus-wins-v2-harness.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { ALL_ON, ID, createServer, digest, install, item, notification, post, ready, v2Look } from "./campus-wins-v2-harness.mjs";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const VIEWPORTS = { desktop: { width: 1280, height: 900 }, mobile: { width: 375, height: 812 } };

async function open(browser, s, { viewport, path = "/", reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const page = await context.newPage();
  await install(page, s);
  await page.goto(s.baseUrl + path);
  await ready(page);
  return { page, context };
}

// Runs axe over the whole document; any violation (impact any) fails with the rule, the nodes and the fix hint.
async function axe(page, label, { include } = {}) {
  await page.evaluate(AXE);
  const result = await page.evaluate(async (scope) => window.axe.run(scope ? { include: [[scope]] } : document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
    resultTypes: ["violations"],
  }), include || null);
  const violations = result.violations
    // The page is a single-view app: only one <main> and one h1 exist, but best-practice "region/landmark" rules on hidden demo stamps are noise.
    .map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")} :: ${(v.nodes[0].any[0]?.message || v.nodes[0].failureSummary || "").split("\n")[0]}`);
  for (const v of violations) FINDINGS.add(`${label}: ${v}`);
}
const FINDINGS = new Set();

const touchTargets = (page, selector, min, label) => page.evaluate(([sel, size]) => [...document.querySelectorAll(sel)]
  .filter((node) => node.getClientRects().length)
  .map((node) => [node.className || node.id || node.tagName, Math.round(node.getBoundingClientRect().width), Math.round(node.getBoundingClientRect().height)])
  .filter(([, w, h]) => w < size || h < size), [selector, min]).then((small) => assert.deepEqual(small, [], `${label}: every control is at least ${min}px`));

export async function runCampusWinsAccessibilityTests(browser, baseUrl) {
  FINDINGS.clear();
  try { await scenarios(browser, baseUrl); } finally { if (FINDINGS.size) console.log("AXE FINDINGS:\n" + [...FINDINGS].join("\n")); }
  assert.equal(FINDINGS.size, 0, "axe found accessibility violations (listed above)");
}

async function scenarios(browser, baseUrl) {
  const server = (over = {}) => Object.assign(createServer({
    character: { saved: true, activeLook: "v2", revision: 1, classic: null, v2: v2Look({ character: "kofi" }), showOnLeaderboard: false, showOnCampusWins: true, studioEnabled: true, owned: [] },
    recognition: { autoCelebrate: false, canRestore: 2, items: [
      { tier: "champion", period: "Week 5", state: "public", postId: ID.champion, earnedAt: "2026-12-05T10:00:00.000Z" },
      { tier: "podium", period: "Week 6", state: "awaiting_consent", earnedAt: "2026-12-08T10:00:00.000Z" },
      { tier: "podium", period: "Week 4", state: "private", earnedAt: "2026-11-28T10:00:00.000Z" },
      { tier: "elite", period: "Week 3", state: "earlier", earnedAt: "2026-11-21T10:00:00.000Z" },
      { tier: "podium", period: "Week 2", state: "withdrawn", earnedAt: "2026-11-14T10:00:00.000Z" },
    ] },
    submissions: [{ id: ID.student, type: "project", status: "pending", created: "5 Dec 2026" }, { id: ID.student2, type: "helped", status: "approved", created: "1 Dec 2026" }],
    notifications: [
      notification(1, { kind: "achievement.earned", category: "achievements", tier: "champion", period: "Week 5" }),
      notification(2, { kind: "celebration.invitation", category: "achievements", tier: "podium", period: "Week 6", invitation: "pending" }),
      notification(3, { count: 3 }), notification(4, { read: true }),
    ],
    summary: { enabled: true, unread: 3, latestWinAt: new Date().toISOString(), winsSeenAt: null, celebration: null, popups: true },
    baseUrl,
  }, over));

  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    const mobile = viewport.width < 500;
    // ---- Feed (mixed, digest, celebrations, students), with focus + names ----
    {
      const s = server();
      s.posts[ID.champion] = post("champion");
      const { page, context } = await open(browser, s, { viewport, path: "/?page=wins" });
      await page.locator("#wins-feed .win-post").first().waitFor();
      await axe(page, `${name} feed`);
      assert.equal(await page.locator("#wins-status").getAttribute("role"), "status", "feed status is announced");
      // Filters are a labelled group of toggle buttons with a pressed state.
      assert.equal(await page.locator('#wins-source [aria-pressed="true"]').count(), 1, "exactly one source filter is pressed");
      for (const name of await page.locator("#wins-feed .win-post button").evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label") || n.textContent.trim()))) assert.ok(name.length > 0, "every reaction button has an accessible name");
      // Reactions are keyboard operable and announce their state.
      const react = page.locator("#wins-feed .win-post .react-btn, #wins-feed .win-post [data-reaction]").first();
      if (await react.count()) {
        await react.focus();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(150);
        assert.ok(["true", "false"].includes(await react.getAttribute("aria-pressed")), "a reaction exposes aria-pressed");
      }
      if (mobile) await touchTargets(page, "#wins-feed .win-post button, #wins-source button, #wins-view button", 36, "feed controls");
      // Digest: opening a week keeps focus inside the feed and is reachable by keyboard.
      const open_ = page.locator("#wins-feed .digest-open");
      if (await open_.count()) { await open_.first().focus(); assert.equal(await page.evaluate(() => document.activeElement.className.includes("digest-open")), true); }
      await page.locator('#wins-source [data-source="celebrations"]').click().catch(() => {});
      await page.waitForTimeout(200);
      await axe(page, `${name} celebrations filter`);
      await context.close();
    }
    // ---- Home preview ----
    {
      const s = server();
      const { page, context } = await open(browser, s, { viewport });
      await page.locator("#around-list .around-item").first().waitFor();
      await axe(page, `${name} home preview`);
      assert.ok(await page.locator("#around-campus").getAttribute("aria-labelledby"), "Around Campus is a labelled region");
      await context.close();
    }
    // ---- Notification centre: keyboard open, focus in, Escape returns, names, targets ----
    {
      const s = server();
      const { page, context } = await open(browser, s, { viewport });
      const bell = page.locator("#notif-entry");
      assert.match(await bell.getAttribute("aria-label"), /Notifications, 3 unread/, "the bell names its unread count");
      await bell.focus();
      await page.keyboard.press("Enter");
      await page.locator("#notif-list .notif-item").first().waitFor();
      assert.equal(await bell.getAttribute("aria-expanded"), "true");
      assert.equal(await page.evaluate(() => document.getElementById("notif-panel").contains(document.activeElement)), true, "focus moves into the panel");
      await axe(page, `${name} notification panel`);
      if (mobile) await touchTargets(page, "#notif-panel button", 36, "notification panel");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.getElementById("notif-panel").hidden);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "notif-entry", "Escape returns focus to the bell");
      await context.close();
    }
    // ---- Mine view + consent controls ----
    {
      const s = server();
      s.posts[ID.champion] = post("champion");
      const { page, context } = await open(browser, s, { viewport, path: "/?page=wins&mine=1" });
      await page.locator("#mine-auto").waitFor();
      await axe(page, `${name} mine view`);
      const toggle = page.locator("#mine-auto");
      assert.ok((await page.locator("label:has(#mine-auto)").count()) === 1 || (await toggle.getAttribute("aria-label")), "the consent switch has a label");
      await toggle.focus();
      await page.keyboard.press("Space");
      await page.waitForFunction(() => /are on|couldn't be saved/.test(document.querySelector(".mine-status")?.textContent || ""));
      assert.equal(await page.locator(".mine-status").first().getAttribute("role"), "status", "the save result is announced");
      if (mobile) await touchTargets(page, "#wins-mine button, #wins-mine .switch-row, #wins-mine label", 36, "mine controls");
      await context.close();
    }
    // ---- Celebration pop-up: not a focus trap that steals focus, announced, dismissible, reduced motion ----
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const s = server();
      s.summary.celebration = { id: ID.note(9), tier: "champion", period: "Week 5" };
      const { page, context } = await open(browser, s, { viewport, reducedMotion });
      await page.locator("#arena-celebrate").waitFor({ state: "visible" });
      if (reducedMotion === "no-preference") await axe(page, `${name} pop-up`);
      assert.equal(await page.locator("#arena-celebrate").getAttribute("aria-labelledby"), "arena-celebrate-title");
      await page.waitForFunction(() => document.querySelector("#arena-announce")?.textContent.length > 0, null, { timeout: 4000 });
      const confetti = await page.locator("#arena-celebrate .arena-confetti i").count();
      if (reducedMotion === "reduce") assert.equal(confetti, 0, "no confetti under prefers-reduced-motion");
      const motion = await page.evaluate(() => [...document.querySelectorAll("#arena-celebrate, #arena-celebrate *")].some((n) => parseFloat(getComputedStyle(n).animationDuration) > 0.01 && getComputedStyle(n).animationName !== "none"));
      if (reducedMotion === "reduce") assert.equal(motion, false, "no running animation under prefers-reduced-motion");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.getElementById("arena-celebrate").hidden);
      await context.close();
    }
  }

  // ---- Staff management screens (recognition health, recovery, engagement) ----
  {
    const admin = { authenticated: true, csrfToken: "x".repeat(43), user: { role: "admin", mustChangePassword: false, mfaRequired: false } };
    const s = createServer({ session: admin });
    s.baseUrl = baseUrl;
    s.staff.handler = (route, path) => {
      const respond = (payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
      if (path === "/api/staff/recognition/health") return respond({ flags: { recognitionIntake: true, autoCelebrations: true, notifications: true }, cutoff: "2026-12-01T00:00:00Z", lastSuccessAt: "2026-12-08T09:00:00Z",
        stale: true, pending: 2, retrying: 1, stalled: 1, reconcileSuggested: 1, failures: [{ ref: "ref-7", period: "Week 5", step: "post", sqlstate: "23505", attempts: 8, state: "stalled" }] });
      if (path === "/api/staff/engagement") return respond({ weeks: [] });
      if (path === "/api/staff/campus-wins/pending") return respond({ posts: [] });
      if (path === "/api/staff/campus-wins/history") return respond({ posts: [] });
      if (path === "/api/staff/leaderboards/history") return respond({ publications: [] });
      if (path === "/api/staff/rewards") return respond({ periods: [] });
      return respond({ error: "not_found" }, 404);
    };
    for (const [name, viewport] of Object.entries(VIEWPORTS)) {
      const { page, context } = await open(browser, s, { viewport });
      await page.locator("#staff-nav").waitFor({ state: "visible" });
      await page.locator("#staff-nav").click();
      await page.locator("#staff-recognition").waitFor({ state: "visible" });
      await page.waitForFunction(() => document.getElementById("rec-health").dataset.state === "stale");
      await axe(page, `${name} staff desk`);
      assert.equal(await page.locator("#rec-health").getAttribute("role"), "status", "the health line is announced");
      assert.match(await page.locator("#rec-failures button").getAttribute("aria-label"), /Retry item ref-7/, "retry names the item");
      if (viewport.width < 500) await touchTargets(page, "#staff-recognition button", 36, "staff recognition controls");
      await context.close();
    }
  }
}
