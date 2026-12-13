// Flat vector cosmetics: emblems, profile frame, banner, accent and the season
// insignia. Shipped as SVG files, so no scripts, styles or external references.
import { P, poly, rect, circle, line } from "./kit.mjs";

const doc = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const linear = (id, from, to) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
const star = (cx, cy, outer, inner, points, fill, turn = 0) => poly(Array.from({ length: points * 2 }, (_, i) => {
  const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2 + turn;
  const r = i % 2 ? inner : outer;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}), fill);
const shield = "M120 14 L212 46 L212 128 C212 182 172 214 120 232 C68 214 28 182 28 128 L28 46Z";

// Ascent insignia: three rising chevrons under a summit star.
function insignia() {
  return doc(240, 240, `<circle cx="120" cy="120" r="112" fill="${P.deep}"/><circle cx="120" cy="120" r="112" fill="none" stroke="${P.gold}" stroke-width="8"/><circle cx="120" cy="120" r="96" fill="none" stroke="${P.cream}" stroke-width="2" opacity=".5"/>`
    + [0, 1, 2].map((i) => poly([[120, 92 + i * 34], [176 - i * 4, 134 + i * 34], [176 - i * 4, 154 + i * 30], [120, 114 + i * 34], [64 + i * 4, 154 + i * 30], [64 + i * 4, 134 + i * 34]], [P.gold, P.cream, P.red][i])).join("")
    + star(120, 58, 30, 12, 5, P.pale));
}

// Tier 2.
function sparkCrest() {
  return doc(240, 248, `<defs>${linear("a", "#2d7470", P.deep)}</defs><path d="${shield}" fill="url(#a)"/><path d="${shield}" fill="none" stroke="${P.cream}" stroke-width="10" stroke-linejoin="round"/>`
    + star(120, 112, 70, 22, 4, P.gold) + star(120, 112, 44, 14, 4, P.pale, Math.PI / 4) + circle(120, 112, 13, P.paper)
    + rect(72, 188, 96, 10, P.red) + rect(92, 204, 56, 8, P.gold));
}

