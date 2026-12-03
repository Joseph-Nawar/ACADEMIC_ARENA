#!/usr/bin/env node
// Rana's Podium medal was drawn gold; Podium is silver everywhere else. The
// gold metal (and its gold ribbon trim) is recoloured to silver offline with
// the soft colour match; the navy ribbon and the character are untouched.
//   node scripts/art-intake/roster-silver.mjs
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const file = path.join(root, "art-intake/roster-171/overlays/rana/neck-medal.png");
const cv = await openCanvas();
const r = await cv.call("recolorLayer", dataUrl(file), { match: { hue: 42, width: 22, soft: 10, satMin: 0.2, lMin: 0.12, lMax: 0.96, excludeRects: [{ x0: 268, y0: 228, x1: 330, y1: 310 }, { x0: 130, y0: 200, x1: 186, y1: 320 }] }, target: "#B9BEC7", contrast: 1.15 });
writeDataUrl(path.join(root, "art-intake/roster-171/overlays/rana/neck-medal.silver.png"), r.png);
await cv.close();
console.log("silver medal written");
