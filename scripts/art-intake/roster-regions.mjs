// Per-character reward regions for the combined reward edits (pin + medal +
// cape in one image), annotated on gridded 418 px registered images
// (owner decision 2026-12-03: explicit regions, not global thresholds).
// Boxes are [x0, y0, x1, y1]. Inside the medal box only medal materials
// (navy ribbon, white stripe, silver) belong to the medal; crimson and gold
// there (the cape's clasp chain) stay with the cape.
export const COMBINED_REWARD_REGIONS = {
  jude: { medal: [222, 208, 270, 318], pin: [262, 235, 292, 265] },
  kofi: { medal: [178, 140, 245, 228], pin: [260, 178, 292, 210] },
  leo: { medal: [172, 160, 262, 398], pin: [272, 213, 302, 245] },
  mira: { medal: [210, 190, 268, 315], pin: [272, 222, 304, 252] },
  nour2: { medal: [212, 165, 258, 300], pin: [272, 212, 304, 242] },
  rami: { medal: [215, 170, 275, 310], pin: [262, 193, 294, 225] },
  amara: { medal: [225, 195, 290, 325], pin: [285, 215, 318, 245] },
  tariq: { medal: [190, 165, 260, 315], pin: [265, 210, 300, 245] },
  youssef: { medal: [185, 165, 250, 305], pin: [253, 200, 282, 230] },
};
