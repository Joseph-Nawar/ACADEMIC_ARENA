#!/usr/bin/env node
// Builds the illustrated 3D wardrobe that ships with the app (offline only):
//   assets/avatar-v2/illustrated/**          WebP layers, scenes and frames
//   assets/avatar-v2/illustrated-manifest.js the trusted map from V2 catalogue
//                                            keys to those files, per character
// Inputs: the interchange experiment (art-intake/interchange/omar-3d), the
// approved proof-of-concept colourway layers (poc/illustrated/layers), and the
// handoff's scenes and frames. Re-run after preparing new fitted artwork.
//   node scripts/art-intake/build-illustrated.mjs
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import "../../assets/avatar-v2/catalog.js";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const C = globalThis.AcademicArenaAvatarCatalog;
const OUT = path.join(root, "assets/avatar-v2/illustrated");
const handoff = path.join(root, "art-intake/inbox/Academic_Arena_Artwork_Handoff");
const inter = path.join(root, "art-intake/interchange/omar-3d");
const registry = JSON.parse(readFileSync(path.join(root, "art-intake/registry.json"), "utf8"));
rmSync(OUT, { recursive: true, force: true });
const cloth = (key) => C.palettes.clothColors[key][1];
const hairHex = (key) => C.palettes.hairColors[key][1];

// What each character wears in their own illustration, as V2 catalogue values.
// The studio sets these when a character is chosen, so a saved look always
// describes what is drawn; other values show only where fitted art exists.
const NATIVE = {
  omar: { hair: "curltop", hairColor: "h01", top: "college", topColor: "c11", back: "backpack" },
  mariam: { hair: "ponytail", hairColor: "h03", top: "college", topColor: "c05", back: "backpack" },
  youssef: { hair: "curltop", hairColor: "h01", top: "overshirt", topColor: "c10", glasses: "round", back: "backpack" },
  amara: { hair: "curlylong", hairColor: "h02", top: "overshirt", topColor: "c10", earrings: "hoops", back: "tote" },
  tariq: { hair: "bun", hairColor: "h01", top: "hoodie", topColor: "c13", back: "messenger" },
  habiba2: { headwear: "wrap", headwearColor: "c06", top: "college", topColor: "c01", back: "backpack" },
  malek: { hair: "curltop", hairColor: "h01", top: "overshirt", topColor: "c08", back: "backpack" },
  nour2: { hair: "wavylong", hairColor: "h02", top: "denim", topColor: "c16", neck: "headphones", back: "tote" },
  zein: { hair: "sidepart", hairColor: "h04", top: "sweater", topColor: "c09", mobility: "wheelchair" },
  kofi: { hair: "locs", hairColor: "h01", top: "cardigan", topColor: "c04", back: "backpack" },
  salwa: { headwear: "sport", headwearColor: "c05", top: "track", topColor: "c01", back: "backpack" },
  dina: { hair: "straightlong", hairColor: "h01", top: "dress", topColor: "c16", glasses: "round", earrings: "hoops", back: "tote" },
  rami: { hair: "buzz", hairColor: "h01", top: "overshirt", topColor: "c04", hearing: "btecolor", facialHair: "short", back: "backpack" },
  amani: { headwear: "turban", headwearColor: "c08", top: "denim", topColor: "c16", earrings: "hoops", back: "tote" },
  jude: { hair: "quiff", hairColor: "h07", top: "hoodie", topColor: "c14", back: "backpack" },
  zahra: { hair: "braids", hairColor: "h01", top: "puffer", topColor: "c15", earrings: "hoops", mobility: "wheelchair" },
  hassan: { hair: "sidepart", hairColor: "h12", top: "blazer", topColor: "c01", glasses: "square", mobility: "cane", facialHair: "full", back: "backpack" },
  mira: { hair: "curlybob", hairColor: "h03", top: "overshirt", topColor: "c11", neck: "headphones", details: ["vitiligo"], back: "backpack" },
  tobi: { hair: "afro", hairColor: "h01", top: "track", topColor: "c13", facialHair: "short", back: "backpack" },
  rana: { headwear: "khimar", headwearColor: "c13", top: "cardigan", topColor: "c15", back: "tote" },
  leo: { hair: "ponytail", hairColor: "h04", headwear: "bucket", headwearColor: "c04", top: "overshirt", topColor: "c06", back: "messenger" },
  ines: { hair: "cornrows", hairColor: "h01", top: "hoodie", topColor: "c06", back: "backpack" },
  sara: { headwear: "draped", headwearColor: "c11", glasses: "cateye", top: "cardigan", topColor: "c04", earrings: "hoops", back: "tote" },
  ari: { hair: "bald", hairColor: "h01", top: "overshirt", topColor: "c15", mobility: "crutches", earrings: "hoops", back: "backpack" },
};
// Production 3D portraits use the fixed crop window of create_3d_assets.py;
// new characters use the window the intake chose (centred on their head).
const portraitOf = (key) => {
  const p = registry[key]?.families?.cartoon3d?.portrait;
  return p ? [p.cx, p.cy, p.size] : [209, 145, 262];
};
const HAIR_COLORS = ["h01", "h03", "h05", "h06", "h07", "h09", "h12", "h15"];
const HOODIE_COLORS = ["c09", "c11", "c13", "c06", "c15", "c02", "c14", "c08"];
const COLLEGE_COLORS = ["c11", "c13", "c06", "c10", "c15", "c02", "c08", "c14"];
const DENIM_COLORS = ["c16", "c01", "c12", "c02"];

