// Diagnostic only: does headless WebKit deliver pointer coordinates correctly on a blank page (no application involved)?
import { webkit, chromium } from "playwright";
for (const [name, type] of [["webkit", webkit], ["chromium", chromium]]) {
  const browser = await type.launch(); const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.setContent("<body style='margin:0;height:3000px'>blank</body>");
  await page.evaluate(() => { window.__ev = []; addEventListener("mousedown", (e) => window.__ev.push([e.clientX, e.clientY]), true); });
  for (const [x, y] of [[100, 100], [408, 381], [700, 600]]) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); }
  console.log(name, "sent [[100,100],[408,381],[700,600]] received", JSON.stringify(await page.evaluate(() => window.__ev)));
  await browser.close();
}
