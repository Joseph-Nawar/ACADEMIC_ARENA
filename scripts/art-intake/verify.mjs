// OFFLINE artwork intake: checks every registered candidate against the same
// delivery rules as the production asset gate (tests/frontend/avatar-assets.test.mjs),
// and checks that adding a character cannot change the V2 configuration,
// cosmetic ownership or reward rules.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import "../../assets/avatar-v2/catalog.js";
import { FAMILIES, PRODUCTION_KEYS, keyErrors, labelErrors } from "./registry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const C = globalThis.AcademicArenaAvatarCatalog;

export function pngInfo(buffer) {
  if (buffer.subarray(1, 4).toString("latin1") !== "PNG") return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), alpha: buffer[25] === 6 || buffer[25] === 4 };
}
export function jpegInfo(buffer) {
  if (buffer.readUInt16BE(0) !== 0xffd8) return null;
  for (let offset = 2; offset < buffer.length;) {
    const marker = buffer.readUInt16BE(offset);
    if (marker >= 0xffc0 && marker <= 0xffc2) return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
    offset += 2 + buffer.readUInt16BE(offset + 2);
  }
  return null;
}
// The production asset gate's rules, per delivery file.
export const FILE_RULES = [
  ["-ink.png", pngInfo, (i) => i.alpha && i.height >= 480 && i.height <= 900 && i.width / i.height >= 0.6 && i.width / i.height <= 0.85, FAMILIES.ink.maxKb],
  ["-face.png", pngInfo, (i) => i.alpha && i.width === 256 && i.height === 256, FAMILIES.ink.face.maxKb],
  ["-3d.png", pngInfo, (i) => i.alpha && i.width === 418 && i.height === 418, FAMILIES.cartoon3d.maxKb],
  ["-3d-face.jpg", jpegInfo, (i) => i.width === 180 && i.height === 180, FAMILIES.cartoon3d.face.maxKb],
];

// Rules that hold for any character key: a V2 config does not depend on the
// base character, and reward items still need ownership.
export function modelChecks() {
  const results = [];
  const base = { ...C.DEFAULT_CONFIG, details: [] };
  results.push(["a V2 config validates without reference to any base character", C.validateConfig(base).ok]);
  for (const collection of ["elite", "podium", "champion"]) {
    const items = C.itemsInCollection(collection);
    const [slotKey] = items; const [slot, value] = slotKey.split(".");
    const field = Object.keys(C.fields).find((name) => C.fields[name].slot === slot);
    const wearing = { ...base, [field]: value };
    const owned = new Set(items);
    results.push([`${collection} items exist (${items.length})`, items.length > 0]);
    results.push([`wearing ${slotKey} without owning ${collection} is refused`, !C.validateConfig(wearing).ok]);
    results.push([`wearing ${slotKey} while owning ${collection} is accepted`, C.validateConfig(wearing, { ownedItems: owned }).ok]);
  }
  return results;
}

export default async function verifyCandidates(registry, workspace) {
  let failures = 0;
  const report = (ok, message) => { console.log(`${ok ? "✓" : "✗"} ${message}`); if (!ok) failures += 1; };
  const app = readFileSync(path.join(root, "assets/app.js"), "utf8");
  const shipped = [.../const characterIds = \[([^\]]+)\]/u.exec(app)[1].matchAll(/"([a-z0-9]+)"/gu)].map((m) => m[1]);
  report(JSON.stringify(shipped.slice(0, 9)) === JSON.stringify(PRODUCTION_KEYS), "the original nine stay first and unchanged in the allowlist");
  for (const [key, entry] of Object.entries(registry)) {
    console.log(`\n${key} (${entry.status}, ${entry.label})`);
    for (const e of keyErrors(key, { ...registry, [key]: { ...entry, status: "candidate" } })) report(false, e);
    for (const e of labelErrors(entry.label)) report(false, e);
    console.log(shipped.includes(key) ? "· integrated on this branch (allowlists + migration 202611280001); not released" : "· candidate only (not in any allowlist)");
    report(Boolean(entry.complete), "3D Cartoon art delivered");
    if (entry.comic === "deferred") console.log("· Comic Original deferred (owner direction): the app shows the 3D art in its place");
    for (const [suffix, parse, valid, maxKb] of FILE_RULES) {
      if (entry.comic === "deferred" && (suffix === "-ink.png" || suffix === "-face.png")) continue;
      const file = path.join(workspace, "candidates", key, `${key}${suffix}`);
      if (!existsSync(file)) { report(false, `${key}${suffix} missing`); continue; }
      const info = parse(readFileSync(file));
      report(Boolean(info && valid(info)), `${key}${suffix} format ${info ? `${info.width}×${info.height}${info.alpha === false ? " (no alpha)" : ""}` : "unreadable"}`);
      const size = Math.round(statSync(file).size / 1024);
      report(size <= maxKb, `${key}${suffix} ${size} KB ≤ ${maxKb} KB`);
    }
    report(Boolean(entry.provenance) && !/to be recorded/u.test(entry.provenance) || entry.status !== "approved", "provenance and licence recorded before approval");
  }
  console.log("\nModel compatibility");
  for (const [message, ok] of modelChecks()) report(ok, message);
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  return failures;
}
