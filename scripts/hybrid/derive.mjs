// High-quality derivatives straight from the original 1254 px illustration.
// The registered 418 px PNGs used so far were produced by a canvas resample (a similarity
// transform recorded in the intake ledger). Here the same transform is applied once, with
// libvips' alpha-aware Lanczos resize, directly to the source at any output size.
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

export const SRC = "/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/art-intake/roster-171";
const ledger = JSON.parse(readFileSync("/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/docs/design/roster-intake-ledger.json", "utf8")).sources;
export const transformOf = (char, stem) => { const s = ledger[`${char}/${stem}`]; if (!s) throw new Error(`no ledger entry ${char}/${stem}`); return s; };

// size: output edge in px for the 418-unit frame. Returns a sharp RGBA raw {data,info} of that frame.
// opts.srcPath/opts.transform override the intake ledger (native deliveries registered by nativefit.mjs; not square).
export async function frame(char, stem, size, { snapAlpha = true, srcPath: srcOverride, transform } = {}) {
  const t = transform || transformOf(char, stem);
  const srcPath = srcOverride || path.join(SRC, "candidates", char, `${stem}.png`);
  const meta = await sharp(srcPath).metadata();
  const k = size / 418;
  const scaled = Math.round(meta.width * t.scale * k); const scaledH = Math.round(meta.height * t.scale * k);
  const resized = await sharp(srcPath).ensureAlpha().resize(scaled, scaledH, { kernel: "lanczos3" }).raw().toBuffer({ resolveWithObject: true });
  // paste into a transparent size x size canvas at (dx, dy) * k
  const ox = Math.round(t.dx * k); const oy = Math.round(t.dy * k);
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < scaledH; y += 1) {
    const ty = y + oy; if (ty < 0 || ty >= size) continue;
    for (let x = 0; x < scaled; x += 1) {
      const tx = x + ox; if (tx < 0 || tx >= size) continue;
      const si = (y * scaled + x) * 4; const di = (ty * size + tx) * 4;
      out[di] = resized.data[si]; out[di + 1] = resized.data[si + 1]; out[di + 2] = resized.data[si + 2]; out[di + 3] = resized.data[si + 3];
    }
  }
  if (snapAlpha) for (let i = 3; i < out.length; i += 4) { const a = out[i]; out[i] = a >= 248 ? 255 : a <= 4 ? 0 : a; }
  return { data: out, info: { width: size, height: size, channels: 4 } };
}
export const encode = (raw, file, { quality = 84, alphaQuality = 100 } = {}) =>
  sharp(raw.data, { raw: raw.info }).webp({ quality, alphaQuality, effort: 6, smartSubsample: true }).toFile(file);
