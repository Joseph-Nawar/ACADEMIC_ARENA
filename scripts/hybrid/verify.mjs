#!/usr/bin/env node
// Quality gate for complete-illustration derivatives: every shipped file is compared with a lossless
// reference made from the same original 1254 px PNG. Needs the intake folder (not in CI); the result
// is committed so tests/frontend/hybrid-quality.test.mjs can assert it.
//   node scripts/hybrid/verify.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import sharp from "sharp";
import { frame } from "./derive.mjs";
import { silverise, SILVERISED } from "./silver.mjs";
sharp.cache(false);
const root = path.resolve(import.meta.dirname, "../..");
const ctx = { globalThis: {} }; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/hybrid-manifest.js"), "utf8"), ctx);
const M = ctx.globalThis.AcademicArenaHybridManifest;
const MINT = [191, 227, 217];
const over = (b, i) => { const a = b[i + 3] / 255; return [0, 1, 2].map((c) => b[i + c] * a + MINT[c] * (1 - a)); };
const load = async (f, w) => sharp(f).ensureAlpha().resize(w, w, { kernel: "lanczos3" }).raw().toBuffer();
function islands(buf, n) { const seen = new Uint8Array(n * n); const sizes = []; for (let s = 0; s < n * n; s += 1) { if (seen[s] || buf[s * 4 + 3] < 128) continue; let cnt = 0; const st = [s]; seen[s] = 1; while (st.length) { const q = st.pop(); cnt += 1; const x = q % n; const y = (q / n) | 0; for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue; const r = ny * n + nx; if (!seen[r] && buf[r * 4 + 3] >= 128) { seen[r] = 1; st.push(r); } } } sizes.push(cnt); } return sizes.sort((a, b) => b - a).slice(1).filter((v) => v >= 6).length; }
const LIMITS = { rmse: 4, holes: 50, spill: 50, edgeError: 6 }; // identical to tests/frontend/hybrid-quality.test.mjs
const requests = JSON.parse(readFileSync(path.join(import.meta.dirname, "requests.json"), "utf8")).requests;
const deliveryTransforms = JSON.parse(readFileSync(path.join(import.meta.dirname, "deliveries.json"), "utf8"));
const DELIVERIES = process.env.AA_DELIVERIES || path.join(root, "art-intake/deliveries");
const source = JSON.parse(readFileSync(path.join(import.meta.dirname, "looks.json"), "utf8")).characters;
const deliveryOf = (key, lookId) => source[key]?.looks.find((l) => l.id === lookId)?.delivery; // the compiled manifest does not carry it
const rows = [], skipped = [];
for (const [key, def] of Object.entries(M.characters)) for (const look of def.looks) {
  const id = `${key}/${look.id}`;
  const stem = look.provenance?.split(" ")[0];
  const W = 920;
  // Source of truth for the registration: the intake ledger (roster looks) or the measured registration recorded for a supplied
  // delivery (deliveries.json, written by nativefit.mjs). Anything else is reported as skipped WITH its reason, never silently.
  let ref, sourcePath, source;
  const delivery = deliveryOf(key, look.id);
  if (delivery) {
    const request = requests.find((r) => r.id === delivery); sourcePath = request && path.join(DELIVERIES, request.filename);
    if (!deliveryTransforms[delivery] || !sourcePath || !existsSync(sourcePath)) { skipped.push({ id, reason: `delivery ${delivery}: ${!deliveryTransforms[delivery] ? "no registration recorded" : "source file not present"}` }); continue; }
    ref = await frame(key, delivery, W, { srcPath: sourcePath, transform: deliveryTransforms[delivery] }); source = "delivery";
  } else if (!stem) { skipped.push({ id, reason: "native look: shipped native art, covered by the hybrid-quality native checks" }); continue; }
  else {
    try { ref = await frame(key, stem, W); } catch { skipped.push({ id, reason: "no registration ledger entry (native-derived)" }); continue; }
    sourcePath = path.join("/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/art-intake/roster-171/candidates", key, `${stem}.png`); source = "ledger";
  }
  // A deliberate, documented recolour (gold medal -> silver) is applied to the reference by the SAME function that made the shipped
  // file, so the comparison still measures damage (holes, spill, halo, fragments, any other colour change) and thresholds are unchanged.
  const modified = SILVERISED.includes(id); if (modified) silverise(ref.data);
  // same integer registration as the shipped 920 file, lossless
  const png = await sharp(ref.data, { raw: ref.info }).png().toBuffer(); const R = await load(png, W);
  const D = await load(path.join(root, "assets", look.image), W);
  let se = 0, n = 0, holes = 0, spill = 0, halo = 0, haloN = 0;
  for (let i = 0; i < W * W * 4; i += 4) { const a = over(R, i), b = over(D, i); for (let c = 0; c < 3; c += 1) { se += (a[c] - b[c]) ** 2; n += 1; } if (R[i + 3] >= 230 && D[i + 3] < 128) holes += 1; if (R[i + 3] <= 10 && D[i + 3] >= 128) spill += 1; if (R[i + 3] > 20 && R[i + 3] < 235) { haloN += 1; const a2 = over(R, i), b2 = over(D, i); halo += Math.abs(a2[0] - b2[0]) + Math.abs(a2[1] - b2[1]) + Math.abs(a2[2] - b2[2]); } }
  const t = await sharp(sourcePath).metadata();
  const row = { character: key, look: look.id, source, ...(modified ? { note: "reference gold neutralised to silver by silver.mjs, as shipped" } : {}), px: W, rmse: +Math.sqrt(se / n).toFixed(2), holes, spill, edgeError: haloN ? +(halo / haloN / 3).toFixed(2) : 0, islandsRef: islands(R, W), islandsShipped: islands(D, W), sourcePx: t.width };
  row.status = row.rmse <= LIMITS.rmse && row.holes <= LIMITS.holes && row.spill <= LIMITS.spill && row.edgeError <= LIMITS.edgeError && row.islandsShipped === row.islandsRef ? "passed" : "failed";
  rows.push(row); console.log(row.status.toUpperCase(), row);
}
const summary = { passed: rows.filter((r) => r.status === "passed").length, failed: rows.filter((r) => r.status === "failed").length, skipped: skipped.length };
console.log(`\nverify: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped`); for (const k of skipped) console.log("  skipped", k.id, "-", k.reason);
const out = path.join(root, "docs/design/evidence/hybrid-quality-2026-12-05"); mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "quality.json"), JSON.stringify({ generated: "2026-12-07", summary, skipped, limits: LIMITS, note: "shipped 920 px look vs lossless reference from the original 1254 px PNG (same registration). rmse in 0-255 over the stage colour; holes = reference-opaque pixels that became transparent; spill = reference-transparent pixels that became opaque; islands = detached opaque fragments >= 6 px.", rows }, null, 1));

if (summary.failed) { console.error("verify: FAILED"); process.exitCode = 1; }
