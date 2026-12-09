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
  // frameTo < 1 keeps only the top part of the figure (a full-body delivery is
  // cut at the waist or hip to match the production upper-body framing).
  async function place(src, { width, height, topMargin, frameTo = 1 }) {
    const { c: srcC, W, H, im } = await pixels(src); const d = im.data;
    const full = bbox(d, W, H); if (!full) throw new Error("empty image");
    let box = full;
    if (frameTo < 1) {
      const y1 = Math.round(full.y0 + full.h * frameTo); let x0 = W; let x1 = -1;
      for (let y = full.y0; y <= y1; y += 1) for (let x = 0; x < W; x += 1) if (d[(y * W + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
      box = { x0, y0: full.y0, x1, y1, w: x1 - x0 + 1, h: y1 - full.y0 + 1 };
    }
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
  async function registerEdit(originalSrc, editedSrc, maskSrc, { grow = 3, threshold = 30, wide = false } = {}) {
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
    // Second starting point: the canvas ratio, for tools that keep the framing
    // but change the silhouette (a shorter hairstyle moves the figure top, so the
    // box-based guess is off). The better start wins.
    const sc = W / e.W; const starts = [[s0, tx0, ty0], [sc, 0, H - e.H * sc]];
    let best = starts.map(([s, tx, ty]) => ({ s, tx, ty, e: err(s, tx, ty) })).sort((a, b) => a.e - b.e)[0];
    const stages = wide ? [[0.16, 24], [0.04, 8], [0.01, 2], [0.0025, 0.5]] : [[0.04, 8], [0.01, 2], [0.0025, 0.5]];
    for (const [ds, dt] of stages) {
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

  // ---- Slot composition (hair, torso and face regions of one base pose) ----
  // A slot is a fixed region of the base canvas. Every variant fills the whole
  // slot (transparency included, so a shorter hairstyle really is shorter),
  // and the face core always comes from the original. Slots are disjoint, so
  // any hair variant composes with any outfit variant.
  const superellipse = (nx, ny, f) => Math.abs((nx - f.cx) / f.rx) ** f.p + Math.abs((ny - f.cy) / f.ry) ** f.p;
  // Signed distance (px, positive inside) to the face core: a superellipse
  // minus optional ellipses (e.g. a forelock of the original hair that falls
  // over the forehead and must belong to the hair slot).
  const faceSigned = (nx, ny, f, W, H) => {
    let d = (1 - superellipse(nx, ny, f)) * Math.min(f.rx * W, f.ry * H) / f.p;
    for (const m of f.minus || []) d = Math.min(d, (((nx - m.cx) / m.rx) ** 2 + ((ny - m.cy) / m.ry) ** 2 - 1) * Math.min(m.rx * W, m.ry * H) / 2);
    return d;
  };
  // Soft mask (0..1): inside the slot spec, feathered by `feather` px.
  function slotValues(W, H, spec, feather) {
    const v = new Float32Array(W * H);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
      const nx = x / W; const ny = y / H; let d = Infinity; // signed distance in px (positive inside)
      if (spec.face) d = faceSigned(nx, ny, spec.face, W, H);
      if (spec.above !== undefined) d = Math.min(d, (spec.above - ny) * H);
      if (spec.below !== undefined) d = Math.min(d, (ny - spec.below) * H);
      if (spec.notFace) d = Math.min(d, -faceSigned(nx, ny, spec.notFace, W, H));
      // Rectangles removed from / added to the slot (signed distance, px).
      const rect = (r) => Math.min(nx - (r.x0 ?? 0), (r.x1 ?? 1) - nx) * W < Math.min(ny - (r.y0 ?? 0), (r.y1 ?? 1) - ny) * H
        ? Math.min(nx - (r.x0 ?? 0), (r.x1 ?? 1) - nx) * W : Math.min(ny - (r.y0 ?? 0), (r.y1 ?? 1) - ny) * H;
      for (const r of spec.minusRects || []) d = Math.min(d, -rect(r));
      for (const r of spec.plusRects || []) d = Math.max(d, Math.min(rect(r), spec.notFace ? -faceSigned(nx, ny, spec.notFace, W, H) : Infinity));
      v[y * W + x] = feather ? Math.max(0, Math.min(1, 0.5 + d / (2 * feather))) : d >= 0 ? 1 : 0;
    }
    return v;
  }
  async function slotMask(W, H, spec, feather = 0) {
    const v = slotValues(W, H, spec, feather); const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) { const k = Math.round(v[p] * 255); im.data.set([k, k, k, 255], p * 4); }
    g.putImageData(im, 0, 0); return out(c);
  }
  // A slot layer from a registered variant: colour-matched to the original on
  // the face core (a per-channel gain and offset, so a re-rendered variant's
  // lighting matches the base), then clipped to the feathered slot.
  async function slotLayer(originalSrc, registeredSrc, spec, faceSpec, feather = 3) {
    const o = await pixels(originalSrc); const r = await pixels(registeredSrc); const W = o.W; const H = o.H;
    const od = o.im.data; const rd = r.im.data; const face = slotValues(W, H, { face: faceSpec }, 0);
    const fit = [0, 1, 2].map((k) => {
      let n = 0; let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
      for (let p = 0; p < W * H; p += 1) if (face[p] && od[p * 4 + 3] > 230 && rd[p * 4 + 3] > 230) { const x = rd[p * 4 + k]; const y = od[p * 4 + k]; n += 1; sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const gain = n ? Math.max(0.8, Math.min(1.25, (n * sxy - sx * sy) / Math.max(1, n * sxx - sx * sx))) : 1;
      return { gain, offset: n ? (sy - gain * sx) / n : 0 };
    });
    let before = 0; let after = 0; let n = 0;
    for (let p = 0; p < W * H; p += 1) if (face[p] && od[p * 4 + 3] > 230 && rd[p * 4 + 3] > 230) {
      n += 1; before += Math.hypot(...[0, 1, 2].map((k) => od[p * 4 + k] - rd[p * 4 + k]));
      after += Math.hypot(...[0, 1, 2].map((k) => od[p * 4 + k] - (rd[p * 4 + k] * fit[k].gain + fit[k].offset)));
    }
    const slot = slotValues(W, H, spec, feather); const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) {
      if (!slot[p]) continue;
      im.data.set([0, 1, 2].map((k) => Math.max(0, Math.min(255, rd[p * 4 + k] * fit[k].gain + fit[k].offset))), p * 4);
      im.data[p * 4 + 3] = Math.round(rd[p * 4 + 3] * slot[p]);
    }
    g.putImageData(im, 0, 0);
    return { png: out(c), colourFit: fit.map((f) => [+f.gain.toFixed(3), +f.offset.toFixed(1)]), faceDeltaBefore: before / Math.max(1, n), faceDeltaAfter: after / Math.max(1, n) };
  }
  // Original hair pixels that fall inside the face core (curl tips on the
  // forehead, behind the jaw): dark pixels inside the given zones, grown by `grow` px and feathered.
  // White = belongs to the hair slot, not the face.
  async function hairInFace(originalSrc, faceSpec, { zones, lumMax = 95, grow = 2, keepPolys = [], keepGrow = 3 }) {
    const o = await pixels(originalSrc); const W = o.W; const H = o.H; const d = o.im.data;
    const face = faceSpec ? slotValues(W, H, { face: faceSpec }, 0) : null;
    let v = new Float32Array(W * H);
    const zoneAt = (x, y) => zones.find((z) => x >= (z.x0 ?? 0) * W && x <= (z.x1 ?? 1) * W && y >= (z.y0 ?? 0) * H && y <= (z.y1 ?? 1) * H);
    for (let p = 0; p < W * H; p += 1) {
      const z = (faceSpec === null || face[p]) && d[p * 4 + 3] > 8 ? zoneAt(p % W, Math.floor(p / W)) : null;
      const chroma = Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) - Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
      const lum = 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
      // halo zones: the production original's light, desaturated or
      // semi-transparent edge pixels (background removal) beside the jaw.
      if (z && z.halo) { if (d[p * 4 + 3] < 235 || (chroma < (z.chromaMax ?? 30) && lum > (z.lumMin ?? 120))) v[p] = 1; } else
      if (z && lum < (z.lumMax ?? lumMax) && chroma < (z.chromaMax ?? 255)) v[p] = 1;
    }
    for (let pass = 0; pass < grow; pass += 1) { const c = v.slice(); for (let p = W; p < W * H - W; p += 1) v[p] = Math.max(c[p], c[p - 1], c[p + 1], c[p - W], c[p + W]); }
    const soft = v.slice(); for (let p = W; p < W * H - W; p += 1) soft[p] = (v[p] * 4 + v[p - 1] + v[p + 1] + v[p - W] + v[p + W]) / 8;
    // The eyebrows always stay in the face layer (owner review: a borrowed
    // brow brought a ring of the edit's skin with it).
    if (keepPolys.length) {
      const inside = (poly, x, y) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) { const [xi, yi] = poly[i]; const [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) k = !k; } return k; };
      let keep = new Uint8Array(W * H);
      for (const poly of keepPolys) for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (inside(poly, x + 0.5, y + 0.5)) keep[y * W + x] = 1;
      for (let i = 0; i < keepGrow; i += 1) { const c0 = keep.slice(); for (let p = W; p < W * H - W; p += 1) if (!c0[p] && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) keep[p] = 1; }
      for (let p = 0; p < W * H; p += 1) if (keep[p]) soft[p] = 0;
    }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) { const k = Math.round(soft[p] * 255); im.data.set([k, k, k, 255], p * 4); }
    g.putImageData(im, 0, 0); return out(c);
  }
  // Apply a cut mask to a layer: "remove" multiplies alpha by (1 - cut),
  // "add" fills the cut area from `fillSrc` (so the layer covers it fully).
  async function applyCut(layerSrc, cutSrc, mode, fillSrc) {
    const l = await pixels(layerSrc); const c = await pixels(cutSrc); const f = fillSrc ? await pixels(fillSrc) : null;
    const d = l.im.data;
    for (let p = 0; p < l.W * l.H; p += 1) {
      // "addSolid": the layer beneath a soft cut is fully opaque wherever the
      // cut reaches, so the feathered layer above never leaves a see-through
      // seam (owner review: pale outlines around the brows on light scenes).
      let k = c.im.data[p * 4] / 255; if (!k) continue;
      if (mode === "addSolid") k = k > 0.02 ? 1 : 0;
      if (mode === "remove") d[p * 4 + 3] = Math.round(d[p * 4 + 3] * (1 - k));
      else { const a = d[p * 4 + 3] / 255; const na = Math.max(a, k);
        for (let ch = 0; ch < 3; ch += 1) d[p * 4 + ch] = Math.round((d[p * 4 + ch] * a + f.im.data[p * 4 + ch] * (na - a)) / Math.max(1e-6, na));
        d[p * 4 + 3] = Math.round(na * 255 * (f.im.data[p * 4 + 3] / 255)); }
    }
    l.g.putImageData(l.im, 0, 0); return out(l.c);
  }
  async function compose(srcs, W, H) {
    const [c, g] = canvas(W, H);
    for (const src of srcs) { const img = await load(src); g.drawImage(img, 0, 0, W, H); }
    return out(c);
  }

  // Edge quality: share of opaque pixels on the 1 px image border (a figure
  // cut off, or a backdrop left behind), and the share of the figure's edge
  // pixels (partial alpha) that are very light (a white halo from background removal).
  async function edgeStats(src) {
    const { W, H, im } = await pixels(src); const d = im.data;
    let border = 0; let opaque = 0;
    const at = (x, y) => { border += 1; if (d[(y * W + x) * 4 + 3] > 200) opaque += 1; };
    for (let x = 0; x < W; x += 1) { at(x, 0); at(x, H - 1); } for (let y = 1; y < H - 1; y += 1) { at(0, y); at(W - 1, y); }
    let edge = 0; let light = 0;
    for (let p = 0; p < W * H; p += 1) { const a = d[p * 4 + 3]; if (a > 20 && a < 235) { edge += 1; if (Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) > 225) light += 1; } }
    return { opaqueBorder: opaque / border, lightHalo: edge ? light / edge : 0 };
  }

  // Offline colourway: recolours the pixels of a layer that match a material
  // (hue window or "dark hair"), keeping the original shading: hue and
  // saturation move to the target, lightness keeps its structure around the
  // material's own mean (scaled by `contrast`). Everything else is untouched.
  // Material-aware recolour (owner review 2026-11-29: recolours looked like a
  // tint laid over the garment). The colour match is only a seed:
  //  1. speckles of the match outside the garment are dropped (islands),
  //  2. the garment REGION is the closed match plus enclosed shadows and seams
  //     of the garment's own lightness (never lighter trim: varsity stripes,
  //     cords, undershirt), plus its anti-aliased outline (no halo of the old
  //     colour), minus skin and protected objects (backpack),
  //  3. each pixel is moved in OKLab relative to the garment's mean: lightness
  //     keeps its offset (scaled so highlights and shadows never clip), chroma
  //     keeps its ratio, and hue keeps part of its deviation, so folds, knit,
  //     quilting and light keep their own variation instead of one flat hue.
  function materialRecolor({ c, g, W, H, im, d, M, keep, target, contrast, material, region }) {
    const N = W * H; const opt = { minIsland: 120, close: 3, edge: 4, edgeHue: 45, holeLighter: 0.1, holeDarker: 0.4, hueKeep: 0.35, chromaPow: 0.7, ...material };
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const gam = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    const toLab = (r, gg, b) => { r = lin(r); gg = lin(gg); b = lin(b);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * gg + 0.0514459929 * b); const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * gg + 0.1073969566 * b); const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * gg + 0.6299787005 * b);
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
    const fromLab = (L, a, b) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3; const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3; const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
    const lab = new Float32Array(N * 3);
    for (let p = 0; p < N; p += 1) { const v = toLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); lab[p * 3] = v[0]; lab[p * 3 + 1] = v[1]; lab[p * 3 + 2] = v[2]; }
    // Skin: warm, moderately saturated mid-tones (hands, neck, forearms).
    const skin = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) { if (d[p * 4 + 3] < 8) continue; const a = lab[p * 3 + 1]; const b = lab[p * 3 + 2]; const C = Math.hypot(a, b); const h = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360; const Lp = lab[p * 3];
      if (opt.skinGuard !== false && h > 35 && h < 80 && C > (opt.skinC ?? 0.045) && C < (opt.skinCmax ?? 1) && Lp > 0.42 && Lp < 0.86 && !(opt.skinSafe && M[p] > 0.9)) skin[p] = 1; }
    const inPoly = (poly, x, y) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) { const [xi, yi] = poly[i]; const [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) k = !k; } return k; };
    const notIn = (p) => { const x = p % W; const y = (p / W) | 0; return (opt.notIn || []).some((z) => (z.poly ? inPoly(z.poly, x + 0.5, y + 0.5) : z.rx ? ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1 : x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1)); };
    const blocked = (p) => d[p * 4 + 3] < 8 || skin[p] || (keep && keep[p] > 0.3) || notIn(p);
    // 0. Seeded garment (roster characters, one illustration each): the region
    //    grows from points placed on the garment through pixels of the same
    //    material (OKLab hue/chroma within abTol of a seed's, lightness within
    //    the fold range), inside an optional box. Neighbouring skin, hair,
    //    bags and mobility equipment of another material are never reached.
    if (opt.seeds) {
      const box = opt.within || { x0: 0, y0: 0, x1: W - 1, y1: H - 1 };
      const refs = opt.seeds.map(([sx, sy]) => { let L0 = 0; let a0 = 0; let b0 = 0; let n0 = 0;
        for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const p = (sy + dy) * W + sx + dx; if (d[p * 4 + 3] < 200) continue; L0 += lab[p * 3]; a0 += lab[p * 3 + 1]; b0 += lab[p * 3 + 2]; n0 += 1; }
        return [L0 / n0, a0 / n0, b0 / n0]; });
      const ok = (p) => { if (d[p * 4 + 3] < 128 || blocked(p)) return false; const x = p % W; const y = (p / W) | 0; if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return false;
        // notIn: face, neck, books, belts: never part of the garment.
        if ((opt.notIn || []).some((z) => (z.rx ? ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1 : x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1))) return false;
        if (opt.cMin && Math.hypot(lab[p * 3 + 1], lab[p * 3 + 2]) < opt.cMin) return false;
        return refs.some(([L0, a0, b0]) => Math.hypot(lab[p * 3 + 1] - a0, lab[p * 3 + 2] - b0) < (opt.abTol ?? 0.035) && lab[p * 3] > L0 - (opt.lDown ?? 0.4) && lab[p * 3] < L0 + (opt.lUp ?? 0.25)); };
      const grown = new Uint8Array(N); const st = opt.seeds.map(([sx, sy]) => sy * W + sx);
      while (st.length) { const p = st.pop(); if (p < 0 || p >= N || grown[p] || !ok(p)) continue; grown[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
      for (let p = 0; p < N; p += 1) M[p] = grown[p];
    }
    // 1. Seed: confident match, islands dropped.
    // A garment region from the intake (the pixels the garment edit changed
    // from the original outfit) replaces the colour seed where colour cannot
    // tell the garment from its neighbours (a cream cardigan next to a white
    // undershirt, beige trousers and skin).
    // The region joins the colour seed (sleeves the edit did not change), and
    // is then held to the garment's own lightness range.
    let R = new Uint8Array(N); for (let p = 0; p < N; p += 1) R[p] = ((region && region[p * 4 + 3] > 127) || M[p] > (opt.seed ?? 0.5)) && !blocked(p) && !(opt.exclude || []).some((r) => (p % W) >= (r.x0 ?? 0) && (p % W) <= (r.x1 ?? W) && Math.floor(p / W) >= (r.y0 ?? 0) && Math.floor(p / W) <= (r.y1 ?? H)) ? 1 : 0;
    if (region) { let rl = 0; let rn = 0; for (let p = 0; p < N; p += 1) if (R[p] && M[p] > 0.5) { rl += lab[p * 3]; rn += 1; } rl /= Math.max(1, rn);
      for (let p = 0; p < N; p += 1) if (R[p] && (lab[p * 3] > rl + opt.holeLighter || lab[p * 3] < rl - opt.holeDarker)) R[p] = 0;
      for (let p = 0; p < N; p += 1) if (R[p]) M[p] = Math.max(M[p], 0.6); }
    const seen = new Uint8Array(N);
    for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !R[s0]) continue; const st = [s0]; const comp = []; seen[s0] = 1;
      while (st.length) { const p = st.pop(); comp.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && R[q]) { seen[q] = 1; st.push(q); } }
      if (comp.length < opt.minIsland) for (const p of comp) R[p] = 0; }
    let meanL = 0; let n0 = 0; for (let p = 0; p < N; p += 1) if (R[p]) { meanL += lab[p * 3]; n0 += 1; } meanL /= Math.max(1, n0);
    // 2. Close, then fill enclosed pixels of the garment's own lightness range.
    const morph = (src, grow) => { const o = new Uint8Array(N);
      for (let p = 0; p < N; p += 1) { const x = p % W; let any = false; let all = true;
        for (const q of [p, p - 1, p + 1, p - W, p + W]) { const v = q >= 0 && q < N && Math.abs((q % W) - x) <= 1 ? src[q] : 0; if (v) any = true; else all = false; }
        o[p] = grow ? (any ? 1 : 0) : (all ? 1 : 0); } return o; };
    let Cl = R; for (let i = 0; i < opt.close; i += 1) Cl = morph(Cl, true); for (let i = 0; i < opt.close; i += 1) Cl = morph(Cl, false);
    const outside = new Uint8Array(N); const st = [];
    for (let x = 0; x < W; x += 1) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) st.push(y * W, y * W + W - 1);
    while (st.length) { const p = st.pop(); if (p < 0 || p >= N || outside[p] || Cl[p]) continue; outside[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
    const own = (p) => lab[p * 3] < meanL + opt.holeLighter && lab[p * 3] > meanL - opt.holeDarker;
    if (opt.fillHoles !== false) for (let p = 0; p < N; p += 1) if (!R[p] && !blocked(p) && (Cl[p] || !outside[p]) && own(p)) R[p] = 1;
    // Anti-aliased outline, rim light and seams next to the garment (the halo
    // of the old colour): any lightness, but the garment's own hue family (or
    // nearly neutral), so trim, cords and skin beside it are never taken.
    let ha = 0; let hb = 0; for (let p = 0; p < N; p += 1) if (R[p]) { ha += lab[p * 3 + 1]; hb += lab[p * 3 + 2]; }
    const seedHue = Math.atan2(hb, ha);
    const hueOf = (p) => { const C = Math.hypot(lab[p * 3 + 1], lab[p * 3 + 2]); if (C < 0.025) return own(p); let dh = Math.abs(Math.atan2(lab[p * 3 + 2], lab[p * 3 + 1]) - seedHue) * 180 / Math.PI; if (dh > 180) dh = 360 - dh; return dh < opt.edgeHue; };
    for (let i = 0; i < opt.edge; i += 1) { const prev = R.slice(); for (let p = W; p < N - W; p += 1) if (!prev[p] && !blocked(p) && hueOf(p) && (prev[p - 1] || prev[p + 1] || prev[p - W] || prev[p + W])) R[p] = 1; }
    // Soft weight: the match where it is partial, the region elsewhere, 1 px feather.
    const Wt = new Float32Array(N);
    for (let p = W; p < N - W; p += 1) { if (!R[p]) continue; const nb = (R[p - 1] + R[p + 1] + R[p - W] + R[p + W]) / 4; Wt[p] = 0.5 + 0.5 * nb; }
    // 3. OKLab transform relative to the garment mean (confident pixels).
    let sL = 0; let sa = 0; let sb = 0; let sC = 0; let n = 0;
    for (let p = 0; p < N; p += 1) if (R[p] && M[p] > 0.5) { sL += lab[p * 3]; sa += lab[p * 3 + 1]; sb += lab[p * 3 + 2]; sC += Math.hypot(lab[p * 3 + 1], lab[p * 3 + 2]); n += 1; }
    const mL = sL / Math.max(1, n); const mC = Math.max(0.01, sC / Math.max(1, n)); const mH = Math.atan2(sb, sa);
    const tn = parseInt(target.slice(1), 16); const [tL, ta, tb] = toLab(tn >> 16, (tn >> 8) & 255, tn & 255); const tC = Math.hypot(ta, tb); const tH = Math.atan2(tb, ta);
    const up = Math.min(contrast, (1 - tL) / Math.max(0.05, 1 - mL)); const down = Math.min(contrast, tL / Math.max(0.05, mL));
    let changed = 0;
    for (let p = 0; p < N; p += 1) {
      const w = Wt[p]; if (w <= 0) continue; changed += 1;
      const dl = lab[p * 3] - mL; const Lp = Math.max(0, Math.min(1, tL + dl * (dl > 0 ? up : down)));
      const C = Math.hypot(lab[p * 3 + 1], lab[p * 3 + 2]); const h = Math.atan2(lab[p * 3 + 2], lab[p * 3 + 1]);
      let dh = h - mH; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      let Cp = tC * Math.min(2, (C / mC) ** opt.chromaPow); const hp = tH + (C > 0.02 ? dh * opt.hueKeep : 0);
      let rgbv;
      for (let k = 0; k < 12; k += 1) { rgbv = fromLab(Lp, Cp * Math.cos(hp), Cp * Math.sin(hp)); if (rgbv.every((v) => v >= -0.001 && v <= 1.001)) break; Cp *= 0.85; }
      for (let ch = 0; ch < 3; ch += 1) d[p * 4 + ch] = d[p * 4 + ch] * (1 - w) + Math.max(0, Math.min(255, gam(Math.max(0, Math.min(1, rgbv[ch]))))) * w;
    }
    // `only`: a garment-only overlay (transparent elsewhere), drawn over the
    // untouched illustration.
    if (opt.only) for (let p = 0; p < N; p += 1) if (Wt[p] <= 0) d[p * 4 + 3] = 0; else d[p * 4 + 3] = Math.round(d[p * 4 + 3] * Math.min(1, Wt[p] * 1.6));
    g.putImageData(im, 0, 0);
    return { png: out(c), coverage: changed / N, meanL: mL, meanC: mC };
  }
  async function recolorLayer(src, { match, target, contrast = 1, material = null }) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data;
    const hsl = (r, gg, b) => { r /= 255; gg /= 255; b /= 255; const mx = Math.max(r, gg, b); const mn = Math.min(r, gg, b); const l = (mx + mn) / 2; const dd = mx - mn;
      if (!dd) return [0, 0, l]; const sat = dd / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((gg - b) / dd) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4; return [(h * 60 + 360) % 360, sat, l]; };
    const rgb = (h, sat, l) => { const k = (n) => (n + h / 30) % 12; const a = sat * Math.min(l, 1 - l); const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return [f(0) * 255, f(8) * 255, f(4) * 255]; };
    const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const hueDist = (a, b) => { const x = Math.abs(a - b) % 360; return x > 180 ? 360 - x : x; };
    const n = parseInt(target.slice(1), 16); const [th, ts, tl] = hsl(n >> 16, (n >> 8) & 255, n & 255);
    const M = new Float32Array(W * H); const L = new Float32Array(W * H); const S = new Float32Array(W * H);
    // Warm/cool signal (blue minus red) averaged over 9×9 opaque pixels, so a
    // textured fabric is judged by its overall cast, not pixel noise.
    // Protected objects (a backpack beside a dark garment): flood-filled from
    // seed points through dark pixels, grown and feathered, never recoloured.
    let keep = null;
    if (match.protectSeeds) {
      keep = new Float32Array(W * H); const st = match.protectSeeds.map(([x, y]) => y * W + x);
      const lumAt = (p) => 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
      while (st.length) { const p = st.pop(); if (p < 0 || p >= W * H || keep[p] || d[p * 4 + 3] < 8 || lumAt(p) > (match.protectLumMax ?? 70)) continue;
        if (match.protectWithin && !match.protectWithin.some((r) => (p % W) >= (r.x0 ?? 0) && (p % W) <= (r.x1 ?? W) && Math.floor(p / W) >= (r.y0 ?? 0) && Math.floor(p / W) <= (r.y1 ?? H))) continue; keep[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
      for (let pass = 0; pass < 3; pass += 1) { const c = keep.slice(); for (let p = W; p < W * H - W; p += 1) keep[p] = Math.max(c[p], (c[p - 1] + c[p + 1] + c[p - W] + c[p + W]) / 4 > 0.24 ? Math.max(c[p - 1], c[p + 1], c[p - W], c[p + W]) * 0.8 : 0); }
    }
    // Skin guard for a garment whose knit shadows are skin-coloured (cream
    // cardigan): skin is flood-filled from seeds on the hands and neck through
    // skin-like pixels within `skinReach` px, then feathered; never recoloured.
    // A prepared protection mask (alpha): pixels never recoloured (eyebrows
    // that sit in the hair slot).
    const protect = match.protectMask ? (await pixels(match.protectMask)).im.data : null;
    let skinKeep = null;
    if (match.skinSeeds) {
      skinKeep = new Float32Array(W * H);
      const skinLike = (p) => { const [h, sat, l] = hsl(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); return d[p * 4 + 3] > 8 && h > 6 && h < 34 && sat > (match.skinSat ?? 0.28) && l > 0.22 && l < 0.78; };
      for (const [sx, sy] of match.skinSeeds) { const st = [sy * W + sx];
        while (st.length) { const p = st.pop(); if (p < 0 || p >= W * H || skinKeep[p] || !skinLike(p)) continue; const x = p % W; const y = (p / W) | 0; if (Math.hypot(x - sx, y - sy) > (match.skinReach ?? 50)) continue;
          skinKeep[p] = 1; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); } }
      for (let pass = 0; pass < 2; pass += 1) { const c0 = skinKeep.slice(); for (let p = W; p < W * H - W; p += 1) skinKeep[p] = Math.max(c0[p], (c0[p - 1] + c0[p + 1] + c0[p - W] + c0[p + W]) / 4); }
    }
    let cool = null;
    if (match.coolMin !== undefined) {
      const raw = new Float32Array(W * H); const has = new Float32Array(W * H);
      for (let p = 0; p < W * H; p += 1) if (d[p * 4 + 3] > 8) { raw[p] = d[p * 4 + 2] - d[p * 4]; has[p] = 1; }
      const box = (src) => { const r = 4; const a = new Float32Array(W * H); const b = new Float32Array(W * H);
        for (let y = 0; y < H; y += 1) { let acc = 0; for (let x = -r; x < W; x += 1) { if (x + r < W) acc += src[y * W + x + r]; if (x - r - 1 >= 0) acc -= src[y * W + x - r - 1]; if (x >= 0) a[y * W + x] = acc; } }
        for (let x = 0; x < W; x += 1) { let acc = 0; for (let y = -r; y < H; y += 1) { if (y + r < H) acc += a[(y + r) * W + x]; if (y - r - 1 >= 0) acc -= a[(y - r - 1) * W + x]; if (y >= 0) b[y * W + x] = acc; } } return b; };
      const sum = box(raw); const cnt = box(has); cool = new Float32Array(W * H);
      for (let p = 0; p < W * H; p += 1) cool[p] = cnt[p] ? sum[p] / cnt[p] : 0;
    }
    let w = 0; let sl = 0; let ss = 0;
    for (let p = 0; p < W * H; p += 1) {
      if (d[p * 4 + 3] < 8) continue;
      const [h, sat, l] = hsl(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); L[p] = l; S[p] = sat;
      const chroma = Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) - Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
      let m;
      if (match.dark) m = (1 - smooth(match.lMax - 0.06, match.lMax + 0.04, l)) * (1 - smooth(match.chromaMax - 12, match.chromaMax + 10, chroma)) * (match.lMin ? smooth(match.lMin - 0.04, match.lMin + 0.04, l) : 1) * (cool ? smooth(match.coolMin - 2, match.coolMin + 1, cool[p]) : 1) * (keep ? 1 - keep[p] : 1);
      else m = (1 - smooth(match.width, match.width + (match.soft ?? 8), hueDist(h, match.hue))) * smooth(match.satMin - 0.05, match.satMin + 0.05, sat) * smooth((match.lMin ?? 0.04) - 0.03, (match.lMin ?? 0.04) + 0.03, l) * (1 - smooth((match.lMax ?? 0.97) - 0.03, (match.lMax ?? 0.97) + 0.03, l));
      if (skinKeep) m *= 1 - skinKeep[p];
      if (match.excludeRects && match.excludeRects.some((r) => (p % W) >= (r.x0 ?? 0) && (p % W) <= (r.x1 ?? W) && Math.floor(p / W) >= (r.y0 ?? 0) && Math.floor(p / W) <= (r.y1 ?? H) && (r.lMax === undefined || l < r.lMax))) m = 0;
      M[p] = m; w += m; sl += m * l; ss += m * sat;
    }
    // Outer silhouette band (`edgeBand` px next to the transparency that
    // reaches the image border, never the hole under the face): the original's
    // light background-removal halo and dark outline become the new colour,
    // instead of a speckled fringe around light hair (owner review, 4×).
    let edge = null;
    if (match.edgeBand) {
      const outside = new Uint8Array(W * H); const st = [];
      for (let x = 0; x < W; x += 1) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) st.push(y * W, y * W + W - 1);
      while (st.length) { const p = st.pop(); if (p < 0 || p >= W * H || outside[p] || d[p * 4 + 3] >= 128) continue; outside[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
      const band = outside.slice();
      for (let i = 0; i < match.edgeBand; i += 1) { const c0 = band.slice(); for (let p = W; p < W * H - W; p += 1) if (!c0[p] && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) band[p] = 1; }
      edge = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p += 1) if (band[p] && !outside[p] && d[p * 4 + 3] > 8 && Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) - Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) < 40) { M[p] = Math.max(M[p], 1); edge[p] = 1; }
    }
    if (protect) for (let p = 0; p < W * H; p += 1) M[p] *= 1 - protect[p * 4 + 3] / 255;
    if (material) { const region = material.region ? (await pixels(material.region)).im.data : null; return materialRecolor({ c, g, W, H, im, d, M, keep, S, L, hsl, target, contrast, material, region }); }
    const meanL = sl / Math.max(1e-6, w); const meanS = ss / Math.max(1e-6, w);
    for (let p = 0; p < W * H; p += 1) {
      const m = M[p]; if (m <= 0.01) continue;
      const sat = Math.max(0, Math.min(1, ts * Math.pow(Math.max(1e-4, S[p]) / Math.max(1e-4, meanS), 0.5)));
      // Light targets: the darkest drawn strokes (hairline, partings) become a
      // deep shade of the new colour, not near-black lines.
      // In the silhouette band the halo/outline alternation is flattened.
      const l = Math.max(match.floor ? tl * match.floor : 0, Math.min(1, tl + (L[p] - meanL) * contrast * (edge && edge[p] ? 0.25 : 1)));
      const [r, gg, b] = rgb(th, sat, l);
      d[p * 4] = d[p * 4] * (1 - m) + r * m; d[p * 4 + 1] = d[p * 4 + 1] * (1 - m) + gg * m; d[p * 4 + 2] = d[p * 4 + 2] * (1 - m) + b * m;
    }
    g.putImageData(im, 0, 0);
    return { png: out(c), coverage: w / (W * H), meanL, meanS };
  }
  // Re-encode (optionally resized/cropped to cover) as WebP or JPEG.
  async function encode(src, { type = "image/webp", quality = 0.9, width, height, cover = false }) {
    const img = await load(src); const W = width || img.width; const H = height || img.height; const [c, g] = canvas(W, H);
    g.imageSmoothingQuality = "high";
    if (cover) { const k = Math.max(W / img.width, H / img.height); const w = img.width * k; const h = img.height * k; g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
    else g.drawImage(img, 0, 0, W, H);
    return out(c, type, quality);
  }

  // Accessory layer: the pixels of a registered edit that differ from its
  // reference (a hat, glasses, a medal), inside a region mask. The edit is
  // first colour-matched to the reference on unchanged pixels, so a re-render's
  // lighting shift is not mistaken for the accessory. Small islands (noise from
  // redrawn curls or skin) are dropped; the edge is feathered by the delta.
  async function deltaLayer(refSrc, registeredSrc, maskSrc, { threshold = 48, soft = 14, minIsland = 40, grow = 1, keepAlpha = true, box, fillHoles = false, require, include, open = 0 } = {}) {
    const o = await pixels(refSrc); const r = await pixels(registeredSrc); const m = maskSrc ? await pixels(maskSrc) : null;
    const W = o.W; const H = o.H; const od = o.im.data; const rd = r.im.data;
    const inMask = (p) => (!m || m.im.data[p * 4] > 127) && (!box || ((p % W) >= box.x0 * W && (p % W) <= box.x1 * W && Math.floor(p / W) >= box.y0 * H && Math.floor(p / W) <= box.y1 * H));
    const fit = [0, 1, 2].map((k) => {
      let n = 0; let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
      for (let p = 0; p < W * H; p += 1) if (inMask(p) && od[p * 4 + 3] > 230 && rd[p * 4 + 3] > 230) { const x = rd[p * 4 + k]; const y = od[p * 4 + k]; if (Math.abs(x - y) > 40) continue; n += 1; sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const gain = n ? Math.max(0.85, Math.min(1.18, (n * sxy - sx * sy) / Math.max(1, n * sxx - sx * sx))) : 1;
      return { gain, offset: n ? (sy - gain * sx) / n : 0 };
    });
    const adj = (p, k) => Math.max(0, Math.min(255, rd[p * 4 + k] * fit[k].gain + fit[k].offset));
    let a = new Float32Array(W * H);
    for (let p = 0; p < W * H; p += 1) {
      if (!inMask(p) || rd[p * 4 + 3] < 24) continue;
      const delta = Math.hypot(...[0, 1, 2].map((k) => od[p * 4 + k] - adj(p, k))) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9;
      const t = Math.max(0, Math.min(1, (delta - (threshold - soft)) / (2 * soft)));
      a[p] = t * t * (3 - 2 * t);
      // Material rules: `require` keeps only accessory-like pixels (dark, low
      // chroma ear cups), `include` adds pixels of the accessory's own colour
      // even where the reference is similar (a navy cap over dark hair).
      const R = rd[p * 4]; const G = rd[p * 4 + 1]; const Bc = rd[p * 4 + 2];
      const lum = 0.3 * R + 0.59 * G + 0.11 * Bc; const chroma = Math.max(R, G, Bc) - Math.min(R, G, Bc);
      if (require && !(lum <= (require.lumMax ?? 255) && lum >= (require.lumMin ?? 0) && chroma >= (require.chromaMin ?? 0) && chroma <= (require.chromaMax ?? 255) && Math.min(G, Bc) - R <= (require.coolMax ?? 255) && Bc - G >= (require.blueOverGreen ?? -255) && R - Bc >= (require.redOverBlue ?? -255) && G >= (require.greenRatio ?? 0) * R)) a[p] = 0;
      if (include && Bc - R >= (include.blueOverRed ?? 1e9) && lum <= (include.lumMax ?? 255)) a[p] = 1;
    }
    // Drop islands smaller than minIsland pixels (4-connected, alpha > 0.5).
    const seen = new Uint8Array(W * H); const stack = [];
    for (let s = 0; s < W * H; s += 1) {
      if (seen[s] || a[s] <= 0.5) continue;
      const comp = []; stack.push(s); seen[s] = 1;
      while (stack.length) { const p = stack.pop(); comp.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && a[q] > 0.5) { seen[q] = 1; stack.push(q); } }
      if (comp.length < minIsland) for (const p of comp) a[p] = 0;
    }
    // Opening (accessories): re-render noise is thin outlines, an object is a
    // body. Erode `open` px, dilate back, and keep only what stays connected.
    if (open) {
      let b = new Uint8Array(W * H); for (let p = 0; p < W * H; p += 1) b[p] = a[p] > 0.5 ? 1 : 0;
      for (let i = 0; i < open; i += 1) { const c = b.slice(); for (let p = W; p < W * H - W; p += 1) b[p] = c[p] && c[p - 1] && c[p + 1] && c[p - W] && c[p + W] ? 1 : 0; }
      for (let i = 0; i < open + 1; i += 1) { const c = b.slice(); for (let p = W; p < W * H - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) b[p] = 1; }
      for (let p = 0; p < W * H; p += 1) if (!b[p]) a[p] = 0;
      // Small bodies that remain are noise too.
      const seen2 = new Uint8Array(W * H); const st2 = [];
      for (let s0 = 0; s0 < W * H; s0 += 1) { if (seen2[s0] || a[s0] <= 0.5) continue; const comp = []; st2.push(s0); seen2[s0] = 1;
        while (st2.length) { const p = st2.pop(); comp.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && !seen2[q] && a[q] > 0.5) { seen2[q] = 1; st2.push(q); } }
        if (comp.length < minIsland) for (const p of comp) a[p] = 0; }
    }
    // Close pinholes inside the accessory (grow then keep original soft edge).
    for (let pass = 0; pass < grow; pass += 1) { const c = a.slice(); for (let p = W; p < W * H - W; p += 1) { const nb = [c[p - 1], c[p + 1], c[p - W], c[p + W]]; if (nb.filter((v) => v > 0.6).length >= 3) a[p] = Math.max(c[p], Math.min(...nb.filter((v) => v > 0.6))); } }
    // Solid accessories (hats, ear cups): anything the accessory encloses
    // belongs to it, even where its colour happens to match the reference
    // (a navy cap over dark hair). Flood from the box border through
    // low-alpha pixels; whatever is not reached is filled.
    if (fillHoles) {
      const bx0 = Math.floor((box?.x0 ?? 0) * W); const bx1 = Math.min(W - 1, Math.ceil((box?.x1 ?? 1) * W)); const by0 = Math.floor((box?.y0 ?? 0) * H); const by1 = Math.min(H - 1, Math.ceil((box?.y1 ?? 1) * H));
      const out2 = new Uint8Array(W * H); const st = [];
      for (let x = bx0; x <= bx1; x += 1) for (const y of [by0, by1]) st.push(y * W + x);
      for (let y = by0; y <= by1; y += 1) for (const x of [bx0, bx1]) st.push(y * W + x);
      while (st.length) { const p = st.pop(); if (out2[p] || a[p] > 0.5) continue; const x = p % W; const y = Math.floor(p / W); if (x < bx0 || x > bx1 || y < by0 || y > by1) continue; out2[p] = 1; st.push(p - 1, p + 1, p - W, p + W); }
      for (let y = by0; y <= by1; y += 1) for (let x = bx0; x <= bx1; x += 1) { const p = y * W + x; if (!out2[p] && a[p] <= 0.5 && rd[p * 4 + 3] > 24 && rd[p * 4] - rd[p * 4 + 2] < 50) a[p] = 1; }
    }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
    for (let p = 0; p < W * H; p += 1) {
      if (a[p] <= 0.02) continue; n += 1;
      im.data.set([adj(p, 0), adj(p, 1), adj(p, 2)], p * 4);
      im.data[p * 4 + 3] = Math.round(a[p] * (keepAlpha ? rd[p * 4 + 3] : 255));
    }
    g.putImageData(im, 0, 0);
    return { png: out(c), pixels: n, colourFit: fit.map((f) => [+f.gain.toFixed(3), +f.offset.toFixed(1)]) };
  }
  // Long hair that falls in front of the outfit: below the chin, pixels of the
  // registered hair variant that changed from the original and look like hair
  // (dark, low chroma), or that extend past the original silhouette.
  async function frontHair(originalSrc, registeredSrc, { y0, y1, x0 = 0, x1 = 1, lumMax = 120, chromaMax = 70, threshold = 40, minIsland = 60 }) {
    const o = await pixels(originalSrc); const r = await pixels(registeredSrc); const W = o.W; const H = o.H; const od = o.im.data; const rd = r.im.data;
    const a = new Float32Array(W * H);
    for (let y = Math.floor(y0 * H); y < Math.min(H, Math.ceil(y1 * H)); y += 1) for (let x = Math.floor(x0 * W); x < Math.ceil(x1 * W); x += 1) {
      const p = y * W + x; const i = p * 4; if (rd[i + 3] < 24) continue;
      const lum = 0.3 * rd[i] + 0.59 * rd[i + 1] + 0.11 * rd[i + 2]; const chroma = Math.max(rd[i], rd[i + 1], rd[i + 2]) - Math.min(rd[i], rd[i + 1], rd[i + 2]);
      const delta = Math.hypot(od[i] - rd[i], od[i + 1] - rd[i + 1], od[i + 2] - rd[i + 2]) * (od[i + 3] / 255) + (255 - od[i + 3]);
      if (delta > threshold && lum < lumMax && chroma < chromaMax) a[p] = 1;
    }
    // Fade in over the first rows so the join with the hair slot is invisible.
    const seen = new Uint8Array(W * H); const stack = [];
    for (let s = 0; s < W * H; s += 1) {
      if (seen[s] || !a[s]) continue; const comp = []; stack.push(s); seen[s] = 1;
      while (stack.length) { const p = stack.pop(); comp.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && a[q]) { seen[q] = 1; stack.push(q); } }
      if (comp.length < minIsland) for (const p of comp) a[p] = 0;
    }
    const soft = a.slice(); for (let p = W; p < W * H - W; p += 1) if (a[p]) soft[p] = (a[p] * 4 + a[p - 1] + a[p + 1] + a[p - W] + a[p + W]) / 8;
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) if (soft[p] > 0.02) { im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(soft[p] * rd[p * 4 + 3])], p * 4); }
    g.putImageData(im, 0, 0); return out(c);
  }

  // Similarity transform of a layer (offline fitting of a shared accessory to
  // another character): x' = a·x − b·y + e, y' = b·x + a·y + f.
  async function affine(src, { a, b, e, f }, W = 418, H = 418) {
    const img = await load(src); const [c, g] = canvas(W, H); g.imageSmoothingQuality = "high";
    g.setTransform(a, b, -b, a, e, f); g.drawImage(img, 0, 0); return out(c);
  }
  // Frames only: keeps dark, low-chroma pixels of a glasses layer, minus discs
  // around the reference irises (pupils), minus islands; for transfer to a face
  // that is not the one the glasses were drawn on.
  async function framesOnly(src, { eyes = [], radius = 9, lumMax = 95, chromaMax = 45, minIsland = 30 } = {}) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data; const keep = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p += 1) {
      if (d[p * 4 + 3] < 40) continue; const x = p % W; const y = (p / W) | 0;
      if (eyes.some(([ex, ey]) => Math.hypot(x - ex, y - ey) < radius)) continue;
      const lum = 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2]; const ch = Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]) - Math.min(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
      if (lum <= lumMax && ch <= chromaMax) keep[p] = 1;
    }
    const seen = new Uint8Array(W * H);
    for (let s = 0; s < W * H; s += 1) { if (!keep[s] || seen[s]) continue; const st = [s]; const comp = []; seen[s] = 1;
      while (st.length) { const q = st.pop(); comp.push(q); for (const r of [q - 1, q + 1, q - W, q + W, q - W - 1, q - W + 1, q + W - 1, q + W + 1]) if (r >= 0 && r < W * H && keep[r] && !seen[r]) { seen[r] = 1; st.push(r); } }
      if (comp.length < minIsland) for (const q of comp) keep[q] = 0; }
    for (let p = 0; p < W * H; p += 1) if (!keep[p]) d[p * 4 + 3] = 0;
    g.putImageData(im, 0, 0); return out(c);
  }
  // First opaque row in a 30 px column band (the top of the head or hair).
  async function headTop(src, cx) {
    const { W, H, im } = await pixels(src); const d = im.data;
    for (let y = 0; y < H; y += 1) for (let x = Math.max(0, cx - 15); x <= Math.min(W - 1, cx + 15); x += 1) if (d[(y * W + x) * 4 + 3] > 128) return y;
    return 0;
  }
  // Keeps only the largest connected opaque component of a layer (a hat
  // without stray specks).
  async function largestComponent(src) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data; const seen = new Uint8Array(W * H); let best = [];
    for (let s0 = 0; s0 < W * H; s0 += 1) { if (seen[s0] || d[s0 * 4 + 3] < 60) continue; const st = [s0]; const comp = []; seen[s0] = 1;
      while (st.length) { const q = st.pop(); comp.push(q); for (const r of [q - 1, q + 1, q - W, q + W]) if (r >= 0 && r < W * H && !seen[r] && d[r * 4 + 3] >= 60) { seen[r] = 1; st.push(r); } }
      if (comp.length > best.length) best = comp; }
    const keep = new Uint8Array(W * H); for (const q of best) keep[q] = 1;
    // Keep the soft edge next to the component.
    for (let p = 0; p < W * H; p += 1) if (!keep[p] && !(keep[p - 1] || keep[p + 1] || keep[p - W] || keep[p + W])) d[p * 4 + 3] = 0;
    g.putImageData(im, 0, 0); return out(c);
  }
  // Drops disconnected fragments: components (gaps of `bridge` px joined) smaller
  // than `frac` of the largest, or under `minPx`, lose their alpha. Extraction
  // specks and stray strands, never a second real part such as a bun.
  async function despeckle(src, { bridge = 2, frac = 0.03, minPx = 150 } = {}) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data; const N = W * H;
    const on = new Uint8Array(N); for (let p = 0; p < N; p += 1) on[p] = d[p * 4 + 3] > 40 ? 1 : 0;
    const m = on.slice();
    for (let i = 0; i < bridge; i += 1) { const k = m.slice(); for (let p = W; p < N - W; p += 1) if (!k[p] && (k[p - 1] || k[p + 1] || k[p - W] || k[p + W])) m[p] = 1; }
    const lab = new Int32Array(N); const sizes = [0]; let n = 0;
    for (let s0 = 0; s0 < N; s0 += 1) { if (!m[s0] || lab[s0]) continue; n += 1; let cnt = 0; const st = [s0]; lab[s0] = n;
      while (st.length) { const q = st.pop(); cnt += 1; for (const r of [q - 1, q + 1, q - W, q + W]) if (r >= 0 && r < N && m[r] && !lab[r]) { lab[r] = n; st.push(r); } }
      sizes.push(cnt); }
    const big = Math.max(...sizes); let removed = 0;
    for (let p = 0; p < N; p += 1) if (lab[p] && sizes[lab[p]] < Math.max(big * frac, minPx) && d[p * 4 + 3]) { d[p * 4 + 3] = 0; removed += 1; }
    g.putImageData(im, 0, 0); return { url: out(c), removed };
  }
  // Keeps only pixels matching one of the material rules (navy cloth, gold
  // embroidery); drops attached hair strands of another colour.
  async function materialFilter(src, rules) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data;
    for (let p = 0; p < W * H; p += 1) {
      const R = d[p * 4]; const G = d[p * 4 + 1]; const Bc = d[p * 4 + 2]; const lum = 0.3 * R + 0.59 * G + 0.11 * Bc;
      const ok = rules.some((r) => Bc - R >= (r.blueOverRed ?? -255) && R - Bc >= (r.redOverBlue ?? -255) && lum <= (r.lumMax ?? 255) && lum >= (r.lumMin ?? 0));
      if (!ok) d[p * 4 + 3] = 0;
    }
    g.putImageData(im, 0, 0); return out(c);
  }
  // A hat as one solid object. The colour-rule delta of a hat edit finds the
  // hat but leaves holes wherever the knit or cloth resembles the hair under
  // it, so hair showed through the hat. Here the delta's silhouette is closed
  // (dilate then erode), every enclosed hole is filled and only the largest
  // component is kept; the hat is then the registered edit's own pixels inside
  // that silhouette (all of them, ribbing and shadows included), with a 1 px
  // anti-aliased outline. Also returns the hair cut: where a hat is worn, the
  // chosen hairstyle is removed inside the hat and above it (hair cannot rise
  // through a hat), and beside the crown down to the middle of the hat's side
  // (white = keep, black = remove, feathered 2 px).
  async function hatSolid(deltaSrc, registeredSrc, { close = 4, sideFrom = 0.5, underReach = 6 } = {}) {
    const dl = await pixels(deltaSrc); const r = await pixels(registeredSrc); const W = dl.W; const H = dl.H; const rd = r.im.data;
    let m = new Uint8Array(W * H); for (let p = 0; p < W * H; p += 1) m[p] = dl.im.data[p * 4 + 3] > 110 ? 1 : 0;
    const morph = (src, grow) => { const o = new Uint8Array(W * H);
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { let v = grow ? 0 : 1;
        for (let dy = -1; dy <= 1 && v === (grow ? 0 : 1); dy += 1) for (let dx = -1; dx <= 1; dx += 1) { const xx = x + dx; const yy = y + dy; const s = xx < 0 || yy < 0 || xx >= W || yy >= H ? 0 : src[yy * W + xx]; if (grow ? s : !s) { v = grow ? 1 : 0; break; } }
        o[y * W + x] = v; } return o; };
    for (let i = 0; i < close; i += 1) m = morph(m, true);
    for (let i = 0; i < close; i += 1) m = morph(m, false);
    // Fill holes: flood the outside from the border.
    const outside = new Uint8Array(W * H); const st = [];
    for (let x = 0; x < W; x += 1) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) st.push(y * W, y * W + W - 1);
    while (st.length) { const p = st.pop(); if (outside[p] || m[p]) continue; outside[p] = 1; const x = p % W;
      if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); if (p >= W) st.push(p - W); if (p < W * H - W) st.push(p + W); }
    for (let p = 0; p < W * H; p += 1) if (!outside[p]) m[p] = 1;
    // Largest component only.
    const seen = new Uint8Array(W * H); let best = [];
    for (let s0 = 0; s0 < W * H; s0 += 1) { if (seen[s0] || !m[s0]) continue; const q = [s0]; const comp = []; seen[s0] = 1;
      while (q.length) { const p = q.pop(); comp.push(p); for (const n of [p - 1, p + 1, p - W, p + W]) if (n >= 0 && n < W * H && !seen[n] && m[n]) { seen[n] = 1; q.push(n); } }
      if (comp.length > best.length) best = comp; }
    m = new Uint8Array(W * H); for (const p of best) m[p] = 1;
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) {
      if (!m[p] || rd[p * 4 + 3] < 24) continue;
      const x = p % W; const edge = (x > 0 && !m[p - 1]) || (x < W - 1 && !m[p + 1]) || !m[p - W] || !m[p + W];
      im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round((edge ? 0.55 : 1) * rd[p * 4 + 3])], p * 4);
    }
    g.putImageData(im, 0, 0);
    // Hair cut.
    const top = new Int32Array(W).fill(-1); const bottom = new Int32Array(W).fill(-1);
    for (let x = 0; x < W; x += 1) for (let y = 0; y < H; y += 1) if (m[y * W + x]) { if (top[x] < 0) top[x] = y; bottom[x] = y; }
    let xmin = W; let xmax = -1; for (let x = 0; x < W; x += 1) if (top[x] >= 0) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); }
    const cut = new Float32Array(W * H);
    for (let x = 0; x < W; x += 1) {
      let limit;
      if (top[x] >= 0) limit = bottom[x];
      else { const e = x < xmin ? xmin : xmax; limit = Math.round(top[e] + (bottom[e] - top[e]) * sideFrom); }
      for (let y = 0; y <= limit; y += 1) cut[y * W + x] = 1;
    }
    const [c2, g2] = canvas(W, H); const im2 = g2.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) {
      const x = p % W; const y = (p / W) | 0; let s = 0; let n = 0;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const xx = Math.min(W - 1, Math.max(0, x + dx)); const yy = Math.min(H - 1, Math.max(0, y + dy)); s += cut[yy * W + xx]; n += 1; }
      const keep = Math.round(255 * (1 - s / n)); im2.data.set([keep, keep, keep, 255], p * 4);
    }
    g2.putImageData(im2, 0, 0);
    // The hat's own underlay (the hair it was drawn over) is kept only where
    // the hairstyle was cut, plus `underReach` px, so a slimmer style leaves no
    // gap under the hat while the drawn hair never shows beside the face.
    let reach = new Uint8Array(W * H); for (let p = 0; p < W * H; p += 1) reach[p] = cut[p] ? 1 : 0;
    for (let i = 0; i < underReach; i += 1) reach = morph(reach, true);
    const [c3, g3] = canvas(W, H); const im3 = g3.createImageData(W, H);
    for (let p = 0; p < W * H; p += 1) {
      const x = p % W; const y = (p / W) | 0; let s = 0; let n = 0;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const xx = Math.min(W - 1, Math.max(0, x + dx)); const yy = Math.min(H - 1, Math.max(0, y + dy)); s += reach[yy * W + xx]; n += 1; }
      const v = Math.round(255 * s / n); im3.data.set([v, v, v, 255], p * 4);
    }
    g3.putImageData(im3, 0, 0);
    return { png: out(c), cut: out(c2), under: out(c3), bounds: { xmin, xmax } };
  }
  // Multiplies a layer's alpha by a mask's luminance (white keeps): the same
  // operation the SVG luminance <mask> performs when the look is drawn.
  async function maskBy(src, maskSrc, invert = false) {
    const l = await pixels(src); const k = await pixels(maskSrc); const d = l.im.data;
    for (let p = 0; p < l.W * l.H; p += 1) d[p * 4 + 3] = Math.round(d[p * 4 + 3] * (invert ? 255 - k.im.data[p * 4] : k.im.data[p * 4]) / 255);
    l.g.putImageData(l.im, 0, 0); return out(l.c);
  }
  // Where two aligned layers differ (a garment edit against the original
  // outfit): alpha 255 where the colour distance exceeds `threshold` or only
  // one is opaque; islands below `minIsland` dropped.
  async function diffMask(aSrc, bSrc, { threshold = 36, minIsland = 150 } = {}) {
    const a = await pixels(aSrc); const b = await pixels(bSrc); const W = a.W; const H = a.H; const N = W * H; const ad = a.im.data; const bd = b.im.data;
    const m = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) { const oa = ad[p * 4 + 3] > 127; const ob = bd[p * 4 + 3] > 127; if (!ob) continue;
      if (!oa || Math.hypot(ad[p * 4] - bd[p * 4], ad[p * 4 + 1] - bd[p * 4 + 1], ad[p * 4 + 2] - bd[p * 4 + 2]) > threshold) m[p] = 1; }
    const seen = new Uint8Array(N);
    for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !m[s0]) continue; const st = [s0]; const comp = []; seen[s0] = 1;
      while (st.length) { const p = st.pop(); comp.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && m[q]) { seen[q] = 1; st.push(q); } }
      if (comp.length < minIsland) for (const p of comp) m[p] = 0; }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let p = 0; p < N; p += 1) if (m[p]) im.data.set([255, 255, 255, 255], p * 4);
    g.putImageData(im, 0, 0); return out(c);
  }
  // Eyebrow mask: dark pixels of the original inside the given boxes, grown
  // by `grow` px (alpha 255). Hair variants keep the face registered, so the
  // brows sit at the same place in every edit.
  // Eyebrow (and chin) protection mask: brow polygons, grown by `grow` px;
  // `rects` are added whole (the jaw line under the face core). Alpha 255 =
  // protected from hair recolouring.
  async function browMask(originalSrc, brows, { lumMax = 100, grow = 2, rects = [] } = {}) {
    const o = await pixels(originalSrc); const W = o.W; const H = o.H; const d = o.im.data; let m = new Uint8Array(W * H);
    // Each brow is a polygon measured on the original (the brows touch curls,
    // so no colour or flood rule can separate them); the whole polygon, so a brow
    // drawn 1-2 px off in an edit is still covered.
    const inside = (poly, x, y) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) { const [xi, yi] = poly[i]; const [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) k = !k; } return k; };
    for (const poly of brows) for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (inside(poly, x + 0.5, y + 0.5)) m[y * W + x] = 1;
    for (let i = 0; i < grow; i += 1) { const c0 = m.slice(); for (let p = W; p < W * H - W; p += 1) if (!c0[p] && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) m[p] = 1; }
    for (const r of rects) for (let y = r.y0; y <= r.y1; y += 1) for (let x = r.x0; x <= r.x1; x += 1) m[y * W + x] = 1;
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); for (let p = 0; p < W * H; p += 1) if (m[p]) im.data.set([255, 255, 255, 255], p * 4);
    g.putImageData(im, 0, 0); return out(c);
  }
  // Keeps only connected components of at least `minSize` px (alpha > 20,
  // 8-connected), with their soft edge: a laurel's two branches without the
  // hair wisps the delta picked up on the forehead.
  async function bigComponents(src, minSize = 300) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data; const N = W * H; const seen = new Uint8Array(N); const keep = new Uint8Array(N);
    for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || d[s0 * 4 + 3] <= 20) continue; const st = [s0]; const comp = []; seen[s0] = 1;
      while (st.length) { const q = st.pop(); comp.push(q); for (const r of [q - 1, q + 1, q - W, q + W, q - W - 1, q - W + 1, q + W - 1, q + W + 1]) if (r >= 0 && r < N && !seen[r] && d[r * 4 + 3] > 20) { seen[r] = 1; st.push(r); } }
      if (comp.length >= minSize) for (const q of comp) keep[q] = 1; }
    for (let p = 0; p < N; p += 1) if (!keep[p]) d[p * 4 + 3] = 0;
    g.putImageData(im, 0, 0); return out(c);
  }
  // Edit mask from shapes (white = may change): union of `add` minus `sub`;
  // rect {x0,y0,x1,y1} or ellipse {cx,cy,rx,ry}; limited to the figure plus
  // `pad` px around it when `figureSrc` is given.
  async function shapeMask(W, H, { add = [], sub = [], figureSrc = null, pad = 24 } = {}) {
    const inside = (z, x, y) => (z.rx ? ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1 : x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1);
    let fig = null;
    if (figureSrc) { const f = await pixels(figureSrc); fig = new Uint8Array(W * H); for (let p = 0; p < W * H; p += 1) fig[p] = f.im.data[p * 4 + 3] > 16 ? 1 : 0;
      for (let i = 0; i < pad; i += 1) { const c0 = fig.slice(); for (let p = W; p < W * H - W; p += 1) if (!c0[p] && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) fig[p] = 1; } }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const p = y * W + x;
      const on = add.some((z) => inside(z, x, y)) && !sub.some((z) => inside(z, x, y)) && (!fig || fig[p]);
      const v = on ? 255 : 0; im.data.set([v, v, v, 255], p * 4); }
    g.putImageData(im, 0, 0); return out(c);
  }
  // Splits a combined reward edit (cape + medal + pin) into three layers.
  // Changed pixels (vs the original, outside the head zone) are classified by
  // material: crimson or gold that forms a large component is the cape; the
  // largest non-cape component inside the medal box is the medal with its
  // ribbon; the largest small remaining component on the torso is the pin.
  async function rewardSplit(refSrc, regSrc, { head, face, medalBox, threshold = 34, strongDelta = 70, capeMin = 1500, pinMin = 25, pinMax = 900 }) {
    const o = await pixels(refSrc); const r = await pixels(regSrc); const W = o.W; const H = o.H; const N = W * H; const od = o.im.data; const rd = r.im.data;
    const inE = (z, x, y) => ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1;
    const ch = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) { const x = p % W; const y = (p / W) | 0; if (inE(head, x, y) || inE(face, x, y) || rd[p * 4 + 3] < 40) continue;
      const delta = Math.hypot(od[p * 4] - rd[p * 4], od[p * 4 + 1] - rd[p * 4 + 1], od[p * 4 + 2] - rd[p * 4 + 2]) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9;
      if (delta > threshold) ch[p] = 1; }
    const R = (p) => rd[p * 4]; const G = (p) => rd[p * 4 + 1]; const B = (p) => rd[p * 4 + 2];
    // Materials: deep crimson cloth and its gold trim (never skin, whose
    // red-green gap is smaller); the navy ribbon (blue over red and green,
    // dark: not denim or teal); silver and white (near neutral, light).
    const lumP = (p) => 0.3 * R(p) + 0.59 * G(p) + 0.11 * B(p);
    const gold = (p) => R(p) > 150 && G(p) > 105 && B(p) < 100 && R(p) - B(p) > 80;
    const capeish = (p) => (R(p) - G(p) > 80 && R(p) - B(p) > 65) || gold(p);
    const navy = (p) => B(p) - R(p) > 18 && B(p) - G(p) > 8 && lumP(p) < 85;
    const silver = (p) => Math.max(R(p), G(p), B(p)) - Math.min(R(p), G(p), B(p)) < 28 && lumP(p) > 95;
    const comps = (pred) => { const seen = new Uint8Array(N); const list = [];
      for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !pred(s0)) continue; const st = [s0]; const c = []; seen[s0] = 1;
        while (st.length) { const p = st.pop(); c.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && pred(q)) { seen[q] = 1; st.push(q); } }
        list.push(c); } return list.sort((a, b) => b.length - a.length); };
    // Strongly changed pixels only (new objects, not the re-render's noise),
    // closed by 2 px so each object is one component; each whole component is
    // then classified by its majority material.
    let strong = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) if (ch[p]) { const delta = Math.hypot(od[p * 4] - rd[p * 4], od[p * 4 + 1] - rd[p * 4 + 1], od[p * 4 + 2] - rd[p * 4 + 2]) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9; if (delta > strongDelta) strong[p] = 1; }
    const grow = (m, k) => { let o2 = m; for (let i = 0; i < k; i += 1) { const c0 = o2.slice(); for (let p = W; p < N - W; p += 1) if (!c0[p] && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) o2[p] = 1; } return o2; };
    const shrink = (m, k) => { let o2 = m; for (let i = 0; i < k; i += 1) { const c0 = o2.slice(); for (let p = W; p < N - W; p += 1) if (c0[p] && !(c0[p - 1] && c0[p + 1] && c0[p - W] && c0[p + W])) o2[p] = 0; } return o2; };
    strong = shrink(grow(strong, 2), 2);
    const inBox = (p) => { const x = p % W; const y = (p / W) | 0; return x >= medalBox.x0 && x <= medalBox.x1 && y >= medalBox.y0 && y <= medalBox.y1; };
    const all = comps((p) => strong[p]);
    const share = (c, pred) => c.filter(pred).length / c.length;
    const cape = new Uint8Array(N); const medal = new Uint8Array(N); const pin = new Uint8Array(N);
    for (const c of all) if (c.length >= capeMin && share(c, capeish) > 0.5) for (const p of c) cape[p] = 1;
    const mc = all.filter((c) => !c.some((p) => cape[p]) && c.some(inBox) && share(c, (p) => navy(p) || silver(p)) > 0.4).sort((x, y) => y.length - x.length)[0] || [];
    for (const p of mc) medal[p] = 1;
    const compact = (c) => { let x0 = W; let x1 = 0; let y0 = H; let y1 = 0; for (const p of c) { const x = p % W; const y = (p / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const w = x1 - x0 + 1; const h = y1 - y0 + 1; return (c.length / (w * h)) * Math.min(w, h) / Math.max(w, h); };
    const pc = all.filter((c) => c.length >= pinMin && c.length <= pinMax && !c.some((p) => cape[p] || medal[p]) && share(c, (p) => gold(p) || navy(p) || silver(p)) > 0.4).sort((x, y) => compact(y) - compact(x))[0] || [];
    for (const p of pc) pin[p] = 1;
    const fill = (m) => { const out2 = new Uint8Array(N); const st = []; for (let x = 0; x < W; x += 1) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) st.push(y * W, y * W + W - 1);
      while (st.length) { const p = st.pop(); if (p < 0 || p >= N || out2[p] || m[p]) continue; out2[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
      for (let p = 0; p < N; p += 1) if (!out2[p] && rd[p * 4 + 3] > 40) m[p] = 1; };
    fill(cape); fill(medal); fill(pin);
    const emit = (m) => { const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
      for (let p = 0; p < N; p += 1) { if (!m[p]) continue; n += 1; const x = p % W; const edge = (x > 0 && !m[p - 1]) || (x < W - 1 && !m[p + 1]) || !m[p - W] || !m[p + W];
        im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(rd[p * 4 + 3] * (edge ? 0.6 : 1))], p * 4); }
      g.putImageData(im, 0, 0); return { png: out(c), pixels: n }; };
    return { cape: emit(cape), medal: emit(medal), pin: emit(pin) };
  }
  // Region-based split of a combined reward edit (explicit per-character
  // boxes): medal = medal materials inside the medal box; pin = changes in the
  // pin box; cape = every other change (crimson and gold also inside the
  // medal box), each with a soft delta edge and enclosed holes filled.
  async function regionSplit(refSrc, regSrc, { head, face, medal: mb, pin: pb, threshold = 32, soft = 10 }) {
    const o = await pixels(refSrc); const r = await pixels(regSrc); const W = o.W; const H = o.H; const N = W * H; const od = o.im.data; const rd = r.im.data;
    const inE = (z, x, y) => ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1;
    const inB = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
    const R = (p) => rd[p * 4]; const G = (p) => rd[p * 4 + 1]; const B = (p) => rd[p * 4 + 2];
    // Materials. Cape: crimson cloth (shadows included) and gold trim.
    // Medal: navy ribbon, white stripe, silver. Pin: navy and gold.
    const lum = (p) => 0.3 * R(p) + 0.59 * G(p) + 0.11 * B(p); const chr = (p) => Math.max(R(p), G(p), B(p)) - Math.min(R(p), G(p), B(p));
    // Gold is far more saturated than skin (blue well below green); crimson
    // is far redder than any skin shading.
    const goldM = (p) => R(p) > 120 && G(p) > 80 && B(p) < 0.6 * G(p) && R(p) - B(p) > 60;
    const crimson = (p) => R(p) > 40 && R(p) > 2.4 * G(p) && R(p) > 1.5 * B(p);
    const warm = (p) => crimson(p) || goldM(p);
    const navyM = (p) => B(p) - R(p) > 20 && B(p) >= G(p) && lum(p) < 90;
    const lightM = (p) => chr(p) < 38 && lum(p) > 110;
    const a = new Float32Array(N); const which = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) { const x = p % W; const y = (p / W) | 0; if (rd[p * 4 + 3] < 24 || inE(head, x, y) || inE(face, x, y)) continue;
      const delta = Math.hypot(od[p * 4] - rd[p * 4], od[p * 4 + 1] - rd[p * 4 + 1], od[p * 4 + 2] - rd[p * 4 + 2]) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9;
      const t = Math.max(0, Math.min(1, (delta - (threshold - soft)) / (2 * soft))); if (t <= 0) continue;
      a[p] = t * t * (3 - 2 * t);
      // Pin: every strongly changed pixel in its tight box (the pin is small
      // and its materials vary); medal and cape by material.
      which[p] = inB(pb, x, y) ? (delta > threshold + 22 && (navyM(p) || (R(p) > 130 && G(p) > 90 && B(p) < 0.75 * G(p))) ? 2 : 0) : inB(mb, x, y) && (navyM(p) || lightM(p)) ? 1 : warm(p) ? 3 : 0; }
    const layers = {};
    // Medal and pin: the largest component only; cape: drapes of 1500 px or more.
    for (const [name, id, minC, largestOnly] of [["medal", 1, 60, false], ["pin", 2, 20, true], ["cape", 3, 600, false]]) {
      const m = new Uint8Array(N); for (let p = 0; p < N; p += 1) if (which[p] === id && a[p] > 0.5) m[p] = 1;
      const seen = new Uint8Array(N); const kept = [];
      for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !m[s0]) continue; const st = [s0]; const c = []; seen[s0] = 1;
        while (st.length) { const p = st.pop(); c.push(p); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && m[q]) { seen[q] = 1; st.push(q); } }
        if (c.length < minC) for (const p of c) m[p] = 0; else kept.push(c); }
      if (largestOnly && kept.length > 1) { kept.sort((x, y) => y.length - x.length); for (const c of kept.slice(1)) for (const p of c) m[p] = 0; }
      // The pin is a round badge: every pixel inside the circle its navy and
      // gold pixels span (so its face is whole, with no square of garment).
      if (id === 2 && kept.length) {
        const c = kept.sort((x, y) => y.length - x.length)[0]; let cx = 0; let cy = 0; for (const p of c) { cx += p % W; cy += (p / W) | 0; } cx /= c.length; cy /= c.length;
        let rr = 0; for (const p of c) rr = Math.max(rr, Math.hypot((p % W) - cx, ((p / W) | 0) - cy)); rr = Math.min(rr, 14);
        for (let p = 0; p < N; p += 1) { const d2 = Math.hypot((p % W) - cx, ((p / W) | 0) - cy); m[p] = d2 <= rr && rd[p * 4 + 3] > 40 ? 1 : 0; }
      }
      const outside = new Uint8Array(N); const st = []; for (let x = 0; x < W; x += 1) st.push(x, (H - 1) * W + x); for (let y = 0; y < H; y += 1) st.push(y * W, y * W + W - 1);
      while (st.length) { const p = st.pop(); if (p < 0 || p >= N || outside[p] || m[p]) continue; outside[p] = 1; const x = p % W; if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); st.push(p - W, p + W); }
      const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
      for (let p = 0; p < N; p += 1) { const x = p % W; const y = (p / W) | 0;
        const own = which[p] === id || (id !== 3 && inB(id === 1 ? mb : pb, x, y));
        const near = (m[p - 1] || m[p + 1] || m[p - W] || m[p + W]);
        const al = m[p] ? 1 : (!outside[p] && own) ? 1 : (which[p] === id && near ? a[p] : 0);
        if (al <= 0.02 || rd[p * 4 + 3] < 24) continue; n += 1; im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(al * rd[p * 4 + 3])], p * 4); }
      g.putImageData(im, 0, 0); layers[name] = { png: out(c), pixels: n };
    }
    return layers;
  }
  // Head swap for one-illustration characters (owner decision 2026-12-03:
  // a style may bring its own face; only the neck transition must be clean).
  // Region = head zone (ellipse) + face + a neck column down to `neckY`.
  //   head: the registered style edit inside the region, plus a `feather` px
  //         fading band outside it, plus the edit's own hair below the region
  //         (dark or hair-coloured pixels that changed, connected to it);
  //   body: the original with the region removed (the head layer covers it).
  // Seed points (of the candidates) that sit on hair: opaque, darker than
  // mid-grey, low chroma, with a similar 5x5 neighbourhood.
  async function hairSeeds(src, candidates) {
    const { W, im } = await pixels(src); const d = im.data;
    return candidates.filter(([x, y]) => { let ok = 0;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const p = (y + dy) * W + x + dx; const R = d[p * 4]; const G = d[p * 4 + 1]; const B = d[p * 4 + 2];
        const l = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B); if (d[p * 4 + 3] > 220 && l < 150 && c < 75) ok += 1; }
      return ok >= 22; });
  }
  // Hair recolour for a one-illustration character: the hair is everything
  // in the head (the head zone, or a style's head layer) that is not skin
  // (near the cheek sample), not inside the face core unless connected to the
  // hair outside it (a fringe; brows stay), not strongly coloured (beads,
  // earrings), plus hair of the same colour that continues below the zone.
  // OKLab lightness is mapped onto the target with the hair's own shading.
  // Seed points on an overlay's dominant material (the garment, not the shirt
  // under it or its buttons): the most common coarse colour bucket among
  // opaque pixels, then `n` of its pixels spread over the layer, each with a
  // uniform 5x5 neighbourhood. Returns { seeds, mean: "#rrggbb" }.
  async function dominantSeeds(src, n = 8) {
    const { W, H, im } = await pixels(src); const d = im.data; const N = W * H;
    const key = (p) => ((d[p * 4] >> 5) << 6) | ((d[p * 4 + 1] >> 5) << 3) | (d[p * 4 + 2] >> 5);
    const count = new Map(); for (let p = 0; p < N; p += 1) if (d[p * 4 + 3] > 240) count.set(key(p), (count.get(key(p)) || 0) + 1);
    const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]; if (top === undefined) return { seeds: [], mean: null };
    const ok = (p) => { for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { const q = p + dy * W + dx; if (q < 0 || q >= N || d[q * 4 + 3] < 240 || key(q) !== top) return false; } return true; };
    const all = []; let r = 0; let g = 0; let b = 0; for (let p = 0; p < N; p += 1) if (d[p * 4 + 3] > 240 && key(p) === top) { r += d[p * 4]; g += d[p * 4 + 1]; b += d[p * 4 + 2]; if (ok(p)) all.push(p); }
    const m = count.get(top); const hex = "#" + [r, g, b].map((v) => Math.round(v / m).toString(16).padStart(2, "0")).join("");
    const seeds = []; for (let i = 0; i < n && all.length; i += 1) { const p = all[Math.floor(((i + 0.5) / n) * all.length)]; seeds.push([p % W, (p / W) | 0]); }
    return { seeds, mean: hex };
  }
  async function hairRecolour(src, { zone, face, cheek, target, below = 0, contrast = 1, lightLift = 0, keepLike = [], notIn = [], eyes = [], upper = 1e9, beard = null, faceTop = null, sideX = null, browBand = null }) {
    const { c, g, W, H, im } = await pixels(src); const d = im.data; const N = W * H;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const gam = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
    const toLab = (r, gg, b) => { r = lin(r); gg = lin(gg); b = lin(b);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * gg + 0.0514459929 * b); const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * gg + 0.1073969566 * b); const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * gg + 0.6299787005 * b);
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
    const fromLab = (L, a, b) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3; const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3; const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; };
    const lab = new Float32Array(N * 3); for (let p = 0; p < N; p += 1) lab.set(toLab(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]), p * 3);
    const inE = (z, x, y) => ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1;
    // Cheek sample (skin of this character).
    let sk = [0, 0, 0]; let sn = 0; for (let dy = -3; dy <= 3; dy += 1) for (let dx = -3; dx <= 3; dx += 1) { const p = (cheek[1] + dy) * W + cheek[0] + dx; if (d[p * 4 + 3] < 200) continue; sk = sk.map((v, i) => v + lab[p * 3 + i]); sn += 1; }
    sk = sk.map((v) => v / Math.max(1, sn));
    const C = (p) => Math.hypot(lab[p * 3 + 1], lab[p * 3 + 2]);
    const skin = (p) => Math.hypot(lab[p * 3 + 1] - sk[1], lab[p * 3 + 2] - sk[2]) < 0.045 && lab[p * 3] > sk[0] - 0.13;
    // keepLike: sample points of a material that is not hair (a hat).
    const keeps = keepLike.map(([x, y]) => lab.slice((y * W + x) * 3, (y * W + x) * 3 + 3));
    const kept = (p) => keeps.some((k) => Math.hypot(lab[p * 3 + 1] - k[1], lab[p * 3 + 2] - k[2]) < 0.03 && Math.abs(lab[p * 3] - k[0]) < 0.2);
    const outRect = (p) => { const x = p % W; const y = (p / W) | 0; return notIn.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1); };
    const cand = (p) => d[p * 4 + 3] > 30 && !skin(p) && !kept(p) && !outRect(p) && C(p) < 0.1 && lab[p * 3] < Math.max(0.62, sk[0] + 0.02);
    // Never hair: the eyes with their lashes and liner, and the lower face
    // (beard, mustache, mouth) inside `beard` below `upper`.
    // faceTop: { line: [x1, y1, x2, y2] (the eye line), off } -> the limit
    // follows a tilted head.
    const topAt = (x) => (faceTop ? faceTop.line[1] + ((x - faceTop.line[0]) * (faceTop.line[3] - faceTop.line[1])) / (faceTop.line[2] - faceTop.line[0]) - faceTop.off : 1e9);
    // browBand: { face, from, to } (offsets from the eye line, in px): the
    // brows keep their own colour, on both sides alike.
    const eyeAt = (x) => (faceTop ? topAt(x) + faceTop.off : 0);
    const brow = (x, y) => browBand && inE(browBand.face, x, y) && y >= eyeAt(x) - browBand.from && y <= eyeAt(x) - browBand.to;
    const never = (x, y) => eyes.some((e) => inE(e, x, y)) || (beard && y >= upper && inE(beard, x, y)) || brow(x, y);
    const M = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) { const x = p % W; const y = (p / W) | 0; if (cand(p) && inE(zone, x, y) && !inE(face, x, y) && !never(x, y)) M[p] = 1; }
    // Hair colour (mean of the mask): the brows, a fringe and the hair that
    // carries on below the zone are the pixels of the same colour.
    let hm = [0, 0, 0]; let hn = 0; for (let p = 0; p < N; p += 1) if (M[p]) { hm = hm.map((v, i) => v + lab[p * 3 + i]); hn += 1; } hm = hm.map((v) => v / Math.max(1, hn));
    const sameHair = (p) => cand(p) && Math.hypot(lab[p * 3 + 1] - hm[1], lab[p * 3 + 2] - hm[2]) < 0.035 && Math.abs(lab[p * 3] - hm[0]) < 0.2;
    // Brows and fringe: same-colour pixels in the face above `faceTop` (above
    // the eyes) take the colour too, both brows alike; the eyes, nose, mouth
    // and beard below never do.
    for (let p = 0; p < N; p += 1) { const x = p % W; const y = (p / W) | 0; if (!M[p] && inE(face, x, y) && y < Math.min(upper, topAt(x)) && !never(x, y) && sameHair(p) && lab[p * 3] < hm[0] + 0.08) M[p] = 1; }
    const st = []; for (let p = 0; p < N; p += 1) if (M[p]) st.push(p);
    while (st.length) { const p = st.pop(); for (const q of [p - 1, p + 1, p - W, p + W]) { if (q < 0 || q >= N || M[q]) continue; const x = q % W; const y = (q / W) | 0;
      // Locks across the sides of the face (beyond `sideX` from its centre),
      // connected to the hair, take the colour too.
      const side = sideX && inE(face, x, y) && Math.abs(x - face.cx) > sideX && sameHair(q);
      if ((side || (!inE(zone, x, y) && !inE(face, x, y) && y < below && sameHair(q))) && !never(x, y)) { M[q] = 1; st.push(q); } } }
    // Remove small islands (specks).
    const seen = new Uint8Array(N);
    for (let p0 = 0; p0 < N; p0 += 1) { if (!M[p0] || seen[p0]) continue; const comp = [p0]; seen[p0] = 1;
      for (let i = 0; i < comp.length; i += 1) { const p = comp[i]; for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && M[q] && !seen[q]) { seen[q] = 1; comp.push(q); } }
      if (comp.length < 25) for (const p of comp) M[p] = 0; }
    let mL = 0; let n = 0; for (let p = 0; p < N; p += 1) if (M[p]) { mL += lab[p * 3]; n += 1; } mL /= Math.max(1, n);
    const tn = parseInt(target.slice(1), 16); const [tL, ta, tb] = toLab(tn >> 16, (tn >> 8) & 255, tn & 255);
    for (let p = 0; p < N; p += 1) {
      if (!M[p]) { d[p * 4 + 3] = 0; continue; }
      const dl = lab[p * 3] - mL; const Lp = Math.max(0.05, Math.min(0.97, tL + dl * contrast + lightLift));
      const rgbv = fromLab(Lp, ta, tb); for (let ch = 0; ch < 3; ch += 1) d[p * 4 + ch] = Math.max(0, Math.min(255, gam(Math.max(0, Math.min(1, rgbv[ch])))));
      const nb = (M[p - 1] + M[p + 1] + M[p - W] + M[p + W]) / 4; d[p * 4 + 3] = Math.round(d[p * 4 + 3] * (0.55 + 0.45 * nb));
    }
    g.putImageData(im, 0, 0);
    return { png: out(c), pixels: n };
  }
  // Champion cape: only the cloak's own material (maroon cloth, gold trim and
  // clasps next to it) of a registered edit, outside the head. Nothing of the
  // garment or body under it enters the layer, so the cape can be worn over any
  // outfit. Tiny holes are filled, small islands dropped, the edge feathered.
  async function capeCut(regSrc, { exclude = [], minIsland = 700, hole = 160, grow = 5, maroon = {} }) {
    const r = await pixels(regSrc); const W = r.W; const H = r.H; const rd = r.im.data; const N = W * H;
    const mr = { rMin: 45, rOverG: 2.0, rOverB: 1.3, lumMax: 150, bOverG: 0, ...maroon };
    const inEx = (x, y) => exclude.some((e) => e.rx ? ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 <= 1 : x >= e.x0 && x <= e.x1 && y >= e.y0 && y <= e.y1);
    const m = new Uint8Array(N); const gold = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) {
      if (rd[p * 4 + 3] < 200) continue; const x = p % W; const y = (p / W) | 0; if (inEx(x, y)) continue;
      const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2]; const lum = 0.3 * R + 0.59 * G + 0.11 * B;
      if (R >= mr.rMin && R > G * mr.rOverG && R > B * mr.rOverB && lum < mr.lumMax && B >= G * mr.bOverG) m[p] = 1;
      else if (R > 120 && G > 80 && B < G * 0.68 && R >= G * 0.95) gold[p] = 1;
    }
    const near = m.slice(); for (let i = 0; i < grow; i += 1) { const c = near.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) near[p] = 1; }
    for (let p = 0; p < N; p += 1) if (gold[p] && near[p]) m[p] = 1;
    // close small gaps, then fill tiny holes
    const dl = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) a[p] = 1; } };
    const er = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) a[p] = c[p] && c[p - 1] && c[p + 1] && c[p - W] && c[p + W] ? 1 : 0; } };
    dl(m, 2); er(m, 2);
    const lab = new Int32Array(N); const sizes = [0]; let nl = 0;
    const comp = (v) => { lab.fill(0); sizes.length = 1; nl = 0; for (let s0 = 0; s0 < N; s0 += 1) { if (m[s0] !== v || lab[s0]) continue; nl += 1; let c = 0; const st = [s0]; lab[s0] = nl; while (st.length) { const q = st.pop(); c += 1; for (const t of [q - 1, q + 1, q - W, q + W]) if (t >= 0 && t < N && m[t] === v && !lab[t]) { lab[t] = nl; st.push(t); } } sizes.push(c); } };
    comp(0); // holes: background components not touching the border are holes
    const border = new Set(); for (let x = 0; x < W; x += 1) { border.add(lab[x]); border.add(lab[(H - 1) * W + x]); } for (let y = 0; y < H; y += 1) { border.add(lab[y * W]); border.add(lab[y * W + W - 1]); }
    for (let p = 0; p < N; p += 1) if (!m[p] && lab[p] && !border.has(lab[p]) && sizes[lab[p]] < hole) m[p] = 1;
    comp(1); for (let p = 0; p < N; p += 1) if (m[p] && sizes[lab[p]] < minIsland) m[p] = 0;
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
    for (let p = 0; p < N; p += 1) { if (!m[p]) continue; const nb = (m[p - 1] + m[p + 1] + m[p - W] + m[p + W]) / 4; im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(255 * (0.45 + 0.55 * nb))], p * 4); n += 1; }
    g.putImageData(im, 0, 0); return { png: out(c), pixels: n };
  }
  // Cosmetic-specific extraction: the registered edit's own pixels inside
  // hand-annotated rectangles (r = corner radius) plus pixels of one material
  // (rule: navy strap) inside a box. Nothing else of the edit enters the
  // layer, so an accessory can never carry clothing or outline noise.
  async function cutout(regSrc, { rects = [], ellipses = [], material = null, open = 1, minIsland = 60 }) {
    const r = await pixels(regSrc); const W = r.W; const H = r.H; const rd = r.im.data; const N = W * H;
    const a = new Float32Array(N);
    for (const q of rects) for (let y = Math.floor(q.y0); y <= Math.ceil(q.y1); y += 1) for (let x = Math.floor(q.x0); x <= Math.ceil(q.x1); x += 1) {
      const rr = q.r || 0; const cx = Math.max(q.x0 + rr, Math.min(q.x1 - rr, x)); const cy = Math.max(q.y0 + rr, Math.min(q.y1 - rr, y));
      if (Math.hypot(x - cx, y - cy) <= rr + 0.5) a[y * W + x] = 1;
    }
    // Ellipses: `all` takes every pixel (the inside of a cup); otherwise only
    // dark neutral pixels (its rim, a band), so skin and garment never enter.
    for (const e of ellipses) for (let y = Math.max(0, Math.floor(e.cy - e.ry)); y <= Math.min(H - 1, Math.ceil(e.cy + e.ry)); y += 1) for (let x = Math.max(0, Math.floor(e.cx - e.rx)); x <= Math.min(W - 1, Math.ceil(e.cx + e.rx)); x += 1) {
      if (((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 > 1) continue;
      const p = y * W + x; const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2]; const lum = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B);
      if (e.all || (lum < (e.lumMax ?? 120) && c < (e.chromaMax ?? 50))) a[p] = 1;
    }
    if (material) {
      const b = new Uint8Array(N);
      for (let y = Math.floor(material.box.y0); y <= material.box.y1; y += 1) for (let x = Math.floor(material.box.x0); x <= material.box.x1; x += 1) {
        const p = y * W + x; const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2];
        if (rd[p * 4 + 3] > 200 && B > R + (material.bOverR ?? 35) && B > G + (material.bOverG ?? 25) && R + G + B < (material.sumMax ?? 330)) b[p] = 1;
      }
      for (let i = 0; i < open; i += 1) { const c = b.slice(); for (let p = W; p < N - W; p += 1) b[p] = c[p] && c[p - 1] && c[p + 1] ? 1 : 0; }
      for (let i = 0; i < open + 1; i += 1) { const c = b.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) b[p] = 1; }
      const seen = new Uint8Array(N);
      for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !b[s0]) continue; const comp = [s0]; seen[s0] = 1;
        for (let i = 0; i < comp.length; i += 1) { const p = comp[i]; for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && b[q]) { seen[q] = 1; comp.push(q); } }
        if (comp.length >= minIsland) for (const p of comp) a[p] = 1; }
    }
    // One pixel of feathering on the edge.
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
    for (let p = 0; p < N; p += 1) { if (!a[p] || rd[p * 4 + 3] < 24) continue; const nb = (a[p - 1] + a[p + 1] + a[p - W] + a[p + W]) / 4; im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(rd[p * 4 + 3] * (0.5 + 0.5 * nb))], p * 4); n += 1; }
    g.putImageData(im, 0, 0);
    return { png: out(c), pixels: n };
  }
  // A solid dark object (headphone cups) added over a character: the edit's
  // dark or silver-neutral pixels that are NOT in the original, inside a box;
  // closed (the silver rings and highlights), holes filled, small bodies and
  // thin outlines dropped.
  async function solidObject(refSrc, regSrc, { box, diff = 50, darkMax = 115, silverMax = 205, chromaMax = 48, close = 5, open = 3, minIsland = 300, exclude = [], keep = 2 }) {
    const o = await pixels(refSrc); const r = await pixels(regSrc); const W = o.W; const H = o.H; const od = o.im.data; const rd = r.im.data; const N = W * H;
    let m = new Uint8Array(N);
    for (let y = Math.floor(box.y0); y <= box.y1; y += 1) for (let x = Math.floor(box.x0); x <= box.x1; x += 1) {
      const p = y * W + x; if (rd[p * 4 + 3] < 200) continue;
      if (exclude.some((e) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 <= 1)) continue;
      const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2]; const lum = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B);
      const d = Math.hypot(od[p * 4] - R, od[p * 4 + 1] - G, od[p * 4 + 2] - B) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9;
      if (d > diff && c <= chromaMax && lum <= silverMax) m[p] = 1;
    }
    const dil = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) a[p] = 1; } };
    const ero = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) a[p] = c[p] && c[p - 1] && c[p + 1] && c[p - W] && c[p + W] ? 1 : 0; } };
    dil(m, close); ero(m, close);
    ero(m, open); dil(m, open);
    const seen = new Uint8Array(N); const comps = [];
    for (let s0 = 0; s0 < N; s0 += 1) { if (seen[s0] || !m[s0]) continue; const comp = [s0]; seen[s0] = 1;
      for (let i = 0; i < comp.length; i += 1) { const p = comp[i]; for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && m[q]) { seen[q] = 1; comp.push(q); } }
      comps.push(comp); }
    // The cups are the largest bodies: keep the `keep` largest (and any at least 60 % of the smallest kept).
    comps.sort((x, y) => y.length - x.length);
    const floor = Math.max(minIsland, (comps[Math.min(keep, comps.length) - 1]?.length || 0) * 0.6);
    m = new Uint8Array(N); for (const comp of comps) if (comp.length >= floor) for (const p of comp) m[p] = 1;
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
    for (let p = 0; p < N; p += 1) { if (!m[p]) continue; const nb = (m[p - 1] + m[p + 1] + m[p - W] + m[p + W]) / 4; im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(rd[p * 4 + 3] * (0.5 + 0.5 * nb))], p * 4); n += 1; }
    g.putImageData(im, 0, 0);
    return { png: out(c), pixels: n };
  }
  // Podium medal on any outfit: the edit's silver/steel pixels that are new
  // against the original inside the medal box, then only what is connected to
  // the pendant (largest body) through the chain/ribbon. Re-render noise on the
  // shirt or garment is never connected to it, so it is dropped.
  async function medalCut(refSrc, regSrc, { box, diff = 45, chromaMax = 60, lumMin = 55, lumMax = 236, bridge = 3, minPendant = 250, exclude = [] }) {
    const o = await pixels(refSrc); const r = await pixels(regSrc); const W = o.W; const H = o.H; const od = o.im.data; const rd = r.im.data; const N = W * H;
    const m = new Uint8Array(N);
    for (let y = Math.floor(box.y0); y <= box.y1; y += 1) for (let x = Math.floor(box.x0); x <= box.x1; x += 1) {
      const p = y * W + x; if (rd[p * 4 + 3] < 200) continue;
      if (exclude.some((e) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 <= 1)) continue;
      const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2]; const lum = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B);
      const d = Math.hypot(od[p * 4] - R, od[p * 4 + 1] - G, od[p * 4 + 2] - B);
      if (d > diff && c <= chromaMax && lum >= lumMin && lum <= lumMax) m[p] = 1;
    }
    const dl = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) a[p] = 1; } };
    const b = m.slice(); dl(b, bridge);
    const lab = new Int32Array(N); const sizes = [0]; let nl = 0;
    for (let s0 = 0; s0 < N; s0 += 1) { if (!b[s0] || lab[s0]) continue; nl += 1; let cnt = 0; const st = [s0]; lab[s0] = nl; while (st.length) { const q = st.pop(); cnt += 1; for (const t of [q - 1, q + 1, q - W, q + W]) if (t >= 0 && t < N && b[t] && !lab[t]) { lab[t] = nl; st.push(t); } } sizes.push(cnt); }
    // The pendant: the component holding the most solid (eroded) pixels.
    const e = m.slice(); for (let i = 0; i < 2; i += 1) { const c = e.slice(); for (let p = W; p < N - W; p += 1) e[p] = c[p] && c[p - 1] && c[p + 1] && c[p - W] && c[p + W] ? 1 : 0; }
    const solid = new Map(); for (let p = 0; p < N; p += 1) if (e[p] && lab[p]) solid.set(lab[p], (solid.get(lab[p]) || 0) + 1);
    let best = 0; let bn = 0; for (const [k, v] of solid) if (v > bn) { bn = v; best = k; }
    const kept = new Uint8Array(N); if (best && bn >= minPendant * 0.2) for (let p = 0; p < N; p += 1) if (m[p] && lab[p] === best) kept[p] = 1;
    // The pendant's face: enclosed gaps (the silver centre) belong to it.
    { const l2 = new Int32Array(N); const sz = [0]; let k = 0; const edge = new Set();
      for (let s0 = 0; s0 < N; s0 += 1) { if (kept[s0] || l2[s0]) continue; k += 1; let cnt = 0; const st = [s0]; l2[s0] = k; while (st.length) { const q = st.pop(); cnt += 1; const x = q % W; if (x === 0 || x === W - 1 || q < W || q >= N - W) edge.add(k); for (const t of [q - 1, q + 1, q - W, q + W]) if (t >= 0 && t < N && !kept[t] && !l2[t]) { l2[t] = k; st.push(t); } } sz.push(cnt); }
      for (let p = 0; p < N; p += 1) if (!kept[p] && l2[p] && !edge.has(l2[p]) && sz[l2[p]] < 700 && rd[p * 4 + 3] > 200) { kept[p] = 1; m[p] = 1; } }
    const [c, g] = canvas(W, H); const im = g.createImageData(W, H); let n = 0;
    if (best && bn >= minPendant * 0.2) for (let p = 0; p < N; p += 1) { if (!kept[p]) continue; const nb = (m[p - 1] + m[p + 1] + m[p - W] + m[p + W]) / 4; im.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(255 * (0.5 + 0.5 * nb))], p * 4); n += 1; }
    g.putImageData(im, 0, 0); return { png: out(c), pixels: n };
  }
  // Shoulder repair: where the old hair was taken off a body there is nothing
  // under it. The other garments' bodies (donors) tell where the body is: a
  // transparent pixel that most donors cover (minVotes), below the head, is
  // filled with the body's own neighbouring colours (onion-peel diffusion).
  async function donorFill(bodySrc, donorSrcs, { y0, y1, minVotes = 2 }) {
    const b = await pixels(bodySrc); const W = b.W; const H = b.H; const d = b.im.data; const N = W * H;
    const donors = []; for (const s of donorSrcs) donors.push((await pixels(s)).im.data);
    const hole = new Uint8Array(N); let n = 0;
    for (let y = Math.max(1, y0); y < Math.min(H - 1, y1); y += 1) for (let x = 1; x < W - 1; x += 1) {
      const p = y * W + x; if (d[p * 4 + 3] > 40) continue;
      let v = 0; for (const dd of donors) if (dd[p * 4 + 3] > 200) v += 1;
      if (v >= minVotes) { hole[p] = 1; n += 1; }
    }
    // Peel: fill holes touching known pixels, then repeat.
    const known = new Uint8Array(N); for (let p = 0; p < N; p += 1) known[p] = d[p * 4 + 3] > 200 && !hole[p] ? 1 : 0;
    let left = n; let guard = 0;
    while (left > 0 && guard < 80) {
      guard += 1; const fill = [];
      for (let p = W; p < N - W; p += 1) { if (!hole[p]) continue; let c = 0; let r = 0; let g2 = 0; let bb = 0;
        for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (known[q]) { c += 1; r += d[q * 4]; g2 += d[q * 4 + 1]; bb += d[q * 4 + 2]; }
        if (c) fill.push([p, r / c, g2 / c, bb / c]); }
      if (!fill.length) break;
      for (const [p, r, g2, bb] of fill) { d[p * 4] = r; d[p * 4 + 1] = g2; d[p * 4 + 2] = bb; d[p * 4 + 3] = 255; hole[p] = 0; known[p] = 1; left -= 1; }
    }
    b.g.putImageData(b.im, 0, 0); return { png: out(b.c), pixels: n - left };
  }
  // The original's head layer below the chin keeps only the neck: pixels near
  // the neck's own colour (and the beard/hair already above y0). Whatever else
  // the head zone caught (the old garment's collar or hood) is dropped, so it
  // can never show under a replacement garment.
  async function keepNeck(src, { sample, y0, tol = 55, keepDark = false }) {
    const o = await pixels(src); const W = o.W; const H = o.H; const d = o.im.data; const N = W * H;
    let r = 0; let g2 = 0; let b = 0; let n = 0;
    for (let y = sample.cy - 4; y <= sample.cy + 4; y += 1) for (let x = sample.cx - 4; x <= sample.cx + 4; x += 1) { const p = (Math.round(y) * W + Math.round(x)) * 4; if (d[p + 3] > 200) { r += d[p]; g2 += d[p + 1]; b += d[p + 2]; n += 1; } }
    if (!n) return { png: out(o.c), dropped: 0 };
    const ref = [r / n, g2 / n, b / n]; let dropped = 0;
    for (let p = 0; p < N; p += 1) { if ((p / W | 0) < y0 || d[p * 4 + 3] === 0) continue;
      const dd = Math.hypot(d[p * 4] - ref[0], d[p * 4 + 1] - ref[1], d[p * 4 + 2] - ref[2]);
      const lum = 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
      if (dd > tol && !(keepDark && lum < 70)) { d[p * 4 + 3] = 0; dropped += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), dropped };
  }
  // Removes pixels of a given colour (skin of the face) and very dark pixels (beard)
  // inside a box: the re-rendered jaw an edit leaves outside the cleared head zone.
  async function dropColour(src, refSrc, { box, at, tol = 70, darkLum = 0 }) {
    const o = await pixels(src); const rf = await pixels(refSrc); const W = o.W; const d = o.im.data;
    const rp = (Math.round(at.y) * W + Math.round(at.x)) * 4; const ref = [rf.im.data[rp], rf.im.data[rp + 1], rf.im.data[rp + 2]]; let n = 0;
    for (let y = Math.floor(box.y0); y <= box.y1; y += 1) for (let x = Math.floor(box.x0); x <= box.x1; x += 1) { const p = (y * W + x) * 4; if (d[p + 3] === 0) continue;
      const lum = 0.3 * d[p] + 0.59 * d[p + 1] + 0.11 * d[p + 2];
      if (Math.hypot(d[p] - ref[0], d[p + 1] - ref[1], d[p + 2] - ref[2]) < tol || (darkLum && lum < darkLum)) { d[p + 3] = 0; n += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Head layers carry a little of the original garment's collar below the jaw:
  // below y0, anything that is not skin-hued (weakly saturated or off-hue) goes.
  async function dropNonSkin(src, { y0 }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let n = 0;
    for (let y = Math.floor(y0); y < o.H; y += 1) for (let x = 0; x < W; x += 1) { const p = (y * W + x) * 4; if (d[p + 3] === 0) continue;
      const r = d[p]; const g = d[p + 1]; const b = d[p + 2]; const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
      const skin = 0.3 * r + 0.59 * g + 0.11 * b > 85 && r >= g && g >= b && (mx - mn) / (mx || 1) > 0.22 && (g - b) / (r - b + 1) > 0.15 && (g - b) / (r - b + 1) < 0.85;
      if (!skin) { d[p + 3] = 0; n += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // An enclosed pale pocket the original cut-out left (cream wash between a raised
  // hand and the head): flood from a seed inside a fractional box, same-colour pixels only.
  async function dropPocket(src, { seed, box, tol = 22, fringe = 1 }) {
    const o = await pixels(src); const W = o.W; const H = o.H; const d = o.im.data; const N = W * H;
    const x0 = Math.floor(box.fx0 * W); const x1 = Math.ceil(box.fx1 * W); const y0 = Math.floor(box.fy0 * H); const y1 = Math.ceil(box.fy1 * H);
    const sp = (Math.round(seed.fy * H) * W + Math.round(seed.fx * W)) * 4; const ref = [d[sp], d[sp + 1], d[sp + 2]];
    const ok = (p) => { const x = p % W; const y = (p - x) / W; if (x < x0 || x > x1 || y < y0 || y > y1 || d[p * 4 + 3] < 20) return false; return Math.hypot(d[p * 4] - ref[0], d[p * 4 + 1] - ref[1], d[p * 4 + 2] - ref[2]) < tol; };
    const gone = new Uint8Array(N); const q = [Math.round(seed.fy * H) * W + Math.round(seed.fx * W)]; gone[q[0]] = 1; let n = 0;
    while (q.length) { const p = q.pop(); n += 1; for (const t of [p - 1, p + 1, p - W, p + W]) if (t > 0 && t < N && !gone[t] && ok(t)) { gone[t] = 1; q.push(t); } }
    for (let i = 0; i < fringe; i += 1) { const c = gone.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && d[p * 4 + 3] > 0 && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) { const x = p % W; const y = (p - x) / W; if (x < x0 || x > x1 || y < y0 || y > y1) continue; const lum = 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2]; if (lum > 150) gone[p] = 1; } }
    for (let p = 0; p < N; p += 1) if (gone[p]) d[p * 4 + 3] = 0;
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Fringe of the garment the edit replaced: pixels within `rim` px of the layer's
  // transparent edge that still have the previous garment's colour (sampled from the
  // original at fractional points) are removed.
  async function rimDrop(src, origSrc, { pts, tol = 60, rim = 5 }) {
    const o = await pixels(src); const r = await pixels(origSrc); const W = o.W; const H = o.H; const N = W * H; const d = o.im.data;
    const refs = pts.map((q) => { const p = (Math.round(q.fy * r.H) * r.W + Math.round(q.fx * r.W)) * 4; return [r.im.data[p], r.im.data[p + 1], r.im.data[p + 2]]; });
    const near = (p) => refs.some((c) => Math.hypot(d[p * 4] - c[0], d[p * 4 + 1] - c[1], d[p * 4 + 2] - c[2]) < tol);
    let dist = new Int16Array(N).fill(-1); let q = [];
    for (let p = W; p < N - W; p += 1) if (d[p * 4 + 3] > 20 && (d[(p - 1) * 4 + 3] < 20 || d[(p + 1) * 4 + 3] < 20 || d[(p - W) * 4 + 3] < 20 || d[(p + W) * 4 + 3] < 20)) { dist[p] = 0; q.push(p); }
    let n = 0; const kill = [];
    for (let i = 0; i < rim && q.length; i += 1) { const nx = []; for (const p of q) { if (near(p)) kill.push(p); for (const t of [p - 1, p + 1, p - W, p + W]) if (t > 0 && t < N && dist[t] < 0 && d[t * 4 + 3] > 20) { dist[t] = i + 1; nx.push(t); } } q = nx; }
    for (const p of kill) { d[p * 4 + 3] = 0; n += 1; }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // A light seam along a layer's cut edge (edit anti-aliasing): rim pixels much
  // lighter than the opaque interior just behind them are removed.
  async function rimLight(src, { rim = 2, delta = 30, win = 5 }) {
    const o = await pixels(src); const W = o.W; const H = o.H; const N = W * H; const d = o.im.data; const L = (p) => 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
    const dist = new Int16Array(N).fill(-1); let q = [];
    for (let p = W; p < N - W; p += 1) if (d[p * 4 + 3] > 20 && (d[(p - 1) * 4 + 3] < 20 || d[(p + 1) * 4 + 3] < 20 || d[(p - W) * 4 + 3] < 20 || d[(p + W) * 4 + 3] < 20)) { dist[p] = 0; q.push(p); }
    for (let i = 0; i < 8 && q.length; i += 1) { const nx = []; for (const p of q) for (const t of [p - 1, p + 1, p - W, p + W]) if (t > 0 && t < N && dist[t] < 0 && d[t * 4 + 3] > 20) { dist[t] = i + 1; nx.push(t); } q = nx; }
    const kill = [];
    for (let p = 0; p < N; p += 1) { if (dist[p] < 0 || dist[p] >= rim) continue; const x = p % W; const y = (p - x) / W; let s = 0; let c = 0;
      for (let dy = -win; dy <= win; dy += 1) for (let dx = -win; dx <= win; dx += 1) { const xx = x + dx; const yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const t = yy * W + xx; if (dist[t] >= 3) { s += L(t); c += 1; } }
      if (c >= 8 && L(p) > s / c + delta) kill.push(p); }
    for (const p of kill) d[p * 4 + 3] = 0;
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: kill.length };
  }
  // Blue slivers of an original hood/collar inside a warm-toned head layer.
  async function dropBlue(src, { margin = 25 }) {
    const o = await pixels(src); const d = o.im.data; let n = 0;
    for (let p = 0; p < d.length; p += 4) if (d[p + 3] > 0 && d[p + 2] > d[p] + margin && d[p + 2] > d[p + 1]) { d[p + 3] = 0; n += 1; }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // A raised hand that overlaps the hair: the head layer's cut-out leaves finger-shaped
  // gaps wider than the replacement body's fingers. Skin-coloured original pixels inside
  // the box are put back into the head layer.
  async function restoreSkin(headSrc, origSrc, { box }) {
    const h = await pixels(headSrc); const o = await pixels(origSrc); const W = h.W; let n = 0;
    for (let y = Math.floor(box.y0); y <= box.y1; y += 1) for (let x = Math.floor(box.x0); x <= box.x1; x += 1) { const p = (y * W + x) * 4; if (h.im.data[p + 3] > 20 || o.im.data[p + 3] < 200) continue;
      const r = o.im.data[p]; const g = o.im.data[p + 1]; const b = o.im.data[p + 2]; const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      if (r >= g && g >= b && (mx - mn) / (mx || 1) > 0.25 && lum > 120) { for (let c = 0; c < 4; c += 1) h.im.data[p + c] = o.im.data[p + c]; n += 1; } }
    h.g.putImageData(h.im, 0, 0); return { png: out(h.c), pixels: n };
  }
  // Floating pieces beside the head in a garment layer (strands of the edit's hair that
  // hang in the air): components that end above yMax, are small, and are not the main body.
  async function dropFloaters(src, { yMax, maxArea = 3000 }) {
    const o = await pixels(src); const W = o.W; const H = o.H; const N = W * H; const d = o.im.data; const lab = new Int32Array(N); const comps = [];
    for (let s0 = 0; s0 < N; s0 += 1) { if (d[s0 * 4 + 3] < 60 || lab[s0]) continue; const id = comps.length + 1; const c = { id, px: [], y1: 0 }; const st = [s0]; lab[s0] = id;
      while (st.length) { const q = st.pop(); c.px.push(q); const y = (q / W) | 0; if (y > c.y1) c.y1 = y; const x = q % W; for (const t of [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, q - W, q + W]) if (t >= 0 && t < N && !lab[t] && d[t * 4 + 3] >= 60) { lab[t] = id; st.push(t); } }
      comps.push(c); }
    const big = comps.reduce((a, c) => (c.px.length > a.px.length ? c : a), { px: [] }); let n = 0;
    for (const c of comps) if (c !== big && c.y1 < yMax && c.px.length < maxArea) for (const p of c.px) { d[p * 4 + 3] = 0; n += 1; }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Hair-coloured (dark orange-brown) strands in a garment layer beside the neck: outside
  // the neck column and above yMax, warm dark pixels are not garment (maroon has B >= G).
  async function dropHairTone(src, { yMax, xMid, xOut }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let n = 0;
    for (let y = 0; y < yMax; y += 1) for (let x = 0; x < W; x += 1) { if (Math.abs(x - xMid) < xOut) continue; const p = (y * W + x) * 4; if (d[p + 3] === 0) continue;
      const r = d[p]; const g = d[p + 1]; const b = d[p + 2]; const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      if (b < g * 0.75 && r > g * 1.9 && lum < 140) { d[p + 3] = 0; n += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // A flat strip of garment colour beyond a pale dotted outline (the edit's shadow side).
  // Per row inside `box`, the outermost dark knit pixel (lighter flat colour lies beyond) marks the true edge (gaps are
  // bridged with the median of the rows around); everything beyond it, and the outline, goes.
  async function outerStrip(src, { maxLum = 62, box, line = null, maxShare = 0.08, rows = 5 }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let total = 0;
    for (let p = 0; p < W * W; p += 1) if (d[p * 4 + 3] > 128) total += 1;
    const edge = {};
    for (let y = box.y0; y <= box.y1; y += 1) { let ex = -1; for (let x = box.x1; x >= box.x0; x -= 1) { const p = (y * W + x) * 4; if (d[p + 3] > 128 && 0.3 * d[p] + 0.59 * d[p + 1] + 0.11 * d[p + 2] < maxLum) { ex = x + 1; break; } } edge[y] = ex; }
    const smooth = {};
    for (let y = box.y0; y <= box.y1; y += 1) { const v = []; for (let k = -rows; k <= rows; k += 1) if (edge[y + k] > 0) v.push(edge[y + k]); v.sort((a, b2) => a - b2); smooth[y] = v.length >= rows ? v[v.length >> 1] : -1; }
    // Below the dark-knit rows a straight line (the outline's lower run) bounds the garment.
    if (line) for (let y = line.y0; y <= box.y1; y += 1) { const t = Math.min(1, (y - line.y0) / (line.y1 - line.y0)); const lx = Math.max(line.xMin, Math.round(line.x0 + (line.x1 - line.x0) * t)); smooth[y] = smooth[y] > 0 ? Math.min(smooth[y], lx) : lx; }
    let n = 0;
    for (let y = box.y0; y <= box.y1; y += 1) { if (smooth[y] < 0) continue; for (let x = smooth[y]; x <= box.x1; x += 1) { const p = (y * W + x) * 4; if (d[p + 3]) { n += 1; } } }
    if (n > maxShare * total) return { png: out(o.c), pixels: 0, refused: n };
    for (let y = box.y0; y <= box.y1; y += 1) { if (smooth[y] < 0) continue; for (let x = smooth[y]; x <= box.x1; x += 1) d[(y * W + x) * 4 + 3] = 0; }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Clears a rectangle of a layer (a leftover tip of the edit's neck beside the jaw).
  async function clearBox(src, { x0, x1, y0, y1 }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let n = 0;
    for (let y = Math.max(0, Math.floor(y0)); y <= y1; y += 1) for (let x = Math.max(0, Math.floor(x0)); x <= x1 && x < W; x += 1) { const p = (y * W + x) * 4; if (d[p + 3]) { d[p + 3] = 0; n += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // A recoloured garment layer leaves the darkest creases of the old colour (near-black
  // maroon slits). Dark base pixels within `reach` px of the recoloured layer, reached only
  // through dark pixels, take the neighbouring recolour scaled to their own darkness.
  async function darkFill(colourSrc, baseSrc, { lumMax = 75, reach = 5, warm = false }) {
    const c = await pixels(colourSrc); const b = await pixels(baseSrc); const W = c.W; const N = W * c.H; const cd = c.im.data; const bd = b.im.data;
    const L = (d, p) => 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
    let front = []; const done = new Uint8Array(N);
    for (let p = 0; p < N; p += 1) if (cd[p * 4 + 3] > 128) { done[p] = 1; front.push(p); }
    let n = 0;
    for (let i = 0; i < reach && front.length; i += 1) { const next = [];
      for (const p of front) for (const t of [p - 1, p + 1, p - W, p + W]) { if (t < 0 || t >= N || done[t] || bd[t * 4 + 3] < 200 || L(bd, t) > lumMax) continue;
        if (warm && !(bd[t * 4] > bd[t * 4 + 1] * 1.6 && bd[t * 4] > bd[t * 4 + 2] * 1.3)) continue; // only the old (reddish) garment colour, never neutral blacks
        const k = Math.max(L(cd, p), 8); const f = Math.min(1.2, L(bd, t) / k); done[t] = 1; next.push(t);
        cd[t * 4] = Math.min(255, cd[p * 4] * f); cd[t * 4 + 1] = Math.min(255, cd[p * 4 + 1] * f); cd[t * 4 + 2] = Math.min(255, cd[p * 4 + 2] * f); cd[t * 4 + 3] = bd[t * 4 + 3]; n += 1; }
      front = next; }
    c.g.putImageData(c.im, 0, 0); return { png: out(c.c), pixels: n };
  }
  // Near-black reddish slits inside a non-red garment (crease pixels the edit drew in the
  // wrong colour): they take the garment's mean colour at their own darkness. Neutral
  // darks (straps, watches) are left alone.
  async function repaintDark(src, { lumMax = 80 }) {
    const o = await pixels(src); const d = o.im.data; const N = d.length / 4; let r = 0; let g = 0; let b = 0; let n = 0;
    const L = (p) => 0.3 * d[p * 4] + 0.59 * d[p * 4 + 1] + 0.11 * d[p * 4 + 2];
    for (let p = 0; p < N; p += 1) { if (d[p * 4 + 3] < 250) continue; const l = L(p); if (l > 90 && l < 170) { r += d[p * 4]; g += d[p * 4 + 1]; b += d[p * 4 + 2]; n += 1; } }
    if (!n) return { png: out(o.c), pixels: 0 }; const m = [r / n, g / n, b / n]; const ml = 0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2];
    if (m[0] > m[1] * 1.15) return { png: out(o.c), pixels: 0 }; // a red garment keeps its darks
    let k = 0;
    for (let p = 0; p < N; p += 1) { if (d[p * 4 + 3] < 20) continue; const l = L(p); if (l > lumMax) continue; const R = d[p * 4]; const G = d[p * 4 + 1]; const B = d[p * 4 + 2];
      if (R > G * 1.35 && R > B * 1.2 && R > 20) { const f = Math.max(l, 6) / ml; d[p * 4] = m[0] * f; d[p * 4 + 1] = m[1] * f; d[p * 4 + 2] = m[2] * f; k += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: k };
  }
  // A recolour of a maroon knit must not touch neutral dark objects on the same layer
  // (backpack, headphones, laptop rim): coloured pixels whose base pixel is not reddish are dropped.
  async function warmOnly(colourSrc, baseSrc) {
    const c = await pixels(colourSrc); const b = await pixels(baseSrc); const cd = c.im.data; const bd = b.im.data; let n = 0;
    for (let p = 0; p < cd.length; p += 4) { if (cd[p + 3] === 0) continue; if (!(bd[p] > bd[p + 1] * 1.6 && bd[p] > bd[p + 2] * 1.3)) { cd[p + 3] = 0; n += 1; } }
    c.g.putImageData(c.im, 0, 0); return { png: out(c.c), pixels: n };
  }
  // Objects of another hue lying on a recoloured garment (a brown notebook on an olive hoodie):
  // coloured pixels whose base hue is far from the garment's mean hue are dropped.
  async function hueGuard(colourSrc, baseSrc, { tol = 38, satMin = 0.14 }) {
    const c = await pixels(colourSrc); const b = await pixels(baseSrc); const cd = c.im.data; const bd = b.im.data;
    const hue = (r, g, bl) => { const mx = Math.max(r, g, bl); const mn = Math.min(r, g, bl); const d = mx - mn; if (!d) return [0, 0]; let h = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; return [h, d / (mx || 1)]; };
    let sx = 0; let sy = 0; let n = 0;
    for (let p = 0; p < cd.length; p += 4) if (cd[p + 3] > 200) { const [h, s2] = hue(bd[p], bd[p + 1], bd[p + 2]); if (s2 > satMin) { sx += Math.cos(h * Math.PI / 180); sy += Math.sin(h * Math.PI / 180); n += 1; } }
    if (!n) return { png: out(c.c), pixels: 0 }; const mean = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360; let k = 0;
    for (let p = 0; p < cd.length; p += 4) { if (cd[p + 3] === 0) continue; const [h, s2] = hue(bd[p], bd[p + 1], bd[p + 2]); if (s2 < satMin) continue; let dh = Math.abs(h - mean); if (dh > 180) dh = 360 - dh; if (dh > tol) { cd[p + 3] = 0; k += 1; } }
    c.g.putImageData(c.im, 0, 0); return { png: out(c.c), pixels: k };
  }
  // The edit's own scarf tail (a grey-lavender tone, not the original's colour) hangs beside the
  // head in a garment layer: bluish pixels of a lightness band inside a box are removed.
  async function dropTone(src, { x0, x1, y0, y1, lumMin = 85, lumMax = 160, bOverR = 6 }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let n = 0;
    for (let y = Math.floor(y0); y <= y1; y += 1) for (let x = Math.floor(x0); x <= x1 && x < W; x += 1) { const p = (y * W + x) * 4; if (d[p + 3] === 0) continue; const l = 0.3 * d[p] + 0.59 * d[p + 1] + 0.11 * d[p + 2];
      if (d[p + 2] > d[p] + bOverR && l >= lumMin && l <= lumMax) { d[p + 3] = 0; n += 1; } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Pale backdrop pockets inside a head layer (cream wash between hand and ear):
  // light, weakly saturated pixels reachable from the layer's transparent edge.
  async function dropEdgeLight(src, { lumMin = 205, satMax = 0.2, minFrac = 0.001 }) {
    const o = await pixels(src); const W = o.W; const N = W * o.H; const d = o.im.data; const seen = new Uint8Array(N); const q = [];
    const pale = (p) => { if (d[p * 4 + 3] < 20) return false; const r = d[p * 4]; const g = d[p * 4 + 1]; const b = d[p * 4 + 2]; const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); return 0.3 * r + 0.59 * g + 0.11 * b > lumMin && (mx - mn) / (mx || 1) < satMax; };
    for (let p = W + 1; p < N - W - 1; p += 1) if (pale(p) && (d[(p - 1) * 4 + 3] < 20 || d[(p + 1) * 4 + 3] < 20 || d[(p - W) * 4 + 3] < 20 || d[(p + W) * 4 + 3] < 20)) { seen[p] = 1; q.push(p); }
    let n = 0; while (q.length) { const p = q.pop(); d[p * 4 + 3] = 0; n += 1; for (const t of [p - 1, p + 1, p - W, p + W]) if (t > 0 && t < N && !seen[t] && pale(t)) { seen[t] = 1; q.push(t); } }
    o.g.putImageData(o.im, 0, 0); return { png: out(o.c), pixels: n };
  }
  // Headscarf characters: the scarf colourways are recolours of the ORIGINAL's scarf,
  // so the scarf must be the original's, not the edit's slightly different one.
  //  scarfHead: the head layer plus every original pixel of the scarf mask.
  //  scarfClean: pixels of a body that have the scarf's colour outside the mask are removed
  //  and refilled from the body's own neighbouring colours (no second scarf tone shows).
  async function scarfHead(headSrc, origSrc, maskSrc, { grow = 2 }) {
    const h = await pixels(headSrc); const o = await pixels(origSrc); const m = await pixels(maskSrc); const W = h.W; const N = W * h.H;
    const k = new Uint8Array(N); for (let p = 0; p < N; p += 1) k[p] = m.im.data[p * 4 + 3] > 40 ? 1 : 0;
    for (let i = 0; i < grow; i += 1) { const c = k.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) k[p] = 1; }
    for (let p = 0; p < N; p += 1) if (k[p] && h.im.data[p * 4 + 3] < 255 && o.im.data[p * 4 + 3] > 0) { for (let c = 0; c < 4; c += 1) h.im.data[p * 4 + c] = o.im.data[p * 4 + c]; }
    h.g.putImageData(h.im, 0, 0); return { png: out(h.c) };
  }
  async function scarfClean(bodySrc, origSrc, maskSrc, { tol = 40, grow = 3 }) {
    const b = await pixels(bodySrc); const o = await pixels(origSrc); const m = await pixels(maskSrc); const W = b.W; const N = W * b.H; const d = b.im.data;
    const k = new Uint8Array(N); let r = 0; let g2 = 0; let bb = 0; let n = 0;
    for (let p = 0; p < N; p += 1) if (m.im.data[p * 4 + 3] > 200 && o.im.data[p * 4 + 3] > 200) { k[p] = 1; r += o.im.data[p * 4]; g2 += o.im.data[p * 4 + 1]; bb += o.im.data[p * 4 + 2]; n += 1; }
    if (!n) return { png: out(b.c), pixels: 0 }; const ref = [r / n, g2 / n, bb / n];
    for (let i = 0; i < grow; i += 1) { const c = k.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) k[p] = 1; }
    // Only slivers next to the scarf are candidates (a grey tablet elsewhere is not scarf).
    const near = k.slice(); for (let i = 0; i < 8; i += 1) { const c = near.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) near[p] = 1; }
    const hole = new Uint8Array(N); let cnt = 0;
    for (let p = 0; p < N; p += 1) { if (k[p] || !near[p] || d[p * 4 + 3] < 200) continue; if (Math.hypot(d[p * 4] - ref[0], d[p * 4 + 1] - ref[1], d[p * 4 + 2] - ref[2]) < tol) { hole[p] = 1; cnt += 1; } }
    const known = new Uint8Array(N); for (let p = 0; p < N; p += 1) known[p] = d[p * 4 + 3] > 200 && !hole[p] && !k[p] ? 1 : 0;
    let left = cnt; let guard = 0;
    while (left > 0 && guard < 60) { guard += 1; const fill = [];
      for (let p = W; p < N - W; p += 1) { if (!hole[p]) continue; let c = 0; let a = 0; let e = 0; let f = 0; for (const q of [p - 1, p + 1, p - W, p + W, p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (known[q]) { c += 1; a += d[q * 4]; e += d[q * 4 + 1]; f += d[q * 4 + 2]; } if (c) fill.push([p, a / c, e / c, f / c]); }
      if (!fill.length) break; for (const [p, a, e, f] of fill) { d[p * 4] = a; d[p * 4 + 1] = e; d[p * 4 + 2] = f; hole[p] = 0; known[p] = 1; left -= 1; } }
    // Anything still unfilled (enclosed by the head layer's scarf) is dropped.
    for (let p = 0; p < N; p += 1) if (hole[p]) d[p * 4 + 3] = 0;
    b.g.putImageData(b.im, 0, 0); return { png: out(b.c), pixels: cnt };
  }
  // Mean colour of the hair: dark, low-chroma pixels of the zone above `yMax`.
  async function hairMean(src, { zone, yMax }) {
    const o = await pixels(src); const W = o.W; const d = o.im.data; let n = 0; const sum = [0, 0, 0];
    for (let y = 0; y < Math.min(o.H, yMax); y += 1) for (let x = 0; x < W; x += 1) {
      if (((x - zone.cx) / zone.rx) ** 2 + ((y - zone.cy) / zone.ry) ** 2 > 1) continue;
      const p = y * W + x; if (d[p * 4 + 3] < 230) continue; const R = d[p * 4]; const G = d[p * 4 + 1]; const B = d[p * 4 + 2];
      if (0.3 * R + 0.59 * G + 0.11 * B < 100 && Math.max(R, G, B) - Math.min(R, G, B) < 60) { sum[0] += R; sum[1] += G; sum[2] += B; n += 1; }
    }
    return n ? sum.map((v) => Math.round(v / n)) : null;
  }
  async function headSwap(origSrc, regSrc, { zone, face, neck, feather = 7, threshold = 40, hairChroma = 55, hairTo = 418, oldHairTo = 0, oldHairFade = 0, speck = 400, hairRef = null, hairTol = 60, keep = [], hairLum = 125, hairClose = 0 }) {
    const o = await pixels(origSrc); const r = await pixels(regSrc); const W = o.W; const H = o.H; const N = W * H; const od = o.im.data; const rd = r.im.data;
    const inE = (z, x, y) => ((x - z.cx) / z.rx) ** 2 + ((y - z.cy) / z.ry) ** 2 <= 1;
    const inR = (x, y) => inE(zone, x, y) || inE(face, x, y) || (neck.rx ? inE(neck, x, y) : x >= neck.x0 && x <= neck.x1 && y >= neck.y0 && y <= neck.y1);
    const reg = new Uint8Array(N); for (let p = 0; p < N; p += 1) reg[p] = inR(p % W, (p / W) | 0) ? 1 : 0;
    // Distance (up to feather) from the region, for the fading band.
    const dist = new Float32Array(N).fill(1e9); let front = []; for (let p = 0; p < N; p += 1) if (reg[p]) { dist[p] = 0; front.push(p); }
    for (let k = 1; k <= feather && front.length; k += 1) { const next = []; for (const p of front) for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && dist[q] > k) { dist[q] = k; next.push(q); } front = next; }
    // The edit's own hair below the region: changed, dark or low-chroma pixels, connected to the region.
    const hairy = (p) => { const R = rd[p * 4]; const G = rd[p * 4 + 1]; const B = rd[p * 4 + 2]; const l = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B);
      const delta = Math.hypot(od[p * 4] - R, od[p * 4 + 1] - G, od[p * 4 + 2] - B) * (od[p * 4 + 3] / 255) + (255 - od[p * 4 + 3]) * 0.9; return rd[p * 4 + 3] > 60 && l < 115 && c < hairChroma && delta > threshold; };
    // Hair material (dark, not strongly coloured) whatever changed: above
    // `hairTo` (the chin) a head's hair is followed outward from the region,
    // in the edit, so the new style stays whole past the zone (it covers what
    // is under it). Below it, only changed hair (front hair).
    const hairAt = (d, p) => { const R = d[p * 4]; const G = d[p * 4 + 1]; const B = d[p * 4 + 2]; const l = 0.3 * R + 0.59 * G + 0.11 * B; const c = Math.max(R, G, B) - Math.min(R, G, B); return d[p * 4 + 3] > 60 && l < hairLum && c < 110 && !(keep.length && keep.some((e) => (((p % W) - e.cx) / e.rx) ** 2 + ((((p / W) | 0) - e.cy) / e.ry) ** 2 <= 1)) && (!hairRef || (Math.hypot(R - hairRef[0], G - hairRef[1], B - hairRef[2]) < hairTol && R >= G - 3 && G >= B - 3 && R - B <= 45)); };
    const grow = (pred) => { const m = new Uint8Array(N); const st = []; for (let p = 0; p < N; p += 1) if (reg[p]) st.push(p);
      while (st.length) { const p = st.pop(); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !reg[q] && !m[q] && pred(q)) { m[q] = 1; st.push(q); } } return m; };
    const hair = grow((q) => ((q / W) | 0) < hairTo ? hairAt(rd, q) : hairy(q));
    // Closing: hair is one solid mass (highlights and gaps between locks join it).
    if (hairClose) {
      const dl = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) if (!c[p] && (c[p - 1] || c[p + 1] || c[p - W] || c[p + W])) a[p] = 1; } };
      const er = (a, n) => { for (let i = 0; i < n; i += 1) { const c = a.slice(); for (let p = W; p < N - W; p += 1) a[p] = c[p] && c[p - 1] && c[p + 1] && c[p - W] && c[p + W] ? 1 : 0; } };
      dl(hair, hairClose); er(hair, hairClose);
      // Closing may only add pixels the edit actually draws, never garment or skin far from hair.
      for (let p = 0; p < N; p += 1) if (hair[p] && (rd[p * 4 + 3] < 60 || reg[p])) hair[p] = 0;
    }
    // The original's hair just outside the zone, above `oldHairTo` (eye
    // level: long hair below it stays), is taken off the body, 2 px wider so
    // no light edge is left (0 = keep, for headscarves).
    let oldHair = grow((q) => ((q / W) | 0) < oldHairTo && hairAt(od, q));
    for (let i = 0; i < 2; i += 1) { const c0 = oldHair.slice(); for (let p = W; p < N - W; p += 1) if (!c0[p] && !reg[p] && ((p / W) | 0) < oldHairTo && (c0[p - 1] || c0[p + 1] || c0[p - W] || c0[p + W])) oldHair[p] = 1; }
    // Below `oldHairTo` the same hair fades in over `oldHairFade` px (no hard
    // horizontal cut where long hair carries on behind the shoulders).
    const fadeTo = oldHairTo + oldHairFade;
    const fadeHair = oldHairTo && oldHairFade ? grow((q) => ((q / W) | 0) < fadeTo && hairAt(od, q)) : new Uint8Array(N);
    // A lock that ends inside the band (a bun, a curl) goes whole: only hair
    // that carries on below the band fades.
    if (oldHairTo && oldHairFade) {
      const lab = new Int32Array(N).fill(-1); const isH = (q) => !reg[q] && ((q / W) | 0) >= oldHairTo && hairAt(od, q);
      for (let p0 = 0; p0 < N; p0 += 1) {
        if (lab[p0] >= 0 || !fadeHair[p0] || oldHair[p0] || !isH(p0)) continue;
        const comp = [p0]; lab[p0] = p0; let maxY = 0;
        for (let i = 0; i < comp.length; i += 1) { const p = comp[i]; maxY = Math.max(maxY, (p / W) | 0); for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && lab[q] < 0 && isH(q)) { lab[q] = p0; comp.push(q); } }
        if (maxY < fadeTo) for (const p of comp) oldHair[p] = 1;
      }
    }
    const [hc, hg] = canvas(W, H); const him = hg.createImageData(W, H);
    const [bc, bg] = canvas(W, H); const bim = bg.createImageData(W, H);
    for (let p = 0; p < N; p += 1) {
      let a = reg[p] || hair[p] ? 1 : dist[p] <= feather ? 1 - dist[p] / (feather + 1) : 0;
      if (a > 0 && rd[p * 4 + 3] > 0) him.data.set([rd[p * 4], rd[p * 4 + 1], rd[p * 4 + 2], Math.round(rd[p * 4 + 3] * a)], p * 4);
      const y = (p / W) | 0; const fa = fadeHair[p] && !oldHair[p] && y >= oldHairTo ? Math.min(1, (y - oldHairTo) / oldHairFade) : 1;
      if (!reg[p] && !oldHair[p]) bim.data.set([od[p * 4], od[p * 4 + 1], od[p * 4 + 2], Math.round(od[p * 4 + 3] * fa)], p * 4);
    }
    // No floating specks: opaque islands under `speck` px left on the body
    // (a bead or a wisp cut off from the old hair) are dropped.
    const seen = new Uint8Array(N);
    for (let p0 = 0; p0 < N; p0 += 1) {
      if (seen[p0] || bim.data[p0 * 4 + 3] < 6) continue;
      const comp = [p0]; seen[p0] = 1; let mass = 0;
      for (let i = 0; i < comp.length; i += 1) { const p = comp[i]; mass += bim.data[p * 4 + 3] / 255; for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < N && !seen[q] && bim.data[q * 4 + 3] >= 6) { seen[q] = 1; comp.push(q); } }
      if (mass < speck) for (const p of comp) bim.data[p * 4 + 3] = 0;
    }
    hg.putImageData(him, 0, 0); bg.putImageData(bim, 0, 0);
    return { head: out(hc), body: out(bc) };
  }
  window.AA = { outerStrip, dropTone, hueGuard, warmOnly, repaintDark, darkFill, clearBox, dropHairTone, dropFloaters, restoreSkin, dropBlue, rimLight, rimDrop, dropPocket, dropNonSkin, dropEdgeLight, scarfHead, scarfClean, dropColour, keepNeck, donorFill, medalCut, capeCut, despeckle, hairMean, solidObject, cutout, dominantSeeds, hairRecolour, hairSeeds, headSwap, regionSplit, rewardSplit, shapeMask, bigComponents, browMask, diffMask, maskBy, hatSolid, materialFilter, largestComponent, headTop, framesOnly, affine, deltaLayer, frontHair, recolorLayer, encode, edgeStats, hairInFace, applyCut, slotMask, slotLayer, compose, fillMask, closeMask, spill, analyze, keyOut, place, crop, registerEdit, protectedMask, editKit };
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
