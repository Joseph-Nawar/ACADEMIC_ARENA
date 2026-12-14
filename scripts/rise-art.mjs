// Turns the Season 01 masters in rise/art/masters/ (not committed; see
// docs/rise/15-artwork-and-release.md) into the served artwork in
// assets/rise/, the manifest and the file map the browser reads. Outputs are
// committed; rerun only when a master or a setting here changes:
//   node scripts/rise-art.mjs
// All masters are verified against rise/art/intake-manifest.json before anything
// is touched, and are never written.
// Resampling and WebP encoding use the installed Playwright Chromium.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { inspectMasters, RESTORE } from "./lib/rise-masters.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const masters = join(root, "rise", "art", "masters");
const out = join(root, "assets", "rise");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const intake = JSON.parse(await readFile(join(root, "rise", "art", "intake-manifest.json"), "utf8"));

// Refuse before launching a browser or removing a single served file.
const found = inspectMasters(root);
if (found.problems.length) {
  console.error(`Nothing was changed. The artwork masters are not complete and original:\n  ${found.problems.join("\n  ")}\n${RESTORE}`);
  process.exit(1);
}

// size: "" is the full output, "s" the small-screen one, "t" the thumbnail.
const SCENE = { type: "scene", quality: 0.82, sizes: { "": [960, 1200], s: [480, 600], t: [240, 300] }, cover: true,
  compatibility: "all 24 catalogue characters and saved looks (drawn behind the figure, never masks it)" };
const ZONE = { type: "circuit-zone", quality: 0.82, sizes: { "": [1000, 1000], s: [600, 600], t: [160, 160] }, cover: true,
  compatibility: "page art; no character dependency", fallback: "the zone's own thumbnail colour and flat deep teal" };
// Collectibles are trimmed to their painted bounds; a single number is the output width.
const LAYER = { quality: 0.9, trim: true, alpha: true,
  compatibility: "all 24 catalogue characters and saved looks (separate layer, never masks the face)", fallback: "the reward's text name" };

const PLAN = [
  { ...SCENE, id: "scene-warm-up", item: null, title: "Warm-up grounds", fallback: "flat deep teal" },
  { ...SCENE, id: "scene-night-laps", item: "rise.scene.night-laps", title: "Night Laps", fallback: "scene-warm-up" },
  { ...SCENE, id: "scene-sunrise-stadium", item: "rise.scene.sunrise-stadium", title: "Sunrise Stadium", fallback: "scene-warm-up" },
  { ...SCENE, id: "scene-the-summit", item: "rise.scene.the-summit", title: "The Summit", fallback: "scene-warm-up" },
  { ...ZONE, id: "zone-training", item: null, title: "Training grounds" },
  { ...ZONE, id: "zone-stadium", item: null, title: "Relay stadium" },
  { ...ZONE, id: "zone-night", item: null, title: "Night district" },
  { ...ZONE, id: "zone-ridge", item: null, title: "Ridgeline" },
  { ...ZONE, id: "zone-summit", item: null, title: "Championship summit" },
  { ...LAYER, id: "insignia-ascent", type: "insignia", item: null, title: "Ascent season insignia", sizes: { "": 360, t: 128 } },
  { ...LAYER, id: "emblem-spark-crest", type: "emblem", item: "rise.emblem.spark-crest", title: "Spark Crest", sizes: { "": 480, t: 160 } },
  { ...LAYER, id: "emblem-ridgeline-crest", type: "emblem", item: "rise.emblem.ridgeline-crest", title: "Ridgeline Crest", sizes: { "": 480, t: 160 } },
  // Not trimmed: the window the portrait sits in is measured against the whole square.
  { ...LAYER, id: "frame-relay", type: "frame", item: "rise.frame.relay", title: "Relay Frame", trim: false, sizes: { "": 600, t: 200 } },
  // Not trimmed: it lies over the whole 4:5 stage. The middle 60% is cleared on every output.
  { ...LAYER, id: "accent-velocity", type: "accent", item: "rise.accent.velocity", title: "Velocity", trim: false, clearBand: true, sizes: { "": [960, 1200], s: [480, 600], t: [240, 240] },
    // The strokes live at the two edges, so on its own a small picture reads as empty.
    // The thumbnail brings the two edge strips (28% each) together, swapped so the strokes meet in the middle.
    edgeStrips: { share: 0.28, top: 440 } },
  { ...LAYER, id: "banner-ascent-champion", type: "banner", item: "rise.banner.ascent-champion", title: "Ascent Champion", sizes: { "": 900, s: 450 } },
];

