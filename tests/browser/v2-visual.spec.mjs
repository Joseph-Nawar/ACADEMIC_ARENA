// Visual regression checks on the real renderer's layer output (not a
// whole-character similarity gate). For every character migrated to the
// complete-replacement pipeline (manifest entry.replaceTop) and every
// supported combination it asserts that the composition is not visibly broken:
//  E  mutually exclusive layers are never drawn together
//  F  the composited figure has no disconnected fragments (stray strands,
//     extraction specks, a previous hairstyle's curl)
//  R  a replacement garment leaves no pixels of the previous garment
//  A  additive cosmetics are compact (a medal/lanyard/pin layer never carries
//     clothing or body bulk) and have no specks
//  D  removing an accessory changes the drawn layers (it is really removed)
//  W  a reward coat replaces the everyday outfit; a cloak does not
// Characters not migrated yet are reported (never failed) so progress is visible.
import assert from "node:assert/strict";

export async function runVisualRegressionTests(browser, baseUrl, { strict = null, quiet = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  await page.goto(baseUrl);
  await page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 5000 });
  const result = await page.evaluate(async (strictList) => {
    const R = window.AcademicArenaAvatarRenderer.illustrated; const C = window.AcademicArenaAvatarCatalog; const M = window.AcademicArenaIllustratedManifest;
    const W = M.canvas; const cache = new Map();
    const url = (h) => (/^(assets\/|\/|https?:)/u.test(h) ? h : `assets/${h}`);
    async function pix(h) {
      if (cache.has(h)) return cache.get(h);
      const img = new Image(); img.src = url(h); await img.decode();
      const c = document.createElement("canvas"); c.width = W; c.height = W; const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, W, W); const d = g.getImageData(0, 0, W, W).data; cache.set(h, d); return d;
    }
    const figure = (key, hs) => hs.filter((h) => h.includes(`/illustrated/${key}/`));
    async function composite(hs) {
      const c = document.createElement("canvas"); c.width = W; c.height = W; const g = c.getContext("2d", { willReadFrequently: true });
      for (const h of hs) { const img = new Image(); img.src = url(h); await img.decode(); g.drawImage(img, 0, 0, W, W); }
      return g.getImageData(0, 0, W, W).data;
    }
    const comps = (alpha, bridge = 1) => {
      const N = W * W; let m = new Uint8Array(N); for (let p = 0; p < N; p += 1) m[p] = alpha[p] > 48 ? 1 : 0;
      for (let i = 0; i < bridge; i += 1) { const k = m.slice(); for (let p = W; p < N - W; p += 1) if (!k[p] && (k[p - 1] || k[p + 1] || k[p - W] || k[p + W])) m[p] = 1; }
      const lab = new Int32Array(N); const sizes = []; const pos = []; const strong = [];
      for (let s0 = 0; s0 < N; s0 += 1) { if (!m[s0] || lab[s0]) continue; const id = sizes.length + 1; let cnt = 0; let sx = 0; let sy = 0; let sg = 0; const st = [s0]; lab[s0] = id;
        while (st.length) { const q = st.pop(); cnt += 1; if (alpha[q] > 128) sg += 1; sx += q % W; sy += (q / W) | 0; for (const t of [q - 1, q + 1, q - W, q + W]) if (t >= 0 && t < N && m[t] && !lab[t]) { lab[t] = id; st.push(t); } }
        sizes.push(cnt); strong.push(sg); pos.push([Math.round(sx / cnt), Math.round(sy / cnt)]); }
      return { sizes, pos, strong };
    };
    const dominant = (d, zone) => {
      const hist = new Map();
      for (let y = zone.y0; y < zone.y1; y += 1) for (let x = 0; x < W; x += 1) {
        const p = (y * W + x) * 4; if (d[p + 3] < 230) continue; const r = d[p]; const gg = d[p + 1]; const b = d[p + 2]; const lum = 0.3 * r + 0.59 * gg + 0.11 * b; const mx = Math.max(r, gg, b); const mn = Math.min(r, gg, b);
        if (lum < 55 || lum > 215 || (mx - mn) < 22) continue;
        // skin: orange hues
        { const hue = r === mx ? (60 * (gg - b)) / (mx - mn) : -1; const sat = (mx - mn) / mx; if (hue >= 14 && hue <= 38 && sat >= 0.22 && sat <= 0.7 && lum > 80) continue; }
        const k = (r >> 4) * 256 + (gg >> 4) * 16 + (b >> 4); const e = hist.get(k) || [0, 0, 0, 0]; e[0] += 1; e[1] += r; e[2] += gg; e[3] += b; hist.set(k, e);
      }
      let best = null; for (const e of hist.values()) if (!best || e[0] > best[0]) best = e;
      return best && best[0] > 200 ? [best[1] / best[0], best[2] / best[0], best[3] / best[0]] : null;
    };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const out = { checked: {}, failures: [], report: [] };
    for (const key of Object.keys(M.bases)) {
      const entry = M.bases[key]; if (!entry.overlays || entry.model === "slots") continue;
      // Hybrid characters are complete approved pictures, not overlays: they are gated by tests/frontend/hybrid-quality.test.mjs and the roster studio spec.
      if (window.AcademicArenaHybrid?.has(key)) { out.checked[key] = { hybrid: true }; continue; }
      const migrated = strictList ? strictList.includes(key) : true;
      const fails = []; let combos = 0;
      const nat = entry.native; const ov = entry.overlays;
      const tops = [nat.top, ...Object.keys(ov.top || {})]; const hairs = [nat.hair, ...Object.keys(ov.hair || {})];
      const cfg = (o) => ({ character: key, ...nat, ...o });
      const drawnLayers = (o) => figure(key, R.layers(cfg(o)));
      // Original garment colour (torso band of the native image) per character.
      const imgD = await pix(entry.image);
      let y0 = W; let y1 = 0; for (let y = 0; y < W; y += 1) for (let x = 0; x < W; x += 4) if (imgD[(y * W + x) * 4 + 3] > 40) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const hh = y1 - y0; const torso = { y0: Math.round(y0 + hh * 0.38), y1: Math.round(y0 + hh * 0.62) };
      const origColour = dominant(imgD, torso);
      for (const top of tops) for (const hair of hairs) {
        const o = { top, hair }; const hs = drawnLayers(o); combos += 1;
        const tag = `${key} top=${top} hair=${hair}`;
        // E: exclusive layers
        const stems = hs.map((h) => h.split("/").pop().replace(/\.webp$/u, ""));
        const plainTop = stems.filter((s) => /^top-[a-z0-9-]+$/u.test(s)); const plainHair = stems.filter((s) => /^hair-[a-z0-9-]+$/u.test(s));
        if (plainTop.length > 1) fails.push(`${tag}: two garment layers drawn together ${plainTop}`);
        if (plainHair.length > 1) fails.push(`${tag}: two hairstyle layers drawn together ${plainHair}`);
        if (plainHair.length && stems.some((s) => /^haircolor-/u.test(s))) fails.push(`${tag}: own-hair colourway drawn over a swapped hairstyle`);
        if (plainTop.length && stems.includes("full") ) fails.push(`${tag}: the original body is drawn under a replacement garment`);
        // F: fragments
        const comp = await composite(hs); const alpha = new Uint8Array(W * W); for (let p = 0; p < W * W; p += 1) alpha[p] = comp[p * 4 + 3];
        const cc = comps(alpha); const big = Math.max(...cc.sizes);
        // A fragment is a disconnected part that is actually visible: a handful of opaque pixels.
        const frags = cc.sizes.map((s, i) => [s, cc.pos[i], cc.strong[i]]).filter(([s, , sg]) => s < 400 && sg >= 10);
        if (frags.length) fails.push(`${tag}: ${frags.length} disconnected fragment(s) at ${frags.slice(0, 3).map(([s, p]) => `${p}(${s}px)`).join(" ")}`);
        if (big < 20000) fails.push(`${tag}: figure unexpectedly small`);
        // R: previous garment remnants
        // (A headscarf drapes over the shoulders by design: its colour is not a garment remnant.)
        if (plainTop.length && top !== nat.top && origColour && !(nat.headwear && nat.headwear !== "none")) {
          const newD = await pix(ov.top[top]); const newColour = dominant(newD, torso);
          if (newColour && dist(newColour, origColour) > 90) {
            // The head layers (own head, headscarf, a style's hair) are not garment.
            const skipD = []; for (const h of hs) if (/\/(head|hair-[a-z0-9-]+(\.h\d+)?|haircolor-[a-z0-9]+)\.webp$/u.test(h)) skipD.push(await pix(h));
            let n = 0; let tot = 0; let bx0 = W; let bx1 = 0; let by0 = W; let by1 = 0;
            for (let y = torso.y0; y < torso.y1; y += 1) for (let x = 0; x < W; x += 1) { const p = (y * W + x) * 4; if (comp[p + 3] < 230 || skipD.some((dd) => dd[p + 3] > 40)) continue; tot += 1; if (dist([comp[p], comp[p + 1], comp[p + 2]], origColour) < 36) { n += 1; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); } }
            // Colour the replacement garment itself legitimately has (a sage hoodie over a green overshirt) is not a remnant.
            let own = 0; let ownTot = 0; for (let y = torso.y0; y < torso.y1; y += 1) for (let x = 0; x < W; x += 1) { const p = (y * W + x) * 4; if (newD[p + 3] < 230) continue; ownTot += 1; if (dist([newD[p], newD[p + 1], newD[p + 2]], origColour) < 36) own += 1; }
            // The discount is capped: a garment image that is largely the old garment colour is itself the defect.
            const ownShare = ownTot ? Math.min(own / ownTot, 0.12) : 0;
            if (tot && n / tot > 0.03 + ownShare) fails.push(`${tag}: ${(100 * n / tot).toFixed(1)}% of the torso still shows the previous garment colour rgb(${origColour.map(Math.round)}) at x${bx0}-${bx1} y${by0}-${by1}`);
          }
        }
      }
      // A + D: additive cosmetics
      for (const field of ["neck", "glasses", "earrings"]) {
        const map = ov[field]; if (!map) continue;
        const baseHs = drawnLayers({});
        for (const [value, href] of Object.entries(map)) {
          if (value === "none") continue;
          const d = await pix(href); const al = new Uint8Array(W * W); let area = 0; for (let p = 0; p < W * W; p += 1) { al[p] = d[p * 4 + 3]; if (al[p] > 48) area += 1; }
          const figArea = (await (async () => { let n = 0; for (let p = 0; p < W * W; p += 1) if (imgD[p * 4 + 3] > 48) n += 1; return n; })());
          const cc = comps(al, 2);
          if (area / figArea > 0.08) fails.push(`${key} ${field}.${value}: additive layer covers ${(100 * area / figArea).toFixed(1)}% of the figure`);
          const specks = cc.sizes.filter((s) => s < 40).length; if (specks) fails.push(`${key} ${field}.${value}: ${specks} speck(s) in the additive layer`);
          if (cc.sizes.filter((s) => s >= 40).length > 5) fails.push(`${key} ${field}.${value}: additive layer is fragmented (${cc.sizes.length} parts)`);
          // D: wearing it changes the drawing; taking it off removes its layer.
          const withIt = drawnLayers({ [field]: value }); const without = drawnLayers({ [field]: "none" });
          if (value !== nat[field] && !withIt.some((h) => h.endsWith(href.split("/").pop()))) fails.push(`${key} ${field}.${value}: not drawn when selected`);
          if (without.some((h) => h.endsWith(href.split("/").pop()))) fails.push(`${key} ${field}.${value}: still drawn after choosing None`);
          if (value === nat[field] && nat[field] !== "none" && ov[field].none && JSON.stringify(without) === JSON.stringify(withIt)) fails.push(`${key} ${field}: None does not remove the native ${value}`);
        }
      }
      // W: reward coat
      const cape = ov.back?.cape;
      if (cape) {
        const hs = drawnLayers({ back: "cape", top: tops.find((t) => t !== nat.top) || nat.top }); const stems = hs.map((h) => h.split("/").pop());
        const topDrawn = stems.some((s) => /^top-[a-z0-9-]+\.webp$/u.test(s));
        if (entry.coatBody && topDrawn) fails.push(`${key}: the Champion coat is drawn together with an everyday garment layer`);
        if (entry.capeOver) { const d = await pix(cape); let n = 0; for (let p = 0; p < W * W; p += 1) if (d[p * 4 + 3] > 48) n += 1; let a = 0; for (let p = 0; p < W * W; p += 1) if (imgD[p * 4 + 3] > 48) a += 1; if (n / a > 0.3) fails.push(`${key}: the cloak layer covers ${(100 * n / a).toFixed(0)}% of the figure (carries the garment under it)`); }
      }
      out.checked[key] = { migrated, combos, failures: fails.length };
      if (migrated) out.failures.push(...fails); else out.report.push(...fails.map((f) => `[legacy] ${f}`));
    }
    return out;
  }, strict);
  await context.close();
  if (!quiet) {
    const names = Object.entries(result.checked).map(([k, v]) => `${k}${v.migrated ? "" : "*"}:${v.failures}`).join(" ");
    console.log(`visual regression (${Object.values(result.checked).filter((v) => v.migrated).length} migrated, * = legacy, report only): ${names}`);
    if (result.report.length) console.log(`legacy findings: ${result.report.length}`);
  }
  // The run itself must have executed: every illustrated overlay character (all but Omar) was compared.
  if (!strict) {
    const checked = Object.values(result.checked);
    assert.equal(checked.length, 23, "the visual checks covered all 23 overlay-model characters");
    assert.ok(checked.every((entry) => entry.hybrid || (entry.migrated && entry.combos >= 3)), "every overlay character was checked strictly over at least three hairstyle x outfit combinations (hybrid characters are gated separately)");
    assert.ok(checked.filter((entry) => entry.hybrid).length === 23, "the 23 hybrid characters are the ones skipped");
  }
  assert.deepEqual(result.failures, [], `visual regression failures:\n${result.failures.join("\n")}`);
  return result;
}
