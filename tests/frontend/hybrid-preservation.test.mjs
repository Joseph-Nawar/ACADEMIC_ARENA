// Regression: what the student selects is what is drawn. Starting from every complete look, every OFFERED single change
// (the studio's setField path: fit() === "fits", then adjust()) must resolve exactly and leave every other independent
// attribute depicting what the draft says. Also pins the Afro scenarios and the authored reward overlays.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";

await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/hybrid-manifest.js");
await import("../../assets/avatar-v2/hybrid.js");
await import("../../assets/avatar-v2/illustrated.js");

const C = globalThis.AcademicArenaAvatarCatalog;
const H = globalThis.AcademicArenaHybrid;
const M = globalThis.AcademicArenaHybridManifest;
const assets = new URL("../../assets/", import.meta.url);
const base = (character, patch = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character, ...patch });
const SKIP = ["character", "details", "backdrop", "sticker", "frame", "badge"];
const CHECK = ["hair", "top", "topColor", "headwear", "back", "neck", "glasses", "earrings"];

function depicted(ch, r) {
  const own = { ...M.characters[ch].native, ...r.look.set, ...H.patch(ch, r.look.id) }; // the catalogue patch names the colours the look is painted in
  for (const f of r.look.ignore || []) delete own[f];
  for (const [field, value] of r.extra?.patches || []) own[field] = value; // a material patch repaints the look's own colour
  return own;
}

test("every offered single change resolves exactly and never changes another attribute", () => {
  let tried = 0;
  const bad = [];
  for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
    if (look.reward) continue;
    const start = base(ch, H.patch(ch, look.id));
    for (const field of Object.keys(C.fields)) {
      if (SKIP.includes(field) || C.fields[field].kind === "set") continue;
      for (const value of C.fields[field].values) {
        if (start[field] === value || H.fit(ch, field, value, start) !== "fits") continue;
        const next = { ...start, [field]: value };
        Object.assign(next, H.adjust(ch, field, value, start) || {});
        tried += 1;
        const r = H.resolve(next);
        if (!r || !r.exact) { bad.push(`${ch}/${look.id} +${field}=${value} inexact`); continue; }
        const have = depicted(ch, r);
        // A garment colour is a choice only where the picture has a prepared colour set; elsewhere the stored value is dormant (not offered, not drawn).
        for (const f of CHECK) if (f !== field && !(f === "topColor" && !r.look.materials?.topColor) && next[f] !== undefined && have[f] !== undefined && have[f] !== next[f] && !(r.look.ignore || []).includes(f)) bad.push(`${ch}/${look.id} +${field}=${value}: ${f} ${next[f]} -> ${have[f]}`);
      }
    }
  }
  assert.ok(tried > 300, `${tried} offered changes`);
  assert.deepEqual(bad, []);
});

