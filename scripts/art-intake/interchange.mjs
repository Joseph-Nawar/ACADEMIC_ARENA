#!/usr/bin/env node
// Interchangeability experiment for one base pose (default: Omar 3D):
// registers each hair and outfit variant to the production original, builds
// disjoint slot layers (hair, torso; the face core always from the original),
// composes every hair × outfit combination, and writes an inspection page with
// full-size results, 56 px portraits (production 3D crop window) and seam zooms.
//   node scripts/art-intake/interchange.mjs [config.json]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const inbox = "art-intake/inbox/Academic_Arena_Artwork_Handoff/inbox";
const DEFAULT = {
  name: "omar-3d", original: "assets/characters/omar-3d.png", size: 418,
  // Measured on omar-3d.png (fractions of the canvas): brows to chin, cheek to cheek.
  face: { cx: 0.51, cy: 0.237, rx: 0.106, ry: 0.104, p: 3, minus: [{ cx: 0.41, cy: 0.118, rx: 0.06, ry: 0.036 }, { cx: 0.428, cy: 0.322, rx: 0.021, ry: 0.031 }] },
  hairBelow: 0.345, torsoFrom: 0.335,
  // Original hair inside the face core (curl tips above the brows, curls behind the
  // left jaw): these pixels go to the hair slot.
  // Original curl tips above the brows (dark pixels) belong to the hair slot.
  hairInFace: { zones: [{ y1: 0.147 }], lumMax: 125, grow: 3 },
  // Per outfit item: the area beside the neck, above that garment's own collar,
  // where every source image still shows Omar's original curls. It belongs to
  // the hair slot (fitting metadata a real catalogue item carries).
  outfitExclude: {
    original: [{ x1: 0.445, y0: 0.29, y1: 0.352 }],
    "denim-jacket": [{ x1: 0.445, y0: 0.29, y1: 0.352 }],
    "sage-hoodie": [{ x1: 0.445, y0: 0.29, y1: 0.338 }],
  },
  hair: { original: null, "textured-crop": `${inbox}/omar-3d__textured-crop__v01.png`, "swept-waves": `${inbox}/omar-3d__swept-waves__v01.png` },
  outfit: { original: null, "denim-jacket": `${inbox}/omar-3d__denim-jacket__v01.png`, "sage-hoodie": `${inbox}/omar-3d__sage-hoodie__v01.png` },
  rejected: { "elite-varsity": `${inbox}/omar-3d__elite-varsity__v01.png`, "elite-varsity-alt": `${inbox}/omar-3d__elite-varsity-alt__v01.png`, "elite-varsity-alt2": `${inbox}/omar-3d__elite-varsity-alt2__v01.png`, "podium-outfit": `${inbox}/omar-3d__podium-outfit__v01.png` },
  out: "art-intake/interchange/omar-3d",
};
const cfg = process.argv[2] ? { ...DEFAULT, ...JSON.parse(readFileSync(process.argv[2], "utf8")) } : DEFAULT;
const out = path.join(root, cfg.out); mkdirSync(path.join(out, "layers"), { recursive: true }); mkdirSync(path.join(out, "combos"), { recursive: true });
const W = cfg.size; const H = cfg.size;
// Layer order: outfit, hair, then the face core on top with a feathered edge.
// The slots reach under the face by the feather width, so no seam is ever
// left uncovered, and the face layer is exactly the face core (none of the
// original hair around it leaks into other hairstyles).
const FEATHER = 3;
const faceUnder = { ...cfg.face, rx: cfg.face.rx - FEATHER / W, ry: cfg.face.ry - FEATHER / H, minus: (cfg.face.minus || []).map((m) => ({ ...m, rx: m.rx + FEATHER / W, ry: m.ry + FEATHER / H })) };
const SLOTS = {
  hair: { above: cfg.hairBelow, notFace: faceUnder },
  outfit: { below: cfg.torsoFrom, notFace: faceUnder },
};
const slotFor = (slot, id) => (slot === "outfit" && cfg.outfitExclude?.[id] ? { ...SLOTS.outfit, minusRects: cfg.outfitExclude[id] } : SLOTS[slot]);
const cv = await openCanvas();
const original = dataUrl(path.join(root, cfg.original));
const write = (rel, url) => { writeDataUrl(path.join(out, rel), url); return rel; };
const masks = {
  hair: write("layers/slot-hair.mask.png", await cv.call("slotMask", W, H, SLOTS.hair)),
  outfit: write("layers/slot-outfit.mask.png", await cv.call("slotMask", W, H, SLOTS.outfit)),
  face: write("layers/slot-face.mask.png", await cv.call("slotMask", W, H, { face: cfg.face })),
};
const cut = cfg.hairInFace ? write("layers/hair-in-face.mask.png", await cv.call("hairInFace", original, cfg.face, cfg.hairInFace)) : null;
let facePng = (await cv.call("slotLayer", original, original, { face: cfg.face }, cfg.face, FEATHER)).png;
if (cut) facePng = await cv.call("applyCut", facePng, dataUrl(path.join(out, cut)), "remove");
const face = write("layers/face.png", facePng);

