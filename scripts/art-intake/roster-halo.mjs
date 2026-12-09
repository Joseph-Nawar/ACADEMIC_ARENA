// Removes pale backdrop pockets (a cream wash the original had behind a raised
// hand or hair) from head layers: roster-halo.mjs <key...>.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { readdirSync } from "node:fs";
import { geometry } from "./roster-geometry.mjs";

// Characters whose head layer keeps a collar of the original garment below the jaw.
// Colour of the original garment (fractional points on the original figure): its
// fringe is trimmed from the replacement garment layers.
const PREV = { tariq: { pts: [{ fx: 0.45, fy: 0.62 }, { fx: 0.3, fy: 0.78 }], tol: 30, rim: 3, heads: false }, jude: { pts: [{ fx: 0.6, fy: 0.84 }], tol: 60, rim: 5, heads: true } };
const BLUE = ["tariq", "amara"];
const NOHALO = ["tariq"];
const COLLAR = { jude: -0.15, tariq: 0.6 };
// tariq: the head layer is left as extracted (its hair edge is clean).

const IN = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../art-intake/roster-171");
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^(head|hair-[a-z0-9-]+)\.png$/u.test(n))) {
    const r = NOHALO.includes(key) ? { png: dataUrl(path.join(dir, f)), pixels: 0 } : await cv.call("dropEdgeLight", dataUrl(path.join(dir, f)), {});
    let png = r.png; let n = r.pixels;
    if (f === "head.png" && COLLAR[key] !== undefined) { const g = geometry(key); const c = await cv.call("dropNonSkin", png, { y0: Math.round(g.chin + COLLAR[key] * g.d) }); png = c.png; n += c.pixels; }
    if (BLUE.includes(key)) { const c = await cv.call("dropBlue", png, {}); png = c.png; n += c.pixels; }
    if (n) { writeDataUrl(path.join(dir, f), png); console.log(key, f, n, "px"); }
  }
}
for (const key of process.argv.slice(2)) {
  if (!PREV[key]) continue;
  const dir = path.join(IN, "overlays", key); const orig = dataUrl(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../assets/characters", `${key}-3d.png`));
  for (const f of readdirSync(dir).filter((n) => (PREV[key].heads ? /^(top-[a-z0-9-]+|head)\.png$/u : /^top-[a-z0-9-]+\.png$/u).test(n))) {
    const r = await cv.call("rimDrop", dataUrl(path.join(dir, f)), orig, { pts: PREV[key].pts, tol: PREV[key].tol, rim: PREV[key].rim });
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "fringe", r.pixels, "px"); }
  }
}
// Light seam along the cut edge of replacement garments.
const SEAM = ["tariq", "jude"];
for (const key of process.argv.slice(2)) {
  if (!SEAM.includes(key)) continue;
  const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^top-[a-z0-9-]+\.png$/u.test(n))) {
    const r = await cv.call("rimLight", dataUrl(path.join(dir, f)), { rim: 2, delta: 30 });
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "seam", r.pixels, "px"); }
  }
}
// Raised hands in front of hair: the original's fingers go back into the head layer.
const HAND = { amara: { x0: 95, x1: 200, y0: 90, y1: 170 } };
for (const key of process.argv.slice(2)) {
  if (!HAND[key]) continue;
  const f = path.join(IN, "overlays", key, "head.png"); const orig = dataUrl(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../assets/characters", `${key}-3d.png`));
  const r = await cv.call("restoreSkin", dataUrl(f), orig, { box: HAND[key] });
  if (r.pixels) { writeDataUrl(f, r.png); console.log(key, "head hand", r.pixels, "px"); }
}
// Strands of the edit's hair that float beside the head in a garment layer.
const FLOAT = { jude: 1.4, leo: 1.2, tobi: 1.1 };
const HAIRTONE = ["jude"];
for (const key of process.argv.slice(2)) {
  if (!FLOAT[key]) continue;
  const g = geometry(key); const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^(top-[a-z0-9-]+|body)\.png$/u.test(n))) {
    const h = HAIRTONE.includes(key) ? await cv.call("dropHairTone", dataUrl(path.join(dir, f)), { yMax: Math.round(g.chin + 0.9 * g.d), xMid: g.mx, xOut: 0.9 * g.d }) : { png: dataUrl(path.join(dir, f)), pixels: 0 };
    const fl = await cv.call("dropFloaters", h.png, { yMax: Math.round(g.chin + FLOAT[key] * g.d), maxArea: 3000 }); const r = { png: fl.png, pixels: h.pixels + fl.pixels };
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "floating", r.pixels, "px"); }
  }
}
// Specks hanging below the chin in a head layer.
for (const key of process.argv.slice(2)) {
  if (!FLOAT[key]) continue;
  const g = geometry(key); const f = path.join(IN, "overlays", key, "head.png");
  const r = await cv.call("dropFloaters", dataUrl(f), { yMax: Math.round(g.chin + 3 * g.d), maxArea: 400 });
  if (r.pixels) { writeDataUrl(f, r.png); console.log(key, "head specks", r.pixels, "px"); }
}
// A leftover tip of the edit's neck beside the jaw (garment layers only; box in units of the head size).
const TIP = { leo: { x0: 0.6, x1: 1.5, y0: -0.4, y1: 0.3 } };
for (const key of process.argv.slice(2)) {
  if (!TIP[key]) continue;
  const g = geometry(key); const t = TIP[key]; const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^(top-[a-z0-9-]+|body)\.png$/u.test(n))) {
    const r = await cv.call("clearBox", dataUrl(path.join(dir, f)), { x0: g.mx + t.x0 * g.d, x1: g.mx + t.x1 * g.d, y0: g.chin + t.y0 * g.d, y1: g.chin + t.y1 * g.d });
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "tip", r.pixels, "px"); }
  }
}
// Reddish dark slits in a teal/green/blue garment (the edit's crease pixels in the wrong colour).
const REPAINT = ["tariq"];
for (const key of process.argv.slice(2)) {
  if (!REPAINT.includes(key)) continue;
  const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^top-[a-z0-9-]+\.png$/u.test(n))) {
    const r = await cv.call("repaintDark", dataUrl(path.join(dir, f)), { lumMax: 80 });
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "repainted", r.pixels, "px"); }
  }
}
// The edit's own scarf tail beside the head (absolute pixels of the 418 frame).
const TONE = { rana: { x0: 105, x1: 150, y0: 55, y1: 172 } };
for (const key of process.argv.slice(2)) {
  if (!TONE[key]) continue;
  const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^(top-[a-z0-9-]+|body)\.png$/u.test(n))) {
    const r = await cv.call("dropTone", dataUrl(path.join(dir, f)), TONE[key]);
    if (r.pixels) { writeDataUrl(path.join(dir, f), r.png); console.log(key, f, "scarf tail", r.pixels, "px"); }
  }
}
// A remnant of the original afro on the body, above the hood (absolute pixels of the 418 frame).
const REMNANT = { tobi: { x0: 110, x1: 200, y0: 100, y1: 133 } };
for (const key of process.argv.slice(2)) {
  if (!REMNANT[key]) continue;
  const f = path.join(IN, "overlays", key, "body.png");
  const r = await cv.call("clearBox", dataUrl(f), REMNANT[key]);
  if (r.pixels) { writeDataUrl(f, r.png); console.log(key, "body remnant", r.pixels, "px"); }
}
// A flat shadow-side strip beyond a pale dotted outline on replacement garments.
const STRIP = { mira: { box: { x0: 318, x1: 418, y0: 225, y1: 417 }, files: ["top-sweater"], line: { y0: 360, x0: 355, y1: 398, x1: 307, xMin: 310 }, maxLum: Number(process.env.SL || 62) } };
for (const key of process.argv.slice(2)) {
  if (!STRIP[key]) continue;
  for (const name of STRIP[key].files) {
    const f = path.join(IN, "overlays", key, name + ".png");
    const r = await cv.call("outerStrip", dataUrl(f), { maxShare: Number(process.env.SM || 0.08), maxLum: STRIP[key].maxLum, box: STRIP[key].box, line: STRIP[key].line });
    if (r.refused) console.log(key, name, "outer strip refused", r.refused, "px");
    else if (r.pixels) { writeDataUrl(f, r.png); console.log(key, name, "outer strip", r.pixels, "px"); }
  }
}
// The enclosed cream pocket beside a raised hand (Youssef, Malek) also lives in the body layer.
const BODYPOCKET = { youssef: { seed: { fx: 0.36, fy: 0.36 }, box: { fx0: 0.22, fx1: 0.52, fy0: 0.24, fy1: 0.5 }, tol: 24 }, malek: { seed: { fx: 0.37, fy: 0.35 }, box: { fx0: 0.22, fx1: 0.52, fy0: 0.24, fy1: 0.5 }, tol: 24 } };
for (const key of process.argv.slice(2)) {
  if (!BODYPOCKET[key]) continue;
  const f = path.join(IN, "overlays", key, "body.png");
  const r = await cv.call("dropPocket", dataUrl(f), BODYPOCKET[key]);
  if (r.pixels) { writeDataUrl(f, r.png); console.log(key, "body pocket", r.pixels, "px"); }
}
await cv.close();
