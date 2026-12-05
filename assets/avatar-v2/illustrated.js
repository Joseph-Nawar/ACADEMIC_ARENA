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
  // Characters drawn from complete approved illustrations (hybrid.js).
  const hybrid = root.AcademicArenaHybrid || null;
  const isHybrid = (character) => Boolean(hybrid?.has(character));

  // Fields a slot-model character can change with fitted layers.
  const EXTRAS = ["glasses", "earrings", "neck"];
  const first = (map) => Object.keys(map || {})[0];
  // The hat or crown fitted to a hairstyle (null when it is not drawn for it).
  const headwearFor = (entry, item, style) => entry.headwear?.[item]?.layers?.[style] || null;

  // The value actually drawn for a field (the student's, if prepared art
  // exists for this character, otherwise the character's own).
  function drawn(entry, config, field) {
    const native = entry.native[field];
    if (field === "headwear" && entry.extras?.headwear?.[config.headwear]) return config.headwear;
    if (entry.model !== "slots") return native;
    if (field === "hair") return entry.hair[config.hair] ? config.hair : native;
    if (field === "top") return entry.top[config.top] ? config.top : native;
    if (field === "hairColor") { const style = drawn(entry, config, "hair"); return entry.hair[style][config.hairColor] ? config.hairColor : (entry.hair[style][native] ? native : first(entry.hair[style])); }
    if (field === "topColor") { const item = drawn(entry, config, "top"); return entry.top[item][config.topColor] ? config.topColor : (entry.top[item][native] ? native : first(entry.top[item])); }
    if (field === "back") return entry.backTop?.[config.back] ? config.back : native;
    if (EXTRAS.includes(field)) return entry[field]?.[config[field]] ? config[field] : (native || "none");
    if (field === "glassesColor") { const item = drawn(entry, config, "glasses"); return item === "none" ? native : (entry.glasses[item][config.glassesColor] ? config.glassesColor : first(entry.glasses[item])); }
    if (field === "headwear") return headwearFor(entry, config.headwear, drawn(entry, config, "hair")) ? config.headwear : (native || "none");
    if (field === "headwearColor") {
      const map = headwearFor(entry, drawn(entry, config, "headwear"), drawn(entry, config, "hair"));
      return map ? (map[config.headwearColor] ? config.headwearColor : first(map)) : native;
    }
    return native;
  }

  // An overlay that must not be drawn for this look: a colourway of the
  // native garment when another outfit or the Champion coat is worn, and an
  // outfit under the coat (the coat replaces the top, as on Omar).
  // Whether a head-swap hairstyle (not the character's own hair) is worn.
  const swappedHair = (entry, config) => config.hair !== undefined && config.hair !== entry.native.hair && Boolean(entry.overlays?.hair?.[config.hair]);
  function overlayHidden(entry, config, field) {
    const native = entry.native;
    if (field === "topColor") return (config.top ?? native.top) !== native.top || (config.back === "cape" && !entry.capeOver);
    if (field === "headwearColor") return (config.headwear ?? native.headwear) !== native.headwear;
    // The own-hair colourway is drawn only over the character's own hair.
    if (field === "hairColor") return swappedHair(entry, config);
    // A head-swap style replaces the character's own hair or headscarf.
    if (field === "hair" || field === "headwear") return !(config[field] !== native[field] && entry.overlays[field]?.[config[field]]);
    // A cloak (entry.capeOver) is worn over the outfit; Omar's and the individual coats replace it.
    if (field === "top") return config.back === "cape" && !entry.capeOver;
    return false;
  }

  // Whether `value` for `field` is drawn for this character: "fits"; "hairstyle"
  // (drawn for this character, but not over the hairstyle in `config`); or
  // "none" (not drawn for this character at all). Used by the studio to say
  // honestly why an item cannot be worn, rather than show a mismatched layer.
  function fit(character, field, value, config = {}) {
    const entry = manifest.bases[character];
    if (!entry) return "none";
    if (["backdrop", "sticker"].includes(field)) return "fits";
    if (isHybrid(character)) return hybrid.fit(character, field, value, config);
    // A colour is offered only where the drawn item has it (a fixed-colour
    // reward garment has none, even the character's own colour).
    const colourField = ["hairColor", "topColor", "glassesColor", "headwearColor"].includes(field);
    if (entry.native[field] === value && !(entry.model === "slots" && colourField)) return "fits";
    if (entry.model === "slots") {
      const look = { ...config, character };
      if (field === "hair") return entry.hair[value] ? "fits" : "none";
      if (field === "top") return entry.top[value] ? "fits" : "none";
      if (field === "hairColor") return entry.hair[drawn(entry, look, "hair")]?.[value] ? "fits" : "none";
      if (field === "topColor") return entry.top[drawn(entry, look, "top")]?.[value] ? "fits" : "none";
      if (field === "back") return entry.backTop?.[value] ? "fits" : "none";
      if (EXTRAS.includes(field)) return value === "none" || entry[field]?.[value] ? "fits" : "none";
      if (field === "glassesColor") { const item = drawn(entry, look, "glasses"); return item !== "none" && entry.glasses[item]?.[value] ? "fits" : "none"; }
      if (field === "headwear") {
        if (value === "none") return "fits";
        if (!entry.headwear?.[value]) return "none";
        return headwearFor(entry, value, drawn(entry, look, "hair")) ? "fits" : "hairstyle";
      }
      if (field === "headwearColor") return headwearFor(entry, drawn(entry, look, "headwear"), drawn(entry, look, "hair"))?.[value] ? "fits" : "none";
    }
    // Colourways recolour the character's own garment or headscarf: offered
    // only while that garment is worn (not under a reward outfit or the coat).
    // Hair colours of a head-swap style are drawn per style.
    // Colours of an outfit overlay (not the character's own garment) are drawn per outfit.
    if (entry.model === "overlay" && field === "topColor" && config.top !== undefined && config.top !== entry.native.top && entry.overlays?.top?.[config.top]) return config.back !== "cape" && entry.topColours?.[config.top]?.[value] ? "fits" : "none";
    if (entry.model === "overlay" && field === "hairColor" && swappedHair(entry, { ...config, character })) return entry.styleColours?.[config.hair]?.[value] ? "fits" : "none";
    // Taking an overlay item off ("none") is always possible while the field has any.
    if (entry.model === "overlay" && value === "none" && ["neck", "back", "glasses", "earrings"].includes(field) && entry.overlays[field] && (!entry.native[field] || entry.native[field] === "none")) return "fits";
    if (entry.model === "overlay" && entry.overlays[field]) return entry.overlays[field][value] && !overlayHidden(entry, { ...config, character, [field]: value }, field) ? "fits" : "none";
    // Crown items drawn for this character (one catalogue item, many fits),
    // fitted to the character's own hairstyle only.
    if (field === "headwear" && value !== "none" && entry.extras?.headwear?.[value] && config.hair && config.hair !== entry.native.hair && entry.overlays?.hair?.[config.hair]) return "hairstyle";
    if (field === "headwear" && entry.extras?.headwear) return value === "none" || entry.extras.headwear[value] ? "fits" : "none";
    return "none";
  }
  // Whether choosing `value` for `field` changes what is drawn for this
  // character (true for its own value). The studio offers only these.
  const available = (character, field, value, config = {}) => fit(character, field, value, config) === "fits";

  // The fields a character's look depends on, with the values to store when
  // the character is chosen (its own clothes, hair and aids).
  const nativeLook = (character) => ({ ...(manifest.bases[character]?.native || {}) });

  // Slot order: top (or the Champion coat), neck, hat underlay, hair, face,
  // hair that falls in front of the outfit, earrings, glasses, headwear.
  function layers(config) {
    if (isHybrid(config.character)) return hybrid.layers(config);
    const entry = manifest.bases[config.character];
    if (entry.model === "slots") {
      const hair = drawn(entry, config, "hair");
      const back = drawn(entry, config, "back");
      const top = entry.backTop?.[back] || entry.top[drawn(entry, config, "top")][drawn(entry, config, "topColor")];
      const neck = drawn(entry, config, "neck");
      const headwear = drawn(entry, config, "headwear");
      const hw = headwear && headwear !== "none" ? entry.headwear?.[headwear] : null;
      const glasses = drawn(entry, config, "glasses");
      const earrings = drawn(entry, config, "earrings");
      const hairColor = drawn(entry, config, "hairColor");
      return [
        top,
        neck !== "none" ? entry.neck?.[neck] : null,
        hw?.under || null,
        entry.hair[hair][hairColor],
        entry.face,
        entry.hairFront?.[hair]?.[hairColor] || null,
        earrings !== "none" ? entry.earrings?.[earrings] : null,
        glasses !== "none" ? entry.glasses?.[glasses]?.[drawn(entry, config, "glassesColor")] : null,
        hw ? headwearFor(entry, headwear, hair)[drawn(entry, config, "headwearColor")] : null,
      ].filter(Boolean);
    }
    // With a head-swap style, the body without its head is the base.
    const swapped = entry.model === "overlay" && entry.body && ["hair", "headwear"].some((f) => config[f] !== entry.native[f] && entry.overlays[f]?.[config[f]]);
    // A whole-body garment (entry.replaceTop) replaces the original body: the
    // old garment is not drawn at all, and the character's own head is its
    // own layer (or the worn style's head).
    // The individual Champion coat (entry.coatBody) is a whole-body garment too.
    const coat = entry.coatBody && config.back === "cape" && entry.overlays.back?.cape ? entry.overlays.back.cape : null;
    const body = coat || (entry.replaceTop && config.top !== entry.native.top && entry.overlays.top?.[config.top] && !overlayHidden(entry, config, "top") ? entry.overlays.top[config.top] : null);
    const out = [body || (swapped ? entry.body : entry.image)];
    // The character's own head is drawn right over a replacement body, below every colourway layer.
    if (body && !swapped) out.push(entry.head);
    if (entry.model === "overlay") {
      for (const [field, map] of Object.entries(entry.overlays)) {
        if ((field === "top" && body && !coat) || (field === "back" && coat)) { /* drawn as the base */ }
        else if (field === "top" && coat) { /* the coat replaces the outfit */ }
        else if (config[field] !== entry.native[field] && map[config[field]] && !overlayHidden(entry, config, field)) out.push(map[config[field]]);
        // An outfit's colourway goes straight over the outfit.
        if (field === "top" && !coat && !overlayHidden(entry, config, "top") && config.top !== entry.native.top && entry.topColours?.[config.top]?.[config.topColor]) out.push(entry.topColours[config.top][config.topColor]);
        // A head-swap style's hair colour goes straight over its head.
        if (field === "hair" && swappedHair(entry, config) && entry.styleColours?.[config.hair]?.[config.hairColor]) out.push(entry.styleColours[config.hair][config.hairColor]);
      }
    }
    // Transferred crowns are fitted to the character's own hairstyle.
    if (entry.extras?.headwear?.[config.headwear] && !swapped) out.push(entry.extras.headwear[config.headwear]);
    return out;
  }

  // A worn hat removes the chosen hairstyle inside and above it (a prepared
  // luminance mask from the offline intake, never computed at runtime): hair
  // cannot rise through a hat. Returns [hair layer, mask] or null.
  function hatCut(entry, config) {
    if (entry.model !== "slots") return null;
    const headwear = drawn(entry, config, "headwear");
    const cut = headwear && headwear !== "none" ? entry.headwear?.[headwear]?.cut : null;
    if (!cut) return null;
    return [entry.hair[drawn(entry, config, "hair")][drawn(entry, config, "hairColor")], cut];
  }

  function viewBox(entry, context) {
    const [cx, cy, size] = entry.portrait;
    const box = (x, y, w, h) => [x, y, w, h].map((v) => Math.round(v * 10) / 10).join(" ");
    if (context === "portrait") return box(cx - size / 2, cy - size / 2, size, size);
    if (context === "face") return box(cx - size * 0.36, cy - size * 0.4, size * 0.72, size * 0.72);
    // Studio thumbnails for hair, hats, glasses and earrings: the head only.
    if (context === "head") return box(cx - size * 0.27, cy - size * 0.5, size * 0.54, size * 0.54);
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
    const context = ["full", "portrait", "torso", "face", "legs", "head"].includes(options.context) ? options.context : "full";
    const id = `ill${(counter += 1)}`;
    const vb = viewBox(entry, context);
    const rect = vb.split(" ").map(Number);
    const parts = [];
    if (options.backdrop !== false) parts.push(scene(config.backdrop, rect, id));
    // A character without layers uses its small portrait crop for portraits
    // (the picker and the top ten), which is a fraction of the full figure.
    const [cx, cy, size] = entry.portrait;
    // Only the untouched illustration is drawn (no colourway or crown): the
    // small portrait crop serves portraits (the picker and the top ten).
    const wantHybrid = isHybrid(config.character) ? hybrid.draw(config, context, options.small === true) : null;
    const drawnLayers = wantHybrid ? wantHybrid.files : layers(config);
    const plain = wantHybrid ? wantHybrid.crop : drawnLayers.length === 1 && drawnLayers[0] === entry.image;
    if ((wantHybrid ? wantHybrid.crop : entry.portraitImage && plain && (context === "portrait" || context === "face" || context === "head"))) {
      // A complete picture's head-and-shoulders crop, then the same crop of each prepared colour patch (identical frame).
      for (const rel of wantHybrid ? drawnLayers : [entry.portraitImage]) {
        const href = asset(rel);
        if (href) parts.push(`<image href="${href}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"/>`);
      }
    } else {
      const cut = hatCut(entry, config);
      const cutHref = cut && asset(cut[1]);
      if (cutHref) parts.push(`<defs><mask id="${id}-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="${SIZE}" height="${SIZE}"><image href="${cutHref}" x="0" y="0" width="${SIZE}" height="${SIZE}"/></mask></defs>`);
      for (const rel of drawnLayers) {
        const href = asset(rel);
        const masked = cutHref && rel === cut[0] ? ` mask="url(#${id}-cut)"` : "";
        if (href) parts.push(`<image href="${href}" x="0" y="0" width="${SIZE}" height="${SIZE}"${masked}/>`);
      }
    }
    const frame = FRAME_FOR_STICKER[config.sticker];
    if (frame && (context === "portrait" || context === "face" || context === "head") && options.frame !== false) {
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
      for (const group of [entry.hair, entry.hairFront, entry.top, entry.overlays, entry.glasses]) for (const map of Object.values(group || {})) for (const rel of Object.values(map)) list.add(rel);
      if (entry.body) list.add(entry.body);
      for (const group of [entry.styleColours, entry.topColours]) for (const map of Object.values(group || {})) for (const rel of Object.values(map)) list.add(rel);
      for (const group of [entry.backTop, entry.neck, entry.earrings, entry.extras?.headwear]) for (const rel of Object.values(group || {})) list.add(rel);
      for (const hw of Object.values(entry.headwear || {})) {
        if (hw.under) list.add(hw.under);
        if (hw.cut) list.add(hw.cut);
        for (const map of Object.values(hw.layers)) for (const rel of Object.values(map)) list.add(rel);
      }
    }
    if (hybrid) for (const rel of hybrid.files()) list.add(rel);
    for (const rel of [...Object.values(manifest.scenes), ...Object.values(manifest.frames), ...Object.values(manifest.neutral || {})]) list.add(rel);
    return [...list];
  }

  // The illustrated drawing's own name for an item, where it differs from the
  // catalogue label written for the code-built figure (null otherwise).
  const label = (itemKey) => (Object.hasOwn(manifest.labels || {}, itemKey) ? manifest.labels[itemKey] : null);

  const illustrated = Object.freeze({ supports: (input) => supports(catalog.normalizeForRender(input)), available, fit, label, nativeLook, isHybrid,
    looks: (character) => (isHybrid(character) ? hybrid.looks(character) : []), adjust: (character, field, value, config) => (isHybrid(character) ? hybrid.adjust(character, field, value, config) : null), partner: (character, field, value, config) => (isHybrid(character) ? hybrid.partner(character, field, value, config) : null),
    lookPatch: (character, id) => (isHybrid(character) ? hybrid.patch(character, id) : null), resolve: (input) => { const config = catalog.normalizeForRender(input); return isHybrid(config.character) ? hybrid.resolve(config) : null; },
    colours: (character, config, field) => (isHybrid(character) ? hybrid.colours(character, config, field) : []),
    drawn: (input, field) => {
    const config = catalog.normalizeForRender(input); const entry = manifest.bases[config.character]; if (isHybrid(config.character)) return hybrid.drawn(config, field) ?? entry.native[field] ?? null; return entry ? drawn(entry, config, field) : null;
  }, layers: (input) => { const config = catalog.normalizeForRender(input); return supports(config) ? layers(config) : []; }, render, files, hatCut: (input) => { const config = catalog.normalizeForRender(input); const entry = manifest.bases[config.character]; return entry ? hatCut(entry, config) : null; } });

  // A look saved with the retired code-built figure (character "none") is
  // never drawn (owner decision, 2026-11-29): every surface shows the neutral
  // illustrated trophy instead. The saved configuration is kept untouched, and
  // the student chooses an illustrated character in the studio when they wish.
  function neutral(options = {}) {
    const context = ["full", "torso", "legs"].includes(options.context) ? "full" : "portrait";
    const href = asset(manifest.neutral?.[context] || "");
    const title = options.title ? `<title>${escapeText(options.title)}</title>` : "";
    const role = options.decorative ? ' aria-hidden="true" focusable="false"' : ` role="img"${options.title ? "" : ' aria-label="Character not shown"'}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" class="aa-avatar aa-${context} aa-neutral"${role}>${title}${href ? `<image href="${href}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid slice"/>` : ""}</svg>`;
  }

  root.AcademicArenaAvatarRenderer = Object.freeze({
    ...base,
    // The code-built renderer stays available to code (tests, recovery
    // tooling) as codeBuilt; nothing user-facing calls it.
    codeBuilt: base.render,
    render: (input, options) => (supports(catalog.normalizeForRender(input)) ? render(input, options) : neutral(options)),
    illustrated,
  });
})(typeof window !== "undefined" ? window : globalThis);
