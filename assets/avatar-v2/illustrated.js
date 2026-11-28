// Academic Arena Character V2: illustrated 3D characters.
//
// A V2 look whose "character" field names a 3D base is drawn from prepared,
// static artwork (assets/avatar-v2/illustrated-manifest.js): the person, the
// fitted hair and clothing layers prepared for that person, a scene and, on
// portraits, an earned frame. Everything else (character "none") is drawn by
// the code-built renderer exactly as before. This module wraps the shared
// renderer, so the studio, the podium, the top ten and Campus Wins all get
// the same output from the same call.
//
// Output is SVG built only from manifest constants after the catalogue
// normalised the config: same-origin <image> references (img-src 'self'), no
// inline styles, scripts or event attributes. Ownership is decided upstream
// (catalogue validator, BFF, database); this only draws.
(function attachIllustrated(root) {
  "use strict";

  const catalog = root.AcademicArenaAvatarCatalog;
  const manifest = root.AcademicArenaIllustratedManifest;
  const base = root.AcademicArenaAvatarRenderer;
  if (!catalog || !manifest || !base) return;

  const SIZE = manifest.canvas;
  const SAFE_PATH = /^[a-z0-9][a-z0-9/_.-]*\.(?:webp|png|jpg)$/u;
  const asset = (rel) => (SAFE_PATH.test(rel) && !rel.includes("..") ? `assets/${rel}` : null);
  const FLAT = { mint: "#BFE3D9", coral: "#F6C3B4", gold: "#F7DF9C", paper: "#F4EEE2", sky: "#C9DFF2", lilac: "#DCD2F0", library: "#E6D3B0" };
  const GRADIENTS = {
    spotlight: [["0%", "#3A5590"], ["60%", "#1B2A52"], ["100%", "#121B38"]],
    podium: [["0%", "#FFFFFF"], ["55%", "#E3E7EE"], ["100%", "#C4CAD5"]],
    circuit: [["0%", "#1E5A60"], ["60%", "#0F2F33"], ["100%", "#081A1C"]],
  };
  const FRAME_FOR_STICKER = { elite: "elite", podium: "podium", trophy: "champion" };
  const GLYPH = { spark: "✦", bolt: "⚡", heart: "♥", star: "★", book: "B", code: "</>" };
  let counter = 0;

  const supports = (config) => Object.hasOwn(manifest.bases, config?.character);

  // The value actually drawn for a field (the student's, if prepared art
  // exists for this character, otherwise the character's own).
  function drawn(entry, config, field) {
    const native = entry.native[field];
    if (entry.model !== "slots") return native;
    if (field === "hair") return entry.hair[config.hair] ? config.hair : native;
    if (field === "top") return entry.top[config.top] ? config.top : native;
    if (field === "hairColor") { const style = drawn(entry, config, "hair"); return entry.hair[style][config.hairColor] ? config.hairColor : (entry.hair[style][native] ? native : Object.keys(entry.hair[style])[0]); }
    if (field === "topColor") { const item = drawn(entry, config, "top"); return entry.top[item][config.topColor] ? config.topColor : (entry.top[item][native] ? native : Object.keys(entry.top[item])[0]); }
    return native;
  }

  // Whether choosing `value` for `field` changes what is drawn for this
  // character (true for its own value). Used by the studio to show only
  // working options; anything else is "not available for this character".
  function available(character, field, value, config = {}) {
    const entry = manifest.bases[character];
    if (!entry) return false;
    if (["backdrop", "sticker"].includes(field)) return true;
    if (entry.native[field] === value) return true;
    if (entry.model === "slots") {
      if (field === "hair") return Boolean(entry.hair[value]);
      if (field === "top") return Boolean(entry.top[value]);
      if (field === "hairColor") return Boolean(entry.hair[drawn(entry, { ...config, character }, "hair")]?.[value]);
      if (field === "topColor") return Boolean(entry.top[drawn(entry, { ...config, character }, "top")]?.[value]);
    }
    if (entry.model === "overlay" && entry.overlays[field]) return Boolean(entry.overlays[field][value]);
    return false;
  }

  // The fields a character's look depends on, with the values to store when
  // the character is chosen (its own clothes, hair and aids).
  const nativeLook = (character) => ({ ...(manifest.bases[character]?.native || {}) });

  function layers(config) {
    const entry = manifest.bases[config.character];
    if (entry.model === "slots") {
      const hair = drawn(entry, config, "hair");
      const top = drawn(entry, config, "top");
      return [entry.top[top][drawn(entry, config, "topColor")], entry.hair[hair][drawn(entry, config, "hairColor")], entry.face];
    }
    const out = [entry.image];
    if (entry.model === "overlay") {
      for (const [field, map] of Object.entries(entry.overlays)) if (config[field] !== entry.native[field] && map[config[field]]) out.push(map[config[field]]);
    }
    return out;
  }

  function viewBox(entry, context) {
    const [cx, cy, size] = entry.portrait;
    const box = (x, y, w, h) => [x, y, w, h].map((v) => Math.round(v * 10) / 10).join(" ");
    if (context === "portrait") return box(cx - size / 2, cy - size / 2, size, size);
    if (context === "face") return box(cx - size * 0.36, cy - size * 0.4, size * 0.72, size * 0.72);
    if (context === "torso" || context === "legs") return box(44, 140, 330, 278);
    return box(0, 0, SIZE, SIZE);
  }

  function scene(backdrop, [x, y, w, h], id) {
    const painted = manifest.scenes[backdrop] && asset(manifest.scenes[backdrop]);
    if (painted) return `<image href="${painted}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/>`;
    if (GRADIENTS[backdrop]) {
      const stops = GRADIENTS[backdrop].map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("");
      return `<defs><radialGradient id="${id}-scene" cx="50%" cy="32%" r="75%">${stops}</radialGradient></defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id}-scene)"/>`;
    }
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${FLAT[backdrop] || FLAT.mint}"/>`;
  }

  function render(input, options = {}) {
    const config = catalog.normalizeForRender(input);
    const entry = manifest.bases[config.character];
    const context = ["full", "portrait", "torso", "face", "legs"].includes(options.context) ? options.context : "full";
    const id = `ill${(counter += 1)}`;
    const vb = viewBox(entry, context);
    const rect = vb.split(" ").map(Number);
    const parts = [];
    if (options.backdrop !== false) parts.push(scene(config.backdrop, rect, id));
    // A character without layers uses its small portrait crop for portraits
    // (the picker and the top ten), which is a fraction of the full figure.
    const [cx, cy, size] = entry.portrait;
    if (entry.portraitImage && (context === "portrait" || context === "face")) {
      const href = asset(entry.portraitImage);
      if (href) parts.push(`<image href="${href}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"/>`);
    } else {
      for (const rel of layers(config)) {
        const href = asset(rel);
        if (href) parts.push(`<image href="${href}" x="0" y="0" width="${SIZE}" height="${SIZE}"/>`);
      }
    }
    const frame = FRAME_FOR_STICKER[config.sticker];
    if (frame && (context === "portrait" || context === "face") && options.frame !== false) {
      const href = asset(manifest.frames[frame]);
      if (href) parts.push(`<image class="ill-frame ill-frame-${frame}" href="${href}" x="${rect[0]}" y="${rect[1]}" width="${rect[2]}" height="${rect[3]}"/>`);
    }
    const showSticker = options.sticker === true || (context === "full" && options.sticker !== false);
    if (showSticker && config.sticker !== "none") {
      const s = rect[2] * 0.2; const x = rect[0] + rect[2] - s - rect[2] * 0.04; const y = rect[1] + rect[3] * 0.04;
      if (frame) {
        const href = asset(manifest.frames[frame]);
        if (href) parts.push(`<image class="ill-badge" href="${href}" x="${x}" y="${y}" width="${s}" height="${s}"/>`);
      } else if (GLYPH[config.sticker]) {
        parts.push(`<circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s / 2}" fill="#FFFDF7" stroke="#1D2A2A" stroke-width="${s * 0.06}"/><text x="${x + s / 2}" y="${y + s * 0.66}" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="${s * (config.sticker === "code" ? 0.34 : 0.5)}" fill="#1D2A2A">${GLYPH[config.sticker].replace("<", "&lt;").replace(">", "&gt;")}</text>`);
      }
    }
    const title = options.title ? `<title>${escapeText(options.title)}</title>` : "";
    const role = options.decorative ? ' aria-hidden="true" focusable="false"' : ` role="img"${options.title ? "" : ' aria-label="Custom character"'}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" preserveAspectRatio="xMidYMax meet" class="aa-avatar aa-${context} aa-illustrated" data-character="${config.character}"${role}>${title}${parts.join("")}</svg>`;
  }

  function escapeText(text) {
    return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  // Every file this module may reference (for asset and size tests).
  function files() {
    const list = new Set();
    for (const entry of Object.values(manifest.bases)) {
      if (entry.image) list.add(entry.image);
      if (entry.portraitImage) list.add(entry.portraitImage);
      if (entry.face) list.add(entry.face);
      for (const group of [entry.hair, entry.top, entry.overlays]) for (const map of Object.values(group || {})) for (const rel of Object.values(map)) list.add(rel);
    }
    for (const rel of [...Object.values(manifest.scenes), ...Object.values(manifest.frames)]) list.add(rel);
    return [...list];
  }

  const illustrated = Object.freeze({ supports: (input) => supports(catalog.normalizeForRender(input)), available, nativeLook, drawn: (input, field) => {
    const config = catalog.normalizeForRender(input); const entry = manifest.bases[config.character]; return entry ? drawn(entry, config, field) : null;
  }, layers: (input) => { const config = catalog.normalizeForRender(input); return supports(config) ? layers(config) : []; }, render, files });

  root.AcademicArenaAvatarRenderer = Object.freeze({
    ...base,
    render: (input, options) => (supports(catalog.normalizeForRender(input)) ? render(input, options) : base.render(input, options)),
    illustrated,
  });
})(typeof window !== "undefined" ? window : globalThis);