const cv = await openCanvas();
const files = [];
const save = async (rel, src, opts = {}) => {
  const file = path.join(OUT, rel); mkdirSync(path.dirname(file), { recursive: true });
  writeDataUrl(file, await cv.call("encode", src, { type: "image/webp", quality: opts.quality ?? 0.9, ...opts }));
  files.push({ rel, bytes: statSync(file).size }); return `avatar-v2/illustrated/${rel}`;
};
const layer = (name) => dataUrl(path.join(inter, "layers", name));

// --- Omar: slot model (face core + hair slot + outfit slot) ---
const omar = { model: "slots", face: await save("omar/face.webp", layer("face.png")), hair: {}, top: {} };
const hairSources = { curltop: "hair-original.png", crop: "hair-textured-crop.png", sidepart: "hair-swept-waves.png" };
for (const [style, file] of Object.entries(hairSources)) {
  omar.hair[style] = {};
  for (const color of HAIR_COLORS) {
    let src = layer(file);
    if (color !== "h01") {
      const light = C.palettes.hairColors[color][1];
      const lum = (parseInt(light.slice(1, 3), 16) + parseInt(light.slice(3, 5), 16) + parseInt(light.slice(5, 7), 16)) / 765;
      src = (await cv.call("recolorLayer", src, { match: { dark: true, lMax: 0.42, chromaMax: 62 }, target: hairHex(color), contrast: lum > 0.5 ? 1.5 : 1.15 })).png;
    }
    omar.hair[style][color] = await save(`omar/hair-${style}-${color}.webp`, src);
  }
}
const topSources = {
  college: ["outfit-original.png", COLLEGE_COLORS, "c11", { hue: 188, width: 34, soft: 16, satMin: 0.045, lMin: 0.0, lMax: 0.55 }],
  denim: ["outfit-denim-jacket.png", DENIM_COLORS, "c16", { hue: 212, width: 18, satMin: 0.2, lMin: 0.1, lMax: 0.8 }],
  hoodie: ["outfit-sage-hoodie.png", HOODIE_COLORS, "c09", { hue: 100, width: 26, satMin: 0.08, lMin: 0.12, lMax: 0.85 }],
};
for (const [item, [file, colors, native, match]] of Object.entries(topSources)) {
  omar.top[item] = {};
  for (const color of colors) {
    const src = color === native ? layer(file) : (await cv.call("recolorLayer", layer(file), { match, target: cloth(color), contrast: 1 })).png;
    omar.top[item][color] = await save(`omar/top-${item}-${color}.webp`, src);
  }
}

