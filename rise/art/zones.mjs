// The five Circuit zones (1000 × 1000 each). Every zone keeps the middle band
// calm enough for checkpoints and fades its left, right, top and bottom edges
// into the neighbouring zone in the app.
import { P, rng, poly, rect, circle, line, gradient, sky, glow, sunburst, stars, cloud, range, snowcap, fir, forest, mast, flag, pennants, crowd, lanes, svgDocument } from "./kit.mjs";

const W = 1000;

// 1. Training grounds: early morning, mist over the warm-up track.
function training() {
  const ground = gradient([[0, "#2f7068"], [1, "#163f41"]]);
  return [
    sky(W, W, [[0, "#1c4f5a"], [0.28, "#5f9a92"], [0.46, "#f2c98b"], [0.52, "#f9e3b4"]]),
    glow(230, 455, 420, P.sun, 0.95), circle(230, 455, 74, P.sun),
    cloud(560, 190, 1.25, "#bfd8c9", 0.75), cloud(90, 130, 0.8, "#bfd8c9", 0.6), cloud(760, 300, 0.7, "#f6e3bd", 0.8),
    range(W, 505, [[110, 372], [330, 420], [560, 350], [770, 408], [930, 360]], "#5b8f88", "#48797a", 560),
    range(W, 540, [[60, 470], [260, 505], [470, 455], [700, 498], [900, 452]], "#35706b", "#285a5c", 600),
    forest(-20, 1020, 560, 92, 46, 11, "#2a6158", "#1b4747"),
    `<defs>${ground.def}</defs>`, rect(0, 548, W, 452, ground.url),
    // Clubhouse and bleachers.
    poly([[612, 468], [700, 430], [872, 430], [940, 468]], P.red), poly([[700, 430], [872, 430], [940, 468], [760, 468]], P.rust),
    rect(628, 468, 296, 86, P.cream), rect(628, 468, 296, 12, "#d8cbb0"),
    ...[0, 1, 2, 3, 4].map((i) => rect(648 + i * 54, 496, 30, 40, P.deep)), rect(760, 508, 34, 46, P.ink),
    ...[0, 1, 2, 3].map((i) => rect(52 + i * 20, 486 + i * 17, 230 - i * 12, 12, i % 2 ? "#d8cbb0" : P.cream)),
    ...[0, 1, 2, 3, 4].map((i) => line(72 + i * 46, 488, 88 + i * 46, 556, P.ink, 4)),
    mast(318, 560, 250, { lamp: "#fdf6dc", scale: 0.8 }), mast(948, 560, 270, { lamp: "#fdf6dc", scale: 0.8 }),
    // Warm-up track in perspective.
    poly([[318, 566], [690, 566], [1180, 1000], [-180, 1000]], "#a5432f"),
    poly([[318, 566], [504, 566], [500, 1000], [-180, 1000]], "#b84f37"),
    lanes(504, 500, 1000, -120, 1120, 6, P.cream, 6),
    line(64, 838, 946, 838, P.cream, 16, 'opacity=".9"'),
    // Grass infields, training cones, hurdles with long morning shadows.
    poly([[0, 610], [210, 596], [0, 790]], "#3d7d62"), poly([[1000, 604], [800, 594], [1000, 800]], "#2d6354"),
    ...[[70, 700], [120, 668], [160, 642], [868, 646], [910, 684], [952, 724]].map(([x, y]) => poly([[x, y], [x + 60, y + 16], [x + 8, y + 6]], P.ink, 'opacity=".28"') + poly([[x, y - 34], [x + 12, y + 4], [x - 12, y + 4]], P.gold) + rect(x - 6, y - 14, 12, 6, P.paper)),
    ...[[318, 760], [392, 700], [444, 654]].map(([x, y], i) => { const s = 1.3 - i * 0.28; return line(x - 46 * s, y, x - 46 * s, y - 52 * s, P.ink, 6 * s) + line(x + 46 * s, y, x + 46 * s, y - 52 * s, P.ink, 6 * s) + rect(x - 52 * s, y - 62 * s, 104 * s, 15 * s, P.paper) + rect(x - 20 * s, y - 62 * s, 40 * s, 15 * s, P.red); }),
    // Morning mist and foreground planting.
    rect(0, 540, W, 46, P.sun, 'opacity=".2"'),
    forest(-40, 150, 1014, 250, 4, 5, "#123437", "#0c2528", 0.2), forest(880, 1040, 1020, 220, 3, 6, "#123437", "#0c2528", 0.2),
  ].join("");
}

