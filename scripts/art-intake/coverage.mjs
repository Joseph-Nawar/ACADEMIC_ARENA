#!/usr/bin/env node
// Per-character coverage against the owner's planning targets (2026-11-29),
// computed from the shipped manifest through the renderer's own fit().
//   node scripts/art-intake/coverage.mjs   → Markdown on stdout
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/illustrated.js");
const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const SCARF = ["wrap", "sport", "draped", "khimar", "turban"];
const T = { styles: 4, styleColours: 6, outfits: 4, outfitColours: 6, accessories: 4 };
const rows = [];
for (const key of C.bases) {
  const own = { ...C.normalizeForRender(C.DEFAULT_CONFIG), ...I.nativeLook(key), character: key };
  const ok = (field) => C.fields[field].values.filter((v) => v !== "none" && I.available(key, field, v, own));
  const scarf = SCARF.includes(own.headwear);
  const styles = scarf ? ok("headwear").filter((v) => SCARF.includes(v)).length : ok("hair").length;
  const styleColours = scarf ? Math.max(1, ok("headwearColor").length) : ok("hairColor").length;
  const outfits = ok("top").filter((v) => !["varsity", "podiumjacket"].includes(v)).length;
  // Outfit colours: the best-covered outfit (own garment, or an outfit
  // overlay with colourways; its own drawn colour counts as one).
  const tops = C.fields.top.values.filter((t) => I.available(key, "top", t, own));
  const outfitColours = Math.max(1, ok("topColor").length, ...tops.filter((t) => t !== own.top).map((t) => { const n = C.fields.topColor.values.filter((c) => c !== own.topColor && I.available(key, "topColor", c, { ...own, top: t })).length; return n ? n + 1 : 1; }));
  const accessories = [...ok("glasses"), ...ok("earrings"), ...ok("neck").filter((v) => !["medal", "elitepin"].includes(v)), ...ok("headwear").filter((v) => ["beanie", "cap", "bucket"].includes(v))].length;
  const has = (pairs) => pairs.some(([f, v]) => I.available(key, f, v, own) || I.fit(key, f, v, own) === "hairstyle");
  const elite = has([["headwear", "eliteband"], ["neck", "elitepin"], ["top", "varsity"]]);
  const podium = has([["neck", "medal"], ["top", "podiumjacket"]]);
  const champion = has([["headwear", "laurel"], ["back", "cape"]]);
  rows.push({ key, scarf, styles, styleColours, outfits, outfitColours, accessories, elite, podium, champion });
}
const mark = (v, t) => (v >= t ? `${v} ✓` : `${v} (need ${t})`);
const yes = (b) => (b ? "✓" : "—");
console.log(`| Character | ${"Hair or scarf styles"} | Hair/scarf colours | Outfits | Outfit colours | Accessories | Elite | Podium | Champion |\n|---|---|---|---|---|---|---|---|---|`);
for (const r of rows) console.log(`| ${r.key}${r.scarf ? " (headscarf)" : ""} | ${mark(r.styles, T.styles)} | ${mark(r.styleColours, T.styleColours)} | ${mark(r.outfits, T.outfits)} | ${mark(r.outfitColours, T.outfitColours)} | ${mark(r.accessories, T.accessories)} | ${yes(r.elite)} | ${yes(r.podium)} | ${yes(r.champion)} |`);
const met = (r) => r.styles >= T.styles && r.styleColours >= T.styleColours && r.outfits >= T.outfits && r.outfitColours >= T.outfitColours && r.accessories >= T.accessories && r.elite && r.podium && r.champion;
console.log(`\nCharacters meeting every target: ${rows.filter(met).map((r) => r.key).join(", ") || "none"}.`);
