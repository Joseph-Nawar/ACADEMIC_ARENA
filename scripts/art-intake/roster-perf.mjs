#!/usr/bin/env node
// Payload measurements for the roster artwork (lazy loading: an image is
// fetched only when a rendered look references it; I.files() is test-only).
//   node scripts/art-intake/roster-perf.mjs [baseline-ref=main]
// Prints Markdown: totals versus the baseline ref, the upfront manifest
// script, per-look payloads (own look, heaviest look), the studio's hair
// and outfit tabs, and a board of every character in its own look.
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
await import("../../assets/avatar-v2/catalog.js"); await import("../../assets/avatar-v2/render.js");
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/illustrated.js");
const C = globalThis.AcademicArenaAvatarCatalog; const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const base = process.argv[2] || "main";
const kb = (b) => `${(b / 1024).toFixed(0)} KB`;
const size = (rel) => statSync(path.join(root, "assets", rel)).size;
const sum = (list) => [...new Set(list)].reduce((a, rel) => a + size(rel), 0);
const tree = (ref) => execFileSync("git", ["ls-tree", "-r", "-l", ref, "assets/avatar-v2/illustrated/"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter(Boolean).map((l) => +l.split(/\s+/)[3]);
const now = tree("HEAD"); const then = tree(base);
const manifestSrc = (ref) => execFileSync("git", ["show", `${ref}:assets/avatar-v2/illustrated-manifest.js`], { cwd: root });
const manifest = (ref) => `${kb(manifestSrc(ref).length)} (${kb(gzipSync(manifestSrc(ref), { level: 9 }).length)} gzip)`;
console.log(`| | ${base} | this branch |\n|---|---|---|`);
console.log(`| Illustrated files | ${then.length} | ${now.length} |`);
console.log(`| Total size | ${kb(then.reduce((a, b) => a + b, 0))} | ${kb(now.reduce((a, b) => a + b, 0))} |`);
console.log(`| Largest file | ${kb(Math.max(...then))} | ${kb(Math.max(...now))} |`);
console.log(`| Manifest script (loaded upfront) | ${manifest(base)} | ${manifest("HEAD")} |`);
const rows = []; let board = 0;
for (const key of C.bases) {
  const own = { ...C.normalizeForRender(C.DEFAULT_CONFIG), ...I.nativeLook(key), character: key };
  const ownBytes = sum(I.layers(own)); board += ownBytes;
  const ok = (field, cfg = own) => C.fields[field].values.filter((v) => I.available(key, field, v, cfg));
  // Heaviest look: every field at its largest available layer, in turn.
  let heavy = { ...own };
  for (const field of ["hair", "hairColor", "top", "topColor", "back", "neck", "headwear", "headwearColor"]) {
    let best = heavy[field]; let bytes = -1;
    for (const v of ok(field, heavy)) { const b = sum(I.layers({ ...heavy, [field]: v })); if (b > bytes) { bytes = b; best = v; } }
    heavy = { ...heavy, [field]: best };
  }
  // Studio tabs: one preview per option (hair: every style head; outfits).
  const hairTab = sum(ok("hair").flatMap((v) => I.layers({ ...own, hair: v })));
  const outfitTab = sum(ok("top").flatMap((v) => I.layers({ ...own, top: v })));
  rows.push([key, ownBytes, sum(I.layers(heavy)), hairTab, outfitTab]);
}
console.log(`\n| Character | Own look | Heaviest look | Studio hair tab | Studio outfit tab |\n|---|---|---|---|---|`);
for (const [key, ...b] of rows) console.log(`| ${key} | ${b.map(kb).join(" | ")} |`);
console.log(`\nBoard with all ${C.bases.length} characters in their own looks: ${kb(board)} (images, before HTTP caching).`);
console.log(`Heaviest single look: ${kb(Math.max(...rows.map((r) => r[2])))}; heaviest studio hair tab: ${kb(Math.max(...rows.map((r) => r[3])))}.`);
