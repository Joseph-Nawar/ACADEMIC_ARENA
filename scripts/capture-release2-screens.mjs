#!/usr/bin/env node
// Writes the Release 2 student-side review screenshots from the fictional demo build (no network, fictional data only).
//   node scripts/capture-release2-screens.mjs /abs/output/dir/outside/repo
// Staff Desk screenshots come from the Staff Desk spec:  AA_SHOTS=1 (see tests/browser/campus-wins-release2-staff.spec.mjs).
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "..");
const out = process.argv[2];
if (!out || !path.isAbsolute(out) || out.startsWith(root)) throw new Error("Give an absolute output directory outside the repository.");
mkdirSync(out, { recursive: true });
const dist = path.join(root, "dist-shots");
execFileSync(process.execPath, ["scripts/build.mjs", "--mode", "demo", "--allow-demo-output", "--out-dir", dist], { cwd: root, stdio: "ignore" });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist) || !existsSync(file) || file === dist || file.endsWith("/")) file = path.join(dist, "index.html");
  response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  response.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const sizes = { desktop: { width: 1280, height: 900 }, mobile: { width: 375, height: 812 } };
const ready = (page) => page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 8000 });
let count = 0;
try {
  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const shot = async (label, selector) => {
      const file = path.join(out, `${String(++count).padStart(2, "0")}-${name}-${label}.png`);
      if (selector) await page.locator(selector).first().screenshot({ path: file }); else await page.screenshot({ path: file, fullPage: false });
    };
    await page.goto(`${base}/?page=wins`);
    await ready(page);
    await page.locator("#wins-feed .win-post").first().waitFor();
    await shot("mixed-feed-with-prompt-banner");
    await page.locator("#wins-feed .win-post[data-source=staff]").first().scrollIntoViewIfNeeded();
    await shot("staff-recognition-card", "#wins-feed .win-post[data-source=staff]");
    await page.locator("#wins-feed .win-note").first().scrollIntoViewIfNeeded();
    await shot("student-win-with-description", "#wins-feed .win-post:has(.win-note)");
    await page.locator('#wins-source [data-source="staff"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2);
    await shot("filter-staff-recognition");
    await page.locator('#wins-source [data-source="all"]').click();
    await page.locator('.wins-filter[data-filter="competitions"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 1);
    await shot("filter-category-competitions");
    await page.locator('.wins-filter[data-filter="all"]').click();

    // The prompt shortcut opens the composer on the prompt's template; then the full step-by-step flow.
    await page.locator("#wins-prompt-go").click();
    await page.locator("#cv2-text").waitFor();
    await shot("prompt-to-composer");
    await page.getByRole("button", { name: "CLOSE", exact: true }).click().catch(() => page.keyboard.press("Escape"));
    await page.locator("#cv2-text").waitFor({ state: "hidden" }).catch(() => {});
    await page.locator("#open-composer").click();
    await page.locator(".cv2-cat").first().waitFor();
    await shot("composer-categories");
    await page.locator('.cv2-cat[data-category="projects"]').click();
    await page.locator(".cv2-tpl").first().waitFor();
    await shot("composer-templates");
    await page.locator('.cv2-tpl[data-template="first_build"]').click();
    await page.locator("#cv2-text").waitFor();
    await page.locator("#cv2-text").fill("My first working to-do app, bugs and all.");
    await shot("composer-description-live-preview");
    await page.getByRole("button", { name: /CHECK IT/ }).click();
    await shot("composer-review-and-moderation-note");
    await page.getByRole("button", { name: "SEND FOR REVIEW" }).click();
    await page.locator(".cv2-sent").waitFor();
    await shot("composer-sent-confirmation");
    await page.getByRole("button", { name: "DONE" }).click();
    await page.locator("#pending-panel").waitFor({ state: "visible" });
    await shot("mine-pending-panel", "#pending-panel");
    await page.locator("#open-composer").click();
    await page.locator(".cv2-blocked").waitFor();
    await shot("composer-limit-already-waiting");
    await page.getByRole("button", { name: "CLOSE", exact: true }).click();

    // Invitations: invited, accepted and the confirmation to remove.
    await page.locator('#wins-view [data-view="mine"]').click();
    await page.locator(".mine-invite").first().waitFor();
    await shot("mine-staff-recognition-invitations");
    await page.locator('.mine-invite[data-state="invited"]').first().getByRole("button", { name: /Accept recognition/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="accepted"]').length === 1);
    await shot("mine-recognition-accepted");
    await page.locator('.mine-invite[data-state="invited"]').first().getByRole("button", { name: /Decline recognition/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('.mine-invite[data-state="invited"]').length === 0);
    await shot("mine-recognition-declined-privately");
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
  rmSync(dist, { recursive: true, force: true });
}
console.log(`${count} screenshots written to ${out}`);
