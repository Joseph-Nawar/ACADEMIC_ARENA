#!/usr/bin/env node
// Offline compiler for the hybrid appearance pilot: encodes each approved complete
// illustration (a registered source PNG) as a compressed WebP and writes the
// declarative runtime manifest assets/avatar-v2/hybrid-manifest.js.
//   node scripts/hybrid/compile.mjs
// Sources stay in the git-ignored intake folder; nothing is generated at runtime.
import { mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { frame, encode, transformOf } from "./derive.mjs";
import { existsSync } from "node:fs";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "../..");
const spec = JSON.parse(readFileSync(path.join(import.meta.dirname, "looks.json"), "utf8"));
const illu = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/illustrated-manifest.js"), "utf8"), { globalThis: illu });
const PROFILES = { image: { size: 920, quality: 86 }, thumb: { size: 320, quality: 80 }, portrait: { size: 320, quality: 84 } };
const colourSpec = existsSync(path.join(import.meta.dirname, "colours.json")) ? JSON.parse(readFileSync(path.join(import.meta.dirname, "colours.json"), "utf8")) : {};
const nativeCrops = existsSync(path.join(import.meta.dirname, "native-crops.json")) ? JSON.parse(readFileSync(path.join(import.meta.dirname, "native-crops.json"), "utf8")) : {};
const INBOX = "/Users/nawar/projects/ACADEMIC_ARENA/.worktrees/art-prod/art-intake/inbox/Academic_Arena_Artwork_Handoff/inbox";
const nativeSource = (key) => { const f = path.join(INBOX, `${key}__3d__v01.png`); return existsSync(f) ? f : null; };
const out = { version: 2, generated: new Date().toISOString().slice(0, 10), characters: {} };
function addColours(entry, look, key) {
  // Prepared garment colours (scripts/hybrid/colourise.mjs): complete recoloured pictures per size profile.
  const pre = colourSpec[key]?.[look.id];
  if (pre?.targets && Object.keys(pre.targets).length) {
    entry.colours = Object.fromEntries(Object.entries(pre.targets).map(([c, t]) => [c, { image: t.image, thumb: t.thumb, portrait: t.portrait }]));
    entry.colourField = "topColor";
    if (look.image !== "native" && !entry.set.topColor) entry.set = { ...entry.set, topColor: pre.base };
    for (const t of Object.values(pre.targets)) for (const f of [t.image, t.thumb, t.portrait]) { bytes += statSync(path.join(root, "assets", f)).size; files += 1; }
  }
}
let bytes = 0; let files = 0;
for (const [key, def] of Object.entries(spec.characters)) {
  const dir = path.join(root, "assets/avatar-v2/illustrated", key, "looks");
  mkdirSync(dir, { recursive: true });
  const looks = [];
  for (const look of def.looks) {
    const accepts = look.accepts || (def.additive?.neck && !look.reward && !look.set.neck && !look.set.back ? { neck: Object.keys(def.additive.neck) } : null);
    const entry = { id: look.id, label: look.label, set: look.set, ...(look.ignore ? { ignore: look.ignore } : {}), ...(look.reward ? { reward: look.reward } : {}), ...(accepts ? { accepts } : {}) };
    const nc = look.image === "native" ? nativeCrops[key] : null;
    if (nc && nc.residual < 20 && nativeSource(key)) {
      // Native recovered at high resolution from the original delivery (registration measured by nativefit.mjs).
      const box = illu.AcademicArenaIllustratedManifest.bases[key].portrait; const rel = (suffix) => `avatar-v2/illustrated/${key}/looks/native${suffix}.webp`;
      if (!["", ".t", ".p"].every((x) => existsSync(path.join(dir, `native${x}.webp`))) || process.env.REDERIVE) {
        const opts = { srcPath: nativeSource(key), transform: nc };
        const big = await frame(key, "native", 1254, opts); const bigPng = await sharp(big.data, { raw: big.info }).png().toBuffer();
        const full = await frame(key, "native", PROFILES.image.size, opts); await encode(full, path.join(dir, "native.webp"), { quality: PROFILES.image.quality });
        await sharp(bigPng).resize(PROFILES.thumb.size, PROFILES.thumb.size, { kernel: "lanczos3" }).webp({ quality: PROFILES.thumb.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, "native.t.webp"));
        const k = 1254 / 418; const sz = box[2] * k; const left = Math.max(0, Math.round((box[0] - box[2] / 2) * k)); const top = Math.max(0, Math.round((box[1] - box[2] / 2) * k));
        const w = Math.min(Math.round(sz), 1254 - left); const h = Math.min(Math.round(sz), 1254 - top);
        await sharp(bigPng).extract({ left, top, width: w, height: h }).resize(PROFILES.portrait.size, Math.round(PROFILES.portrait.size * h / w), { kernel: "lanczos3" }).webp({ quality: PROFILES.portrait.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, "native.p.webp"));
      }
      entry.image = rel(""); entry.thumb = rel(".t"); entry.portrait = rel(".p");
      entry.provenance = `${nc.source} (native delivery, original 1024x1536, registration residual ${nc.residual})`;
      for (const f of [entry.image, entry.thumb, entry.portrait]) { bytes += statSync(path.join(root, "assets", f)).size; files += 1; }
    } else if (look.image === "native") {
      entry.image = `avatar-v2/illustrated/${key}/full.webp`; entry.thumb = entry.image;
      if (existsSync(path.join(root, "assets/avatar-v2/illustrated", key, "portrait.webp"))) entry.portrait = `avatar-v2/illustrated/${key}/portrait.webp`;
    } else {
      // Three size profiles, each made once, directly from the original 1254 px illustration.
      const box = illu.AcademicArenaIllustratedManifest.bases[key].portrait; // [cx, cy, size] in the 418 frame
      const have = ["", ".t", ".p"].every((x) => existsSync(path.join(dir, `${look.id}${x}.webp`))) && !process.env.REDERIVE; // REDERIVE=1 after changing sizes or quality
      if (have) { entry.image = `avatar-v2/illustrated/${key}/looks/${look.id}.webp`; entry.thumb = entry.image.replace(/\.webp$/, ".t.webp"); entry.portrait = entry.image.replace(/\.webp$/, ".p.webp"); entry.provenance = `${look.src} (roster intake v01, original 1254 px, registration ${JSON.stringify(transformOf(key, look.src))})`; addColours(entry, look, key); looks.push(entry); continue; }
      const big = await frame(key, look.src, 1254);
      const bigPng = await sharp(big.data, { raw: big.info }).png().toBuffer();
      const rel = (suffix) => `avatar-v2/illustrated/${key}/looks/${look.id}${suffix}.webp`;
      const full = await frame(key, look.src, PROFILES.image.size); await encode(full, path.join(dir, `${look.id}.webp`), { quality: PROFILES.image.quality });
      const thumb = await sharp(bigPng).resize(PROFILES.thumb.size, PROFILES.thumb.size, { kernel: "lanczos3" }).webp({ quality: PROFILES.thumb.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, `${look.id}.t.webp`));
      const k = 1254 / 418; const sz = box[2] * k;
      const left = Math.max(0, Math.round((box[0] - box[2] / 2) * k)); const top = Math.max(0, Math.round((box[1] - box[2] / 2) * k));
      const w = Math.min(Math.round(sz), 1254 - left); const h = Math.min(Math.round(sz), 1254 - top);
      await sharp(bigPng).extract({ left, top, width: w, height: h }).resize(PROFILES.portrait.size, Math.round(PROFILES.portrait.size * h / w), { kernel: "lanczos3" }).webp({ quality: PROFILES.portrait.quality, alphaQuality: 100, effort: 6, smartSubsample: true }).toFile(path.join(dir, `${look.id}.p.webp`));
      entry.image = rel(""); entry.thumb = rel(".t"); entry.portrait = rel(".p");
      entry.provenance = `${look.src} (roster intake v01, original 1254 px, registration ${JSON.stringify(transformOf(key, look.src))})`;
      for (const f of [entry.image, entry.thumb, entry.portrait]) { bytes += statSync(path.join(root, "assets", f)).size; files += 1; }
    }
    addColours(entry, look, key);
    looks.push(entry);
  }
  out.characters[key] = { native: def.native, ...(def.additive ? { additive: def.additive } : {}), looks };
}
writeFileSync(path.join(root, "assets/avatar-v2/hybrid-manifest.js"),
  `// Generated by scripts/hybrid/compile.mjs. Declarative: which complete approved illustrations exist for a character and which catalogue fields each one depicts.\nglobalThis.AcademicArenaHybridManifest = ${JSON.stringify(out, null, 1)};\n`);
console.log(`hybrid: ${files} files, ${(bytes / 1024).toFixed(0)} KB`);
