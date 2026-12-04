#!/usr/bin/env node
// Visual-quality contact sheets rendered by the shipped renderer (the same
// SVG the studio and the board draw), from the working tree. Offline only.
//   node scripts/art-intake/sheets.mjs <out-dir> [sheet ...]
// Sheets: hair-outfit, hair-headwear, hair-colours, top-colours, extras,
// rewards, roster-rewards, scenes, legacy. Writes <sheet>.jpg per sheet.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/illustrated.js");
import { serve } from "../art-prep/serve.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const M = globalThis.AcademicArenaIllustratedManifest;
const outDir = path.resolve(process.argv[2] || "test-results/sheets");
mkdirSync(outDir, { recursive: true });
const wanted = process.argv.slice(3);
const omar = M.bases.omar;
const look = (changes) => ({ ...C.DEFAULT_CONFIG, details: [], ...I.nativeLook(changes.character || "omar"), character: "omar", backdrop: "paper", sticker: "none", ...changes });
const HAIRS = Object.keys(omar.hair);
const TOPS = Object.keys(omar.top);
const label = (field, value) => C.fields[field]?.labels?.[value] || value;

const sheets = {
  "hair-outfit": () => ({ cols: TOPS.length + 1, size: 150, cells: HAIRS.flatMap((hair) => [...TOPS, "cape"].map((top) => ({ text: `${hair} · ${top}`, config: top === "cape" ? look({ hair, back: "cape" }) : look({ hair, top, topColor: Object.keys(omar.top[top])[0] }) }))) }),
  "hair-headwear": () => {
    const hats = Object.keys(omar.headwear);
    const cells = [];
    for (const hair of HAIRS) for (const hat of ["none", ...hats]) {
      const fits = hat === "none" || I.fit("omar", "headwear", hat, look({ hair })) === "fits";
      cells.push(fits ? { text: `${hair} · ${hat}`, config: look({ hair, headwear: hat }), context: "head" } : { text: `${hair} · ${hat}: not offered` });
    }
    return { cols: hats.length + 1, size: 190, cells };
  },
  "hair-colours": () => ({ cols: 8, size: 130, cells: HAIRS.flatMap((hair) => Object.keys(omar.hair[hair]).map((hairColor) => ({ text: `${hair} ${hairColor}`, config: look({ hair, hairColor }), context: "head" }))) }),
  "top-colours": () => {
    const cells = [];
    for (const top of TOPS) for (const topColor of Object.keys(omar.top[top])) {
      cells.push({ text: `${top} ${topColor} full`, config: look({ top, topColor }), context: "torso" });
      cells.push({ text: `${top} ${topColor} 56px`, config: look({ top, topColor }), context: "portrait", px: 56 });
    }
    return { cols: 8, size: 170, cells };
  },
  extras: () => {
    const combos = [
      { hair: "locs", top: "tee", topColor: "c13", glasses: "round", neck: "headphones" },
      { hair: "braids", top: "cardigan", topColor: "c09", glasses: "cateye", earrings: "studs" },
      { hair: "wavylong", top: "puffer", topColor: "c05", neck: "medal", glasses: "half" },
      { hair: "afro", top: "hoodie", topColor: "c13", glasses: "square", neck: "headphones" },
      { hair: "fade", top: "track", topColor: "c01", glasses: "shades", earrings: "studs" },
      { hair: "bun", top: "denim", topColor: "c16", neck: "medal" },
      { hair: "buzz", top: "college", topColor: "c06", headwear: "cap", glasses: "round" },
      { hair: "crop", top: "tee", topColor: "c06", headwear: "beanie", neck: "headphones" },
      { hair: "sidepart", top: "puffer", topColor: "c15", headwear: "eliteband", glasses: "square", earrings: "studs" },
      { hair: "cornrows", back: "cape", headwear: "laurel", neck: "medal" },
      { hair: "locs", top: "varsity", headwear: "eliteband", glasses: "cateye" },
      { hair: "wavylong", top: "podiumjacket", neck: "medal", headwear: "laurel" },
    ];
    return { cols: 6, size: 230, cells: combos.map((c) => ({ text: Object.values(c).join(" · "), config: look(c) })) };
  },
  rewards: () => ({ cols: 3, size: 300, cells: [
    { text: "Elite: varsity + Elite cap", config: look({ top: "varsity", headwear: "eliteband", backdrop: "spotlight", sticker: "elite" }) },
    { text: "Podium: jacket + medal", config: look({ top: "podiumjacket", neck: "medal", backdrop: "podium", sticker: "podium" }) },
    { text: "Champion: coat & cape + laurel", config: look({ back: "cape", headwear: "laurel", backdrop: "hall", sticker: "trophy" }) },
  ] }),
  "roster-rewards": () => {
    const cells = [];
    for (const character of C.bases) {
      const base = { ...look({}), ...I.nativeLook(character), character };
      // Every wearable reward of the tier that is drawn for this character.
      const TIERS = [["Elite", "elite", "spotlight", [["headwear", "eliteband"], ["top", "varsity"], ["neck", "elitepin"]]], ["Podium", "podium", "podium", [["neck", "medal"], ["top", "podiumjacket"]]], ["Champion", "trophy", "hall", [["headwear", "laurel"], ["back", "cape"]]]];
      for (const [tier, sticker, backdrop, items] of TIERS) {
        const config = { ...base, sticker, backdrop };
        const worn = [];
        for (const [field, value] of items) if (I.fit(character, field, value, config) === "fits") { config[field] = value; worn.push(value); }
        cells.push({ text: `${character} ${tier}${worn.length ? ` + ${worn.join(" + ")}` : ""}`, config });
        cells.push({ text: `${character} ${tier} portrait`, config, context: "portrait", px: 90 });
      }
    }
    return { cols: 6, size: 170, cells };
  },
  // Close inspection: PICK="top:colour,top:colour" at 2× (torso).
  zoom: () => ({ cols: 4, size: 420, cells: (process.env.PICK || "college:c11").split(",").map((pair) => { const [top, topColor] = pair.split(":"); return { text: `${top} ${topColor}`, config: look({ top, topColor }), context: "torso" }; }) }),
  zoomhead: () => ({ cols: 3, size: 400, cells: (process.env.PICK || "curltop:none").split(",").map((pair) => { const [hair, headwear, hairColor = "h01"] = pair.split(":"); return { text: pair, config: look({ hair, headwear, hairColor }), context: "head" }; }) }),
  // Every roster colourway (garment and headscarf overlays), drawn by the
  // renderer over each character's own look.
  "roster-colours": () => {
    const cells = [];
    for (const [character, entry] of Object.entries(M.bases)) {
      if (character === "omar" || !entry.overlays) continue;
      for (const [field, map] of Object.entries(entry.overlays)) {
        const own = { ...look({}), ...I.nativeLook(character), character };
        cells.push({ text: `${character} ${field} own`, config: own });
        for (const value of Object.keys(map)) cells.push({ text: `${character} ${value}`, config: { ...own, [field]: value } });
      }
    }
    return { cols: 7, size: 170, cells };
  },
  // Roster head-swap styles: each style with the character's own outfit and
  // with up to two other outfits (independence of style and outfit).
  "roster-styles": () => {
    const cells = [];
    for (const [character, entry] of Object.entries(M.bases)) {
      if (character === "omar" || !entry.overlays) continue;
      const own = { ...look({}), ...I.nativeLook(character), character };
      const tops = Object.keys(entry.overlays.top || {}).filter((t) => t !== "varsity" && t !== "podiumjacket").slice(0, 2);
      for (const field of ["hair", "headwear"]) for (const value of Object.keys(entry.overlays[field] || {}))
        for (const top of [own.top, ...tops]) cells.push({ text: `${character} ${value}${top !== own.top ? ` + ${top}` : ""}`, config: { ...own, [field]: value, top } });
    }
    return { cols: 9, size: 130, cells };
  },
  // Head and shoulders of every roster style with the character's own outfit.
  // Every hairstyle (or scarf style) x colour of the picked roster characters: PICK="tobi,kofi,zahra".
  "roster-hair-check": () => {
    const cells = [];
    for (const character of (process.env.PICK || "tobi,kofi,zahra").split(",")) {
      const own = { ...look({}), ...I.nativeLook(character), character, backdrop: "paper" };
      const styles = [["hair", own.hair], ...["hair", "headwear"].flatMap((f) => Object.keys(M.bases[character].overlays?.[f] || {}).map((v) => [f, v]))];
      for (const [f, v] of styles) for (const c of ["", ...C.fields.hairColor.values]) {
        const cfg = { ...own, [f]: v, ...(c ? { hairColor: c } : {}) };
        if (c && I.available(character, "hairColor", c, cfg) !== true) continue;
        cells.push({ text: `${character} ${v} ${c || "own"}`, config: cfg, context: "face" });
      }
    }
    return { cols: 8, size: 150, cells };
  },
  // Close view: PICK="tobi:hair:afro:h07,zahra:hair:bun:h06".
  zoomhair: () => ({ cols: 3, size: 420, cells: (process.env.PICK || "tobi:hair:afro:h07").split(",").map((t) => { const [character, f, v, hairColor] = t.split(":"); return { text: t, config: { ...look({}), ...I.nativeLook(character), character, backdrop: "paper", [f]: v, hairColor }, context: "face" }; }) }),
  // Elite pin on every supported outfit: PICK="mira,leo".
  "pin-check": () => {
    const cells = [];
    for (const character of (process.env.PICK || "mira,leo").split(",")) {
      const own = { ...look({}), ...I.nativeLook(character), character, backdrop: "paper" };
      for (const top of [own.top, ...Object.keys(M.bases[character].overlays?.top || {}).filter((t) => t !== "varsity")]) {
        const cfg = { ...own, top, neck: "elitepin" };
        if (I.fit(character, "neck", "elitepin", cfg) !== "fits") { cells.push({ text: `${character} ${top}: not offered` }); continue; }
        cells.push({ text: `${character} ${top}`, config: cfg });
      }
    }
    return { cols: 4, size: 330, cells };
  },
  // Full audit of one character through the renderer: PICK="mira". Own look,
  // each hairstyle, each outfit, every hairstyle x outfit pair, each accessory
  // (on two outfits), each reward, and a few multi-category combinations.
  audit: () => {
    const cells = [];
    const character = (process.env.PICK || "mira").split(",")[0];
    const own = { ...look({}), ...I.nativeLook(character), character, backdrop: "paper", sticker: "none" };
    const ok = (field, cfg = own) => C.fields[field].values.filter((v) => v !== "none" && I.fit(character, field, v, cfg) === "fits");
    const add = (text, cfg) => cells.push({ text: `${character} ${text}`, config: cfg });
    add("own", own);
    const hairField = ok("headwear").some((v) => ["wrap", "sport", "draped", "khimar", "turban"].includes(v)) || ["wrap", "sport", "draped", "khimar", "turban"].includes(own.headwear) ? "headwear" : "hair";
    const styles = hairField === "hair" ? ok("hair").filter((v) => v !== own.hair) : ok("headwear").filter((v) => ["wrap", "sport", "draped", "khimar", "turban"].includes(v) && v !== own.headwear);
    const tops = ok("top").filter((v) => v !== own.top && !["varsity", "podiumjacket"].includes(v));
    for (const v of styles) add(`${hairField}.${v}`, { ...own, [hairField]: v });
    for (const t of tops) add(`top.${t}`, { ...own, top: t });
    for (const v of styles) for (const t of tops) add(`${v} + ${t}`, { ...own, [hairField]: v, top: t });
    const cfgs = [own, { ...own, top: tops[0] || own.top }];
    for (const field of ["neck", "glasses", "earrings"]) for (const v of ok(field)) for (const cfg of cfgs) if (v !== own[field]) add(`${field}.${v} on ${cfg.top}`, { ...cfg, [field]: v });
    for (const [field, v] of [["top", "varsity"], ["top", "podiumjacket"], ["back", "cape"], ["neck", "medal"], ["neck", "elitepin"], ["headwear", "laurel"], ["headwear", "eliteband"]]) for (const cfg of [own, { ...own, top: tops[0] || own.top }]) if (I.fit(character, field, v, cfg) === "fits" && !(cfg !== own && field === "top")) add(`${field}.${v}${cfg !== own ? " on " + cfg.top : ""}`, { ...cfg, [field]: v });
    if (styles[0] && tops[0]) { const n = ok("neck").find((v) => v !== own.neck); add("combo", { ...own, [hairField]: styles[0], top: tops[0], ...(n ? { neck: n } : {}), hairColor: ok("hairColor", { ...own, [hairField]: styles[0] }).at(-1) || own.hairColor }); }
    return { cols: 6, size: 330, cells };
  },
  "roster-styles-heads": () => {
    const cells = [];
    for (const [character, entry] of Object.entries(M.bases)) {
      if (character === "omar" || !entry.overlays) continue;
      const own = { ...look({}), ...I.nativeLook(character), character, backdrop: "paper" };
      cells.push({ text: `${character} own`, config: own, context: "face" });
      for (const field of ["hair", "headwear"]) for (const value of Object.keys(entry.overlays[field] || {})) cells.push({ text: `${character} ${value}`, config: { ...own, [field]: value }, context: "face" });
    }
    return { cols: 10, size: 150, cells };
  },
  // Looks saved with the code-built figure (character "none") still render.
  legacy: () => {
    const base = { ...C.normalizeForRender(C.DEFAULT_CONFIG), details: [] };
    const looks = [base, { ...base, hair: "afro", headwear: "wrap", skin: "s10" }, { ...base, hair: "braids", top: "hoodie", topColor: "c11", glasses: "round" },
      { ...base, hair: "bun", skin: "s03", top: "track", topColor: "c06", mobility: "wheelchair" }, { ...base, headwear: "khimar", headwearColor: "c13", skin: "s07", back: "cape" }];
    return { cols: 5, size: 220, cells: looks.flatMap((config, i) => [{ text: `legacy ${i + 1} full`, config, context: "full" }, { text: `legacy ${i + 1} portrait`, config, context: "portrait" }]) };
  },
  zoomroster: () => ({ cols: 4, size: 380, cells: (process.env.PICK || "kofi:topColor:c06").split(",").map((t) => { const [character, field, value] = t.split(":"); return { text: t, config: { ...look({}), ...I.nativeLook(character), character, [field]: value } }; }) }),
  scenes: () => {
    const cells = [];
    // Full (studio stage), Portrait, and On the Board (podium figure without a
    // scene, plus the rank thumbnail with it).
    for (const backdrop of C.fields.backdrop.values) {
      const config = look({ backdrop, hair: "locs", top: "tee", topColor: "c13", headwear: "laurel", sticker: "trophy" });
      cells.push({ text: `${backdrop} full`, config, context: "full" });
      cells.push({ text: `${backdrop} portrait`, config, context: "portrait" });
      cells.push({ text: `${backdrop} board podium`, config, context: "full", backdrop: false });
      cells.push({ text: `${backdrop} board rank 56px`, config, context: "portrait", px: 56 });
    }
    return { cols: 8, size: 170, cells };
  },
};

