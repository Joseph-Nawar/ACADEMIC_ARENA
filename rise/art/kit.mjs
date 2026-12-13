// Ascent design kit: the palette and drawing parts every Season 01 picture is
// built from. Screen-printed sports poster: flat layered planes, one hard light
// direction (upper left), atmosphere by colour rather than blur, baked grain.
export const P = Object.freeze({
  ink: "#0c1719", night: "#0b1f27", deep: "#12363d", teal: "#1f5a5e", sea: "#3c8581", mist: "#8dbcb0",
  cream: "#f6efe0", paper: "#fffdf7", gold: "#e8b24a", pale: "#f8dc94", sun: "#fff0c4",
  red: "#c4432f", rust: "#8f2f26", coral: "#e5694c", plum: "#3b2a45", dusk: "#6d4560",
});

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let serial = 0;
export const uid = (name) => `${name}${(serial += 1)}`;
const f = (n) => Math.round(n * 10) / 10;
const pts = (list) => list.map(([x, y]) => `${f(x)} ${f(y)}`).join(" L");
export const poly = (list, fill, extra = "") => `<path d="M${pts(list)}Z" fill="${fill}" ${extra}/>`;
export const rect = (x, y, w, h, fill, extra = "") => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" ${extra}/>`;
export const circle = (x, y, r, fill, extra = "") => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" ${extra}/>`;
export const line = (x1, y1, x2, y2, stroke, width, extra = "") =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${width}" ${extra}/>`;

