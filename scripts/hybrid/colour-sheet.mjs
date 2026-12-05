// Review sheet of material patches composited on their look: node scripts/hybrid/colour-sheet.mjs out.png char[:look[:field]] ...
// Rows: the look, then one tile per colour (garment, scarf and hair rows when present), plus a row of two materials together.
import sharp from "sharp"; import fs from "fs";
const c = JSON.parse(fs.readFileSync(new URL("./colours.json", import.meta.url)));
const m = eval("(()=>{const globalThis={};" + fs.readFileSync("assets/avatar-v2/hybrid-manifest.js", "utf8") + ";return globalThis.AcademicArenaHybridManifest})()");
const [out, ...want] = process.argv.slice(2); const T = Number(process.env.T || 200); const rows = [];
for (const w of want) { const [ch, id, field] = w.split(":"); for (const [lid, e] of Object.entries(c[ch] || {})) { if (id && id !== lid) continue; for (const [f, mat] of Object.entries(e.materials || {})) { if (field && field !== f) continue; rows.push([ch, lid, f, mat]); } } }
const tiles = [];
for (let r = 0; r < rows.length; r += 1) {
  const [ch, lid, f, mat] = rows[r]; const look = m.characters[ch].looks.find((l) => l.id === lid);
  const list = [[look.image], ...Object.values(mat.targets).map((t) => [look.image, t.image])];
  for (let i = 0; i < list.length; i += 1) {
    let img = sharp("assets/" + list[i][0]); const buf = await img.ensureAlpha().png().toBuffer();
    const comp = list[i][1] ? await sharp(buf).composite([{ input: await sharp("assets/" + list[i][1]).resize((await sharp(buf).metadata()).width).png().toBuffer() }]).png().toBuffer() : buf;
    tiles.push({ input: await sharp(comp).resize(T, T, { fit: "contain" }).flatten({ background: "#e8ecf2" }).png().toBuffer(), left: i * T, top: r * T });
  }
}
await sharp({ create: { width: 6 * T, height: rows.length * T, channels: 3, background: "#fff" } }).composite(tiles).png().toFile(out); console.log(rows.map((r) => r[0] + "/" + r[1] + "/" + r[2]).join(" "));
