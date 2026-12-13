// Transfer, script time and animation smoothness, against budgets.
//   node scripts/rise-perf.mjs <baseline dist> [credentials.json of a running rise-preview]
// The first part serves two production builds (baseline and this one) and loads
// the public page. The second signs in on the preview and visits the Rise pages.
// Text is counted gzip-compressed, as Cloudflare would send it. CPU is slowed
// four times. Local numbers: compare them, don't read them as field data.
import { readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const [baseline, credsFile] = process.argv.slice(2);
if (!baseline) throw new Error("Give the baseline dist directory.");
const BUDGET = { publicExtraKb: 30, publicExtraScriptMs: 30, arenaKb: 450, passKb: 300, collectionKb: 250, slowFrameShare: 0.1 };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const isText = (type) => /text|javascript|json|svg/u.test(type || "");

async function serve(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((request, response) => {
    let file = path.join(root, decodeURIComponent(new URL(request.url, "http://x").pathname));
    try {
      if (statSync(file).isDirectory()) file = path.join(file, "index.html");
      response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }).end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

const browser = await chromium.launch();
const open = async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const seen = [];
  const urls = [];
  page.on("response", (response) => {
    urls.push(new URL(response.url()).pathname);
    seen.push(response.body().then((body) => (isText(response.headers()["content-type"]) ? gzipSync(body).length : body.length), () => 0));
  });
  const bytes = async (from = 0) => (await Promise.all(seen.slice(from))).reduce((sum, n) => sum + n, 0);
  const script = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "ScriptDuration").value * 1000;
  return { context, page, seen, urls, bytes, script };
};
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const kb = (n) => Math.round(n / 1024);

const publicLoad = async (url) => {
  const runs = [];
  for (let i = 0; i < 5; i += 1) {
    const view = await open();
    await view.page.goto(url, { waitUntil: "networkidle" });
    runs.push({ kb: kb(await view.bytes()), script: await view.script(), requests: view.seen.length });
    await view.context.close();
  }
  return { kb: median(runs.map((r) => r.kb)), script: Math.round(median(runs.map((r) => r.script))), requests: median(runs.map((r) => r.requests)) };
};
const before = await serve(baseline);
const after = await serve("dist");
const results = { public: { baseline: await publicLoad(before.url), now: await publicLoad(after.url) } };
before.server.close();
after.server.close();
const checks = [
  ["public page extra transfer (KB)", results.public.now.kb - results.public.baseline.kb, BUDGET.publicExtraKb],
  ["public page extra script time (ms)", results.public.now.script - results.public.baseline.script, BUDGET.publicExtraScriptMs],
];

if (credsFile) {
  const creds = JSON.parse(readFileSync(credsFile, "utf8"));
  const account = creds.accounts.find((a) => a.username === "demo.layla");
  // Sign in once as if Rise were off and once as it is: the difference is Rise's own cost.
  const signIn = async (riseOn) => {
    const view = await open();
    const { page } = view;
    if (!riseOn) await page.route("**/api/me/rise", (route) => route.fulfill({ contentType: "application/json", body: '{"state":"unavailable"}' }));
    await page.goto(creds.url, { waitUntil: "networkidle" });
    await page.click("#account-entry");
    await page.fill("#login-username", account.username);
    await page.fill("#login-password", account.password);
    const atLogin = view.seen.length;
    const scriptAtLogin = await view.script();
    await page.click("#login-form button[type=submit]");
    if (riseOn) await page.locator("#page-arena:not([hidden]) .rs-hero").waitFor();
    else await page.waitForFunction(() => document.documentElement.dataset.session === "student");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    return { view, total: kb(await view.bytes(atLogin)), script: Math.round(await view.script() - scriptAtLogin) };
  };
  const off = await signIn(false);
  await off.view.context.close();
  const on = await signIn(true);
  const { view } = on;
  const { page } = view;
  results.signIn = { withoutRiseKb: off.total, withRiseKb: on.total, riseScriptMs: on.script - off.script };
  results.arena = { kb: on.total - off.total };
  // Frame intervals while the reveal plays.
  if (await page.locator("#rise-reveal[open]").count()) {
    const frames = await page.evaluate(() => new Promise((resolve) => {
      const out = []; let last = performance.now();
      const tick = (now) => { out.push(now - last); last = now; if (out.length < 90) requestAnimationFrame(tick); else resolve(out.slice(1)); };
      document.querySelector("#rise-reveal button.button-solid")?.click();
      requestAnimationFrame(tick);
    }));
    results.reveal = { frames: frames.length, slow: frames.filter((ms) => ms > 34).length, median: Math.round(median(frames) * 10) / 10 };
    await page.keyboard.press("Escape");
  }
  for (const [name, label] of [["pass", "Arena Pass"], ["collection", "The Collection"]]) {
    const from = view.seen.length;
    const start = await view.script();
    await page.locator(".page:not([hidden]) .rs-tabs button", { hasText: label }).click();
    await page.waitForTimeout(600);
    await page.waitForLoadState("networkidle");
    if (process.env.AA_PERF_LIST) console.log(name, view.urls.slice(from));
    results[name] = { kb: kb(await view.bytes(from)), script: Math.round(await view.script() - start) };
  }
  checks.push(["My Arena: extra transfer at sign-in (KB)", results.arena.kb, BUDGET.arenaKb], ["Arena Pass (KB)", results.pass.kb, BUDGET.passKb],
    ["The Collection (KB)", results.collection.kb, BUDGET.collectionKb]);
  if (results.reveal) checks.push(["reveal frames over 34 ms (share)", Math.round((results.reveal.slow / results.reveal.frames) * 100) / 100, BUDGET.slowFrameShare]);
  await view.context.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
for (const [name, value, budget] of checks) console.log(`${value <= budget ? "within" : "OVER  "}  ${name}: ${value} (budget ${budget})`);
