#!/usr/bin/env node
// Resolver audit: starting from every complete look of every hybrid character, apply every OFFERED single change (the way the
// studio's setField does) and report where the picture drawn does not depict what the draft says.
//   mismatch = the draft asks for X but the resolved picture depicts Y (the student sees Y while the label says X).
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";
const g = globalThis;
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/hybrid-manifest.js");
await import("../../assets/avatar-v2/hybrid.js");
await import("../../assets/avatar-v2/illustrated.js");
const C = g.AcademicArenaAvatarCatalog || g.AcademicArenaCatalog; const H = g.AcademicArenaHybrid; const M = g.AcademicArenaHybridManifest;
const base = (character, patch = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...patch });
const CHECK = ["hair", "top", "topColor", "headwear", "back", "neck", "glasses", "earrings"];
const rows = []; let tried = 0;
for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
  if (look.reward) continue;
  const start = base(ch, H.patch(ch, look.id));
  for (const field of Object.keys(C.fields)) {
    if (["character", "details", "backdrop", "sticker", "frame", "badge"].includes(field) || C.fields[field].kind === "set") continue;
    for (const value of C.fields[field].values) {
      if (start[field] === value) continue;
      const fit = H.fit(ch, field, value, start);
      if (fit !== "fits") continue; // not offered as an enabled option
      const next = { ...start, [field]: value }; const extra = H.adjust(ch, field, value, start); if (extra) Object.assign(next, extra);
      tried += 1;
      const r = H.resolve(next);
      const drawn = r ? { ...M.characters[ch].native, ...r.look.set } : {};
      const bad = [];
      if (!r || !r.exact) bad.push("inexact:" + (r?.look.id));
      for (const f of CHECK) { if (f === field && r?.exact) continue; const want = next[f] ?? (f in M.characters[ch].native ? M.characters[ch].native[f] : undefined); const have = H.drawn ? H.drawn(ch, f, r) : undefined; if (r && r.exact === false && next[f] !== undefined && drawn[f] !== undefined && drawn[f] !== next[f]) bad.push(`${f}: draft ${next[f]} but picture ${drawn[f]}`); }
      if (bad.length) rows.push({ ch, from: look.id, change: `${field}=${value}`, resolved: r?.look.id, bad: bad.join("; ") });
    }
  }
}
console.log(`tried ${tried} offered single changes; ${rows.length} produce a picture that differs from the draft`);
const byChar = {}; for (const r of rows) (byChar[r.ch] ||= []).push(r);
for (const [ch, list] of Object.entries(byChar)) { console.log(`== ${ch}: ${list.length}`); for (const r of list.slice(0, 6)) console.log("  ", r.from, "+", r.change, "->", r.resolved, "|", r.bad); }
