#!/usr/bin/env node
// Shoulder repair for replacement bodies (canvas donorFill): the body of an
// outfit (and body.png, the original outfit's body) has nothing where the old
// long hair was taken off. The other outfits' bodies are donors: a pixel that
// most donors cover is filled from the body's own neighbouring colours.
// Run after roster-bodies.mjs, before roster-haircolours.mjs and the build.
//   node scripts/art-intake/roster-shoulders.mjs <key> [key ...]
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const IN = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../art-intake/roster-171");
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const g = geometry(key); const dir = path.join(IN, "overlays", key);
  const outfits = readdirSync(dir).filter((f) => /^top-[a-z0-9-]+\.png$/u.test(f) && !/coat|varsity/u.test(f));
  const targets = [...outfits, ...(existsSync(path.join(dir, "body.png")) ? ["body.png"] : [])];
  for (const t of targets) {
    const donors = outfits.filter((f) => f !== t).map((f) => dataUrl(path.join(dir, f)));
    if (donors.length < 2) continue;
    const r = await cv.call("donorFill", dataUrl(path.join(dir, t)), donors, { y0: Math.round(g.chin - 0.2 * g.d), y1: Math.round(g.chin + 5 * g.d), minVotes: Math.min(2, donors.length) });
    if (r.pixels) { writeDataUrl(path.join(dir, t), r.png); console.log(`${key}/${t}: ${r.pixels} px repaired`); }
  }
}
await cv.close();
