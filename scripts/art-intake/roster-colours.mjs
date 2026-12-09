// Offline colourways for the roster characters' own garments and headscarves
// (each character is one illustration). A seeded material region per item
// (canvas materialRecolor: seeds, box, OKLab tolerance) is recoloured and
// shipped as a garment-only overlay over the untouched illustration.
// Seeds and boxes were placed by inspection of assets/characters/<key>-3d.png
// (418 px canvas); every result is reviewed in the contact sheets before it
// is accepted (docs/design/roster-coverage-2026-11-29.md).
export const TOP_COLOURS = ["c13", "c06", "c10", "c08", "c15", "c02", "c11", "c14", "c16", "c05"];
export const SCARF_COLOURS = ["c13", "c06", "c09", "c15", "c08", "c14", "c11", "c02"];
// field, seeds, box, options (abTol: material tolerance; skinGuard false where
// the garment's own hue overlaps skin and the box/seeds keep it apart).
export const ROSTER_COLOURS = {
  mariam: [["topColor", [[90, 300], [340, 290], [185, 235], [215, 250]], { x0: 40, y0: 160, x1: 380, y1: 360 }, { skinC: 0.04, skinCmax: 0.12, abTol: 0.04 }]],
  tariq: [["topColor", [[90, 300], [310, 300], [190, 230]], { x0: 40, y0: 120, x1: 390, y1: 418 }, { abTol: 0.035 }]],
  zein: [["topColor", [[130, 280], [300, 230], [220, 190]], { x0: 80, y0: 120, x1: 380, y1: 330 }, { abTol: 0.035 }]],
  kofi: [["topColor", [[140, 250], [310, 290], [330, 380]], { x0: 90, y0: 140, x1: 380, y1: 418 }, { skinGuard: false, abTol: 0.03, fillHoles: false, notIn: [{ x0: 203, x1: 290, y0: 198, y1: 270 }] }]],
  salwa: [["headwearColor", [[130, 100], [95, 250], [190, 160]], { x0: 60, y0: 0, x1: 260, y1: 268 }, { skinC: 0.03, skinCmax: 0.11, abTol: 0.03 }],
    ["topColor", [[130, 330], [330, 320]], { x0: 112, y0: 160, x1: 360, y1: 418 }, { abTol: 0.02 }]],
  amani: [["headwearColor", [[150, 40], [110, 60], [130, 142]], { x0: 80, y0: 0, x1: 230, y1: 162 }, { skinGuard: false, abTol: 0.045, lUp: 0.45, notIn: [{ cx: 207, cy: 122, rx: 46, ry: 56 }] }]],
  mira: [["topColor", [[130, 300], [330, 330], [150, 230]], { x0: 60, y0: 170, x1: 390, y1: 418 }, { abTol: 0.035 }]],
  tobi: [["topColor", [[140, 300], [330, 270]], { x0: 50, y0: 120, x1: 410, y1: 418 }, { abTol: 0.035 }]],
  rana: [["headwearColor", [[150, 60], [110, 300], [320, 200]], { x0: 60, y0: 0, x1: 400, y1: 418 }, { skinGuard: false, abTol: 0.035 }]],
  leo: [["topColor", [[100, 300], [330, 290]], { x0: 40, y0: 150, x1: 390, y1: 418 }, { skinGuard: false, abTol: 0.035 }]],
  sara: [["headwearColor", [[160, 60], [230, 170], [120, 220]], { x0: 60, y0: 0, x1: 330, y1: 330 }, { skinGuard: false, abTol: 0.04 }]],
};

// Inspected and rejected (contact sheets, 2026-11-29): the material cannot be
// separated from its neighbours offline without leaking or leaving half the
// garment in the old colour. These need layered artwork (production package).
export const REJECTED = {
  youssef: "topColor: textured olive overshirt stays speckled at any safe tolerance",
  amara: "topColor: shirt colour leaks into the curls and the white top; dark front panels stay green",
  dina: "topColor: low-chroma denim dress cannot be told from the hair, book and cuffs",
  amani: "topColor: denim jacket only partly reached (tote strap and arm overlap)",
  zahra: "topColor: vest half stays burgundy; colour reaches the cream sleeve",
  ines: "topColor: hoodie colour reaches the braids that fall over it",
  ari: "topColor: slate overshirt cannot be separated from the black turtleneck and backpack",
  hassan: "topColor: colour reaches the leather backpack straps",
  nour2: "topColor: the turned-up denim cuffs stay in the old colour",
  jude: "topColor: colour reaches the grey laptop held against the hoodie",
  malek: "topColor: a patch of the mustard collar under the chin stays in the old colour",
  habiba2: "headwearColor: a band under the chin stays rust; the three approved proof-of-concept scarf colours are kept instead",
  rami: "topColor: tan jacket is too close to skin; colour reaches the neck and hands, or misses the jacket",
  leo: "headwearColor: bucket hat colour reaches the brows and fringe under the brim",
  sara: "topColor: cream cardigan colour reaches the belt; the front panel by the cup stays cream",
};
