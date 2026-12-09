#!/usr/bin/env node
// Authored vector Podium medal and Elite pin, rasterised offline into transparent high-resolution overlays placed on each
// character's complete pictures (no pixels are taken from any illustration except to decide where something stands IN FRONT of
// the medal: those pixels erase the overlay, they are never copied).
//   node scripts/hybrid/medals.mjs [character ...]  ->  assets/avatar-v2/illustrated/<ch>/overlay-{medal,elitepin}{,.t}.webp
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const root = path.resolve(import.meta.dirname, "../..");
const spec = JSON.parse(readFileSync(path.join(import.meta.dirname, "medals.json"), "utf8"));
const only = process.argv.slice(2);
const SIZE = 920;

const f = (n) => +n.toFixed(2);
// A ribbon band from its top end T (width w) to the medal eyelet P, with a slight fold shading.
function band(T, P, w, id) {
  const dx = P[0] - T[0], dy = P[1] - T[1]; const len = Math.hypot(dx, dy); const ux = dx / len, uy = dy / len; const nx = -uy, ny = ux;
  const w1 = w, w2 = w * 0.78;
  const pts = [[T[0] + nx * w1 / 2, T[1] + ny * w1 / 2], [P[0] + nx * w2 / 2, P[1] + ny * w2 / 2], [P[0] - nx * w2 / 2, P[1] - ny * w2 / 2], [T[0] - nx * w1 / 2, T[1] - ny * w1 / 2]];
  const edge = (k) => `${f(T[0] + nx * w1 * k)},${f(T[1] + ny * w1 * k)} ${f(P[0] + nx * w2 * k)},${f(P[1] + ny * w2 * k)}`;
  const poly = pts.map((p) => `${f(p[0])},${f(p[1])}`).join(" ");
  const fade = `<linearGradient id="fade${id}" gradientUnits="userSpaceOnUse" x1="${f(T[0])}" y1="${f(T[1])}" x2="${f(P[0])}" y2="${f(P[1])}"><stop offset="0" stop-color="#000"/><stop offset="0.12" stop-color="#fff"/></linearGradient><mask id="m${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${SIZE}" height="${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="url(#fade${id})"/></mask>`;
  return `${fade}<g mask="url(#m${id})"><polygon points="${poly}" fill="url(#rib${id})" stroke="#0f1733" stroke-width="1.6" stroke-linejoin="round"/>
    <polyline points="${edge(0.33)}" stroke="#eef2f8" stroke-width="${f(w * 0.075)}" fill="none" stroke-linecap="butt"/>
    <polyline points="${edge(-0.33)}" stroke="#eef2f8" stroke-width="${f(w * 0.075)}" fill="none" stroke-linecap="butt"/>
    <polyline points="${edge(0.0)}" stroke="#ffffff" stroke-opacity="0.16" stroke-width="${f(w * 0.12)}" fill="none"/></g>`;
}
function star(cx, cy, R, r, fill, stroke) {
  let p = ""; for (let i = 0; i < 10; i += 1) { const a = -Math.PI / 2 + i * Math.PI / 5; const rad = i % 2 ? r : R; p += `${f(cx + Math.cos(a) * rad)},${f(cy + Math.sin(a) * rad)} `; }
  return `<polygon points="${p}" fill="${fill}" stroke="${stroke}" stroke-width="1.2" stroke-linejoin="round"/>`;
}
function laurel(cx, cy, R, side) {
  let leaves = ""; for (let i = 0; i < 7; i += 1) {
    const t = 0.35 + i * 0.28; const a = Math.PI / 2 + side * (0.25 + t * 1.15); const x = cx + Math.cos(a) * R; const y = cy + Math.sin(a) * R; const rot = (a * 180 / Math.PI) + (side > 0 ? 100 : -100);
    leaves += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(R * 0.2)}" ry="${f(R * 0.085)}" transform="rotate(${f(rot)} ${f(x)} ${f(y)})" fill="#7b858f" stroke="#4f5862" stroke-width="0.9"/>`;
  } return leaves;
}
function medalSvg(m) {
  const [cx, cy] = m.pendant; const r = m.r; const eyelet = [cx, cy - r * 1.18];
  const w = Math.max(18, r * 0.78);
  const defs = `<defs>
    <linearGradient id="ribL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3f86"/><stop offset="1" stop-color="#18265a"/></linearGradient>
    <linearGradient id="ribR" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3f86"/><stop offset="1" stop-color="#18265a"/></linearGradient>
    <radialGradient id="disc" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="#dfe4e9"/><stop offset="0.75" stop-color="#a7b0ba"/><stop offset="1" stop-color="#78828d"/></radialGradient>
    <radialGradient id="inner" cx="0.62" cy="0.7" r="0.9"><stop offset="0" stop-color="#ffffff"/><stop offset="0.5" stop-color="#e6eaee"/><stop offset="1" stop-color="#b3bcc5"/></radialGradient>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur stdDeviation="${f(r * 0.1)}"/></filter>
  </defs>`;
  const shadow = `<g filter="url(#sh)" opacity="0.32"><circle cx="${f(cx + r * 0.08)}" cy="${f(cy + r * 0.16)}" r="${f(r)}" fill="#1a1f2b"/>
    <polygon points="${m.ribbon.map((p) => `${f(p[0] + 2)},${f(p[1] + 4)}`).join(" ")} ${f(eyelet[0] + 2)},${f(eyelet[1] + 4)}" fill="#1a1f2b"/></g>`;
  const ribbons = band(m.ribbon[0], eyelet, w, "L") + band(m.ribbon[1], eyelet, w, "R");
  const clasp = `<ellipse cx="${f(eyelet[0])}" cy="${f(eyelet[1] + r * 0.05)}" rx="${f(w * 0.52)}" ry="${f(w * 0.3)}" fill="url(#disc)" stroke="#5d6670" stroke-width="1.4"/>
    <rect x="${f(cx - r * 0.1)}" y="${f(cy - r * 1.1)}" width="${f(r * 0.2)}" height="${f(r * 0.16)}" rx="${f(r * 0.05)}" fill="url(#disc)" stroke="#5d6670" stroke-width="1.2"/>`;
  const disc = `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="url(#disc)" stroke="#59626c" stroke-width="2"/>
    <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.86)}" fill="none" stroke="#ffffff" stroke-opacity="0.75" stroke-width="${f(r * 0.05)}"/>
    <circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.8)}" fill="url(#inner)" stroke="#8b95a0" stroke-width="1.4"/>
    ${laurel(cx, cy + r * 0.02, r * 0.62, 1)}${laurel(cx, cy + r * 0.02, r * 0.62, -1)}
    ${star(cx, cy - r * 0.02, r * 0.36, r * 0.15, "#f7f9fb", "#6b757f")}
    <path d="M ${f(cx - r * 0.72)} ${f(cy - r * 0.2)} A ${f(r * 0.76)} ${f(r * 0.76)} 0 0 1 ${f(cx - r * 0.1)} ${f(cy - r * 0.76)}" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="${f(r * 0.07)}" stroke-linecap="round"/>`;
  return `${defs}${shadow}${ribbons}${clasp}${disc}`;
}
function pinSvg(p) {
  const [x, y] = p.at; const r = p.r;
  return `<defs><radialGradient id="gold" cx="0.35" cy="0.3" r="0.9"><stop offset="0" stop-color="#fff3c4"/><stop offset="0.5" stop-color="#e2b64d"/><stop offset="1" stop-color="#9c7421"/></radialGradient>
    <radialGradient id="navy" cx="0.4" cy="0.35" r="0.9"><stop offset="0" stop-color="#3a52a0"/><stop offset="1" stop-color="#16224f"/></radialGradient>
    <filter id="psh" x="-40%" y="-40%" width="180%" height="190%"><feGaussianBlur stdDeviation="${f(r * 0.14)}"/></filter></defs>
    <circle cx="${f(x + r * 0.12)}" cy="${f(y + r * 0.22)}" r="${f(r)}" fill="#1a1f2b" opacity="0.35" filter="url(#psh)"/>
    <circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="url(#gold)" stroke="#6f5217" stroke-width="1.3"/>
    <circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.76)}" fill="url(#navy)" stroke="#0f1733" stroke-width="1"/>
    ${star(x, y - r * 0.02, r * 0.5, r * 0.21, "#f4d67a", "#8d6b1c")}
    <path d="M ${f(x - r * 0.62)} ${f(y - r * 0.2)} A ${f(r * 0.66)} ${f(r * 0.66)} 0 0 1 ${f(x - r * 0.1)} ${f(y - r * 0.66)}" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="${f(r * 0.1)}" stroke-linecap="round"/>`;
}

