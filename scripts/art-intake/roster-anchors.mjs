#!/usr/bin/env node
// Finds each 3D character's eye centres (the two largest sclera blobs in the
// head area) so fitted accessories can be transferred from Omar by an offline
// similarity transform. Estimates only: every fit is inspected visually.
//   node scripts/art-intake/roster-anchors.mjs [key ...]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import "../../assets/avatar-v2/catalog.js";

const root = path.resolve(import.meta.dirname, "../..");
const C = globalThis.AcademicArenaAvatarCatalog;
const registry = JSON.parse(readFileSync(path.join(root, "art-intake/registry.json"), "utf8"));
export async function anchors(keys) {
  const browser = await chromium.launch(); const page = await browser.newPage(); const out = {};
  for (const key of keys) {
    const p = registry[key]?.families?.cartoon3d?.portrait || { cx: 209, cy: 145, size: 262 };
    const src = `data:image/png;base64,${readFileSync(path.join(root, "assets/characters", `${key}-3d.png`)).toString("base64")}`;
    out[key] = await page.evaluate(async ([src, p]) => {
      const i = new Image(); i.src = src; await i.decode(); const W = i.width; const H = i.height;
      const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, W, H).data;
      // Head area: the upper part of the portrait window.
      const x0 = Math.max(0, Math.round(p.cx - p.size * 0.3)); const x1 = Math.min(W - 1, Math.round(p.cx + p.size * 0.3));
      const y0 = Math.max(0, Math.round(p.cy - p.size * 0.42)); const y1 = Math.min(H - 1, Math.round(p.cy + p.size * 0.05));
      const m = new Uint8Array(W * H);
      for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const k = (y * W + x) * 4; const lum = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]; const ch = Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]); if (d[k + 3] > 240 && lum > 185 && ch < 40) m[y * W + x] = 1; }
      const seen = new Uint8Array(W * H); const blobs = [];
      for (let s = 0; s < W * H; s += 1) { if (!m[s] || seen[s]) continue; const st = [s]; seen[s] = 1; let n = 0, sx = 0, sy = 0, minx = W, maxx = 0, miny = H, maxy = 0;
        while (st.length) { const q = st.pop(); n += 1; const x = q % W; const y = (q / W) | 0; sx += x; sy += y; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); for (const r of [q - 1, q + 1, q - W, q + W]) if (r >= 0 && r < W * H && m[r] && !seen[r]) { seen[r] = 1; st.push(r); } }
        // Sclera blobs are compact (teeth are wide and low; glasses glints are thin).
        if (n >= 6 && maxx - minx < 40 && maxy - miny < 24) blobs.push({ x: sx / n, y: sy / n, n, w: maxx - minx + 1, h: maxy - miny + 1 }); }
      // Best pair: similar height, plausible spacing, largest combined size.
      let best = null;
      for (let a = 0; a < blobs.length; a += 1) for (let b = a + 1; b < blobs.length; b += 1) {
        const [l, r] = blobs[a].x < blobs[b].x ? [blobs[a], blobs[b]] : [blobs[b], blobs[a]]; const dx = r.x - l.x; const dy = r.y - l.y;
        if (dx < 18 || dx > 70 || Math.abs(dy) > dx * 0.35) continue;
        const score = Math.min(l.n, r.n) * 2 + l.n + r.n - Math.abs(dy) * 2;
        if (!best || score > best.score) best = { left: [+l.x.toFixed(1), +l.y.toFixed(1)], right: [+r.x.toFixed(1), +r.y.toFixed(1)], sizes: [l.n, r.n], score };
      }
      return best;
    }, [src, p]);
  }
  await browser.close(); return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : C.bases;
  const result = await anchors(keys);
  for (const [k, v] of Object.entries(result)) console.log(k.padEnd(8), v ? `${v.left} | ${v.right}  sizes ${v.sizes}` : "no eyes found");
  writeFileSync(path.join(root, "art-intake/batch-3/roster-anchors.json"), `${JSON.stringify(result, null, 2)}\n`);
}
