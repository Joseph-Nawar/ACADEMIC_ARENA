#!/usr/bin/env node
// Audits an artwork handoff package: measures every image (size, real alpha,
// partial-alpha edge share, opaque border contamination, painted checkerboard,
// light halo on edges) and records a classification with a stable identifier.
// Classifications come from the review recorded in REVIEW below (what the
// image is and what it can be used for); measurements are automatic.
//   node scripts/art-intake/audit.mjs [package-dir]  →  art-intake/inventory.json
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const pkg = path.resolve(process.argv[2] || "art-intake/inbox/Academic_Arena_Artwork_Handoff");
const CLASSES = {
  "production-compatible": "Ready for the app as delivered (or already in production).",
  "mechanical-preparation": "Usable after automatic preparation only (framing, background removal, resizing, compression, portraits).",
  "alignment-masking": "Usable after registration to a production base and slot masking (prepared in this change).",
  "thumbnail-only": "A catalogue icon; not fitted to any character, never rendered as a worn layer.",
  "variant-only": "A complete character image; usable only as a whole figure, not as an interchangeable layer.",
  "design-reference": "Reference for style or design direction; never rendered in the app.",
  "external-correction": "Needs a corrected image from the artwork tool before use.",
};
// Review verdicts (character identities checked against docs/design/character-cast-expansion.md).
const CAST_FLAGS = {
  salwa: "skin reads medium brown (plan: T7 deep brown)",
  amani: "skin reads medium brown (plan: T6 brown)",
  ines: "skin reads medium brown (plan: T6 brown)",
  ari: "skin reads light-medium (plan: T7 deep brown); outfit is a plum jacket over a cream hoodie (plan: slate overshirt over a black turtleneck); crutches grey (plan: purple)",
  hassan: "full-body delivery: the hip-up crop needed to keep the cane visible leaves a smaller head than the production cast",
};
const FULL_BODY = new Set(["jude", "hassan", "mira", "rana", "leo", "ines"]);
function review(rel) {
  const [dir, file] = [path.dirname(rel), path.basename(rel)];
  const stem = file.replace(/\.(png|jpe?g)$/u, "");
  if (dir === "production-reference") return { id: `production.${stem}`, cls: "production-compatible", note: "Byte-identical to assets/characters (checked)" };
  if (dir === "inbox") {
    const m = /^([a-z0-9]+)__3d__v(\d+)$/u.exec(stem);
    if (m) {
      const flag = CAST_FLAGS[m[1]];
      return { id: `character.${m[1]}.3d.v${m[2]}`, cls: flag && m[1] !== "hassan" ? "external-correction" : "mechanical-preparation",
        note: [FULL_BODY.has(m[1]) ? "full-body delivery cut to the production upper-body framing" : "normalised to 418×418 with portrait", flag && `cast plan: ${flag}`].filter(Boolean).join("; "),
        usableMeanwhile: true };
    }
    const e = /^omar-3d__([a-z0-9-]+)__v(\d+)$/u.exec(stem);
    const fitted = { "textured-crop": "hair", "swept-waves": "hair", "denim-jacket": "outfit", "sage-hoodie": "outfit" };
    if (e && fitted[e[1]]) return { id: `layer.omar-3d.${fitted[e[1]]}.${e[1]}.v${e[2]}`, cls: "alignment-masking", note: "registered to omar-3d (residual 9–13) and extracted as a slot layer; see the interchange results" };
    if (e) return { id: `edit.omar-3d.${e[1]}.v${e[2]}`, cls: "external-correction",
      note: e[1] === "podium-outfit" ? "full-body re-pose; does not line up with omar-3d (residual ≈70)" : "redrawn figure (different face, proportions and framing); does not line up with omar-3d (residual ≈40–45)" };
  }
  if (dir.startsWith("catalogue-previews")) {
    const group = path.basename(dir);
    const notes = [];
    if (["varsity", "cap-burgundy"].includes(stem)) notes.push("carries a letter mark (“U”): the style rules forbid text and logos");
    if (["cardigan", "denim"].includes(stem)) notes.push("a fragment of the neighbouring sheet item remains on the left edge");
    if (group === "hair" || group === "headscarves") notes.push("isolated front-facing shape, more illustrative than the 3D family");
    return { id: `thumbnail.${group}.${stem}`, cls: notes.some((n) => /letter|fragment/u.test(n)) ? "external-correction" : "thumbnail-only", note: notes.join("; ") || "catalogue icon" };
  }
  if (dir === "accessory-masters") return { id: `thumbnail.accessory-master.${stem}`, cls: "thumbnail-only", note: "standalone object, not fitted to any base pose" };
  if (dir === "outfit-references") return { id: `reference.outfit.${stem}`, cls: "design-reference", note: "different identity, pose or framing from every base" };
  if (dir === "design-references") return { id: `reference.design.${stem}`, cls: "design-reference", note: "presentation sheet" };
  if (dir === "backgrounds") return { id: `scene.${stem}`, cls: "mechanical-preparation", note: "opaque scene: resized and compressed for the studio backdrop and the reward scene" };
  if (dir === "frames") return { id: `frame.${stem}`, cls: stem === "elite" ? "mechanical-preparation" : "mechanical-preparation", note: stem === "elite" ? "checkerboard previously removed by the handoff: residue checked below; resized for the portrait ring" : "resized for the portrait ring" };
  if (rel === "extracted-preview-audit.jpg") return { id: "reference.preview-audit", cls: "design-reference", note: "handoff's own audit sheet" };
  return { id: `other.${stem}`, cls: "design-reference", note: "" };
}

