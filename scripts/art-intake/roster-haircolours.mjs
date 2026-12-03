#!/usr/bin/env node
// Hair colourways for roster characters (one illustration each): the
// character's own hair and each head-swap style's hair are recoloured (canvas
// hairRecolour: the head zone minus skin near a cheek sample, minus the face
// core except a connected fringe, minus strongly coloured beads and earrings,
// plus same-colour hair that carries on below; OKLab shading kept) and shipped
// as hair-only overlays.
// Writes art-intake/roster-171/overlays/<key>/haircolor-<c>.png (own hair) and
// hair-<style>.<c>.png (a style: its head over the body, so the hair that
// carries on below the head zone takes the colour too).
//   node scripts/art-intake/roster-haircolours.mjs <key> [key ...]
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { EYES, geometry, SCARF } from "./roster-geometry.mjs";
import { STYLES, STYLES_HELD } from "./roster-accepted.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171/overlays");
await import("../../assets/avatar-v2/catalog.js"); await import("../../assets/avatar-v2/render.js");
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/illustrated.js");
const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
// Natural range, black to copper. Golden and silver were tried (sheet
// 2026-12-03): light targets show every small leak (a book, a strap, brows),
// so they are not shipped. The character's own colour (or one too near it)
// is skipped.
export const HAIR_COLOURS = ["h01", "h03", "h04", "h05", "h06", "h07"];
const hex = (c) => C.palettes.hairColors[c][1];
export const hairColourways = (native) => HAIR_COLOURS.filter((c) => c !== native && !(["h01", "h02"].includes(c) && ["h01", "h02"].includes(native))).slice(0, 5);
// Beards and stubble keep their own colour (the lower face is never hair;
// Tobi's full beard reaches further). Inside the face outline only the band
// above the eyes (brows, a fringe) of the hair's colour takes the colour.
export const BEARDED = ["tobi", "rami", "hassan", "kofi", "tariq", "zein", "malek"];
// Per-character options where the automatic ones need help.
export const HAIR_OPTS = {
  // Ari's hair is a close crop: the black turtleneck below is not hair.
  ari: { below: 0 },
  // Dina's fringe covers her brows: the fringe takes the colour.
  dina: { browBand: null },
  // Kofi's backpack strap is the colour of his locs.
  kofi: { notIn: [{ x0: 165, y0: 165, x1: 196, y1: 260 }, { x0: 100, y0: 150, x1: 140, y1: 270 }] },
  // Leo's bucket hat (crown, band and brim underside) keeps its colour.
  leo: { keepLike: [[190, 25], [150, 45], [235, 45], [112, 95]] },
};
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas();
  for (const key of process.argv.slice(2)) {
    if (SCARF.includes(key)) continue;
    const g = geometry(key); const native = I.nativeLook(key);
    const out = path.join(IN, key); mkdirSync(out, { recursive: true });
    const jobs = [["haircolor", dataUrl(path.join(root, "assets/characters", `${key}-3d.png`))]];
    for (const [f, v] of STYLES[key] || []) if (f === "hair" && !STYLES_HELD[`${key}/hair.${v}`] && existsSync(path.join(out, `hair-${v}.png`))) jobs.push([`hair-${v}.`, await cv.call("compose", [dataUrl(path.join(out, "body.png")), dataUrl(path.join(out, `hair-${v}.png`))], 418, 418)]);
    const z = { cx: g.mx, cy: g.my - 0.55 * g.d, rx: 2.3 * g.d, ry: 1.75 * g.d };
    const [[x1, y1], [x2, y2]] = EYES[key];
    const opts = { zone: z, face: g.face, cheek: [Math.round(g.mx), Math.round(g.my + 0.55 * g.d)], below: Math.round(g.chin + 3.5 * g.d),
      eyes: [[x1, y1], [x2, y2]].map(([cx, cy]) => ({ cx, cy, rx: 0.45 * g.d, ry: 0.22 * g.d })),
      faceTop: { line: [x1, y1, x2, y2], off: 0.25 * g.d }, browBand: { face: { ...g.face, rx: g.face.rx * 1.05, ry: g.face.ry }, from: 0.6 * g.d, to: 0.15 * g.d }, sideX: 0.75 * g.d, upper: BEARDED.includes(key) ? Math.round(g.my + 0.45 * g.d) : 1e9, beard: BEARDED.includes(key) ? { ...g.face, rx: g.face.rx * (key === "tobi" ? 1.4 : 1.12), ry: g.face.ry * (key === "tobi" ? 1.3 : 1.15) } : null, ...(HAIR_OPTS[key] || {}) };
    for (const [prefix, src] of jobs) {
      for (const colour of hairColourways(native.hairColor)) {
        const r = await cv.call("hairRecolour", src, { ...opts, target: hex(colour), contrast: 1, below: opts.below });
        writeDataUrl(path.join(out, prefix === "haircolor" ? `haircolor-${colour}.png` : `${prefix}${colour}.png`), r.png);
      }
      console.log(`${key} ${prefix}`);
    }
  }
  await cv.close();
}