test("Afro: a selected Afro stays Afro when any other independent attribute changes, for every character that offers it", () => {
  let checked = 0;
  for (const [ch, def] of Object.entries(M.characters)) {
    const afro = def.looks.find((l) => l.set.hair === "afro" || (!l.set.hair && def.native.hair === "afro"));
    if (!afro) continue;
    const start = base(ch, H.patch(ch, afro.id));
    for (const field of ["glasses", "earrings", "neck", "topColor", "headwear", "back"]) for (const value of C.fields[field].values) {
      if (start[field] === value || H.fit(ch, field, value, start) !== "fits") continue;
      const next = { ...start, [field]: value, ...(H.adjust(ch, field, value, start) || {}) };
      const r = H.resolve(next);
      assert.ok(r?.exact, `${ch} ${field}=${value}`);
      assert.equal(depicted(ch, r).hair ?? M.characters[ch].native.hair, "afro", `${ch}: ${field}=${value} must not change the hairstyle`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, "at least one Afro character is exercised");
});

test("a Champion cape is never silently swapped in with another outfit: it is only drawn as part of its own look", () => {
  for (const [ch, def] of Object.entries(M.characters)) {
    const coat = def.looks.find((l) => l.set.back === "cape" && l.ignore?.includes("top"));
    if (!coat) continue;
    const start = base(ch, H.patch(ch, def.looks.find((l) => !l.reward && l.set.top && l.set.top !== def.native.top)?.id || "native"));
    if (start.top === M.characters[ch].native.top) continue;
    assert.equal(H.fit(ch, "back", "cape", start), "look", `${ch}: cape beside a different outfit is offered as a look, not as an extra`);
    const r = H.resolve({ ...start, back: "cape" });
    assert.notEqual(r?.exact && r.look.id, coat.id, `${ch}: outfit ${start.top} + cape must not resolve to the coat picture`);
  }
});

test("every offered garment colour has a prepared picture and the look it is drawn on keeps its own outfit", () => {
  let offered = 0;
  for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
    if (look.reward) continue;
    const start = base(ch, H.patch(ch, look.id));
    for (const value of C.fields.topColor.values) {
      if (H.fit(ch, "topColor", value, start) !== "fits" || value === start.topColor) continue;
      offered += 1;
      const r = H.resolve({ ...start, topColor: value });
      assert.ok(r?.exact, `${ch}/${look.id} offers ${value}`);
      const mat = r.look.materials?.topColor;
      assert.ok(r.look.id !== look.id || (mat && mat.patches[value]) || r.look.set.topColor === value, `${ch}/${look.id}: ${value} is a real prepared colour, not a no-op`);
    }
  }
  assert.ok(offered > 100, `${offered} offered garment colours`);
});

test("authored Podium/Elite overlays are objects with image and thumb files that exist, and resolve for both size profiles", () => {
  let n = 0;
  for (const [ch, def] of Object.entries(M.characters)) for (const [value, o] of Object.entries(def.additive?.neck || {})) {
    assert.ok(o.image && o.thumb, `${ch}/${value}`);
    for (const f of [o.image, o.thumb]) { assert.ok(existsSync(new URL(f.startsWith("avatar-v2") ? f : `avatar-v2/${f}`, assets)), `${ch}/${value}: ${f}`); n += 1; }
  }
  assert.ok(n >= 18, `${n} overlay files`);
});

test("display labels describe the pictures: Ari's cropped hair and Ines's two braid styles, with stored identifiers unchanged", () => {
  assert.equal(M.characters.ari.native.hair, "bald", "identifier kept for saved appearances");
  assert.equal(H.label("ari", "hair", "bald"), "Close-cropped hair");
  assert.equal(H.label("ines", "hair", "cornrows"), "Cornrows into a long braided ponytail");
  assert.equal(H.label("ines", "hair", "braids"), "Loose box braids");
  assert.equal(H.label("omar", "hair", "bald"), null, "other characters keep the catalogue name");
  const names = M.characters.ines.looks.map((look) => look.label);
  assert.equal(new Set(names).size, names.length, "no two Ines looks share a label");
  assert.ok(!names.some((name) => /^Long braids/.test(name)), "the ponytail look is no longer called Long braids");
});

test("a saved or randomised combination that has no picture keeps the chosen hairstyle (Afro never becomes braids or a crop)", () => {
  let cases = 0; const bad = [];
  for (const [ch, def] of Object.entries(M.characters)) for (const look of def.looks) {
    if (look.reward) continue;
    const start = base(ch, H.patch(ch, look.id));
    if (!fieldsFor(def).includes("hair")) continue;
    for (const top of C.fields.top.values) {
      const r = H.resolve({ ...start, top });
      if (!r) continue;
      cases += 1;
      const drawn = { ...def.native, ...r.look.set, ...(H.patch(ch, r.look.id) || {}) }.hair;
      if (drawn !== start.hair) bad.push(`${ch}/${look.id} hair ${start.hair} + top ${top} -> ${r.look.id} draws ${drawn}`);
    }
  }
  assert.ok(cases > 500, `${cases} cases`);
  assert.deepEqual(bad, []);
});
function fieldsFor(def) { return Object.keys({ ...def.native, ...Object.assign({}, ...def.looks.map((l) => l.set)) }); }
