import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const script = readFileSync(new URL("../../scripts/db-backup.sh", import.meta.url), "utf8");
const guard = readFileSync(new URL("../../scripts/restore-guard.sql", import.meta.url), "utf8");
const restore = script.slice(script.indexOf('else\n  # The flag tables are not part of an export'));

// Excluded tables keep the target's own values, so the restore itself never
// resets a flag. Instead it must refuse a target that has one on.
test("restore runs the feature-flag guard before touching the target", () => {
  const guardCall = restore.indexOf("restore-guard.sql");
  assert.ok(guardCall > 0, "restore must call the guard");
  assert.ok(guardCall < restore.indexOf("shasum"), "the guard runs before the checksum, decrypt and apply steps");
  assert.ok(guardCall < restore.indexOf("restore.sql"), "the guard runs before the restore statement is built");
  assert.match(restore.slice(guardCall, guardCall + 700), /\|\|\s*\{[^}]*exit 1/u, "a failing or unreachable guard stops the restore");
});

test("the guard blocks any enabled flag, tolerates an older schema, and writes nothing", () => {
  assert.match(guard, /where enabled/u);
  assert.match(guard, /raise exception/u);
  assert.match(guard, /to_regclass\('app_private\.feature_flags'\) is not null/u);
  assert.doesNotMatch(guard, /\b(insert|update|delete|truncate|drop|alter)\b/iu);
});

test("both flag tables stay out of data exports", () => {
  assert.match(script, /-x app_private\.feature_flags(\s|$)/u);
  assert.match(script, /-x app_private\.feature_flag_dependencies(\s|$)/u);
});