const results = { hair: {}, outfit: {}, rejected: {} };
const prepare = async (slot, id, file) => {
  if (!file) {
    const layer = await cv.call("slotLayer", original, original, slotFor(slot, id), cfg.face, 3);
    if (slot === "hair" && cut) layer.png = await cv.call("applyCut", layer.png, dataUrl(path.join(out, cut)), "add", original);
    results[slot][id] = { source: cfg.original, layer: write(`layers/${slot}-${id}.png`, layer.png), residual: 0, note: "production original" };
    return;
  }
  // Register against the slot this variant is meant to change; everything
  // else (face core + the other slot) is the protected reference.
  const reg = await cv.call("registerEdit", original, dataUrl(path.join(root, file)), dataUrl(path.join(out, masks[slot])), { grow: 2, wide: true });
  const layer = await cv.call("slotLayer", original, reg.registered, slotFor(slot, id), cfg.face, 3);
  // The hair slot also owns the original's curl tips inside the face core.
  if (slot === "hair" && cut) layer.png = await cv.call("applyCut", layer.png, dataUrl(path.join(out, cut)), "add", reg.registered);
  write(`layers/${slot}-${id}.registered.png`, reg.registered);
  results[slot][id] = {
    source: file, layer: write(`layers/${slot}-${id}.png`, layer.png),
    transform: Object.fromEntries(Object.entries(reg.transform).map(([k, v]) => [k, +v.toFixed(4)])),
    residual: +reg.residual.toFixed(2), protectedMeanDelta: +reg.protectedMeanDelta.toFixed(1),
    colourFit: layer.colourFit, faceDeltaBefore: +layer.faceDeltaBefore.toFixed(1), faceDeltaAfter: +layer.faceDeltaAfter.toFixed(1),
  };
};
for (const [id, file] of Object.entries(cfg.hair)) await prepare("hair", id, file);
for (const [id, file] of Object.entries(cfg.outfit)) await prepare("outfit", id, file);
// Variants that are not candidates for a slot are still measured, so the
// report states why they were excluded.
for (const [id, file] of Object.entries(cfg.rejected || {})) {
  const reg = await cv.call("registerEdit", original, dataUrl(path.join(root, file)), dataUrl(path.join(out, masks.outfit)), { grow: 2, wide: true });
  results.rejected[id] = { source: file, residual: +reg.residual.toFixed(2), scale: +reg.transform.scale.toFixed(4), registered: write(`layers/rejected-${id}.registered.png`, reg.registered) };
}
// Every combination: outfit slot, hair slot, then the face core on top.
const combos = [];
for (const hair of Object.keys(cfg.hair)) for (const outfit of Object.keys(cfg.outfit)) {
  const srcs = [results.outfit[outfit].layer, results.hair[hair].layer, face].map((rel) => dataUrl(path.join(out, rel)));
  const png = await cv.call("compose", srcs, W, H);
  const file = write(`combos/${hair}__${outfit}.png`, png);
  // Production 3D portrait window (create_3d_assets.py), on the portrait cream.
  const portrait = write(`combos/${hair}__${outfit}.portrait.jpg`, await cv.call("crop", png, { cx: 209, cy: 145, size: 262, out: 180, backdrop: "#FBEBDC", type: "image/jpeg", quality: 0.88 }));
  combos.push({ hair, outfit, file, portrait });
}
// Default + default must reproduce the original closely (it is the original split into slots).
const identity = await cv.call("compose", [results.outfit.original.layer, results.hair.original.layer, face].map((rel) => dataUrl(path.join(out, rel))), W, H);
const check = await cv.call("registerEdit", original, identity, dataUrl(path.join(out, masks.face)), { grow: 0 });
await cv.close();
const summary = { config: { face: cfg.face, hairBelow: cfg.hairBelow, torsoFrom: cfg.torsoFrom }, results, identityResidual: +check.residual.toFixed(2), combos };
writeFileSync(path.join(out, "results.json"), `${JSON.stringify(summary, null, 2)}\n`);

