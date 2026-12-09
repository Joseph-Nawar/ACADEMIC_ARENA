#!/usr/bin/env node
// OFFLINE artwork intake for externally produced illustrations (never shipped,
// never deployed). Workspace: art-intake/ (git-ignored). See
// docs/design/artwork-integration-spec.md for what to deliver.
//
//   node scripts/art-intake/intake.mjs check <image> --family ink|cartoon3d
//   node scripts/art-intake/intake.mjs character <key> --label MOOD [--ink <image>] [--3d <image>]
//        [--portrait-ink cx,cy,size] [--portrait-3d cx,cy,size] [--frame-3d 0.5] [--provenance text] [--force]
//   node scripts/art-intake/intake.mjs edit <name> --original <production png> --edited <image> --mask <edit mask> [--grow 3] [--wide]
//   node scripts/art-intake/intake.mjs preview            (candidates inside the real demo layouts)
//   node scripts/art-intake/intake.mjs verify             (formats, allowlist safety, V2 + ownership compatibility)
//   node scripts/art-intake/intake.mjs status <key> candidate|approved|rejected
//   node scripts/art-intake/intake.mjs promotion-draft    (allowlist + SQL draft for approved candidates)
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { FAMILIES, PRODUCTION_KEYS, deliveryCanvas, deliveryReport, keyErrors, labelErrors, portraitWindow, promotionDraft } from "./registry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
export const WORKSPACE = path.join(root, "art-intake");
const REGISTRY = path.join(WORKSPACE, "registry.json");
const [command, ...rest] = process.argv.slice(2);
const opt = (name) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
const flag = (name) => rest.includes(`--${name}`);
const positional = rest.find((arg, i) => !arg.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--") && !["--force"].includes(rest[i - 1])));
const readRegistry = () => (existsSync(REGISTRY) ? JSON.parse(readFileSync(REGISTRY, "utf8")) : {});
const writeRegistry = (registry) => { mkdirSync(WORKSPACE, { recursive: true }); writeFileSync(REGISTRY, `${JSON.stringify(registry, null, 2)}\n`); };
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);
const abs = (file) => path.resolve(process.cwd(), file);
const kb = (file) => Math.round(statSync(file).size / 1024);
const fail = (message) => { console.error(`✗ ${message}`); process.exit(1); };
const parseWindow = (value) => { if (!value) return undefined; const [cx, cy, size] = value.split(",").map(Number); return { cx, cy, size }; };

function printReport(label, info, report) {
  console.log(`\n${label}: ${info.width}×${info.height}, transparent ${(info.transparent * 100).toFixed(0)} %, figure ${info.bbox ? `${info.bbox.w}×${info.bbox.h}` : "none"}`);
  for (const p of report.problems) console.log(`  ✗ ${p}`);
  for (const f of report.fixes) console.log(`  ~ ${f}`);
  for (const n of report.notes) console.log(`  · ${n}`);
  if (report.ok) console.log("  ✓ usable");
}

// Reads a delivery, removing a flat backdrop when there is no transparency.
async function ingest(cv, file, family) {
  let src = dataUrl(file);
  const info = await cv.call("analyze", src);
  let usable = info;
  if (info.transparent < 0.02 && info.background.solid && !info.background.checker) {
    src = await cv.call("keyOut", src, { color: info.background.color });
    usable = await cv.call("analyze", src);
  }
  const report = deliveryReport(info, usable, family);
  if (usable !== info) {
    const tinted = await cv.call("spill", src, info.background.color);
    if (tinted > 150) report.notes.push(`${tinted} px are still tinted by the backdrop (fine hair or translucent edges): review at full size; a transparent PNG avoids this`);
  }
  return { src, info, usable, report };
}

