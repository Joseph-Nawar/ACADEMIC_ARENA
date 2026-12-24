import { createHash } from "node:crypto";
import { cp, copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url)).replace(new RegExp(sep + "scripts$"), "");
const args = process.argv.slice(2);
function option(name, fallback) {
  const equal = args.find((arg) => arg.startsWith(name + "="));
  if (equal) return equal.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

const mode = option("--mode", "production");
const outDir = resolve(root, option("--out-dir", join(root, "dist")));
if (!["demo", "production"].includes(mode)) {
  throw new Error("Build mode must be demo or production.");
}
if (mode === "demo" && process.env.CF_PAGES) {
  throw new Error("Demo builds are disabled on Cloudflare Pages.");
}
if (mode === "demo" && !args.includes("--allow-demo-output")) {
  throw new Error("Demo output requires an explicit local demo opt-in.");
}
if (outDir === root || outDir.startsWith(root + sep) === false) {
  throw new Error("Build output must be a child of the project root.");
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await copyFile(join(root, "index.html"), join(outDir, "index.html"));
await copyFile(join(root, "public", "_headers"), join(outDir, "_headers"));

const sourceAssets = join(root, "assets");
const targetAssets = join(outDir, "assets");
const packagedRootAssets = new Set(["app.css", "staff-wins.css", "staff-rise.css", "app.js", "win-text.js", "win-catalog.js", "data-access.js", "campus-wins-core.js", "campus-wins-ui.js", "notifications.js", "composer-v2.js", "display-names.js", "character-suggestions.js", "staff-wins.js", "staff-rise.js", "rise.css", "rise-art-map.js", "rise.js", "rise-pass.js", "rise-collection.js", "staff.js", "studio-v2.js", "avatar-v2/catalog.js", "avatar-v2/render.js", "avatar-v2/illustrated-manifest.js", "avatar-v2/illustrated.js", "avatar-v2/hybrid-manifest.js", "avatar-v2/hybrid.js"]);
await mkdir(targetAssets, { recursive: true });
await cp(sourceAssets, targetAssets, {
  recursive: true,
  filter(source) {
    const relative = source.slice(sourceAssets.length + 1).split(sep).join("/");
    // Comic Original (characters/<key>-ink.png and <key>-face.png) is retired
    // and never shipped: its provenance cannot be established (owner decision
    // 2026-12-08). The app draws a saved Comic choice with the 3D art.
    if (/^characters\/[a-z0-9]+-(ink|face)\.png$/u.test(relative)) return false;
    return !relative || relative === "characters" || relative.startsWith("characters/") ||
      // assets/competitors/ (code-generated anonymous figures) is no longer
      // shipped: the neutral fallback is illustrated (avatar-v2/illustrated/neutral).
      relative === "avatar-v2" ||
      // Arena: Rise season artwork (images and its manifest only; shown only when the server enables Rise).
      relative === "rise" || relative.startsWith("rise/") ||
      relative === "avatar-v2/illustrated" || relative.startsWith("avatar-v2/illustrated/") ||
      packagedRootAssets.has(relative);
  },
});
await writeFile(
  join(targetAssets, "runtime-config.js"),
  "window.ARENA_CONFIG = Object.freeze(" +
    // arenaPass: release switch for the Arena Pass UI (frozen 2026-11-29; see
    // docs/operations/arena-pass-freeze.md). XP earning stays off server-side.
    JSON.stringify({ mode, apiBase: "/api", arenaPass: false }) +
    ");\n",
  "utf8",
);

// Version the stylesheet and scripts by content so a new page never runs with
// a stale cached copy (for example, old CSS that does not hide student-only
// controls). Only the built index.html changes; source files keep plain paths.
{
  const page = join(outDir, "index.html");
  let html = await readFile(page, "utf8");
  for (const name of [...packagedRootAssets, "runtime-config.js"]) {
    const digest = createHash("sha256").update(await readFile(join(targetAssets, name))).digest("hex").slice(0, 12);
    html = html.replaceAll(`"assets/${name}"`, `"assets/${name}?v=${digest}"`);
  }
  await writeFile(page, html, "utf8");
}

if (mode === "demo") {
  const fixtureSource = join(root, "fixtures", "demo");
  try {
    await readdir(fixtureSource);
    await cp(fixtureSource, join(outDir, "fixtures", "demo"), { recursive: true });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  // Campus Wins V2 fictional demo data lives with the assets but is shipped only in demo builds.
  await mkdir(join(outDir, "fixtures", "demo"), { recursive: true });
  await copyFile(join(root, "assets", "demo", "campus-wins-v2.json"), join(outDir, "fixtures", "demo", "campus-wins-v2.json"));
}

console.log("Built " + mode + " mode at " + outDir);
