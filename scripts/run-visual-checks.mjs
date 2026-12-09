// Visual regression checks on the demo build:  npm run build:demo && node scripts/run-visual-checks.mjs [--list]
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { runVisualRegressionTests } from "../tests/browser/v2-visual.spec.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = await new Promise((resolve) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const child = spawn(process.execPath, [join(root, "node_modules/wrangler/bin/wrangler.js"), "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--log-level", "error", "--show-interactive-dev-session", "false"], { cwd: root, stdio: "ignore" });
try {
  for (let i = 0; i < 130; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await delay(150); }
  const browser = await chromium.launch();
  try {
    const failed = await runVisualRegressionTests(browser, `http://127.0.0.1:${port}`).then(() => false, (e) => { console.error(e.message); return true; });
    process.exitCode = failed ? 1 : 0;
  } finally { await browser.close(); }
} finally { child.kill("SIGTERM"); }
