#!/usr/bin/env node
// Offline garment colour variants of COMPLETE high-resolution looks (no layers, no overlays).
//   node scripts/hybrid/colourise.mjs [character ...]      writes looks/<id>.<colour>{,.t,.p}.webp and scripts/hybrid/colours.json
// Each variant is the shipped look picture with only the garment's pixels recoloured (see recolour.mjs). Masks are
// measured on each picture itself. Pixels outside the mask are verified byte-identical before encoding, alpha is never
// touched, and a look whose garment cannot be isolated cleanly is simply not offered in other colours.
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import sharp from "sharp";
import { analyse, apply } from "./recolour.mjs";
sharp.cache(false);

const root = path.resolve(import.meta.dirname, "../..");
const spec = JSON.parse(readFileSync(path.join(import.meta.dirname, "looks.json"), "utf8"));
const OUTJ = path.join(import.meta.dirname, "colours.json");
const result = existsSync(OUTJ) ? JSON.parse(readFileSync(OUTJ, "utf8")) : {};
const cat = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/catalog.js"), "utf8"), { globalThis: cat, window: cat });
const illu = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/illustrated-manifest.js"), "utf8"), { globalThis: illu });
const CLOTH = Object.fromEntries(Object.entries(cat.AcademicArenaAvatarCatalog.palettes.clothColors).map(([k, v]) => [k, v[1] ?? v]));

// Garments whose colour can be changed cleanly on a flat soft garment; patterned, two-tone, textured or draped pieces are restricted.
const GARMENTS = {
  hoodie: { base: null }, college: { base: null }, blazer: { base: "c13", hint: "#2E4A7D" }, sweater: { base: "c06", hint: "#7A2E3E" },
};
// Restricted after review (blotchy or incomplete masks on the pilot): olive overshirts, denim, cardigans, the pale sage hoodie.
const LOW_CHROMA = new Set(["c09", "c03", "c04", "c12"]);
// Garment-free head area per character (a garment hue close to the skin hue needs the mask kept below the chin).
const ZONE_TOP = { mariam: 0.43, ines: 0.52 };
// Reviewed and restricted (documented in docs/design/hybrid-colour-2026-12-05.md): the garment shares its hue with skin or trousers.
const RESTRICT = { "ines/native": "hood rim keeps the old colour next to skin-toned face", "ines/hair-braids": "same hood and face", "ines/hair-bun": "same hood and face", "ines/hair-wavylong": "same hood and face", "zahra/blazer": "navy trousers share the blazer hue" };
const OFFER = ["c13", "c10", "c06", "c15", "c11", "c08"];
const SIZE = { image: { size: 920, quality: 82 }, thumb: { size: 320, quality: 78 }, portrait: { size: 320, quality: 82 } };
const only = process.argv.slice(2);
const enc = (b) => b.webp({ quality: 80, alphaQuality: 100, effort: 6, smartSubsample: true });

for (const [key, def] of Object.entries(spec.characters)) {
  if (only.length && !only.includes(key)) continue;
  const box = illu.AcademicArenaIllustratedManifest.bases[key].portrait;
  const dir = path.join(root, "assets/avatar-v2/illustrated", key, "looks"); mkdirSync(dir, { recursive: true });
  result[key] = {};
  for (const look of def.looks) {
    if (look.reward || look.ignore?.includes("top")) continue;
    if (RESTRICT[`${key}/${look.id}`]) { result[key][look.id] = { rejected: RESTRICT[`${key}/${look.id}`] }; continue; }
    const top = look.set.top ?? def.native.top; const g = GARMENTS[top]; if (!g) continue;
    if (look.set.neck || look.set.back || look.set.glasses || look.set.earrings) continue;
    const native = look.image === "native";
    const baseColour = look.set.topColor ?? (look.set.top && look.set.top !== def.native.top ? g.base : def.native.topColor);
    if (!baseColour || !CLOTH[baseColour] || LOW_CHROMA.has(baseColour)) continue;
    const hiNative = path.join(dir, "native.webp");
    const file = native ? (existsSync(hiNative) ? hiNative : path.join(root, "assets/avatar-v2/illustrated", key, "full.webp")) : path.join(dir, `${look.id}.webp`);
    if (!existsSync(file) || (native && look.id !== "native")) continue;
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const zoneTop = look.recolour?.zoneTop ?? ZONE_TOP[key] ?? 0.3;
    const an = analyse(data, info.width, info.height, { hex: g.hint ?? CLOTH[baseColour], zone: [0.03, zoneTop, 0.97, 1] });
    const opaque = (() => { let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] >= 250) n += 1; return n; })();
    if (!an || an.area < opaque * 0.03 || an.area > opaque * 0.65) { result[key][look.id] = { rejected: an ? `mask ${(an.area / opaque * 100).toFixed(1)}% of the figure` : "no garment core found" }; console.log(key, look.id, "REJECTED", result[key][look.id].rejected); continue; }
    const rel = (c, s = "") => `avatar-v2/illustrated/${key}/looks/${look.id}.${c}${s}.webp`;
    const entry = { base: baseColour, hint: g.hint ?? CLOTH[baseColour], zoneTop, area: an.area, share: +(an.area / opaque).toFixed(3), targets: {} };
    const targets = OFFER.filter((c) => c !== baseColour).slice(0, 5);
    for (const colour of targets) {
      const out = apply(data, an, CLOTH[colour]);
      let changed = 0, outsideChanged = 0, alphaChanged = 0;
      for (let i = 0; i < an.weights.length; i += 1) {
        const p = i * 4; const diff = out[p] !== data[p] || out[p + 1] !== data[p + 1] || out[p + 2] !== data[p + 2];
        if (out[p + 3] !== data[p + 3]) alphaChanged += 1;
        if (diff) { changed += 1; if (an.weights[i] <= 0.003) outsideChanged += 1; }
      }
      if (outsideChanged || alphaChanged) throw new Error(`${key}/${look.id}/${colour}: ${outsideChanged} pixels outside the mask or ${alphaChanged} alpha values changed`);
      const rawOpts = { raw: { width: info.width, height: info.height, channels: 4 } };
      await enc(sharp(out, rawOpts)).toFile(path.join(dir, `${look.id}.${colour}.webp`));
      await sharp(out, rawOpts).resize(SIZE.thumb.size, SIZE.thumb.size, { kernel: "lanczos3" }).webp({ quality: SIZE.thumb.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, `${look.id}.${colour}.t.webp`));
      const k = info.width / 418; const sz = box[2] * k; const left = Math.max(0, Math.round((box[0] - box[2] / 2) * k)); const topPx = Math.max(0, Math.round((box[1] - box[2] / 2) * k));
      const w = Math.min(Math.round(sz), info.width - left); const h = Math.min(Math.round(sz), info.height - topPx);
      await sharp(out, rawOpts).extract({ left, top: topPx, width: w, height: h }).resize(SIZE.portrait.size, Math.round(SIZE.portrait.size * h / w), { kernel: "lanczos3" }).webp({ quality: SIZE.portrait.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, `${look.id}.${colour}.p.webp`));
      entry.targets[colour] = { image: rel(colour), thumb: rel(colour, ".t"), portrait: rel(colour, ".p"), changed, outsideChanged, alphaChanged };
    }
    result[key][look.id] = entry;
    console.log(key, look.id, `base ${baseColour}`, `${(entry.share * 100).toFixed(1)}%`, Object.keys(entry.targets).join(" "));
  }
  writeFileSync(OUTJ, JSON.stringify(result, null, 1));
}
