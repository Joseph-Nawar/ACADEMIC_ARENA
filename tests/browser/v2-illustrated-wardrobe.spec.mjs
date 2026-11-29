// Character Studio V2 release candidate: an illustrated character's
// independent wardrobe in the fictional demo (desktop and mobile). Every
// drawn image must load (no broken asset URLs), options must reflect only
// fitted art, and locked rewards stay preview-only. Screenshots go to
// test-results/.
import assert from "node:assert/strict";
import { join } from "node:path";

async function open(browser, baseUrl, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  const failed = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (request) => failed.push(request.url()));
  page.on("response", (response) => { if (response.status() >= 400 && /\/assets\//u.test(response.url())) failed.push(`${response.status()} ${response.url()}`); });
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  await page.click("[data-page=avatar]");
  await page.waitForSelector("#v2-stage svg");
  await page.click("#v2-cat-character");
  await page.getByRole("button", { name: "Wave", exact: true }).click();
  return { context, page, errors, failed };
}
// Every <image> inside the stage has loaded with real pixels.
const stageImagesLoaded = (page) => page.evaluate(async () => {
  const hrefs = [...document.querySelectorAll("#v2-stage-art image")].map((node) => node.getAttribute("href"));
  const results = await Promise.all(hrefs.map((href) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth > 0); img.onerror = () => resolve(false); img.src = href; })));
  return { count: hrefs.length, ok: results.every(Boolean), hrefs };
});

// Pixel regressions for defects found in owner review (2026-11-29), measured
// on the shipped files in a real browser canvas.
async function pixelChecks(page) {
  return page.evaluate(async () => {
    const M = window.AcademicArenaIllustratedManifest; const omar = M.bases.omar; const S = M.canvas;
    const load = (rel) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = `assets/${rel}`; });
    const data = async (rel) => { const c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(await load(rel), 0, 0); return g.getImageData(0, 0, S, S).data; };
    const out = { holes: [], above: [], residue: [], brows: [] };
    // 1. Fitted hats are solid, and the worn hat's cut removes every hair pixel
    //    above the hat (the beanie no longer sits behind the hair).
    for (const [item, hw] of Object.entries(omar.headwear)) {
      if (!hw.cut) continue;
      const cut = await data(hw.cut);
      for (const [style, colours] of Object.entries(hw.layers)) {
        const hat = await data(Object.values(colours)[0]);
        const hair = await data(omar.hair[style].h01);
        let inside = 0; let weak = 0; let above = 0;
        for (let x = 0; x < S; x += 1) {
          let top = -1; let bottom = -1;
          for (let y = 0; y < S; y += 1) if (hat[(y * S + x) * 4 + 3] > 200) { if (top < 0) top = y; bottom = y; }
          if (top < 0) continue;
          for (let y = top + 2; y < bottom - 2; y += 1) { inside += 1; if (hat[(y * S + x) * 4 + 3] < 200) weak += 1; }
          for (let y = 0; y < top - 3; y += 1) { const p = (y * S + x) * 4; if (hair[p + 3] * cut[p] / 255 > 64) above += 1; }
        }
        if (weak / Math.max(1, inside) > 0.03) out.holes.push(`${item}/${style}: ${(100 * weak / inside).toFixed(1)}% see-through`);
        if (above > 12) out.above.push(`${item}/${style}: ${above} hair px above the hat`);
      }
    }
    // 2. Recoloured garments keep no visible residue of the source colour.
    const hueOf = (r, g, b) => { const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn; if (!d) return [0, 0];
      let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, d / 255]; };
    const source = { hoodie: [70, 135, "c09"], college: [165, 205, "c11"], puffer: [290, 345, "c15"] };
    for (const [item, [h0, h1, native]] of Object.entries(source)) for (const [colour, rel] of Object.entries(omar.top[item])) {
      if (colour === native) continue;
      const px = await data(rel); let n = 0; let left = 0;
      for (let p = 0; p < S * S; p += 1) { if (px[p * 4 + 3] < 200) continue; n += 1; const [h, c] = hueOf(px[p * 4], px[p * 4 + 1], px[p * 4 + 2]); if (c > 0.12 && h >= h0 && h <= h1) left += 1; }
      if (left / n > 0.004) out.residue.push(`${item} ${colour}: ${(100 * left / n).toFixed(2)}% source-coloured pixels`);
    }
    // 3. Hair colours never recolour the eyebrows: every brow pixel the hair
    //    layer carries (dark in the black version, inside the brow boxes) stays
    //    dark and neutral in every colour.
    // The brow polygons measured for the intake (scripts/art-intake/interchange.mjs).
    const BROWS = [[[173, 81], [176, 71], [184, 64], [196, 61], [205, 60], [209, 64], [201, 68], [191, 71], [183, 76], [179, 83]],
      [[215, 62], [220, 57], [229, 54], [236, 56], [243, 59], [243, 63], [236, 60], [227, 60], [219, 65]]];
    const inside = (poly, x, y) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) { const [xi, yi] = poly[i]; const [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) k = !k; } return k; };
    const lumOf = (px, p) => 0.3 * px[p] + 0.59 * px[p + 1] + 0.11 * px[p + 2];
    for (const [style, colours] of Object.entries(omar.hair)) {
      const black = await data(colours.h01);
      for (const [colour, rel] of Object.entries(colours)) {
        if (colour === "h01") continue;
        const px = await data(rel); let tinted = 0;
        for (let y = 45; y <= 85; y += 1) for (let x = 170; x <= 250; x += 1) {
          if (!BROWS.some((poly) => inside(poly, x + 0.5, y + 0.5))) continue;
          const p = (y * S + x) * 4; if (black[p + 3] < 200 || lumOf(black, p) > 70) continue;
          const [, c] = hueOf(px[p], px[p + 1], px[p + 2]);
          if (Math.abs(lumOf(px, p) - lumOf(black, p)) > 18 || c > 0.22) tinted += 1;
        }
        // Up to 12 px is WebP encoding noise at the brow edge; a recoloured brow
        // changed 20-45 px (measured before the fix).
        if (tinted > 12) out.brows.push(`${style} ${colour}: ${tinted} brow px recoloured`);
      }
    }
    return out;
  });
}

