#!/usr/bin/env node
// Writes the files the consolidated artwork request refers to:
//   art-intake/reference-package/07-fitted-requests/
// Omar 3D (the first slot template): the original, and for each editable
// region an edit mask (white = may change), a protected mask, the erased
// image and a magenta guide for ChatGPT's selection brush.
//   node scripts/art-intake/request-kit.mjs
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.join(root, "art-intake/reference-package/07-fitted-requests"); mkdirSync(out, { recursive: true });
const slots = path.join(root, "art-intake/interchange/omar-3d/layers");
const original = dataUrl(path.join(root, "assets/characters/omar-3d.png"));
const cv = await openCanvas();
copyFileSync(path.join(root, "assets/characters/omar-3d.png"), path.join(out, "omar-3d.png"));
// Regions: hair slot, outfit slot, face core (for glasses: changes allowed
// only inside the face core), and the cape region (outfit slot plus the
// space behind the shoulders, where a cape may extend beyond the figure).
const regions = {
  hair: dataUrl(path.join(slots, "slot-hair.mask.png")),
  outfit: dataUrl(path.join(slots, "slot-outfit.mask.png")),
  face: dataUrl(path.join(slots, "slot-face.mask.png")),
  cape: await cv.call("slotMask", 418, 418, { below: 0.3, notFace: { cx: 0.51, cy: 0.237, rx: 0.106, ry: 0.104, p: 3 } }),
};
for (const [name, mask] of Object.entries(regions)) {
  writeDataUrl(path.join(out, `omar-3d.${name}.edit-mask.png`), mask);
  writeDataUrl(path.join(out, `omar-3d.${name}.protected-mask.png`), await cv.call("protectedMask", original, mask));
  const { hole, guide } = await cv.call("editKit", original, mask);
  writeDataUrl(path.join(out, `omar-3d.${name}.erased.png`), hole);
  writeDataUrl(path.join(out, `omar-3d.${name}.guide.png`), guide);
}
await cv.close();
writeFileSync(path.join(out, "README.md"), "Files for docs/design/artwork-request-2.md. Upload omar-3d.png into the ChatGPT edit; paint the selection over the magenta area of the matching *.guide.png. The masks are for the intake tool (edit --mask), not for upload.\n");
console.log(`Request kit: ${path.relative(root, out)}`);
