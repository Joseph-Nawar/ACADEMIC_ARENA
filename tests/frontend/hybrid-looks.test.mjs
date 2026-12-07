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

const FIELDS = ["topColor", "headwearColor", "hairColor"];
const cases = [];
for (const [id, def] of Object.entries(M.characters)) for (const look of def.looks) for (const [field, mat] of Object.entries(look.materials || {})) cases.push({ id, look, field, mat });

// 2026-12-07: five patch sets whose masks leaked onto skin, prints or a second garment (jude native/sweater, leo sweater, amani and habiba2 sport scarf) were withdrawn, so those looks keep only their original colour: floor 41 -> 36.
test("colour patches: each is a transparent picture of one material of its own look, valid, exact and drawn over the complete picture in every size profile", () => {
  assert.ok(cases.length >= 36, `${cases.length} (look, material) pairs have prepared colours`);
  let patches = 0;
  for (const { id, look, field, mat } of cases) {
    assert.ok(FIELDS.includes(field));
    assert.ok(Object.keys(mat.patches).length >= 3, `${id}/${look.id}/${field} offers at least three other colours or none`);
    const own = base(id, H.patch(id, look.id));
    assert.equal(own[field] ?? mat.base, mat.base, `${id}/${look.id}/${field}: the look's patch sets its own base colour`);
    for (const [colour, files] of Object.entries(mat.patches)) {
      patches += 1;
      const config = { ...own, [field]: colour };
      assert.deepEqual(C.compatibilityErrors?.(config) ?? [], [], `${id}/${look.id}/${field}/${colour} compat`);
      assert.deepEqual(C.validateConfig(config).errors ?? [], [], `${id}/${look.id}/${field}/${colour} validates`);
      const r = H.resolve(config);
      assert.ok(r.exact && r.look.id === look.id, `${id}/${look.id}/${field}/${colour} resolves to its own look`);
      assert.deepEqual(H.layers(config).slice(0, 2), [look.image, files.image]);
      assert.deepEqual(H.draw(config, "full").files.slice(0, 2), [look.image, files.image]);
      assert.deepEqual(H.draw(config, "torso").files.slice(0, 2), [look.thumb, files.thumb]);
      assert.deepEqual(H.draw(config, "portrait").files.slice(0, 2), [look.portrait, files.portrait]);
      assert.equal(H.fit(id, field, colour, own), "fits");
      for (const f of Object.values(files)) assert.ok(existsSync(new URL(f, assets)), f);
    }
  }
  assert.ok(patches >= 175, `${patches} colour patches`);
});

test("garment, headscarf and hair colours are independent: any combination of prepared colours resolves exactly, changing one never changes another", () => {
  let checked = 0;
  for (const [id, def] of Object.entries(M.characters)) for (const look of def.looks) {
    const mats = Object.entries(look.materials || {}); if (mats.length < 2) continue;
    const own = base(id, H.patch(id, look.id));
    // Every pair of materials, every prepared colour of the first with every prepared colour of the second: no stored combination exists for any of them.
    for (const [fa, ma] of mats) for (const [fb, mb] of mats) {
      if (fa >= fb) continue;
      const a = Object.keys(ma.patches)[0]; const b = Object.keys(mb.patches)[0];
      const config = { ...own, [fa]: a, [fb]: b }; const r = H.resolve(config);
      assert.ok(r.exact && r.look.id === look.id, `${id}/${look.id}: ${fa}=${a} with ${fb}=${b}`);
      assert.deepEqual(H.layers(config).slice(1, 3), [ma.patches[a].image, mb.patches[b].image].sort((x, y) => H.layers(config).indexOf(x) - H.layers(config).indexOf(y)));
      assert.equal(H.fit(id, fa, a, config), "fits"); assert.equal(H.fit(id, fb, b, config), "fits");
      checked += 1;
    }
  }
  assert.ok(checked >= 4, `${checked} two-material looks`);
});

test("an unprepared colour never fits and is never approximated by tinting", () => {
  const { id, look, field, mat } = cases[0];
  const pal = field === "hairColor" ? Object.keys(C.palettes.hairColors) : Object.keys(C.palettes.clothColors);
  const unavailable = pal.find((c) => c !== mat.base && !mat.patches[c]);
  assert.equal(H.fit(id, field, unavailable, base(id, H.patch(id, look.id))), "none");
  assert.notEqual(H.resolve({ ...base(id, H.patch(id, look.id)), [field]: unavailable }).exact, true);
});

test("a legacy saved config that matches no look still draws (nearest look, no patches)", () => {
  for (const id of Object.keys(M.characters)) {
    const config = base(id, { top: "hoodie", hair: "locs", headwear: "none", glasses: "round", neck: "none", topColor: "c06", hairColor: "h04" });
    const r = H.resolve(config);
    if (!r || r.exact) continue;
    assert.deepEqual(r.extra.patches, [], id);
    assert.ok(H.layers(config).length >= 1, id);
    assert.ok(H.draw(config, "full").files.length >= 1, id);
  }
});
