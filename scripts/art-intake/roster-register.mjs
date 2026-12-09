#!/usr/bin/env node
// Registers roster candidates (art-intake/roster-171) to each character's
// production illustration with the same registerEdit method and residual gate
// (<= 15) as Omar's intake. The protected region depends on the edit:
//   style    face core + everything below the shoulder line
//   outfit   face core + everything above the chin
//   accessories  everything outside the face, ears and neck
//   combined, rewards (and individual rewards)  face core only Writes registered images, difference maps and an entry
// per source in docs/design/roster-intake-ledger.json (sources section).
//   node scripts/art-intake/roster-register.mjs <key> [key ...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry, SCARF } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const LEDGER = path.join(root, "docs/design/roster-intake-ledger.json");
export const RESIDUAL_LIMIT = 15;
const inventory = readFileSync(path.join(IN, "inventory.csv"), "utf8").trim().split("\n").slice(1).map((line) => {
  const cells = []; let cur = ""; let q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { cells.push(cur); cur = ""; } else cur += ch; }
  cells.push(cur);
  const [character, batch, category, , archive, sha256, , , , , , , intended, status, note] = cells;
  return { character, batch, category, archive, sha256, intended, status, note };
});
export const sourcesFor = (key) => inventory.filter((r) => r.character.toLowerCase() === key);

const kindOf = (r) => (r.batch === "individual" ? (r.category === "style" ? "style" : r.category === "outfit" ? "outfit" : "reward") : r.category);
if (import.meta.url === `file://${process.argv[1]}`) {
  const keys = process.argv.slice(2);
  const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8")) : { inventorySha256: null, sources: {}, items: {} };
  const cv = await openCanvas();
  for (const key of keys) {
    const g = geometry(key);
    const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    const outDir = path.join(IN, "registered", key); mkdirSync(outDir, { recursive: true });
    const all = { x0: 0, y0: 0, x1: 417, y1: 417 };
    // Editable (white) regions. Style: everything above the shoulder line
    // (headscarves drape to the chest). Outfit: everything except a head zone
    // around the face (so raised arms and sleeves near the head may change).
    const scarf = SCARF.includes(key);
    // The head zone ends just above the chin: the collar belongs to the outfit
    // (as Omar's outfit slot did).
    const head = { cx: g.mx, cy: g.my - 0.2 * g.d, rx: 2.0 * g.d, ry: 1.6 * g.d };
    const masks = {
      style: { add: [{ x0: 0, y0: 0, x1: 417, y1: Math.min(417, g.chin + (scarf ? 2.4 : 0.9) * g.d) }], sub: [g.face] },
      outfit: { add: [all], sub: [g.face, head] },
      // Accessories: glasses, ears and neck may change (the request's own mask).
      accessories: { add: [{ cx: g.face.cx, cy: g.face.cy, rx: g.face.rx * 1.6, ry: g.face.ry * 1.25 }, { x0: g.mx - 1.6 * g.d, y0: g.chin - 0.3 * g.d, x1: g.mx + 1.6 * g.d, y1: g.chin + 1.4 * g.d }], sub: [] },
    };
    const maskFor = async (kind) => cv.call("shapeMask", 418, 418, masks[kind] || { add: [all], sub: [g.face] });
    const cache = {};
    for (const r of sourcesFor(key)) {
      const kind = kindOf(r); cache[kind] ??= await maskFor(kind);
      const name = path.basename(r.archive, ".png");
      const reg = await cv.call("registerEdit", original, dataUrl(path.join(IN, r.archive)), cache[kind], { grow: 2, wide: true });
      writeDataUrl(path.join(outDir, `${name}.registered.png`), reg.registered);
      writeDataUrl(path.join(outDir, `${name}.diff.png`), reg.diff);
      ledger.sources[`${key}/${name}`] = { character: key, batch: r.batch, kind, archive: r.archive, sha256: r.sha256, intended: r.intended,
        residual: +reg.residual.toFixed(2), scale: +reg.transform.scale.toFixed(4), dx: +reg.transform.dx.toFixed(1), dy: +reg.transform.dy.toFixed(1),
        protectedDrift: +reg.protectedDrift.toFixed(4), registration: reg.residual <= RESIDUAL_LIMIT ? "pass" : "fail" };
      console.log(`${key}/${name}: residual ${reg.residual.toFixed(2)} scale ${reg.transform.scale.toFixed(4)} ${reg.residual <= RESIDUAL_LIMIT ? "PASS" : "FAIL"}`);
    }
  }
  await cv.close();
  writeFileSync(LEDGER, `${JSON.stringify(ledger, null, 1)}\n`);
}
