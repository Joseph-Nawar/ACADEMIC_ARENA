#!/usr/bin/env node
// OFFLINE artwork preparation (never runs in the app). Produces garment
// colourway layers for the original production illustrations: for each
// material region (a measured hue cluster, optionally gated by saturation,
// lightness and include/exclude zones) it writes a transparent PNG holding
// ONLY that garment's pixels in the new colour. The original ink lines,
// folds, paper grain and 3D shading are kept because only hue and saturation
// move; lightness keeps its structure around the material's own mean.
//
//   node scripts/art-prep/recolor.mjs            (writes poc/illustrated/)
//
// Runs Chromium canvas locally (deterministic); no network, no packages.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";
import { MATERIALS, COLORWAYS } from "./materials.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.join(root, "poc", "illustrated", "layers");
mkdirSync(out, { recursive: true });
const s = await serve(root);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${s.url}/package.json`);

const manifest = [];
for (const material of MATERIALS) {
  for (const file of material.files) {
    for (const colorway of material.colorways) {
      const target = COLORWAYS[colorway];
      const result = await page.evaluate(async ({ src, region, target }) => {
        const img = new Image(); img.src = src; await img.decode();
        const W = img.width; const H = img.height;
        const c = document.createElement("canvas"); c.width = W; c.height = H;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const im = g.getImageData(0, 0, W, H); const d = im.data;
        const hsl = (r, gg, b) => {
          r /= 255; gg /= 255; b /= 255;
          const mx = Math.max(r, gg, b); const mn = Math.min(r, gg, b); const l = (mx + mn) / 2; const dd = mx - mn;
          if (!dd) return [0, 0, l];
          const sat = dd / (1 - Math.abs(2 * l - 1));
          let h = mx === r ? ((gg - b) / dd) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4;
          return [(h * 60 + 360) % 360, sat, l];
        };
        const rgb = (h, sat, l) => {
          const k = (n) => (n + h / 30) % 12; const a = sat * Math.min(l, 1 - l);
          const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
          return [f(0) * 255, f(8) * 255, f(4) * 255];
        };
        const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
        const hueDist = (a, b) => { const x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; };
        const inZone = (x, y, z) => {
          const nx = x / W; const ny = y / H;
          if (z.ellipse) { const [cx, cy, rx, ry] = z.ellipse; return ((nx - cx) / rx) ** 2 + ((ny - cy) / ry) ** 2 <= 1; }
          const [x0, y0, x1, y1] = z.box; return nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1;
        };
        // Line-art-bounded regions (ink family): flood fill from a seed,
        // stopping at dark ink lines, marks an exact enclosed region (a face).
        const fills = new Uint8Array(W * H);
        for (const z of (region.exclude || []).filter((zone) => zone.fill)) {
          const stop = z.stopL ?? 0.22;
          const lightAt = (p) => (Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) + Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) / 510;
          // Edge-aware variant (3D renders have no ink lines): grow only across
          // small colour steps and within a colour distance of the seed, so a
          // smooth blush joins the face but the sharp scarf edge stops it.
          const seed = Math.round(z.fill[1] * H) * W + Math.round(z.fill[0] * W);
          const dist = (a, b) => Math.hypot(d[a * 4] - d[b * 4], d[a * 4 + 1] - d[b * 4 + 1], d[a * 4 + 2] - d[b * 4 + 2]);
          const stack = [[seed, seed]];
          while (stack.length) {
            const [p, from] = stack.pop();
            if (p < 0 || p >= W * H || fills[p] || d[p * 4 + 3] < 8) continue;
            if (z.edge ? (dist(p, from) > z.edge || dist(p, seed) > (z.reach ?? 120)) : lightAt(p) < stop) continue;
            fills[p] = 1;
            const x = p % W;
            if (x > 0) stack.push([p - 1, p]);
            if (x < W - 1) stack.push([p + 1, p]);
            stack.push([p - W, p], [p + W, p]);
          }
        }
        // Grow the filled region by 2 px so anti-aliased line edges stay untouched.
        if ((region.exclude || []).some((zone) => zone.fill)) {
          for (let pass = 0; pass < 2; pass += 1) {
            const copy = fills.slice();
            for (let p = W; p < W * H - W; p += 1) if (!copy[p] && (copy[p - 1] || copy[p + 1] || copy[p - W] || copy[p + W])) fills[p] = 1;
          }
        }
        const member = (x, y, h, sat, l, a) => {
          if (fills[y * W + x]) return 0;
          if (a < 8) return 0;
          const r = region;
          let m = 1 - smooth(r.hueWidth, r.hueWidth + r.hueSoft, hueDist(h, r.hue));
          m *= smooth(r.satMin - 0.06, r.satMin + 0.04, sat);
          m *= smooth(r.lMin - 0.04, r.lMin + 0.03, l) * (1 - smooth(r.lMax - 0.03, r.lMax + 0.04, l));
          if (r.include && !r.include.some((z) => inZone(x, y, z))) return 0;
          if (r.exclude && r.exclude.some((z) => !z.fill && inZone(x, y, z))) return 0;
          return m;
        };
        // Pass 1: the material's own mean saturation and lightness.
        let ws = 0; let ss = 0; let ls = 0;
        const H3 = new Float32Array(W * H * 3); const M = new Float32Array(W * H);
        for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
          const i = (y * W + x) * 4; const [h, sat, l] = hsl(d[i], d[i + 1], d[i + 2]);
          H3.set([h, sat, l], (y * W + x) * 3);
          const m = member(x, y, h, sat, l, d[i + 3]); M[y * W + x] = m;
          ws += m; ss += m * sat; ls += m * l;
        }
        const meanS = ss / ws; const meanL = ls / ws;
        // Pass 2: the colourway layer (only garment pixels; the rest transparent).
        const o = g.createImageData(W, H); const od = o.data;
        for (let p = 0; p < W * H; p += 1) {
          const m = M[p]; if (m <= 0.01) continue;
          const sat0 = H3[p * 3 + 1]; const l0 = H3[p * 3 + 2];
          const sat = Math.max(0, Math.min(1, target.s * (sat0 / meanS) ** 0.6));
          const l = Math.max(0, Math.min(1, target.l + (l0 - meanL) * target.contrast));
          const [r, gg, b] = rgb(target.h, sat, l);
          od.set([r, gg, b, Math.round(m * d[p * 4 + 3])], p * 4);
        }
        g.putImageData(o, 0, 0);
        const png = c.toDataURL("image/png");
        // The region mask itself (white = garment), for offline inpainting or
        // illustration of new garments in exact registration with the base.
        const mk = g.createImageData(W, H);
        for (let p = 0; p < W * H; p += 1) { const v = Math.round(M[p] * 255); mk.data.set([v, v, v, 255], p * 4); }
        g.putImageData(mk, 0, 0);
        return { png, mask: c.toDataURL("image/png"), coverage: ws / (W * H), meanS, meanL, W, H };
      }, { src: `${s.url}/assets/characters/${file}`, region: material.region(file), target });
      const name = `${file.replace(/\.(png|jpg)$/u, "")}.${material.id}.${colorway}.png`;
      writeFileSync(path.join(out, name), Buffer.from(result.png.split(",")[1], "base64"));
      const maskName = `${file.replace(/\.(png|jpg)$/u, "")}.${material.id}.mask.png`;
      mkdirSync(path.join(out, "..", "masks"), { recursive: true });
      writeFileSync(path.join(out, "..", "masks", maskName), Buffer.from(result.mask.split(",")[1], "base64"));
      manifest.push({ file, material: material.id, colorway, layer: `layers/${name}`, coverage: Number(result.coverage.toFixed(4)), size: [result.W, result.H] });
      console.log(`${name.padEnd(48)} coverage ${(result.coverage * 100).toFixed(1)}%`);
    }
  }
}
writeFileSync(path.join(root, "poc", "illustrated", "manifest.json"), JSON.stringify(manifest, null, 2));
await browser.close();
s.close();
