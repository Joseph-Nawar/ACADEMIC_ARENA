#!/usr/bin/env node
// Measures the production artwork (figure box, head size and position) so the
// intake specification and the normaliser use the real numbers.
//   node scripts/art-intake/measure.mjs
import path from "node:path";
import { openCanvas, dataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
export const KEYS = ["omar", "mariam", "youssef", "amara", "tariq", "habiba2", "malek", "nour2", "zein"];
const cv = await openCanvas();
const rows = [];
for (const key of KEYS) for (const fam of ["ink", "3d"]) {
  const a = await cv.call("analyze", dataUrl(path.join(root, "assets/characters", `${key}-${fam}.png`)));
  const b = a.bbox;
  rows.push({ key, fam, size: `${a.width}x${a.height}`, top: +(b.y0 / a.height).toFixed(3), bottomGap: a.height - 1 - b.y1,
    figW: +(b.w / a.width).toFixed(2), aspect: +(b.w / b.h).toFixed(2), headX: +(a.head.cx / a.width).toFixed(2), partialAlpha: +(a.partial * 100).toFixed(1) });
}
console.table(rows);
await cv.close();
