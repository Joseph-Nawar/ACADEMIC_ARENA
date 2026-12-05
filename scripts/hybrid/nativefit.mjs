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
const OUT = path.join(import.meta.dirname, "native-crops.json");
const crops = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const cv = await openCanvas();
const none = await cv.call("shapeMask", 418, 418, { add: [{ x0: 0, y0: 0, x1: 1, y1: 1 }], sub: [] });
// Coarse square crop of the full-body delivery (luminance over the stage colour at 96 px), then registerEdit refines it.
const toRGB = (data, n) => { const o = new Float32Array(n * n * 3); for (let i = 0; i < n * n; i += 1) { const a = data[i * 4 + 3] / 255; for (let c = 0; c < 3; c += 1) o[i * 3 + c] = data[i * 4 + c] * a + 200 * (1 - a); } return o; };
async function coarse(ch, src) {
  const meta = await sharp(src).metadata();
  const P = toRGB(await sharp(path.join(root, "assets/characters", `${ch}-3d.png`)).ensureAlpha().resize(96, 96, { kernel: "lanczos3" }).raw().toBuffer(), 96);
  let best = { s: 1e9 };
  for (let size = 480; size <= 1000; size += 24) for (let y0 = 0; y0 + size <= meta.height; y0 += 24) for (let x0 = 0; x0 + size <= meta.width; x0 += 24) {
    const o = toRGB(await sharp(src).extract({ left: x0, top: y0, width: size, height: size }).ensureAlpha().resize(96, 96, { kernel: "cubic" }).raw().toBuffer(), 96);
    let s = 0; for (let i = 0; i < o.length; i += 1) { const d = o[i] - P[i]; s += d * d; } s = Math.sqrt(s / o.length); if (s < best.s) best = { s, x0, y0, size };
  }
  return best;
}
const tmp = path.join(root, ".hybrid-native"); mkdirSync(tmp, { recursive: true });
for (const ch of process.argv.slice(2)) {
  const src = path.join(INBOX, `${ch}__3d__v01.png`); if (!existsSync(src)) { console.log(ch, "no original"); continue; }
  const c = await coarse(ch, src); const cropFile = path.join(tmp, `${ch}.png`);
  await sharp(src).extract({ left: c.x0, top: c.y0, width: c.size, height: c.size }).png().toFile(cropFile);
  const reg = await cv.call("registerEdit", dataUrl(path.join(root, "assets/characters", `${ch}-3d.png`)), dataUrl(cropFile), none, { grow: 0, wide: true });
  const s = reg.transform.scale;
  crops[ch] = { scale: +s.toFixed(5), dx: +(reg.transform.dx - s * c.x0).toFixed(2), dy: +(reg.transform.dy - s * c.y0).toFixed(2), residual: +reg.residual.toFixed(2), coarse: c, source: `${ch}__3d__v01.png` };
  console.log(ch, JSON.stringify(crops[ch]));
  writeFileSync(OUT, JSON.stringify(crops, null, 1));
}
await cv.close();
