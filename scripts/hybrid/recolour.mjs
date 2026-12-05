// Offline material recolouring of a COMPLETE high-resolution illustration (no layers, no overlays).
//
//   analyse(raw, w, h, hint)  -> { weights, base, area }   soft garment mask, measured on this very picture
//   apply(raw, analysis, hex) -> raw'                       OKLab hue/chroma shift, lightness (shading) preserved
//
// The mask is a soft membership of pixels whose colour belongs to the garment (chroma-plane distance in OKLab to the
// garment's own median colour, shading tolerant), kept only where connected to the garment core and inside a declared
// zone. Pixels with zero weight are returned byte-identical; alpha is never touched. Masks are never reused across
// pictures: each look is analysed on its own pixels.
const srgb = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const unsrgb = (v) => { v = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };
export function toOklab(r, g, b) {
  const R = srgb(r), G = srgb(g), B = srgb(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function fromOklab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [unsrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), unsrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), unsrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
export const hexToOklab = (hex) => toOklab(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// hint: { hex: expected garment colour (catalogue), zone: [x0,y0,x1,y1] fractions, hue: radians tolerance, tol, feather }
export function analyse(raw, w, h, hint) {
  const [zx0, zy0, zx1, zy1] = hint.zone || [0.04, 0.3, 0.96, 1];
  // Optional: where the material's core colour is looked for (the head for a scarf or hair), and a predicate for pixels that never belong to it (skin).
  const [cx0, cy0, cx1, cy1] = hint.coreZone || [zx0, zy0, zx1, zy1]; const exclude = hint.exclude;
  const exp = hexToOklab(hint.hex), expH = Math.atan2(exp[2], exp[1]), expC = Math.hypot(exp[1], exp[2]);
  const lab = new Float32Array(w * h * 3); const hist = new Map();
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x; const p = i * 4; if (raw[p + 3] < 250) continue;
    const [L, a, b] = toOklab(raw[p], raw[p + 1], raw[p + 2]); lab[i * 3] = L; lab[i * 3 + 1] = a; lab[i * 3 + 2] = b;
    if (x < cx0 * w || x > cx1 * w || y < cy0 * h || y > cy1 * h) continue;
    if (exclude && exclude(L, a, b, x, y)) continue;
    const C = Math.hypot(a, b); let dh = Math.abs(Math.atan2(b, a) - expH); if (dh > Math.PI) dh = 2 * Math.PI - dh;
    const near = expC < 0.05 ? C < 0.07 : (dh < (hint.hue ?? 0.7) && C > (hint.coreMinC ?? expC * 0.2) && C < expC * 2.6);
    if (!near) continue;
    const key = `${Math.round(a * 60)},${Math.round(b * 60)},${Math.round(L * 10)}`; hist.set(key, (hist.get(key) || 0) + 1);
  }
  // Garment core colour: the densest colour bucket among plausible pixels, refined by the median of its members.
  let bestKey = null, bestN = 0; for (const [k, n] of hist) if (n > bestN) { bestN = n; bestKey = k; }
  if (!bestKey || bestN < 400) return null;
  const [ka, kb, kl] = bestKey.split(",").map(Number); const mem = [[], [], []];
  for (let i = 0; i < w * h; i += 1) {
    if (raw[i * 4 + 3] < 250) continue; const x = i % w, y = (i / w) | 0; if (x < cx0 * w || x > cx1 * w || y < cy0 * h || y > cy1 * h) continue;
    if (Math.round(lab[i * 3 + 1] * 60) === ka && Math.round(lab[i * 3 + 2] * 60) === kb && Math.round(lab[i * 3] * 10) === kl) { mem[0].push(lab[i * 3]); mem[1].push(lab[i * 3 + 1]); mem[2].push(lab[i * 3 + 2]); }
  }
  const med = (arr) => { arr.sort((p, q) => p - q); return arr[arr.length >> 1]; };
  const base = [med(mem[0]), med(mem[1]), med(mem[2])]; const baseC = Math.hypot(base[1], base[2]);
  const tol = hint.tol ?? Math.max(0.022, baseC * 0.55), feather = hint.feather ?? tol * 0.45;
  // Soft membership: chroma-plane distance to the garment colour as it appears at this lightness (shading scales chroma).
  const wgt = new Float32Array(w * h);
  for (let y = Math.floor(zy0 * h); y < Math.min(h, Math.ceil(zy1 * h)); y += 1) for (let x = Math.floor(zx0 * w); x < Math.min(w, Math.ceil(zx1 * w)); x += 1) {
    const i = y * w + x; if (raw[i * 4 + 3] < 250) continue;
    const L = lab[i * 3], a = lab[i * 3 + 1], b = lab[i * 3 + 2]; if (exclude && exclude(L, a, b, x, y)) continue; const k = Math.max(0.35, Math.min(1.6, L / base[0]));
    const d = Math.hypot(a - base[1] * k, b - base[2] * k) + 0.18 * Math.abs(L - base[0]);
    wgt[i] = 1 - smooth(tol - feather, tol + feather, d);
  }
  // Connectivity: keep membership only in components (of the >0.5 region) that are large enough.
  const seen = new Uint8Array(w * h), keep = new Uint8Array(w * h); const stack = [];
  for (let s = 0; s < w * h; s += 1) {
    if (seen[s] || wgt[s] < 0.5) continue;
    const comp = []; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); comp.push(i); const x = i % w;
      for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= w * h || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue; if (!seen[j] && wgt[j] >= 0.5) { seen[j] = 1; stack.push(j); } }
    }
    if (comp.length >= Math.max(600, (hint.minArea ?? 0.0025) * w * h)) for (const i of comp) keep[i] = 1;
  }
  // Soft edge only next to kept pixels (feathered boundary pixels belong to a kept component).
  const out = new Float32Array(w * h); let area = 0;
  for (let y = 2; y < h - 2; y += 1) for (let x = 2; x < w - 2; x += 1) {
    const i = y * w + x; if (!wgt[i]) continue;
    let near = keep[i]; if (!near) for (let dy = -2; dy <= 2 && !near; dy += 1) for (let dx = -2; dx <= 2; dx += 1) if (keep[i + dy * w + dx]) { near = 1; break; }
    if (near) { out[i] = wgt[i]; if (out[i] >= 0.5) area += 1; }
  }
  return { weights: out, base, baseC, area, tol };
}