// 2. Stadium and relay arena: golden afternoon inside the bowl.
function stadium() {
  const roof = (y, fill) => `<path d="M-20 ${y + 120} Q500 ${y - 110} 1020 ${y + 120} L1020 ${y + 156} Q500 ${y - 56} -20 ${y + 156}Z" fill="${fill}"/>`;
  const bowl = `<path d="M-20 420 Q500 300 1020 420 L1020 596 Q500 520 -20 596Z"/>`;
  const trusses = [];
  for (let x = 40; x < 1000; x += 66) {
    const t = (x + 20) / 1040;
    const y = 380 * (1 - t) * (1 - t) + 2 * t * (1 - t) * 150 + 380 * t * t;
    trusses.push(line(x, y + 4, x + 26, y + 34, P.ink, 4), line(x + 26, y + 34, x + 66, y - 2, P.ink, 4), line(x + 26, y + 34, x + 26, y + 128, P.ink, 3, 'opacity=".55"'));
  }
  return [
    sky(W, W, [[0, "#27666b"], [0.25, "#8fbfb0"], [0.45, "#f7dca2"], [0.56, "#f3b766"]]),
    sunburst(770, 250, 700, P.sun, 0.16, 20), glow(770, 250, 330, P.sun, 1), circle(770, 250, 52, "#fff8e0"),
    cloud(120, 210, 1.1, "#fbe9c4", 0.85), cloud(420, 120, 0.8, "#cfe0cd", 0.8),
    mast(128, 470, 300, { lamp: "#fff6d6" }), mast(872, 470, 300, { lamp: "#fff6d6" }),
    `<path d="M-20 420 Q500 300 1020 420 L1020 640 L-20 640Z" fill="${P.deep}"/>`,
    crowd(bowl, 0, 330, 1000, 270, 21, [P.cream, P.gold, P.coral, P.mist, "#d9d2c0"], 1500),
    `<path d="M-20 470 Q500 376 1020 470 L1020 488 Q500 398 -20 488Z" fill="${P.cream}"/>`,
    `<path d="M-20 596 Q500 520 1020 596 L1020 640 L-20 640Z" fill="${P.ink}"/>`,
    roof(232, P.paper), roof(252, P.red), trusses.join(""),
    pennants(-20, 318, 500, 268, 34, 16, [P.red, P.gold, P.paper, P.sea]), pennants(500, 268, 1020, 318, 34, 16, [P.gold, P.paper, P.sea, P.red]),
    // Infield and the relay track sweeping across the foreground.
    rect(0, 632, W, 368, "#2f7157"),
    ...[0, 1, 2, 3, 4].map((i) => poly([[i * 240 - 120, 1000], [i * 240 - 20, 1000], [500 + (i - 2) * 66 + 26, 632], [500 + (i - 2) * 66 - 6, 632]], "#3a8163")),
    `<path d="M-40 690 C240 640 760 640 1040 690 L1040 900 C760 808 240 808 -40 900Z" fill="#b4462f"/>`,
    ...[0, 34, 72, 116, 166].map((d, i) => `<path d="M-40 ${706 + d} C240 ${652 + d * 0.72} 760 ${652 + d * 0.72} 1040 ${706 + d}" fill="none" stroke="${P.cream}" stroke-width="${3.5 + i * 0.8}" opacity=".9"/>`),
    // Relay exchange marks and baton stands.
    ...[[190, 752], [500, 724], [810, 752]].map(([x, y]) => poly([[x - 8, y - 56], [x + 14, y - 58], [x + 34, y + 60], [x + 6, y + 62]], P.paper, 'opacity=".9"') + circle(x + 3, y - 66, 9, P.gold)),
    flag(80, 690, 150, P.red), flag(904, 690, 150, P.gold, -1),
    // Tunnel mouth in the foreground.
    `<path d="M-40 1000 L-40 880 Q120 868 190 1000Z" fill="${P.ink}"/><path d="M1040 1000 L1040 868 Q880 878 812 1000Z" fill="${P.ink}"/>`,
  ].join("");
}

