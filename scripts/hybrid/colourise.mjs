#!/usr/bin/env node
// Offline material colour PATCHES of COMPLETE high-resolution looks (no body-part cut-outs, no layers from other pictures).
//   node scripts/hybrid/colourise.mjs [character ...]     writes looks/<id>.<g|s|h>-<colour>{,.t,.p}.webp and scripts/hybrid/colours.json
//
// For each look and each material (garment g = topColor, headscarf s = headwearColor, hair h = hairColor) the mask is
// measured on that look's own pixels (recolour.mjs). A patch is a transparent picture of the recoloured pixels only, with the
// soft mask as its alpha; drawn over the complete look it reproduces the recolour exactly and can only touch pixels of that
// material, so garment, scarf and hair colours compose independently without storing any combination. Skin is protected
// from hair and scarf masks; materials never overlap; a look whose material cannot be isolated cleanly is simply not offered
// in other colours (reasons are recorded in colours.json and the report).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import sharp from "sharp";
import { analyse, analyseMaterial, patchOf, apply, toOklab, hexToOklab } from "./recolour.mjs";
sharp.cache(false);

const root = path.resolve(import.meta.dirname, "../..");
const spec = JSON.parse(readFileSync(path.join(import.meta.dirname, "looks.json"), "utf8"));
const OUTJ = path.join(import.meta.dirname, "colours.json");
const result = existsSync(OUTJ) ? JSON.parse(readFileSync(OUTJ, "utf8")) : {};
const cat = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/catalog.js"), "utf8"), { globalThis: cat, window: cat });
const illu = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/illustrated-manifest.js"), "utf8"), { globalThis: illu });
const PAL = cat.AcademicArenaAvatarCatalog.palettes;
const CLOTH = Object.fromEntries(Object.entries(PAL.clothColors).map(([k, v]) => [k, v[1]]));
const HAIR = Object.fromEntries(Object.entries(PAL.hairColors).map(([k, v]) => [k, v[1]]));

// Garments whose colour can be changed cleanly (flat soft garments); patterned, two-tone, textured or draped pieces are restricted.
const GARMENTS = { hoodie: {}, college: {}, blazer: { base: "c13", hint: "#2E4A7D" }, sweater: { base: "c06", hint: "#7A2E3E" } };
const LOW_CHROMA = new Set(["c09", "c03", "c04", "c12"]);
const RESTRICT = {
  "ines/native": "hood rim keeps the old colour next to skin-toned face", "ines/hair-braids": "same hood and face", "ines/hair-bun": "same hood and face", "ines/hair-wavylong": "same hood and face",
  "zahra/blazer": "navy trousers share the blazer hue",
  "jude/native": "hoodie mask is blotchy and reaches the copper hair", "jude/sweater": "mask reaches the copper hair",
  "leo/sweater": "mask reaches the hair strands at the nape",
};
// Hair masks did not isolate hair cleanly after one bounded correction (they leaked onto shoulders and bags): hair stays original.
const HAIR_COLOUR_ENABLED = false;
const SCARF_ZONE = { amani: 0.4 }; // the wrap ends above the waist: the tote print and skirt share its hue
const SCARF_RESTRICT = { "habiba2/headscarf-sport": "the neck wrap would keep its old colour (two-tone)", "amani/native": "patterned wrap: no stable core", "amani/cardigan": "scarf mask leaks onto the cardigan", "salwa/cardigan": "scarf mask leaks onto cardigan cuffs" };
const OFFER = { topColor: ["c13", "c10", "c06", "c15", "c11", "c08"], headwearColor: ["c13", "c10", "c15", "c11", "c08", "c06"], hairColor: ["h01", "h04", "h07", "h09", "h12", "h14"] };
const SHORT = { topColor: "g", headwearColor: "s", hairColor: "h" };
const SCARF_STYLES = new Set(["wrap", "sport", "draped", "khimar", "turban"]);
const ZONE_TOP = { mariam: 0.43, ines: 0.52 };
const PROFILE = { thumb: { size: 320, quality: 78 }, portrait: { size: 320, quality: 82 } };
const only = process.argv.slice(2);
const webp = (b, q) => b.webp({ quality: q, alphaQuality: 100, effort: 6, smartSubsample: true });

