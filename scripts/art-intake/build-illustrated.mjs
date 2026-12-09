#!/usr/bin/env node
// Builds the illustrated 3D wardrobe that ships with the app (offline only):
//   assets/avatar-v2/illustrated/**          WebP layers, scenes and frames
//   assets/avatar-v2/illustrated-manifest.js the trusted map from V2 catalogue
//                                            keys to those files, per character
// Inputs: the interchange experiment (art-intake/interchange/omar-3d), the
// approved proof-of-concept colourway layers (poc/illustrated/layers), and the
// handoff's scenes and frames. Re-run after preparing new fitted artwork.
//   node scripts/art-intake/build-illustrated.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import "../../assets/avatar-v2/catalog.js";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { ACCEPTED as ROSTER_FITS, OUT as ROSTER_DIR } from "./roster-fit.mjs";
import { ROSTER_COLOURS, TOP_COLOURS, SCARF_COLOURS } from "./roster-colours.mjs";
import { hairColourways } from "./roster-haircolours.mjs";
import { REPLACED } from "./roster-bodies.mjs";
import { SCARF as SCARF_KEYS } from "./roster-geometry.mjs";
import { REWARDS as ROSTER_REWARDS_ONLY, OUTFITS as ROSTER_OUTFITS, ACCESSORIES as ROSTER_ACCESSORIES, OUTFIT_COLOURS, STYLES as ROSTER_STYLES_ALL, STYLES_HELD, HAIR_COLOUR_HELD } from "./roster-accepted.mjs";
// Styles held after inspection are not shipped.
const ROSTER_STYLES = Object.fromEntries(Object.entries(ROSTER_STYLES_ALL).map(([k, list]) => [k, list.filter(([f, v]) => !STYLES_HELD[`${k}/${f}.${v}`])]).filter(([, list]) => list.length));
// Everyday outfits ship through the same overlay path as the reward garments.
const ROSTER_REWARDS = Object.fromEntries([...new Set([...Object.keys(ROSTER_REWARDS_ONLY), ...Object.keys(ROSTER_OUTFITS), ...Object.keys(ROSTER_ACCESSORIES)])]
  .map((key) => [key, [...(ROSTER_OUTFITS[key] || []).map((top) => ["top", top]), ...(ROSTER_REWARDS_ONLY[key] || []), ...(ROSTER_ACCESSORIES[key] || [])]]));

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

// --- Omar: slot model (face core + hair slot + outfit slot + fitted extras) ---
// Layer order (illustrated.js): top, neck, hat underlay, hair, face, front
// hair, earrings, glasses, headwear. Every item below passed artwork request 2
// intake (docs/design/batch-3-intake.md); rejected candidates are not built.
const omar = { model: "slots", face: await save("omar/face.webp", layer("face.png")), hair: {}, hairFront: {}, top: {}, glasses: {}, earrings: {}, neck: {}, headwear: {} };
// chromaMax 48 (was 62): warm skin shadow under the hairline was matched as hair
// and became a coloured line on light colours (owner review).
const HAIR_MATCH = { dark: true, lMax: 0.42, chromaMax: 48 };
const recolourHair = async (src, color, protect = true) => {
  if (color === "h01") return src;
  const light = C.palettes.hairColors[color][1];
  const lum = (parseInt(light.slice(1, 3), 16) + parseInt(light.slice(3, 5), 16) + parseInt(light.slice(5, 7), 16)) / 765;
  // Eyebrows in the hair slot are protected; light colours keep a floor so
  // drawn strokes become a deep shade of the colour (owner review, 4×).
  return (await cv.call("recolorLayer", src, { match: { ...HAIR_MATCH, edgeBand: 3, protectMask: protect ? layer("brows.mask.png") : undefined, floor: lum > 0.5 ? 0.62 : 0 }, target: hairHex(color), contrast: lum > 0.5 ? 1.5 : 1.15 })).png;
};
const hairSources = { curltop: "hair-original.png", crop: "hair-textured-crop.png", sidepart: "hair-swept-waves.png",
  afro: "hair-afro.png", locs: "hair-locs.png", braids: "hair-braids.png", cornrows: "hair-cornrows.png", buzz: "hair-buzz.png", bun: "hair-bun.png", wavylong: "hair-wavylong.png", fade: "hair-fade.png" };
