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
  // Whole-roster budget on disk (about 14 looks-MB of studio pictures; a student only ever loads one character, see per-view payload in the evidence).
  assert.ok(total < 24_000_000, `roster payload ${total} bytes`);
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