// No code-built figure on any visible surface (owner decision, 2026-11-29).
// The fictional board includes looks saved with the retired figure, so this
// also exercises the fallback (approved default or the neutral trophy).
async function noCodeBuiltArt(browser, baseUrl, root, viewport, tag) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  const scan = (where) => page.evaluate((label) => {
    const codeBuilt = document.querySelectorAll("svg.aa-avatar:not(.aa-illustrated):not(.aa-neutral)").length;
    const generated = [...document.images].filter((image) => /competitors\//u.test(image.getAttribute("src") || "")).length;
    const broken = [...document.images].filter((image) => image.getBoundingClientRect().width > 0 && image.complete && image.naturalWidth === 0).map((image) => image.getAttribute("src"));
    return { label, codeBuilt, generated, broken };
  }, where);
  const results = [];
  for (const level of ["4", "5", "6"]) {
    await page.click(`[data-level="${level}"]`).catch(() => {});
    await page.waitForTimeout(400);
    results.push(await scan(`leaderboard level ${level}`));
    if (level === "4") await page.screenshot({ path: join(root, "test-results", `illustrated-only-board-${tag}.png`), fullPage: true });
  }
  await page.click("[data-page=wins]");
  await page.waitForTimeout(400);
  results.push(await scan("campus wins"));
  await page.click("[data-page=avatar]");
  await page.waitForSelector("#v2-stage svg");
  results.push(await scan("studio create"));
  await page.click("#v2-tab-wardrobe");
  results.push(await scan("studio wardrobe"));
  for (const r of results) {
    assert.equal(r.codeBuilt, 0, `${tag} ${r.label}: no code-built figure`);
    assert.equal(r.generated, 0, `${tag} ${r.label}: no code-generated competitor art`);
    assert.deepEqual(r.broken, [], `${tag} ${r.label}: no broken artwork`);
  }
  await context.close();
}

