// Character Studio final release-candidate checks (2026-12-06), in the fictional demo:
//  1. the four supplied reward looks (Leo, Jude, Mira Podium medal; Tariq Elite varsity) are offered as complete looks,
//     stay locked and preview-only until earned, and draw cleanly;
//  2. garment and headscarf colours save and survive a reload, and changing one never resets the other;
//  3. the saved appearance is the same picture on every surface that uses the shared renderer (studio, podium/full,
//     portrait and thumbnail crops);
//  4. mobile layout of the studio with the Colours tab.
import assert from "node:assert/strict";
import { join } from "node:path";
import { runCampusWinsV2DemoTests } from "./campus-wins-v2.spec.mjs";

const ART = /avatar-v2\/illustrated\/([^/]+)\/(?:looks\/)?([^/]+)\.webp/u;
const stems = (hrefs) => hrefs.map((href) => href.match(ART)).filter(Boolean).map((m) => m[2].replace(/\.(t|p)$/u, ""));
const stage = (page) => page.evaluate(async () => {
  const hrefs = [...document.querySelectorAll("#v2-stage-art image")].map((node) => node.href.baseVal || node.getAttribute("href"));
  const ok = await Promise.all(hrefs.map((href) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth > 0); img.onerror = () => resolve(false); img.src = href; })));
  return { hrefs, broken: hrefs.filter((_, i) => !ok[i]) };
});
const section = (page, title) => page.locator("#v2-options .v2-section").filter({ has: page.locator("h3", { hasText: new RegExp(`^${title}$`, "u") }) });
const labelsOf = (page, title) => section(page, title).locator("button").evaluateAll((nodes) => nodes.map((n, index) => ({ index, label: n.getAttribute("aria-label"), pressed: n.getAttribute("aria-pressed") === "true", locked: /\(locked/u.test(n.getAttribute("aria-label") || "") })));
const open = (page, cat) => page.click(`#v2-cat-${cat}`);

async function start(browser, baseUrl, options = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 400 && /\/assets\//u.test(response.url())) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  await page.click("[data-page=avatar]");
  await page.waitForSelector("#v2-stage svg");
  return { context, page, errors };
}
const choose = async (page, character) => {
  await open(page, "character");
  const names = await page.locator("#v2-options button").evaluateAll((n) => n.map((x) => x.getAttribute("aria-label")));
  const manifest = await page.evaluate(() => Object.keys(window.AcademicArenaIllustratedManifest.bases));
  const index = manifest.indexOf(character);
  assert.ok(index >= 0, `${character} is in the manifest`);
  await page.locator("#v2-options button").nth(index).click();
  return names;
};

export async function runFinalRcTests(browser, baseUrl, root) {
  const report = { rewards: [], colours: null };
  // 1. The four reward looks.
  {
    const { context, page, errors } = await start(browser, baseUrl);
    for (const [character, lookStem, wantTier] of [["leo", "podium-medal", "Podium"], ["jude", "podium-medal", "Podium"], ["mira", "podium-medal", "Podium"], ["tariq", "elite-varsity", "Elite"]]) {
      await choose(page, character);
      await open(page, "looks");
      const looks = await labelsOf(page, "Complete looks");
      const reward = looks.find((entry) => entry.locked && new RegExp(wantTier, "iu").test(entry.label));
      assert.ok(reward, `${character}: a locked ${wantTier} complete look is offered: ${looks.map((l) => l.label).join(" | ")}`);
      const before = await page.locator("#v2-save").isEnabled();
      await section(page, "Complete looks").locator("button").nth(reward.index).click();
      const shot = await stage(page);
      assert.deepEqual(shot.broken, [], `${character}: reward look images load`);
      assert.ok(stems(shot.hrefs).includes(lookStem), `${character}: draws ${lookStem}, got ${shot.hrefs.join(" ")}`);
      assert.equal(await page.locator("#v2-save").isEnabled(), false, `${character}: an unearned ${wantTier} look cannot be saved (was ${before})`);
      // The other tiers' rewards are not part of the look.
      assert.ok(!stems(shot.hrefs).some((s) => /cape|laurel|champion|coat/u.test(s)), `${character}: ${wantTier} look carries no Champion item`);
      // A verified finish of the right tier unlocks exactly that tier: the look becomes saveable, Champion stays locked.
      await page.selectOption("#v2-simulate", wantTier === "Podium" ? "3" : "7");
      await page.waitForSelector("#v2-celebrate:not([hidden])");
      await page.keyboard.press("Escape");
      await open(page, "looks");
      const earned = await labelsOf(page, "Complete looks");
      const mine = earned.find((entry) => new RegExp(wantTier, "iu").test(entry.label) && !/Champion/iu.test(entry.label));
      assert.ok(mine && !mine.locked, `${character}: the ${wantTier} look unlocks after a ${wantTier} finish`);
      await section(page, "Complete looks").locator("button").nth(mine.index).click();
      assert.ok(stems((await stage(page)).hrefs).includes(lookStem), `${character}: earned look draws ${lookStem}`);
      assert.equal(await page.locator("#v2-save").isEnabled(), true, `${character}: the earned ${wantTier} look can be saved`);
      const champion = earned.filter((entry) => /Champion|cape|coat/iu.test(entry.label));
      assert.ok(champion.every((entry) => entry.locked), `${character}: Champion looks stay locked after a ${wantTier} finish`);
      await page.click("#v2-demo-clear");
      report.rewards.push({ character, look: lookStem, label: reward.label.slice(0, 40), lockedThenEarned: true, saveBlockedUntilEarned: true });
    }
    assert.deepEqual(errors, [], "reward looks: no page errors or failed requests");
    await context.close();
  }

  // 2 + 3. Colours: independence, save, reload, consistency across surfaces.
  {
    const { context, page, errors } = await start(browser, baseUrl);
    await choose(page, "habiba2");
    await open(page, "colours");
    const garment = await labelsOf(page, "Outfit colour");
    const scarf = await labelsOf(page, "Headscarf colour");
    assert.ok(garment.length >= 5 && scarf.length >= 5, "habiba2 offers outfit and headscarf colours");
    const pick = async (title, n) => { const list = (await labelsOf(page, title)).filter((e) => !e.pressed); await section(page, title).locator("button").nth(list[n].index).click(); };
    await pick("Headscarf colour", 1);
    const afterScarf = stems((await stage(page)).hrefs);
    await pick("Outfit colour", 1);
    const afterGarment = stems((await stage(page)).hrefs);
    const sPatch = afterScarf.find((s) => /\.s-c\d+$|\.s-c\d+/u.test(s));
    assert.ok(sPatch, `a headscarf patch is drawn: ${afterScarf}`);
    assert.ok(afterGarment.includes(sPatch), `changing the outfit colour keeps the headscarf colour: ${afterScarf} -> ${afterGarment}`);
    assert.ok(afterGarment.some((s) => /\.g-c\d+/u.test(s)), `a garment patch is drawn: ${afterGarment}`);
    const gPatch = afterGarment.find((s) => /\.g-c\d+/u.test(s));
    await pick("Headscarf colour", 2);
    const afterScarf2 = stems((await stage(page)).hrefs);
    assert.ok(afterScarf2.includes(gPatch) && !afterScarf2.includes(sPatch), "changing the headscarf colour keeps the outfit colour and replaces only the headscarf patch");
    const finalStems = afterScarf2;
    // Owned scene and badge are needed to save.
    await open(page, "scene");
    for (let sec = 0; sec < 2; sec += 1) await page.locator("#v2-options .v2-section").nth(sec).locator("button").first().click();
    assert.equal(await page.locator("#v2-save").isEnabled(), true, "a coloured look can be saved");
    await page.click("#v2-save");
    const saved = stems((await stage(page)).hrefs).filter((s) => !/scene|badge|frame/u.test(s));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
    await page.click("[data-page=avatar]");
    await page.waitForSelector("#v2-stage svg");
    const restoredShot = await stage(page);
    assert.deepEqual(restoredShot.broken, [], "restored look images load");
    const restored = stems(restoredShot.hrefs).filter((s) => !/scene|badge|frame/u.test(s));
    assert.deepEqual(restored, saved, "colours and look are restored after a reload");
    assert.ok(restored.includes(gPatch) && restored.some((s) => /\.s-c\d+/u.test(s)), "both the outfit and the headscarf colour survive the reload");

    // 2b. Display names describe the pictures (stored identifiers are unchanged): Ari's cropped hair is not offered as "Bald".
    {
      const second = await start(browser, baseUrl);
      await choose(second.page, "ari");
      await open(second.page, "hair");
      const names = await second.page.locator("#v2-options button").evaluateAll((n) => n.map((x) => `${x.getAttribute("aria-label") || ""} ${x.textContent}`));
      assert.ok(names.some((name) => /Close-cropped hair/u.test(name)), `Ari's hair is shown as close-cropped: ${names.join(" | ")}`);
      assert.ok(!names.some((name) => /\bBald\b/u.test(name)), "Ari's cropped hair is never labelled Bald");
      assert.deepEqual(second.errors, [], "no page errors on Ari's hair options");
      await second.context.close();
    }

    // 3. Same appearance on every surface of the shared renderer.
    const surfaces = await page.evaluate(async () => {
      const key = Object.keys(localStorage).find((k) => { try { return JSON.parse(localStorage.getItem(k))?.character === "habiba2"; } catch { return false; } });
      const stored = key ? JSON.parse(localStorage.getItem(key)) : null;
      if (!stored) return { error: "no stored config: " + Object.keys(localStorage).join(",") };
      const out = {};
      for (const context of ["full", "torso", "portrait", "face", "head"]) {
        const svg = window.AcademicArenaAvatarRenderer.render(stored, { context, decorative: true });
        const hrefs = [...svg.matchAll(/<image[^>]*href="([^"]+)"/gu)].map((m) => m[1]);
        const ok = await Promise.all(hrefs.map((href) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth > 0); img.onerror = () => resolve(false); img.src = href; })));
        out[context] = { hrefs, broken: hrefs.filter((_, i) => !ok[i]) };
      }
      return out;
    });
    assert.ok(!surfaces.error, surfaces.error);
    const strip = (stem) => (/^(full|portrait)$/u.test(stem) ? "native-base" : stem.replace(/\.(t|p)$/u, ""));
    for (const [context, info] of Object.entries(surfaces)) {
      assert.deepEqual(info.broken, [], `${context}: images load`);
      const names = stems(info.hrefs).filter((s) => !/scene|badge|frame/u.test(s)).map(strip);
      assert.deepEqual(names.filter((s) => /\.(g|s)-c\d+/u.test(s) || /^[a-z-]+$/u.test(s)).sort(), restored.map(strip).filter((s) => /\.(g|s)-c\d+/u.test(s) || /^[a-z-]+$/u.test(s)).sort(), `${context}: the same look and colour patches as the studio`);
    }
    report.colours = { look: restored, surfaces: Object.fromEntries(Object.entries(surfaces).map(([k, v]) => [k, v.hrefs.length])) };
    assert.deepEqual(errors, [], "colours: no page errors or failed requests");
    await page.screenshot({ path: join(root, "test-results", "v2-final-rc-desktop.png") });
    await context.close();
  }

  // 4. Mobile layout with the Colours tab.
  {
    const { context, page, errors } = await start(browser, baseUrl, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await choose(page, "habiba2");
    await open(page, "colours");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal page overflow on the Colours tab");
    const swatches = await page.locator("#v2-options .v2-section button").evaluateAll((n) => n.map((x) => { const b = x.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }));
    assert.ok(swatches.length >= 10 && swatches.every(([w, h]) => w >= 36 && h >= 36), `swatches are touch targets: ${JSON.stringify(swatches.slice(0, 3))}`);
    assert.equal(await page.locator(".v2-preview").evaluate((e) => getComputedStyle(e).position), "sticky");
    await page.locator("#v2-options .v2-section").first().locator("button").nth(2).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no overflow after choosing a colour");
    assert.deepEqual((await stage(page)).broken, []);
    if (process.env.AA_SHOT !== "0") await page.screenshot({ path: join(root, "test-results", "v2-final-rc-mobile.png") });
    assert.deepEqual(errors, [], "mobile colours: no page errors");
    await context.close();
  }
  // Campus Wins V2 (fictional offline demo): celebrations, digest, notifications, Mine.
  await runCampusWinsV2DemoTests(browser, baseUrl, root);
  return report;
}