// 3. Night district: the elevated running bridge over a lit city.
function night() {
  const r = rng(31);
  const towers = (base, minH, maxH, fill, windowColour, density, seed, width) => {
    const random = rng(seed);
    const out = [];
    for (let x = -10; x < 1010;) {
      const w = width * (0.6 + random() * 0.9);
      const h = minH + random() * (maxH - minH);
      out.push(rect(x, base - h, w, h + 4, fill));
      if (random() < 0.3) out.push(rect(x + w * 0.35, base - h - 26, w * 0.3, 26, fill), line(x + w / 2, base - h - 26, x + w / 2, base - h - 60, fill, 3), circle(x + w / 2, base - h - 62, 3, P.coral));
      for (let wy = base - h + 12; wy < base - 16; wy += 18) for (let wx = x + 8; wx < x + w - 10; wx += 15) if (random() < density) out.push(rect(wx, wy, 6, 9, windowColour, `opacity="${(0.45 + random() * 0.55).toFixed(2)}"`));
      x += w + 6;
    }
    return out.join("");
  };
  const water = gradient([[0, "#143a50"], [1, "#081a26"]]);
  return [
    sky(W, W, [[0, "#071420"], [0.3, "#112f46"], [0.5, "#2a5066"], [0.6, "#7a5a6e"]]),
    stars(W, 330, 150, 33), glow(196, 190, 190, "#cfe3e8", 0.55), circle(196, 190, 52, "#eef4ec"), circle(216, 176, 46, "#112c42", 'opacity=".92"'),
    towers(590, 90, 250, "#24475c", P.pale, 0.18, 34, 58),
    towers(626, 60, 200, "#122c3c", P.gold, 0.3, 35, 74),
    `<defs>${water.def}</defs>`, rect(0, 624, W, 376, water.url),
    ...Array.from({ length: 90 }, () => { const x = r() * W; const y = 636 + r() * 130; return rect(x, y, 10 + r() * 40, 2.6, [P.gold, P.pale, P.coral, P.mist][Math.floor(r() * 4)], `opacity="${(0.18 + r() * 0.4).toFixed(2)}"`); }),
    // Arch bridge with a lit running deck.
    `<path d="M-60 900 Q500 470 1060 900" fill="none" stroke="#0a1b26" stroke-width="34"/>`,
    `<path d="M-60 900 Q500 470 1060 900" fill="none" stroke="${P.sea}" stroke-width="5"/>`,
    ...Array.from({ length: 17 }, (_, i) => { const x = 30 + i * 59; const t = (x + 60) / 1120; const y = 900 * (1 - t) ** 2 + 2 * t * (1 - t) * 470 + 900 * t ** 2; return line(x, y, x, 800, "#0a1b26", 7); }),
    rect(-10, 786, 1020, 34, "#0a1b26"), rect(-10, 786, 1020, 7, P.coral),
    ...Array.from({ length: 21 }, (_, i) => line(i * 50, 786, i * 50, 748, "#0a1b26", 4) + circle(i * 50, 746, 4.5, P.sun) + (i % 2 ? "" : glow(i * 50, 746, 34, P.gold, 0.7))),
    line(-10, 752, 1010, 752, "#0a1b26", 4),
    // Foreground avenue with light trails.
    poly([[-40, 1000], [-40, 884], [1040, 872], [1040, 1000]], "#0a1620"),
    `<path d="M-20 952 C240 916 660 932 1020 896" fill="none" stroke="${P.coral}" stroke-width="7" opacity=".9"/>`,
    `<path d="M-20 978 C240 944 700 962 1020 924" fill="none" stroke="${P.pale}" stroke-width="5" opacity=".85"/>`,
    mast(70, 884, 330, { beam: 130, steel: "#05101a", lamp: "#fff3cf" }), mast(930, 872, 340, { beam: -130, steel: "#05101a", lamp: "#fff3cf" }),
  ].join("");
}

// 4. Ridgeline: dusk on the switchback trail.
function ridge() {
  return [
    sky(W, W, [[0, "#241c38"], [0.24, "#5a3c5e"], [0.42, "#b35b5a"], [0.52, "#ec9a5c"], [0.6, "#f6c477"]]),
    stars(W, 200, 60, 44), glow(720, 520, 380, "#ffd89a", 0.95), circle(720, 522, 66, "#ffe3a8"),
    cloud(80, 250, 1.5, "#8d4d66", 0.75), cloud(590, 190, 1.0, "#73405f", 0.7), cloud(330, 340, 0.8, "#dd8a63", 0.8),
    range(W, 590, [[150, 380], [420, 470], [620, 330], [880, 440]], "#8a4f66", "#70405c", 660),
    snowcap(620, 330, 1.05, "#f7c9a0", "#c9837c"), snowcap(150, 380, 0.9, "#eab294", "#b4706f"),
    range(W, 660, [[60, 520], [290, 580], [520, 500], [760, 590], [950, 510]], "#543458", "#40284a", 730),
    range(W, 750, [[180, 620], [470, 690], [760, 610], [990, 660]], "#2f2443", "#241c36", 830),
    forest(-20, 1020, 764, 84, 40, 45, "#2a2340", "#1d1830"),
    poly([[-40, 1000], [-40, 770], [200, 736], [430, 800], [700, 752], [1040, 818], [1040, 1000]], "#1c1a31"),
    // Switchback trail with marker lamps.
    `<path d="M520 1010 C420 940 250 942 236 896 C222 850 468 862 566 826 C660 792 520 768 470 752" fill="none" stroke="#c98a5b" stroke-width="26" stroke-linecap="round"/>`,
    `<path d="M520 1010 C420 940 250 942 236 896 C222 850 468 862 566 826 C660 792 520 768 470 752" fill="none" stroke="#f3c887" stroke-width="5" stroke-dasharray="16 20"/>`,
    ...[[360, 946], [250, 884], [486, 846], [560, 800]].map(([x, y]) => line(x + 36, y, x + 36, y - 46, P.ink, 5) + circle(x + 36, y - 50, 7, P.sun) + glow(x + 36, y - 50, 40, P.gold, 0.75)),
    // Ridge camp and foreground firs.
    poly([[760, 862], [822, 800], [884, 862]], P.red), poly([[822, 800], [884, 862], [826, 862]], P.rust), poly([[810, 862], [822, 826], [836, 862]], P.ink),
    flag(892, 862, 112, P.gold),
    forest(-50, 190, 1020, 290, 4, 46, "#151529", "#0e0f1f", 0.22), forest(850, 1050, 1030, 250, 4, 47, "#151529", "#0e0f1f", 0.22),
  ].join("");
}

