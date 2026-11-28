// Material regions of the original production art (measured hue clusters,
// see hues.mjs) and the colourways prepared for the proof of concept.
// Zones are in normalised image coordinates: box [x0, y0, x1, y1] or
// ellipse [cx, cy, rx, ry].

// target lightness/saturation chosen per colourway; contrast keeps the
// original folds and shading (1 = identical lightness structure).
export const COLORWAYS = {
  // Campus Essentials (free) garment colours
  burgundy: { h: 350, s: 0.48, l: 0.33, contrast: 1.0 },
  forest: { h: 150, s: 0.32, l: 0.3, contrast: 1.0 },
  mustard: { h: 42, s: 0.62, l: 0.5, contrast: 0.95 },
  lilac: { h: 268, s: 0.34, l: 0.62, contrast: 0.9 },
  sage: { h: 110, s: 0.2, l: 0.52, contrast: 0.9 },
  navy: { h: 222, s: 0.45, l: 0.3, contrast: 1.0 },
  // Reward editions of the character's own signature garment
  "elite-navy": { h: 224, s: 0.4, l: 0.26, contrast: 1.05 },
  "podium-silver": { h: 215, s: 0.08, l: 0.68, contrast: 0.85 },
  "champion-crimson": { h: 352, s: 0.66, l: 0.33, contrast: 1.05 },
};

const teal = { hue: 190, hueWidth: 16, hueSoft: 10, satMin: 0.12, lMin: 0.08, lMax: 0.8 };

export const MATERIALS = [
  {
    id: "jacket",
    // Portraits are crop windows over the composited full figure, so no
    // separate face-crop variants are prepared.
    files: ["omar-ink.png", "omar-3d.png"],
    colorways: ["burgundy", "forest", "elite-navy", "podium-silver", "champion-crimson"],
    // Omar's 3D irises are teal too: keep the head out.
    region: (file) => ({ ...teal, exclude: { "omar-3d.png": [{ ellipse: [0.5, 0.2, 0.17, 0.18] }], "omar-3d-face.jpg": [{ ellipse: [0.52, 0.33, 0.26, 0.3] }] }[file] }),
  },
  {
    id: "scarf",
    files: ["habiba2-ink.png", "habiba2-3d.png"],
    colorways: ["lilac", "sage", "navy"],
    region: (file) => {
      const flat = file.endsWith("-ink.png") || file === "habiba2-face.png";
      return {
        // The 3D scarf is a darker brick red that sits closer to the skin hue:
        // a tighter hue window, a higher saturation gate, and zones that keep
        // the face, hands and cream sleeves out.
        hue: flat ? 8 : 9, hueWidth: flat ? 10 : 8, hueSoft: flat ? 8 : 5, satMin: flat ? 0.36 : 0.4, lMin: flat ? 0.12 : 0.05, lMax: 0.8,
        include: {
          "habiba2-3d.png": [{ box: [0.3, 0.0, 0.74, 0.47] }, { box: [0.1, 0.3, 0.42, 0.85] }],
          "habiba2-3d-face.jpg": [{ box: [0.12, 0.0, 0.86, 0.8] }, { box: [0.0, 0.5, 0.35, 1] }],
        }[file],
        exclude: {
          // Exact face region from the ink outline, seeded on the cheek; plus the hands.
          "habiba2-ink.png": [{ fill: [0.6, 0.15] }, { fill: [0.43, 0.15] }, { box: [0.55, 0.47, 0.98, 0.6] }],
          "habiba2-3d.png": [{ fill: [0.6, 0.27], edge: 9, reach: 95 }, { fill: [0.47, 0.29], edge: 9, reach: 95 }, { fill: [0.534, 0.24], edge: 9, reach: 95 }, { fill: [0.557, 0.2], edge: 9, reach: 95 }, { fill: [0.59, 0.21], edge: 9, reach: 95 }, { fill: [0.62, 0.19], edge: 9, reach: 95 }, { fill: [0.47, 0.215], edge: 9, reach: 95 }, { fill: [0.535, 0.222], edge: 9, reach: 95 }, { fill: [0.5, 0.26], edge: 9, reach: 95 }, { ellipse: [0.537, 0.24, 0.07, 0.03] }, { ellipse: [0.55, 0.205, 0.025, 0.015] }, { ellipse: [0.56, 0.135, 0.045, 0.022] }, { ellipse: [0.524, 0.21, 0.014, 0.012] }, { ellipse: [0.586, 0.217, 0.014, 0.012] }, { box: [0.4, 0.6, 1, 1] }],
          "habiba2-face.png": [{ fill: [0.62, 0.42] }, { fill: [0.45, 0.42] }],
          "habiba2-3d-face.jpg": [{ fill: [0.62, 0.4], edge: 9, reach: 95 }, { fill: [0.44, 0.43], edge: 9, reach: 95 }, { box: [0.35, 0.78, 1, 1] }],
        }[file],
      };
    },
  },
  {
    id: "sweater",
    files: ["zein-3d.png"],
    colorways: ["navy", "burgundy", "champion-crimson"],
    region: (file) => ({
      hue: 45, hueWidth: 9, hueSoft: 6, satMin: 0.12, lMin: 0.1, lMax: 0.72,
      // Keep hair, face and hands (warm browns) out.
      exclude: { "zein-3d.png": [{ ellipse: [0.5, 0.22, 0.17, 0.2] }], "zein-3d-face.jpg": [{ ellipse: [0.5, 0.36, 0.25, 0.33] }] }[file],
    }),
  },
];