const FRONT = ["locs", "braids", "wavylong"];
for (const [style, file] of Object.entries(hairSources)) {
  omar.hair[style] = {};
  if (FRONT.includes(style)) omar.hairFront[style] = {};
  for (const color of HAIR_COLORS) {
    omar.hair[style][color] = await save(`omar/hair-${style}-${color}.webp`, await recolourHair(layer(file), color));
    if (FRONT.includes(style)) omar.hairFront[style][color] = await save(`omar/hairfront-${style}-${color}.webp`, await recolourHair(layer(`hair-${style}-front.png`), color, false));
  }
}
// The black satin cannot be told from the black backpack by colour, so the
// bomber ships in its drawn colour only (recolours tinted the backpack).
const BOMBER_COLORS = ["c01"];
const CARDIGAN_COLORS = ["c04", "c09", "c14", "c08"];
const PUFFER_COLORS = ["c15", "c13", "c10", "c05", "c02", "c08"];
const TEE_COLORS = ["c02", "c03", "c13", "c11", "c06", "c14"];
// Owner review (2026-11-29): recolours looked like a tint over the garment
// (old colour left at edges and in shadows, speckles on the backpack, one flat
// hue). Garments now use the material recolour (canvas materialRecolor): a
// garment region, OKLab shading kept per pixel. The cream cardigan keeps the
// soft colour match (its knit shadows are skin-coloured and its neighbours
// cream), with the hands and neck flood-protected and the trousers excluded.
const MATERIAL = {};
const topSources = {
  college: ["outfit-original.png", COLLEGE_COLORS, "c11", { hue: 188, width: 34, soft: 16, satMin: 0.045, lMin: 0.0, lMax: 0.55 }, { minIsland: 30 }],
  denim: ["outfit-denim-jacket.png", DENIM_COLORS, "c16", { hue: 212, width: 18, satMin: 0.2, lMin: 0.1, lMax: 0.8 }, MATERIAL],
  hoodie: ["outfit-sage-hoodie.png", HOODIE_COLORS, "c09", { hue: 100, width: 26, satMin: 0.08, lMin: 0.12, lMax: 0.85 }, MATERIAL],
  // Black satin: neutral and darker than the backpack's warm brown.
  track: ["outfit-bomber.png", BOMBER_COLORS, "c01", { dark: true, lMax: 0.3, chromaMax: 14 }],
  cardigan: ["outfit-cardigan.png", CARDIGAN_COLORS, "c04", { hue: 40, width: 14, soft: 6, satMin: 0.13, lMin: 0.3, lMax: 0.96, excludeRects: [{ y0: 380, lMax: 0.62 }], skinSeeds: [[210, 265], [305, 250], [226, 170], [240, 172]], skinSat: 0.45, skinReach: 24 }, null],
  puffer: ["outfit-puffer.png", PUFFER_COLORS, "c15", { hue: 322, width: 30, soft: 12, satMin: 0.15, lMin: 0.05, lMax: 0.8 }, MATERIAL],
  // Heather grey: neutral mid-tones; the backpack (flood-filled from seeds
  // through its dark pixels) is protected.
  tee: ["outfit-tee.png", TEE_COLORS, "c02", { dark: true, lMin: 0.14, lMax: 0.8, chromaMax: 16, protectSeeds: [[110, 280], [100, 330], [95, 360], [150, 160]], protectLumMax: 80, protectWithin: [{ x1: 200, y1: 255 }, { x1: 158, y0: 255 }] }, MATERIAL],
};
for (const [item, [file, colors, native, match, material]] of Object.entries(topSources)) {
  omar.top[item] = {};
  for (const color of colors) {
    const src = color === native ? layer(file) : (await cv.call("recolorLayer", layer(file), { match, target: cloth(color), contrast: 1, material: material || null })).png;
    omar.top[item][color] = await save(`omar/top-${item}-${color}.webp`, src);
  }
}
// Achievement garments keep their material colours (one "fixed" colourway).
omar.top.varsity = { fixed: await save("omar/top-varsity.webp", layer("outfit-elite-varsity.png")) };
omar.top.podiumjacket = { fixed: await save("omar/top-podiumjacket.webp", layer("outfit-podium-jacket.png")) };
// The Champion cape is drawn with its ceremonial coat: it replaces the top.
omar.backTop = { cape: await save("omar/back-cape.webp", layer("outfit-champion-coat.png")) };
// Glasses: black frames (catalogue frame colour f01).
const FRAME_MATCH = { dark: true, lMax: 0.5, chromaMax: 70 };
for (const style of ["round", "square", "cateye", "half", "shades"]) {
  omar.glasses[style] = {};
  // Drawn colour only: a frame recolour also tinted the redrawn brows and eyes
  // the layer carries (batch-3-intake.md §3).
  for (const color of ["f01"]) {
    const src = color === "f01" ? layer(`acc-glasses-${style}.png`) : (await cv.call("recolorLayer", layer(`acc-glasses-${style}.png`), { match: FRAME_MATCH, target: C.palettes.frameColors[color][1], contrast: 1.2 })).png;
    omar.glasses[style][color] = await save(`omar/glasses-${style}-${color}.webp`, src);
  }
}
omar.earrings.studs = await save("omar/earrings-studs.webp", layer("acc-earrings-studs.png"));
omar.neck.headphones = await save("omar/neck-headphones.webp", layer("acc-headphones.png"));
omar.neck.medal = await save("omar/neck-medal.webp", layer("acc-podium-medal.png"));
// Headwear: per hairstyle it fits (visual inspection, batch-3-intake.md §3).
// Fitted hats never sit over big hair (also a catalogue rule). Cornrow
// partings show on the forehead under every brim (owner review, 2×), so no
// fitted hat is offered with cornrows.
const ALL_HAIR = Object.keys(hairSources);
const notBig = ALL_HAIR.filter((s) => C.options.hairstyles?.[s]?.volume !== "big" && !["afro", "bun"].includes(s));
const hats = {
  // Hats ship in their drawn colour: the crown is partly in the underlay, which
  // also carries hair, so a recolour cannot reach it safely.
  cap: ["acc-cap.png", ["c04"], "c04", { hue: 32, width: 16, soft: 8, satMin: 0.18, lMin: 0.4, lMax: 0.92 }, notBig.filter((s) => s !== "cornrows")],
  beanie: ["acc-beanie.png", ["c06"], "c06", { hue: 350, width: 22, soft: 10, satMin: 0.2, lMin: 0.08, lMax: 0.7 }, notBig.filter((s) => s !== "cornrows")],
  eliteband: ["acc-elite-cap.png", null, null, null, notBig.filter((s) => s !== "cornrows")],
};
for (const [item, [file, colors, native, match, fits]] of Object.entries(hats)) {
  const variants = {};
  for (const color of colors || ["fixed"]) {
    const src = !colors || color === native ? layer(file) : (await cv.call("recolorLayer", layer(file), { match, target: cloth(color), contrast: 1 })).png;
    variants[color] = await save(`omar/headwear-${item}-${color}.webp`, src);
  }
  const under = await save(`omar/headwear-${item}-under.webp`, layer(file.replace(".png", "-under.png")));
  // The hair cut (white keeps): applied to the chosen hairstyle as an SVG mask.
  const cut = await save(`omar/headwear-${item}-cut.webp`, layer(file.replace(".png", "-cut.png")), { quality: 0.8 });
  omar.headwear[item] = { under, cut, layers: Object.fromEntries(fits.map((style) => [style, variants])) };
}
// The Champion laurel was drawn on three hairstyles; each other style uses the
// version that sits at its height (all 11 inspected).
const laurel = { curltop: "curltop", crop: "crop", sidepart: "sidepart", afro: "curltop", locs: "sidepart", braids: "sidepart", cornrows: "crop", buzz: "crop", bun: "sidepart", wavylong: "sidepart", fade: "crop" };
const laurelFiles = {};
for (const v of ["curltop", "crop", "sidepart"]) laurelFiles[v] = await save(`omar/headwear-laurel-${v}.webp`, layer(`acc-laurel-${v}.png`));
omar.headwear.laurel = { under: null, layers: Object.fromEntries(Object.entries(laurel).map(([style, v]) => [style, { fixed: laurelFiles[v] }])) };
// Display names for the illustrated drawings where the catalogue label
// describes the code-built figure's version of the same logical item.
const labels = { "headwear.eliteband": "Elite cap", "top.track": "Bomber jacket", "back.cape": "Champion coat & cape" };

