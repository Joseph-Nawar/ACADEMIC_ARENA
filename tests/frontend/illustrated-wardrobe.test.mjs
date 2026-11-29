// Character Studio V2 release candidate (artwork request 2): Omar's
// independent wardrobe, fitted accessories, reward garments and the roster
// crown fits. Draw-only checks; ownership stays with the catalogue validator,
// the BFF and the database (covered by their own suites).
import assert from "node:assert/strict";
import test from "node:test";
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";

const C = globalThis.AcademicArenaAvatarCatalog;
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/illustrated.js");
const R = globalThis.AcademicArenaAvatarRenderer;
const I = R.illustrated;
const M = globalThis.AcademicArenaIllustratedManifest;
const omar = M.bases.omar;
const look = (changes = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), character: "omar", ...I.nativeLook("omar"), ...changes });
const HAIR = ["curltop", "crop", "sidepart", "afro", "locs", "braids", "cornrows", "buzz", "bun", "wavylong", "fade"];
const TOPS = ["college", "denim", "hoodie", "track", "cardigan", "puffer", "tee", "varsity", "podiumjacket"];
const LONG = ["locs", "braids", "wavylong"];
const HEADSCARF = ["habiba2", "salwa", "amani", "rana", "sara"];

test("Omar: every hairstyle composes with every outfit from independent layers", () => {
  assert.deepEqual(Object.keys(omar.hair).sort(), [...HAIR].sort());
  assert.deepEqual(Object.keys(omar.top).sort(), [...TOPS].sort());
  const seen = new Set();
  for (const hair of HAIR) for (const top of TOPS) {
    const layers = I.layers(look({ hair, top, topColor: Object.keys(omar.top[top])[0] }));
    assert.equal(layers[0], Object.values(omar.top[top])[0], `${hair}/${top}: outfit first`);
    assert.match(layers[1], new RegExp(`/hair-${hair}-h01\\.webp$`, "u"), `${hair}/${top}: hair second`);
    assert.equal(layers[2], omar.face, `${hair}/${top}: production face above hair`);
    if (LONG.includes(hair)) assert.match(layers[3], new RegExp(`/hairfront-${hair}-h01\\.webp$`, "u"), `${hair}: long hair falls in front of the outfit`);
    else assert.equal(layers.length, 3, `${hair}/${top}`);
    seen.add(layers.join("|"));
  }
  assert.equal(seen.size, HAIR.length * TOPS.length);
});

test("Omar's default look is unchanged: the three production layers", () => {
  assert.deepEqual(I.layers(look()), [omar.top.college.c11, omar.hair.curltop.h01, omar.face]);
});

test("hair colours: every hairstyle (and its front layer) ships the same 8 colours", () => {
  for (const style of HAIR) {
    assert.equal(Object.keys(omar.hair[style]).length, 8, style);
    if (LONG.includes(style)) assert.deepEqual(Object.keys(omar.hairFront[style]), Object.keys(omar.hair[style]), style);
    for (const color of Object.keys(omar.hair[style])) {
      const layers = I.layers(look({ hair: style, hairColor: color }));
      assert.ok(layers.every((rel) => !rel.includes("/hair") || rel.endsWith(`-${color}.webp`)), `${style} ${color}`);
    }
  }
});

test("reward garments keep their material colours; the Champion cape replaces the top", () => {
  for (const item of ["varsity", "podiumjacket"]) {
    assert.deepEqual(Object.keys(omar.top[item]), ["fixed"], `${item} has one fixed colourway`);
    for (const color of Object.keys(C.palettes.clothColors)) assert.equal(I.available("omar", "topColor", color, look({ top: item })), false, `${item} is not recoloured`);
    assert.equal(I.layers(look({ top: item, topColor: "c05" }))[0], omar.top[item].fixed);
  }
  assert.equal(I.layers(look({ back: "cape", top: "hoodie" }))[0], omar.backTop.cape, "the coat is drawn with the cape");
  assert.equal(I.available("omar", "back", "cape"), true);
  assert.equal(I.available("omar", "back", "messenger"), false, "Omar's backpack is part of his outfit art");
});

test("layer order: top, neck, hat underlay, hair, face, front hair, earrings, glasses, headwear", () => {
  const layers = I.layers(look({ hair: "locs", top: "tee", topColor: "c13", neck: "medal", earrings: "studs", glasses: "round", headwear: "cap" }));
  const order = ["/top-tee-", "/neck-medal", "/headwear-cap-under", "/hair-locs-", "/face.webp", "/hairfront-locs-", "/earrings-studs", "/glasses-round-", "/headwear-cap-c04"];
  assert.equal(layers.length, order.length);
  order.forEach((part, index) => assert.ok(layers[index].includes(part), `${index}: ${layers[index]} should contain ${part}`));
});

