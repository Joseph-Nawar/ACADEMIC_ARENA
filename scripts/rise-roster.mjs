// Every character with every season cosmetic, on the real stage from the real
// build: each layer loads, the figure stays sharp and uncropped, the title or
// banner sits wholly below the character's picture, and no corner cosmetic
// touches the character. Run after `npm run build:production`; no database needed.
// `node scripts/rise-roster.mjs [dir for contact sheets and wheelchair close-ups]`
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
const WHEELCHAIR_USERS = ["zein", "zahra"];
const STAGE_SHAPES = [[240, 300], [320, 400], [460, 575], [288, 288], [358, 358], [366, 270], [366, 244], [340, 425], [380, 475]];
let failures = 0;
for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
  const browser = await launcher.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(site);
  await page.waitForFunction(() => window.AcademicArenaRise && window.AcademicArenaAvatarCatalog);
  const result = await page.evaluate(async ([items, STAGE_SHAPES]) => {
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
    // Opaque pixels of a character picture that fall inside a rectangle on screen.
    const painted = (img, rect) => {
      const at = img.getBoundingClientRect();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(at.width);
      canvas.height = Math.round(at.height);
      const context = canvas.getContext("2d");
      // As the page draws it: object-fit contain, resting on the bottom edge.
      const scale = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      context.drawImage(img, (canvas.width - img.naturalWidth * scale) / 2, canvas.height - img.naturalHeight * scale, img.naturalWidth * scale, img.naturalHeight * scale);
      const x = Math.max(0, Math.floor(rect.left - at.left));
      const y = Math.max(0, Math.floor(rect.top - at.top));
      const width = Math.min(canvas.width, Math.ceil(rect.right - at.left)) - x;
      const height = Math.min(canvas.height, Math.ceil(rect.bottom - at.top)) - y;
      if (width <= 0 || height <= 0) return 0;
      const data = context.getImageData(x, y, width, height).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 128) count += 1;
      return count;
    };
    for (const base of bases) {
      const id = typeof base === "string" ? base : base.id;
      const looks = { classic: { kind: "classic", base: id }, studio: { kind: "v2", config: { ...catalog.DEFAULT_CONFIG, character: id } } };
      for (const [kind, look] of Object.entries(looks)) {
        for (const loadout of [{}, ...items.map(([slot, key]) => ({ [slot]: key })), full]) {
          const whole = rise.stage({ look, loadout, labels });
          host.replaceChildren(whole);
          const stage = whole.matches(".rs-stage") ? whole : whole.querySelector(".rs-stage");
          combinations += 1;
          const images = [...whole.querySelectorAll("img")];
          await Promise.all(images.map(loaded));
          const name = `${id}/${kind}/${Object.values(loadout).join("+")}`;
          for (const img of images) if (!img.naturalWidth) problems.push(`${name}: ${img.getAttribute("src")} did not load`);
          const figure = stage.querySelector(":scope > .rs-figure");
          if (!figure || !figure.firstElementChild) { problems.push(`${name}: no character drawn`); continue; }
          if (figure.querySelector(".aa-neutral")) problems.push(`${name}: fell back to the neutral trophy`);
          for (const layer of figure.querySelectorAll("svg image")) {
            const href = layer.getAttribute("href");
            if (!(await fetch(href).then((r) => r.ok))) problems.push(`${name}: ${href} missing`);
          }
          const art = figure.querySelector("img");
          if (kind === "classic" && art && art.naturalWidth < 400) problems.push(`${name}: low-resolution character (${art.naturalWidth}px)`);
          const view = stage.getBoundingClientRect();
          const box = figure.getBoundingClientRect();
          // The whole character box is inside the picture: nothing is cropped away.
          for (const node of [figure, art].filter(Boolean)) {
            const r = node.getBoundingClientRect();
            if (r.top < view.top - 0.5 || r.bottom > view.bottom + 0.5 || r.left < view.left - 0.5 || r.right > view.right + 0.5) problems.push(`${name}: the character is cropped`);
          }
          // The title or banner is a nameplate below the picture, and only when one is worn.
          const plate = whole.querySelector(".rs-nameplate");
          const worn = Boolean(loadout.banner || loadout.title);
          if (Boolean(plate) !== worn) problems.push(`${name}: nameplate ${plate ? "shown with nothing to show" : "missing"}`);
          if (plate) {
            const region = plate.getBoundingClientRect();
            if (stage.contains(plate) || region.top < view.bottom - 0.5) problems.push(`${name}: the nameplate overlaps the character's picture`);
            const words = plate.querySelector(".rs-plate span") || plate.querySelector(".rs-plate");
            if (words.scrollWidth > words.clientWidth + 1 || parseFloat(getComputedStyle(words).fontSize) < 11) problems.push(`${name}: the title does not fit or is too small`);
          }
          // Frame portrait and emblem sit in the top corners: they must not cover any painted part of the character.
          for (const corner of stage.querySelectorAll(":scope > .rs-emblem, :scope > .rs-portrait")) {
            const other = corner.getBoundingClientRect();
            if (kind === "classic" && art) {
              if (painted(art, other) > 0) problems.push(`${name}: ${corner.className} covers the character`);
            } else {
              const head = { left: box.left + box.width * 0.34, right: box.right - box.width * 0.34, top: box.top + box.height * 0.08, bottom: box.top + box.height * 0.45 };
              if (other.left < head.right && other.right > head.left && other.top < head.bottom && other.bottom > head.top) problems.push(`${name}: ${corner.className} covers the head`);
            }
          }
        }
      }
    }
    // The corner cosmetics against the whole character, on every shape the app gives a stage:
    // cards, the desktop and phone heroes, and the phone dialogs.
    for (const [width, height] of STAGE_SHAPES) {
      host.style.setProperty("width", `${width}px`);
      for (const base of bases) {
        const id = typeof base === "string" ? base : base.id;
        const stage = rise.stage({ look: { kind: "classic", base: id }, loadout: { frame: "rise.frame.relay", emblem: "rise.emblem.ridgeline-crest" }, labels });
        host.replaceChildren(stage);
        stage.style.setProperty("aspect-ratio", "auto");
        stage.style.setProperty("height", `${height}px`);
        await Promise.all([...stage.querySelectorAll("img")].map(loaded));
        const art = stage.querySelector(":scope > .rs-figure img");
        for (const corner of stage.querySelectorAll(":scope > .rs-emblem, :scope > .rs-portrait")) {
          const n = painted(art, corner.getBoundingClientRect());
          if (n > 0) problems.push(`${id} at ${width}x${height}: ${corner.className} covers ${n} pixels of the character`);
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
  }, [ITEMS, STAGE_SHAPES]);
  console.log(`${engine}: ${result.characters} characters, ${result.combinations} combinations, ${result.total} problem(s)`);
  for (const problem of result.problems) console.log(`  ${problem}`);
  if (result.total || result.characters !== 24) failures += 1;
  if (sheets) {
    await page.screenshot({ path: path.join(sheets, `roster-${engine}.png`), fullPage: true });
    // Larger pictures of the two wheelchair users in the full set.
    for (const id of WHEELCHAIR_USERS) {
      await page.evaluate(async ([base, items]) => {
        const rise = window.AcademicArenaRise;
        const labels = Object.fromEntries(items.map(([, key, label]) => [key, label]));
        const host = document.body.firstElementChild;
        host.style.setProperty("display", "block");
        host.style.setProperty("width", "560px");
        host.replaceChildren(rise.stage({ look: { kind: "classic", base }, labels,
          loadout: { title: "rise.title.showing-up", emblem: "rise.emblem.ridgeline-crest", scene: "rise.scene.the-summit", frame: "rise.frame.relay", accent: "rise.accent.velocity", banner: "rise.banner.ascent-champion" } }));
        await Promise.all([...host.querySelectorAll("img")].map((img) => img.decode().catch(() => {})));
      }, [id, ITEMS]);
      await page.locator("body > div > *").screenshot({ path: path.join(sheets, `wheelchair-${id}-${engine}.png`) });
    }
  }
  await browser.close();
}
server.close();
assert.equal(failures, 0, "every character works with every cosmetic");
