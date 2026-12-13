// Every character with every season cosmetic, on the real stage from the real
// build: each layer loads, the figure stays sharp, and no cosmetic covers the
// head. Run after `npm run build:production`; no database needed.
// `node scripts/rise-roster.mjs [dir for contact sheets]`
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { chromium, webkit } from "playwright";

const dist = path.resolve(process.cwd(), "dist");
const sheets = process.argv[2];
if (sheets) mkdirSync(sheets, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const server = http.createServer((request, response) => {
  let file = path.join(dist, decodeURIComponent(new URL(request.url, "http://x").pathname));
  try {
    if (statSync(file).isDirectory()) file = path.join(file, "index.html");
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }).end(readFileSync(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const site = `http://127.0.0.1:${server.address().port}/`;

const ITEMS = [
  ["title", "rise.title.kickoff", "Kickoff"], ["emblem", "rise.emblem.spark-crest", "Spark Crest"], ["scene", "rise.scene.night-laps", "Night Laps"],
  ["title", "rise.title.showing-up", "Showing Up"], ["frame", "rise.frame.relay", "Relay Frame"], ["scene", "rise.scene.sunrise-stadium", "Sunrise Stadium"],
  ["accent", "rise.accent.velocity", "Velocity"], ["emblem", "rise.emblem.ridgeline-crest", "Ridgeline Crest"],
  ["banner", "rise.banner.ascent-champion", "Ascent Champion"], ["scene", "rise.scene.the-summit", "The Summit"],
];
let failures = 0;
for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
  const browser = await launcher.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(site);
  await page.waitForFunction(() => window.AcademicArenaRise && window.AcademicArenaAvatarCatalog);
  const result = await page.evaluate(async (items) => {
    const rise = window.AcademicArenaRise;
    const catalog = window.AcademicArenaAvatarCatalog;
    const host = document.createElement("div");
    host.style.setProperty("width", "320px");
    document.body.replaceChildren(host);
    const labels = Object.fromEntries(items.map(([, key, label]) => [key, label]));
    const full = { title: "rise.title.showing-up", emblem: "rise.emblem.ridgeline-crest", scene: "rise.scene.the-summit", frame: "rise.frame.relay", accent: "rise.accent.velocity", banner: "rise.banner.ascent-champion" };
    const problems = [];
    let combinations = 0;
    const bases = Object.keys(catalog.bases).length && Array.isArray(catalog.bases) ? catalog.bases : Object.keys(catalog.bases);
    const loaded = (img) => (img.complete ? Promise.resolve() : new Promise((resolve) => { img.onload = resolve; img.onerror = resolve; }));
    for (const base of bases) {
      const id = typeof base === "string" ? base : base.id;
      const looks = { classic: { kind: "classic", base: id }, studio: { kind: "v2", config: { ...catalog.DEFAULT_CONFIG, character: id } } };
      for (const [kind, look] of Object.entries(looks)) {
        for (const loadout of [...items.map(([slot, key]) => ({ [slot]: key })), full]) {
          const stage = rise.stage({ look, loadout, labels });
          host.replaceChildren(stage);
          combinations += 1;
          const images = [...stage.querySelectorAll("img"), ...stage.querySelectorAll("svg image")];
          await Promise.all(images.filter((node) => node.tagName === "IMG").map(loaded));
          const name = `${id}/${kind}/${Object.values(loadout).join("+")}`;
          for (const img of images) if (img.tagName === "IMG" && !img.naturalWidth) problems.push(`${name}: ${img.getAttribute("src")} did not load`);
          const figure = stage.querySelector(":scope > .rs-figure");
          if (!figure || !figure.firstElementChild) { problems.push(`${name}: no character drawn`); continue; }
          if (figure.querySelector(".aa-neutral")) problems.push(`${name}: fell back to the neutral trophy`);
          for (const layer of figure.querySelectorAll("svg image")) {
            const href = layer.getAttribute("href");
            if (!(await fetch(href).then((r) => r.ok))) problems.push(`${name}: ${href} missing`);
          }
          const art = figure.querySelector("img");
          if (kind === "classic" && art && art.naturalWidth < 400) problems.push(`${name}: low-resolution character (${art.naturalWidth}px)`);
          const box = figure.getBoundingClientRect();
          // The head: the middle third across, the top 45% of the figure.
          const head = { left: box.left + box.width * 0.34, right: box.right - box.width * 0.34, top: box.top + box.height * 0.08, bottom: box.top + box.height * 0.45 };
          for (const layer of stage.querySelectorAll(":scope > .rs-emblem, :scope > .rs-portrait, :scope > .rs-plate")) {
            const other = layer.getBoundingClientRect();
            if (other.left < head.right && other.right > head.left && other.top < head.bottom && other.bottom > head.top) problems.push(`${name}: ${layer.className} covers the head`);
          }
        }
      }
    }
    // Contact sheet of everyone in the full set.
    host.style.setProperty("width", "1440px");
    host.style.setProperty("display", "grid");
    host.style.setProperty("grid-template-columns", "repeat(6, 1fr)");
    host.replaceChildren(...bases.map((base) => rise.stage({ look: { kind: "classic", base: typeof base === "string" ? base : base.id }, loadout: full, labels })));
    await Promise.all([...host.querySelectorAll("img")].map(loaded));
    return { characters: bases.length, combinations, problems: problems.slice(0, 20), total: problems.length };
  }, ITEMS);
  console.log(`${engine}: ${result.characters} characters, ${result.combinations} combinations, ${result.total} problem(s)`);
  for (const problem of result.problems) console.log(`  ${problem}`);
  if (result.total || result.characters !== 24) failures += 1;
  if (sheets) await page.screenshot({ path: path.join(sheets, `roster-${engine}.png`), fullPage: true });
  await browser.close();
}
server.close();
assert.equal(failures, 0, "every character works with every cosmetic");
