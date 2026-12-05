#!/usr/bin/env node
// Generates the declarative looks for the roster-intake characters from the intake inventory and each
// character's native fields; merges them into looks.json (characters already authored by hand are kept).
//   node scripts/hybrid/gen-looks.mjs [--force]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
const root = path.resolve(import.meta.dirname, "../..");
const specPath = path.join(import.meta.dirname, "looks.json");
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const ctx = { globalThis: {} }; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/illustrated-manifest.js"), "utf8"), ctx);
const bases = ctx.globalThis.AcademicArenaIllustratedManifest.bases;
const cat = {}; vm.runInNewContext(readFileSync(path.join(root, "assets/avatar-v2/catalog.js"), "utf8"), { globalThis: cat, window: undefined });
const items = cat.AcademicArenaAvatarCatalog.items;
const label = (slot, value) => items[`${slot}.${value}`]?.label || value;
const csv = readFileSync("/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/art-intake/roster-171/inventory.csv", "utf8").trim().split("\n").slice(1).map((line) => { const c = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { c.push(cur); cur = ""; } else cur += ch; } c.push(cur); return { character: c[0], batch: c[1], category: c[2], archive: c[4], intended: c[12] }; });
const FORCE = process.argv.includes("--force");
const MEDAL_SAFE = new Set(); // characters whose donor medal sits cleanly on the garment are decided after visual review (see looks.json _notes)
const HAND = new Set(["ines", "jude", "leo", "mariam", "mira", "tariq"]); // authored and reviewed by hand
const done = HAND;
const chars = [...new Set(csv.map((r) => r.character))].filter((c) => c !== "omar");
for (const ch of chars) {
  if (done.has(ch) && !FORCE) continue;
  const base = bases[ch]; if (!base) throw new Error(`no base for ${ch}`);
  const nat = base.native;
  const nativeLabel = () => [nat.hair && nat.hair !== "bald" ? label("hair", nat.hair) : nat.headwear ? label("headwear", nat.headwear) : null, nat.top ? label("top", nat.top) : null].filter(Boolean).join(" · ");
  const looks = [{ id: "native", label: nativeLabel(), set: {}, image: "native" }];
  const stem = (r) => path.basename(r.archive, ".png").replace(/__v01$/, "");
  const sameAsNative = (set) => Object.entries(set).every(([k, v]) => nat[k] === v);
  for (const r of csv.filter((x) => x.character === ch)) {
    const src = path.basename(r.archive, ".png"); const part = src.split("__")[1]; let look = null;
    if (r.batch === "individual") {
      if (part === "blazer" || part === "cardigan") look = { id: part, label: `${label("top", part)} · original hair`, set: { top: part } };
      else if (part === "sage-hoodie") look = { id: "hoodie", label: "Sage hoodie", set: nat.top === "hoodie" ? { topColor: "c09" } : { top: "hoodie", topColor: "c09" } };
      else if (part === "elite-varsity") look = { id: "reward-varsity", label: "Elite varsity jacket", set: { top: "varsity" }, reward: "top.varsity" };
      else if (part === "champion-coat") look = { id: "reward-coat", label: "Champion coat & cape", set: { back: "cape" }, ignore: ["top", "topColor"], reward: "back.cape" };
      else if (part === "podium-medal") look = { id: "reward-medal", label: "Podium medal", set: { neck: "medal" }, reward: "neck.medal" };
      else if (part.startsWith("hair-")) { const v = part.slice(5); look = { id: part, label: `${label("hair", v)} · original outfit`, set: { hair: v } }; }
      else if (part.startsWith("headscarf-")) { const v = part.slice(10); look = { id: part, label: `${label("headwear", v)} · original outfit`, set: { headwear: v } }; }
    } else if (part === "accessories") {
      const set = {}; const names = [];
      for (const tok of r.intended.split(";")) { const [slot, v] = tok.split("."); set[slot] = v; names.push(label(slot, v)); }
      look = { id: "accessories", label: names.join(", ").replace(/, ([^,]*)$/, " and $1"), set };
    } else if (part === "rewards") {
      const toks = r.intended.split(";").map((t) => t.split(".")); const laurel = toks.some(([s, v]) => s === "headwear" && v === "laurel");
      look = { id: "reward-coat", label: laurel ? "Champion laurel, coat and medal" : "Champion coat, medal and pin", set: { back: "cape", neck: "medal", ...(laurel ? { headwear: "laurel" } : {}) }, ignore: ["top", "topColor"], reward: "back.cape" };
    } else { // combined hair+top
      const m = /^hair-(.+)--top-(.+)$/.exec(part); const [, hair, top] = m;
      look = { id: `${hair}-${top}`, label: `${label("hair", hair)} · ${label("top", top)}`, set: { hair, top } };
    }
    if (!look) throw new Error(`unmapped source ${src}`);
    if (look.reward == null && sameAsNative(look.set)) { console.log(`${ch}: ${look.id} equals the native look, skipped`); continue; }
    look.src = src;
    looks.push(look);
  }
  // Donor layers already shipped for the character (the medal sits on the garment only where a visual review accepted it).
  const neck = {}; const individual = csv.some((r) => r.character === ch && r.batch === "individual");
  for (const [v, f] of [["medal", "neck-medal.webp"], ["elitepin", "neck-elitepin.webp"]]) if (existsSync(path.join(root, "assets/avatar-v2/illustrated", ch, f)) && !(individual && v === "medal")) neck[v] = `avatar-v2/illustrated/${ch}/${f}`;
  spec.characters[ch] = { native: nat, additive: { neck }, looks };
}
writeFileSync(specPath, JSON.stringify(spec, null, 1));
console.log("characters now:", Object.keys(spec.characters).length);