async function prepareFamily(cv, key, family, source, override) {
  const f = FAMILIES[family];
  const { src, info, usable: keyed, report } = await ingest(cv, source, family);
  printReport(`${key} ${family} (${path.basename(source)})`, info, report);
  if (!report.ok && !flag("force")) fail(`${family} delivery rejected; fix the problems above (or pass --force to preview anyway)`);
  const canvasSize = deliveryCanvas(family, keyed.bbox.w / keyed.bbox.h);
  const frameTo = Number(opt(family === "ink" ? "frame-ink" : "frame-3d") ?? 1);
  const placed = await cv.call("place", src, { ...canvasSize, frameTo });
  const dir = path.join(WORKSPACE, "candidates", key); mkdirSync(dir, { recursive: true });
  const full = path.join(dir, `${key}${f.suffix}`); writeDataUrl(full, placed.png);
  const out = await cv.call("analyze", placed.png);
  const window = portraitWindow(family, out.bbox, out.head.cx, override);
  const face = path.join(dir, `${key}${f.face.suffix}`);
  writeDataUrl(face, await cv.call("crop", placed.png, { ...window, out: f.face.size, backdrop: f.face.backdrop,
    type: f.face.backdrop ? "image/jpeg" : "image/png", quality: f.face.quality }));
  const notes = [...report.fixes, ...report.notes];
  if (frameTo < 1) notes.push(`full-body delivery cut to the upper ${Math.round(frameTo * 100)} % of the figure (production upper-body framing)`);
  if (placed.upscaled) notes.push("the source was upscaled: deliver a larger image");
  if (placed.limitedBy !== "height") notes.push(`fitted by ${placed.limitedBy}`);
  for (const [file, max] of [[full, f.maxKb], [face, f.face.maxKb]]) if (kb(file) > max) notes.push(`${path.basename(file)} is ${kb(file)} KB (limit ${max} KB)`);
  console.log(`  → ${path.relative(root, full)} (${canvasSize.width}×${canvasSize.height}, ${kb(full)} KB), ${path.relative(root, face)} (${kb(face)} KB), portrait ${JSON.stringify(window)}`);
  return { source: path.basename(source), sourceSha256: sha(source), sourceSize: `${info.width}x${info.height}`, portrait: window, notes };
}

async function character() {
  const key = positional; const label = opt("label");
  if (!key) fail("usage: character <key> --label MOOD --ink <image> --3d <image>");
  const registry = readRegistry();
  const errors = [...keyErrors(key, registry), ...(label ? labelErrors(label) : ["--label is required (a mood word such as FOCUSED)"])];
  if (errors.length) fail(errors.join("; "));
  const sources = { ink: opt("ink"), cartoon3d: opt("3d") };
  if (!sources.ink && !sources.cartoon3d) fail("give --ink and/or --3d");
  const cv = await openCanvas();
  const entry = { label, status: "candidate", families: {}, added: new Date().toISOString().slice(0, 10), ...(registry[key]?.families ? { families: registry[key].families } : {}) };
  for (const family of ["ink", "cartoon3d"]) {
    if (!sources[family]) continue;
    entry.families[family] = await prepareFamily(cv, key, family, abs(sources[family]), parseWindow(opt(family === "ink" ? "portrait-ink" : "portrait-3d")));
  }
  await cv.close();
  // 3D Cartoon first (owner direction, 2026-11-28): a character is complete
  // with its 3D art; Comic Original expansion is deferred, not missing.
  entry.complete = Boolean(entry.families.cartoon3d);
  entry.comic = entry.families.ink ? "delivered" : "deferred";
  entry.provenance = opt("provenance") || registry[key]?.provenance || "external image tool; licence and human review to be recorded before approval";
  registry[key] = entry; writeRegistry(registry);
  console.log(`\nRegistered candidate "${key}" (${entry.complete ? `3D ready, Comic ${entry.comic}` : "3D art still needed"}). Next: node scripts/art-intake/intake.mjs preview`);
}

async function check() {
  const file = positional; const family = opt("family");
  if (!file || !FAMILIES[family]) fail("usage: check <image> --family ink|cartoon3d");
  const cv = await openCanvas();
  const { info, report } = await ingest(cv, abs(file), family);
  printReport(path.basename(file), info, report);
  await cv.close();
  process.exitCode = report.ok ? 0 : 1;
}

