// Academic Arena Character V2: hybrid appearance resolver (pilot).
//
// Some illustrated characters are drawn from COMPLETE approved illustrations
// ("looks"), not from layers recovered out of flattened pictures. A look is
// one finished picture that depicts exactly the catalogue fields in its `set`
// (on top of the character's native look). The manifest
// (hybrid-manifest.js, generated offline) lists which looks exist; a selected
// combination resolves to one of them, optionally with a verified additive
// layer (a medal, a pin) or a prepared recolour of the garment. If no recipe
// exists the studio says so; nothing is approximated with pixel overlays.
//
// Pure functions over the manifest: no DOM, no network. The same resolution
// is used by the studio, the podium, the top ten and Campus Wins because they
// all draw through the illustrated renderer.
(function attachHybrid(root) {
  "use strict";
  const manifest = root.AcademicArenaHybridManifest;
  if (!manifest) return;

  // Catalogue fields a look can depict, with how strongly a mismatch counts
  // when a saved look has no exact picture (nearest look, never silent in the studio).
  // Hairstyle outweighs outfit when a saved or randomised combination has no picture: the nearest look keeps the hairstyle the student chose (an Afro never turns into braids or a crop because an outfit is missing).
  const WEIGHT = { hair: 5, top: 4, back: 3, neck: 2, glasses: 1, earrings: 1, topColor: 1 };
  const FIELDS = Object.keys(WEIGHT);
  WEIGHT.headwear = 3;
  // A hat/headscarf is a matched field only for characters where some complete picture draws a different one (headscarf styles).
  const fieldsOf = (def) => (def.headwearLooks ??= def.looks.some((look) => look.set.headwear !== undefined && look.set.headwear !== (def.native.headwear ?? "none")) ? [...FIELDS, "headwear"] : FIELDS);

  const has = (character) => Object.hasOwn(manifest.characters, character);
  const baseline = (def) => ({
    hair: def.native.hair, top: def.native.top, topColor: def.native.topColor, back: def.native.back || "none",
    neck: def.native.neck || "none", glasses: "none", earrings: "none", headwear: def.native.headwear || "none",
    hairColor: def.native.hairColor, headwearColor: def.native.headwearColor,
  });
  const signature = (def, look) => ({ ...baseline(def), ...look.set });
  // A garment colour is part of a look's signature only where the look is the
  // native garment or sets a colour itself; a different outfit has its own colour.
  // A head covering that hides the hair means the picture does not depend on the hairstyle field at all.
  const hairless = (def) => def.native.hair === undefined && !def.looks.some((look) => look.set.hair !== undefined);
  const ignored = (def, look) => new Set([...(look.ignore || []), ...(hairless(def) ? ["hair"] : []), ...(look.set.top && look.set.top !== def.native.top && !look.set.topColor ? ["topColor"] : [])]);
  const valueOf = (config, def, field) => config[field] ?? baseline(def)[field];

  // Does `look` draw `config`? Returns { ok, extra } where extra lists the verified additive layers needed (fields the
  // picture does not depict) and extra.patches the prepared colour patches of this picture's own materials, as
  // [field, colour] pairs. Garment, headscarf and hair colours are matched independently: each is either the picture's own
  // colour or one of its prepared patches; a colour with neither does not match (it is never approximated by tinting).
  function match(def, look, config) {
    const sig = signature(def, look); const skip = ignored(def, look); const extra = []; extra.patches = [];
    // A complete reward look (the Champion coat) hides the outfit, but it is still only the student's choice when the outfit they
    // hold is the one the look is built on: choosing the cape never swaps their outfit for another picture.
    if (look.ignore?.includes("top")) skip.delete("top");
    for (const field of fieldsOf(def)) {
      if (field === "topColor" && skip.has(field) && look.materials?.topColor?.patches[valueOf(config, def, field)]) { extra.patches.push([field, valueOf(config, def, field)]); continue; }
      if (skip.has(field)) continue;
      const want = valueOf(config, def, field);
      if (sig[field] === want) continue;
      if (field === "topColor" && look.materials?.topColor?.patches[want]) { extra.patches.push(["topColor", want]); continue; }
      const layer = look.accepts?.[field]?.includes(want) ? def.additive?.[field]?.[want] : null;
      if (!layer) return { ok: false, extra };
      extra.push(layer);
    }
    for (const field of ["headwearColor", "hairColor"]) {
      const mat = look.materials?.[field]; if (!mat) continue;
      const want = valueOf(config, def, field);
      if (want === mat.base) continue;
      if (!mat.patches[want]) return { ok: false, extra };
      extra.patches.push([field, want]);
    }
    return { ok: true, extra };
  }
  const distance = (def, look, config) => {
    const sig = signature(def, look); const skip = ignored(def, look); let d = 0;
    for (const field of fieldsOf(def)) if (!skip.has(field) && sig[field] !== valueOf(config, def, field)) d += WEIGHT[field];
    return d;
  };

  // The look to draw for a config: an exact recipe when one exists, otherwise
  // the nearest picture (saved looks from before hybrid mode; the studio shows
  // a notice and never offers the nearest picture as a choice).
  function resolve(config) {
    const def = manifest.characters[config.character];
    if (!def) return null;
    const exact = def.looks.map((look) => ({ look, m: match(def, look, config) })).filter((entry) => entry.m.ok)
      .sort((a, b) => (a.m.extra.length + a.m.extra.patches.length * 0.5) - (b.m.extra.length + b.m.extra.patches.length * 0.5));
    if (exact.length) return { look: exact[0].look, extra: exact[0].m.extra, exact: true, def };
    const nearest = [...def.looks].sort((a, b) => distance(def, a, config) - distance(def, b, config))[0];
    const none = []; none.patches = [];
    return { look: nearest, extra: none, exact: false, def };
  }

  // Files of the colour patches this resolution needs, in one size profile ("image", "thumb" or "portrait").
  // Authored overlays (medal, pin) are {image, thumb}; the thumb is used for every cropped or small surface.
  const overlayFiles = (r, profile) => r.extra.map((layer) => (typeof layer === "string" ? layer : layer[profile === "image" ? "image" : "thumb"]));
  const patchFiles = (r, profile) => (r.extra.patches || []).map(([field, colour]) => r.look.materials[field].patches[colour][profile]);
  // Files drawn, in order: the complete picture, the prepared colour patches of its own materials, then verified additive layers.
  function layers(config) {
    const r = resolve(config);
    if (!r) return [];
    return [r.look.image, ...patchFiles(r, "image"), ...overlayFiles(r, "image")];
  }

  const sameFields = (def, a, b) => fieldsOf(def).every((field) => valueOf(a, def, field) === valueOf(b, def, field));

  // "fits" (a recipe exists with this value over the rest of the look),
  // "look" (a picture exists with this value, but not over the rest of the
  // current look) or "none" (no picture draws it for this character yet).
  function fit(character, field, value, config = {}) {
    const def = manifest.characters[character];
    if (!def) return "none";
    // A hat drawn in every picture is part of the pictures, not a choice: only the value already held is offered.
    // Headscarf and hair colours exist only as prepared patches of the picture being worn: the held colour, the picture's own
    // colour, and each patch. Looks without that material offer no choice.
    if (field === "hairColor" || field === "headwearColor") {
      const r = resolve({ ...config, character }); const mat = r?.exact ? r.look.materials?.[field] : null;
      if (!mat) return value === (config[field] ?? baseline(def)[field]) ? "fits" : "none";
      return value === mat.base || mat.patches[value] ? "fits" : "none";
    }
    // Hair hidden by the head covering in every picture: there is no hairstyle to choose, only the value already held.
    if (field === "hair" && hairless(def)) return value === config.hair ? "fits" : "none";
    if (field === "headwear" && !fieldsOf(def).includes("headwear")) return value === (config.headwear ?? def.native.headwear ?? "none") ? "fits" : "none";
    if (!fieldsOf(def).includes(field)) return def.native[field] === value || value === "none" ? "fits" : "none";
    const trial = { ...config, character, [field]: value };
    if (field === "topColor") {
      // A garment colour is offered only where it is real: the picture's own colour or one of its prepared patches. A picture
      // that has neither (denim, cardigans) offers nothing to choose, however many colours the catalogue lists.
      const r = resolve({ ...config, character });
      if (r?.exact) {
        const mat = r.look.materials?.topColor;
        const own = mat ? mat.base : ignored(def, r.look).has("topColor") ? config.topColor : signature(def, r.look).topColor;
        return value === own || mat?.patches[value] ? "fits" : "none";
      }
    }
    // The Champion coat and cape is a complete appearance: it is chosen in Looks, never by adding a cape to another outfit.
    if (field === "back" && value === "cape") {
      const coat = def.looks.find((look) => look.set.back === "cape" && look.ignore?.includes("top"));
      if (coat && resolve({ ...config, character }).look !== coat) return "look";
    }
    if (resolve(trial).exact) return "fits";
    if (adjust(character, field, value, config)) return "fits";
    // Does any picture (or additive layer) draw this value at all?
    const anywhere = def.looks.some((look) => signature(def, look)[field] === value || look.accepts?.[field]?.includes(value) || look.materials?.topColor?.patches[value] && field === "topColor");
    return anywhere ? "look" : "none";
  }

  // An outfit that exists in other colours than the one currently held: choosing it switches the garment colour to the
  // colour that outfit is drawn in (stated to the student), never a silent change. Returns the extra fields to set, or null.
  function adjust(character, field, value, config = {}) {
    const def = manifest.characters[character];
    if (!def || field !== "top") return null;
    const trial = { ...config, character, top: value };
    if (resolve(trial).exact) return {};
    for (const look of def.looks) {
      const sig = signature(def, look);
      if (sig.top !== value || ignored(def, look).has("top")) continue;
      const colour = sig.topColor;
      if (resolve({ ...trial, topColor: colour }).exact) return { topColor: colour };
    }
    return null;
  }

  // The picture a disabled option belongs to (for its preview and its reason).
  function partner(character, field, value, config = {}) {
    const def = manifest.characters[character];
    const withValue = def.looks.filter((look) => signature(def, look)[field] === value && !ignored(def, look).has(field));
    if (!withValue.length) return null;
    return withValue.sort((a, b) => distance(def, a, { ...config, [field]: value }) - distance(def, b, { ...config, [field]: value }))[0];
  }

  // Catalogue fields to store when a complete look is chosen: the depicted
  // values over the character's native look (and, for an outfit swap, the garment colour).
  function patch(character, lookId) {
    const def = manifest.characters[character];
    const look = def.looks.find((entry) => entry.id === lookId);
    if (!look) return null;
    const sig = signature(def, look);
    // A hat drawn inside the picture is stored as "none" where the catalogue would not allow it over this hairstyle (set.headwear).
    const out = { hair: sig.hair, top: sig.top, back: sig.back, headwear: look.set.headwear ?? def.native.headwear ?? "none", neck: sig.neck, glasses: sig.glasses, earrings: sig.earrings };
    if (!ignored(def, look).has("topColor")) out.topColor = sig.topColor;
    if (look.materials?.hairColor) out.hairColor = look.materials.hairColor.base;
    if (look.materials?.headwearColor) out.headwearColor = look.materials.headwearColor.base;
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
    return out;
  }
  const looks = (character) => (has(character) ? manifest.characters[character].looks : []);
  const drawnField = (config, field) => { const r = resolve(config); return r ? (signature(r.def, r.look)[field] ?? null) : null; };
  const colours = (character, config, field = "topColor") => { const r = resolve({ ...config, character }); const mat = r?.exact ? r.look.materials?.[field] : null; return mat ? [mat.base, ...Object.keys(mat.patches)] : []; };
  // Size profiles of the same approved picture: "image" (studio stage, 2x Retina), "thumb" (whole frame, cards and
  // small figures) and "portrait" (head-and-shoulders crop for boards and pickers). Additive layers are full-frame, so a look
  // with an extra is drawn from its thumb/image, never from the crop.
  function draw(config, context, small = false) {
    const r = resolve(config);
    if (!r) return null;
    const { look } = r;
    const heads = context === "portrait" || context === "face" || context === "head";
    if (heads && !r.extra.length && look.portrait && patchFiles(r, "portrait").every(Boolean)) return { files: [look.portrait, ...patchFiles(r, "portrait")], crop: true };
    if ((small || heads || context === "torso" || context === "legs") && look.thumb) return { files: [look.thumb, ...patchFiles(r, "thumb"), ...overlayFiles(r, "thumb")], crop: false };
    return { files: layers(config), crop: false };
  }
  const files = () => Object.values(manifest.characters).flatMap((def) => def.looks.flatMap((look) => [look.image, look.thumb, look.portrait, ...Object.values(look.materials || {}).flatMap((m) => Object.values(m.patches).flatMap((v) => [v.image, v.thumb, v.portrait]))].filter(Boolean)).concat(Object.values(def.additive || {}).flatMap((m) => Object.values(m).flatMap((layer) => (typeof layer === "string" ? [layer] : [layer.image, layer.thumb])))));

  // Display name of a catalogue value for THIS character where its illustrations show something the shared name would misdescribe
  // (the stored identifier never changes). Returns null when the catalogue name is accurate.
  const label = (character, field, value) => manifest.characters[character]?.labels?.[field]?.[value] ?? null;

  root.AcademicArenaHybrid = Object.freeze({ label, has, resolve, layers, draw, fit, adjust, partner, patch, looks, drawn: drawnField, colours, files, fields: FIELDS, sameFields });
})(typeof window !== "undefined" ? window : globalThis);