// 5. Championship summit: sunrise above the clouds.
function summit() {
  const cloudSea = [];
  const r = rng(52);
  for (let row = 0; row < 4; row += 1) {
    const colour = ["#f8d9a6", "#f3bf93", "#d99a92", "#a9788e"][row];
    for (let i = 0; i < 9; i += 1) cloudSea.push(cloud(-90 + i * 135 + r() * 60, 700 + row * 62 + r() * 22, 1.05 + r() * 0.5, colour, 0.97));
    cloudSea.push(rect(-20, 712 + row * 62, 1040, 66, colour));
  }
  return [
    sky(W, W, [[0, "#123a44"], [0.26, "#3f817c"], [0.45, "#f0c47c"], [0.62, "#f9e2a8"]]),
    sunburst(500, 372, 900, P.sun, 0.2, 26, 0.055), glow(500, 372, 470, P.sun, 1), circle(500, 372, 112, "#fff3cc"),
    range(W, 720, [[90, 545], [250, 610], [810, 590], [940, 520]], "#7d7a8a", "#64647a", 800),
    // The peak.
    poly([[120, 830], [350, 560], [424, 548], [500, 372], [574, 520], [652, 556], [890, 830]], "#27525a"),
    poly([[500, 372], [574, 520], [652, 556], [890, 830], [560, 830], [528, 640], [548, 560], [506, 508]], "#17373f"),
    snowcap(500, 372, 2.1, P.paper, "#e7c9a5"),
    // Stair of light up the face.
    ...Array.from({ length: 9 }, (_, i) => { const t = i / 9; const x = 402 + t * 92 + Math.sin(i * 1.9) * 26 * (1 - t); const y = 776 - t * 300; return circle(x, y, 6 - t * 2.5, P.sun) + glow(x, y, 26, P.gold, 0.8); }),
    flag(500, 380, 140, P.red), glow(500, 250, 60, P.gold, 0.7),
    cloudSea.join(""),
    // Championship arch in the foreground.
    `<path d="M196 1000 L196 866 Q500 640 804 866 L804 1000 L752 1000 L752 884 Q500 712 248 884 L248 1000Z" fill="#132f37"/>`,
    `<path d="M248 884 Q500 712 752 884" fill="none" stroke="${P.gold}" stroke-width="8"/>`,
    `<path d="M196 866 Q500 640 804 866" fill="none" stroke="${P.gold}" stroke-width="5"/>`,
    ...[0, 1, 2, 3, 4].map((i) => { const x = 380 + i * 60; return circle(x, 768 + Math.abs(i - 2) * 14, 8, P.sun); }),
    flag(150, 1010, 270, P.gold), flag(850, 1010, 270, P.red, -1),
    pennants(-20, 540, 196, 866, 30, 9, [P.red, P.paper, P.gold]), pennants(804, 866, 1020, 540, 30, 9, [P.gold, P.paper, P.red]),
  ].join("");
}

export const ZONES = Object.freeze([
  { id: "zone-training", title: "Training grounds", draw: training },
  { id: "zone-stadium", title: "Relay stadium", draw: stadium },
  { id: "zone-night", title: "Night district", draw: night },
  { id: "zone-ridge", title: "Ridgeline", draw: ridge },
  { id: "zone-summit", title: "Championship summit", draw: summit },
]);
export const zoneSvg = (zone) => svgDocument(W, W, zone.draw());
