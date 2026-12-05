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
