// Illustrated 3D characters: the renderer draws only manifest files, never
// echoes input, never upgrades ownership, falls back to the code-drawn figure
// for character "none", and every listed asset exists within its size budget.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";

const C = globalThis.AcademicArenaAvatarCatalog;
const codeDrawn = globalThis.AcademicArenaAvatarRenderer;
await import("../../assets/avatar-v2/illustrated-manifest.js");
await import("../../assets/avatar-v2/illustrated.js");
const R = globalThis.AcademicArenaAvatarRenderer;
const I = R.illustrated;
const M = globalThis.AcademicArenaIllustratedManifest;
const assets = new URL("../../assets/", import.meta.url);
const look = (changes = {}) => ({ ...C.normalizeForRender(C.DEFAULT_CONFIG), ...changes });
const allItems = new Set(Object.keys(C.items));
const hrefs = (svg) => [...svg.matchAll(/href="([^"]+)"/gu)].map((m) => m[1]);

test("the illustrated renderer wraps the code-drawn one; a code-built look is never drawn", () => {
  assert.ok(I, "illustrated API is attached");
  const plain = look();
  assert.equal(plain.character, "none");
  // Owner decision (2026-11-29): the retired code-built figure is never shown.
  // A look saved with it draws the neutral illustrated trophy in every context.
  for (const context of ["full", "portrait", "face", "torso", "head"]) {
    const svg = R.render(plain, { context, title: "Fictional" });
    assert.match(svg, /class="aa-avatar aa-(full|portrait) aa-neutral"/u, context);
    assert.match(svg, /href="assets\/avatar-v2\/illustrated\/neutral\/(full|portrait)\.webp"/u, context);
    assert.doesNotMatch(svg, /<path|<circle|<ellipse/u, `${context}: no code-drawn shapes`);
  }
  // The code-built renderer itself is kept, unchanged, for compatibility.
  assert.equal(R.codeBuilt(plain).replace(/aa\d+-/gu, ""), codeDrawn.render(plain).replace(/aa\d+-/gu, ""));
  assert.match(R.render(look({ character: "kofi" })), /class="aa-avatar aa-full aa-illustrated"/u);
});

test("every manifest file exists, is a same-origin asset and fits the size budget", () => {
  const files = I.files();
  assert.ok(files.length >= 70, `expected the full prepared set, got ${files.length}`);
  for (const rel of files) {
    assert.match(rel, /^avatar-v2\/illustrated\/[a-z0-9/_.-]+\.webp$/u, rel);
    const file = new URL(rel, assets);
    assert.ok(existsSync(file), `${rel} missing`);
    const kb = statSync(file).size / 1024;
    const budget = rel.startsWith("avatar-v2/illustrated/scenes/") ? 160 : rel.endsWith("/full.webp") ? 90 : rel.endsWith("/portrait.webp") ? 25 : 40;
    assert.ok(kb <= budget, `${rel} is ${Math.round(kb)} KB (budget ${budget} KB)`);
  }
  for (const key of C.bases) assert.ok(M.bases[key], `${key} has illustrated art`);
});

test("output is CSP-safe SVG that references only manifest files", () => {
  const listed = new Set(I.files().map((rel) => `assets/${rel}`));
  for (const character of C.bases) {
    for (const context of ["full", "portrait", "torso", "face", "legs"]) {
      for (const changes of [{}, { backdrop: "hall", sticker: "trophy" }, { backdrop: "spotlight", sticker: "elite" }, { sticker: "code" }]) {
        const svg = R.render(look({ character, ...I.nativeLook(character), ...changes }), { context, title: "Fictional <b>" });
        assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), `${character} ${context}`);
        assert.doesNotMatch(svg, /style=|<style|<script|<foreignObject|on[a-z]+=|javascript:|undefined|NaN|\[object/iu, `${character} ${context}`);
        for (const href of hrefs(svg)) assert.ok(listed.has(href), `${character} ${context}: ${href} is not a manifest file`);
        assert.match(svg, /<title>Fictional &lt;b&gt;<\/title>/u);
      }
    }
  }
});

test("hostile input is normalised, never echoed into markup", () => {
  const svg = R.render({ ...look(), character: "omar", hair: "\"><script>alert(1)</script>", topColor: "url(x)", backdrop: "javascript:alert(1)" });
  assert.doesNotMatch(svg, /<script|alert|url\(x\)|javascript:/u);
  assert.equal(R.render({ character: "../../etc/passwd" }).includes("aa-illustrated"), false, "an unknown character is not drawn as illustrated");
});