// The skin colour of this figure: median of the middle of the face in the portrait crop (eyes and mouth are a minority).
function skinOf(raw, w, box) {
  const k = w / 418; const [cx, cy, size] = box; const L = [], A = [], B = [];
  const fy = cy - size * 0.18; // the face sits in the upper part of the head-and-shoulders crop
  for (let y = Math.round((fy - size * 0.05) * k); y < Math.round((fy + size * 0.05) * k); y += 2) for (let x = Math.round((cx - size * 0.07) * k); x < Math.round((cx + size * 0.07) * k); x += 2) {
    const p = (y * w + x) * 4; if (raw[p + 3] < 250) continue; const [l, a, b] = toOklab(raw[p], raw[p + 1], raw[p + 2]); L.push(l); A.push(a); B.push(b);
  }
  const med = (arr) => { arr.sort((p, q) => p - q); return arr[arr.length >> 1]; }; return [med(L), med(A), med(B)];
}
// Skin keeps its hue and chroma ratio across shading: compare in the chroma plane at the pixel's own lightness.
const isSkin = (skin, radius) => (l, a, b) => { const k = Math.max(0.4, Math.min(1.5, l / skin[0])); return Math.hypot(a - skin[1] * k, b - skin[2] * k) < radius; };
function protectSkin(an, raw, skin, radius = 0.05) {
  let cut = 0;
  for (let i = 0; i < an.weights.length; i += 1) {
    if (an.weights[i] <= 0) continue; const p = i * 4; const [l, a, b] = toOklab(raw[p], raw[p + 1], raw[p + 2]);
    if (isSkin(skin, 0.045)(l, a, b)) { an.weights[i] = 0; cut += 1; }
  }
  return cut;
}
const areaOf = (w) => { let n = 0; for (let i = 0; i < w.length; i += 1) if (w[i] >= 0.5) n += 1; return n; };

