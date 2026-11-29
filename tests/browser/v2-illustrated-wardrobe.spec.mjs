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

export async function runIllustratedWardrobeTests(browser, baseUrl, root) {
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
    const stage = await stageImagesLoaded(page);
    assert.ok(stage.ok && stage.hrefs.some((href) => href.includes("/neck-headphones")), "headphones drawn on mobile");
    await page.screenshot({ path: join(root, "test-results", "v2-illustrated-mobile.png") });
    assert.deepEqual(failed, [], "no failed asset requests");
    assert.deepEqual(errors, [], "no page errors");
    await context.close();
  }
}
