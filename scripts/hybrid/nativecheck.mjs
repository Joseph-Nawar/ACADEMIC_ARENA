// Verifies a recovered native against the shipped 418 px native: RMSE over opaque pixels and silhouette disagreement.
//   node scripts/hybrid/nativecheck.mjs [character ...]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { frame } from "./derive.mjs";
sharp.cache(false);
const root = path.resolve(import.meta.dirname, "../..");
const crops = JSON.parse(readFileSync(path.join(import.meta.dirname, "native-crops.json"), "utf8"));
const INBOX = "/Users/nawar/projects/ACADEMIC_ARENA/.worktrees/art-prod/art-intake/inbox/Academic_Arena_Artwork_Handoff/inbox";
const who = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(crops); const out = {};
for (const ch of who) {
  const t = crops[ch]; if (!t) continue;
  const hi = await frame(ch, "native", 418, { srcPath: path.join(INBOX, `${ch}__3d__v01.png`), transform: t });
  const ref = await sharp(path.join(root, "assets/characters", `${ch}-3d.png`)).ensureAlpha().resize(418, 418).raw().toBuffer();
  let se = 0, n = 0, dis = 0, sil = 0;
  for (let i = 0; i < 418 * 418; i += 1) { const p = i * 4; const a = hi.data[p + 3] > 127, b = ref[p + 3] > 127; if (a || b) sil += 1; if (a !== b) dis += 1; if (a && b) { for (let c = 0; c < 3; c += 1) { const d = hi.data[p + c] - ref[p + c]; se += d * d; } n += 3; } }
  out[ch] = { rmse: +Math.sqrt(se / n).toFixed(2), silhouetteDisagreement: +(dis / sil).toFixed(4), residual: t.residual };
  // Accepted when the registration residual and the silhouette agreement are both within the limits of the six first fits.
  t.rmse = out[ch].rmse; t.silhouette = out[ch].silhouetteDisagreement; t.accepted = t.residual < 22 && t.silhouette <= 0.035;
  console.log(ch, JSON.stringify(out[ch]), t.accepted ? "ACCEPTED" : "rejected");
}
writeFileSync(path.join(import.meta.dirname, "native-crops.json"), JSON.stringify(crops, null, 1));
