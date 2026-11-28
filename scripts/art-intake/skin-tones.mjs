#!/usr/bin/env node
// Estimates each character's skin tone from its 3D portrait (median of
// skin-hued pixels in the face area) and maps it to the V2 skin palette
// (s01 light … s12 deep) and the cast plan's T1–T8 scale. An estimate for the
// representation audit; lighting varies, so read it alongside the images.
//   node scripts/art-intake/skin-tones.mjs key[:dir] ...
import path from "node:path";
import { chromium } from "playwright";
import "../../assets/avatar-v2/catalog.js";
import { dataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const skin = globalThis.AcademicArenaAvatarCatalog.palettes.skin;
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
export async function skinTones(entries) {
  const browser = await chromium.launch(); const page = await browser.newPage(); const out = [];
  for (const { key, file } of entries) {
    const rgb = await page.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height;
      const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; const px = [];
      // Face area of the production portrait window (centre column, upper middle).
      for (let y = Math.round(i.height * 0.3); y < i.height * 0.62; y += 1) for (let x = Math.round(i.width * 0.3); x < i.width * 0.7; x += 1) {
        const k = (y * i.width + x) * 4; const r = d[k] / 255; const gg = d[k + 1] / 255; const b = d[k + 2] / 255;
        const mx = Math.max(r, gg, b); const mn = Math.min(r, gg, b); const l = (mx + mn) / 2; const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
        let h = mx === mn ? 0 : mx === r ? ((gg - b) / (mx - mn)) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; h = (h * 60 + 360) % 360;
        if (h >= 8 && h <= 40 && s > 0.22 && s < 0.85 && l > 0.15 && l < 0.85) px.push([d[k], d[k + 1], d[k + 2]]);
      }
      px.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
      return px.length ? px[Math.floor(px.length / 2)] : null;
    }, dataUrl(file));
    if (!rgb) { out.push({ key, tone: null }); continue; }
    const l = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    const index = skin.map((hex, n) => [Math.abs(lum(hex) - l), n]).sort((a, b) => a[0] - b[0])[0][1];
    out.push({ key, rgb, palette: `s${String(index + 1).padStart(2, "0")}`, T: Math.min(8, Math.ceil(((index + 1) * 8) / 12)) });
  }
  await browser.close(); return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const entries = process.argv.slice(2).map((arg) => { const [key, dir] = arg.split(":"); return { key, file: path.join(root, dir || "assets/characters", `${key}-3d-face.jpg`) }; });
  for (const r of await skinTones(entries)) console.log(`${r.key.padEnd(8)} ${r.palette ?? "?"}  T${r.T ?? "?"}  rgb(${r.rgb})`);
}
