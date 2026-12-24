// The Circuit's illustrated world: original vector scenery around one route
// with ten checkpoints. Geometry only; progress and rewards come from the view.
const INK = "#182526";

export const ROUTES = {
  wide: {
    width: 2000, height: 620,
    points: [[80, 520], [270, 438], [430, 290], [620, 262], [790, 420], [990, 478], [1130, 330], [1290, 214], [1490, 282], [1650, 420], [1846, 196]],
  },
  tall: {
    width: 390, height: 1650,
    points: [[60, 160], [270, 280], [128, 420], [96, 570], [272, 680], [286, 830], [120, 930], [96, 1080], [268, 1180], [250, 1340], [150, 1510]],
  },
};

// Catmull-Rom through the points, as one cubic segment per leg.
export function segments(points) {
  return points.slice(1).map((end, i) => {
    const [p0, p1, p2, p3] = [points[i - 1] ?? points[i], points[i], end, points[i + 2] ?? end];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    return `C${c1.map(Math.round)} ${c2.map(Math.round)} ${p2}`;
  });
}

const shadow = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx * 0.22}" fill="${INK}" opacity=".13"/>`;
const tree = (x, y, s = 1, fill = "#4f9a86") => `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 2, 24)}<rect x="-4" y="-18" width="8" height="20" fill="#7a5a43"/><path d="M0-66C28-52 34-18 0-14C-34-18-28-52 0-66Z" fill="${fill}" stroke="${INK}" stroke-width="3"/></g>`;
const flag = (x, y, fill) => `<path d="M${x} ${y}v-46" stroke="${INK}" stroke-width="4"/><path d="M${x + 2} ${y - 46}l30 9-30 11z" fill="${fill}" stroke="${INK}" stroke-width="2.5"/>`;

const LANDMARKS = {
  gate: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 2, 62)}<path d="M-52 0V-74H-34V0M34 0V-74H52V0" fill="#fffdf7" stroke="${INK}" stroke-width="3"/><path d="M-64-74H64V-104Q0-124 -64-104Z" fill="#ef6f56" stroke="${INK}" stroke-width="3"/><text y="-84" text-anchor="middle" font-family="Impact, sans-serif" font-size="22" fill="#fffdf7">START</text></g>`,
  library: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 2, 84)}<rect x="-72" y="-70" width="144" height="70" fill="#fffdf7" stroke="${INK}" stroke-width="3"/><path d="M-84-70L0-122L84-70Z" fill="#d5a079" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>${[-50, -24, 4, 30].map((c) => `<rect x="${c}" y="-60" width="16" height="60" fill="#f8f2e8" stroke="${INK}" stroke-width="2.5"/>`).join("")}<circle cy="-90" r="10" fill="#f4c856" stroke="${INK}" stroke-width="2.5"/></g>`,
  lab: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 2, 70)}<rect x="-58" y="-48" width="116" height="48" fill="#76bbb1" stroke="${INK}" stroke-width="3"/><path d="M-44-48C-44-110 44-110 44-48Z" fill="#fffdf7" stroke="${INK}" stroke-width="3"/><path d="M6-92L36-124" stroke="${INK}" stroke-width="11" stroke-linecap="round"/><path d="M6-92L36-124" stroke="#f4c856" stroke-width="5" stroke-linecap="round"/>${[-42, -10, 22].map((c) => `<rect x="${c}" y="-34" width="20" height="20" fill="#f4c856" stroke="${INK}" stroke-width="2.5"/>`).join("")}</g>`,
  stadium: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 8, 104)}<ellipse cy="-30" rx="96" ry="44" fill="#ef6f56" stroke="${INK}" stroke-width="3"/><ellipse cy="-36" rx="68" ry="27" fill="#a7b29b" stroke="${INK}" stroke-width="3"/><ellipse cy="-36" rx="40" ry="14" fill="#76bbb1" stroke="#fffdf7" stroke-width="3"/>${flag(-86, -44, "#f4c856")}${flag(70, -58, "#fffdf7")}</g>`,
  workshop: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 2, 66)}<path d="M-56 0V-56L-18-84V-56L20-84V-56L56-84V0Z" fill="#f4c856" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><rect x="-14" y="-32" width="28" height="32" fill="${INK}"/><rect x="34" y="-110" width="14" height="34" fill="#d5a079" stroke="${INK}" stroke-width="3"/></g>`,
  summit: (x, y) => `<g transform="translate(${x} ${y})">${shadow(0, 4, 150)}<path d="M-150 0L-30-170L14-112L52-150L150 0Z" fill="#2f6f70" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M-30-170L-58-130L-32-140L-16-118L4-126Z" fill="#fffdf7" stroke="${INK}" stroke-width="2.5"/>${flag(-30, -170, "#ef6f56")}</g>`,
  lake: (x, y) => `<g transform="translate(${x} ${y})"><path d="M-110 6C-96-34-20-40 30-28C92-32 132 4 96 30C60 56-10 34-58 46C-108 52-124 34-110 6Z" fill="#a9d8d2" stroke="${INK}" stroke-width="3"/><path d="M-62 4q14-9 28 0t28 0M20 22q12-8 24 0t24 0" fill="none" stroke="#fffdf7" stroke-width="4" stroke-linecap="round"/></g>`,
};

