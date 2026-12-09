// Shared roster geometry for the 171-candidate intake (418 px production
// canvas). Iris centres: measured in roster-fit.mjs, the rest read from
// gridded contact sheets (request-kit-3.mjs). The face core derived from them
// is the same ellipse the request masks used.
import { EYES as MEASURED } from "./roster-fit.mjs";

export const EYES = { ...MEASURED,
  youssef: [[175, 82], [217, 79]], amara: [[200, 90], [244, 79]], tariq: [[221, 64], [268, 57]], dina: [[200, 77], [243, 68]],
  amani: [[205, 88], [245, 80]], hassan: [[175, 56], [212, 52]], ines: [[188, 100], [237, 90]], sara: [[204, 74], [250, 73]] };
export const SCARF = ["habiba2", "salwa", "amani", "rana", "sara"];

export function geometry(key) {
  const [[x1, y1], [x2, y2]] = EYES[key];
  const d = Math.hypot(x2 - x1, y2 - y1); const mx = (x1 + x2) / 2; const my = (y1 + y2) / 2;
  const face = { cx: mx, cy: my + 0.38 * d, rx: 1.1 * d, ry: 1.12 * d };
  return { d, mx, my, face, chin: face.cy + face.ry };
}
