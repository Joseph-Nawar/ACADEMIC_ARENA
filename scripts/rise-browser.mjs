// Browser acceptance for the Rise prototypes: flows, scenarios, keyboard,
// reduced motion, responsive widths, axe, offline/CSP and production isolation.
//   npm run test:rise:browser            checks only
//   RISE_SHOTS=1 npm run test:rise:browser   also refresh docs/rise/screenshots
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startShowcase } from "./rise-showcase.mjs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const SHOTS = process.env.RISE_SHOTS ? join(root, "docs/rise/screenshots") : null;
const DIRECTIONS = ["athlete", "circuit", "vault"];
const VIEWS = ["arena", "pass", "collection"];
const SCENARIOS = ["new", "partway", "earned", "complete", "pending", "break", "returning"];
const WIDTHS = [320, 390, 768, 1024, 1440];

const { server, url } = await startShowcase({ port: 0 });
const origin = new URL(url).origin;
const browser = await chromium.launch();
const problems = [];
const results = [];

async function open(query, { width = 1440, reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, reducedMotion });
  const page = await context.newPage();
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => console.error(`CSP ${event.violatedDirective} ${event.blockedURI}`));
  });
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) problems.push(`${query}: ${message.text()}`); });
  page.on("pageerror", (error) => problems.push(`${query}: ${error.message}`));
  page.on("response", (response) => { if (response.status() >= 400) problems.push(`${query}: HTTP ${response.status()} ${response.url()}`); });
  page.on("request", (request) => { if (new URL(request.url()).origin !== origin) problems.push(`${query}: external request ${request.url()}`); });
  await page.goto(`${url}?${query}`);
  await page.waitForLoadState("networkidle");
  return page;
}
const close = (page) => page.context().close();
const view = (page) => page.evaluate(() => window.riseShowcase.view());
const dialogOpen = (page) => page.evaluate(() => document.getElementById("reveal").open);
const focusKey = (page, key) => page.locator(`[data-focus="${key}"]`).first();
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
// Wait until running animations finish so screenshots and axe see final state.
const settle = async (page) => {
  await page.waitForTimeout(1300);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
};
const shot = async (page, name, fullPage = true) => {
  if (!SHOTS) return;
  await settle(page);
  await page.screenshot({ path: join(SHOTS, `${name}.jpg`), type: "jpeg", quality: 70, fullPage });
};

async function axe(page, label) {
  await settle(page);
  await page.evaluate(AXE);
  const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] })).violations
    .map((v) => `${v.id} [${v.impact}] ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`));
  assert.deepEqual(violations, [], `axe: ${label}`);
}

async function check(name, run) {
  try { await run(); results.push(["pass", name]); console.log("ok  ", name); }
  catch (error) { results.push(["fail", name]); console.log("FAIL", name, "\n     ", error.message.split("\n").slice(0, 8).join("\n      ")); }
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });

