#!/usr/bin/env node
// Slot model for a roster character from its registration-passing style and
// outfit sources (docs/design/roster-intake-ledger.json): writes an
// interchange.mjs configuration (face core from the eye anchors, the hair /
// outfit split at the chin, long hair over the shoulders as a front layer)
// and runs Omar's interchange experiment on it, so every style x outfit
// combination is composed and inspected the same way.
//   node scripts/art-intake/roster-slots.mjs <key> [--front style,style]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const [key, ...args] = process.argv.slice(2);
const front = (args[args.indexOf("--front") + 1] || "").split(",").filter((s) => args.includes("--front") && s);
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
const mine = Object.entries(L).filter(([, v]) => v.character === key && v.registration === "pass");
const id = (v) => v.archive.split("__")[1].replace(/^hair-|^headscarf-/u, "");
const g = geometry(key); const S = 418;
const f = (v) => +(v / S).toFixed(4);
const cfg = {
  name: `${key}-3d`, original: `assets/characters/${key}-3d.png`, size: S,
  face: { cx: f(g.face.cx), cy: f(g.face.cy), rx: f(g.face.rx), ry: f(g.face.ry), p: 2.6, minus: [] },
  hairBelow: f(g.chin + 2), torsoFrom: f(g.chin - 2),
  hairInFace: null, brows: null, chin: null, outfitExclude: {}, accessories: {}, rejected: {},
  hair: { original: null, ...Object.fromEntries(mine.filter(([, v]) => v.kind === "style").map(([, v]) => [id(v), `art-intake/roster-171/${v.archive}`])) },
  outfit: { original: null, ...Object.fromEntries(mine.filter(([, v]) => v.kind === "outfit").map(([, v]) => [id(v), `art-intake/roster-171/${v.archive}`])) },
  hairFront: Object.fromEntries(front.map((s) => [s, { y0: f(g.chin - 4), y1: f(Math.min(S - 1, g.chin + 5 * g.d)), x0: f(Math.max(0, g.mx - 4 * g.d)), x1: f(Math.min(S - 1, g.mx + 4 * g.d)) }])),
  out: `art-intake/roster-171/slots/${key}-3d`,
};
const file = path.join(root, "art-intake/roster-171/slots", `${key}.config.json`);
mkdirSync(path.dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify(cfg, null, 1)}\n`);
console.log(`hair: ${Object.keys(cfg.hair).join(", ")} | outfit: ${Object.keys(cfg.outfit).join(", ")} | front: ${front.join(", ") || "none"}`);
execFileSync(process.execPath, [path.join(root, "scripts/art-intake/interchange.mjs"), file], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
const r = JSON.parse(readFileSync(path.join(root, cfg.out, "results.json"), "utf8"));
console.log(`identity residual ${r.identityResidual}; hair ${Object.entries(r.results.hair).map(([k, v]) => `${k}:${v.residual}`).join(" ")}; outfit ${Object.entries(r.results.outfit).map(([k, v]) => `${k}:${v.residual}`).join(" ")}`);
