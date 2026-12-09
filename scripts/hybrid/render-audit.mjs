#!/usr/bin/env node
// Reproducible visual audit: renders every character's reward appearances (Podium, Elite, Champion) and any named
// configuration through the SHARED renderer at studio size (640 CSS px square, DPR 2), writes one PNG per tile and a
// contact sheet per tier. Usage: node scripts/hybrid/render-audit.mjs <outDir> [tiers=podium,elite,champion] [chars=a,b]
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.resolve(process.argv[2] || "audit-out"); mkdirSync(out, { recursive: true });
const tiers = (process.argv[3] || "podium,elite,champion").split(",");
const only = process.argv[4] ? process.argv[4].split(",") : null;
const dist = path.join(root, "dist");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
const server = createServer((q, r) => { let p = path.join(dist, q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; if (!existsSync(p)) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", mime[path.extname(p)] || "application/octet-stream"); r.end(readFileSync(p)); }).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 700, height: 700 }, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => document.documentElement.dataset.appReady === "true");
const configs = await page.evaluate(() => {
  const C = window.AcademicArenaCatalog || window.AcademicArenaAvatarCatalog; const H = window.AcademicArenaHybrid; const M = window.AcademicArenaHybridManifest;
  const base = (character, patch = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...patch });
  const res = {};
  const names = Object.keys(window.AcademicArenaIllustratedManifest.bases);
  for (const ch of names) {
    res[ch] = {};
    const def = M.characters[ch];
    if (!def) { // Omar: modular
      res[ch].podium = { config: base(ch, { neck: "medal" }), how: "modular" };
      res[ch].elite = { config: base(ch, { neck: "elitepin" }), how: "modular" };
      res[ch].champion = { config: base(ch, { back: "cape", neck: "medal" }), how: "modular" };
      continue;
    }
    const nat = H.patch(ch, "native");
    const look = (reward) => def.looks.find((l) => l.reward === reward);
    const medalLook = look("neck.medal"); const eliteLook = look("top.varsity");
    const coat = def.looks.find((l) => l.set?.back === "cape");
    res[ch].podium = medalLook ? { config: base(ch, H.patch(ch, medalLook.id)), how: `look:${medalLook.id}` } : def.additive?.neck?.medal ? { config: base(ch, { ...nat, neck: "medal" }), how: "additive" } : null;
    res[ch].elite = eliteLook ? { config: base(ch, H.patch(ch, eliteLook.id)), how: `look:${eliteLook.id}` } : def.additive?.neck?.elitepin ? { config: base(ch, { ...nat, neck: "elitepin" }), how: "additive" } : null;
    res[ch].champion = coat ? { config: base(ch, H.patch(ch, coat.id)), how: `look:${coat.id}` } : null;
  }
  return res;
});
const tiles = {};
for (const [ch, byTier] of Object.entries(configs)) {
  if (only && !only.includes(ch)) continue;
  for (const tier of tiers) {
    const entry = byTier[tier]; if (!entry) { console.log(ch, tier, "NONE"); continue; }
    const info = await page.evaluate(async ({ config }) => {
      const svg = window.AcademicArenaAvatarRenderer.render(config, { context: "full", title: "audit" });
      document.body.innerHTML = `<div id="s" style="width:640px;height:640px;background:#bfe3d9;position:relative;overflow:hidden">${svg}</div>`;
      const s = document.querySelector("#s svg"); s.style.cssText = "width:100%;height:100%;display:block";
      const hrefs = [...document.querySelectorAll("#s image")].map((n) => n.getAttribute("href"));
      await Promise.all(hrefs.map((h) => new Promise((res) => { const i = new Image(); i.onload = i.onerror = res; i.src = h; })));
      await new Promise((r) => setTimeout(r, 150));
      return hrefs.map((h) => h.split("/").slice(-2).join("/"));
    }, entry);
    const file = path.join(out, `${ch}-${tier}.png`);
    await page.locator("#s").screenshot({ path: file });
    (tiles[tier] ||= []).push({ ch, file, how: entry.how, layers: info });
    console.log(ch, tier, entry.how, info.join(" "));
  }
}
// Contact sheets (6 columns, 360 px tiles).
for (const [tier, list] of Object.entries(tiles)) {
  const T = 360, cols = 6, rows = Math.ceil(list.length / cols);
  const bufs = await Promise.all(list.map((t) => sharp(t.file).resize(T, T).png().toBuffer()));
  await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: "#ffffff" } }).composite(bufs.map((b, i) => ({ input: b, left: (i % cols) * T, top: Math.floor(i / cols) * T }))).png().toFile(path.join(out, `sheet-${tier}.png`));
}
await browser.close(); server.close();
