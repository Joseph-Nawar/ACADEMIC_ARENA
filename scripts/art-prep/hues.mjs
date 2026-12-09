// Hue histogram of saturated opaque pixels, per image (to place recolour masks on measured clusters).
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const s = await serve(root);
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(`${s.url}/package.json`);
for (const f of process.argv.slice(2)) {
  const r = await p.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const bins = new Array(36).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      const r = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255;
      const mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb), l = (mx + mn) / 2, dd = mx - mn;
      if (dd < 0.08 || l < 0.12 || l > 0.92) continue;
      let h = mx === r ? ((gg - bb) / dd) % 6 : mx === gg ? (bb - r) / dd + 2 : (r - gg) / dd + 4;
      h = (h * 60 + 360) % 360; bins[Math.floor(h / 10)] += 1;
    }
    return bins;
  }, `${s.url}/assets/characters/${f}`);
  const total = r.reduce((a, b) => a + b, 0);
  console.log(f.padEnd(22), r.map((v, i) => v / total > 0.02 ? `${i * 10}°:${Math.round((v / total) * 100)}%` : "").filter(Boolean).join(" "));
}
await b.close(); s.close();
