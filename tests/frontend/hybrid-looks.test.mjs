// Hybrid looks: every complete approved illustration resolves exactly from its
// own catalogue patch, ships within budget, and unsupported combinations never
// silently fall back to an approximate overlay.
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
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
const pilots = ["amani","amara","ari","dina","habiba2","hassan","ines","jude","kofi","leo","malek","mariam","mira","nour2","rami","rana","salwa","sara","tariq","tobi","youssef","zahra","zein"];

test("every look self-resolves exactly, validates, and is a real file within budget", () => {
  for (const id of pilots) {
    assert.ok(H.has(id), id);
    for (const look of H.looks(id)) {
      const config = base(id, H.patch(id, look.id));
      assert.deepEqual(C.compatibilityErrors?.(config) ?? [], [], `${id}/${look.id} compat`);
      const r = H.resolve(config);
      assert.ok(r && r.exact, `${id}/${look.id} resolves exactly`);
      assert.equal(r.look.id, look.id);
      // Studio-size pictures are complete 2x illustrations (budget per view, not per layer); thumbs and crops stay small.
      for (const [profile, limit] of [["image", 160_000], ["thumb", 45_000], ["portrait", 45_000]]) {
        if (!look[profile]) continue;
        const file = new URL(look[profile], assets);
        assert.ok(existsSync(file), look[profile]);
        assert.ok(statSync(file).size < limit, `${look[profile]} under ${limit} bytes`);
      }
    }
  }
});

test("every manifest file exists and the whole roster stays within its disk budget", () => {
  let total = 0;
  for (const path of H.files()) {
    const file = new URL(path, assets);
    assert.ok(existsSync(file), path);
    total += statSync(file).size;
  }
  // Whole-roster budget on disk (looks plus about 150 prepared garment-colour variants; a student only ever loads one character, see per-view payload in the evidence).
  assert.ok(total < 40_000_000, `roster payload ${total} bytes`);
});

test("a hairstyle drawn only inside another look is reported as linked, never approximated", () => {
  const denim = base("leo", H.patch("leo", "denim"));
  const bun = H.looks("leo").find((l) => l.id === "denim");
  assert.equal(H.fit("leo", "hair", bun.set.hair, denim), "fits");
  // Swapping only the jacket would need an artwork that does not exist: never an overlay.
  const mixed = { ...denim, top: "tee" };
  assert.notEqual(H.resolve(mixed)?.exact, true);
  assert.notEqual(H.fit("leo", "top", "tee", { ...denim, hair: "bun" }), "fits");
});

test("only the migrated characters are hybrid (Omar keeps its modular implementation)", () => {
  assert.equal(H.has("none"), false);
  assert.equal(Object.keys(M.characters).sort().join(), pilots.join());
});

test("garment colours are prepared complete pictures: each validates, resolves exactly and replaces the look's picture in every profile", () => {
  let variants = 0;
  for (const [id, def] of Object.entries(M.characters)) for (const look of def.looks) {
    if (!look.colours) continue;
    assert.equal(look.colourField, "topColor");
    assert.ok(Object.keys(look.colours).length >= 4, `${id}/${look.id} offers about 4-6 colours or none`);
    for (const [colour, files] of Object.entries(look.colours)) {
      variants += 1;
      const config = base(id, { ...H.patch(id, look.id), topColor: colour });
      assert.deepEqual(C.compatibilityErrors?.(config) ?? [], [], `${id}/${look.id}/${colour} compat`);
      const r = H.resolve(config);
      assert.ok(r.exact && r.look.id === look.id, `${id}/${look.id}/${colour} resolves exactly`);
      assert.equal(H.layers(config)[0], files.image);
      assert.equal(H.draw(config, "full").files[0], files.image);
      assert.equal(H.draw(config, "portrait").files[0], files.portrait);
      assert.equal(H.draw(config, "torso").files[0], files.thumb);
      assert.equal(H.fit(id, "topColor", colour, base(id, H.patch(id, look.id))), "fits");
      for (const f of Object.values(files)) assert.ok(existsSync(new URL(f, assets)), f);
    }
  }
  assert.ok(variants >= 120, `${variants} prepared colour variants`);
});

test("an unprepared garment colour is never approximated by tinting: it does not fit", () => {
  const id = "mariam"; const look = M.characters[id].looks.find((l) => l.colours);
  const unavailable = Object.keys(C.palettes.clothColors).find((c) => c !== H.patch(id, look.id).topColor && !look.colours[c]);
  assert.equal(H.fit(id, "topColor", unavailable, base(id, H.patch(id, look.id))), "none");
});
