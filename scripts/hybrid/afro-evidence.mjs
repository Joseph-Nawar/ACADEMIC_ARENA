#!/usr/bin/env node
// Afro reproduction: for every look that wears an Afro, apply each independent single change (attempted directly, as a saved or
// randomised config would carry it) and print what the resolver draws. Run it against an older checkout to reproduce the glitch:
//   node scripts/hybrid/afro-evidence.mjs [rootDir]
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = path.resolve(process.argv[2] || path.join(import.meta.dirname, "../.."));
const load = (f) => import(pathToFileURL(path.join(root, "assets/avatar-v2", f)).href);
await load("catalog.js"); await load("render.js"); for (const f of ["illustrated-manifest.js", "hybrid-manifest.js", "hybrid.js", "illustrated.js"]) await load(f);
const g = globalThis; const C = g.AcademicArenaAvatarCatalog || g.AcademicArenaCatalog; const H = g.AcademicArenaHybrid; const M = g.AcademicArenaHybridManifest;
const base = (character, patch = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...patch });
const rows = [];
for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
  const start = base(ch, H.patch(ch, look.id)); if ((start.hair) !== "afro") continue;
  for (const [field, value] of [["top", "blazer"], ["top", "cardigan"], ["top", "varsity"], ["back", "cape"], ["glasses", "round"], ["earrings", "hoops"], ["neck", "medal"], ["neck", "elitepin"], ["headwear", "beanie"]]) {
    if (start[field] === value || !C.fields[field]?.values.includes(value)) continue;
    const offered = H.fit(ch, field, value, start); const next = { ...start, [field]: value };
    const r = H.resolve(next); const drawnHair = r ? ({ ...def.native, ...r.look.set, ...(H.patch(ch, r.look.id) || {}) }).hair : "?";
    rows.push({ character: ch, from: look.id, change: `${field}=${value}`, offered, resolvedLook: r?.look.id, exact: r?.exact, hairDrawn: drawnHair, outfitDrawn: r ? ({ ...def.native, ...r.look.set, ...(H.patch(ch, r.look.id) || {}) }).top : "?", keepsAfro: drawnHair === "afro" });
  }
}
console.log(JSON.stringify(rows, null, 1));
