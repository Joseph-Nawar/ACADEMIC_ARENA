// Review sheet of garment colour variants: node scripts/hybrid/colour-sheet.mjs out.png char[:look] ...
import sharp from "sharp"; import fs from "fs";
const c = JSON.parse(fs.readFileSync(new URL("./colours.json", import.meta.url)));
const m = eval("(()=>{const globalThis={};" + fs.readFileSync("assets/avatar-v2/hybrid-manifest.js", "utf8") + ";return globalThis.AcademicArenaHybridManifest})()");
const [out, ...want] = process.argv.slice(2); const T = Number(process.env.T || 240); const rows = [];
for (const w of want) { const [ch, id] = w.split(":"); for (const [lid, e] of Object.entries(c[ch] || {})) { if (id && id !== lid) continue; if (e.rejected) continue; rows.push([ch, lid, e]); } }
const tiles = [];
for (let r = 0; r < rows.length; r += 1) {
  const [ch, lid, e] = rows[r]; const look = m.characters[ch].looks.find((l) => l.id === lid);
  const files = [look.image, ...Object.values(e.targets).map((t) => t.image)];
  for (let i = 0; i < files.length; i += 1) tiles.push({ input: await sharp("assets/" + files[i]).resize(T, T, { fit: "contain" }).flatten({ background: "#e8ecf2" }).png().toBuffer(), left: i * T, top: r * T });
}
await sharp({ create: { width: 6 * T, height: rows.length * T, channels: 3, background: "#fff" } }).composite(tiles).png().toFile(out); console.log(rows.map((r) => r[0] + "/" + r[1]).join(" "));
