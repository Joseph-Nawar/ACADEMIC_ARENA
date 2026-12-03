#!/usr/bin/env node
// Screenshots of the illustrated Character Studio in the real (fictional
// demo) build, desktop and phone: the character picker, hair, outfit, scene,
// wardrobe states (locked, owned after a fictional verified finish, equipped),
// and customised characters on the podium, the top ten and Campus Wins.
// Fictional data only; the board looks are patched into the throwaway build.
//   node scripts/art-intake/screens.mjs   → test-results/illustrated/*.png
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import "../../assets/avatar-v2/catalog.js";
import "../../assets/avatar-v2/render.js";
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/illustrated.js");
import { serve } from "../art-prep/serve.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const C = globalThis.AcademicArenaAvatarCatalog;
const out = path.join(root, ".test-build-illustrated");
const shots = path.join(root, "test-results/illustrated"); mkdirSync(shots, { recursive: true });
execFileSync(process.execPath, [path.join(root, "scripts/build.mjs"), "--mode", "demo", "--allow-demo-output", "--out-dir", out], { stdio: "ignore" });

// Fictional board: illustrated V2 looks for the podium, two top-ten rows and two wins.
const look = (changes) => ({ ...C.DEFAULT_CONFIG, details: [], ...changes });
const fixturePath = path.join(out, "fixtures/demo/academic-arena.json");
const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
// Roster looks start from the character's own look, as the studio stores it.
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const roster = (character, changes) => look({ ...I.nativeLook(character), character, ...changes });
const LOOKS = [
  look({ character: "omar", hair: "crop", hairColor: "h06", top: "hoodie", topColor: "c13", backdrop: "hall", sticker: "trophy" }),
  roster("kofi", { hair: "braids", hairColor: "h05", top: "hoodie", topColor: "c13", back: "cape", backdrop: "podium", sticker: "podium" }),
  roster("zahra", { hair: "bun", hairColor: "h06", top: "hoodie", topColor: "c11", neck: "medal", backdrop: "spotlight", sticker: "elite" }),
  roster("rana", { headwear: "wrap", top: "hoodie", backdrop: "campus", sticker: "star" }),
  roster("mariam", { hair: "wavybob", hairColor: "h01", top: "hoodie", topColor: "c06", backdrop: "night", sticker: "spark" }),
  roster("nour2", { hair: "ponytail", hairColor: "h06", neck: "lanyard", backdrop: "campus", sticker: "star" }),
  roster("dina", { hair: "bun", top: "hoodie", topColor: "c08", neck: "medal", backdrop: "hall", sticker: "trophy" }),
];
fixture.students.forEach((student, index) => { if (LOOKS[index]) student.v2 = LOOKS[index]; });
fixture.wins.forEach((win, index) => { if (index < 2) { win.v2 = LOOKS[index === 0 ? 4 : 1]; } });
writeFileSync(fixturePath, JSON.stringify(fixture));