for (const d of DIRECTIONS) {
  await check(`${d}: navigation, locked and unlocked rewards, preview, equip`, async () => {
    const page = await open(`d=${d}`);
    for (const name of ["pass", "collection", "arena"]) {
      await focusKey(page, `nav-${name}`).click();
      assert.equal(new URL(page.url()).searchParams.get("view"), name);
      assert.equal(await focusKey(page, `nav-${name}`).getAttribute("aria-current"), "page");
    }
    await focusKey(page, "nav-pass").click();
    for (let tier = 1; tier <= 10; tier += 1) assert.ok(await focusKey(page, `tier-${tier}`).count(), `tier ${tier} present`);

    // Locked: previewable, never equippable, and preview saves nothing.
    const before = (await view(page)).equipped;
    await focusKey(page, "tier-6").click();
    const detail = page.locator("[data-detail]");
    assert.match(await detail.innerText(), /sunrise stadium/i);
    assert.equal(await detail.getByRole("button", { name: /^equip/i }).count(), 0, "locked reward offers no equip");
    await detail.getByRole("button", { name: /preview/i }).click();
    assert.deepEqual((await view(page)).equipped, before, "preview does not equip");

    // Unlocked: equip changes only the fictional world.
    await focusKey(page, "tier-5").click();
    await page.locator("[data-detail]").getByRole("button", { name: /^equip/i }).click();
    assert.equal((await view(page)).equipped.frame, "frame.relay");
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length), 0, "nothing persisted");
    await close(page);
  });

  await check(`${d}: verified import, reveal, dismiss, equip, completion, next season, reset`, async () => {
    const page = await open(`d=${d}`);
    assert.equal((await view(page)).xp, 430);
    await page.getByRole("button", { name: "Simulate verified import" }).click();
    await page.locator("#reveal[open]").waitFor();
    assert.equal((await view(page)).xp, 520);
    assert.match(await page.locator("#reveal").innerText(), /tier 6 reached/i);
    await page.getByRole("button", { name: /next reward/i }).click();
    await page.locator("#reveal[open]").waitFor();
    assert.match(await page.locator("#reveal").innerText(), /tier 7 reached/i);
    assert.equal(await page.locator("#reveal").getByRole("button", { name: "Equip now" }).count(), 0, "concept apparel cannot be worn");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    assert.equal(await dialogOpen(page), false, "Escape dismisses the queue");

    await page.getByRole("button", { name: "Finish season" }).click();
    await page.locator("#reveal[open]").waitFor();
    for (let i = 0; i < 10; i += 1) {
      const next = page.locator("#reveal").getByRole("button", { name: /next reward/i });
      if (!(await next.count())) break;
      await next.click();
      await page.locator("#reveal[open]").waitFor();
    }
    assert.match(await page.locator("#reveal").innerText(), /season complete/i);
    await shot(page, `${d}-desktop-completion-reveal`, false);
    await page.locator("#reveal").getByRole("button", { name: "Equip now" }).click();
    const done = await view(page);
    assert.equal(done.complete, true);
    assert.equal(done.tiersReached, 10);
    assert.equal(done.equipped.scene, "scene.summit");
    assert.equal(await page.getByRole("button", { name: "Simulate verified import" }).isDisabled(), true);

    await page.getByRole("button", { name: "Start next season" }).click();
    const next = await view(page);
    assert.equal(next.xp, 0);
    assert.equal(next.seasonNumber, 2);
    assert.equal(next.history.length, 2);
    assert.equal(next.lifetimeXp, done.lifetimeXp, "lifetime XP survives the season reset");
    assert.equal(next.equipped.scene, "scene.summit", "earned rewards survive the season reset");
    assert.match(await page.locator("#stage").innerText(), /season 1/i);

    await page.getByRole("button", { name: "Reset" }).click();
    const reset = await view(page);
    assert.deepEqual([reset.xp, reset.seasonNumber, reset.history.length], [430, 1, 1]);
    await close(page);
  });

  await check(`${d}: all seven scenarios`, async () => {
    const page = await open(`d=${d}`);
    const expected = {
      new: (v) => v.xp === 0 && v.tiersReached === 0 && v.history.length === 0,
      partway: (v) => v.xp === 430 && v.tiersReached === 5,
      earned: (v) => v.xp === 520 && v.tiersReached === 7,
      complete: (v) => v.complete && v.tiersReached === 10,
      pending: (v) => v.pendingWeeks.length === 1,
      break: (v) => v.onBreak,
      returning: (v) => v.momentum.current === 0 && v.momentum.best === 3,
    };
    for (const scenario of SCENARIOS) {
      await page.getByRole("combobox", { name: "Scenario" }).selectOption(scenario);
      assert.ok(expected[scenario](await view(page)), `scenario ${scenario}`);
      if (scenario === "earned") { await page.locator("#reveal[open]").waitFor(); await page.keyboard.press("Escape"); }
      if (scenario === "returning") assert.match(await page.locator("#stage").innerText(), /welcome back/i);
      if (scenario === "pending") assert.match(await page.locator("#stage").innerText(), /verif/i);
    }
    await close(page);
  });

  await check(`${d}: keyboard only`, async () => {
    const page = await open(`d=${d}`);
    const tabTo = async (selector) => {
      for (let i = 0; i < 120; i += 1) {
        await page.keyboard.press("Tab");
        if (await page.evaluate((s) => document.activeElement?.matches(s), selector)) {
          assert.ok(await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== "none" || s.boxShadow !== "none"; }), `${selector} shows focus`);
          return;
        }
      }
      assert.fail(`not reachable by Tab: ${selector}`);
    };
    await tabTo('[data-focus="nav-pass"]');
    await page.keyboard.press("Enter");
    assert.equal(new URL(page.url()).searchParams.get("view"), "pass");
    await tabTo('[data-focus="tier-2"]');
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), "tier-2", "focus survives the re-render");
    assert.match(await page.locator("[data-detail]").innerText(), /spark crest/i);
    await tabTo('[data-detail] button');
    await focusKey(page, "lab-Simulate verified import").focus();
    await page.keyboard.press("Enter");
    await page.locator("#reveal[open]").waitFor();
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      assert.ok(await page.evaluate(() => document.getElementById("reveal").contains(document.activeElement) || document.activeElement === document.body), "focus stays in the dialog");
    }
    await page.keyboard.press("Escape");
    await close(page);
  });

  await check(`${d}: reduced motion runs no animation`, async () => {
    const page = await open(`d=${d}`, { reducedMotion: "reduce" });
    for (const name of VIEWS) {
      await focusKey(page, `nav-${name}`).click();
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0, name);
    }
    await page.getByRole("button", { name: "Simulate verified import" }).click();
    await page.locator("#reveal[open]").waitFor();
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0, "reveal");
    assert.equal((await view(page)).xp, 520);
    await close(page);
  });

  await check(`${d}: no horizontal overflow at ${WIDTHS.join("/")}`, async () => {
    for (const width of WIDTHS) {
      const page = await open(`d=${d}`, { width, reducedMotion: "reduce" });
      for (const name of VIEWS) {
        if (name !== "arena") await focusKey(page, `nav-${name}`).click();
        assert.ok((await overflow(page)) <= 0, `${name} @ ${width}px overflows by ${await overflow(page)}`);
      }
      await close(page);
    }
  });

  await check(`${d}: phone selection brings the detail panel into view`, async () => {
    const page = await open(`d=${d}&view=pass&s=complete`, { width: 390, reducedMotion: "reduce" });
    await focusKey(page, "tier-10").click();
    const box = await page.locator("[data-detail]").boundingBox();
    assert.ok(box.y < 844 - 200 && box.y + box.height > 200, `panel at ${Math.round(box.y)}`);
    await close(page);
  });

  await check(`${d}: axe on every view, scenario states and the reveal`, async () => {
    for (const width of [1440, 390]) {
      for (const name of VIEWS) {
        const page = await open(`d=${d}&view=${name}`, { width });
        await axe(page, `${name} @ ${width}`);
        await close(page);
      }
    }
    for (const scenario of ["new", "complete", "pending"]) {
      const page = await open(`d=${d}&s=${scenario}`);
      await axe(page, scenario);
      await close(page);
    }
    const page = await open(`d=${d}&s=earned`);
    await page.locator("#reveal[open]").waitFor();
    await axe(page, "reveal");
    await close(page);
  });

  if (SHOTS) {
    await check(`${d}: screenshots`, async () => {
      for (const [label, width] of [["desktop", 1440], ["mobile", 390]]) {
        for (const name of VIEWS) {
          const page = await open(`d=${d}&view=${name}`, { width });
          await shot(page, `${d}-${label}-${name}`);
          await close(page);
        }
        const reveal = await open(`d=${d}&s=earned`, { width });
        await reveal.locator("#reveal[open]").waitFor();
        await shot(reveal, `${d}-${label}-reveal`, false);
        await close(reveal);
        const complete = await open(`d=${d}&s=complete`, { width });
        await shot(complete, `${d}-${label}-complete`);
        await close(complete);
      }
    });
  }
}