// L' = L + lift*(Lt - Lb): the garment moves toward the target lightness but keeps all of its folds and highlights;
// (a,b) are scaled to the target chroma and rotated to the target hue, with the picture's own hue wobble halved.
export function apply(raw, analysis, hex, opts = {}) {
  const out = Buffer.from(raw); const tgt = hexToOklab(hex); const { base, weights } = analysis;
  const bh = Math.atan2(base[2], base[1]), th = Math.atan2(tgt[2], tgt[1]); const bC = Math.hypot(base[1], base[2]), tC = Math.hypot(tgt[1], tgt[2]);
  const lift = opts.lift ?? 0.75; const gain = tC / Math.max(bC, 0.02);
  for (let i = 0; i < weights.length; i += 1) {
    const wv = weights[i]; if (wv <= 0.003) continue; const p = i * 4;
    const [L, a, b] = toOklab(raw[p], raw[p + 1], raw[p + 2]); const C = Math.hypot(a, b), H = Math.atan2(b, a);
    const L2 = Math.max(0, Math.min(1, L + lift * (tgt[0] - base[0]))); const C2 = Math.min(0.32, C * Math.min(gain, 3));
    const H2 = th + Math.atan2(Math.sin(H - bh), Math.cos(H - bh)) * 0.5;
    const [r, g, bl] = fromOklab(L2, C2 * Math.cos(H2), C2 * Math.sin(H2));
    out[p] = Math.round(raw[p] + (r - raw[p]) * wv); out[p + 1] = Math.round(raw[p + 1] + (g - raw[p + 1]) * wv); out[p + 2] = Math.round(raw[p + 2] + (bl - raw[p + 2]) * wv);
  }
  return out;
}

// Compatibility with compile.mjs (looks without prepared colours).
export async function recolour() { return { pixels: 0 }; }

// A transparent colour patch of one material: the recoloured pixel (rgb) with the soft mask as alpha. Drawn over the complete
// picture it reproduces apply() exactly (straight alpha-over), and it can only touch pixels inside that look's own mask.
export function patchOf(raw, analysis, hex, opts = {}) {
  const full = apply(raw, analysis, hex, opts); const out = Buffer.alloc(raw.length); const { weights } = analysis;
  for (let i = 0; i < weights.length; i += 1) {
    const wv = weights[i]; if (wv <= 0.003) continue; const p = i * 4;
    // Solve over(patch, base) == full for the straight colour of the patch at alpha wv.
    for (let c = 0; c < 3; c += 1) out[p + c] = Math.max(0, Math.min(255, Math.round(raw[p + c] + (full[p + c] - raw[p + c]) / wv)));
    out[p + 3] = Math.max(1, Math.min(255, Math.round(wv * 255)));
  }
  return out;
}

