// Zoomed comparison of one original and one prepared variant (to inspect seams).
//   node scripts/art-prep/zoom.mjs <file> <layer> <out.png> [x y w h scale]
import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const [file, layer, out, ...rest] = process.argv.slice(2);
const [x, y, w, h, scale] = [0, 0, 418, 418, 2].map((d, i) => (rest[i] === undefined ? d : Number(rest[i])));
const s = await serve(root);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Math.ceil(w * scale * 2 + 20), height: Math.ceil(h * scale) } });
await p.goto(`${s.url}/package.json`);
const pane = (extra) => `<div style="position:relative;width:${w * scale}px;height:${h * scale}px;overflow:hidden;background:#f7f2e8"><div style="position:absolute;left:${-x * scale}px;top:${-y * scale}px;transform-origin:0 0;transform:scale(${scale})"><img src="${s.url}/assets/characters/${file}" style="display:block">${extra}</div></div>`;
await p.setContent(`<body style="margin:0;display:flex;gap:20px">${pane("")}${pane(`<img src="${s.url}/poc/illustrated/layers/${layer}" style="position:absolute;left:0;top:0">`)}</body>`);
await p.waitForLoadState("networkidle");
await p.screenshot({ path: path.join(root, "test-results/prod-art", out) });
await b.close();
s.close();
