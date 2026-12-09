import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve("dist");
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".webp":"image/webp", ".png":"image/png", ".svg":"image/svg+xml", ".json":"application/json" };
const s = createServer((q, r) => { let p = path.join(root, q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; if (!existsSync(p)) { r.statusCode = 404; return r.end(); } r.setHeader("content-type", mime[path.extname(p)] || "application/octet-stream"); r.end(readFileSync(p)); }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1440, height: 1000 } });
await pg.goto(`http://127.0.0.1:${s.address().port}/`);
await pg.waitForFunction(() => document.documentElement.dataset.appReady === "true");
await pg.click("[data-page=avatar]"); await pg.waitForSelector("#v2-stage svg");
const who = process.argv[2] || "ari";
const idx = await pg.evaluate((w) => Object.keys(window.AcademicArenaIllustratedManifest.bases).indexOf(w), who);
await pg.click("#v2-cat-character"); await pg.locator("#v2-options button").nth(idx).click();
const title = () => pg.locator("#v2-stage-art svg title").first().textContent();
const imgs = () => pg.locator("#v2-stage-art image").evaluateAll(n => n.map(x => (x.href.baseVal||"").split("/").slice(-1)[0]));
const cats = await pg.locator("[id^=v2-cat-]").evaluateAll(n => n.map(x => x.id.replace("v2-cat-","")));
console.log("cats", cats.join(","), "|", await title(), await imgs());

const sec = () => pg.locator("#v2-options .v2-section");
async function listing(cat) { await pg.click("#v2-cat-" + cat); const out = []; const n = await sec().count(); for (let i = 0; i < n; i += 1) { const h = await sec().nth(i).locator("h3").textContent(); const bs = await sec().nth(i).locator("button").evaluateAll(x => x.map((y, j) => ({ j, label: (y.getAttribute("aria-label")||"").slice(0, 48), on: y.getAttribute("aria-pressed") === "true", dis: y.getAttribute("aria-disabled") === "true" }))); out.push([h, bs]); } return out; }
// pick the afro complete look
await pg.click("#v2-cat-looks");
const looks = (await listing("looks"))[0][1];
const afro = looks.find(l => /afro/i.test(l.label)); console.log("looks:", looks.map(l=>l.label.slice(0,22)).join(" | "));
await sec().first().locator("button").nth(afro.j).click();
console.log("START", await title(), await imgs());
for (const cat of cats.filter(c => !["character","looks","scene"].includes(c))) {
  for (const [h, bs] of await listing(cat)) {
    for (const bt of bs) {
      if (bt.dis || bt.on) continue;
      await pg.click("#v2-cat-looks"); await sec().first().locator("button").nth(afro.j).click(); await pg.click("#v2-cat-" + cat);
      const section = pg.locator("#v2-options .v2-section").filter({ has: pg.locator("h3", { hasText: new RegExp("^" + h + "$") }) });
      await section.locator("button").nth(bt.j).click();
      const t = await title(); const hair = /afro/i.test(t);
      console.log(hair ? "ok " : "LOST", cat + "/" + h, "->", bt.label.split("(")[0].trim(), "|", t.replace("Illustrated character ", ""), (await imgs()).join(","));
    }
  }
}
await b.close(); s.close();