// Hue-angle membership for materials whose shading spans a wide lightness range (scarves, coloured hair) and a lightness
// membership for dark hair: both measured on this picture, skin excluded, connected components only.
//   hint: { zone, coreZone, skin:[L,a,b], mode: "hue" | "dark", minArea, hueTol }
export function analyseMaterial(raw, w, h, hint) {
  const [zx0, zy0, zx1, zy1] = hint.zone; const [cx0, cy0, cx1, cy1] = hint.coreZone || hint.zone; const skin = hint.skin;
  const skinHue = Math.atan2(skin[2], skin[1]); const hueDiff = (p, q) => { let d = Math.abs(p - q); return d > Math.PI ? 2 * Math.PI - d : d; };
  const lab = new Float32Array(w * h * 3); const bins = new Float32Array(120); const binMembers = Array.from({ length: 120 }, () => []);
  const darkMode = hint.mode === "dark"; const members = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = y * w + x; const p = i * 4; if (raw[p + 3] < 250) continue;
    const [L, a, b] = toOklab(raw[p], raw[p + 1], raw[p + 2]); lab[i * 3] = L; lab[i * 3 + 1] = a; lab[i * 3 + 2] = b;
    if (x < cx0 * w || x > cx1 * w || y < cy0 * h || y > cy1 * h) continue;
    const C = Math.hypot(a, b);
    if (darkMode) { if (L < 0.4 && C < 0.07) members.push(i); continue; }
    if (C < 0.055 || L < 0.22 || L > 0.92) continue; const H = Math.atan2(b, a);
    if (hueDiff(H, skinHue) < 0.16) continue; // too close to the skin's hue: never a core pixel
    const bin = Math.floor(((H + Math.PI) / (2 * Math.PI)) * 120) % 120; bins[bin] += 1; binMembers[bin].push(i);
  }
  const wgt = new Float32Array(w * h); let base, baseH = 0;
  if (darkMode) {
    if (members.length < 600) return null; const Ls = members.map((i) => lab[i * 3]).sort((p, q) => p - q);
    base = [Ls[Ls.length >> 1], 0, 0]; const maxL = Math.min(0.46, base[0] + 0.14);
    for (let y = Math.floor(zy0 * h); y < Math.min(h, Math.ceil(zy1 * h)); y += 1) for (let x = Math.floor(zx0 * w); x < Math.min(w, Math.ceil(zx1 * w)); x += 1) {
      const i = y * w + x; if (raw[i * 4 + 3] < 250) continue; const L = lab[i * 3], C = Math.hypot(lab[i * 3 + 1], lab[i * 3 + 2]);
      if (C > 0.085) continue; wgt[i] = 1 - smooth(maxL - 0.05, maxL + 0.04, L);
    }
  } else {
    let best = 0; for (let b = 1; b < 119; b += 1) { const s = bins[b - 1] + bins[b] + bins[b + 1]; if (s > bins[best] + (bins[best - 1] || 0) + (bins[best + 1] || 0)) best = b; }
    const near = [best - 1, best, best + 1].flatMap((b) => binMembers[(b + 120) % 120]); if (near.length < 500) return null;
    const med = (arr) => { arr.sort((p, q) => p - q); return arr[arr.length >> 1]; };
    base = [med(near.map((i) => lab[i * 3])), med(near.map((i) => lab[i * 3 + 1])), med(near.map((i) => lab[i * 3 + 2]))]; baseH = Math.atan2(base[2], base[1]);
    if (hueDiff(baseH, skinHue) < 0.16) return null;
    const tol = hint.hueTol ?? 0.2;
    for (let y = Math.floor(zy0 * h); y < Math.min(h, Math.ceil(zy1 * h)); y += 1) for (let x = Math.floor(zx0 * w); x < Math.min(w, Math.ceil(zx1 * w)); x += 1) {
      const i = y * w + x; if (raw[i * 4 + 3] < 250) continue; const L = lab[i * 3], a = lab[i * 3 + 1], b = lab[i * 3 + 2]; const C = Math.hypot(a, b); if (C < 0.035 || L < 0.12) continue;
      const H = Math.atan2(b, a); const dBase = hueDiff(H, baseH); if (dBase > tol + 0.1 || dBase >= hueDiff(H, skinHue)) continue;
      wgt[i] = (1 - smooth(tol - 0.05, tol + 0.08, dBase)) * smooth(0.03, 0.06, C);
    }
  }
  // Connected components only (same rule as analyse()).
  const seen = new Uint8Array(w * h), keep = new Uint8Array(w * h); const stack = [];
  for (let s = 0; s < w * h; s += 1) {
    if (seen[s] || wgt[s] < 0.5) continue; const comp = []; stack.push(s); seen[s] = 1;
    while (stack.length) { const i = stack.pop(); comp.push(i); const x = i % w; for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= w * h || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue; if (!seen[j] && wgt[j] >= 0.5) { seen[j] = 1; stack.push(j); } } }
    if (comp.length >= Math.max(600, (hint.minArea ?? 0.003) * w * h)) for (const i of comp) keep[i] = 1;
  }
  const out = new Float32Array(w * h); let area = 0;
  for (let y = 2; y < h - 2; y += 1) for (let x = 2; x < w - 2; x += 1) {
    const i = y * w + x; if (!wgt[i]) continue; let near = keep[i];
    if (!near) for (let dy = -2; dy <= 2 && !near; dy += 1) for (let dx = -2; dx <= 2; dx += 1) if (keep[i + dy * w + dx]) { near = 1; break; }
    if (near) { out[i] = wgt[i]; if (out[i] >= 0.5) area += 1; }
  }
  return { weights: out, base, baseC: Math.hypot(base[1], base[2]), area, skinHue, baseHue: baseH };
}
