// Week selector: default week, switching, own rank, empty states, slow
// responses, withdrawn weeks, keyboard, desktop and mobile. Mocked BFF, fictional data.
import assert from "node:assert/strict";
import { join } from "node:path";

const fulfill = (route, payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
const ready = (page) => page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 8000 });
const week = (number, latest) => ({ key: `2026-27:${number}`, year: "2026-27", week: number, basis: number === 5 ? "quizzes_then_scores" : "weight_then_grades", latest });
const rowsFor = (number, level) => Array.from({ length: 10 }, (_, index) => ({ position: index + 1, name: `W${number}L${level} Student ${String.fromCharCode(65 + index)}`,
  ...((index === 0 && number === 6) || (index === 5 && number === 5) ? { avatar: "mariam", style: "cartoon3d", tone: "gold", badge: "♥", personalized: true } : { avatar: "omar", personalized: false }) }));

async function open(browser, baseUrl, { viewport, signedIn = false, weeks = [6, 5], hold = {} }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const state = { weeks, hold, requests: [], errors: [], standing: { 5: { state: "ranked", level: 5, position: 14 }, 6: { state: "absent" } } };
  page.on("pageerror", (error) => state.errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/public/features") return fulfill(route, { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false });
    if (url.pathname === "/api/auth/session") return fulfill(route, signedIn ? { authenticated: true, csrfToken: "c".repeat(43), user: { username: "quiet-river", role: "student", mustChangePassword: false } } : { authenticated: false });
    if (url.pathname === "/api/me/standing") return fulfill(route, state.standing[url.searchParams.get("week").split(":")[1]]);
    if (url.pathname === "/api/public/leaderboards") {
      const asked = url.searchParams.get("week"); const number = asked ? Number(asked.split(":")[1]) : state.weeks[0];
      state.requests.push([url.searchParams.get("level"), asked]);
      const list = state.weeks.map((item, index) => week(item, index === 0));
      const payload = state.weeks.includes(number)
        ? { level: 4, week: `2026-27:${number}`, weeks: list, releaseLabel: `week ${number}`, publishedAt: "2026-12-20", rows: rowsFor(number, url.searchParams.get("level")) }
        : { level: 4, week: null, weeks: list, releaseLabel: null, publishedAt: null, rows: [] };
      if (state.hold[number]) await state.hold[number];
      return fulfill(route, payload);
    }
    if (url.pathname === "/api/public/campus-wins") return fulfill(route, { posts: [] });
    return fulfill(route, { error: "not_found" }, 404);
  });
  await page.goto(baseUrl);
  await ready(page);
  return { page, state, context };
}
const shown = (page) => page.evaluate(() => ({ subtitle: document.querySelector("#leaderboard-subtitle").textContent, method: document.querySelector("#leaderboard-subtitle + span").textContent,
  first: document.querySelector("#name-1").textContent, podium: !document.querySelector(".podium-zone").hidden, firstArt: document.querySelector("#art-1").getAttribute("src"),
  pressed: [...document.querySelectorAll("#week-tabs [aria-pressed=true]")].map((item) => item.textContent), overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
const waitFirst = (page, text) => page.waitForFunction((value) => !document.querySelector(".podium-zone").hidden && document.querySelector("#name-1").textContent.includes(value), text);

export async function runWeeklyLeaderboardTests(browser, baseUrl, root) {
  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["mobile", { width: 390, height: 844 }], ["small", { width: 320, height: 640 }]]) {
    const { page, state, context } = await open(browser, baseUrl, { viewport, signedIn: true });
    await waitFirst(page, "W6L4");
    let view = await shown(page);
    assert.deepEqual([view.subtitle, view.method, view.pressed], ["Week 10 · Quiz Leaderboard", "Ranked by score of weight, then grade sum.", ["Week 10"]], "the latest week is the default");
    const wide = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((item) => item.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .map((item) => `${item.tagName}#${item.id}.${item.className} ${Math.round(item.getBoundingClientRect().right)}/${document.documentElement.clientWidth}`).slice(0, 8).join("; "));
    assert.equal(view.overflow, false, `${label}: no horizontal overflow (${wide})`);
    assert.deepEqual(await page.locator("#week-tabs button").allTextContents(), ["Week 5", "Week 10"]);
    await page.locator("#week-standing").waitFor({ state: "visible" });
    assert.match(await page.locator("#week-standing").textContent(), /not on the Week 10 leaderboard/);
    assert.doesNotMatch(await page.locator("#week-standing").textContent(), /#\d/, "never an incorrect rank");
    await page.screenshot({ path: join(root, "test-results", `weekly-${label}-week6.png`) });
    const weekSixArt = view.firstArt;

    await page.locator("#week-tabs button", { hasText: "Week 5" }).focus();
    await page.keyboard.press("Enter");
    await waitFirst(page, "W5L4");
    view = await shown(page);
    assert.deepEqual([view.subtitle, view.method, view.pressed], ["Week 5 · Quiz Leaderboard", "Ranked by quizzes attended, then quiz scores.", ["Week 5"]]);
    await page.waitForFunction(() => /Your Week 5 rank: #14 in Level 5/.test(document.querySelector("#week-standing").textContent));
    const sixth = await page.locator(".rank-row img").nth(2).getAttribute("src");
    assert.match(sixth, /mariam/); assert.match(weekSixArt, /mariam/, "the same character in both weeks");
    await page.screenshot({ path: join(root, "test-results", `weekly-${label}-week5.png`) });

    await page.locator(".level-tabs [data-level='6']").click();
    await waitFirst(page, "W5L6");
    assert.deepEqual(state.requests.at(-1), ["6", "2026-27:5"], "the level changes inside the chosen week");
    assert.deepEqual(state.errors, []);
    await context.close();
  }

  // A slow Week 5 answer must never land under the Week 10 label.
  let release; const gate = new Promise((resolve) => { release = resolve; });
  const slow = await open(browser, baseUrl, { viewport: { width: 1280, height: 900 }, hold: { 5: gate } });
  await waitFirst(slow.page, "W6L4");
  await slow.page.locator("#week-tabs button", { hasText: "Week 5" }).click();
  let view = await shown(slow.page);
  assert.deepEqual([view.podium, view.subtitle], [false, "Week 5 · Quiz Leaderboard"], "old rows are gone while the new week loads");
  await slow.page.locator("#week-tabs button", { hasText: "Week 10" }).click();
  await waitFirst(slow.page, "W6L4");
  const late = slow.page.waitForResponse((response) => response.url().includes("week=2026-27%3A5"));
  release(); await late;
  await slow.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  view = await shown(slow.page);
  assert.deepEqual([view.first.includes("W6L4"), view.subtitle, view.pressed], [true, "Week 10 · Quiz Leaderboard", ["Week 10"]]);
  assert.equal(await slow.page.locator("#week-standing").isVisible(), false, "signed-out visitors get no own-rank line");

  // The chosen week is taken down while the page is open: fall back to the latest one.
  await slow.page.locator("#week-tabs button", { hasText: "Week 5" }).click();
  await waitFirst(slow.page, "W5L4");
  slow.state.weeks = [6];
  await slow.page.locator(".level-tabs [data-level='5']").click();
  await waitFirst(slow.page, "W6L5");
  assert.equal(await slow.page.locator("#week-tabs").isVisible(), false, "one week needs no selector");
  assert.deepEqual(slow.state.errors, []);
  await slow.context.close();

  // Later weeks appear from data alone, and a long season still fits a phone.
  const season = await open(browser, baseUrl, { viewport: { width: 390, height: 844 }, weeks: [14, 13, 12, 11, 10, 9, 8, 7, 6, 5] });
  await waitFirst(season.page, "W14L4");
  view = await shown(season.page);
  assert.deepEqual([view.overflow, view.pressed], [false, ["Week 14"]]);
  assert.ok(await season.page.evaluate(() => { const tab = document.querySelector("#week-tabs .active").getBoundingClientRect(); return tab.left >= 0 && tab.right <= innerWidth + 1; }), "the active week is in view");
  await season.page.screenshot({ path: join(root, "test-results", "weekly-mobile-season.png") });
  await season.context.close();
}