test("each character's own look validates as free, and draws exactly its own art", () => {
  for (const character of C.bases) {
    const config = { ...look(), ...I.nativeLook(character), character, details: I.nativeLook(character).details || [] };
    const result = C.validateConfig(config);
    assert.equal(result.ok, true, `${character}: ${JSON.stringify(result.errors)}`);
    const layers = I.layers(config);
    if (M.bases[character].model === "slots") assert.equal(layers.length, 3, character);
    else assert.deepEqual(layers, [`avatar-v2/illustrated/${character}/full.webp`], `${character} draws its production image (compressed)`);
  }
});

test("Omar: 3 hairstyles × 3 outfits compose independently from fitted layers", () => {
  const seen = new Set();
  for (const hair of ["curltop", "crop", "sidepart"]) {
    for (const top of ["college", "denim", "hoodie"]) {
      const config = look({ character: "omar", hair, top, hairColor: "h01", topColor: { college: "c11", denim: "c16", hoodie: "c09" }[top] });
      const [outfit, hairLayer, face] = I.layers(config);
      assert.equal(face, "avatar-v2/illustrated/omar/face.webp");
      assert.match(hairLayer, new RegExp(`hair-${hair}-h01\\.webp$`, "u"));
      assert.match(outfit, new RegExp(`top-${top}-c\\d\\d\\.webp$`, "u"));
      seen.add(`${hairLayer}|${outfit}`);
    }
  }
  assert.equal(seen.size, 9);
});

test("compatibility: only prepared options are available; others draw the character's own", () => {
  assert.equal(I.available("omar", "hair", "crop"), true);
  assert.equal(I.available("omar", "hair", "puff"), false, "a style with no fitted art for Omar");
  assert.equal(I.available("kofi", "hair", "crop"), false, "no fitted hair for kofi yet");
  assert.equal(I.available("kofi", "hair", "locs"), true, "a character's own value is always available");
  assert.equal(I.available("habiba2", "headwearColor", "c14"), true);
  assert.equal(I.available("habiba2", "headwearColor", "c02"), false);
  // An unprepared choice never fakes art: it draws the character's own.
  // (Kofi has fitted denim, hoodie and sweater outfits; a blazer is not drawn for him.)
  assert.deepEqual(I.layers(look({ character: "kofi", hair: "crop", top: "blazer", hairColor: I.nativeLook("kofi").hairColor })), ["avatar-v2/illustrated/kofi/full.webp"]);
  assert.equal(I.drawn(look({ character: "omar", hair: "puff" }), "hair"), "curltop");
  for (const field of ["backdrop", "sticker"]) for (const character of C.bases) assert.equal(I.available(character, field, "mint"), true);
});

test("roster hair colours: own hair, and per head-swap style, never a colour without art", () => {
  const own = { ...look({}), ...I.nativeLook("kofi"), character: "kofi" };
  assert.equal(I.available("kofi", "hairColor", "h05", own), true);
  assert.equal(I.available("kofi", "hairColor", "h14", own), false, "fashion colours are not drawn");
  assert.deepEqual(I.layers({ ...own, hairColor: "h05" }), ["avatar-v2/illustrated/kofi/full.webp", "avatar-v2/illustrated/kofi/haircolor-h05.webp"]);
  // With a head-swap style, the style's own colour layer follows its head
  // and the own-hair colourway is not drawn.
  const braids = { ...own, hair: "braids", hairColor: "h05" };
  assert.equal(I.available("kofi", "hairColor", "h05", braids), true);
  assert.deepEqual(I.layers(braids), ["avatar-v2/illustrated/kofi/body.webp", "avatar-v2/illustrated/kofi/hair-braids.webp", "avatar-v2/illustrated/kofi/hair-braids.h05.webp"]);
  // Headscarf characters keep their scarf colourways (no hair colours).
  assert.equal(I.available("rana", "hairColor", "h05", { ...look({}), ...I.nativeLook("rana"), character: "rana" }), false);
});

test("ownership is unchanged: reward items still need their collection on any character", () => {
  for (const [field, value, collection] of [["backdrop", "hall", "champion"], ["sticker", "trophy", "champion"], ["backdrop", "spotlight", "elite"], ["sticker", "podium", "podium"]]) {
    const config = look({ character: "zahra", ...I.nativeLook("zahra"), [field]: value });
    assert.equal(C.validateConfig(config).ok, false, `${field}.${value} without ${collection}`);
    assert.equal(C.validateConfig(config, { ownedItems: new Set(C.itemsInCollection(collection)) }).ok, true, `${field}.${value} with ${collection}`);
  }
  // Choosing a person is identity: always free.
  for (const character of C.bases) assert.equal(C.validateConfig(look({ character })).ok, true, character);
});