await check("no console errors, CSP violations, failed or external requests", () => assert.deepEqual(problems, []));
await browser.close();
server.close();

// What ships for Rise, all hidden until the database owner switches it on: the Staff Desk section, the student
// pages and the season artwork named by the asset manifest.
const artFiles = readdirSync(join(root, "assets/rise")).map((name) => `assets/rise/${name}`);
const SHIPPED = new Set(["assets/staff-rise.js", "assets/staff-rise.css", "assets/rise.js", "assets/rise-pass.js",
  "assets/rise-collection.js", "assets/rise.css", "assets/rise-art-map.js", "assets/rise", ...artFiles]);
await check("production build contains no Rise prototype, engine or fixtures", () => {
  execFileSync(process.execPath, ["scripts/build.mjs", "--mode", "production"], { cwd: root, stdio: "pipe" });
  const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
  const files = walk(join(root, "dist"));
  assert.ok(files.length > 10, "build produced files");
  const named = files.filter((file) => /\brise\b|showcase/iu.test(file.slice(root.length)) && !SHIPPED.has(relative(join(root, "dist"), file)));
  assert.deepEqual(named, []);
  const marked = files.filter((file) => /\.(?:html|js|css|json|txt)$/u.test(file) || !/\.[a-z0-9]+$/iu.test(file))
    .filter((file) => /riseShowcase|rise-provisional|Rise lab|riseEngine|rise\/engine/u.test(readFileSync(file, "utf8")));
  assert.deepEqual(marked, []);
});

const failed = results.filter(([status]) => status === "fail");
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exitCode = failed.length ? 1 : 0;
