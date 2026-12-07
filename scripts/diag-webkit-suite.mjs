// Diagnostic only: runs the demo browser spec on WebKit N times against a fresh Wrangler, and on failure captures the real
// page state (hit-test at the target, layout, console, page errors with stacks, screenshot). Usage: node scripts/diag-webkit-suite.mjs N outDir
import { webkit } from "playwright";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { runDemoBrowserTests } from "../tests/browser/m1-foundation.spec.mjs";
const root = new URL("..", import.meta.url).pathname.replace(/\/$/u, "");
const out = process.argv[3];
const port = await new Promise((r) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
const child = spawn(process.execPath, [root + "/node_modules/wrangler/bin/wrangler.js", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--log-level", "error", "--show-interactive-dev-session", "false", "--local-protocol", "https"], { cwd: root, stdio: "ignore" });
const url = `https://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { if ((await fetch(url + "/")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
let fails = 0; const N = Number(process.argv[2] || 5);
for (let i = 0; i < N; i++) {
  const launched = await webkit.launch(); const pages = []; const logs = [];
  const browser = { newContext: (o = {}) => launched.newContext({ ...o, ignoreHTTPSErrors: true }), newPage: async (o = {}) => { const p = await launched.newPage({ ...o, ignoreHTTPSErrors: true }); pages.push(p);
    p.on("pageerror", (e) => logs.push("PAGEERROR " + e.message + " | " + String(e.stack).split("\n").slice(0, 6).join(" ; ")));
    p.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(m.type() + " " + m.text().slice(0, 200)); });
    p.on("requestfailed", (r) => logs.push("REQFAIL " + r.url() + " " + r.failure()?.errorText)); return p; }, close: () => launched.close() };
  try { await runDemoBrowserTests(browser, url, root); console.log("run", i, "pass", logs.length ? logs.join(" || ") : ""); }
  catch (e) {
    fails++; console.log("run", i, "FAIL:", String(e.message).split("\n")[0], "\n", logs.join("\n "));
    for (const [k, p] of pages.entries()) try {
      const st = await p.evaluate(() => { const b = document.querySelector('.level-tabs [data-level="5"]'); const r = b?.getBoundingClientRect(); const el = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { url: location.href, rect: r && [r.x, r.y, r.width, r.height], hit: el && (el.tagName + "#" + el.id + "." + el.className), scroll: [scrollX, scrollY], inner: [innerWidth, innerHeight], doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], dataset: { ...document.documentElement.dataset }, vis: document.visibilityState }; });
      console.log(" page", k, JSON.stringify(st)); await p.screenshot({ path: `${out}/wk-suite-fail-${i}-${k}.png` });
    } catch (x) { console.log(" page", k, "inspect failed", x.message.split("\n")[0]); }
  }
  await launched.close();
}
console.log(`suite failures ${fails}/${N}`); child.kill("SIGTERM");
