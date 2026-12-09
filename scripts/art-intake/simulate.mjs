#!/usr/bin/env node
// Self-test fixtures for the intake tools: imitates what an image tool hands
// back (a different canvas size, re-framed, on a flat backdrop) using the
// PRODUCTION art, so the round trip can be compared with the original.
//   node scripts/art-intake/simulate.mjs <out-dir>
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.resolve(process.argv[2] || "art-intake/inbox/selftest"); mkdirSync(out, { recursive: true });
const browser = await chromium.launch(); const page = await browser.newPage();
const compose = (layers, w, h, { scale, dx, dy, bg }) => page.evaluate(async ({ layers, w, h, scale, dx, dy, bg }) => {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  for (const src of layers) { const i = new Image(); i.src = src; await i.decode(); g.drawImage(i, dx, dy, i.width * scale, i.height * scale); }
  return c.toDataURL("image/png");
}, { layers, w, h, scale, dx, dy, bg });
const art = (f) => dataUrl(path.join(root, "assets/characters", f));
// A "new character" delivery: ink on a flat green backdrop at 1024×1536, 3D transparent at 1024×1024.
writeDataUrl(path.join(out, "sample-ink-green.png"), await compose([art("mariam-ink.png")], 1024, 1536, { scale: 1.4, dx: 44, dy: 340, bg: "#00FF00" }));
writeDataUrl(path.join(out, "sample-3d.png"), await compose([art("mariam-3d.png")], 1024, 1024, { scale: 2.4, dx: 10, dy: 20 }));
// An "edited garment" delivery: Omar with a recoloured jacket, re-framed by the tool.
writeDataUrl(path.join(out, "omar-ink-edited-green.png"), await compose([art("omar-ink.png"), dataUrl(path.join(root, "poc/illustrated/layers/omar-ink.jacket.burgundy.png"))], 1024, 1536, { scale: 1.71, dx: 3, dy: 120, bg: "#00FF00" }));
// A bad edit: the tool also changed the face (shifted the whole figure's colours).
writeDataUrl(path.join(out, "omar-ink-edited-drift.png"), await page.evaluate(async (src) => {
  const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d");
  g.filter = "hue-rotate(25deg) saturate(1.3)"; g.drawImage(i, 0, 0); return c.toDataURL("image/png");
}, dataUrl(path.join(out, "omar-ink-edited-green.png"))));
// A painted checkerboard instead of transparency.
writeDataUrl(path.join(out, "sample-checker.png"), await page.evaluate(async (src) => {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 1024; const g = c.getContext("2d");
  for (let y = 0; y < 1024; y += 32) for (let x = 0; x < 1024; x += 32) { g.fillStyle = (x + y) / 32 % 2 ? "#cccccc" : "#ffffff"; g.fillRect(x, y, 32, 32); }
  const i = new Image(); i.src = src; await i.decode(); g.drawImage(i, 0, 0, 1024, 1024); return c.toDataURL("image/png");
}, art("tariq-3d.png")));
await browser.close();
console.log(`Self-test deliveries in ${out}`);
