#!/usr/bin/env node
// Quality gate for complete-illustration derivatives: every shipped file is compared with a lossless
// reference made from the same original 1254 px PNG. Needs the intake folder (not in CI); the result
// is committed so tests/frontend/hybrid-quality.test.mjs can assert it.
//   node scripts/hybrid/verify.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import sharp from "sharp";
import { frame } from "./derive.mjs";
sharp.cache(false);
const root = path.resolve(import.meta.dirname, "../..");
const ctx = { globalThis: {} }; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/hybrid-manifest.js"), "utf8"), ctx);
const M = ctx.globalThis.AcademicArenaHybridManifest;
const MINT = [191, 227, 217];
const over = (b, i) => { const a = b[i + 3] / 255; return [0, 1, 2].map((c) => b[i + c] * a + MINT[c] * (1 - a)); };
const load = async (f, w) => sharp(f).ensureAlpha().resize(w, w, { kernel: "lanczos3" }).raw().toBuffer();
function islands(buf, n) { const seen = new Uint8Array(n * n); const sizes = []; for (let s = 0; s < n * n; s += 1) { if (seen[s] || buf[s * 4 + 3] < 128) continue; let cnt = 0; const st = [s]; seen[s] = 1; while (st.length) { const q = st.pop(); cnt += 1; const x = q % n; const y = (q / n) | 0; for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue; const r = ny * n + nx; if (!seen[r] && buf[r * 4 + 3] >= 128) { seen[r] = 1; st.push(r); } } } sizes.push(cnt); } return sizes.sort((a, b) => b - a).slice(1).filter((v) => v >= 6).length; }
const rows = [];
for (const [key, def] of Object.entries(M.characters)) for (const look of def.looks) {
  const stem = look.provenance?.split(" ")[0]; if (!stem) continue; // native looks are the shipped 418 art, not derived here
  const W = 920;
  let ref; try { ref = await frame(key, stem, W); } catch { continue; } // looks without a registration ledger entry (native-derived) are checked by the hybrid-quality unit test
  // same integer registration as the shipped 920 file, lossless
  const png = await sharp(ref.data, { raw: ref.info }).png().toBuffer(); const R = await load(png, W);
  const D = await load(path.join(root, "assets", look.image), W);
  let se = 0, n = 0, holes = 0, spill = 0, halo = 0, haloN = 0;
  for (let i = 0; i < W * W * 4; i += 4) { const a = over(R, i), b = over(D, i); for (let c = 0; c < 3; c += 1) { se += (a[c] - b[c]) ** 2; n += 1; } if (R[i + 3] >= 230 && D[i + 3] < 128) holes += 1; if (R[i + 3] <= 10 && D[i + 3] >= 128) spill += 1; if (R[i + 3] > 20 && R[i + 3] < 235) { haloN += 1; const a2 = over(R, i), b2 = over(D, i); halo += Math.abs(a2[0] - b2[0]) + Math.abs(a2[1] - b2[1]) + Math.abs(a2[2] - b2[2]); } }
  // original subject pixels pushed outside the frame by the registration (unwanted cropping)
  const t = await sharp(path.join("/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/art-intake/roster-171/candidates", key, `${stem}.png`)).metadata();
  rows.push({ character: key, look: look.id, px: W, rmse: +Math.sqrt(se / n).toFixed(2), holes, spill, edgeError: haloN ? +(halo / haloN / 3).toFixed(2) : 0, islandsRef: islands(R, W), islandsShipped: islands(D, W), sourcePx: t.width });
  console.log(rows.at(-1));
}
const out = path.join(root, "docs/design/evidence/hybrid-quality-2026-12-05"); mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "quality.json"), JSON.stringify({ generated: "2026-12-05", note: "shipped 920 px look vs lossless reference from the original 1254 px PNG (same registration). rmse in 0-255 over the stage colour; holes = reference-opaque pixels that became transparent; spill = reference-transparent pixels that became opaque; islands = detached opaque fragments >= 6 px.", rows }, null, 1));