for (const [key, def] of Object.entries(spec.characters)) {
  if (only.length && !only.includes(key)) continue;
  const box = illu.AcademicArenaIllustratedManifest.bases[key].portrait;
  const dir = path.join(root, "assets/avatar-v2/illustrated", key, "looks"); mkdirSync(dir, { recursive: true });
  result[key] = {};
  for (const look of def.looks) {
    const entry = { materials: {}, restricted: {} }; result[key][look.id] = entry;
    if (look.reward || look.ignore?.includes("top") || look.set.back === "cape") { entry.restricted.all = "reward look keeps its own colours"; continue; }
    const native = look.image === "native"; const hiNative = path.join(dir, "native.webp");
    const file = native ? (existsSync(hiNative) ? hiNative : path.join(root, "assets/avatar-v2/illustrated", key, "full.webp")) : path.join(dir, `${look.id}.webp`);
    if (!existsSync(file)) continue;
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let opaque = 0; for (let i = 3; i < data.length; i += 4) if (data[i] >= 250) opaque += 1;
    const skin = skinOf(data, info.width, box); const skinHue = Math.atan2(skin[2], skin[1]);
    const skinOk = Math.hypot(skin[1], skin[2]) > 0.04 && skinHue > 0.45 && skinHue < 1.3;
    const jobs = []; const taken = new Float32Array(info.width * info.height);

    // 1. Garment.
    const top = look.set.top ?? def.native.top; const g = GARMENTS[top];
    if (g && !(look.set.neck || look.set.glasses || look.set.earrings)) {
      const base = look.set.topColor ?? (look.set.top && look.set.top !== def.native.top ? g.base : def.native.topColor);
      if (RESTRICT[`${key}/${look.id}`]) entry.restricted.topColor = RESTRICT[`${key}/${look.id}`];
      else if (!base || !CLOTH[base] || LOW_CHROMA.has(base)) entry.restricted.topColor = "low-chroma or unknown base colour";
      else jobs.push({ field: "topColor", base, hint: g.hint ?? CLOTH[base], zone: [0.03, ZONE_TOP[key] ?? 0.3, 0.97, 1], skin: false });
    } else if (!g) entry.restricted.topColor = `${top} is not a flat soft garment`;
    // 2. Headscarf (a scarf drawn in this picture).
    const head = look.set.headwear ?? def.native.headwear;
    if (SCARF_RESTRICT[`${key}/${look.id}`]) entry.restricted.headwearColor = SCARF_RESTRICT[`${key}/${look.id}`];
    else if (SCARF_STYLES.has(head) && def.native.headwearColor && CLOTH[def.native.headwearColor]) jobs.push({ field: "headwearColor", base: def.native.headwearColor, hint: CLOTH[def.native.headwearColor], zone: [0, 0, 1, SCARF_ZONE[key] ?? 0.9], skin: true });
    // 3. Hair (visible hair that is not hidden under a covering).
    else if (HAIR_COLOUR_ENABLED && def.native.hairColor && HAIR[def.native.hairColor] && (look.set.hair ?? def.native.hair) && !look.set.neck) jobs.push({ field: "hairColor", base: def.native.hairColor, hint: HAIR[def.native.hairColor], zone: [0, 0, 1, 0.5], skin: true });

    for (const job of jobs) {
      if (job.skin && !skinOk) { entry.restricted[job.field] = "skin tone not located reliably"; continue; }
      let an;
      if (job.field === "topColor") an = analyse(data, info.width, info.height, { hex: job.hint, zone: job.zone });
      else {
        // Scarf or hair: the face oval (from the portrait box) and skin tones are never part of the material.
        const k = info.width / 418; const fx = box[0] * k, fy = (box[1] - box[2] * 0.14) * k, rx = box[2] * 0.19 * k, ry = box[2] * 0.26 * k; const sk = isSkin(skin, 0.045);
        const exclude = (l, a, b, x, y) => ((x - fx) / rx) ** 2 + ((y - fy) / ry) ** 2 < 1 || sk(l, a, b);
        an = analyse(data, info.width, info.height, { hex: job.hint, zone: job.zone, coreZone: [0.08, 0, 0.92, 0.36], exclude, coreMinC: 0.075, hue: 0.45, ...(job.field === "headwearColor" ? { tol: 0.1, feather: 0.05, minArea: 0.0007 } : { minArea: 0.004 }) });
      }
      if (!an) { entry.restricted[job.field] = "no material core found"; continue; }
      const cut = job.skin ? protectSkin(an, data, skin) : 0;
      for (let i = 0; i < an.weights.length; i += 1) { if (taken[i] > 0.003) an.weights[i] = 0; }
      const area = areaOf(an.weights); const share = area / opaque;
      const lim = job.field === "topColor" ? [0.03, 0.65] : job.field === "headwearColor" ? [0.02, 0.35] : [0.015, 0.25];
      if (share < lim[0] || share > lim[1]) { entry.restricted[job.field] = `mask ${(share * 100).toFixed(1)}% of the figure is outside ${lim[0] * 100}-${lim[1] * 100}%`; continue; }
      for (let i = 0; i < an.weights.length; i += 1) if (an.weights[i] > 0.003) taken[i] = Math.max(taken[i], an.weights[i]);
      const targets = OFFER[job.field].filter((c) => c !== job.base).slice(0, 5);
      const out = { base: job.base, share: +share.toFixed(3), skinCut: cut, targets: {} };
      for (const colour of targets) {
        const hex = job.field === "hairColor" ? HAIR[colour] : CLOTH[colour];
        const opts = job.field === "hairColor" ? { lift: 0.9 } : {};
        const patch = patchOf(data, an, hex, opts);
        const raw = { raw: { width: info.width, height: info.height, channels: 4 } };
        const stem = `${look.id}.${SHORT[job.field]}-${colour}`;
        await webp(sharp(patch, raw), 80).toFile(path.join(dir, `${stem}.webp`));
        await webp(sharp(patch, raw).resize(PROFILE.thumb.size, PROFILE.thumb.size, { kernel: "lanczos3" }), PROFILE.thumb.quality).toFile(path.join(dir, `${stem}.t.webp`));
        const k = info.width / 418; const sz = box[2] * k; const left = Math.max(0, Math.round((box[0] - box[2] / 2) * k)); const tp = Math.max(0, Math.round((box[1] - box[2] / 2) * k));
        const w = Math.min(Math.round(sz), info.width - left); const h = Math.min(Math.round(sz), info.height - tp);
        await webp(sharp(patch, raw).extract({ left, top: tp, width: w, height: h }).resize(PROFILE.portrait.size, Math.round(PROFILE.portrait.size * h / w), { kernel: "lanczos3" }), PROFILE.portrait.quality).toFile(path.join(dir, `${stem}.p.webp`));
        // Verification: the patch only exists inside the mask, and over(patch, base) equals the direct recolour.
        let outside = 0, maxd = 0; const direct = apply(data, an, hex, opts);
        const comp = await sharp(data, raw).composite([{ input: patch, raw: raw.raw }]).raw().toBuffer();
        for (let i = 0; i < an.weights.length; i += 1) {
          const p = i * 4;
          if (an.weights[i] <= 0.003) { if (patch[p + 3] !== 0 || (data[p + 3] === 255 && (comp[p] !== data[p] || comp[p + 1] !== data[p + 1] || comp[p + 2] !== data[p + 2]))) outside += 1; }
          else for (let c = 0; c < 3; c += 1) maxd = Math.max(maxd, Math.abs(comp[p + c] - direct[p + c]));
        }
        if (outside || maxd > 3) throw new Error(`${key}/${look.id}/${job.field}/${colour}: ${outside} pixels changed outside the mask, composite error ${maxd}`);
        const rel = (s = "") => `avatar-v2/illustrated/${key}/looks/${stem}${s}.webp`;
        out.targets[colour] = { image: rel(), thumb: rel(".t"), portrait: rel(".p"), outsideChanged: outside, compositeError: maxd };
      }
      entry.materials[job.field] = out;
    }
    console.log(key, look.id, Object.entries(entry.materials).map(([f, m]) => `${SHORT[f]}:${Object.keys(m.targets).length}`).join(" ") || "-", Object.entries(entry.restricted).map(([f]) => `${SHORT[f] || f}!`).join(" "));
  }
  writeFileSync(OUTJ, JSON.stringify(result, null, 1));
}
