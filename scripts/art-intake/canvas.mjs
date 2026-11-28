// OFFLINE artwork intake (never shipped): image operations run in headless
// Chromium canvas, the same deterministic engine the art-prep tools use. No
// image packages are required and nothing touches the network: images go in
// and come out as base64 strings.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

// Everything below runs inside the page.
function pageLibrary() {
  const load = async (src) => { const img = new Image(); img.src = src; await img.decode(); return img; };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", { willReadFrequently: true })]; };
  const pixels = async (src) => {
    const img = await load(src); const [c, g] = canvas(img.width, img.height); g.drawImage(img, 0, 0);
    return { c, g, W: img.width, H: img.height, im: g.getImageData(0, 0, img.width, img.height) };
  };
  const out = (c, type = "image/png", q) => c.toDataURL(type, q);

  function bbox(d, W, H, minA = 16) {
    let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
      if (d[(y * W + x) * 4 + 3] > minA) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // Head column: the centroid of the top 12 % of the figure (hair and face).
  // Used to centre portraits; every portrait is still reviewed in the preview.
  function head(d, W, H, box) {
    let sx = 0; let n = 0;
    for (let y = box.y0; y < box.y0 + box.h * 0.12; y += 1) for (let x = box.x0; x <= box.x1; x += 1) if (d[(y * W + x) * 4 + 3] > 64) { sx += x; n += 1; }
    return { cx: n ? sx / n : (box.x0 + box.x1) / 2, top: box.y0 };
  }

  // Background detection for deliveries that came back without transparency.
  function background(d, W, H) {
    const border = [];
    const push = (x, y) => { const i = (y * W + x) * 4; border.push([d[i], d[i + 1], d[i + 2], d[i + 3]]); };
    for (let x = 0; x < W; x += 2) { push(x, 0); push(x, H - 1); }
    for (let y = 0; y < H; y += 2) { push(0, y); push(W - 1, y); }
    const transparent = border.filter((p) => p[3] < 16).length / border.length;
    const opaque = border.filter((p) => p[3] >= 16);
    const key = (p) => p.slice(0, 3).map((v) => Math.round(v / 24)).join(",");
    const counts = new Map(); for (const p of opaque) counts.set(key(p), (counts.get(key(p)) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const share = (i) => (top[i] ? top[i][1] / Math.max(1, opaque.length) : 0);
    const grey = (k) => { const [r, g, b] = k.split(",").map(Number); return Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1 && r >= 7; };
    // A painted "transparency" checkerboard: two light greys/whites sharing the border.
    const checker = top.length >= 2 && grey(top[0][0]) && grey(top[1][0]) && share(0) + share(1) > 0.85 && share(1) > 0.25;
    const solid = !checker && share(0) > 0.6;
    const mean = solid ? opaque.filter((p) => key(p) === top[0][0]).reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / Math.max(1, share(0) * opaque.length)) : null;
    return { transparentBorder: transparent, checker, solid, color: mean && mean.map(Math.round) };
  }

  async function analyze(src) {
    const { W, H, im } = await pixels(src); const d = im.data;
    let clear = 0; let partial = 0;
    for (let p = 3; p < d.length; p += 4) { if (d[p] < 8) clear += 1; else if (d[p] < 247) partial += 1; }
    const box = bbox(d, W, H);
    return { width: W, height: H, transparent: clear / (W * H), partial: partial / (W * H), bbox: box, head: box && head(d, W, H, box), background: background(d, W, H) };
  }

  // Remove a flat backdrop: flood from the border through pixels close to the
  // backdrop colour, then feather the edge and remove the colour spill.
  async function keyOut(src, { tolerance = 38, color } = {}) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data;
    const bg = color || background(d, W, H).color;
    if (!bg) throw new Error("no flat backdrop to remove");
    const dist = (p) => Math.hypot(d[p * 4] - bg[0], d[p * 4 + 1] - bg[1], d[p * 4 + 2] - bg[2]);
    const seen = new Uint8Array(W * H); const stack = [];
    for (let x = 0; x < W; x += 1) stack.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y += 1) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
      const p = stack.pop(); if (seen[p] || dist(p) > tolerance) continue;
      seen[p] = 1; const x = p % W;
      if (x > 0) stack.push(p - 1); if (x < W - 1) stack.push(p + 1); if (p >= W) stack.push(p - W); if (p < W * (H - 1)) stack.push(p + W);
    }
    const keyChannel = bg.indexOf(Math.max(...bg)); const chroma = Math.max(...bg) - Math.min(...bg) > 120;
    // Enclosed gaps (between curls, under an arm) are not reachable from the
    // border: remove pixels that are almost exactly the backdrop colour too.
    for (let p = 0; p < W * H; p += 1) if (!seen[p] && dist(p) < tolerance * 0.6) seen[p] = 1;
    // Pixels within R px of the removed backdrop are edge pixels.
    const R = chroma ? 8 : 3;
    const near = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p += 1) {
      if (!seen[p]) continue; const x = p % W; const y = Math.floor(p / W);
      for (let oy = -R; oy <= R; oy += 1) for (let ox = -R; ox <= R; ox += 1) {
        const xx = x + ox; const yy = y + oy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) near[yy * W + xx] = 1;
      }
    }
        for (let p = 0; p < W * H; p += 1) {
      if (seen[p]) { d[p * 4 + 3] = 0; continue; }
      if (!near[p]) continue;
      // Edge pixel: partial alpha, then unmix it from the backdrop. For a chroma
      // backdrop the alpha is how much of the key colour is mixed in (the
      // key channel's excess over the other two), which also catches thin
      // hair strands; otherwise it is the closeness to the backdrop.
      let a;
      if (chroma) {
        const px = [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]];
        const excess = px[keyChannel] - Math.max(...px.filter((_, k) => k !== keyChannel));
        const full = bg[keyChannel] - Math.max(...bg.filter((_, k) => k !== keyChannel));
        a = Math.max(0, Math.min(1, 1 - excess / full));
        if (a < 0.08) { d[p * 4 + 3] = 0; continue; }
      } else a = Math.max(0.15, Math.min(1, dist(p) / (tolerance * 2.5)));
      for (let k = 0; k < 3; k += 1) d[p * 4 + k] = Math.max(0, Math.min(255, (d[p * 4 + k] - bg[k] * (1 - a)) / a));
      // Despill: the key channel may not exceed the larger of the other two.
      if (chroma) { const others = [0, 1, 2].filter((k) => k !== keyChannel).map((k) => d[p * 4 + k]); d[p * 4 + keyChannel] = Math.min(d[p * 4 + keyChannel], Math.max(...others)); }
      d[p * 4 + 3] = Math.round(d[p * 4 + 3] * a);
    }
    g.putImageData(im, 0, 0);
    return out(c);
  }

  // Trim to the figure and place it on the delivery canvas: bottom-aligned
  // (the figure is cut off at the thigh or hip, like the production art),
  // with the production top margin, centred on the figure box.
  async function place(src, { width, height, topMargin }) {
    const { c: srcC, W, H, im } = await pixels(src); const d = im.data;
    const box = bbox(d, W, H); if (!box) throw new Error("empty image");
    const byHeight = (height * (1 - topMargin)) / box.h; const byWidth = width / box.w;
    const k = Math.min(byHeight, byWidth);
    const [c, g] = canvas(width, height);
    g.imageSmoothingQuality = "high";
    const dw = box.w * k; const dh = box.h * k;
    g.drawImage(srcC, box.x0, box.y0, box.w, box.h, (width - dw) / 2, height - dh, dw, dh);
    return { png: out(c), scale: k, limitedBy: byWidth < byHeight ? "width (the figure is wide; it was shrunk to fit and sits lower than the production framing)" : "height",
      upscaled: k > 1.02 };
  }

  // A square crop (centre and size in source pixels) for portraits.
  async function crop(src, { cx, cy, size, out: o, backdrop, type = "image/png", quality }) {
    const img = await load(src); const [c, g] = canvas(o, o);
    if (backdrop) { g.fillStyle = backdrop; g.fillRect(0, 0, o, o); }
    g.imageSmoothingQuality = "high";
    g.drawImage(img, cx - size / 2, cy - size / 2, size, size, 0, 0, o, o);
    return out(c, type, quality);
  }

  // Register an edited image back onto the original (scale + offset), using
  // only the protected region (figure pixels outside the editable mask), then
  // extract the edited region as a layer in exact registration.
  async function registerEdit(originalSrc, editedSrc, maskSrc, { grow = 3, threshold = 30 } = {}) {
    const o = await pixels(originalSrc); const e = await pixels(editedSrc); const m = await pixels(maskSrc);
    const W = o.W; const H = o.H; const od = o.im.data; const ed = e.im.data;
    if (m.W !== W || m.H !== H) throw new Error(`mask is ${m.W}x${m.H}, original is ${W}x${H}`);
    const editable = new Float32Array(W * H); for (let p = 0; p < W * H; p += 1) editable[p] = m.im.data[p * 4] / 255;
    // Grow the editable region so the new garment can overlap its old edge.
    const grown = Float32Array.from(editable);
    for (let pass = 0; pass < grow; pass += 1) { const cp = grown.slice(); for (let p = W; p < W * H - W; p += 1) grown[p] = Math.max(cp[p], cp[p - 1], cp[p + 1], cp[p - W], cp[p + W]); }
    const ob = bbox(od, W, H); const eb = bbox(ed, e.W, e.H);
    if (!eb) throw new Error("edited image has no visible pixels (or no transparency: key it out first)");
    // Initial guess from the figure bounding boxes (heights and bottom centre).
    const s0 = ob.h / eb.h;
    const tx0 = (ob.x0 + ob.w / 2) - (eb.x0 + eb.w / 2) * s0; const ty0 = ob.y1 - eb.y1 * s0;
    // Sample protected pixels (figure, outside the grown editable region).
    const samples = [];
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const p = y * W + x; if (od[p * 4 + 3] > 200 && grown[p] < 0.02) samples.push(p); }
    const step = Math.max(1, Math.floor(samples.length / 25000)); const pick = samples.filter((_, i) => i % step === 0);
    const lum = (d, i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    const err = (s, tx, ty) => {
      let sum = 0;
      for (const p of pick) {
        const x = Math.round(((p % W) - tx) / s); const y = Math.round((Math.floor(p / W) - ty) / s);
        if (x < 0 || y < 0 || x >= e.W || y >= e.H) { sum += 255; continue; }
        const i = (y * e.W + x) * 4; sum += ed[i + 3] < 128 ? 255 : Math.abs(lum(od, p * 4) - lum(ed, i));
      }
      return sum / pick.length;
    };
    let best = { s: s0, tx: tx0, ty: ty0, e: err(s0, tx0, ty0) };
    for (const [ds, dt] of [[0.04, 8], [0.01, 2], [0.0025, 0.5]]) {
      const c0 = { ...best };
      for (let i = -4; i <= 4; i += 1) for (let jx = -4; jx <= 4; jx += 1) for (let jy = -4; jy <= 4; jy += 1) {
        const s = c0.s * (1 + i * ds / 4); const tx = c0.tx + jx * dt; const ty = c0.ty + jy * dt;
        const v = err(s, tx, ty); if (v < best.e) best = { s, tx, ty, e: v };
      }
    }
    // Warp the edited image into the original frame.
    const [rc, rg] = canvas(W, H); rg.imageSmoothingQuality = "high";
    rg.drawImage(e.c, best.tx, best.ty, e.W * best.s, e.H * best.s);
    const reg = rg.getImageData(0, 0, W, H); const rd = reg.data;
    // Layer: the registered edit, clipped to the grown editable region and to the figure.
    const [lc, lg] = canvas(W, H); const layer = lg.createImageData(W, H); const ld = layer.data;
    const [dc, dg] = canvas(W, H); const diff = dg.createImageData(W, H); const dd = diff.data;
    let leaked = 0; let protectedN = 0; let changed = 0; let editN = 0; let meanDrift = 0;
    // Resampling softens ink lines, so protected pixels on strong edges of the
    // original are not counted as drift (they still show in the difference image).
    const edgeAt = (p) => { const x = p % W; if (x < 1 || x >= W - 1 || p < W || p >= W * (H - 1)) return true;
      const l = lum(od, p * 4); return Math.max(Math.abs(l - lum(od, (p - 1) * 4)), Math.abs(l - lum(od, (p + 1) * 4)), Math.abs(l - lum(od, (p - W) * 4)), Math.abs(l - lum(od, (p + W) * 4))) > 40; };
    for (let p = 0; p < W * H; p += 1) {
      const i = p * 4;
      const delta = Math.hypot(od[i] - rd[i], od[i + 1] - rd[i + 1], od[i + 2] - rd[i + 2]) * Math.min(od[i + 3], rd[i + 3]) / 255 + Math.abs(od[i + 3] - rd[i + 3]) * 0.5;
      if (grown[p] > 0.02) {
        ld.set([rd[i], rd[i + 1], rd[i + 2], Math.round(rd[i + 3] * grown[p])], i);
        if (editable[p] > 0.5) { editN += 1; if (delta > threshold) changed += 1; }
        dd.set(delta > threshold ? [60, 120, 255, 230] : [200, 200, 200, od[i + 3] > 16 ? 90 : 0], i);
      } else if (od[i + 3] > 200) {
        const counted = !edgeAt(p);
        if (counted) { protectedN += 1; meanDrift += delta; if (delta > threshold * 2) leaked += 1; }
        dd.set(delta > threshold * 2 ? [235, 30, 30, counted ? 255 : 120] : [200, 200, 200, 90], i);
      }
    }
    lg.putImageData(layer, 0, 0); dg.putImageData(diff, 0, 0);
    // Final composition: original + layer.
    const [fc, fg] = canvas(W, H); fg.drawImage(o.c, 0, 0); fg.drawImage(lc, 0, 0);
    rg.putImageData(reg, 0, 0);
    return {
      registered: out(rc), layer: out(lc), composite: out(fc), diff: out(dc),
      transform: { scale: best.s, dx: best.tx, dy: best.ty }, residual: best.e,
      protectedDrift: leaked / Math.max(1, protectedN), protectedMeanDelta: meanDrift / Math.max(1, protectedN), editedShare: changed / Math.max(1, editN),
    };
  }

  // Protected-region mask: figure pixels the edit must not touch (white).
  async function protectedMask(originalSrc, maskSrc) {
    const o = await pixels(originalSrc); const m = await pixels(maskSrc);
    const [c, g] = canvas(o.W, o.H); const im = g.createImageData(o.W, o.H);
    for (let p = 0; p < o.W * o.H; p += 1) {
      const v = o.im.data[p * 4 + 3] > 16 && m.im.data[p * 4] < 128 ? 255 : 0; im.data.set([v, v, v, 255], p * 4);
    }
    g.putImageData(im, 0, 0); return out(c);
  }

  // The original with the editable region erased (the "transparent = edit"
  // mask format used by image-editing tools), plus a visible overlay guide.
  async function editKit(originalSrc, maskSrc) {
    const o = await pixels(originalSrc); const m = await pixels(maskSrc);
    const [c, g] = canvas(o.W, o.H); const hole = g.createImageData(o.W, o.H);
    const [vc, vg] = canvas(o.W, o.H); vg.drawImage(o.c, 0, 0); const guide = vg.getImageData(0, 0, o.W, o.H);
    for (let p = 0; p < o.W * o.H; p += 1) {
      const i = p * 4; const e = m.im.data[i] / 255;
      hole.data.set([o.im.data[i], o.im.data[i + 1], o.im.data[i + 2], Math.round(o.im.data[i + 3] * (1 - e))], i);
      if (e > 0.5) guide.data.set([255, Math.round(guide.data[i + 1] * 0.3), 255, guide.data[i + 3]], i);
    }
    g.putImageData(hole, 0, 0); vg.putImageData(guide, 0, 0);
    return { hole: out(c), guide: out(vc) };
  }

  // Pixels still tinted by a chroma backdrop after it was removed.
  async function spill(src, bg) {
    const { im } = await pixels(src); const d = im.data;
    const k = bg.indexOf(Math.max(...bg)); let n = 0;
    for (let p = 0; p < d.length; p += 4) if (d[p + 3] > 32 && d[p + k] - Math.max(...[0, 1, 2].filter((c) => c !== k).map((c) => d[p + c])) > 40) n += 1;
    return n;
  }

  // A solid edit region from a colour mask: morphological closing (fills ink
  // lines, snaps and stripes inside the garment), clipped to the figure.
  async function closeMask(maskSrc, originalSrc, radius = 6) {
    const m = await pixels(maskSrc); const o = await pixels(originalSrc); const W = m.W; const H = m.H;
    let v = new Float32Array(W * H); for (let p = 0; p < W * H; p += 1) v[p] = m.im.data[p * 4] > 96 ? 1 : 0;
    const pass = (src, op, horizontal) => {
      const dst = new Float32Array(W * H);
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
        let acc = op === "max" ? 0 : 1;
        for (let k = -radius; k <= radius; k += 1) {
          const xx = horizontal ? x + k : x; const yy = horizontal ? y : y + k;
          const val = xx < 0 || yy < 0 || xx >= W || yy >= H ? 0 : src[yy * W + xx];
          acc = op === "max" ? Math.max(acc, val) : Math.min(acc, val);
        }
        dst[y * W + x] = acc;
      }
      return dst;
    };
    v = pass(pass(v, "max", true), "max", false); v = pass(pass(v, "min", true), "min", false);
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) { const on = v[p] > 0.5 && o.im.data[p * 4 + 3] > 16 ? 255 : 0; im.data.set([on, on, on, 255], p * 4); }
    g.putImageData(im, 0, 0); return out(c);
  }

  // Region fill from seed points (fractions of width/height): in the ink family
  // it stops at dark ink lines; in 3D (no outlines) it grows across small colour
  // steps only. The result is unioned with an optional base mask and closed.
  async function fillMask(originalSrc, seeds, { stopL = 0.22, edge, reach = 110, baseMaskSrc, radius = 3 } = {}) {
    const o = await pixels(originalSrc); const W = o.W; const H = o.H; const d = o.im.data;
    const on = new Uint8Array(W * H);
    if (baseMaskSrc) { const b = await pixels(baseMaskSrc); for (let p = 0; p < W * H; p += 1) on[p] = b.im.data[p * 4] > 128 ? 1 : 0; }
    const lightAt = (p) => (Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) + Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])) / 510;
    const dist = (a, b) => Math.hypot(d[a * 4] - d[b * 4], d[a * 4 + 1] - d[b * 4 + 1], d[a * 4 + 2] - d[b * 4 + 2]);
    for (const [sx, sy] of seeds) {
      const seed = Math.round(sy * H) * W + Math.round(sx * W); const seen = new Uint8Array(W * H); const stack = [[seed, seed]];
      while (stack.length) {
        const [p, from] = stack.pop();
        if (p < 0 || p >= W * H || seen[p] || d[p * 4 + 3] < 16) continue;
        if (edge ? dist(p, from) > edge || dist(p, seed) > reach : lightAt(p) < stopL) continue;
        seen[p] = 1; on[p] = 1; const x = p % W;
        if (x > 0) stack.push([p - 1, p]); if (x < W - 1) stack.push([p + 1, p]); stack.push([p - W, p], [p + W, p]);
      }
    }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) { const v = on[p] ? 255 : 0; im.data.set([v, v, v, 255], p * 4); }
    g.putImageData(im, 0, 0);
    return closeMask(out(c), originalSrc, radius);
  }

  window.AA = { fillMask, closeMask, spill, analyze, keyOut, place, crop, registerEdit, protectedMask, editKit };
}

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
export const dataUrl = (file) => `data:${MIME[file.slice(file.lastIndexOf(".")).toLowerCase()] || "image/png"};base64,${readFileSync(file).toString("base64")}`;
export const writeDataUrl = (file, url) => writeFileSync(file, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));

export async function openCanvas() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addScriptTag({ content: `(${pageLibrary.toString()})();` });
  return {
    call: (name, ...args) => page.evaluate(([n, a]) => window.AA[n](...a), [name, args]),
    close: () => browser.close(),
  };
}
