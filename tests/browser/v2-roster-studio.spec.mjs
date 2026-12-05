// Character Studio V2: independent customisation of every illustrated
// character, in the fictional demo (owner request 2026-12-04). For each of the
// 24 characters: select it, change every offered hairstyle/headscarf and
// outfit, every offered hair and outfit colour, equip each accessory, try on
// the earned rewards, change the scene and badge, and switch to the next
// character. Asserts that every drawn image loads, that a hairstyle change
// never changes the outfit (and the reverse), that a colour change touches
// only its own cosmetic, that no stale layer from the previous character is
// drawn, and that a saved look is restored after a reload. Arena Pass stays
// off: no tab, no Seasonal item in any picker.
import assert from "node:assert/strict";
import { join } from "node:path";

const ART = /avatar-v2\/illustrated\/([^/]+)\//u;
const layerOf = (href) => href.match(/illustrated\/[^/]+\/([a-z]+)[.-]/u)?.[1];

async function stage(page) {
  return page.evaluate(async () => {
    const hrefs = [...document.querySelectorAll("#v2-stage-art image")].map((node) => node.href.baseVal || node.getAttribute("href"));
    const ok = await Promise.all(hrefs.map((href) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth > 0); img.onerror = () => resolve(false); img.src = href; })));
    return { hrefs, broken: hrefs.filter((_, i) => !ok[i]) };
  });
}
// Every button of one titled section of the open category.
const section = (page, title) => page.locator("#v2-options .v2-section").filter({ has: page.locator("h3", { hasText: new RegExp(`^${title}$`, "u") }) });
const labels = (page, title, selector = "button") => section(page, title).locator(selector).evaluateAll((nodes) => nodes.map((node, index) => ({ index, label: node.getAttribute("aria-label"), pressed: node.getAttribute("aria-pressed") === "true", disabled: node.getAttribute("aria-disabled") === "true", locked: /\(locked/u.test(node.getAttribute("aria-label") || "") })));
const pressedLabel = async (page, title) => (await labels(page, title)).find((entry) => entry.pressed)?.label;
const open = (page, cat) => page.click(`#v2-cat-${cat}`);
const has = async (page, cat) => (await page.locator(`#v2-cat-${cat}`).count()) > 0;

export async function runRosterStudioTests(browser, baseUrl, root, { viewport = { width: 1440, height: 900 }, mobile = false } = {}) {
  const context = await browser.newContext({ viewport, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 400 && /\/assets\//u.test(response.url())) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  assert.equal(await page.locator("#v2-tab-pass").isVisible(), false, "Arena Pass tab stays hidden");
  await page.click("[data-page=avatar]");
  await page.waitForSelector("#v2-stage svg");
  await open(page, "character");
  const total = await page.locator("#v2-options button").count();
  assert.equal(total, 24, "24 illustrated characters are offered");
  const report = [];
  let previous = null;
  for (let index = 0; index < total; index += 1) {
    await open(page, "character");
    await page.locator("#v2-options button").nth(index).click();
    let shot = await stage(page);
    const folders = new Set(shot.hrefs.map((href) => href.match(ART)?.[1]).filter(Boolean));
    const character = [...folders].find((name) => name !== "frames" && name !== "scenes" && name !== "neutral");
    assert.ok(character, `character ${index}: drawn from its own artwork: ${shot.hrefs.join(" ")}`);
    assert.deepEqual(shot.broken, [], `${character}: images load after selecting it`);
    // Switching characters never keeps a layer of the previous one.
    if (previous) assert.ok(!shot.hrefs.some((href) => href.match(ART)?.[1] === previous), `${character}: no stale layer from ${previous}`);
    previous = character;
    const row = { character, styles: 0, hairColours: 0, outfits: 0, outfitColours: 0, accessories: [], rewards: [] };

    // Hybrid characters (complete approved illustrations) are chosen as complete looks: hair and outfit are linked by the
    // artwork, so the independence checks below do not apply; each look must draw and be an exact recipe.
    await page.waitForTimeout(250); // categories re-render after a character change
    const hybrid = await has(page, "looks");
    if (hybrid) {
      await open(page, "looks");
      const cards = await labels(page, "Complete looks");
      assert.ok(cards.length >= 4, `${character}: complete looks are offered`);
      for (const card of cards) {
        if (card.disabled) continue;
        await section(page, "Complete looks").locator("button").nth(card.index).click();
        shot = await stage(page);
        assert.deepEqual(shot.broken, [], `${character}: look ${card.label} draws`);
        assert.ok(shot.hrefs.some((href) => /\/(looks\/|full\.webp)/u.test(href)), `${character}: look ${card.label} is drawn from a complete picture`);
        if (/\(locked/u.test(card.label)) row.rewards.push(card.label.replace(/ \(locked.*/u, "")); else row.styles += 1;
      }
      // Back to the first (native) look, so a reward look's cape or crown does not follow us to the next character.
      await section(page, "Complete looks").locator("button").first().click();
    }
    // Hairstyles (or headscarf styles) and hair colours; the outfit never changes.
    if (!hybrid && await has(page, "hair")) {
      await page.locator("#v2-cat-top").waitFor({ timeout: 3000 }).catch(() => {});
      assert.ok(await has(page, "top"), `${character}: an Outfit category is offered; tabs: ${(await page.locator(".v2-cat").allTextContents()).join(",")} layers: ${shot.hrefs.map((h) => h.split("/").slice(-1)[0]).join(" ")}`);
      await open(page, "top");
      const outfit = (await labels(page, "Outfit")).find((entry) => entry.pressed)?.label;
      await open(page, "hair");
      const styles = await labels(page, "Hairstyle");
      row.styles = styles.filter((entry) => !entry.disabled).length;
      for (const style of styles) {
        if (style.disabled) continue;
        await section(page, "Hairstyle").locator("button").nth(style.index).click();
        shot = await stage(page);
        assert.deepEqual(shot.broken, [], `${character}: ${style.label} draws`);
        // Colours of this style.
        const colours = await labels(page, "Hair colour", "button");
        if (style.index === styles.find((s) => !s.disabled).index) row.hairColours = colours.length;
        for (const colour of colours) {
          await section(page, "Hair colour").locator("button").nth(colour.index).click();
          assert.equal(await pressedLabel(page, "Hair colour"), colour.label, `${character} ${style.label}: ${colour.label} selected`);
          shot = await stage(page);
          assert.deepEqual(shot.broken, [], `${character} ${style.label} ${colour.label}: images load`);
        }
        await open(page, "top");
        assert.equal((await labels(page, "Outfit")).find((entry) => entry.pressed)?.label, outfit, `${character}: changing hair to ${style.label} keeps the outfit`);
        await open(page, "hair");
      }
    }
    // Outfits and outfit colours; the hairstyle never changes.
    if (!hybrid) {
    assert.ok(await has(page, "top"), `${character}: an Outfit category is offered (categories: ${(await page.locator(".v2-cat").allTextContents()).join(",")})`);
    await open(page, "top");
    const hair = await has(page, "hair") ? await (async () => { await open(page, "hair"); const value = await pressedLabel(page, "Hairstyle"); await open(page, "top"); return value; })() : null;
    const outfits = await labels(page, "Outfit");
    row.outfits = outfits.filter((entry) => !entry.disabled && !entry.locked).length;
    for (const outfit of outfits) {
      if (outfit.disabled) continue;
      await section(page, "Outfit").locator("button").nth(outfit.index).click();
      shot = await stage(page);
      assert.deepEqual(shot.broken, [], `${character}: ${outfit.label} draws`);
      if (outfit.locked) { row.rewards.push(outfit.label.replace(/ \(locked.*/u, "")); continue; }
      const colours = await section(page, "Colour").locator("button").count();
      row.outfitColours = Math.max(row.outfitColours, colours);
      if (colours) {
        const before = shot.hrefs.filter((href) => ["hair", "haircolor", "headwear"].includes(layerOf(href))).join();
        for (let c = 0; c < colours; c += 1) {
          await section(page, "Colour").locator("button").nth(c).click();
          shot = await stage(page);
          assert.deepEqual(shot.broken, [], `${character} ${outfit.label} colour ${c}: images load`);
          assert.equal(shot.hrefs.filter((href) => ["hair", "haircolor", "headwear"].includes(layerOf(href))).join(), before, `${character}: an outfit colour never changes the hair layers`);
        }
      }
    }
    if (hair) { await open(page, "hair"); assert.equal(await pressedLabel(page, "Hairstyle"), hair, `${character}: changing the outfit keeps the hairstyle`); }
    }

    // Accessories (glasses, extras) and earned rewards (locked items preview, never save).
    for (const cat of ["headwear", "glasses", "extras"]) {
      if (!(await has(page, cat))) continue;
      await open(page, cat);
      const sections = await page.locator("#v2-options .v2-section").count();
      for (let sec = 0; sec < sections; sec += 1) {
        const grid = page.locator("#v2-options .v2-section").nth(sec).locator(".v2-grid button");
        const buttons = await grid.evaluateAll((nodes) => nodes.map((node, i) => ({ i, label: node.getAttribute("aria-label"), disabled: node.getAttribute("aria-disabled") === "true", pressed: node.getAttribute("aria-pressed") === "true" })));
        // The neutral option is what is worn when the section opens (None, or the native bag).
        const neutral = buttons.find((entry) => entry.pressed) || buttons.find((entry) => /^(None|Backpack)/u.test(entry.label));
        for (const b of buttons) {
          if (b.disabled || b === neutral) continue;
          await grid.nth(b.i).click();
          shot = await stage(page);
          assert.deepEqual(shot.broken, [], `${character}: ${b.label} draws`);
          if (/\(locked/u.test(b.label)) row.rewards.push(b.label.replace(/ \(locked.*/u, ""));
          else row.accessories.push(b.label);
          // Take it off again so the next item is judged alone.
          await grid.nth((neutral || b).i).click(); // a section without a neutral option toggles off
        }
      }
    }
    // Scene, badge and frame.
    await open(page, "scene");
    const scene = await page.locator("#v2-options .v2-grid button, #v2-options .v2-swatches button").count();
    for (const i of [1, 3, scene - 2]) {
      if (i < 0 || i >= scene) continue;
      await page.locator("#v2-options .v2-grid button, #v2-options .v2-swatches button").nth(i).click();
    }
    shot = await stage(page);
    assert.deepEqual(shot.broken, [], `${character}: scene, badge and frame draw`);
    // No Seasonal (Arena Pass) item is offered.
    const scenes = (await page.locator("#v2-options button").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")))).join("|");
    assert.ok(!/Arena Pass|Circuit/u.test(scenes), `${character}: no Arena Pass item in the scene pickers`);
    report.push(row);
  }

  // Save a look and restore it after a reload.
  await open(page, "character");
  await page.locator("#v2-options button").nth(15).click();
  await open(page, "hair");
  const target = (await labels(page, "Hairstyle")).find((entry) => !entry.pressed && !entry.disabled);
  await section(page, "Hairstyle").locator("button").nth(target.index).click();
  await open(page, "top");
  const outfitTarget = (await labels(page, "Outfit")).find((entry) => !entry.pressed && !entry.disabled && !entry.locked);
  await section(page, "Outfit").locator("button").nth(outfitTarget.index).click();
  // Locked scenes and badges tried on above stay preview-only: choose owned ones to save.
  await open(page, "scene");
  for (let sec = 0; sec < 2; sec += 1) await page.locator("#v2-options .v2-section").nth(sec).locator("button").first().click();
  assert.equal(await page.locator("#v2-save").isEnabled(), true, "an owned look can be saved");
  await page.click("#v2-save");
  const saved = await stage(page);
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  await page.click("[data-page=avatar]");
  await page.waitForSelector("#v2-stage svg");
  const restored = await stage(page);
  assert.deepEqual(restored.hrefs.filter((href) => ART.test(href)), saved.hrefs.filter((href) => ART.test(href)), "the saved look is restored after a reload");
  await open(page, "hair");
  assert.equal(await pressedLabel(page, "Hairstyle"), target.label, "the saved hairstyle is restored");
  await open(page, "top");
  assert.equal(await pressedLabel(page, "Outfit"), outfitTarget.label, "the saved outfit is restored");
  assert.deepEqual(errors, [], "no page errors or failed asset requests");
  if (!mobile) await page.screenshot({ path: join(root, "test-results", "v2-roster-studio.png") });
  await context.close();
  return report;
}
