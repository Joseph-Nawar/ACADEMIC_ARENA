// The served Season 01 artwork must be exactly what the manifest says it is,
// made from masters that are exactly what the owner handed over.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";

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

test("every committed master is byte for byte the intake original", () => {
  assert.equal(intake.assets.length, 15);
  for (const asset of intake.assets) {
    const bytes = read(`rise/art/${asset.file}`);
    assert.equal(sha(bytes), asset.sha256, asset.file);
    assert.equal(bytes.length, asset.bytes, asset.file);
  }
  assert.deepEqual(drawn.map((a) => a.master.sha256).sort(), intake.assets.map((a) => a.sha256).sort());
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
