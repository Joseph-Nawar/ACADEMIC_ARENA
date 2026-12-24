// The original PNG masters are kept outside the repository (rise/art/masters/ is
// ignored). Where they are present they must be exactly the intake originals.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// state: "all", "none" or "partial"; problems: missing or modified masters.
export function inspectMasters(root) {
  const intake = JSON.parse(readFileSync(path.join(root, "rise/art/intake-manifest.json"), "utf8"));
  const problems = [];
  let present = 0;
  for (const asset of intake.assets) {
    const file = path.join(root, "rise/art", asset.file);
    if (!existsSync(file)) { problems.push(`${asset.file}: missing`); continue; }
    present += 1;
    const bytes = readFileSync(file);
    if (bytes.length !== asset.bytes || createHash("sha256").update(bytes).digest("hex") !== asset.sha256) problems.push(`${asset.file}: differs from the intake original`);
  }
  return { expected: intake.assets.length, present, state: present === 0 ? "none" : present === intake.assets.length ? "all" : "partial", problems };
}

export const RESTORE = "Restore them from the external artwork archive: unzip ascent-artwork-masters.zip 'masters/*' -d rise/art";
