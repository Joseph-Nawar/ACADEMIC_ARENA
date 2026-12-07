#!/usr/bin/env node
// Podium medals are silver. Rana's delivered Podium picture shows a gold medal on a navy/gold ribbon (the Champion colour), so the
// gold material of THAT picture is neutralised to polished silver (hue window of the gold; chroma removed, lightness kept, alpha untouched).
// Idempotent: pixels already neutral are not in the window. Applied to the three size profiles of the picture.
import { writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { toOklab, fromOklab } from "./recolour.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const TARGETS = [["rana", "reward-medal"]];
for (const [ch, id] of TARGETS) for (const suffix of ["", ".t", ".p"]) {
  const file = path.join(root, "assets/avatar-v2/illustrated", ch, "looks", `${id}${suffix}.webp`);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [l, a, b] = toOklab(data[i], data[i + 1], data[i + 2]); const c = Math.hypot(a, b); const h = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
    if (c < 0.012 || h < 68 || h > 125) continue;
    const k = Math.min(1, (c - 0.012) / 0.02); // soft entry so gradient edges do not band
    const lift = 0.04 * k; const [r, g, bl] = fromOklab(Math.min(1, l + lift), a * (1 - 0.97 * k), b * (1 - 0.97 * k));
    data[i] = r; data[i + 1] = g; data[i + 2] = bl; changed += 1;
  }
  if (changed) writeFileSync(file, await sharp(data, { raw: info }).webp({ quality: suffix === ".t" ? 78 : 90, alphaQuality: 100, effort: 6, smartSubsample: false }).toBuffer());
  console.log(ch, id + suffix, "recoloured pixels:", changed);
}
