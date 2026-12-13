// Character environments (960 × 1200, 4:5). The character stands centred with
// feet near y = 1110, so the middle column stays calm and darker or lighter than
// a figure, and the detail lives at the sides and in the sky.
import { P, rng, poly, rect, circle, line, gradient, sky, glow, sunburst, stars, cloud, range, snowcap, forest, mast, flag, pennants, crowd, lanes, svgDocument } from "./kit.mjs";

const W = 960;
const H = 1200;

function lightPool(colour, opacity = 0.55) {
  return `<ellipse cx="480" cy="1118" rx="250" ry="42" fill="${colour}" opacity="${opacity}"/><ellipse cx="480" cy="1120" rx="150" ry="22" fill="${P.ink}" opacity=".28"/>`;
}

// Shown before any environment is owned: the same club, quiet and early.
function warmUp() {
  const floor = gradient([[0, "#27585a"], [1, "#132f33"]]);
  return [
    sky(W, H, [[0, "#143840"], [0.45, "#3c7773"], [0.62, "#b9cdb2"], [0.66, "#dfdcc0"]]),
    glow(480, 700, 440, "#f4ecc8", 0.55),
    cloud(80, 220, 1.1, "#74a69c", 0.5), cloud(650, 330, 0.9, "#8fbbae", 0.5),
    range(W, 790, [[120, 660], [350, 720], [620, 650], [850, 700]], "#447975", "#376867", 850),
    forest(-20, 980, 826, 90, 40, 61, "#285a55", "#1d4746"),
    `<defs>${floor.def}</defs>`, rect(0, 812, W, 388, floor.url),
    poly([[360, 830], [600, 830], [1080, 1200], [-120, 1200]], "#7d4438"),
    lanes(480, 770, 1200, -80, 1040, 6, "#d8cbb0", 5, 0.6),
    mast(88, 830, 330, { lamp: "#e8e4c8" }), mast(872, 830, 330, { lamp: "#e8e4c8" }),
    lightPool("#f4ecc8", 0.3),
  ].join("");
}

// Tier 3: a floodlit track with the city beyond.
function nightLaps() {
  const towers = (base, minH, maxH, fill, window, density, seed, width) => {
    const r = rng(seed);
    const out = [];
    for (let x = -10; x < 970;) {
      const w = width * (0.6 + r() * 0.9);
      const h = minH + r() * (maxH - minH);
      out.push(rect(x, base - h, w, h + 4, fill));
      for (let wy = base - h + 12; wy < base - 14; wy += 20) for (let wx = x + 8; wx < x + w - 10; wx += 16) if (r() < density) out.push(rect(wx, wy, 6, 10, window, `opacity="${(0.4 + r() * 0.6).toFixed(2)}"`));
      x += w + 7;
    }
    return out.join("");
  };
  return [
    sky(W, H, [[0, "#06111c"], [0.4, "#112f46"], [0.6, "#2b4f66"], [0.67, "#806072"]]),
    stars(W, 520, 190, 71), glow(770, 180, 190, "#cfe3e8", 0.5), circle(770, 180, 44, "#eef4ec"), circle(788, 166, 40, "#0c1f30", 'opacity=".93"'),
    towers(790, 90, 290, "#244459", P.pale, 0.17, 72, 62),
    towers(826, 40, 190, "#112a39", P.gold, 0.28, 73, 80),
    mast(104, 850, 520, { beam: 230, steel: "#040d16", lamp: "#fff3cf", scale: 1.25 }), mast(856, 850, 520, { beam: -230, steel: "#040d16", lamp: "#fff3cf", scale: 1.25 }),
    rect(0, 810, W, 390, "#0d2027"),
    rect(0, 806, W, 14, P.sea), rect(0, 820, W, 30, "#0a1a24"),
    poly([[330, 850], [630, 850], [1180, 1200], [-220, 1200]], "#7c2f2b"),
    poly([[330, 850], [480, 850], [470, 1200], [-220, 1200]], "#8d3930"),
    lanes(480, 790, 1200, -170, 1130, 6, "#f0dfc0", 5, 0.75),
    `<path d="M-20 1176 C240 1130 720 1160 980 1096" fill="none" stroke="${P.coral}" stroke-width="7" opacity=".85"/>`,
    `<path d="M-20 1200 C260 1160 760 1180 980 1128" fill="none" stroke="${P.pale}" stroke-width="5" opacity=".8"/>`,
    lightPool("#fff3cf", 0.34),
  ].join("");
}

// Tier 6: first light inside an empty, waiting stadium.
function sunriseStadium() {
  const bowl = `<path d="M-20 650 Q480 520 980 650 L980 850 Q480 790 -20 850Z"/>`;
  return [
    sky(W, H, [[0, "#1e525e"], [0.3, "#6aa79d"], [0.48, "#f5d79a"], [0.62, "#f0a35f"]]),
    sunburst(480, 640, 900, P.sun, 0.17, 24, 0.06), glow(480, 640, 420, P.sun, 1), circle(480, 640, 112, "#fff4cf"),
    cloud(40, 250, 1.35, "#e9b58a", 0.8), cloud(640, 190, 1.0, "#f4d3a0", 0.8), cloud(520, 400, 0.6, "#fbe7bd", 0.9),
    mast(92, 700, 440, { lamp: "#fff6d6", scale: 1.15 }), mast(868, 700, 440, { lamp: "#fff6d6", scale: 1.15 }),
    `<path d="M-20 650 Q480 520 980 650 L980 900 L-20 900Z" fill="${P.deep}"/>`,
    crowd(bowl, 0, 540, 960, 320, 74, [P.cream, P.gold, P.coral, P.mist, "#c9c4b0"], 900),
    `<path d="M-20 704 Q480 600 980 704 L980 724 Q480 622 -20 724Z" fill="${P.cream}"/>`,
    `<path d="M-20 846 Q480 786 980 846 L980 884 L-20 884Z" fill="${P.ink}"/>`,
    pennants(-20, 540, 320, 470, 40, 11, [P.red, P.gold, P.paper]), pennants(640, 470, 980, 540, 40, 11, [P.gold, P.paper, P.red]),
    rect(0, 876, W, 324, "#2c6b53"),
    ...[0, 1, 2, 3].map((i) => poly([[i * 300 - 130, 1200], [i * 300 + 20, 1200], [480 + (i - 1.5) * 90 + 34, 876], [480 + (i - 1.5) * 90 - 10, 876]], "#377c60")),
    poly([[356, 884], [604, 884], [1010, 1200], [-50, 1200]], "#b4462f"),
    lanes(480, 830, 1200, -20, 980, 5, P.cream, 5, 0.85),
    flag(74, 940, 190, P.red), flag(820, 940, 190, P.gold),
    lightPool("#ffe9b0", 0.55),
  ].join("");
}