// --- Overlay model: the production image plus garment-only colourways ---
// Seeded material recolours of each character's own garment or headscarf
// (roster-colours.mjs; inspected, rejected items listed there). Six colours
// each, skipping the drawn colour and any palette colour too close to it.
const oklab = (hex) => { const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b); const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b); const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const near = (a, b) => { const [x, y] = [oklab(cloth(a)), oklab(cloth(b))]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 0.09; };
const colourways = (list, native) => list.filter((c) => c !== native && !near(c, native)).slice(0, 6);
// Habiba's scarf keeps the three colourways approved in the proof of concept
// (the seeded recolour left a band under the chin; roster-colours REJECTED).
const poc = (name) => dataUrl(path.join(root, "poc/illustrated/layers", name));
const POC_OVERLAYS = { habiba2: { headwearColor: { c14: "habiba2-3d.scarf.lilac.png", c09: "habiba2-3d.scarf.sage.png", c13: "habiba2-3d.scarf.navy.png" } } };
const bases = {};
const POCKET = { youssef: { seed: { fx: 0.36, fy: 0.36 }, box: { fx0: 0.22, fx1: 0.52, fy0: 0.24, fy1: 0.5 }, tol: 24 }, malek: { seed: { fx: 0.37, fy: 0.35 }, box: { fx0: 0.22, fx1: 0.52, fy0: 0.24, fy1: 0.5 }, tol: 24 } };
for (const key of C.bases) {
  const native = { ...NATIVE[key] };
  const entry = { native, portrait: portraitOf(key) };
  // Every character also ships a compressed full figure and a small portrait
  // crop (the production PNGs stay untouched for the classic look).
  let production = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  // The original cut-out left an enclosed cream pocket beside a raised hand: it is
  // removed from the shipped full figure only (the production PNG stays untouched).
  if (POCKET[key]) production = (await cv.call("dropPocket", production, POCKET[key])).png;
  const [pcx, pcy, psize] = entry.portrait;
  const portraitSrc = await cv.call("crop", production, { cx: pcx, cy: pcy, size: psize, out: 200 });
  if (key === "omar") Object.assign(entry, omar);
  else if (POC_OVERLAYS[key]) {
    entry.model = "overlay"; entry.image = await save(`${key}/full.webp`, production, { quality: 0.88 }); entry.overlays = {};
    entry.portraitImage = await save(`${key}/portrait.webp`, portraitSrc, { quality: 0.88 });
    for (const [field, map] of Object.entries(POC_OVERLAYS[key])) {
      entry.overlays[field] = {};
      for (const [value, file] of Object.entries(map)) entry.overlays[field][value] = await save(`${key}/${field.toLowerCase()}-${value}.webp`, poc(file));
    }
  } else if (ROSTER_COLOURS[key]) {
    entry.model = "overlay"; entry.image = await save(`${key}/full.webp`, production, { quality: 0.88 }); entry.overlays = {};
    entry.portraitImage = await save(`${key}/portrait.webp`, portraitSrc, { quality: 0.88 });
    for (const [field, seeds, within, opts] of ROSTER_COLOURS[key]) {
      entry.overlays[field] = {};
      for (const colour of colourways(field === "topColor" ? TOP_COLOURS : SCARF_COLOURS, native[field])) {
        const layer = (await cv.call("recolorLayer", production, { match: { dark: true, lMax: -1, chromaMax: 0 }, target: cloth(colour), contrast: 1, material: { ...opts, seeds, within, only: true, minIsland: 30 } })).png;
        entry.overlays[field][colour] = await save(`${key}/${field.toLowerCase()}-${colour}.webp`, layer, { quality: 0.85 });
      }
    }
  } else {
    entry.model = "image"; entry.image = await save(`${key}/full.webp`, production, { quality: 0.88 });
    entry.portraitImage = await save(`${key}/portrait.webp`, portraitSrc, { quality: 0.88 });
  }
  // Roster reward overlays (artwork request 3 intake, roster-accepted.mjs):
  // the reward edit's changed pixels over the untouched illustration. Order:
  // outfit, then coat and cape, then neck items (the renderer draws in order).
  if (ROSTER_REWARDS[key] || ROSTER_STYLES[key]) {
    if (entry.model !== "overlay") {
      entry.model = "overlay"; entry.overlays = {};
      entry.portraitImage ??= await save(`${key}/portrait.webp`, portraitSrc, { quality: 0.88 });
    }
    // Head-swap styles: the body without its head zone, and one head per style.
    if (ROSTER_STYLES[key]) entry.body = await save(`${key}/body.webp`, dataUrl(path.join(root, "art-intake/roster-171/overlays", key, "body.png")), { quality: 0.85 });
    const styled = (ROSTER_STYLES[key] || []).map(([f, v]) => [f, v]);
    // Hair colourways (roster-haircolours.mjs): own hair, then per style.
    const ownHair = SCARF_KEYS.includes(key) ? [] : hairColourways(native.hairColor).filter((c) => !(HAIR_COLOUR_HELD[`${key}/own`] || []).includes(c)).map((c) => ["hairColor", c, `haircolor-${c}.png`]);
    for (const field of ["top", "back", "hair", "hairColor", "headwear", "neck"]) for (const [f, value, file] of [...ROSTER_REWARDS[key] || [], ...(field === "hair" || field === "headwear" ? styled : []), ...(field === "hairColor" ? ownHair : [])]) {
      if (f !== field) continue;
      entry.overlays[field] ??= {};
      // Quality steps down only for an overlay over the 40 KB per-file budget.
      const src = dataUrl(path.join(root, "art-intake/roster-171/overlays", key, file || `${field}-${value}.png`));
      const rel = `${key}/${field.toLowerCase()}-${value}.webp`;
      for (const quality of [0.8, 0.7, 0.6]) {
        if (files.at(-1)?.rel === rel) files.pop();
        entry.overlays[field][value] = await save(rel, src, { quality });
        if (files.at(-1).bytes <= 40 * 1024) break;
      }
    }
    // Whole-body garments (roster-bodies.mjs): the garment layer replaces the
    // original body, and the character's own head is a layer of its own.
    // A combined-look cloak (back.cape cut from the cloak's own material) is worn over the outfit.
    if (REPLACED.includes(key) && (ROSTER_REWARDS_ONLY[key] || []).some(([f, v]) => f === "neck" && v === "elitepin") && entry.overlays.back?.cape) entry.capeOver = true;
    // The individual Champion coat is a replacement body (overlays/<key>/top-coat.png), drawn as back.cape.
    if (REPLACED.includes(key) && existsSync(path.join(root, "art-intake/roster-171/overlays", key, "top-coat.png")) && !entry.capeOver) {
      (entry.overlays.back ||= {}).cape = await save(`${key}/back-cape.webp`, dataUrl(path.join(root, "art-intake/roster-171/overlays", key, "top-coat.png")), { quality: 0.85 });
      entry.coatBody = true;
    }
    if (REPLACED.includes(key) && entry.overlays.top) {
      entry.replaceTop = true;
      entry.head = await save(`${key}/head.webp`, dataUrl(path.join(root, "art-intake/roster-171/overlays", key, "head.png")), { quality: 0.85 });
    }
    // Outfit colourways, drawn over their outfit.
    for (const top of ROSTER_OUTFITS[key] || []) {
      if (!OUTFIT_COLOURS.includes(`${key}/${top}`)) continue;
      const dir = path.join(root, "art-intake/roster-171/overlays", key);
      for (const f of readdirSync(dir).filter((n) => n.startsWith(`top-${top}.c`)).sort()) {
        const c = f.split(".")[1];
        // The character's own garment colour key always means the outfit's
        // drawn colour (a stored look keeps its meaning when the outfit changes).
        if (c === native.topColor) continue;
        entry.topColours ??= {}; entry.topColours[top] ??= {};
        entry.topColours[top][c] = await save(`${key}/top-${top}.${c}.webp`, dataUrl(path.join(dir, f)), { quality: 0.8 });
      }
    }
    for (const [f, style] of styled) {
      if (f !== "hair" || SCARF_KEYS.includes(key)) continue;
      for (const c of hairColourways(native.hairColor).filter((c) => !(HAIR_COLOUR_HELD[`${key}/${style}`] || []).includes(c))) {
        entry.styleColours ??= {}; entry.styleColours[style] ??= {};
        entry.styleColours[style][c] = await save(`${key}/hair-${style}.${c}.webp`, dataUrl(path.join(root, "art-intake/roster-171/overlays", key, `hair-${style}.${c}.png`)), { quality: 0.8 });
      }
    }
  }
  // Roster fits (roster-fit.mjs): crown items transferred from Omar to other
  // characters. The same catalogue item, drawn again; ownership is per item.
  const crowns = { eliteband: "elite-cap", laurel: "laurel-crop" };
  for (const [item, acc] of Object.entries(crowns)) {
    if (key === "omar" || !ROSTER_FITS[acc].includes(key)) continue;
    entry.extras ??= { headwear: {} };
    entry.extras.headwear[item] = await save(`${key}/headwear-${item}.webp`, dataUrl(path.join(ROSTER_DIR, key, `${acc}.png`)));
  }
  bases[key] = entry;
}

