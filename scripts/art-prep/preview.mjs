// Preview: each prepared layer composited over its original (and alone on magenta, to judge the mask).
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(readFileSync(path.join(root, "poc/illustrated/manifest.json"), "utf8"));
const only = process.argv[2];
const s = await serve(root);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto(`${s.url}/package.json`);
const files = [...new Set(manifest.map((m) => m.file))].filter((f) => !only || f.startsWith(only));
let html = `<body style="margin:8px;font:600 11px system-ui;background:#f4efe6">`;
for (const f of files) {
  const layers = manifest.filter((m) => m.file === f);
  const h = f.includes("face") ? 150 : 300;
  const img = (extra = "", bg = "") => `<div style="position:relative;height:${h}px;${bg}">${`<img src="${s.url}/assets/characters/${f}" style="height:${h}px;display:block">`}${extra}</div>`;
  html += `<div style="display:flex;gap:6px;margin-bottom:8px;align-items:flex-end"><div>${f}${img()}</div>`;
  for (const l of layers) html += `<div>${l.colorway}${img(`<img src="${s.url}/poc/illustrated/${l.layer}" style="position:absolute;inset:0;height:${h}px">`)}</div>`;
  html += `<div>mask<div style="height:${h}px;background:#f0f"><img src="${s.url}/poc/illustrated/${layers[0].layer}" style="height:${h}px;display:block"></div></div></div>`;
}
await p.setContent(html + "</body>");
await p.waitForLoadState("networkidle");
await p.screenshot({ path: path.join(root, `test-results/prod-art/preview${only ? "-" + only : ""}.png`), fullPage: true });
await b.close(); s.close();
