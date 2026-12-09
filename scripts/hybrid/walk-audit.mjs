#!/usr/bin/env node
// Behaviour audit through the real studio UI: for every illustrated character, click every ENABLED option of every
// category other than Character/Looks/Hair/Outfit-less equivalents and report any click that changes the hairstyle or the
// outfit the student had selected (title text) without that being the clicked field. Usage: node walk-audit.mjs [char ...]
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "../../dist");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };
const server = createServer((q, r) => { let p = path.join(root, q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; if (!existsSync(p)) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", mime[path.extname(p)] || "application/octet-stream"); r.end(readFileSync(p)); }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1440, height: 1000 } });
await pg.goto(`http://127.0.0.1:${server.address().port}/`);
await pg.waitForFunction(() => document.documentElement.dataset.appReady === "true");
await pg.click("[data-page=avatar]"); await pg.waitForSelector("#v2-stage svg");
const names = await pg.evaluate(() => Object.keys(window.AcademicArenaIllustratedManifest.bases));
const only = process.argv.slice(2); const bad = []; let clicks = 0;
const parse = (t) => { const m = t.match(/\): (.*?) hair, wearing (.*?)\./u); return m ? { hair: m[1], top: m[2] } : { raw: t }; };
const title = () => pg.locator("#v2-stage-art svg title").first().textContent();
for (const [index, ch] of names.entries()) {
  if (ch === "omar" || (only.length && !only.includes(ch))) continue;
  await pg.click("#v2-cat-character"); await pg.locator("#v2-options button").nth(index).click();
  const cats = await pg.locator("[id^=v2-cat-]").evaluateAll((n) => n.map((x) => x.id.replace("v2-cat-", "")));
  // Start states: the native look, and every look that sets a hairstyle.
  const lookCount = await (async () => { await pg.click("#v2-cat-looks"); return pg.locator("#v2-options .v2-section").first().locator("button").count(); })();
  for (let li = -1; li < lookCount; li += 1) {
    await pg.click("#v2-cat-looks"); const lb = pg.locator("#v2-options .v2-section").first().locator("button");
    if (li >= 0) { if ((await lb.nth(li).getAttribute("aria-disabled")) === "true") continue; await lb.nth(li).click(); }
    const start = parse(await title()); const startLabel = li >= 0 ? await lb.nth(li).getAttribute("aria-label") : "native";
    for (const cat of cats.filter((c) => !["character", "looks", "scene"].includes(c))) {
      await pg.click("#v2-cat-" + cat);
      const secs = pg.locator("#v2-options .v2-section"); const n = await secs.count();
      for (let s = 0; s < n; s += 1) {
        const heading = (await secs.nth(s).locator("h3").textContent()).trim();
        const hairOrOutfit = /^(Hairstyle|Outfit|Headscarf style|Hats & crowns)$/u.test(heading);
        const bn = await secs.nth(s).locator("button").count(); const label0 = heading;
        for (let j = 0; j < bn; j += 1) {
          await pg.click("#v2-cat-looks", { timeout: 5000 }).catch(async (e) => { console.log("NOLOOKS", ch, cat, heading, label0 ?? "", await pg.locator("[id^=v2-cat-]").evaluateAll((n) => n.map((x) => x.id)), await pg.locator("#v2-options").innerText().then((t) => t.slice(0, 80))); throw e; }); if (li >= 0) await lb.nth(li).click(); else { await pg.click("#v2-cat-character"); await pg.locator("#v2-options button").nth(index).click(); }
          await pg.click("#v2-cat-" + cat);
          const btn = pg.locator("#v2-options .v2-section").nth(s).locator("button").nth(j);
          if ((await btn.count()) === 0) continue;
          if ((await btn.getAttribute("aria-disabled")) === "true" || (await btn.getAttribute("aria-pressed")) === "true") continue;
          const label = (await btn.getAttribute("aria-label")).split("(")[0].trim();
          const before = parse(await title()); await btn.click(); clicks += 1;
          const after = parse(await title());
          const changedHair = before.hair !== after.hair; const changedTop = before.top !== after.top;
          const expectHair = /^Hairstyle$/u.test(heading); const expectTop = /^Outfit$/u.test(heading);
          if ((changedHair && !expectHair) || (changedTop && !expectTop)) bad.push({ ch, start: startLabel.slice(0, 40), click: `${cat}/${heading}: ${label}`, before, after });
        }
      }
    }
  }
}
console.log(`clicks ${clicks}; unexpected hair/outfit changes ${bad.length}`);
for (const r of bad.slice(0, 40)) console.log(r.ch, "|", r.start, "|", r.click, "|", JSON.stringify(r.before), "->", JSON.stringify(r.after));
await b.close(); server.close();
