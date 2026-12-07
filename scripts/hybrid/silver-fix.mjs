#!/usr/bin/env node
// Podium medals are silver. Rana's delivered Podium picture shows a gold medal on a navy/gold ribbon (the Champion colour), so the
// gold material of THAT picture is neutralised to polished silver (hue window of the gold; chroma removed, lightness kept, alpha untouched).
// Idempotent: pixels already neutral are not in the window. Applied to the three size profiles of the picture.
import { writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { silverise } from "./silver.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const TARGETS = [["rana", "reward-medal"]];
for (const [ch, id] of TARGETS) for (const suffix of ["", ".t", ".p"]) {
  const file = path.join(root, "assets/avatar-v2/illustrated", ch, "looks", `${id}${suffix}.webp`);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const changed = silverise(data);
  if (changed) writeFileSync(file, await sharp(data, { raw: info }).webp({ quality: suffix === ".t" ? 78 : 90, alphaQuality: 100, effort: 6, smartSubsample: false }).toBuffer());
  console.log(ch, id + suffix, "recoloured pixels:", changed);
}
