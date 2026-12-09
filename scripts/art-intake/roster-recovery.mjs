#!/usr/bin/env node
// Recovery classes (owner decision 2026-12-03) for all 171 roster sources,
// from what each source actually ships (roster-accepted.mjs) and how:
//   A directly usable          registration pass; changed pixels used as is
//   B usable with alignment    registration fail; registered, then used as is
//   C adaptive compositing     region split, head swap or per-character config
//   D partially usable         some of the source's items ship, some are held
//   E unusable                 nothing ships (held, or the character's own key)
// Writes sources[id].recovery {class, ships, held} and the summary into
// docs/design/roster-intake-ledger.json; prints a Markdown summary.
//   node scripts/art-intake/roster-recovery.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { REWARDS, HELD, OUTFITS, OUTFITS_HELD, STYLES, STYLES_HELD, ACCESSORIES } from "./roster-accepted.mjs";
import { styleFor } from "./roster-styles.mjs";

const I = globalThis.AcademicArenaAvatarRenderer.illustrated;

const root = path.resolve(import.meta.dirname, "../..");
const file = path.join(root, "docs/design/roster-intake-ledger.json");
const ledger = JSON.parse(readFileSync(file, "utf8"));
const REWARD_MAP = { "elite-varsity": "top.varsity", "podium-medal": "neck.medal", "champion-coat": "back.cape" };
const INDIVIDUAL = { blazer: "blazer", cardigan: "cardigan", "sage-hoodie": "hoodie" };
const has = (list, item) => (list || []).some(([f, v]) => `${f}.${v}` === item);
const styleShips = (key, item) => has(STYLES[key], item) && !STYLES_HELD[`${key}/${item}`];
const counts = { A: 0, B: 0, C: 0, D: 0, E: 0 }; const byKind = {};
for (const [id, s] of Object.entries(ledger.sources)) {
  const key = s.character; const tag = s.archive.split("__")[1]; let ships = []; let held = []; let adaptive = false;
  const pass = s.registration === "pass";
  if (s.kind === "reward") {
    const item = REWARD_MAP[Object.keys(REWARD_MAP).find((k) => tag === k)];
    (has(REWARDS[key], item) ? ships : held).push(item);
    adaptive = key === "rana" && item === "neck.medal"; // recoloured to silver
  } else if (s.kind === "rewards") {
    for (const item of ["back.cape", "neck.medal", "neck.elitepin"]) (has(REWARDS[key], item) ? ships : held).push(item);
    adaptive = true; // per-character regions
  } else if (s.kind === "outfit") {
    const item = `top.${INDIVIDUAL[tag]}`; ((OUTFITS[key] || []).includes(INDIVIDUAL[tag]) ? ships : held).push(item);
  } else if (s.kind === "style") {
    const st = styleFor(s); const item = st && `${st[0]}.${st[1]}`; if (item) (styleShips(key, item) ? ships : held).push(item); adaptive = true; // head swap
  } else if (s.kind === "combined_look") {
    const top = `top.${tag.split("--top-")[1]}`; ((OUTFITS[key] || []).includes(top.slice(4)) && !OUTFITS_HELD[`${key}/${top}`] ? ships : held).push(top);
    const st = styleFor(s); const hair = st && `${st[0]}.${st[1]}`; if (hair) (styleShips(key, hair) ? ships : held).push(hair); adaptive = true;
  } else if (s.kind === "accessories") {
    for (const item of s.intended.split(";")) (has(ACCESSORIES[key], item) ? ships : held).push(item);
    adaptive = true;
  }
  const cls = !ships.length ? "E" : held.length ? "D" : adaptive ? "C" : pass ? "A" : "B";
  // A held item that is the character's own value is a duplicate of the base
  // illustration (one key, one drawing), not a defect.
  const own = held.filter((item) => { const [f, v] = item.split("."); return I.nativeLook(key)[f] === v; });
  s.recovery = { class: cls, ships, held, ...(own.length ? { ownValue: own } : {}) };
  counts[cls] += 1; byKind[s.kind] ??= { A: 0, B: 0, C: 0, D: 0, E: 0 }; byKind[s.kind][cls] += 1;
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
ledger.acceptance.recovery = { total, counts, byKind, held: { rewards: HELD, outfits: OUTFITS_HELD, styles: STYLES_HELD } };
writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
console.log(`| Kind | A | B | C | D | E |\n|---|---|---|---|---|---|`);
for (const [k, c] of Object.entries(byKind)) console.log(`| ${k} | ${c.A} | ${c.B} | ${c.C} | ${c.D} | ${c.E} |`);
console.log(`| **all ${total}** | ${counts.A} | ${counts.B} | ${counts.C} | ${counts.D} | ${counts.E} |`);
const ownE = Object.values(ledger.sources).filter((s) => s.recovery.class === "E" && s.recovery.ownValue?.length === s.recovery.held.length).length;
console.log(`\nUsable (A–D): ${total - counts.E} of ${total}; E: ${counts.E} (${ownE} are the character's own value, ${counts.E - ownE} held for defects). Previously registration-pass: ${Object.values(ledger.sources).filter((s) => s.registration === "pass").length}.`);
for (const [id, s] of Object.entries(ledger.sources)) if (s.recovery.class === "E" || s.recovery.class === "D") console.log(`- ${id} (${s.recovery.class}): held ${s.recovery.held.join(", ")}${s.recovery.ownValue ? ` (own value: ${s.recovery.ownValue.join(", ")})` : ""}${s.recovery.ships.length ? `; ships ${s.recovery.ships.join(", ")}` : ""}`);
