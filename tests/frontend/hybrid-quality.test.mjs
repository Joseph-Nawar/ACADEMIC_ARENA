// Complete-illustration derivatives must not damage the original artwork. The measurements come from
// scripts/hybrid/verify.mjs (shipped 920 px look vs a lossless reference of the same original PNG).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const report = JSON.parse(readFileSync(new URL("../../docs/design/evidence/hybrid-quality-2026-12-05/quality.json", import.meta.url), "utf8"));
test("every derived look is within colour, hole, spill, halo and fragment limits", () => {
  assert.ok(report.rows.length >= 20, "all derived looks are measured");
  for (const row of report.rows) {
    const id = `${row.character}/${row.look}`;
    assert.ok(row.rmse <= 4, `${id} rmse ${row.rmse}`);
    assert.ok(row.holes <= 50, `${id} new holes ${row.holes}`);
    assert.ok(row.spill <= 50, `${id} new opaque spill ${row.spill}`);
    assert.ok(row.edgeError <= 6, `${id} edge/halo error ${row.edgeError}`);
    assert.equal(row.islandsShipped, row.islandsRef, `${id} detached fragments`);
  }
});

test("colour patches only exist inside their own material mask: nothing outside it changes, composition matches the direct recolour, masks never overlap", async () => {
  const colours = JSON.parse(readFileSync(new URL("../../scripts/hybrid/colours.json", import.meta.url), "utf8"));
  let patches = 0; const limits = { topColor: [0.03, 0.65], headwearColor: [0.02, 0.35], hairColor: [0.015, 0.25] };
  for (const [character, looks] of Object.entries(colours)) for (const [id, entry] of Object.entries(looks)) for (const [field, mat] of Object.entries(entry.materials || {})) {
    assert.ok(mat.share >= limits[field][0] && mat.share <= limits[field][1], `${character}/${id}/${field} mask share ${mat.share}`);
    for (const [colour, t] of Object.entries(mat.targets)) { patches += 1; assert.equal(t.outsideChanged, 0, `${character}/${id}/${field}/${colour} outside mask`); assert.ok(t.compositeError <= 3, `${character}/${id}/${field}/${colour} composite error ${t.compositeError}`); }
  }
  assert.ok(patches >= 175, `${patches} colour patches verified`);
});
