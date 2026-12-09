#!/usr/bin/env node
// Builds poc/illustrated/compare.html: the actual production character as the
// baseline beside the illustrated proof of concept, at full size and 56 px.
// Every scenario is a real V2 config that passes the catalogue validator with
// the owned collections of that scenario (reward items only when owned).
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import "../../assets/avatar-v2/catalog.js";
import "./illustrated.js";
import { serve } from "../../scripts/art-prep/serve.mjs";

const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaIllustrated;
const here = import.meta.dirname;
const root = path.resolve(here, "../..");
const available = new Set(readdirSync(path.join(here, "layers")).map((f) => f.replace(/\.png$/u, "")));
const base = { ...C.DEFAULT_CONFIG, details: [] };

function v2(changes, owned = []) {
  const ownedItems = new Set(owned.flatMap((name) => C.itemsInCollection(name)));
  const result = C.validateConfig({ ...base, ...changes }, { ownedItems });
  if (!result.ok) throw new Error(`invalid scenario config: ${JSON.stringify(result.errors)}`);
  return result.config;
}
const prodFace = (key, family) => `../../assets/characters/${key}-${family === "cartoon3d" ? "3d-face.jpg" : "face.png"}`;
const prodFull = (key, family) => `../../assets/characters/${key}-${family === "cartoon3d" ? "3d" : "ink"}.png`;

const SECTIONS = [
  { title: "1 · Original production character, no changes", note: "The prototype with an untouched config must be pixel-identical to production.",
    rows: [["omar", "ink"], ["omar", "cartoon3d"]].map(([key, family]) => ({ key, family, cells: [["No changes", v2({ backdrop: "mint" })]] })) },
  { title: "2 · Changed outfit (Campus Essentials colourways)", note: "Prepared offline from the original art: same linework, folds, rib knit and texture.",
    rows: [["omar", "ink"], ["omar", "cartoon3d"]].map(([key, family]) => ({ key, family, cells: [["Burgundy", v2({ topColor: "c06", backdrop: "coral" })], ["Forest", v2({ topColor: "c10", backdrop: "sky" })]] })) },
  { title: "3 · Changed hairstyle", blocked: "Blocked by design: a new hairstyle on an original illustration needs a newly illustrated hair layer per character, pose and family (see the asset specification). Procedural hair would not match the art, so none is shown." },
  { title: "4 · Achievement cosmetics (reward editions + scene + portrait frame)", note: "The character's own signature garment in a collection colourway, a reward scene behind the figure, and a frame on the 56 px portrait. The current-rank crown remains a separate board element.",
    rows: [["omar", "ink"], ["omar", "cartoon3d"]].map(([key, family]) => ({ key, family, cells: [
      ["Elite edition", v2({ top: "varsity", backdrop: "spotlight" }, ["elite"])],
      ["Podium edition", v2({ top: "podiumjacket", backdrop: "podium" }, ["elite", "podium"])],
      ["Champion edition", v2({ back: "cape", headwear: "laurel", backdrop: "hall" }, ["elite", "podium", "champion"])],
    ] })) },
  { title: "5 · Inclusive characters", note: "Headscarf colourways (both families) and a wheelchair user (3D family), from the original art.",
    rows: [
      { key: "habiba2", family: "ink", cells: [["Lilac scarf", v2({ headwear: "wrap", headwearColor: "c14", backdrop: "lilac" })], ["Sage scarf", v2({ headwear: "wrap", headwearColor: "c09", backdrop: "mint" })], ["Navy scarf", v2({ headwear: "wrap", headwearColor: "c13", backdrop: "sky" })]] },
      { key: "habiba2", family: "cartoon3d", cells: [["Lilac scarf", v2({ headwear: "wrap", headwearColor: "c14", backdrop: "lilac" })], ["Sage scarf", v2({ headwear: "wrap", headwearColor: "c09", backdrop: "mint" })], ["Navy scarf", v2({ headwear: "wrap", headwearColor: "c13", backdrop: "sky" })]] },
      { key: "zein", family: "cartoon3d", cells: [["Navy sweater", v2({ mobility: "wheelchair", topColor: "c13", backdrop: "sky" })], ["Burgundy sweater", v2({ mobility: "wheelchair", topColor: "c06", backdrop: "coral" })], ["Champion edition", v2({ mobility: "wheelchair", back: "cape", backdrop: "hall" }, ["elite", "podium", "champion"])]] },
    ] },
];