// Where something stands in front of the medal: polygon (optionally only pixels of the sampled colour) -> erase mask.
async function occlusion(ch, list) {
  if (!list?.length) return null;
  const dir = path.join(root, "assets/avatar-v2/illustrated", ch);
  const baseFile = existsSync(path.join(dir, "looks/native.webp")) ? path.join(dir, "looks/native.webp") : path.join(dir, "full.webp");
  const base = await sharp(baseFile).resize(SIZE, SIZE, { kernel: "lanczos3" }).ensureAlpha().raw().toBuffer();
  const mask = new Float32Array(SIZE * SIZE);
  for (const o of list) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="100%" height="100%" fill="#000"/><polygon points="${o.poly.map((p) => p.join(",")).join(" ")}" fill="#fff"/></svg>`;
    const poly = await sharp(Buffer.from(svg)).resize(SIZE, SIZE).greyscale().raw().toBuffer();
    let ref = null;
    if (o.sample) { const [sx, sy] = o.sample; const acc = [0, 0, 0]; let n = 0; for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) { const i = ((sy + dy) * SIZE + sx + dx) * 4; acc[0] += base[i]; acc[1] += base[i + 1]; acc[2] += base[i + 2]; n += 1; } ref = acc.map((v) => v / n); }
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      let a = poly[i] / 255; if (a === 0) continue;
      if (ref) { const d = Math.hypot(base[i * 4] - ref[0], base[i * 4 + 1] - ref[1], base[i * 4 + 2] - ref[2]); const t = o.tol ?? 30; a *= d <= t ? 1 : d >= t * 1.6 ? 0 : 1 - (d - t) / (t * 0.6); }
      mask[i] = Math.max(mask[i], a);
    }
  }
  return mask;
}

async function emit(ch, name, body, erase) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`;
  let raw = await sharp(Buffer.from(svg), { density: 72 }).resize(SIZE, SIZE).ensureAlpha().raw().toBuffer();
  if (erase) for (let i = 0; i < SIZE * SIZE; i += 1) raw[i * 4 + 3] = Math.round(raw[i * 4 + 3] * (1 - erase[i]));
  const dir = path.join(root, "assets/avatar-v2/illustrated", ch);
  const big = sharp(raw, { raw: { width: SIZE, height: SIZE, channels: 4 } });
  await big.clone().webp({ quality: 92, alphaQuality: 100, effort: 6, smartSubsample: false }).toFile(path.join(dir, `overlay-${name}.webp`));
  await big.clone().resize(320, 320, { kernel: "lanczos3" }).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(path.join(dir, `overlay-${name}.t.webp`));
}
for (const [ch, def] of Object.entries(spec.characters)) {
  if (only.length && !only.includes(ch)) continue;
  if (def.medal) await emit(ch, "medal", medalSvg(def.medal), await occlusion(ch, def.medal.occlude));
  if (def.pin) await emit(ch, "elitepin", pinSvg(def.pin), await occlusion(ch, def.pin.occlude));
  console.log("authored", ch, [def.medal && "medal", def.pin && "pin"].filter(Boolean).join("+"));
}