const browser = await chromium.launch();
const page = await browser.newPage();

async function render(bytes, spec, target, strips = null) {
  return page.evaluate(async ([data, options, target]) => {
    const source = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }));
    let [sx, sy, sw, sh] = [0, 0, source.width, source.height];
    const read = (image, w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(image, 0, 0); return x.getImageData(0, 0, w, h); };
    if (options.trim) {
      const px = read(source, sw, sh).data;
      let [x0, y0, x1, y1] = [sw, sh, 0, 0];
      for (let y = 0; y < sh; y += 1) for (let x = 0; x < sw; x += 1) if (px[(y * sw + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.01);
      [sx, sy] = [Math.max(0, x0 - pad), Math.max(0, y0 - pad)];
      [sw, sh] = [Math.min(source.width, x1 + pad + 1) - sx, Math.min(source.height, y1 + pad + 1) - sy];
    }
    let width;
    let height;
    const canvas = document.createElement("canvas");
    if (options.strips) {
      const [side] = target;
      const strip = Math.round(source.width * options.strips.share);
      canvas.width = side; canvas.height = side;
      const paint = canvas.getContext("2d", { willReadFrequently: true });
      paint.imageSmoothingQuality = "high";
      paint.drawImage(source, source.width - strip, options.strips.top, strip, strip * 2, 0, 0, side / 2, side);
      paint.drawImage(source, 0, options.strips.top, strip, strip * 2, side / 2, 0, side / 2, side);
      [width, height] = [side, side];
      [sx, sy, sw, sh] = [0, options.strips.top, source.width, strip * 2];
    } else if (Array.isArray(target)) {
      [width, height] = target;
      // Centre-crop to the target's proportions; never stretch.
      const want = width / height;
      if (sw / sh > want) { const cut = sw - sh * want; sx += cut / 2; sw -= cut; } else { const cut = sh - sw / want; sy += cut / 2; sh -= cut; }
    } else { width = target; height = Math.round((target * sh) / sw); }
    if (!options.strips) { canvas.width = width; canvas.height = height; }
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!options.strips) context.drawImage(await createImageBitmap(source, Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh), { resizeWidth: width, resizeHeight: height, resizeQuality: "high" }), 0, 0);
    if (options.clearBand && !options.strips) {
      const image = context.getImageData(0, 0, width, height);
      for (let x = 0; x < width; x += 1) {
        const from = x / width;
        const to = (x + 1) / width;
        // Fully clear from 20% to 80%, with a short feather outside it.
        const keep = to > 0.2 && from < 0.8 ? 0 : Math.min(1, Math.max(0, from >= 0.8 ? (from - 0.8) / 0.03 : (0.2 - to) / 0.03));
        if (keep < 1) for (let y = 0; y < height; y += 1) image.data[(y * width + x) * 4 + 3] *= keep;
      }
      context.putImageData(image, 0, 0);
    }
    const url = canvas.toDataURL("image/webp", options.quality);
    // Measure what was actually encoded.
    const encoded = new Image();
    encoded.src = url;
    await encoded.decode();
    const px = read(encoded, width, height).data;
    let clear = 0;
    let bandMax = 0;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const alpha = px[(y * width + x) * 4 + 3];
      if (alpha === 0) clear += 1;
      if (x / width >= 0.2 && (x + 1) / width <= 0.8) bandMax = Math.max(bandMax, alpha);
    }
    return { data: url.split(",")[1], width, height, clearShare: clear / (width * height), bandMax, crop: [sx, sy, sw, sh].map(Math.round) };
  }, [bytes.toString("base64"), { trim: spec.trim, clearBand: spec.clearBand, quality: spec.quality, strips }, target]);
}

