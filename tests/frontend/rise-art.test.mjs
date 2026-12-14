// The served Season 01 artwork must be exactly what the manifest says it is,
// recorded as made from the masters the owner handed over. The master files are
// kept outside the repository and are checked wherever they are present.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import { inspectMasters, RESTORE } from "../../scripts/lib/rise-masters.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(join(root, path));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(read("assets/rise/manifest.json"));
const intake = JSON.parse(read("rise/art/intake-manifest.json"));
const drawn = manifest.assets.filter((asset) => asset.type !== "title");
const sandbox = { window: {} };
vm.runInNewContext(read("assets/rise-art-map.js").toString(), sandbox);
const map = sandbox.window.AcademicArenaRiseArt;

// Width, height and alpha flag from a WebP header.
function webp(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4) + bytes.toString("ascii", 8, 12), "RIFFWEBP");
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3), alpha: (bytes[20] & 0x10) !== 0 };
  if (chunk === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff, alpha: false };
  assert.equal(chunk, "VP8L");
  const bits = bytes.readUInt32LE(21);
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff), alpha: ((bits >>> 28) & 1) === 1 };
}

test("the manifest records exactly the intake originals as its sources", () => {
  assert.equal(intake.assets.length, 15);
  assert.equal(drawn.length, 15);
  for (const asset of drawn) {
    const source = intake.assets.find((item) => `rise/art/${item.file}` === asset.master.path);
    assert.ok(source, asset.id);
    for (const key of ["sha256", "bytes", "width", "height"]) assert.equal(asset.master[key], source[key], `${asset.id} ${key}`);
    assert.equal(asset.master.originalFilename, source.original_filename, asset.id);
  }
});

test("master files, where present, are byte for byte the intake originals", (context) => {
  const found = inspectMasters(root);
  if (found.state === "none") { context.skip(`UNAVAILABLE: no master files here, so they were not verified. ${RESTORE}`); return; }
  assert.deepEqual(found.problems, [], `${found.present} of ${found.expected} masters present`);
});

test("some masters, or a changed one, fail; the pipeline then touches nothing", (context) => {
  const copy = mkdtempSync(join(os.tmpdir(), "rise-masters-"));
  context.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const path of ["scripts/rise-art.mjs", "scripts/lib/rise-masters.mjs"]) cpSync(join(root, path), join(copy, path), { recursive: true });
  const small = (name) => ({ file: `masters/${name}.png`, bytes: 1, sha256: sha(Buffer.from("x")) });
  mkdirSync(join(copy, "rise/art/masters"), { recursive: true });
  mkdirSync(join(copy, "assets/rise"), { recursive: true });
  writeFileSync(join(copy, "assets/rise/served.webp"), "served");
  writeFileSync(join(copy, "rise/art/intake-manifest.json"), JSON.stringify({ assets: [small("a"), small("b")] }));
  assert.equal(inspectMasters(copy).state, "none");
  writeFileSync(join(copy, "rise/art/masters/a.png"), "x");
  assert.equal(inspectMasters(copy).state, "partial");
  assert.deepEqual(inspectMasters(copy).problems, ["masters/b.png: missing"]);
  writeFileSync(join(copy, "rise/art/masters/b.png"), "y");
  assert.deepEqual(inspectMasters(copy).problems, ["masters/b.png: differs from the intake original"]);

  cpSync(join(root, "node_modules/playwright"), join(copy, "node_modules/playwright"), { recursive: true });
  cpSync(join(root, "node_modules/playwright-core"), join(copy, "node_modules/playwright-core"), { recursive: true });
  const run = spawnSync(process.execPath, ["scripts/rise-art.mjs"], { cwd: copy, encoding: "utf8" });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /Nothing was changed[\s\S]*masters\/b\.png/u);
  assert.equal(readFileSync(join(copy, "assets/rise/served.webp"), "utf8"), "served");
});

test("every served file matches its manifest entry, its name and the browser map", () => {
  const listed = [];
  for (const asset of drawn) {
    for (const output of asset.outputs) {
      const bytes = read(output.path);
      const picture = webp(bytes);
      assert.equal(sha(bytes), output.sha256, output.path);
      assert.equal(bytes.length, output.bytes, output.path);
      assert.deepEqual([picture.width, picture.height], [output.width, output.height], output.path);
      assert.ok(output.path.includes(`.${output.sha256.slice(0, 10)}.webp`), "the name carries the content hash, so it can be cached for good");
      assert.equal(map[output.size === "full" ? asset.id : `${asset.id}@${output.size}`], output.path);
      if (["emblem", "frame", "accent", "banner", "insignia"].includes(asset.type)) assert.ok(picture.alpha, `${output.path} must keep real transparency`);
      listed.push(output.path);
    }
  }
  assert.equal(Object.keys(map).length, listed.length);
  const onDisk = readdirSync(join(root, "assets/rise")).filter((name) => name !== "manifest.json").map((name) => `assets/rise/${name}`);
  assert.deepEqual(onDisk.sort(), listed.sort(), "nothing unlisted is served");
});

test("all ten seasonal rewards are listed and none is marked approved", () => {
  const rewards = manifest.assets.filter((asset) => asset.item);
  assert.equal(new Set(rewards.map((asset) => asset.item)).size, 10);
  assert.ok(manifest.assets.every((asset) => asset.approval === "provisional"));
});

test("masters are never part of a build", () => {
  assert.doesNotMatch(read("scripts/build.mjs").toString(), /rise\/art|masters/u);
  assert.match(read("public/_headers").toString(), /\/assets\/rise\/\*\n {2}! Cache-Control\n {2}Cache-Control: public, max-age=31536000, immutable/u);
});
