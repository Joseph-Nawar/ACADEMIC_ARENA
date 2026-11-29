#!/usr/bin/env node
// Prints the actual wearable options per illustrated character and category,
// computed from the shipped manifest through the renderer's own fit() (so the
// matrix cannot claim more than the studio offers). Markdown on stdout.
//   node scripts/art-intake/compat-matrix.mjs
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/illustrated.js");
const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const cols = [["hair", "Hair"], ["hairColor", "Hair col."], ["top", "Outfit"], ["topColor", "Outfit col."], ["headwear", "Headwear"], ["headwearColor", "Head col."], ["glasses", "Glasses"], ["earrings", "Earrings"], ["neck", "Neck"], ["back", "Back"], ["backdrop", "Scenes"], ["sticker", "Badges/frames"]];
const rows = [];
let total = 0;
for (const key of C.bases) {
  const native = { ...C.normalizeForRender(C.DEFAULT_CONFIG), ...I.nativeLook(key), character: key };
  const cells = cols.map(([field]) => {
    const values = C.fields[field].values.filter((v) => v !== "none");
    // Colour counts are for the character's own item (the most common case).
    const ok = values.filter((v) => I.available(key, field, v, native));
    const other = field === "headwear" ? values.filter((v) => I.fit(key, field, v, native) === "hairstyle").length : 0;
    total += ok.length;
    return ok.length + (other ? ` (+${other} other hair)` : "");
  });
  rows.push(`| ${key} | ${cells.join(" | ")} |`);
}
console.log(`| Character | ${cols.map(([, l]) => l).join(" | ")} |\n|---|${cols.map(() => "---").join("|")}|\n${rows.join("\n")}`);
