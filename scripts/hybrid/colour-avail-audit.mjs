#!/usr/bin/env node
// Colour availability audit: for every complete look, every garment/headscarf/hair colour the studio would OFFER (fit === "fits")
// must be the look's own colour or a prepared patch of that very look, and must resolve exactly to that look with the
// requested colour drawn (never to another look).
import "../../assets/avatar-v2/catalog.js"; import "../../assets/avatar-v2/render.js";
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/hybrid-manifest.js"); await import("../../assets/avatar-v2/hybrid.js"); await import("../../assets/avatar-v2/illustrated.js");
const g = globalThis; const C = g.AcademicArenaAvatarCatalog; const H = g.AcademicArenaHybrid; const M = g.AcademicArenaHybridManifest;
const base = (character, patch = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...patch });
const problems = []; let offered = 0, looksWith = 0;
for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
  const start = base(ch, H.patch(ch, look.id));
  for (const field of ["topColor", "headwearColor", "hairColor"]) {
    const values = C.fields[field].values.filter((v) => H.fit(ch, field, v, start) === "fits");
    const own = field === "topColor" ? start.topColor : (look.materials?.[field]?.base ?? start[field]);
    const prepared = new Set([own, ...Object.keys(look.materials?.[field]?.patches || {})]);
    if (values.length > 1) looksWith += 1;
    for (const v of values) {
      offered += 1;
      const trial = { ...start, [field]: v }; const r = H.resolve(trial);
      if (!prepared.has(v)) problems.push({ ch, look: look.id, field, v, why: "offered but not the look's own colour or a prepared patch", resolved: r?.look.id });
      else if (!r?.exact || r.look.id !== look.id) problems.push({ ch, look: look.id, field, v, why: `resolves to ${r?.look.id} exact=${r?.exact}` });
      else if (v !== own && !r.extra.patches.some(([f, c]) => f === field && c === v)) problems.push({ ch, look: look.id, field, v, why: "no patch drawn" });
    }
  }
}
console.log(`offered ${offered} colour swatches over ${looksWith} looks with a choice; problems ${problems.length}`);
for (const p of problems.slice(0, 40)) console.log(p);
