import path from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const s = await serve(root);
const b = await chromium.launch();
const checker = "background:repeating-conic-gradient(#e8e8e8 0 25%,#fff 0 50%) 0/16px 16px";
for (const k of process.argv.slice(2)) {
  const q = await b.newPage({ viewport: { width: 1100, height: 830 } });
  await q.goto(`${s.url}/test-results/`).catch(() => {});
  await q.setContent(`<body style="margin:0;display:flex;gap:6px;${checker}"><img src="${s.url}/assets/characters/${k}-ink.png" style="height:823px"><img src="${s.url}/assets/characters/${k}-3d.png" style="height:418px;align-self:flex-end"></body>`);
  await q.waitForLoadState("networkidle");
  await q.screenshot({ path: path.join(root, `test-results/prod-art/closeup-${k}.png`) });
}
await b.close(); s.close();