test("earned portrait frames appear only for reward badges, and never in the full figure (the rank crown stays separate)", () => {
  const framed = R.render(look({ character: "omar", sticker: "trophy" }), { context: "portrait" });
  assert.match(framed, /ill-frame-champion/u);
  assert.doesNotMatch(R.render(look({ character: "omar", sticker: "star" }), { context: "portrait" }), /ill-frame/u);
  assert.doesNotMatch(R.render(look({ character: "omar", sticker: "trophy" }), { context: "full" }), /ill-frame/u);
  assert.ok(!Object.keys(C.items).some((key) => /crown/iu.test(key)), "no crown item");
});

test("a V1 classic look is never read as an illustrated V2 look", () => {
  assert.equal(C.normalizeForRender({ base: "amara", style: "ink", tone: "mint", badge: "✦" }).character, "none");
  const legacy = look(); delete legacy.character;
  assert.equal(C.validateConfig(legacy).ok, true, "V2 looks saved before the character field still validate");
});

test("reduced motion stops the frame effects", () => {
  const css = readFileSync(new URL("app.css", assets), "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.aa-illustrated image\.ill-frame-champion, \.aa-illustrated image\.ill-frame-elite \{ animation: none; \}/u);
});

test("roster outfit colours: drawn over their outfit only, hidden under the Champion cape", () => {
  const own = { ...look({}), ...I.nativeLook("kofi"), character: "kofi" };
  const hoodie = { ...own, top: "hoodie", topColor: "c13" };
  assert.equal(I.available("kofi", "topColor", "c13", hoodie), true);
  assert.equal(I.available("kofi", "topColor", "c03", hoodie), false, "no art, not offered");
  // The character's own head sits right after the replacement body, before any colourway.
  assert.deepEqual(I.layers(hoodie).slice(-3), ["avatar-v2/illustrated/kofi/top-hoodie.webp", "avatar-v2/illustrated/kofi/head.webp", "avatar-v2/illustrated/kofi/top-hoodie.c13.webp"]);
  // Kofi's cloak is worn over the outfit (capeOver): the outfit stays under it.
  assert.equal(M.bases.kofi.capeOver, true);
  assert.equal(I.layers({ ...hoodie, back: "cape" }).some((f) => f.includes("top-hoodie")), true);
  // A character whose Champion coat is a whole replacement body hides the outfit and its colour under it.
  const colours = [...Array(20).keys()].map((n) => `c${String(n).padStart(2, "0")}`);
  let checked = 0;
  for (const key of Object.keys(M.bases).filter((k) => M.bases[k].coatBody)) {
    const pOwn = { ...look({}), ...I.nativeLook(key), character: key };
    for (const top of Object.keys(M.bases[key].overlays.top || {})) {
      const colour = colours.find((c) => I.available(key, "topColor", c, { ...pOwn, top }));
      if (!colour) continue;
      checked += 1;
      assert.equal(I.layers({ ...pOwn, top, topColor: colour, back: "cape" }).some((f) => f.includes(`top-${top}`)), false, `${key} ${top}: the coat replaces the outfit`);
      assert.equal(I.layers({ ...pOwn, top, topColor: colour, back: "cape" }).some((f) => /top-[a-z]+\.c\d\d\.webp$/u.test(f)), false, `${key} ${top}: no outfit colour is drawn under the coat`);
    }
  }
  assert.ok(checked > 0, "a coat-body character with outfit colours is covered");
});

test("roster colourways never repaint a look that keeps the character's own colour keys", () => {
  for (const character of C.bases) {
    const own = { ...look({}), ...I.nativeLook(character), character };
    for (const top of C.fields.top.values) if (I.available(character, "top", top, own)) assert.equal(I.layers({ ...own, top }).some((f) => /top-[a-z]+\.c\d\d\.webp$/u.test(f)), false, `${character} ${top}`);
    for (const hair of C.fields.hair.values) if (I.available(character, "hair", hair, own)) assert.equal(I.layers({ ...own, hair }).some((f) => /hair-[a-z]+\.h\d\d\.webp$|haircolor-/u.test(f)), false, `${character} ${hair}`);
  }
});