// Tier 10: the top of the season, above the clouds, inside the championship arch.
function theSummit() {
  const r = rng(75);
  const sea = [];
  for (let row = 0; row < 4; row += 1) {
    const colour = ["#f9dcaa", "#f2bd92", "#d59892", "#a2738c"][row];
    for (let i = 0; i < 9; i += 1) sea.push(cloud(-110 + i * 130 + r() * 60, 872 + row * 66 + r() * 22, 1.1 + r() * 0.55, colour, 0.98));
    sea.push(rect(-20, 882 + row * 66, 1000, 72, colour));
  }
  const steps = [0, 1, 2, 3].map((i) => rect(250 - i * 46, 1084 + i * 30, 460 + i * 92, 32, i % 2 ? "#173b43" : "#1f4a51") + rect(250 - i * 46, 1084 + i * 30, 460 + i * 92, 5, P.gold)).join("");
  return [
    sky(W, H, [[0, "#0d2b36"], [0.24, "#2d6a6c"], [0.46, "#d9a86c"], [0.66, "#f9e2a8"]]),
    stars(W, 260, 70, 76),
    sunburst(480, 560, 1200, P.sun, 0.2, 28, 0.05), glow(480, 560, 560, P.sun, 1), circle(480, 560, 190, "#fff3cc"), circle(480, 560, 236, "none", `stroke="${P.sun}" stroke-width="3" opacity=".55"`),
    range(W, 890, [[60, 690], [230, 780], [730, 760], [900, 660]], "#6f6f85", "#565a72", 960),
    poly([[-60, 960], [130, 760], [210, 780], [300, 660], [380, 800], [470, 960]], "#2a545c"), poly([[300, 660], [380, 800], [470, 960], [340, 960], [318, 790]], "#193a42"), snowcap(300, 660, 1.1, P.paper, "#e7c9a5"),
    poly([[520, 960], [620, 800], [700, 690], [780, 790], [1040, 960]], "#2a545c"), poly([[700, 690], [780, 790], [1040, 960], [760, 960], [718, 800]], "#193a42"), snowcap(700, 690, 1.0, P.paper, "#e7c9a5"),
    sea.join(""),
    // Arch and banners.
    `<path d="M70 1120 L70 610 Q480 60 890 610 L890 1120 L838 1120 L838 626 Q480 154 122 626 L122 1120Z" fill="#102d35"/>`,
    `<path d="M122 626 Q480 154 838 626" fill="none" stroke="${P.gold}" stroke-width="9"/>`,
    `<path d="M70 610 Q480 60 890 610" fill="none" stroke="${P.gold}" stroke-width="5"/>`,
    ...Array.from({ length: 11 }, (_, i) => { const t = (i + 1) / 12; const x = 96 * (1 - t) ** 2 + 2 * t * (1 - t) * 480 + 864 * t ** 2; const y = 618 * (1 - t) ** 2 + 2 * t * (1 - t) * 108 + 618 * t ** 2; return circle(x, y, 6, P.sun) + glow(x, y, 24, P.gold, 0.8); }),
    ...[96, 864].map((x, i) => poly([[x - 56, 640], [x + 56, 640], [x + 56, 900], [x, 862], [x - 56, 900]], i ? P.red : P.red) + poly([[x, 690], [x + 26, 750], [x, 736], [x - 26, 750]], P.pale) + rect(x - 62, 628, 124, 16, P.gold, 'rx="4"')),
    steps,
    flag(176, 1096, 210, P.gold), flag(724, 1096, 210, P.gold),
    ...Array.from({ length: 70 }, () => { const x = r() * W; const y = 120 + r() * 760; return rect(x, y, 7, 12, [P.gold, P.paper, P.coral, P.pale][Math.floor(r() * 4)], `opacity="${(0.35 + r() * 0.5).toFixed(2)}" transform="rotate(${Math.round(r() * 90 - 45)} ${Math.round(x)} ${Math.round(y)})"`); }),
    lightPool("#ffe9b0", 0.5),
  ].join("");
}

export const SCENES = Object.freeze([
  { id: "scene-warm-up", item: null, title: "Warm-up ground", draw: warmUp },
  { id: "scene-night-laps", item: "rise.scene.night-laps", title: "Night Laps", draw: nightLaps },
  { id: "scene-sunrise-stadium", item: "rise.scene.sunrise-stadium", title: "Sunrise Stadium", draw: sunriseStadium },
  { id: "scene-the-summit", item: "rise.scene.the-summit", title: "The Summit", draw: theSummit },
]);
export const sceneSvg = (scene) => svgDocument(W, H, scene.draw());