let body = `<h1>Academic Arena · illustrated V2 proof of concept</h1><p class="lede">Baseline: the actual production artwork (<code>assets/characters</code>). Prototype: the same art plus offline-prepared static layers selected from a validated V2 config. 56 px portraits are crop windows over the composited figure.</p>`;
for (const section of SECTIONS) {
  body += `<section><h2>${section.title}</h2>`;
  if (section.blocked) { body += `<p class="blocked">${section.blocked}</p></section>`; continue; }
  body += `<p class="note">${section.note}</p>`;
  for (const row of section.rows) {
    body += `<div class="row"><div class="cell base"><b>Production · ${row.key} · ${row.family === "ink" ? "Comic Original" : "3D Cartoon"}</b>` +
      `<div class="prod"><img src="${prodFull(row.key, row.family)}" alt=""></div><img class="face" src="${prodFace(row.key, row.family)}" alt=""></div>`;
    for (const [label, config] of row.cells) {
      const selection = I.resolve(config, { base: row.key, style: row.family }, C, available);
      body += `<div class="cell"><b>${label}</b>${I.render(selection, { context: "full", size: 300 })}${I.render(selection, { context: "portrait", size: 56 })}<code>${selection.layer ? selection.layer.replace("layers/", "") : "no layer"}</code></div>`;
    }
    body += `</div>`;
  }
  body += `</section>`;
}
const html = `<!doctype html><meta charset="utf-8"><title>Illustrated V2 proof of concept</title><link rel="stylesheet" href="illustrated.css"><style>
body{margin:24px;font:14px/1.4 system-ui;background:#f7f2e8;color:#1d2a2a}h1{margin:0 0 4px}h2{margin:28px 0 4px;font-size:18px}.lede,.note{color:#56605c;margin:0 0 10px}
.row{display:flex;gap:14px;align-items:flex-start;margin-bottom:14px}.cell{display:flex;flex-direction:column;gap:6px;align-items:flex-start}.cell code{font-size:10px;color:#6b6b6b}
.base{padding-right:14px;border-right:2px dashed #c9c1b2}.prod{height:300px;width:246px;display:flex;align-items:flex-end;justify-content:center;background:#ece6da;border-radius:14px;overflow:hidden}.prod img{max-height:94%;max-width:100%}
.face{width:56px;height:56px;border-radius:50%;border:2px solid #1d2a2a;object-fit:cover}.blocked{background:#fff3cd;border:2px solid #d9a83a;padding:10px 12px;border-radius:10px;max-width:900px}
</style><body>${body}</body>`;
writeFileSync(path.join(here, "compare.html"), html);

// Screenshot, and a pixel check that "no changes" is identical to production.
const s = await serve(root);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto(`${s.url}/poc/illustrated/compare.html`);
await page.waitForLoadState("networkidle");
await page.screenshot({ path: path.join(root, "test-results/prod-art/poc-compare.png"), fullPage: true });
const identical = await page.evaluate(async () => {
  const draw = async (srcs, w, h) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
    for (const src of srcs) { const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, 0, 0, w, h); }
    return g.getImageData(0, 0, w, h).data;
  };
  const out = [];
  for (const [file, w, h] of [["omar-ink.png", 601, 823], ["omar-3d.png", 418, 418]]) {
    const prod = await draw([`../../assets/characters/${file}`], w, h);
    const stack = [...document.querySelectorAll(".ill-full")].find((el) => el.querySelector(`img[src$="${file}"]`) && el.querySelectorAll("img").length === 1);
    const srcs = [...stack.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    const proto = await draw(srcs, w, h);
    let diff = 0; for (let i = 0; i < prod.length; i += 1) if (prod[i] !== proto[i]) diff += 1;
    out.push(`${file}: ${diff} differing channel values`);
  }
  return out;
});
console.log(identical.join("\n"));
await browser.close();
s.close();
