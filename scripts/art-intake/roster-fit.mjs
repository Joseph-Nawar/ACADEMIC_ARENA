#!/usr/bin/env node
// Phase C (bounded): transfers Omar's fitted face and crown accessories to
// other 3D characters with an offline similarity transform anchored on the
// two iris centres (read from gridded 2× crops; omar-3d.png pixels). Every
// result is inspected; only fits listed in ACCEPTED (build-illustrated.mjs)
// ship. One logical item stays one catalogue key: these are only further
// drawings of it, never separately owned.
//   node scripts/art-intake/roster-fit.mjs [key ...]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const L = path.join(root, "art-intake/interchange/omar-3d/layers");
export const OUT = path.join(root, "art-intake/batch-3/roster");
// Iris centres [left, right] in each character's 418 px 3D figure.
export const EYES = {
  omar: [[194, 89], [232.5, 78.5]],
  mariam: [[205, 89], [252.5, 89]], habiba2: [[198.5, 72], [236, 65.5]], malek: [[181, 87], [229, 72]],
  nour2: [[189.5, 77], [237, 74]], zein: [[179, 77], [211.5, 71]], kofi: [[195, 80], [228, 71]],
  salwa: [[199, 73], [235.5, 65]], rami: [[207.5, 75], [244, 67]], jude: [[155.5, 102], [195, 86]],
  zahra: [[200, 101], [233.5, 92]], tobi: [[198, 89], [230, 79]], rana: [[204, 76], [241, 64]],
  leo: [[182, 88.5], [227, 77]], ari: [[213, 67], [261, 73]], mira: [[179, 102], [235.5, 87]],
};
// Glasses were tried and rejected for transfer (dashed frames, perspective);
// they stay listed so the evidence can be regenerated.
export const ACCESSORIES = ["glasses-round", "glasses-square", "laurel-curltop", "laurel-crop", "elite-cap"];
// Crown items (laurel, Elite cap) rest on the head, so after the eye-based
// scale they are moved vertically to the character's own head top (first
// opaque row above the eyes), and rotation is halved (the crown follows the
// skull less than the eye line does).
export function crownTransform(key, tops) {
  const t = transformFor(key); const s = t.scale; const r = (t.degrees * Math.PI) / 360;
  const a = s * Math.cos(r); const b = s * Math.sin(r);
  const [[ox1, oy1]] = EYES.omar; const [[tx1, ty1]] = EYES[key];
  const e = tx1 - (a * ox1 - b * oy1); let f = ty1 - (b * ox1 + a * oy1);
  // Omar's head top maps to y = b·x + a·top + f; move it onto the target's.
  const mid = (EYES.omar[0][0] + EYES.omar[1][0]) / 2;
  f += tops[key] - (b * mid + a * tops.omar + f);
  return { a, b, e, f, scale: s, degrees: t.degrees / 2 };
}
// Inspected fits that ship (batch-3-intake.md §5). Not offered: headscarf
// characters (headwear is one slot: a crown would replace the scarf in the
// saved look), leo (bucket hat), and the cap over big hair or a high bun.
export const ACCEPTED = {
  "laurel-crop": ["mariam", "malek", "nour2", "zein", "kofi", "rami", "jude", "zahra", "tobi", "ari", "mira"],
  "elite-cap": ["mariam", "malek", "nour2", "zein", "kofi", "rami", "jude", "ari"],
};
export function transformFor(key) {
  const [[ox1, oy1], [ox2, oy2]] = EYES.omar; const [[tx1, ty1], [tx2, ty2]] = EYES[key];
  const ov = [ox2 - ox1, oy2 - oy1]; const tv = [tx2 - tx1, ty2 - ty1];
  const s = Math.hypot(...tv) / Math.hypot(...ov); const r = Math.atan2(tv[1], tv[0]) - Math.atan2(ov[1], ov[0]);
  const a = s * Math.cos(r); const b = s * Math.sin(r);
  return { a, b, e: tx1 - (a * ox1 - b * oy1), f: ty1 - (b * ox1 + a * oy1), scale: s, degrees: (r * 180) / Math.PI };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(EYES).filter((k) => k !== "omar");
  const cv = await openCanvas();
  const tops = {};
  for (const key of ["omar", ...keys]) {
    const [[x1], [x2]] = EYES[key];
    tops[key] = await cv.call("headTop", dataUrl(path.join(root, "assets/characters", `${key}-3d.png`)), Math.round((x1 + x2) / 2));
  }
  for (const key of keys) {
    const t = transformFor(key); const crown = crownTransform(key, tops); mkdirSync(path.join(OUT, key), { recursive: true });
    const base = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    for (const acc of ACCESSORIES) {
      // Glasses: frames only (the layer also carries Omar's redrawn eyes and brows).
      let src = dataUrl(path.join(L, `acc-${acc}.png`));
      if (acc.startsWith("glasses-")) src = await cv.call("framesOnly", src, acc === "glasses-shades" ? { lumMax: 70, chromaMax: 40 } : { eyes: EYES.omar });
      if (acc === "elite-cap") src = await cv.call("largestComponent", await cv.call("materialFilter", src, [{ blueOverRed: -2, lumMax: 150 }, { redOverBlue: 45, lumMin: 70 }]));
      const fitted = await cv.call("affine", src, acc.startsWith("glasses-") ? t : crown);
      writeDataUrl(path.join(OUT, key, `${acc}.png`), fitted);
      writeDataUrl(path.join(OUT, key, `${acc}.preview.png`), await cv.call("compose", [base, fitted], 418, 418));
    }
    console.log(key.padEnd(8), `scale ${t.scale.toFixed(3)} rotate ${t.degrees.toFixed(1)}° head top ${tops[key]}`);
  }
  await cv.close();
}
