#!/usr/bin/env node
// Recovers the registration of an original 1024x1536 native delivery onto the shipped 418 px native illustration,
// with the project's own registerEdit (same method and residual measure as the roster intake), so the native look
// can be derived at high resolution from the original: x' = scale * x + dx, y' = scale * y + dy (418 frame).
//   node scripts/hybrid/nativefit.mjs <character> ...   (writes scripts/hybrid/native-crops.json)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import { openCanvas, dataUrl } from "../art-intake/canvas.mjs";
sharp.cache(false);
const INBOX = "/Users/nawar/projects/ACADEMIC_ARENA/.worktrees/art-prod/art-intake/inbox/Academic_Arena_Artwork_Handoff/inbox";
const root = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(import.meta.dirname, process.argv[2] === "--deliveries" ? "deliveries.json" : "native-crops.json");
const crops = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const requests = JSON.parse(readFileSync(path.join(import.meta.dirname, "requests.json"), "utf8")).requests;
export const DELIVERIES = process.env.AA_DELIVERIES || path.join(root, "art-intake/deliveries");
const deliveriesMode = process.argv[2] === "--deliveries";
const cv = await openCanvas();
const none = await cv.call("shapeMask", 418, 418, { add: [{ x0: 0, y0: 0, x1: 1, y1: 1 }], sub: [] });
// Coarse square crop of the full-body delivery (luminance over the stage colour at 96 px), then registerEdit refines it.
const toRGB = (data, n) => { const o = new Float32Array(n * n * 3); for (let i = 0; i < n * n; i += 1) { const a = data[i * 4 + 3] / 255; for (let c = 0; c < 3; c += 1) o[i * 3 + c] = data[i * 4 + c] * a + 200 * (1 - a); } return o; };
async function coarse(ch, src) {
  const meta = await sharp(src).metadata();
  const P = toRGB(await sharp(path.join(root, "assets/characters", `${ch}-3d.png`)).ensureAlpha().resize(96, 96, { kernel: "lanczos3" }).raw().toBuffer(), 96);
  let best = { s: 1e9 };
  for (let size = 480; size <= Math.min(meta.width, meta.height); size += 24) for (let y0 = 0; y0 + size <= meta.height; y0 += 24) for (let x0 = 0; x0 + size <= meta.width; x0 += 24) {
    const o = toRGB(await sharp(src).extract({ left: x0, top: y0, width: size, height: size }).ensureAlpha().resize(96, 96, { kernel: "cubic" }).raw().toBuffer(), 96);
    let s = 0; for (let i = 0; i < o.length; i += 1) { const d = o[i] - P[i]; s += d * d; } s = Math.sqrt(s / o.length); if (s < best.s) best = { s, x0, y0, size };
  }
  return best;
}
const tmp = path.join(root, ".hybrid-native"); mkdirSync(tmp, { recursive: true });
// Mode 1: native originals (node nativefit.mjs jude leo ...). Mode 2: supplied reward artwork (node nativefit.mjs --deliveries):
// each delivery is registered onto the shipped native of its character with the same method, giving the transform compile.mjs uses.
const targets = deliveriesMode
  ? requests.filter((r) => existsSync(path.join(DELIVERIES, r.filename))).map((r) => ({ key: r.id, ch: r.character, src: path.join(DELIVERIES, r.filename), file: r.filename }))
  : process.argv.slice(2).map((ch) => ({ key: ch, ch, src: path.join(INBOX, `${ch}__3d__v01.png`), file: `${ch}__3d__v01.png` }));
if (deliveriesMode && !targets.length) console.log("no supplied reward artwork found in", DELIVERIES);
for (const { key: ch0, ch, src, file } of targets) {
  if (!existsSync(src)) { console.log(ch, "no original"); continue; }
  const c = await coarse(ch, src); const cropFile = path.join(tmp, `${ch0}.png`);
  await sharp(src).extract({ left: c.x0, top: c.y0, width: c.size, height: c.size }).png().toFile(cropFile);
  const reg = await cv.call("registerEdit", dataUrl(path.join(root, "assets/characters", `${ch}-3d.png`)), dataUrl(cropFile), none, { grow: 0, wide: true });
  const s = reg.transform.scale;
  crops[ch0] = { scale: +s.toFixed(5), dx: +(reg.transform.dx - s * c.x0).toFixed(2), dy: +(reg.transform.dy - s * c.y0).toFixed(2), residual: +reg.residual.toFixed(2), coarse: c, source: file };
  console.log(ch0, JSON.stringify(crops[ch0]));
  writeFileSync(OUT, JSON.stringify(crops, null, 1));
}
await cv.close();
