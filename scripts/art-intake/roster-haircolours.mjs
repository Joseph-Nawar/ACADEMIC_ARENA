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
import { geometry, SCARF } from "./roster-geometry.mjs";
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
// Per-character options where the automatic ones need help.
export const HAIR_OPTS = {
  // Ari's hair is a close crop: the black turtleneck below is not hair.
  ari: { below: 0 },
  // Dina's fringe reaches her brows (behind her glasses): no brow band.
  dina: { browBox: null },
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
    const opts = { zone: z, face: { ...g.face, rx: g.face.rx * 0.92, ry: g.face.ry * 0.95 }, cheek: [Math.round(g.mx), Math.round(g.my + 0.55 * g.d)], browLine: Math.round(g.my - 0.6 * g.d), faceFull: g.face,
      // Brows (and lashes) stay: a band from above the brows to the eyes.
      browBox: { x0: g.mx - 1.2 * g.d, x1: g.mx + 1.2 * g.d, y0: g.my - 0.85 * g.d, y1: g.my - 0.1 * g.d }, below: Math.round(g.chin + 3.5 * g.d), ...(HAIR_OPTS[key] || {}) };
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