export function gradient(stops, { x1 = 0, y1 = 0, x2 = 0, y2 = 1 } = {}) {
  const id = uid("g");
  const body = stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("");
  return { id, url: `url(#${id})`, def: `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${body}</linearGradient>` };
}
export function sky(w, h, stops) {
  const g = gradient(stops);
  return `<defs>${g.def}</defs>${rect(0, 0, w, h, g.url)}`;
}
export function glow(x, y, r, colour, opacity = 1) {
  const id = uid("r");
  return `<defs><radialGradient id="${id}"><stop offset="0" stop-color="${colour}" stop-opacity="${opacity}"/><stop offset=".45" stop-color="${colour}" stop-opacity="${opacity * 0.45}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs>${circle(x, y, r, `url(#${id})`)}`;
}
export function sunburst(x, y, length, colour, opacity, count = 18, spread = 0.07) {
  const rays = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    rays.push(poly([[x, y], [x + Math.cos(a - spread) * length, y + Math.sin(a - spread) * length], [x + Math.cos(a + spread) * length, y + Math.sin(a + spread) * length]], colour));
  }
  return `<g opacity="${opacity}">${rays.join("")}</g>`;
}
export function stars(w, h, count, seed, colour = P.cream) {
  const r = rng(seed);
  return Array.from({ length: count }, () => circle(r() * w, r() * h, r() < 0.08 ? 2.4 : 0.6 + r() * 1.1, colour, `opacity="${f(0.25 + r() * 0.7)}"`)).join("");
}
// Flat-bottomed cloud banks built from overlapping circles.
export function cloud(x, y, s, fill, opacity = 1) {
  const id = uid("c");
  const lobes = [[0, 0, 26], [34, -14, 34], [78, -20, 42], [122, -6, 30], [152, 2, 20]];
  return `<defs><clipPath id="${id}"><rect x="${x - 60 * s}" y="${y - 90 * s}" width="${280 * s}" height="${104 * s}"/></clipPath></defs><g clip-path="url(#${id})" opacity="${opacity}">${lobes.map(([dx, dy, r]) => circle(x + dx * s, y + dy * s, r * s, fill)).join("")}${rect(x - 4 * s, y - 2 * s, 160 * s, 18 * s, fill)}</g>`;
}
// A mountain range: a lit face and a shadow face on every peak.
export function range(w, base, peaks, lit, shade, floor) {
  const body = [[-40, floor], [-40, base]];
  const shadows = [];
  let previous = -40;
  peaks.forEach(([px, py], i) => {
    const next = i + 1 < peaks.length ? (px + peaks[i + 1][0]) / 2 : w + 40;
    const left = i === 0 ? previous : (peaks[i - 1][0] + px) / 2;
    const valley = base - (base - py) * 0.22;
    body.push([left, i === 0 ? base : valley], [px, py]);
    shadows.push(poly([[px, py], [next, i + 1 < peaks.length ? base - (base - peaks[i + 1][1]) * 0.22 : base], [next, floor], [px + (next - px) * 0.18, floor], [px + (next - px) * 0.36, py + (base - py) * 0.55], [px + 4, py + (base - py) * 0.3]], shade));
    previous = next;
  });
  body.push([w + 40, base], [w + 40, floor]);
  return poly(body, lit) + shadows.join("");
}
export function snowcap(x, y, s, lit, shade) {
  return poly([[x, y], [x - 46 * s, y + 52 * s], [x - 22 * s, y + 44 * s], [x - 8 * s, y + 66 * s], [x + 6 * s, y + 40 * s]], lit)
    + poly([[x, y], [x + 6 * s, y + 40 * s], [x + 20 * s, y + 62 * s], [x + 30 * s, y + 46 * s], [x + 52 * s, y + 56 * s]], shade);
}
// A tall fir in two tones; a line of them reads as forest, not as toy trees.
export function fir(x, y, h, lit, shade) {
  const w = h * 0.34;
  const tier = (top, height, width, fill, side) => poly([[x, top], [x + side * width / 2, top + height], [x, top + height * 0.9]], fill);
  return [0, 1, 2].map((i) => {
    const top = y - h + i * h * 0.22;
    const width = w * (0.55 + i * 0.25);
    return tier(top, h * 0.45, width, lit, -1) + tier(top, h * 0.45, width, shade, 1);
  }).join("") + rect(x - h * 0.015, y - h * 0.16, h * 0.03, h * 0.16, shade);
}
export function forest(x1, x2, y, h, count, seed, lit, shade, jitter = 0.3) {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => fir(x1 + ((x2 - x1) * (i + r() * 0.8)) / count, y + r() * h * 0.15, h * (1 - jitter + r() * jitter * 2), lit, shade)).join("");
}
// Stadium floodlight mast with its beam.
export function mast(x, y, height, { beam = 0, lamp = P.sun, steel = P.ink, scale = 1 } = {}) {
  const top = y - height;
  const head = [];
  for (let row = 0; row < 3; row += 1) for (let col = 0; col < 5; col += 1) head.push(circle(x + (col - 2) * 11 * scale, top + row * 10 * scale, 3.6 * scale, lamp));
  const beamShape = beam ? poly([[x - 28 * scale, top + 10], [x + 28 * scale, top + 10], [x + beam + 120 * scale, y + 60], [x + beam - 120 * scale, y + 60]], lamp, 'opacity=".09"') : "";
  const lattice = [];
  for (let at = y; at > top + 40; at -= 26) lattice.push(line(x - 7 * scale, at, x + 7 * scale, at - 26, steel, 2 * scale), line(x + 7 * scale, at, x - 7 * scale, at - 26, steel, 2 * scale));
  return beamShape + line(x - 7 * scale, y, x - 4 * scale, top + 24, steel, 3.4 * scale) + line(x + 7 * scale, y, x + 4 * scale, top + 24, steel, 3.4 * scale)
    + lattice.join("") + rect(x - 30 * scale, top - 8 * scale, 60 * scale, 36 * scale, steel, 'rx="3"') + head.join("") + glow(x, top + 10, 70 * scale, lamp, 0.5);
}
export function flag(x, y, h, colour, wave = 1) {
  return line(x, y, x, y - h, P.ink, 4) + circle(x, y - h - 3, 4, P.gold)
    + `<path d="M${x + 2} ${y - h} C${x + 24 * wave} ${y - h - 10} ${x + 40 * wave} ${y - h + 14} ${x + 66 * wave} ${y - h + 4} L${x + 60 * wave} ${y - h + 36} C${x + 40 * wave} ${y - h + 46} ${x + 22 * wave} ${y - h + 20} ${x + 2} ${y - h + 34}Z" fill="${colour}"/>`;
}
// Bunting of pennants along a sagging line.
export function pennants(x1, y1, x2, y2, sag, count, colours) {
  const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(Math.PI * t) * sag];
  const flags = Array.from({ length: count }, (_, i) => {
    const [ax, ay] = at((i + 0.2) / count);
    const [bx, by] = at((i + 0.75) / count);
    return poly([[ax, ay], [bx, by], [(ax + bx) / 2, (ay + by) / 2 + 22]], colours[i % colours.length]);
  });
  return `<path d="M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}" fill="none" stroke="${P.ink}" stroke-width="1.6"/>${flags.join("")}`;
}
// Speckled crowd, drawn inside a clipping shape.
export function crowd(shape, x, y, w, h, seed, colours, count) {
  const id = uid("cl");
  const r = rng(seed);
  const dots = Array.from({ length: count }, () => circle(x + r() * w, y + r() * h, 2.1 + r() * 1.3, colours[Math.floor(r() * colours.length)], `opacity="${f(0.55 + r() * 0.45)}"`)).join("");
  return `<defs><clipPath id="${id}">${shape}</clipPath></defs><g clip-path="url(#${id})">${dots}</g>`;
}
// Running-track lanes seen in one-point perspective towards (vx, vy).
export function lanes(vx, vy, yBottom, xLeft, xRight, count, colour, width = 5, opacity = 0.85) {
  return Array.from({ length: count + 1 }, (_, i) => {
    const bx = xLeft + ((xRight - xLeft) * i) / count;
    return line(vx + (bx - vx) * 0.04, vy + (yBottom - vy) * 0.04, bx, yBottom, colour, width, `opacity="${opacity}"`);
  }).join("");
}
export function grain(w, h, opacity = 0.13) {
  const id = uid("n");
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1.6 -0.55"/></filter><rect width="${w}" height="${h}" filter="url(#${id})" opacity="${opacity}" style="mix-blend-mode:overlay"/>`;
}
export const svgDocument = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}${grain(w, h)}</svg>`;
