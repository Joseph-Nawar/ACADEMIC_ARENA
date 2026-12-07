// The one definition of the gold -> silver neutralisation (used to make the shipped file and to build the verification reference).
import { toOklab, fromOklab } from "./recolour.mjs";
export const SILVERISED = ["rana/reward-medal"];
/** In place on straight-alpha RGBA bytes. Returns the number of pixels changed. */
export function silverise(data) {
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [l, a, b] = toOklab(data[i], data[i + 1], data[i + 2]); const c = Math.hypot(a, b); const h = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
    if (c < 0.012 || h < 68 || h > 125) continue;
    const k = Math.min(1, (c - 0.012) / 0.02); // soft entry so gradient edges do not band
    const lift = 0.04 * k; const [r, g, bl] = fromOklab(Math.min(1, l + lift), a * (1 - 0.97 * k), b * (1 - 0.97 * k));
    data[i] = r; data[i + 1] = g; data[i + 2] = bl; changed += 1;
  }
  return changed;
}
