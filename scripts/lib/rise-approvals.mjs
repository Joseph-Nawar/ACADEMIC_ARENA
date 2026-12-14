// Ties an artwork approval to the bytes that were reviewed. The database records
// approval against a reward's key only, so this is what notices changed art.
//
// A revision is a hash of everything a reviewer saw for one reward: the master's
// hash and every served file's hash (for a title, its wording). rise/art/approvals.json
// records which revision was approved; it starts empty.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
export const token = (revision) => `rev:${revision.slice(0, 12)}`;

export function rewardRevisions(root) {
  const manifest = json(path.join(root, "assets/rise/manifest.json"));
  const problems = [];
  const rewards = new Map();
  for (const asset of manifest.assets) {
    if (!asset.item) continue;
    const outputs = (asset.outputs || []).map((output) => {
      const file = path.join(root, output.path);
      if (!existsSync(file) || sha256(readFileSync(file)) !== output.sha256) problems.push(`${asset.item}: ${output.path} is not the file the manifest describes`);
      return output.sha256;
    }).sort();
    const seen = asset.master ? { item: asset.item, master: asset.master.sha256, outputs } : { item: asset.item, title: asset.title };
    rewards.set(asset.item, { item: asset.item, title: asset.title, masterSha256: asset.master?.sha256 ?? null, outputs, revision: sha256(JSON.stringify(seen)) });
  }
  return { rewards, problems };
}

// requireAll: every reward must be approved (before a real season).
// database: rows of app_private.rise_artwork_approvals, [{ item_key, reference }].
export function checkApprovals({ root, requireAll = false, database = null }) {
  const { rewards, problems } = rewardRevisions(root);
  const recorded = new Map();
  for (const entry of json(path.join(root, "rise/art/approvals.json")).approvals) {
    const current = rewards.get(entry.item);
    recorded.set(entry.item, entry);
    if (!current) { problems.push(`${entry.item}: approved, but no such reward exists`); continue; }
    if (entry.revision !== current.revision) problems.push(`${entry.item}: the artwork changed after it was approved; review it again`);
    if (entry.masterSha256 !== current.masterSha256 || JSON.stringify(entry.outputs) !== JSON.stringify(current.outputs)) problems.push(`${entry.item}: the recorded hashes are not the current ones`);
    for (const key of ["reviewedBy", "reviewedOn", "reference"]) if (!entry[key]) problems.push(`${entry.item}: the record lacks ${key}`);
  }
  if (requireAll) for (const item of rewards.keys()) if (!recorded.has(item)) problems.push(`${item}: not approved`);
  if (database) {
    const rows = new Map(database.map((row) => [row.item_key, row.reference]));
    for (const [item, reference] of rows) {
      const current = rewards.get(item);
      if (!current || !recorded.has(item)) problems.push(`${item}: approved in the database without a reviewed record here`);
      else if (!String(reference).includes(token(current.revision))) problems.push(`${item}: the database approval is for other artwork (needs ${token(current.revision)})`);
    }
    if (requireAll) for (const item of rewards.keys()) if (!rows.has(item)) problems.push(`${item}: not approved in the database`);
  }
  return problems;
}