export async function runIllustratedWardrobeTests(browser, baseUrl, root) {
  await noCodeBuiltArt(browser, baseUrl, root, { width: 1440, height: 900 }, "desktop");
  await noCodeBuiltArt(browser, baseUrl, root, { width: 390, height: 844 }, "mobile");
  {
    const { context, page, errors, failed } = await open(browser, baseUrl, { viewport: { width: 1440, height: 900 } });
    const cats = await page.locator(".v2-cat").allTextContents();
    for (const name of ["Hair", "Outfit", "Headwear", "Glasses", "Extras"]) assert.ok(cats.includes(name), `${name} category for Omar`);
    // Independent hair, outfit and glasses.
    await page.click("#v2-cat-hair");
    await page.getByRole("button", { name: "Locs", exact: true }).click();
    await page.click("#v2-cat-top");
    await page.getByRole("button", { name: "T-shirt", exact: true }).click();
    await page.click("#v2-cat-glasses");
    await page.getByRole("button", { name: "Round", exact: true }).click();
    let stage = await stageImagesLoaded(page);
    assert.ok(stage.ok, `stage images load: ${stage.hrefs.join(", ")}`);
    for (const part of ["/top-tee-", "/hair-locs-", "/hairfront-locs-", "/glasses-round-"]) assert.ok(stage.hrefs.some((href) => href.includes(part)), `${part} drawn`);
    // A fitted hat is offered over locs; over an afro it is shown but disabled with the reason.
    await page.click("#v2-cat-headwear");
    assert.equal(await page.getByRole("button", { name: /^Cap/ }).getAttribute("aria-disabled"), null, "cap fits locs");
    await page.click("#v2-cat-hair");
    await page.getByRole("button", { name: "Afro", exact: true }).click();
    await page.click("#v2-cat-headwear");
    const cap = page.getByRole("button", { name: /^Cap/ });
    assert.equal(await cap.getAttribute("aria-disabled"), "true", "cap is not drawn over an afro");
    // A locked reward can be tried on, never saved; it shows its rarity.
    const laurel = page.getByRole("button", { name: /^Champion's laurel \(locked/ });
    assert.match(await laurel.getAttribute("aria-label"), /Legendary reward$/u);
    await laurel.click();
    assert.equal(await page.locator("#v2-locked-note").isVisible(), true);
    assert.equal(await page.locator("#v2-save").isDisabled(), true);
    stage = await stageImagesLoaded(page);
    assert.ok(stage.ok && stage.hrefs.some((href) => href.includes("/headwear-laurel-")), "laurel drawn on the afro");
    await page.getByRole("button", { name: "None", exact: true }).first().click();
    assert.equal(await page.locator("#v2-save").isEnabled(), true);
    // A worn hat cuts the hairstyle with its prepared mask.
    await page.click("#v2-cat-hair");
    await page.getByRole("button", { name: "Locs", exact: true }).click();
    await page.click("#v2-cat-headwear");
    await page.getByRole("button", { name: /^Beanie/ }).click();
    assert.equal(await page.locator("#v2-stage-art mask image").count(), 1, "the beanie's hair cut is applied");
    assert.match(await page.locator("#v2-stage-art image[mask]").getAttribute("href"), /\/hair-locs-/u, "the cut applies to the hair layer only");
    // Hair thumbnails show the hairstyle alone, never the equipped hat or glasses.
    await page.click("#v2-cat-hair");
    const hairThumbs = await page.locator("#v2-options .v2-grid image").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    assert.ok(hairThumbs.length > 10 && !hairThumbs.some((href) => /headwear-|glasses-/u.test(href)), "hair thumbnails are not covered by the hat or glasses");
    // Full preview: the square stage is covered by the scene (no uncovered band).
    const fill = await page.evaluate(() => { const stage = document.getElementById("v2-stage").getBoundingClientRect(); const svg = document.querySelector("#v2-stage-art svg").getBoundingClientRect(); return { stage: [stage.width, stage.height], svg: [svg.width, svg.height] }; });
    assert.ok(Math.abs(fill.stage[0] - fill.stage[1]) < 2, `square stage ${fill.stage}`);
    assert.ok(fill.svg[1] >= fill.stage[1] - 8, `the scene fills the stage height: ${fill.svg} in ${fill.stage}`);
    // Pixel regressions on the shipped artwork.
    const pixels = await pixelChecks(page);
    assert.deepEqual(pixels.holes, [], "fitted hats are solid");
    assert.deepEqual(pixels.above, [], "no hair above a worn hat");
    assert.deepEqual(pixels.residue, [], "no source colour left in recoloured garments");
    assert.deepEqual(pixels.brows, [], "hair colours leave the eyebrows alone");
    // The unlock message separates earned rewards from what this character can wear now.
    await page.selectOption("#v2-simulate", "1");
    await page.waitForSelector("#v2-celebrate:not([hidden])");
    const text = await page.locator("#v2-celebrate-text").textContent();
    assert.match(text, /rewards earned and kept in your Wardrobe/u);
    assert.match(text, /to wear on your Wave character now/u);
    assert.match(text, /not drawn for your Wave character yet/u);
    await page.keyboard.press("Escape");
    await page.click("#v2-demo-clear");
    await page.screenshot({ path: join(root, "test-results", "v2-illustrated-desktop.png") });
    assert.deepEqual(failed, [], "no failed asset requests");
    assert.deepEqual(errors, [], "no page errors");
    await context.close();
  }
  {
    const { context, page, errors, failed } = await open(browser, baseUrl, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.click("#v2-cat-extras");
    await page.getByRole("button", { name: "Headphones", exact: true }).click();
    const box = await page.locator("#v2-stage").boundingBox();
    assert.ok(box && box.y + box.height > 0 && box.y < 844, "the preview stays in view while browsing");
    assert.ok(Math.abs(box.width - box.height) < 2, "the mobile stage is square for illustrated art");
    const stage = await stageImagesLoaded(page);
    assert.ok(stage.ok && stage.hrefs.some((href) => href.includes("/neck-headphones")), "headphones drawn on mobile");
    await page.screenshot({ path: join(root, "test-results", "v2-illustrated-mobile.png") });
    assert.deepEqual(failed, [], "no failed asset requests");
    assert.deepEqual(errors, [], "no page errors");
    await context.close();
  }
}
