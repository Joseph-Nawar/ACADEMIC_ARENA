import { spawn, spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { runDemoBrowserTests, runProductionBrowserTests } from "../tests/browser/m1-foundation.spec.mjs";
import { runM2AuthBrowserTests } from "../tests/browser/m2-auth.spec.mjs";
import { runAccountUxBrowserTests } from "../tests/browser/v15-account-ux.spec.mjs";
import { runBoardCharacterBrowserTests } from "../tests/browser/board-characters.spec.mjs";
import { runWeeklyLeaderboardTests } from "../tests/browser/weekly-leaderboards.spec.mjs";
import { runPublicCharacterBrowserTests } from "../tests/browser/v17-public-character.spec.mjs";
import { runCharacterStudioV2DemoTests, runCharacterStudioV2ProductionTests } from "../tests/browser/v2-character-studio.spec.mjs";
import { runIllustratedWardrobeTests } from "../tests/browser/v2-illustrated-wardrobe.spec.mjs";
import { runRosterStudioTests } from "../tests/browser/v2-roster-studio.spec.mjs";
import { runFinalRcTests } from "../tests/browser/v2-final-rc.spec.mjs";
import { runCampusWinsV2MockedTests } from "../tests/browser/campus-wins-v2.spec.mjs";
import { runCampusWinsAccessibilityTests } from "../tests/browser/campus-wins-a11y.spec.mjs";
import { runCampusWinsRelease2StaffTests } from "../tests/browser/campus-wins-release2-staff.spec.mjs";
import { runCampusWinsRelease2DemoTests, runCampusWinsRelease2Tests } from "../tests/browser/campus-wins-release2.spec.mjs";
import { runVisualRegressionTests } from "../tests/browser/v2-visual.spec.mjs";
import { runCharacterServerTests, runStaffDeskRaceTests } from "../tests/browser/b2-character-server.spec.mjs";

// AA_BROWSER=webkit runs the same suite on the Safari engine (Playwright WebKit).
const engines = { chromium, webkit };
const engineName = process.env.AA_BROWSER || "chromium";
if (!engines[engineName]) throw new Error("AA_BROWSER must be chromium or webkit.");
// The real CSP carries upgrade-insecure-requests. Chromium exempts loopback
// hosts; WebKit does not, so WebKit runs serve Wrangler over local HTTPS (its
// self-signed certificate, trusted only for these loopback test contexts).
const useHttps = engineName === "webkit";
if (useHttps) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // loopback readiness checks only

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const buildScript = join(root, "scripts", "build.mjs");

async function reservePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startPages() {
  const port = await reservePort();
  const child = spawn(process.execPath, [
    wrangler, "pages", "dev", "dist",
    "--ip", "127.0.0.1",
    "--port", String(port),
    "--inspector-port", "0",
    "--log-level", "error",
    "--show-interactive-dev-session", "false",
    ...(useHttps ? ["--local-protocol", "https"] : []),
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", (chunk) => { logs = (logs + chunk.toString()).slice(-10000); });
  child.stderr.on("data", (chunk) => { logs = (logs + chunk.toString()).slice(-10000); });
  const baseUrl = (useHttps ? "https" : "http") + "://127.0.0.1:" + port;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 20000) {
    if (child.exitCode !== null) throw new Error("Wrangler Pages exited early:\n" + logs);
    try {
      const response = await fetch(baseUrl + "/");
      if (response.ok) return { child, baseUrl, logs: () => logs };
    } catch {}
    await delay(150);
  }
  child.kill("SIGTERM");
  throw new Error("Wrangler Pages did not become ready:\n" + logs);
}

async function stopPages(server) {
  if (!server || server.child.exitCode !== null) return;
  server.child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => server.child.once("exit", resolve)),
    delay(3000),
  ]);
}

function build(mode) {
  const result = spawnSync(process.execPath, [buildScript, "--mode", mode], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || ("Build failed: " + mode));
}

