#!/usr/bin/env node
// Per-character coverage matrix of what the complete-look manifest actually offers (written to docs/design/evidence).
//   node scripts/hybrid/coverage.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
const root = path.resolve(import.meta.dirname, "../..");
const ev = (f, key) => { const g = {}; vm.runInNewContext(readFileSync(path.join(root, f), "utf8"), { globalThis: g, window: g }); return g[key]; };
const M = ev("assets/avatar-v2/hybrid-manifest.js", "AcademicArenaHybridManifest");
const cat = ev("assets/avatar-v2/catalog.js", "AcademicArenaAvatarCatalog");
const nativeCrops = JSON.parse(readFileSync(path.join(import.meta.dirname, "native-crops.json"), "utf8"));
const rows = []; const sig = (def, l) => ({ ...def.native, ...l.set });
const catHair = cat.fields.hair.values.length, catTop = cat.fields.top.values.length;
for (const [id, def] of Object.entries(M.characters)) {
  const hairs = new Set([def.native.hair]), tops = new Set([def.native.top]);
  let hairOnly = 0, outfitOnly = 0, recol = 0, colourN = 0; const rewards = { elite: null, podium: null, champion: null };
  let scarves = 0;
  for (const l of def.looks) {
    if (l.set.hair && l.set.hair !== def.native.hair) hairs.add(l.set.hair);
    if (l.set.top && l.set.top !== def.native.top) tops.add(l.set.top);
    const dh = l.set.hair && l.set.hair !== def.native.hair, dt = l.set.top && l.set.top !== def.native.top;
    if (dh && !dt && !l.reward) hairOnly += 1; if (dt && !dh && !l.reward && !l.ignore?.includes("top")) outfitOnly += 1;
    if (l.colours) { recol += 1; colourN += Object.keys(l.colours).length + 1; }
    if (l.set.headwear && l.set.headwear !== (def.native.headwear || "none") && l.set.headwear !== "laurel") scarves += 1;
    if (l.reward === "top.varsity") rewards.elite = `look:${l.id}`;
    if (l.reward === "neck.medal") rewards.podium = `look:${l.id}`;
    if (l.reward === "back.cape") rewards.champion = `look:${l.id}`;
  }
  if (!rewards.elite && def.additive?.neck?.elitepin) rewards.elite = "additive Elite pin";
  const medal = def.additive?.neck?.medal ? "additive medal" : null;
  if (!rewards.podium && medal) rewards.podium = medal;
  const acc = Object.keys(def.additive?.neck || {});
  const accLooks = def.looks.filter((l) => l.set.glasses || (l.set.neck && !l.reward) || l.set.earrings).length;
  const hi = nativeCrops[id]?.residual < 20;
  rows.push({ character: id, looks: def.looks.length, hairstyles: hairs.size, outfits: tops.size, independentHair: hairOnly > 0 && hairs.size > 1 ? hairOnly : 0, independentOutfit: outfitOnly, scarfStyles: scarves,
    colourLooks: recol, colourPictures: colourN, additiveNeck: acc.join("+") || "-", accessoryLooks: accLooks, elite: rewards.elite || "scene+badge only", podium: rewards.podium || "scene+badge only", champion: rewards.champion || "MISSING", nativeResolution: hi ? "high" : (id === "omar" ? "modular" : "418 px") });
}
mkdirSync(path.join(root, "docs/design/evidence/hybrid-roster-2026-12-05"), { recursive: true });
writeFileSync(path.join(root, "docs/design/evidence/hybrid-roster-2026-12-05/coverage.json"), JSON.stringify({ catalogueHairstyles: catHair, catalogueOutfits: catTop, rows }, null, 1));
console.table(rows.map((r) => ({ ...r, additiveNeck: r.additiveNeck.slice(0, 18) })));