export function worldSvg(layout) {
  const route = ROUTES[layout];
  const { width, height, points } = route;
  const wide = layout === "wide";
  const legs = segments(points);
  const d = `M${points[0]} ${legs.join(" ")}`;
  const marks = wide
    ? [["gate", 100, 462], ["library", 366, 206], ["lake", 520, 500], ["lab", 720, 214], ["workshop", 920, 364], ["stadium", 1190, 540], ["library", 1440, 190], ["lake", 1500, 500], ["lab", 1730, 540], ["summit", 1870, 170]]
    : [["gate", 250, 138], ["library", 82, 322], ["lake", 270, 510], ["lab", 88, 750], ["workshop", 300, 1005], ["stadium", 112, 1270], ["lake", 120, 1390], ["summit", 250, 1630]];
  const trees = wide
    ? [[190, 300], [230, 320], [200, 580], [330, 560], [690, 560], [735, 580], [880, 160], [930, 180], [1060, 590], [1370, 420], [1410, 440], [1580, 180], [1620, 205], [1930, 420], [1960, 440], [480, 130], [1100, 140]]
    : [[40, 280], [350, 390], [330, 420], [40, 650], [70, 670], [350, 610], [200, 780], [40, 840], [350, 920], [180, 1030], [40, 1190], [350, 1280], [60, 1590], [30, 1560]];
  const hills = wide
    ? "M0 150C160 60 320 130 470 96C660 54 780 120 960 82C1180 36 1330 118 1540 76C1720 40 1880 90 2000 60V0H0Z"
    : "M0 0H390V30C300 70 200 20 110 52C60 66 20 44 0 56Z";
  return `<svg class="cir-world cir-world-${layout}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
    <defs><pattern id="cir-dots-${layout}" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.6" fill="#7c9a8c" opacity=".35"/></pattern></defs>
    <rect width="${width}" height="${height}" fill="#dcead6"/><rect width="${width}" height="${height}" fill="url(#cir-dots-${layout})"/>
    <path d="${hills}" fill="#bfe0d5"/>
    ${trees.map(([x, y], i) => tree(x, y, i % 3 === 0 ? 1.15 : 0.85, i % 2 ? "#4f9a86" : "#7aae7a")).join("")}
    ${marks.map(([kind, x, y]) => LANDMARKS[kind](x, y)).join("")}
    <path d="${d}" fill="none" stroke="${INK}" stroke-width="44" stroke-linecap="round" opacity=".12" transform="translate(0 7)"/>
    <path d="${d}" fill="none" stroke="${INK}" stroke-width="42" stroke-linecap="round"/>
    <path class="cir-road" d="${d}" fill="none" stroke="#f8f2e8" stroke-width="34" stroke-linecap="round"/>
    <path class="cir-lit" d="${d}" fill="none" stroke="#f4c856" stroke-width="34" stroke-linecap="round"/>
    <path class="cir-lane" d="${d}" fill="none" stroke="${INK}" stroke-width="3" stroke-dasharray="2 16" stroke-linecap="round" opacity=".55"/>
  </svg>`;
}

// Path length at each checkpoint, so a fractional position maps onto the road.
export function legLengths(svg, layout) {
  const { points } = ROUTES[layout];
  const legs = segments(points);
  const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.append(probe);
  const lengths = points.map((_, i) => {
    if (!i) return 0;
    probe.setAttribute("d", `M${points[0]} ${legs.slice(0, i).join(" ")}`);
    return probe.getTotalLength();
  });
  probe.remove();
  return lengths;
}