await mkdir(out, { recursive: true });
for (const name of await readdir(out)) await rm(join(out, name), { recursive: true, force: true });

const assets = [];
const map = {};
for (const spec of PLAN) {
  const file = `${spec.id}.png`;
  const source = intake.assets.find((asset) => asset.file === `masters/${file}`);
  const bytes = await readFile(join(masters, file));
  if (!source || sha(bytes) !== source.sha256 || bytes.length !== source.bytes) throw new Error(`${file} does not match the intake manifest; nothing was written for it.`);
  const outputs = [];
  let crop = null;
  for (const [size, target] of Object.entries(spec.sizes)) {
    const strips = size === "t" ? spec.edgeStrips || null : null;
    const result = await render(bytes, spec, target, strips);
    const encoded = Buffer.from(result.data, "base64");
    if (spec.alpha && result.clearShare < 0.02) throw new Error(`${spec.id} ${size}: transparency was lost`);
    if (spec.clearBand && !strips && result.bandMax !== 0) throw new Error(`${spec.id} ${size}: the central band is not clear`);
    const name = `${spec.id}-${result.width}.${sha(encoded).slice(0, 10)}.webp`;
    await writeFile(join(out, name), encoded);
    map[size ? `${spec.id}@${size}` : spec.id] = `assets/rise/${name}`;
    outputs.push({ size: size || "full", path: `assets/rise/${name}`, width: result.width, height: result.height, bytes: encoded.length, sha256: sha(encoded),
      ...(spec.alpha ? { transparentShare: Math.round(result.clearShare * 1000) / 1000 } : {}) });
    crop ??= result.crop;
  }
  const changes = [crop && (spec.trim ? "trimmed to painted bounds" : spec.cover ? "centre-cropped to the output proportions" : null), "resampled", "encoded as WebP",
    spec.clearBand ? "alpha cleared in the central 60% band of the overlay outputs" : null,
    spec.edgeStrips ? "thumbnail composed from the two edge strips of the master" : null].filter(Boolean);
  assets.push({
    id: spec.id, type: spec.type, item: spec.item, title: spec.title,
    approval: "provisional",
    acceptance: "Accepted by the owner for local integration and fictional-data testing. Not production approval.",
    provenance: "Generated by the owner with ChatGPT, as described in the intake manifest. Original PNG bytes retained. The PNG carries a C2PA (caBX) chunk that has not been verified.",
    license: "Owner-supplied. No licence evidence has been independently verified or recorded.",
    master: { path: `rise/art/masters/${file}`, originalFilename: source.original_filename, width: source.width, height: source.height, bytes: source.bytes, sha256: source.sha256 },
    processing: { quality: spec.quality, sourceCrop: crop, changes },
    compatibility: spec.compatibility, fallback: spec.fallback, outputs,
  });
}
await browser.close();

// Titles are text rewards; they have no file.
for (const [item, title] of [["rise.title.kickoff", "Kickoff"], ["rise.title.showing-up", "Showing Up"]]) {
  assets.push({ id: `title-${item.split(".").at(-1)}`, type: "title", item, title, approval: "provisional",
    provenance: "Text written for this project.", license: "Project-owned.", master: null, compatibility: "all characters", fallback: "none needed", outputs: [] });
}
await writeFile(join(out, "manifest.json"), `${JSON.stringify({ season: "ascent", version: 2, assets }, null, 2)}\n`);
await writeFile(join(root, "assets", "rise-art-map.js"), `// Generated by scripts/rise-art.mjs. File names carry a content hash so they can be cached for good.
window.AcademicArenaRiseArt = Object.freeze(${JSON.stringify(map, null, 2)});
`);
const files = assets.flatMap((asset) => asset.outputs);
console.log(`${assets.length} assets, ${files.length} files, ${(files.reduce((sum, o) => sum + o.bytes, 0) / 1024).toFixed(0)} KiB`);
for (const asset of assets.filter((a) => a.outputs.length)) console.log(asset.id.padEnd(24), asset.outputs.map((o) => `${o.width}x${o.height} ${Math.round(o.bytes / 1024)}K`).join("  "));