test("hats are drawn only over hairstyles they were fitted to, and the studio is told why", () => {
  for (const hat of ["cap", "beanie", "eliteband"]) {
    for (const hair of ["afro", "bun"]) {
      assert.equal(I.fit("omar", "headwear", hat, look({ hair })), "hairstyle", `${hat} over ${hair}`);
      assert.ok(!I.layers(look({ hair, headwear: hat })).some((rel) => rel.includes("/headwear-")), `${hat} is not drawn over ${hair}`);
    }
    assert.equal(I.fit("omar", "headwear", hat, look({ hair: "crop" })), "fits", `${hat} over crop`);
  }
  assert.equal(I.fit("omar", "headwear", "beanie", look({ hair: "cornrows" })), "hairstyle", "beanie leaves cornrow partings below the brim");
  for (const hair of HAIR) assert.equal(I.fit("omar", "headwear", "laurel", look({ hair })), "fits", `laurel on ${hair}`);
  assert.equal(I.fit("omar", "headwear", "mortarboard", look()), "none", "not drawn at all");
  // The catalogue's own rule still applies (fitted hats over big hair are invalid).
  assert.equal(C.validateConfig(look({ hair: "afro", headwear: "cap" })).ok, false);
});

test("glasses, earrings and neck items are independent of hair and outfit", () => {
  for (const glasses of ["round", "square", "cateye", "half", "shades"]) for (const hair of ["buzz", "wavylong"]) {
    const layers = I.layers(look({ hair, glasses }));
    assert.ok(layers.at(-1).includes(`/glasses-${glasses}-f01.webp`), `${glasses} on ${hair}`);
  }
  assert.ok(I.layers(look({ earrings: "studs" })).some((rel) => rel.endsWith("/earrings-studs.webp")));
  assert.ok(I.layers(look({ neck: "headphones", top: "cardigan", topColor: "c04" }))[1].endsWith("/neck-headphones.webp"));
  assert.equal(I.available("omar", "earrings", "hoops"), false, "only drawn items are offered");
  assert.equal(I.available("omar", "glasses", "wide"), false);
});

test("roster crowns: one catalogue item, drawn for listed characters; never on a headscarf", () => {
  const crownChars = Object.entries(M.bases).filter(([key, entry]) => key !== "omar" && entry.extras?.headwear).map(([key]) => key);
  assert.ok(crownChars.length >= 10, `crown fits on ${crownChars.length} characters`);
  for (const key of HEADSCARF) assert.equal(M.bases[key].extras, undefined, `${key}: headwear is the scarf slot`);
  for (const key of crownChars) {
    for (const [item, rel] of Object.entries(M.bases[key].extras.headwear)) {
      assert.ok(C.items[`headwear.${item}`], `${item} is an existing catalogue item`);
      const config = { ...C.normalizeForRender(C.DEFAULT_CONFIG), ...I.nativeLook(key), character: key, headwear: item };
      assert.equal(I.layers(config).at(-1), rel, `${key} wears ${item}`);
      assert.ok(R.render(config, { context: "portrait" }).includes(rel), `${key} ${item} shows in the portrait`);
      // Ownership is per item, not per character.
      const collection = C.items[`headwear.${item}`].collection;
      assert.equal(C.validateConfig(config).ok, false, `${key} ${item} needs ${collection}`);
      assert.equal(C.validateConfig(config, { ownedItems: new Set(C.itemsInCollection(collection)) }).ok, true, `${key} ${item} with ${collection}`);
    }
  }
  assert.equal(I.fit("kofi", "headwear", "cap"), "none", "everyday hats are not drawn for other characters");
});

test("reward items stay locked on the illustrated character, and owned sets unlock them", () => {
  const rewards = { "top.varsity": "elite", "headwear.eliteband": "elite", "top.podiumjacket": "podium", "neck.medal": "podium", "back.cape": "champion", "headwear.laurel": "champion" };
  for (const [key, collection] of Object.entries(rewards)) {
    assert.equal(C.items[key].collection, collection, key);
    const [slot, value] = key.split(".");
    const field = Object.keys(C.fields).find((f) => C.fields[f].slot === slot);
    const config = look({ [field]: value, hair: "crop" });
    assert.equal(C.validateConfig(config).ok, false, `${key} without ${collection}`);
    assert.equal(C.validateConfig(config, { ownedItems: new Set(C.itemsInCollection(collection)) }).ok, true, `${key} with ${collection}`);
    assert.equal(I.available("omar", field, value, config), true, `${key} is drawn for Omar`);
  }
});

test("display labels describe the illustrated drawing only where they differ", () => {
  assert.equal(I.label("headwear.eliteband"), "Elite cap");
  assert.equal(I.label("top.track"), "Bomber jacket");
  assert.equal(I.label("top.hoodie"), null);
  for (const key of Object.keys(M.labels)) assert.ok(C.items[key], `${key} is a catalogue item`);
});

test("hostile wardrobe values never reach markup", () => {
  const svg = R.render(look({ glasses: "\"><img src=x onerror=1>", headwear: "../../x", neck: "javascript:1", back: "cape\"" }));
  assert.doesNotMatch(svg, /onerror|javascript:|\.\.\/|<img/u);
});