await mkdir(join(root, "test-results"), { recursive: true });
const launched = await engines[engineName].launch({ headless: true });
// Every context accepts the loopback self-signed certificate on WebKit runs. Every page is also tracked so that a failing run
// leaves its real state behind (console, page errors with stacks, hit-test and layout of the target, screenshot): see dumpFailure().
const tracked = []; const trackedLogs = [];
const track = (page) => {
  tracked.push(page);
  page.on("pageerror", (error) => trackedLogs.push(`pageerror ${error.message} | ${String(error.stack).split("\n").slice(0, 6).join(" ; ")}`));
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) trackedLogs.push(`${message.type()} ${message.text().slice(0, 300)}`); });
  page.on("requestfailed", (request) => trackedLogs.push(`requestfailed ${request.url()} ${request.failure()?.errorText}`));
  return page;
};
const withTracking = (target, extra = {}) => ({
  newContext: async (options = {}) => { const context = await target.newContext({ ...options, ...extra }); const open = context.newPage.bind(context); context.newPage = async (...args) => track(await open(...args)); return context; },
  newPage: async (options = {}) => track(await target.newPage({ ...options, ...extra })),
  close: () => target.close(),
  browserType: () => target.browserType(),
  version: () => target.version(),
});
const browser = withTracking(launched, useHttps ? { ignoreHTTPSErrors: true } : {});
async function dumpFailure(error) {
  const lines = [`FAILURE: ${String(error.message).split("\n")[0]}`, ...trackedLogs.slice(-40).map((entry) => `  log: ${entry}`)];
  for (const [index, page] of tracked.entries()) {
    try {
      const state = await page.evaluate(() => {
        const at = (x, y) => { const el = document.elementFromPoint(x, y); return el && `${el.tagName}#${el.id}.${el.className}`; };
        return { url: location.href, inner: [innerWidth, innerHeight], doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
          scroll: [scrollX, scrollY], visibility: document.visibilityState, dataset: { ...document.documentElement.dataset }, centre: at(innerWidth / 2, innerHeight / 2),
          openDialogs: [...document.querySelectorAll("dialog[open],[aria-modal=true]")].map((d) => d.id) };
      });
      lines.push(`  page ${index}: ${JSON.stringify(state)}`);
      await page.screenshot({ path: join(root, "test-results", `failure-${engineName}-page${index}.png`) });
    } catch (inspectError) { lines.push(`  page ${index}: could not inspect (${String(inspectError.message).split("\n")[0]})`); }
  }
  console.error(lines.join("\n"));
}
// Environment preflight (WebKit): Playwright's WebKit on macOS delivers pointer events at wrong coordinates while the Mac's display is
// asleep (proved with a blank page and no application code: sent (100,100), received (-1082,1195)). Every click-based check then fails
// after a 30 s timeout with a misleading "html intercepts pointer events". Fail fast and say what is wrong. This never skips or
// relaxes a check: the run still fails, with the right cause.
if (engineName === "webkit") {
  const probe = await launched.newPage({ viewport: { width: 800, height: 600 } });
  await probe.setContent("<body style='margin:0;height:2000px'></body>");
  await probe.evaluate(() => { window.__hits = []; addEventListener("mousedown", (e) => window.__hits.push([e.clientX, e.clientY]), true); });
  await probe.mouse.move(120, 140); await probe.mouse.down(); await probe.mouse.up();
  const [hit] = await probe.evaluate(() => window.__hits); await probe.close();
  if (!hit || Math.abs(hit[0] - 120) > 1 || Math.abs(hit[1] - 140) > 1) {
    await browser.close();
    console.error(`ENVIRONMENT: WebKit delivered a click meant for (120,140) at ${JSON.stringify(hit)} on a blank page. This is the known sleeping-display state of Playwright WebKit on macOS, not an application failure. Wake the display (for example run the suite under \`caffeinate -d\`) and re-run; no check was skipped or relaxed.`);
    process.exit(2);
  }
}
let server;
try {
  server = await startPages();
  if (process.env.AA_A11Y_ONLY === "1") {
    // Focused iteration on the accessibility pass: production build + scripted fixtures only.
    await stopPages(server);
    server = null;
    build("production");
    server = await startPages();
    await runCampusWinsAccessibilityTests(browser, server.baseUrl);
    console.log(`PASS (${engineName}): Campus Wins accessibility pass.`);
    process.exit(0);
  }
  if (process.env.AA_V2_ONLY === "1") {
    // Focused iteration on the Campus Wins V2 mocked suite (includes the accessibility pass): production build + scripted fixtures only.
    await stopPages(server);
    server = null;
    build("production");
    server = await startPages();
    await runCampusWinsV2MockedTests(browser, server.baseUrl, root);
    await runCampusWinsRelease2StaffTests(browser, server.baseUrl, root);
    console.log(`PASS (${engineName}): Campus Wins V2 mocked suite.`);
    process.exit(0);
  }
  await runDemoBrowserTests(browser, server.baseUrl, root);
  await runCharacterStudioV2DemoTests(browser, server.baseUrl, root);
  await runIllustratedWardrobeTests(browser, server.baseUrl, root);
  await runRosterStudioTests(browser, server.baseUrl, root);
  await runFinalRcTests(browser, server.baseUrl, root);
  await runCampusWinsRelease2DemoTests(browser, server.baseUrl, root);
  await runVisualRegressionTests(browser, server.baseUrl);
  await stopPages(server);
  server = null;

  build("production");
  server = await startPages();
  await runProductionBrowserTests(browser, server.baseUrl, root);
  await runM2AuthBrowserTests(browser, server.baseUrl);
  await runAccountUxBrowserTests(browser, server.baseUrl);
  await runBoardCharacterBrowserTests(browser, server.baseUrl);
  await runWeeklyLeaderboardTests(browser, server.baseUrl, root);
  await runPublicCharacterBrowserTests(browser, server.baseUrl, root);
  await runCharacterStudioV2ProductionTests(browser, server.baseUrl);
  await runCharacterServerTests(browser, server.baseUrl, root);
  await runCampusWinsRelease2Tests(browser, server.baseUrl, root);
  await runStaffDeskRaceTests(browser, server.baseUrl);
  await runCampusWinsRelease2StaffTests(browser, server.baseUrl, root);
  console.log(`PASS (${engineName}): Wrangler Pages demo, production-unavailable, filters, avatar, Campus Wins, authentication states, headers, and desktop/mobile checks.`);
} catch (error) {
  await dumpFailure(error);
  throw error;
} finally {
  await stopPages(server);
  await browser.close();
  // The production checks above leave dist as a PRODUCTION build (no demo data, no demo session), which breaks any
  // local preview server still serving dist. Put the fictional demo build back unless asked not to.
  if (process.env.AA_KEEP_PRODUCTION_BUILD !== "1") {
    const restored = spawnSync(process.execPath, [buildScript, "--mode", "demo", "--allow-demo-output"], { cwd: root, encoding: "utf8" });
    if (restored.status !== 0) console.error("Could not restore the demo build: " + (restored.stderr || restored.stdout));
  }
}
