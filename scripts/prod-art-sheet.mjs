#!/usr/bin/env node
// Contact sheet of the actual production character artwork (the acceptance baseline).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
const root = path.resolve(import.meta.dirname, "..");
const keys = ["omar", "mariam", "youssef", "amara", "tariq", "habiba2", "malek", "nour2", "zein"];
const url = (f) => pathToFileURL(path.join(root, "assets/characters", f)).href;
const checker = "background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0/16px 16px";
let html = `<body style="margin:14px;font:600 12px system-ui;background:#f7f2e8"><h2 style="margin:0 0 8px">Production character art — Comic Original (ink) · 3D Cartoon · portraits (56 px)</h2><div style="display:grid;grid-template-columns:repeat(9,148px);gap:8px">`;
for (const k of keys) html += `<div style="text-align:center">${k}<div style="height:200px;${checker};display:flex;align-items:flex-end;justify-content:center"><img src="${url(k + "-ink.png")}" style="max-height:200px;max-width:148px"></div></div>`;
for (const k of keys) html += `<div style="height:148px;${checker};display:flex;align-items:flex-end;justify-content:center"><img src="${url(k + "-3d.png")}" style="width:148px"></div>`;
for (const k of keys) html += `<div style="display:flex;gap:10px;justify-content:center"><img src="${url(k + "-face.png")}" style="width:56px;height:56px;border-radius:50%;border:2px solid #222;object-fit:cover"><img src="${url(k + "-3d-face.jpg")}" style="width:56px;height:56px;border-radius:50%;border:2px solid #222;object-fit:cover"></div>`;
html += `</div></body>`;
const file = path.join(root, "test-results/prod-art/sheet.html");
writeFileSync(file, html);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 600 } });
await p.goto(pathToFileURL(file).href); await p.waitForLoadState("networkidle");
await p.screenshot({ path: path.join(root, "test-results/prod-art/production-contact-sheet.png"), fullPage: true });
// Close-ups at native resolution for anatomy review.
for (const k of ["omar", "habiba2", "zein"]) {
  const q = await b.newPage({ viewport: { width: 1100, height: 830 } });
  await q.setContent(`<body style="margin:0;display:flex;gap:6px;${checker}"><img src="${url(k + "-ink.png")}" style="height:823px"><img src="${url(k + "-3d.png")}" style="height:418px;align-self:flex-end"></body>`);
  await q.waitForLoadState("networkidle");
  await q.screenshot({ path: path.join(root, `test-results/prod-art/closeup-${k}.png`) });
}
await b.close();
console.log("ok");
