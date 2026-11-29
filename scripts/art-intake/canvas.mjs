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
  async function hairInFace(originalSrc, faceSpec, { zones, lumMax = 95, grow = 2 }) {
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
      const k = c.im.data[p * 4] / 255; if (!k) continue;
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
  async function recolorLayer(src, { match, target, contrast = 1 }) {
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
      M[p] = m; w += m; sl += m * l; ss += m * sat;
    }
    const meanL = sl / Math.max(1e-6, w); const meanS = ss / Math.max(1e-6, w);
    for (let p = 0; p < W * H; p += 1) {
      const m = M[p]; if (m <= 0.01) continue;
      const sat = Math.max(0, Math.min(1, ts * Math.pow(Math.max(1e-4, S[p]) / Math.max(1e-4, meanS), 0.5)));
      const l = Math.max(0, Math.min(1, tl + (L[p] - meanL) * contrast));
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
  async function deltaLayer(refSrc, registeredSrc, maskSrc, { threshold = 48, soft = 14, minIsland = 40, grow = 1, keepAlpha = true, box, fillHoles = false, require, include } = {}) {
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
  window.AA = { materialFilter, largestComponent, headTop, framesOnly, affine, deltaLayer, frontHair, recolorLayer, encode, edgeStats, hairInFace, applyCut, slotMask, slotLayer, compose, fillMask, closeMask, spill, analyze, keyOut, place, crop, registerEdit, protectedMask, editKit };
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
