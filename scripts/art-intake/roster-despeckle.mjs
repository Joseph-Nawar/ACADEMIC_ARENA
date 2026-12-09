// Drops disconnected extraction fragments from a character's hair layers and
// bodies (canvas.mjs despeckle). Run after roster-bodies.mjs / roster-styles.mjs:
//   node scripts/art-intake/roster-despeckle.mjs <key...>
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const IN = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../art-intake/roster-171");

const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const dir = path.join(IN, "overlays", key);
  for (const f of readdirSync(dir).filter((n) => /^(hair-[a-z]+(\.h\d+)?|body|head|neck-(headphones|medal)|top-[a-z]+(\.c\d+)?)\.png$/u.test(n))) {
    const r = await cv.call("despeckle", dataUrl(path.join(dir, f)), { frac: 0, minPx: 120, bridge: 1 });
    if (r.removed) { writeDataUrl(path.join(dir, f), r.url); console.log(`${key}/${f}: ${r.removed} px`); }
  }
}
await cv.close();
