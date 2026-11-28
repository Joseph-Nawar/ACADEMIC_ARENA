// Proof of concept (isolated branch): the illustrated resolver only displays a
// validated config. It never upgrades ownership, falls back to the untouched
// production art when no prepared layer exists, and refuses unknown bases.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import "../../assets/avatar-v2/catalog.js";
import "../../poc/illustrated/illustrated.js";

const C = globalThis.AcademicArenaAvatarCatalog;
const I = globalThis.AcademicArenaIllustrated;
const available = new Set(readdirSync(new URL("../../poc/illustrated/layers/", import.meta.url)).map((f) => f.replace(/\.png$/u, "")));
const base = { ...C.DEFAULT_CONFIG, details: [] };

test("an untouched config shows the original production art with no layer", () => {
  const s = I.resolve(base, { base: "omar", style: "ink" }, C, available);
  assert.equal(s.art.file, "omar-ink.png");
  assert.equal(s.layer, null);
  assert.equal(s.reward, null);
});

test("reward editions come only from reward items the (validated) config wears", () => {
  const champion = I.resolve({ ...base, back: "cape" }, { base: "omar", style: "cartoon3d" }, C, available);
  assert.equal(champion.layer, "layers/omar-3d.jacket.champion-crimson.png");
  const free = I.resolve({ ...base, topColor: "c06" }, { base: "omar", style: "cartoon3d" }, C, available);
  assert.equal(free.reward, null);
  assert.equal(free.layer, "layers/omar-3d.jacket.burgundy.png");
  // The resolver is display-only: a config that fails validation never reaches it.
  assert.equal(C.validateConfig({ ...base, back: "cape" }, { ownedItems: new Set() }).ok, false);
});

test("unprepared colours fall back to the original; unknown bases are refused", () => {
  assert.equal(I.resolve({ ...base, topColor: "c07" }, { base: "omar", style: "ink" }, C, available).layer, null);
  assert.equal(I.resolve(base, { base: "nobody", style: "ink" }, C, available).unsupported, true);
  const zein = I.resolve(base, { base: "zein", style: "ink" }, C, available);
  assert.equal(zein.family, "cartoon3d", "zein's wheelchair art exists only in 3D, so 3D is used");
});

test("every prepared layer is registered to its base image size", () => {
  for (const name of available) {
    const [stem] = name.split(".");
    const key = stem.replace(/-(ink|3d)$/u, "");
    const family = stem.endsWith("-ink") ? "ink" : "cartoon3d";
    assert.ok(I.BASES[key]?.[family], `${name} belongs to a known base`);
  }
});