// Tier 8: the premium crest, metal rim, summit ridge and laurel strokes.
function ridgelineCrest() {
  const leaves = [-1, 1].map((side) => Array.from({ length: 7 }, (_, i) => {
    const a = (0.62 + i * 0.13) * Math.PI;
    const x = 140 + side * Math.abs(Math.cos(a)) * 114 - (i < 2 ? side * 14 : 0);
    const y = 146 + Math.sin(a) * 120;
    return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="7" ry="20" fill="${P.gold}" transform="rotate(${side * (150 - i * 22)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }).join("")).join("");
  const body = "M140 24 L230 70 L230 176 L140 264 L50 176 L50 70Z";
  return doc(280, 290, `<defs>${linear("m", P.sun, "#b7822a")}${linear("n", "#5a3c5e", "#1d1830")}<clipPath id="c"><path d="${body}"/></clipPath></defs>${leaves}<path d="${body}" fill="url(#n)"/>`
    + `<g clip-path="url(#c)">${circle(140, 118, 40, "#f6c477")}${poly([[40, 190], [104, 116], [132, 150], [168, 96], [240, 186], [240, 280], [40, 280]], "#8a4f66")}${poly([[168, 96], [240, 186], [240, 280], [176, 280], [188, 170]], "#70405c")}${poly([[168, 96], [144, 134], [160, 128], [168, 146], [180, 126], [198, 134]], P.paper)}${poly([[40, 214], [110, 166], [170, 208], [240, 176], [240, 280], [40, 280]], P.deep)}</g>`
    + `<path d="${body}" fill="none" stroke="url(#m)" stroke-width="13" stroke-linejoin="round"/><path d="M140 44 L214 82 L214 170 L140 242 L66 170 L66 82Z" fill="none" stroke="${P.pale}" stroke-width="2.5" opacity=".8"/>`
    + star(140, 26, 24, 10, 5, P.pale) + rect(98, 236, 84, 20, P.red, 'rx="3"') + star(140, 246, 9, 4, 5, P.paper));
}

// Tier 5: a square portrait frame; the middle 156 × 156 stays clear.
function relayFrame() {
  const outer = "M28 4 H172 Q196 4 196 28 V172 Q196 196 172 196 H28 Q4 196 4 172 V28 Q4 4 28 4Z";
  const inner = "M34 22 Q22 22 22 34 V166 Q22 178 34 178 H166 Q178 178 178 166 V34 Q178 22 166 22Z";
  const chevrons = [[60, 13, 0], [140, 187, 180], [13, 140, -90], [187, 60, 90]].map(([x, y, turn]) => `<g transform="rotate(${turn} ${x} ${y})">${[0, 1, 2].map((i) => poly([[x + i * 13 - 16, y - 8], [x + i * 13 - 4, y], [x + i * 13 - 16, y + 8], [x + i * 13 - 9, y + 8], [x + i * 13 + 3, y], [x + i * 13 - 9, y - 8]], P.paper)).join("")}</g>`).join("");
  return doc(200, 200, `<path d="${outer}${inner}" fill="${P.red}" fill-rule="evenodd"/><path d="${outer}" fill="none" stroke="${P.ink}" stroke-width="3"/><path d="${inner}" fill="none" stroke="${P.gold}" stroke-width="5"/>${chevrons}`
    + [[22, 22], [178, 22], [22, 178], [178, 178]].map(([x, y]) => circle(x, y, 13, P.gold) + circle(x, y, 6, P.deep)).join(""));
}

// Tier 9: a wide championship banner; the middle is kept clear for a name.
function championBanner() {
  const body = "M10 16 H890 L852 100 L890 184 H10 L48 100Z";
  return doc(900, 200, `<defs>${linear("b", "#d25640", "#8f2f26")}</defs><path d="${body}" fill="url(#b)"/><path d="${body}" fill="none" stroke="${P.gold}" stroke-width="9" stroke-linejoin="round"/><path d="M70 34 H830 M70 166 H830" stroke="${P.pale}" stroke-width="3" opacity=".8"/>`
    + [[132, 100], [768, 100]].map(([x, y]) => circle(x, y, 44, P.deep) + circle(x, y, 44, "none", `stroke="${P.gold}" stroke-width="5"`) + poly([[x - 24, y + 18], [x - 4, y - 16], [x + 6, y - 2], [x + 14, y - 12], [x + 28, y + 18]], P.cream) + star(x, y - 24, 10, 4, 5, P.gold)).join("")
    + [-1, 1].map((side) => [0, 1, 2].map((i) => line(450 + side * (220 + i * 26), 70, 450 + side * (200 + i * 26), 130, P.pale, 6, `opacity="${0.55 - i * 0.15}"`)).join("")).join(""));
}

// Tier 7: speed strokes that sit behind the figure, clear in the middle.
function velocity() {
  const strokes = [[18, 130, 150, 7, P.gold], [4, 200, 110, 4, P.pale], [36, 262, 92, 9, P.red], [12, 330, 130, 5, P.cream], [44, 398, 84, 7, P.gold]];
  const side = (mirror) => strokes.map(([x, y, length, width, colour], i) => {
    const at = mirror ? 480 - x : x;
    const dir = mirror ? -1 : 1;
    const yy = y + (mirror ? 34 : 0);
    return poly([[at, yy], [at + dir * length, yy - width / 2 - i % 2], [at + dir * length, yy + width / 2]], colour) + circle(at + dir * (length + 12), yy, width / 2 + 1, colour);
  }).join("");
  return doc(480, 600, side(false) + side(true));
}

export const MARKS = Object.freeze([
  { id: "insignia-ascent", item: null, title: "Ascent insignia", width: 240, height: 240, draw: insignia },
  { id: "emblem-spark-crest", item: "rise.emblem.spark-crest", title: "Spark Crest", width: 240, height: 248, draw: sparkCrest },
  { id: "frame-relay", item: "rise.frame.relay", title: "Relay Frame", width: 200, height: 200, draw: relayFrame },
  { id: "accent-velocity", item: "rise.accent.velocity", title: "Velocity", width: 480, height: 600, draw: velocity },
  { id: "emblem-ridgeline-crest", item: "rise.emblem.ridgeline-crest", title: "Ridgeline Crest", width: 280, height: 290, draw: ridgelineCrest },
  { id: "banner-ascent-champion", item: "rise.banner.ascent-champion", title: "Ascent Champion", width: 900, height: 200, draw: championBanner },
]);
