// Release readiness for the season artwork. Reads files only; changes nothing.
//   node scripts/rise-release-check.mjs                  approvals still match the artwork
//   node scripts/rise-release-check.mjs --list           current revision and hashes per reward
//   node scripts/rise-release-check.mjs --require-all [--database rows.json]
//                                                        before a real season may open
// rows.json is the output of, run by the database owner:
//   select coalesce(json_agg(json_build_object('item_key', item_key, 'reference', reference)), '[]')
//   from app_private.rise_artwork_approvals;
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { checkApprovals, rewardRevisions, token } from "./lib/rise-approvals.mjs";

const root = path.resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: { list: { type: "boolean" }, "require-all": { type: "boolean" }, database: { type: "string" } }, strict: true });
if (values.list) {
  for (const reward of rewardRevisions(root).rewards.values()) {
    console.log(JSON.stringify({ item: reward.item, revision: reward.revision, databaseReferenceMustContain: token(reward.revision), masterSha256: reward.masterSha256, outputs: reward.outputs }));
  }
} else {
  const database = values.database ? JSON.parse(readFileSync(values.database, "utf8")) : null;
  const problems = checkApprovals({ root, requireAll: values["require-all"] === true, database });
  for (const problem of problems) console.error(`STOP ${problem}`);
  console.log(problems.length ? `Artwork is not release-ready: ${problems.length} problem(s).`
    : values["require-all"] ? "Every reward's current artwork is approved." : "No recorded approval is out of date.");
  process.exitCode = problems.length ? 1 : 0;
}