// Inspection page.
const cell = (c) => `<figure><div class="full"><img src="${c.file}" alt=""></div><div class="row"><img class="p56" src="${c.portrait}" alt=""><img class="p56" style="width:40px;height:40px" src="${c.portrait}" alt=""><span><b>${c.hair}</b><br>${c.outfit}</span></div></figure>`;
const stat = (slot, id, r) => `<tr><td>${slot}</td><td>${id}</td><td>${r.source.split("/").pop()}</td><td>${r.residual}</td><td>${r.faceDeltaBefore ?? "–"} → ${r.faceDeltaAfter ?? "–"}</td><td>${r.colourFit ? r.colourFit.map((f) => f.join("/")).join(", ") : "–"}</td></tr>`;
writeFileSync(path.join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>Interchangeability · ${cfg.name}</title><style>
body{margin:24px;font:14px/1.45 system-ui;background:#f7f2e8;color:#1d2a2a}h1{font-size:20px;margin:0 0 6px}.grid{display:grid;grid-template-columns:repeat(${Object.keys(cfg.outfit).length},minmax(0,1fr));gap:14px}
figure{margin:0;background:#fff;border-radius:12px;padding:10px}.full{background:repeating-conic-gradient(#ece6da 0 25%,#fff 0 50%) 0 0/14px 14px;border-radius:8px}.full img{width:100%;display:block}
.row{display:flex;gap:10px;align-items:center;margin-top:8px}.p56{width:56px;height:56px;border-radius:50%;border:2px solid #1d2a2a}table{border-collapse:collapse;background:#fff;margin:12px 0}td,th{padding:4px 8px;border-bottom:1px solid #e5dfd3;text-align:left;font-size:13px}
.slots{display:flex;gap:10px}.slots img{width:160px;background:#333;border-radius:8px}</style>
<h1>Interchangeability · ${cfg.name}: ${Object.keys(cfg.hair).length} hairstyles × ${Object.keys(cfg.outfit).length} outfits</h1>
<p>Each combination = outfit slot + hair slot + production face core (on top, feathered). Slots are disjoint; every variant was registered to the production original (scale + offset) and colour-matched on the face core. Rows: hairstyle; columns: outfit. Portraits use the production 3D crop window at 56 and 40 px.</p>
<div class="grid">${combos.map(cell).join("")}</div>
<h2>Registration and colour match</h2><table><tr><th>Slot</th><th>Variant</th><th>Source</th><th>Residual</th><th>Face colour Δ (before → after match)</th><th>Gain/offset R, G, B</th></tr>
${Object.entries(results.hair).map(([id, r]) => stat("hair", id, r)).join("")}${Object.entries(results.outfit).map(([id, r]) => stat("outfit", id, r)).join("")}
${Object.entries(results.rejected).map(([id, r]) => `<tr><td>excluded</td><td>${id}</td><td>${r.source.split("/").pop()}</td><td>${r.residual}</td><td colspan=2>does not line up with the original pose (scale ${r.scale})</td></tr>`).join("")}</table>
<p>Default hair + default outfit reassembled from slots: residual ${summary.identityResidual} against the original.</p>
<h2>Slot masks</h2><div class="slots"><img src="${masks.face}" alt=""><img src="${masks.hair}" alt=""><img src="${masks.outfit}" alt=""></div>`);
console.log(JSON.stringify({ identityResidual: summary.identityResidual, hair: results.hair, outfit: results.outfit, rejected: results.rejected }, (k, v) => (k === "layer" || k === "source" || k === "registered" ? undefined : v), 1));
console.log(`Inspection page: ${path.join(out, "index.html")}`);
