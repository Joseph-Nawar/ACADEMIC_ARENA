// The hosted staging acceptance script builds its fictional fixture looks from the shipped Character Studio V1 manifest.
// Its --plan mode checks them locally (catalogue-valid, exact approved illustration, colour patches drawn) and contacts
// nothing hosted. Keeping it in the unit suite means the script cannot silently drift from the shipped artwork.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("staging acceptance fixtures resolve to approved V1 looks (local plan mode, no hosted access)", () => {
  const script = fileURLToPath(new URL("../../scripts/b3-staging-acceptance.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [script, "--plan"], { encoding: "utf8", env: { ...process.env, SUPABASE_ACCESS_TOKEN: "" } });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /PLAN OK/u);
  assert.match(run.stdout, /Nothing hosted was contacted/u);
  assert.match(run.stdout, /leo\/looks\/reward-coat/u);
});
