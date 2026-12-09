// Offline artwork intake (scripts/art-intake): the candidate rules must match
// the production asset gate, never touch production keys, and leave the V2
// configuration and reward ownership rules unchanged.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FAMILIES, PRODUCTION_KEYS, deliveryCanvas, deliveryReport, keyErrors, labelErrors, portraitWindow, promotionDraft } from "../../scripts/art-intake/registry.mjs";
import { modelChecks } from "../../scripts/art-intake/verify.mjs";

const app = readFileSync(new URL("../../assets/app.js", import.meta.url), "utf8");
const shipped = [.../const characterIds = \[([^\]]+)\]/u.exec(app)[1].matchAll(/"([a-z0-9]+)"/gu)].map((m) => m[1]);
const info = (over = {}) => ({ width: 1024, height: 1536, transparent: 0.6, partial: 0.02, bbox: { x0: 100, y0: 60, x1: 900, y1: 1535, w: 801, h: 1476 },
  background: { transparentBorder: 1, checker: false, solid: false, color: null }, ...over });

test("the original nine stay first and unchanged in the allowlist", () => assert.deepEqual(shipped.slice(0, 9), [...PRODUCTION_KEYS]));

test("candidate keys are new, safe identifiers", () => {
  assert.deepEqual(keyErrors("zahra"), []);
  assert.ok(keyErrors("omar").length, "production keys are edited, never re-registered");
  for (const bad of ["Zahra", "1abc", "a", "../x", "zahra-2", "averyveryverylongkey"]) assert.ok(keyErrors(bad).length, bad);
});

test("labels are mood words, never identities", () => {
  assert.deepEqual(labelErrors("DARING"), []);
  for (const bad of ["HIJAB", "BLACK", "WOMAN", "WHEELCHAIR", "daring", "A"]) assert.ok(labelErrors(bad).length, bad);
});

test("deliveries: transparent passes; checkerboard and unkeyable backdrops are refused; edges are checked", () => {
  assert.equal(deliveryReport(info(), info(), "ink").ok, true);
  const checker = info({ transparent: 0, background: { transparentBorder: 0, checker: true, solid: false } });
  assert.equal(deliveryReport(checker, checker, "ink").ok, false);
  const busy = info({ transparent: 0, background: { transparentBorder: 0, checker: false, solid: false } });
  assert.equal(deliveryReport(busy, busy, "ink").ok, false);
  const green = info({ transparent: 0, background: { transparentBorder: 0, checker: false, solid: true, color: [0, 255, 0] } });
  const keyed = deliveryReport(green, info(), "ink");
  assert.equal(keyed.ok, true); assert.match(keyed.fixes[0], /backdrop/u);
  const cut = info({ bbox: { x0: 0, y0: 60, x1: 900, y1: 1535, w: 901, h: 1476 } });
  assert.equal(deliveryReport(cut, cut, "ink").ok, false, "a figure cut at the side is refused");
  const clippedTop = info({ bbox: { x0: 100, y0: 0, x1: 900, y1: 1535, w: 801, h: 1536 } });
  assert.equal(deliveryReport(clippedTop, clippedTop, "ink").ok, false, "a head cut at the top is refused");
  const tight = info({ bbox: { x0: 100, y0: 3, x1: 900, y1: 1535, w: 801, h: 1533 } });
  assert.equal(deliveryReport(tight, tight, "ink").ok, true, "a tight but unclipped top margin is accepted");
  const small = info({ bbox: { x0: 100, y0: 900, x1: 500, y1: 1535, w: 401, h: 636 } });
  assert.equal(deliveryReport(small, small, "ink").ok, false, "a figure too small to downscale cleanly is refused");
});

test("output canvases match the production asset gate", () => {
  assert.deepEqual(deliveryCanvas("cartoon3d", 0.75), { width: 418, height: 418, topMargin: FAMILIES.cartoon3d.topMargin });
  for (const aspect of [0.3, 0.7, 1.4]) {
    const c = deliveryCanvas("ink", aspect);
    assert.equal(c.height, 840);
    assert.ok(c.width / c.height >= 0.6 - 0.002 && c.width / c.height <= 0.85 + 0.002, `${aspect} → ${c.width}`);
  }
});

test("3D portraits use the production crop window", () => {
  assert.deepEqual(portraitWindow("cartoon3d", { y0: 10, h: 408 }, 209), { cx: 209, cy: 145, size: 262 });
  assert.equal(portraitWindow("cartoon3d", { y0: 10, h: 408 }, 400).cx, 418 - 131, "the window stays inside the square");
  assert.deepEqual(portraitWindow("ink", { y0: 0, h: 840 }, 300, { cx: 1, cy: 2, size: 3 }), { cx: 1, cy: 2, size: 3 });
});

test("the promotion draft only lists approved candidates and covers every allowlist", () => {
  const draft = promotionDraft({ zahra: { status: "approved", label: "DARING" }, kofi: { status: "candidate", label: "DREAMY" } });
  assert.deepEqual(draft.keys, [...PRODUCTION_KEYS, "zahra"]);
  assert.equal(draft.files.length, 4);
  for (const name of ["student_avatar_configs_character_key_check", "campus_wins_submissions_approved_avatar_key_check",
    "published_leaderboard_rows_avatar_key_check", "campus_wins_public_avatar_key_check", "published_level_row_artwork_character_key_check"]) {
    assert.match(draft.sql, new RegExp(name, "u"));
  }
  assert.doesNotMatch(draft.sql, /kofi/u);
  assert.match(draft.sql, /approved_avatar_key is null or/u, "the nullable submission column stays nullable");
});

test("adding characters cannot change V2 validation or reward ownership", () => {
  for (const [message, ok] of modelChecks()) assert.ok(ok, message);
});
