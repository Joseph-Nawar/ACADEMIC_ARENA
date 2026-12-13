// Bakes the Season 01 artwork in rise/art/ into assets/rise/ and writes the
// asset manifest. Outputs are committed; rerun only when a source changes:
//   node scripts/rise-art.mjs
// Raster scenes are drawn by the installed Playwright Chromium (no new tools).
import { createHash } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { ZONES, zoneSvg } from "../rise/art/zones.mjs";
import { SCENES, sceneSvg } from "../rise/art/scenes.mjs";
import { MARKS } from "../rise/art/marks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "assets", "rise");
const PROVENANCE = "Original artwork drawn in code for this project (no third-party or generated-model imagery).";
const LICENSE = "Project-owned; same terms as the repository.";

await mkdir(out, { recursive: true });
for (const name of await readdir(out)) await rm(join(out, name), { recursive: true, force: true });

const browser = await chromium.launch();
const page = await browser.newPage();
async function raster(svg, width, height, quality) {
  const data = await page.evaluate(async ([source, w, h, q]) => {
    const image = new Image();
    image.src = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(image, 0, 0, w, h);
    return canvas.toDataURL("image/webp", q).split(",")[1];
  }, [svg, width, height, quality]);
  return Buffer.from(data, "base64");
}

const assets = [];
async function emit(file, bytes, width, height) {
  await writeFile(join(out, file), bytes);
  return { path: `assets/rise/${file}`, width, height, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
function record(entry) {
  assets.push({ approval: "provisional", provenance: PROVENANCE, license: LICENSE, ...entry });
}

for (const zone of ZONES) {
  const svg = zoneSvg(zone);
  record({
    id: zone.id, type: "circuit-zone", item: null, title: zone.title, source: "rise/art/zones.mjs",
    master: { width: 1000, height: 1000 }, compatibility: "page art; no character dependency", fallback: "flat zone colour behind the route",
    outputs: [await emit(`${zone.id}.webp`, await raster(svg, 1000, 1000, 0.82), 1000, 1000), await emit(`${zone.id}-600.webp`, await raster(svg, 600, 600, 0.82), 600, 600)],
  });
}
for (const scene of SCENES) {
  const svg = sceneSvg(scene);
  record({
    id: scene.id, type: "scene", item: scene.item, title: scene.title, source: "rise/art/scenes.mjs",
    master: { width: 960, height: 1200 }, compatibility: "all 24 catalogue characters and saved looks (drawn behind the figure, never masks it)", fallback: scene.item ? "scene-warm-up" : "flat deep teal",
    outputs: [await emit(`${scene.id}.webp`, await raster(svg, 960, 1200, 0.84), 960, 1200), await emit(`${scene.id}-480.webp`, await raster(svg, 480, 600, 0.84), 480, 600)],
  });
}
for (const mark of MARKS) {
  const bytes = Buffer.from(mark.draw(), "utf8");
  record({
    id: mark.id, type: mark.id.split("-")[0], item: mark.item, title: mark.title, source: "rise/art/marks.mjs",
    master: { width: mark.width, height: mark.height }, compatibility: "all 24 catalogue characters and saved looks (separate layer, never masks the figure)", fallback: "the reward's text name",
    outputs: [await emit(`${mark.id}.svg`, bytes, mark.width, mark.height)],
  });
}
await browser.close();

// Titles are text rewards; they have no file.
for (const [item, title] of [["rise.title.kickoff", "Kickoff"], ["rise.title.showing-up", "Showing Up"]]) {
  record({ id: `title-${item.split(".").at(-1)}`, type: "title", item, title, source: "text", master: null, compatibility: "all characters", fallback: "none needed", outputs: [] });
}
await writeFile(join(out, "manifest.json"), `${JSON.stringify({ season: "ascent", version: 1, assets }, null, 2)}\n`);
const total = assets.flatMap((a) => a.outputs).reduce((sum, o) => sum + o.bytes, 0);
console.log(`${assets.length} assets, ${assets.flatMap((a) => a.outputs).length} files, ${(total / 1024).toFixed(0)} KiB`);
