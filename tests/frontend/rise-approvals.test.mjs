// An artwork approval holds only for the exact files that were reviewed.
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkApprovals, rewardRevisions, token } from "../../scripts/lib/rise-approvals.mjs";

const root = path.resolve(import.meta.dirname, "../..");

test("nothing is approved yet, and nothing recorded is out of date", () => {
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, "rise/art/approvals.json"), "utf8")).approvals, []);
  assert.deepEqual(checkApprovals({ root }), []);
  assert.equal(checkApprovals({ root, requireAll: true }).length, 10, "a real season is not release-ready");
});

test("a changed file, master or wording invalidates an approval", (context) => {
  const copy = mkdtempSync(path.join(os.tmpdir(), "rise-approvals-"));
  context.after(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(path.join(root, "assets/rise"), path.join(copy, "assets/rise"), { recursive: true });
  cpSync(path.join(root, "rise/art/approvals.json"), path.join(copy, "rise/art/approvals.json"), { recursive: true });
  const manifestFile = path.join(copy, "assets/rise/manifest.json");
  const original = readFileSync(manifestFile, "utf8");

  const current = [...rewardRevisions(copy).rewards.values()];
  assert.equal(current.length, 10);
  const record = (rewards) => writeFileSync(path.join(copy, "rise/art/approvals.json"), JSON.stringify({ approvals: rewards.map((reward) => ({
    item: reward.item, revision: reward.revision, masterSha256: reward.masterSha256, outputs: reward.outputs,
    reviewedBy: "test", reviewedOn: "2000-01-01", reference: "fictional test record" })) }));
  const rows = current.map((reward) => ({ item_key: reward.item, reference: `test ${token(reward.revision)}` }));
  record(current);
  assert.deepEqual(checkApprovals({ root: copy, requireAll: true, database: rows }), []);

  // A database approval that names no revision, or another one, does not count.
  const stale = rows.map((row, i) => (i === 0 ? { ...row, reference: "approved by name only" } : row));
  assert.match(checkApprovals({ root: copy, database: stale }).join("\n"), /database approval is for other artwork/u);
  record(current.slice(1));
  assert.match(checkApprovals({ root: copy, database: rows }).join("\n"), /without a reviewed record/u);
  record(current);

  const edit = (change) => { const manifest = JSON.parse(original); change(manifest.assets); writeFileSync(manifestFile, JSON.stringify(manifest)); };
  const frame = (assets) => assets.find((asset) => asset.item === "rise.frame.relay");
  edit((assets) => { frame(assets).master.sha256 = "0".repeat(64); });
  assert.match(checkApprovals({ root: copy }).join("\n"), /rise\.frame\.relay: the artwork changed/u);
  edit((assets) => { assets.find((asset) => asset.item === "rise.title.kickoff").title = "Kick-off!"; });
  assert.match(checkApprovals({ root: copy }).join("\n"), /rise\.title\.kickoff: the artwork changed/u);
  writeFileSync(manifestFile, original);
  appendFileSync(path.join(copy, frame(JSON.parse(original).assets).outputs[0].path), "x");
  assert.match(checkApprovals({ root: copy }).join("\n"), /not the file the manifest describes/u);
});