const s = await serve(out);
const browser = await chromium.launch();
const made = [];
const weights = [];
const track = (page) => { const seen = new Map(); page.on("response", async (r) => { if (r.request().resourceType() === "image" || /\.(webp|png|jpg|svg)(\?|$)/u.test(r.url())) { try { seen.set(r.url(), (await r.body()).length); } catch {} } }); return seen; };
const weigh = (seen, label) => { const bytes = [...seen.values()].reduce((a, b) => a + b, 0); weights.push(`${label}: ${seen.size} images, ${Math.round(bytes / 1024)} KB`); seen.clear(); };
const snap = async (page, name, full = true) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, name), fullPage: full }); made.push(name); };
const loaded = (page) => page.waitForFunction(() => [...document.querySelectorAll("svg.aa-illustrated image")].every((img) => {
  const probe = new Image(); probe.src = img.getAttribute("href"); return probe.complete;
}));
for (const [device, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  const seen = track(page);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(s.url); await page.waitForFunction(() => document.documentElement.dataset.appReady === "true");
  await loaded(page); await page.waitForLoadState("networkidle"); weigh(seen, `${device} leaderboard (5 illustrated looks + 5 classic)`);
  await snap(page, `${device}-leaderboard.png`);
  await page.locator('.nav-link[data-page="wins"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length > 0); await loaded(page);
  await snap(page, `${device}-campus-wins.png`);
  await page.locator('.nav-link[data-page="avatar"]').click();
  await page.locator('[data-look="v2"]').click();
  await page.locator("#v2-cat-character").click(); await loaded(page); await page.waitForLoadState("networkidle");
  weigh(seen, `${device} wins + studio with the 24-character picker`);
  await snap(page, `${device}-studio-characters.png`);
  await page.locator('#v2-options button[aria-label^="Wave"]').click(); await loaded(page);
  await page.locator("#v2-cat-hair").click(); await page.locator('#v2-options button[aria-label^="Textured crop"]').click();
  await page.locator('#v2-options button[aria-label="Copper"]').click(); await loaded(page);
  await snap(page, `${device}-studio-hair.png`);
  await page.locator("#v2-cat-top").click(); await page.locator('#v2-options button[aria-label^="Hoodie"]').click();
  await page.locator('#v2-options button[aria-label="Navy"]').click(); await loaded(page);
  await page.waitForLoadState("networkidle"); weigh(seen, `${device} choosing Omar, hair, outfit (all options' thumbnails)`);
  await snap(page, `${device}-studio-outfit.png`);
  // A roster character: a head-swap hairstyle in another colour, an outfit
  // overlay and its colourway (Kofi, "Dreamy").
  await page.locator("#v2-cat-character").click(); await page.locator('#v2-options button[aria-label^="Dreamy"]').click(); await loaded(page);
  await page.locator("#v2-cat-hair").click(); await page.locator('#v2-options button[aria-label^="Box braids"]').click();
  await page.locator('#v2-options button[aria-label="Chestnut"]').click(); await loaded(page);
  await snap(page, `${device}-studio-roster-hair.png`);
  await page.locator("#v2-cat-top").click(); await page.locator('#v2-options button[aria-label^="Hoodie"]').click();
  await page.locator('#v2-options button[aria-label="Navy"]').click(); await loaded(page);
  await page.waitForLoadState("networkidle"); weigh(seen, `${device} choosing Kofi, a hairstyle, colour, outfit and colour`);
  await snap(page, `${device}-studio-roster-outfit.png`);
  await page.locator("#v2-cat-character").click(); await page.locator('#v2-options button[aria-label^="Wave"]').click(); await loaded(page);
  // Wardrobe before any reward: earned items are locked.
  await page.locator("#v2-tab-wardrobe").click(); await page.locator('[data-wcollection="champion"]').click(); await loaded(page);
  await snap(page, `${device}-wardrobe-locked.png`);
  // A fictional verified 1st place grants Elite, Podium and Champion.
  await page.locator("#v2-simulate").selectOption("1");
  await page.waitForSelector("#v2-celebrate:not([hidden])"); await snap(page, `${device}-reward-unlocked.png`, false);
  await page.locator("#v2-celebrate-close").click();
  await page.locator("#v2-tab-create").click(); await page.locator("#v2-cat-scene").click();
  await page.locator('#v2-options button[aria-label^="Champion hall"]').click();
  await page.locator('#v2-options button[aria-label^="Champion trophy"]').click(); await loaded(page);
  await page.locator('[data-frame="board"]').click(); await loaded(page);
  await snap(page, `${device}-studio-champion-on-board.png`);
  await page.locator("#v2-tab-wardrobe").click(); await page.locator('[data-wcollection="champion"]').click(); await loaded(page);
  await snap(page, `${device}-wardrobe-owned-equipped.png`);
  if (errors.length) console.log(`! ${device}: ${errors.join(" | ")}`);
  await page.close();
}
await browser.close(); s.close();
writeFileSync(path.join(shots, "weights.txt"), `${weights.join("\n")}\n`);
console.log(weights.join("\n"));
console.log(`Screens in ${path.relative(root, shots)}: ${made.join(", ")}`);