// --- Overlay model: the production image plus prepared colourways (approved PoC) ---
const poc = (name) => dataUrl(path.join(root, "poc/illustrated/layers", name));
const overlays = {
  habiba2: { headwearColor: { c14: "habiba2-3d.scarf.lilac.png", c09: "habiba2-3d.scarf.sage.png", c13: "habiba2-3d.scarf.navy.png" } },
  zein: { topColor: { c13: "zein-3d.sweater.navy.png", c06: "zein-3d.sweater.burgundy.png" } },
};
const bases = {};
for (const key of C.bases) {
  const native = { ...NATIVE[key] };
  const entry = { native, portrait: portraitOf(key) };
  // Every character also ships a compressed full figure and a small portrait
  // crop (the production PNGs stay untouched for the classic look).
  const production = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  const [pcx, pcy, psize] = entry.portrait;
  const portraitSrc = await cv.call("crop", production, { cx: pcx, cy: pcy, size: psize, out: 200 });
  if (key === "omar") Object.assign(entry, omar);
  else if (overlays[key]) {
    entry.model = "overlay"; entry.image = await save(`${key}/full.webp`, production, { quality: 0.88 }); entry.overlays = {};
    for (const [field, map] of Object.entries(overlays[key])) {
      entry.overlays[field] = {};
      for (const [value, file] of Object.entries(map)) entry.overlays[field][value] = await save(`${key}/${field.toLowerCase()}-${value}.webp`, poc(file));
    }
  } else {
    entry.model = "image"; entry.image = await save(`${key}/full.webp`, production, { quality: 0.88 });
    entry.portraitImage = await save(`${key}/portrait.webp`, portraitSrc, { quality: 0.88 });
  }
  bases[key] = entry;
}

// --- Scenes (backdrop items with a painted scene) and reward portrait frames ---
const scenes = {
  campus: await save("scenes/campus.webp", dataUrl(path.join(handoff, "backgrounds/campus-plaza.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
  night: await save("scenes/night.webp", dataUrl(path.join(handoff, "backgrounds/observatory-terrace.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
  hall: await save("scenes/hall.webp", dataUrl(path.join(handoff, "backgrounds/trophy-courtyard.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
};
const frames = {};
for (const name of ["elite", "podium", "champion"]) frames[name] = await save(`frames/${name}.webp`, dataUrl(path.join(handoff, "frames", `${name}.png`)), { width: 320, height: 320, quality: 0.9 });
await cv.close();

const manifest = { version: 1, canvas: 418, generated: "scripts/art-intake/build-illustrated.mjs", bases, scenes, frames };
const js = `// GENERATED by scripts/art-intake/build-illustrated.mjs — do not edit by hand.
// The trusted map from V2 catalogue keys to prepared illustrated 3D artwork.
// Paths are relative to /assets/. Only files listed here are ever drawn.
(function attachIllustratedManifest(root) {
  "use strict";
  const deepFreeze = (value) => { if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };
  root.AcademicArenaIllustratedManifest = deepFreeze(${JSON.stringify(manifest, null, 2)});
})(typeof window !== "undefined" ? window : globalThis);
`;
writeFileSync(path.join(root, "assets/avatar-v2/illustrated-manifest.js"), js);
const total = files.reduce((sum, f) => sum + f.bytes, 0);
const group = (prefix) => files.filter((f) => f.rel.startsWith(prefix));
const kb = (list) => `${list.length} files, ${Math.round(list.reduce((s, f) => s + f.bytes, 0) / 1024)} KB (max ${Math.round(Math.max(...list.map((f) => f.bytes)) / 1024)} KB)`;
console.log(`omar layers: ${kb(group("omar/"))}`);
console.log(`other characters: ${kb(files.filter((f) => !/^(omar|scenes|frames)\//u.test(f.rel)))}`);
console.log(`scenes: ${kb(group("scenes/"))}`);
console.log(`frames: ${kb(group("frames/"))}`);
console.log(`total: ${files.length} files, ${Math.round(total / 1024)} KB`);
if (!existsSync(path.join(root, "assets/characters/kofi-3d.png"))) console.log("! new characters are not in assets/characters yet");