const files = [];
const walk = (dir) => { for (const name of readdirSync(dir)) { const full = path.join(dir, name); if (statSync(full).isDirectory()) walk(full); else if (/\.(png|jpe?g)$/iu.test(name)) files.push(full); } };
walk(pkg);
const manifest = new Map();
if (existsSync(path.join(pkg, "manifest.csv"))) {
  for (const line of readFileSync(path.join(pkg, "manifest.csv"), "utf8").split("\n").slice(1)) {
    const [p, source, status] = line.split(","); if (p) manifest.set(p, { source, status });
  }
}
const cv = await openCanvas();
const items = [];
for (const file of files.sort()) {
  const rel = path.relative(pkg, file);
  const a = await cv.call("analyze", dataUrl(file));
  const edge = await cv.call("edgeStats", dataUrl(file));
  const r = review(rel);
  items.push({
    id: r.id, path: rel, classification: r.cls, note: r.note, ...(r.usableMeanwhile ? { usableMeanwhile: true } : {}),
    manifestStatus: manifest.get(rel)?.status ?? null,
    measured: { width: a.width, height: a.height, bytes: statSync(file).size, transparent: +a.transparent.toFixed(3), partialAlpha: +a.partial.toFixed(4),
      opaqueBorder: +edge.opaqueBorder.toFixed(3), lightHalo: +edge.lightHalo.toFixed(4), checkerboard: a.background.checker, figure: a.bbox ? [a.bbox.w, a.bbox.h] : null },
  });
}
await cv.close();
const byClass = Object.fromEntries(Object.keys(CLASSES).map((c) => [c, items.filter((i) => i.classification === c).length]));
const ids = new Set(); for (const i of items) { if (ids.has(i.id)) throw new Error(`duplicate id ${i.id}`); ids.add(i.id); }
writeFileSync(path.join(root, "art-intake", "inventory.json"), `${JSON.stringify({ package: path.relative(root, pkg), audited: new Date().toISOString().slice(0, 10), classes: CLASSES, totals: { images: items.length, ...byClass }, items }, null, 2)}\n`);
console.log(JSON.stringify({ images: items.length, ...byClass }, null, 1));
for (const i of items.filter((x) => x.measured.lightHalo > 0.02 || x.measured.checkerboard || (x.measured.opaqueBorder > 0.02 && x.measured.transparent > 0.02))) console.log(`! ${i.path}: halo ${i.measured.lightHalo}, opaque border ${i.measured.opaqueBorder}, checker ${i.measured.checkerboard}`);
