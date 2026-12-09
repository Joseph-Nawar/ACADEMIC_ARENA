// Proof of concept: illustrated character rendering that keeps the original
// production artwork. A character is the student's chosen production base
// (character + art family, i.e. the existing classic look) plus prepared,
// static layers selected from their validated V2 config:
//   - garment colourways (prepared offline from the original art),
//   - reward editions of the character's signature garment,
//   - scene backdrops and a reward portrait frame (around, never on, the art).
// Nothing is generated at runtime; ownership is enforced upstream (catalog
// validator, BFF and database) exactly as today: this only displays.
(function attachIllustrated(root) {
  "use strict";

  // Per base character and family: the prepared signature material, the
  // colourways that exist for it, and the portrait crop window
  // ([centre x, centre y, size] as fractions of the image width/height).
  const BASES = {
    omar: {
      material: "jacket", field: "topColor",
      ink: { file: "omar-ink.png", w: 601, h: 823, portrait: [0.53, 0.2, 0.62] },
      cartoon3d: { file: "omar-3d.png", w: 418, h: 418, portrait: [0.49, 0.27, 0.52] },
      colorways: ["burgundy", "forest"],
    },
    habiba2: {
      material: "scarf", field: "headwearColor",
      ink: { file: "habiba2-ink.png", w: 317, h: 495, portrait: [0.5, 0.2, 0.72] },
      cartoon3d: { file: "habiba2-3d.png", w: 418, h: 418, portrait: [0.53, 0.28, 0.54] },
      colorways: ["lilac", "sage", "navy"],
    },
    zein: {
      material: "sweater", field: "topColor",
      cartoon3d: { file: "zein-3d.png", w: 418, h: 418, portrait: [0.47, 0.24, 0.52] },
      colorways: ["navy", "burgundy"],
    },
  };
  // V2 palette keys → prepared colourway (nearest prepared match only).
  const PALETTE_TO_COLORWAY = { c06: "burgundy", c15: "burgundy", c10: "forest", c09: "sage", c14: "lilac", c13: "navy", c01: "navy" };
  const EDITION = { elite: "elite-navy", podium: "podium-silver", champion: "champion-crimson" };

  // Which reward edition a validated config is wearing (highest collection wins).
  function edition(config, catalog) {
    const worn = ["top", "back", "headwear", "shoes", "neck", "backdrop", "sticker"]
      .map((field) => catalog.items[`${catalog.fields[field].slot}.${config[field]}`]?.collection);
    return ["champion", "podium", "elite"].find((name) => worn.includes(name)) || null;
  }

  function resolve(config, classic, catalog, available) {
    const base = BASES[classic.base];
    const family = base?.[classic.style] ? classic.style : base?.cartoon3d ? "cartoon3d" : "ink";
    const art = base?.[family];
    if (!base || !art) return { unsupported: true };
    const stem = art.file.replace(/\.png$/u, "");
    const reward = edition(config, catalog);
    const want = reward ? EDITION[reward] : PALETTE_TO_COLORWAY[config[base.field]];
    const layer = want && available.has(`${stem}.${base.material}.${want}`) ? `layers/${stem}.${base.material}.${want}.png` : null;
    const scene = { spotlight: "elite", podium: "podium", hall: "champion" }[config.backdrop] || config.backdrop;
    return { art, family, layer, reward, scene };
  }

  const SCENES = {
    mint: "#BFE3D9", coral: "#F6C3B4", gold: "#F7DF9C", paper: "#F4EEE2", sky: "#C9DFF2", lilac: "#DCD2F0", campus: "#CFE5D6", night: "#28304A", library: "#E6D3B0",
  };

  // Markup for one character. context "full" (figure on its scene) or "portrait" (56 px circle crop).
  function render(selection, { context = "full", assetBase = "../../assets/characters/", size = 300 } = {}) {
    if (selection.unsupported) return `<div class="ill ill-missing">Not prepared yet</div>`;
    const { art, layer, reward, scene } = selection;
    const stack = `<img class="ill-art" src="${assetBase}${art.file}" alt="">${layer ? `<img class="ill-art" src="${layer}" alt="">` : ""}`;
    const sceneClass = `ill-scene-${SCENES[scene] ? "flat" : scene}`;
    const sceneStyle = SCENES[scene] ? ` data-tone="${scene}"` : "";
    if (context === "portrait") {
      const [cx, cy, s] = art.portrait;
      // Scale so the crop window fills the circle, then centre the window.
      const k = size / (s * art.w);
      const left = size / 2 - cx * art.w * k;
      const top = size / 2 - cy * art.h * k;
      return `<div class="ill-portrait ${sceneClass}${reward ? ` ill-frame-${reward}` : ""}"${sceneStyle} style="width:${size}px;height:${size}px">` +
        `<div class="ill-stack" style="width:${art.w * k}px;height:${art.h * k}px;left:${left}px;top:${top}px">${stack}</div></div>`;
    }
    return `<div class="ill-full ${sceneClass}"${sceneStyle} style="height:${size}px;width:${Math.round(size * 0.82)}px"><div class="ill-stack ill-bottom" style="height:${Math.round(size * 0.94)}px;aspect-ratio:${art.w}/${art.h}">${stack}</div></div>`;
  }

  root.AcademicArenaIllustrated = Object.freeze({ resolve, render, BASES, edition });
})(typeof window !== "undefined" ? window : globalThis);