// --- Scenes (backdrop items with a painted scene) and reward portrait frames ---
const scenes = {
  campus: await save("scenes/campus.webp", dataUrl(path.join(handoff, "backgrounds/campus-plaza.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
  night: await save("scenes/night.webp", dataUrl(path.join(handoff, "backgrounds/observatory-terrace.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
  hall: await save("scenes/hall.webp", dataUrl(path.join(handoff, "backgrounds/trophy-courtyard.png")), { width: 800, height: 450, cover: true, quality: 0.7 }),
};
// Neutral illustrated fallback (owner decision 2026-11-29: no code-built
// figure is ever shown). The trophy from the existing trophy-courtyard
// painting: no person, so it never implies anyone's identity.
const trophy = dataUrl(path.join(handoff, "backgrounds/trophy-courtyard.png"));
const neutral = {
  portrait: await save("neutral/portrait.webp", await cv.call("crop", trophy, { cx: 1215, cy: 360, size: 520, out: 240 }), { quality: 0.78 }),
  full: await save("neutral/full.webp", await cv.call("crop", trophy, { cx: 1235, cy: 450, size: 680, out: 418 }), { quality: 0.82 }),
};
const frames = {};
for (const name of ["elite", "podium", "champion"]) frames[name] = await save(`frames/${name}.webp`, dataUrl(path.join(handoff, "frames", `${name}.png`)), { width: 320, height: 320, quality: 0.9 });
await cv.close();

const manifest = { version: 2, canvas: 418, generated: "scripts/art-intake/build-illustrated.mjs", labels, bases, scenes, frames, neutral };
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
