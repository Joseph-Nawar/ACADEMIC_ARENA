// Original vector artwork drawn for this prototype. Everything here is
// PROVISIONAL: it illustrates reward types, it is not approved production art.
// No external assets, no inline style attributes (the page runs under the
// production Content-Security-Policy).

let uid = 0;
const id = (name) => `rise-${name}-${(uid += 1)}`;
const svg = (viewBox, body, extra = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" aria-hidden="true" focusable="false" ${extra}>${body}</svg>`;
const gradient = (name, stops, vertical = true) => `<linearGradient id="${name}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</linearGradient>`;

const INK = "#182526";
const CREAM = "#f8f2e8";
const GOLD = "#f4c856";
const CORAL = "#ef6f56";
const TEAL = "#76bbb1";

function floodlight(x, y, flip = 1) {
  const lamps = [0, 1, 2, 3].map((i) => [0, 1].map((j) => `<circle cx="${x + (i - 1.5) * 13}" cy="${y + j * 13}" r="4.6" fill="#fdf4cf"/>`).join("")).join("");
  return `<path d="M${x} ${y} L${x + flip * 150} 400 L${x + flip * 10} 400 Z" fill="#fdf4cf" opacity=".09"/><rect x="${x - 3}" y="${y + 18}" width="6" height="${300 - y}" fill="#0b1315"/><rect x="${x - 31}" y="${y - 9}" width="62" height="32" rx="4" fill="#0b1315"/>${lamps}`;
}

const track = (y, color, line) => `<path d="M-20 ${y + 130} C60 ${y - 14} 340 ${y - 14} 420 ${y + 130} Z" fill="${color}"/>
  ${[0, 24, 50].map((d) => `<path d="M${-6 + d * 1.6} ${y + 118} C${80 + d} ${y + d * 0.9} ${320 - d} ${y + d * 0.9} ${406 - d * 1.6} ${y + 118}" fill="none" stroke="${line}" stroke-width="2.4" opacity=".6"/>`).join("")}`;

const SCENES = {
  "scene.nightlaps": () => {
    const sky = id("sky");
    const stars = Array.from({ length: 34 }, (_, i) => `<circle cx="${(i * 97) % 400}" cy="${(i * 53) % 170}" r="${i % 5 === 0 ? 1.8 : 0.9}" fill="#fff" opacity=".7"/>`).join("");
    return `<defs>${gradient(sky, [[0, "#0d1a33"], [0.65, "#213a63"], [1, "#3a5f7d"]])}</defs><rect width="400" height="400" fill="url(#${sky})"/>${stars}
    <path d="M0 268 Q200 196 400 268 L400 300 L0 300Z" fill="#14233d"/>${floodlight(66, 74, 1)}${floodlight(336, 74, -1)}${track(272, "#a8483c", "#f8f2e8")}`;
  },
  "scene.sunrise": () => {
    const sky = id("sky");
    const rays = Array.from({ length: 13 }, (_, i) => `<path d="M200 250 L${200 + Math.cos(Math.PI + (i * Math.PI) / 12) * 420} ${250 + Math.sin(Math.PI + (i * Math.PI) / 12) * 420} L${200 + Math.cos(Math.PI + (i * Math.PI) / 12 + 0.11) * 420} ${250 + Math.sin(Math.PI + (i * Math.PI) / 12 + 0.11) * 420}Z" fill="#fff3c4" opacity=".28"/>`).join("");
    return `<defs>${gradient(sky, [[0, "#f08a63"], [0.55, "#f7b45c"], [1, "#fbe3a2"]])}</defs><rect width="400" height="400" fill="url(#${sky})"/>${rays}<circle cx="200" cy="250" r="74" fill="#fff0bd"/>
    <path d="M0 262 Q200 214 400 262 L400 300 L0 300Z" fill="#b4553f"/><path d="M0 280 Q200 244 400 280 L400 312 L0 312Z" fill="#7e3b33"/>${track(290, "#c8604a", "#fff4dc")}`;
  },
  "scene.summit": () => {
    const sky = id("sky");
    return `<defs>${gradient(sky, [[0, "#173f46"], [0.6, "#3f8a86"], [1, "#bfe0cf"]])}</defs><rect width="400" height="400" fill="url(#${sky})"/>
    <circle cx="306" cy="84" r="34" fill="${GOLD}"/><path d="M-20 330 L104 150 L168 232 L236 96 L420 330Z" fill="#2b5c5e"/><path d="M236 96 L204 160 L228 150 L242 172 L258 148 L282 168Z" fill="${CREAM}"/>
    <path d="M236 98 L236 50" stroke="${INK}" stroke-width="5"/><path d="M238 52 L282 62 L238 76Z" fill="${CORAL}"/><path d="M-20 400 L-20 300 Q90 244 210 318 Q310 250 420 306 L420 400Z" fill="#1c3f40"/>`;
  },
};

export function sceneArt(sceneId) {
  const draw = SCENES[sceneId];
  if (!draw) return "";
  return svg("0 0 400 400", draw(), 'preserveAspectRatio="xMidYMid slice" class="scene-art"');
}

function crest(main, accent, mark) {
  const g = id("crest");
  return `<defs>${gradient(g, [[0, "#fff3c6"], [0.45, main], [1, accent]])}</defs>
  <path d="M60 6 L108 22 V62 C108 90 88 106 60 116 C32 106 12 90 12 62 V22Z" fill="url(#${g})" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
  <path d="M60 17 L98 30 V62 C98 84 82 96 60 105 C38 96 22 84 22 62 V30Z" fill="${INK}"/>${mark}`;
}
const EMBLEMS = {
  "emblem.spark": () => crest(GOLD, "#c8892a", `<path d="M66 28 L38 66 H56 L50 94 L82 52 H64Z" fill="${GOLD}" stroke="${CREAM}" stroke-width="2" stroke-linejoin="round"/>`),
  "emblem.ridge": () => crest(TEAL, "#2f7a72", `<path d="M26 80 L47 44 L58 62 L72 34 L96 80Z" fill="${TEAL}"/><path d="M72 34 L65 50 L72 46 L79 52Z" fill="${CREAM}"/><circle cx="42" cy="38" r="7" fill="${GOLD}"/>`),
};

const FRAMES = {
  "frame.relay": () => `<rect x="6" y="6" width="108" height="108" rx="18" fill="none" stroke="${INK}" stroke-width="12"/>
    <rect x="6" y="6" width="108" height="108" rx="18" fill="none" stroke="${GOLD}" stroke-width="7"/>
    <rect x="6" y="6" width="108" height="108" rx="18" fill="none" stroke="${CORAL}" stroke-width="7" stroke-dasharray="34 62" stroke-linecap="round"/>`,
};

export const frameArt = (frameId) => (FRAMES[frameId] ? svg("0 0 120 120", FRAMES[frameId](), 'preserveAspectRatio="none" class="frame-art"') : "");

const escapeText = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function titlePlate(name) {
  return `<path d="M2 34 L18 46 L2 74 H30 V34Z M118 34 L102 46 L118 74 H90 V34Z" fill="#c8463a" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
  <rect x="14" y="32" width="92" height="44" rx="4" fill="${CREAM}" stroke="${INK}" stroke-width="4"/>
  <text x="60" y="${name.length > 9 ? 59 : 61}" text-anchor="middle" font-family="Impact, Arial Narrow, sans-serif" font-style="italic" font-size="${name.length > 9 ? 14 : 19}" fill="${INK}">${escapeText(name.toUpperCase())}</text>`;
}

function apparel(kind) {
  const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${i * 15} 0V120M0 ${i * 15}H120" stroke="#9fc6d6" stroke-width=".6" opacity=".35"/>`).join("");
  const shape = kind === "cap"
    ? `<path d="M26 74 C26 42 44 28 64 28 C86 28 98 46 98 72 Z M26 74 C14 76 6 82 4 90 C24 84 50 80 98 72 M64 28 V74 M40 40 C34 50 32 62 33 74"/><circle cx="64" cy="27" r="4"/>`
    : `<path d="M42 20 L22 32 L8 92 L28 98 L34 60 V104 H86 V60 L92 98 L112 92 L98 32 L78 20 L60 34Z M60 34 V104 M34 92 H86 M42 20 L50 12 H70 L78 20"/>`;
  return `<rect width="120" height="120" rx="10" fill="#1d3f56"/>${grid}<g fill="none" stroke="#eaf6fb" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="6 3">${shape}</g>
  <text x="60" y="115" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="9" letter-spacing="2" fill="#bfe0ee">CONCEPT</text>`;
}

export function rewardArt(reward) {
  if (reward.type === "scene") return svg("0 0 400 400", SCENES[reward.id](), 'preserveAspectRatio="xMidYMid slice"');
  if (reward.type === "emblem") return svg("0 0 120 120", EMBLEMS[reward.id]());
  if (reward.type === "frame") return svg("0 0 120 120", FRAMES[reward.id]());
  if (reward.type === "title") return svg("0 0 120 108", titlePlate(reward.name));
  return svg("0 0 120 120", apparel(reward.id === "apparel.cap" ? "cap" : "jacket"));
}

export const emblemArt = (emblemId) => (EMBLEMS[emblemId] ? svg("0 0 120 120", EMBLEMS[emblemId](), 'class="emblem-art"') : "");

export const lockIcon = () => svg("0 0 24 24", `<rect x="4" y="10" width="16" height="11" rx="2" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.6"/>`, 'class="lock-icon"');