async function edit() {
  const name = positional; const original = opt("original"); const edited = opt("edited"); const mask = opt("mask");
  if (!name || !original || !edited || !mask) fail("usage: edit <name> --original <png> --edited <image> --mask <edit mask png>");
  const cv = await openCanvas();
  let editedSrc = dataUrl(abs(edited));
  const info = await cv.call("analyze", editedSrc);
  if (info.background.checker) fail("the edited image has a painted checkerboard instead of transparency; ask for a transparent PNG or a flat #00FF00 background");
  if (info.transparent < 0.02) {
    if (!info.background.solid) fail("the edited image has no transparency and no flat backdrop to remove");
    editedSrc = await cv.call("keyOut", editedSrc, { color: info.background.color });
    console.log(`~ removed the flat backdrop rgb(${info.background.color.join(",")})`);
  }
  const result = await cv.call("registerEdit", dataUrl(abs(original)), editedSrc, dataUrl(abs(mask)), { grow: Number(opt("grow") ?? 3), wide: flag("wide") });
  await cv.close();
  const dir = path.join(WORKSPACE, "edits", name); mkdirSync(dir, { recursive: true });
  cpSync(abs(original), path.join(dir, "1-original.png"));
  writeDataUrl(path.join(dir, "2-edited-as-delivered.png"), editedSrc);
  writeDataUrl(path.join(dir, "3-edited-registered.png"), result.registered);
  writeDataUrl(path.join(dir, "4-layer.png"), result.layer);
  writeDataUrl(path.join(dir, "5-composite.png"), result.composite);
  writeDataUrl(path.join(dir, "6-difference.png"), result.diff);
  const drift = result.protectedDrift * 100; const share = result.editedShare * 100;
  const meanDelta = result.protectedMeanDelta;
  // The composite always keeps the ORIGINAL pixels outside the editable region,
  // so a re-rendered face is discarded; what matters is that the outlines line up.
  const verdict = result.residual > 18 ? "REJECT: the edited figure does not line up with the original (re-posed or re-drawn). The garment would not fit: re-run the edit on the supplied image without changing pose or framing."
    : share < 20 ? "CHECK: little of the garment changed. Was the edit applied?"
      : drift > 1.5 || meanDelta > 14 ? `CHECK: the tool also re-rendered the protected region (mean colour shift ${meanDelta.toFixed(1)}). Those pixels are discarded (the original face, hands and other clothing are kept), so check the seams where the new garment meets the neck, hands and straps.`
        : "PASS: outlines line up and the protected region is unchanged; review the layer edges at full size.";
  const metrics = { transform: result.transform, residual: +result.residual.toFixed(2), protectedDriftPercent: +drift.toFixed(2), protectedMeanColourDelta: +meanDelta.toFixed(1), garmentChangedPercent: +share.toFixed(1), verdict };
  writeFileSync(path.join(dir, "metrics.json"), `${JSON.stringify(metrics, null, 2)}\n`);
  const panel = (file, title, note) => `<figure><div class="art"><img src="${file}" alt=""></div><figcaption><b>${title}</b><br>${note}</figcaption></figure>`;
  writeFileSync(path.join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>Edit inspection · ${name}</title><style>
body{margin:24px;font:14px/1.45 system-ui;background:#f7f2e8;color:#1d2a2a}h1{margin:0 0 6px;font-size:20px}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
figure{margin:0;background:#fff;border-radius:12px;padding:10px}.art{background:repeating-conic-gradient(#e9e4da 0 25%,#fff 0 50%) 0 0/16px 16px;border-radius:8px;display:grid;place-items:center;height:440px}
.art img{max-width:100%;max-height:440px}figcaption{margin-top:6px;color:#56605c}.v{padding:10px 12px;border-radius:10px;background:${verdict.startsWith("PASS") ? "#dff3e4" : verdict.startsWith("CHECK") ? "#fff3cd" : "#fde0dc"};margin:8px 0 16px}
code{font-size:12px}</style><h1>Edit inspection · ${name}</h1><div class="v"><b>${verdict}</b><br>Protected region changed: ${drift.toFixed(2)} % of pixels, mean colour shift ${meanDelta.toFixed(1)} · garment changed: ${share.toFixed(1)} % · registration residual ${result.residual.toFixed(1)} · scale ${result.transform.scale.toFixed(4)}, offset ${result.transform.dx.toFixed(1)}, ${result.transform.dy.toFixed(1)} px</div>
<div class="grid">${panel("1-original.png", "1 · Original (production)", path.relative(root, abs(original)))}${panel("2-edited-as-delivered.png", "2 · Edited image as delivered", `${path.basename(edited)} (backdrop removed if needed)`)}${panel("3-edited-registered.png", "3 · Edited, registered to the original", "Scaled and shifted to the production frame")}
${panel("4-layer.png", "4 · Extracted layer", "Only the editable region (grown by a few px), transparent elsewhere")}${panel("5-composite.png", "5 · Final composition", "Original + layer: what the app would show")}${panel("6-difference.png", "6 · Difference", "Red: changes in the protected region (faint red on ink lines is resampling; solid red areas are real drift). Blue: changed pixels in the editable region. Grey: unchanged.")}</div>`);
  console.log(JSON.stringify(metrics, null, 2));
  console.log(`Inspection page: ${path.join(dir, "index.html")}`);
}

async function preview() {
  const registry = readRegistry();
  const keys = Object.keys(registry).filter((key) => registry[key].status !== "rejected");
  if (!keys.length) fail("no candidates registered yet");
  const out = path.join(root, ".test-build-intake");
  execFileSync(process.execPath, [path.join(root, "scripts/build.mjs"), "--mode", "demo", "--allow-demo-output", "--out-dir", out], { stdio: "inherit" });
  // Candidate files into the preview build only; a family that is still missing
  // falls back to a production stand-in and is flagged on the gallery.
  for (const key of keys) for (const file of readdirSync(path.join(WORKSPACE, "candidates", key))) cpSync(path.join(WORKSPACE, "candidates", key, file), path.join(out, "assets/characters", file));
  const patch = (file, pattern, add) => { const p = path.join(out, file); const s = readFileSync(p, "utf8"); if (!pattern.test(s)) fail(`preview patch failed for ${file}`); writeFileSync(p, s.replace(pattern, add)); };
  const list = keys.map((key) => `"${key}"`).join(", ");
  patch("assets/app.js", /(const characterIds = \[[^\]]+)\]/u, `$1, ${list}]`);
  patch("assets/app.js", /(const characterLabels = \[[^\]]+)\]/u, `$1, ${keys.map((key) => `"${registry[key].label}"`).join(", ")}]`);
  patch("assets/data-access.js", /(const CHARACTER_IDS = new Set\(\[[^\]]+)\]/u, `$1, ${list}]`);
  const fixturePath = path.join(out, "fixtures/demo/academic-arena.json");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  fixture.students.forEach((student, i) => { if (i < keys.length * 2) { student.avatar = keys[i % keys.length]; student.style = i < keys.length ? "ink" : "cartoon3d"; delete student.v2; } });
  fixture.wins.forEach((win, i) => { win.avatar = keys[i % keys.length]; win.style = i % 2 ? "cartoon3d" : "ink"; });
  writeFileSync(fixturePath, JSON.stringify(fixture));
  // Comic deferred: the app shows the character's own 3D art in its place.
  for (const key of keys) if (!registry[key].families.ink && registry[key].families.cartoon3d) {
    cpSync(path.join(WORKSPACE, "candidates", key, `${key}-3d.png`), path.join(out, "assets/characters", `${key}-ink.png`));
    cpSync(path.join(WORKSPACE, "candidates", key, `${key}-3d-face.jpg`), path.join(out, "assets/characters", `${key}-face.png`));
  }
  const { serve } = await import("../art-prep/serve.mjs");
  const { chromium } = await import("playwright");
  const s = await serve(out); const browser = await chromium.launch();
  const shots = path.join(WORKSPACE, "preview"); mkdirSync(shots, { recursive: true });
  const shotsMade = [];
  for (const [device, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(s.url); await page.waitForFunction(() => document.documentElement.dataset.appReady === "true");
    const board = `${device}-leaderboard.png`; await page.screenshot({ path: path.join(shots, board), fullPage: true }); shotsMade.push(board);
    await page.locator('.nav-link[data-page="avatar"]').click();
    await page.locator('[data-look="classic"]').click();
    for (const key of keys) for (const style of ["ink", "cartoon3d"]) {
      await page.locator(`button[data-base="${key}"]`).click();
      await page.locator(`button[data-style="${style}"]`).click();
      await page.waitForFunction(() => document.getElementById("studio-art").complete && document.getElementById("studio-art").naturalWidth > 0);
      await page.evaluate(() => window.scrollTo(0, 0));
      const name = `${device}-studio-${key}-${style}.png`; await page.screenshot({ path: path.join(shots, name), fullPage: true }); shotsMade.push(name);
    }
    await page.locator('.nav-link[data-page="wins"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length > 0);
    const wins = `${device}-campus-wins.png`; await page.screenshot({ path: path.join(shots, wins), fullPage: true }); shotsMade.push(wins);
    if (errors.length) console.log(`! ${device} page errors: ${errors.join("; ")}`);
    await page.close();
  }
  await browser.close(); s.close();
  // A gallery: every candidate beside the production cast at board sizes.
  const rel = (file) => path.relative(shots, file);
  const card = (key, isCandidate) => {
    const dir = isCandidate ? path.join(WORKSPACE, "candidates", key) : path.join(root, "assets/characters");
    const img = (suffix, cls) => { const file = path.join(dir, `${key}${suffix}`); return existsSync(file) ? `<img class="${cls}" src="${rel(file)}" alt="">` : `<div class="${cls} missing">missing</div>`; };
    return `<div class="card${isCandidate ? " cand" : ""}"><b>${key}${isCandidate ? ` · ${registry[key].label}` : ""}</b><div class="pair">${img("-ink.png", "full")}${img("-3d.png", "full")}</div><div class="pair">${img("-face.png", "face")}${img("-3d-face.jpg", "face")}</div>${isCandidate ? `<small>${[...Object.values(registry[key].families).flatMap((f) => f.notes)].join("<br>") || "no notes"}</small>` : ""}</div>`;
  };
  writeFileSync(path.join(shots, "index.html"), `<!doctype html><meta charset="utf-8"><title>Character intake preview</title><style>
body{margin:24px;font:14px/1.4 system-ui;background:#f7f2e8;color:#1d2a2a}.row{display:flex;flex-wrap:wrap;gap:12px}.card{background:#fff;border-radius:12px;padding:10px;width:250px}
.cand{outline:3px solid #d9a83a}.pair{display:flex;gap:6px;align-items:flex-end;margin-top:6px}.full{height:170px;max-width:118px;object-fit:contain;background:#ece6da;border-radius:8px}
.face{width:56px;height:56px;border-radius:50%;border:2px solid #1d2a2a;object-fit:cover}.missing{display:grid;place-items:center;font-size:11px;color:#a33;background:#fde0dc}small{color:#56605c}
.shots img{width:100%;max-width:1100px;border:1px solid #c9c1b2;border-radius:8px;margin:6px 0 18px}</style>
<h1>Character intake preview</h1><p>Candidates (gold outline) beside the production cast. Screenshots below are the real demo build with the candidates registered in a throwaway copy (<code>.test-build-intake/</code>); nothing in the source tree or any allowlist changed.</p>
<h2>Candidates</h2><div class="row">${keys.map((key) => card(key, true)).join("")}</div><h2>Production cast</h2><div class="row">${PRODUCTION_KEYS.map((key) => card(key, false)).join("")}</div>
<h2>In the app</h2><div class="shots">${shotsMade.map((file) => `<p><b>${file}</b></p><img src="${file}" alt="">`).join("")}</div>`);
  console.log(`Preview: ${path.join(shots, "index.html")}`);
}

async function verify() {
  const registry = readRegistry();
  const { default: verifyCandidates } = await import("./verify.mjs");
  const failures = await verifyCandidates(registry, WORKSPACE);
  process.exitCode = failures ? 1 : 0;
}

function status() {
  const registry = readRegistry(); const key = positional; const value = rest.find((arg) => ["candidate", "approved", "rejected"].includes(arg));
  if (!registry[key] || !value) fail("usage: status <key> candidate|approved|rejected");
  if (value === "approved" && !registry[key].complete) fail("a character needs its 3D art before approval");
  registry[key].status = value; writeRegistry(registry); console.log(`${key}: ${value}`);
}

function draft() {
  const result = promotionDraft(readRegistry());
  const file = path.join(WORKSPACE, "promotion-draft.md");
  writeFileSync(file, `# Promotion draft (not applied)\n\nKeys after promotion: ${result.keys.join(", ")}\n\n## Files\n${result.files.map((f) => `- ${f}`).join("\n") || "- none approved"}\n\n## Allowlist edits\n${result.edits.map((e) => `- ${e}`).join("\n")}\n\n## SQL\n\n\`\`\`sql\n${result.sql}\n\`\`\`\n`);
  console.log(`Draft: ${file}`);
}

const COMMANDS = { check, character, edit, preview, verify, status, "promotion-draft": draft };
if (!COMMANDS[command]) fail(`commands: ${Object.keys(COMMANDS).join(", ")}`);
await COMMANDS[command]();
