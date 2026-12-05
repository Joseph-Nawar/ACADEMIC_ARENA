import sharp from "sharp"; import fs from "fs";
import { analyse, apply, patchOf } from "./recolour.mjs";
sharp.cache(false);
const [file, scarfHex, garHex, scarfZone, garZone] = process.argv.slice(2);
const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const z = (s, d) => (s ? s.split(",").map(Number) : d);
let t = Date.now(); const sc = analyse(data, info.width, info.height, { hex: scarfHex, zone: z(scarfZone, [0.03, 0, 0.97, 0.62]) }); console.log("scarf analyse ms", Date.now() - t, sc && sc.area);
t = Date.now(); const ga = analyse(data, info.width, info.height, { hex: garHex, zone: z(garZone, [0.03, 0.3, 0.97, 1]) }); console.log("garment analyse ms", Date.now() - t, ga && ga.area);
let overlap = 0; for (let i = 0; i < sc.weights.length; i += 1) if (sc.weights[i] > 0.5 && ga.weights[i] > 0.5) overlap += 1; console.log("overlap px", overlap);
t = Date.now(); const full = apply(data, sc, "#2E4A7D"); console.log("client-side apply ms (one material)", Date.now() - t);
const raw = { raw: { width: info.width, height: info.height, channels: 4 } };
const pS = patchOf(data, sc, "#2E4A7D"); const pG = patchOf(data, ga, "#6E3E6E");
await sharp(pS, raw).webp({ quality: 80, alphaQuality: 100, effort: 6 }).toFile("/private/tmp/claude-501/s/657295474088/scratchpad/pS.webp");
await sharp(pG, raw).webp({ quality: 80, alphaQuality: 100, effort: 6 }).toFile("/private/tmp/claude-501/s/657295474088/scratchpad/pG.webp");
console.log("patch KB scarf", (fs.statSync("/private/tmp/claude-501/s/657295474088/scratchpad/pS.webp").size / 1024).toFixed(0), "garment", (fs.statSync("/private/tmp/claude-501/s/657295474088/scratchpad/pG.webp").size / 1024).toFixed(0), "| complete image", (fs.statSync(file).size / 1024).toFixed(0));
// Fidelity: over(patch, base) vs apply()
const comp = await sharp(data, raw).composite([{ input: pS, raw: raw.raw }]).raw().toBuffer(); let max = 0, sum = 0, n = 0;
for (let i = 0; i < data.length; i += 4) if (sc.weights[i / 4] > 0.003) { for (let c = 0; c < 3; c += 1) { const d = Math.abs(comp[i + c] - full[i + c]); max = Math.max(max, d); sum += d; n += 1; } }
console.log("composite vs direct recolour: max", max, "mean", (sum / n).toFixed(2));
// Both materials together, independent
const both = await sharp(data, raw).composite([{ input: pS, raw: raw.raw }, { input: pG, raw: raw.raw }]).png().toBuffer();
await sharp(both).flatten({ background: "#e8ecf2" }).resize(600, 600).png().toFile("/private/tmp/claude-501/s/657295474088/scratchpad/both.png");