const s = await serve(root);
const browser = await chromium.launch();
for (const name of wanted.length ? wanted : Object.keys(sheets)) {
  const { cols, size, cells } = sheets[name]();
  const html = cells.map((c) => {
    if (!c.config) return `<figure class="off" style="width:${size}px"><div style="height:${size}px"></div><figcaption>${c.text}</figcaption></figure>`;
    const svg = globalThis.AcademicArenaAvatarRenderer.render(c.config, { context: c.context || "full", decorative: true, ...(c.backdrop === false ? { backdrop: false } : {}) });
    const px = c.px || size;
    return `<figure style="width:${size}px"><div class="art" style="height:${size}px"><div style="width:${px}px;height:${px}px">${svg}</div></div><figcaption>${c.text}</figcaption></figure>`;
  }).join("");
  const page = await browser.newPage({ viewport: { width: cols * (size + 8) + 16, height: 600 } });
  await page.goto(`${s.url}/index.html`, { waitUntil: "domcontentloaded" });
  await page.setContent(`<base href="${s.url}/"><style>body{margin:8px;background:#efe9dd;font:11px system-ui;display:grid;grid-template-columns:repeat(${cols},${size}px);gap:8px}figure{margin:0;background:#fff}.art{display:flex;align-items:center;justify-content:center}.art svg{width:100%;height:100%;display:block}figcaption{padding:2px 4px;white-space:nowrap;overflow:hidden}.off{opacity:.5;background:repeating-linear-gradient(45deg,#eee 0 6px,#ddd 6px 12px)}</style>${html}`, { waitUntil: "load" });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => Promise.all([...document.querySelectorAll("svg image")].map((img) => new Promise((resolve) => { const p = new Image(); p.onload = p.onerror = resolve; p.src = img.getAttribute("href"); }))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, `${name}.jpg`), fullPage: true, type: "jpeg", quality: 82 });
  await page.close();
  console.log(`${name}: ${cells.length} cells`);
}
await browser.close();
await s.close?.();
writeFileSync(path.join(outDir, "README.txt"), "Rendered by scripts/art-intake/sheets.mjs from the shipped renderer and manifest.\n");
