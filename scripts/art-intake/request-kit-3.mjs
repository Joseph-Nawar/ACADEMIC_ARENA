#!/usr/bin/env node
// Artwork request 3: roster customisation, one consolidated package.
//   node scripts/art-intake/request-kit-3.mjs
// Writes art-intake/reference-package/08-roster-requests/<key>/ (original,
// per-edit masks, erased images and magenta guides) and the manifest
// docs/design/artwork-request-3.manifest.json that the request document and
// the intake tooling read. Fictional characters only.
//
// Why per-character edits: each roster character is one illustration with
// its own pose and framing. Transfers between poses were tried and rejected
// (glasses: dashed frames; garments: different geometry), so reuse is limited
// to crowns (roster-fit.mjs) and offline colourways (roster-colours.mjs).
// To keep the number of generations small, every edit carries several items
// that the intake extracts separately (disjoint regions):
//   A  rewards      Elite pin (left chest) + Podium medal (centre chest) +
//                   Champion laurel, or the Champion cape where the head is
//                   covered (headscarf, bucket hat)          → 3 reward items
//   B  accessories  glasses + stud earrings (where ears show) + headphones
//                   around the neck                           → 2–3 items
//   C, D, E         one new hairstyle (or headscarf style) + one new outfit
//                   in the same edit (hair slot and outfit slot are
//                   extracted independently)                  → 1 hair + 1 outfit
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { EYES as MEASURED } from "./roster-fit.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(root, "art-intake/reference-package/08-roster-requests");
// Iris centres not measured in roster-fit.mjs, read from gridded contact
// sheets (±5 px; the masks have generous margins).
const EYES = { ...MEASURED,
  youssef: [[175, 82], [217, 79]], amara: [[200, 90], [244, 79]], tariq: [[221, 64], [268, 57]], dina: [[200, 77], [243, 68]],
  amani: [[205, 88], [245, 80]], hassan: [[175, 56], [212, 52]], ines: [[188, 100], [237, 90]], sara: [[204, 74], [250, 73]] };

// What each character wears now (build-illustrated.mjs NATIVE) and the
// requested options. Scarf characters get headscarf styles instead of
// hairstyles and long-sleeved outfits; mobility aids and the prosthetic hand
// are always preserved.
const SCARF = ["habiba2", "salwa", "amani", "rana", "sara"];
const PLAN = {
  mariam: { hair: ["wavylong", "bun", "braids"], top: ["hoodie", "denim", "sweater"] },
  youssef: { hair: ["crop", "sidepart", "locs"], top: ["hoodie", "sweater", "denim"] },
  amara: { hair: ["puff", "braids", "bun"], top: ["hoodie", "denim", "cardigan"] },
  tariq: { hair: ["locs", "crop", "wavylong"], top: ["denim", "overshirt", "sweater"] },
  habiba2: { hair: ["sport", "draped", "turban"], top: ["cardigan", "tunic", "denim"] },
  malek: { hair: ["fade", "locs", "sidepart"], top: ["hoodie", "sweater", "denim"] },
  nour2: { hair: ["ponytail", "braids", "bun"], top: ["hoodie", "cardigan", "sweater"] },
  zein: { hair: ["curltop", "crop", "locs"], top: ["hoodie", "denim", "overshirt"] },
  kofi: { hair: ["braids", "fade", "afro"], top: ["hoodie", "denim", "sweater"] },
  salwa: { hair: ["wrap", "draped", "khimar"], top: ["hoodie", "cardigan", "tunic"] },
  dina: { hair: ["ponytail", "wavybob", "bun"], top: ["cardigan", "hoodie", "sweater"] },
  rami: { hair: ["fade", "crop", "locs"], top: ["hoodie", "sweater", "denim"] },
  amani: { hair: ["wrap", "sport", "draped"], top: ["cardigan", "hoodie", "tunic"] },
  jude: { hair: ["buzz", "wavybob", "locs"], top: ["denim", "sweater", "overshirt"] },
  zahra: { hair: ["afro", "locs", "ponytail"], top: ["hoodie", "denim", "cardigan"] },
  hassan: { hair: ["crop", "buzz", "curltop"], top: ["sweater", "denim", "hoodie"] },
  mira: { hair: ["braids", "puff", "wavylong"], top: ["hoodie", "cardigan", "sweater"] },
  tobi: { hair: ["locs", "fade", "braids"], top: ["hoodie", "denim", "sweater"] },
  rana: { hair: ["wrap", "sport", "draped"], top: ["tunic", "cardigan", "denim"] },
  leo: { hair: ["wavylong", "bun", "shag"], top: ["hoodie", "denim", "sweater"] },
  ines: { hair: ["ponytail", "locs", "bun"], top: ["denim", "sweater", "cardigan"] },
  sara: { hair: ["wrap", "sport", "turban"], top: ["hoodie", "tunic", "denim"] },
  ari: { hair: ["fade", "curltop", "locs"], top: ["hoodie", "sweater", "cardigan"] },
};
// Characters that already have a fitted laurel (roster-fit ACCEPTED) still
// get the Champion cape, so every character has a wearable Champion item that
// does not depend on the hairstyle; headscarf and hat characters get only the cape.
const LAUREL_OK = ["youssef", "tariq", "dina", "hassan", "ines", "amara"];
const AID = { zein: "the manual wheelchair", zahra: "the sporty manual wheelchair", hassan: "the walking cane", ari: "the purple forearm crutches", ines: "the prosthetic right hand", rami: "the teal behind-the-ear hearing aid" };
const LABEL = { hoodie: "a hoodie", denim: "a denim jacket", sweater: "a crew-neck sweater", cardigan: "a cable-knit cardigan", overshirt: "a utility overshirt", tunic: "a long-sleeved tunic", tee: "a T-shirt",
  wavylong: "long waves", bun: "a top bun", braids: "shoulder-length box braids", crop: "a textured crop", sidepart: "a side part", locs: "shoulder-length locs", puff: "a high puff", fade: "a taper fade",
  ponytail: "a ponytail", curltop: "a curly top with faded sides", afro: "a rounded afro", buzz: "a buzz cut", wavybob: "a wavy bob", shag: "a shoulder shag",
  sport: "a sporty one-piece hijab", draped: "a draped shawl-style hijab", turban: "a turban-style head wrap", wrap: "a wrapped hijab", khimar: "a long khimar" };
const STYLE = "Keep the exact same illustration: same character, face, expression, skin tone, pose, hands, framing, lighting, 3D cartoon rendering style and transparent background. Change only the selected (magenta) area. Do not change identity, body shape or age.";

const cv = await openCanvas();
mkdirSync(OUT, { recursive: true });
const requests = [];
for (const [key, plan] of Object.entries(PLAN)) {
  const dir = path.join(OUT, key); mkdirSync(dir, { recursive: true });
  const file = path.join(root, "assets/characters", `${key}-3d.png`);
  copyFileSync(file, path.join(dir, `${key}-3d.png`));
  const original = dataUrl(file);
  const [[x1, y1], [x2, y2]] = EYES[key];
  const d = Math.hypot(x2 - x1, y2 - y1); const mx = (x1 + x2) / 2; const my = (y1 + y2) / 2;
  const face = { cx: mx, cy: my + 0.38 * d, rx: 1.1 * d, ry: 1.12 * d }; const chin = face.cy + face.ry;
  const scarf = SCARF.includes(key);
  const aid = AID[key] ? ` Preserve ${AID[key]} exactly.` : "";
  const masks = {
    // Rewards: the shoulders and chest (wide enough for a cape at both sides),
    // plus the head top only where a laurel is requested.
    rewards: { add: [...(LAUREL_OK.includes(key) && !scarf ? [{ x0: mx - 2.6 * d, y0: 0, x1: mx + 2.6 * d, y1: my - 0.55 * d }] : []), { x0: Math.max(0, mx - 5 * d), y0: chin - 0.2 * d, x1: Math.min(417, mx + 5 * d), y1: Math.min(417, chin + 5 * d) }], sub: [face] },
    accessories: { add: [{ cx: face.cx, cy: face.cy, rx: face.rx * 1.6, ry: face.ry * 1.25 }, { x0: mx - 1.6 * d, y0: chin - 0.3 * d, x1: mx + 1.6 * d, y1: chin + 1.4 * d }], sub: [] },
    look: { add: [{ x0: 0, y0: 0, x1: 417, y1: 417 }], sub: [face] },
  };
  for (const [name, spec] of Object.entries(masks)) {
    const mask = await cv.call("shapeMask", 418, 418, { ...spec, figureSrc: original, pad: name === "accessories" ? 10 : 30 });
    writeDataUrl(path.join(dir, `${key}-3d.${name}.edit-mask.png`), mask);
    const { hole, guide } = await cv.call("editKit", original, mask);
    writeDataUrl(path.join(dir, `${key}-3d.${name}.erased.png`), hole);
    writeDataUrl(path.join(dir, `${key}-3d.${name}.guide.png`), guide);
  }
  const champion = scarf || key === "leo" ? "cape" : LAUREL_OK.includes(key) ? "laurel+cape" : "cape";
  const championText = champion === "laurel+cape"
    ? "a gold Champion's laurel wreath resting on the head (two leafy branches meeting at the front), and a crimson Champion cape with gold trim hanging behind the shoulders"
    : "a crimson Champion cape with gold trim hanging behind the shoulders and visible at both sides";
  requests.push({ phase: 1, character: key, edit: "A", file: `${key}-3d__rewards__v01.png`, mask: `${key}/${key}-3d.rewards.guide.png`, reference: `${key}/${key}-3d.png`,
    catalogue: ["neck.elitepin", "neck.medal", ...(champion === "laurel+cape" ? ["headwear.laurel", "back.cape"] : ["back.cape"])],
    layers: "back (cape) under the figure; neck items over the outfit; laurel above the hair",
    compatibility: "every outfit drawn for this character; pin and medal never overlap; the cape stays behind the arms",
    prompt: `${STYLE}${aid} Add three achievement items: (1) a small round navy-and-gold Elite pin on the upper left chest of the outfit${scarf ? ", below the headscarf" : ""}; (2) a silver Podium medal on a navy ribbon hanging at the centre of the chest${scarf ? " over the headscarf drape" : ""}, clearly apart from the pin; (3) ${championText}. Keep everything else identical.` });
  const accItems = scarf ? ["glasses.round", "neck.headphones"] : ["glasses.round", "earrings.studs", "neck.headphones"];
  const hasGlasses = ["youssef", "dina", "hassan", "sara"].includes(key); const hasPhones = ["nour2", "mira", "jude"].includes(key);
  const acc = accItems.map((k) => (k === "glasses.round" && hasGlasses ? "glasses.square" : k === "neck.headphones" && hasPhones ? "neck.lanyard" : k));
  requests.push({ phase: 2, character: key, edit: "B", file: `${key}-3d__accessories__v01.png`, mask: `${key}/${key}-3d.accessories.guide.png`, reference: `${key}/${key}-3d.png`,
    catalogue: acc, layers: "earrings over the face; glasses over the face and hair; headphones over the outfit",
    compatibility: "independent of hair and outfit; glasses must fit this face's own head turn",
    prompt: `${STYLE}${aid} Add: ${acc.map((k) => ({ "glasses.round": "thin black round glasses fitted to this face and head turn", "glasses.square": "replace the current glasses with thick black square frames fitted to this face", "earrings.studs": "small silver stud earrings on both visible ears", "neck.headphones": `black over-ear headphones resting around the neck${scarf ? " over the headscarf" : ""}`, "neck.lanyard": "a navy university lanyard around the neck" }[k])).join("; ")}. Keep everything else identical.` });
  plan.hair.forEach((hair, i) => {
    const top = plan.top[i];
    requests.push({ phase: 3, character: key, edit: "CDE"[i], file: `${key}-3d__${scarf ? "scarf" : "hair"}-${hair}--top-${top}__v01.png`, mask: `${key}/${key}-3d.look.guide.png`, reference: `${key}/${key}-3d.png`,
      catalogue: [scarf ? `headwear.${hair}` : `hair.${hair}`, `top.${top}`],
      layers: scarf ? "outfit, then headscarf (over the outfit at the neck), then face" : "outfit, hair, face; hair falling over the shoulders is drawn over the outfit",
      compatibility: scarf ? "headscarf colourways (6) and outfit colourways (6) are made offline" : "hair colours (8) and outfit colourways (6) are made offline; brimmed hats only if the style is not big",
      prompt: `${STYLE}${aid} Change ${scarf ? `the headscarf to ${LABEL[hair]} (full coverage of the hair and neck, as now)` : `the hairstyle to ${LABEL[hair]} in the same natural hair colour and texture family`} and the outfit to ${LABEL[top]}${scarf ? " with long sleeves and a modest fit" : ""}, keeping the same bag straps, accessories and hands. The face area must not change.` });
  });
}
await cv.close();
const manifest = { request: 3, date: "2026-11-29", fictional: true, package: "art-intake/reference-package/08-roster-requests", generations: requests.length,
  phases: { 1: "rewards (Elite pin, Podium medal, Champion cape/laurel) for all 23", 2: "accessories for all 23", 3: "three hair (or headscarf) + outfit edits each" }, requests };
writeFileSync(path.join(root, "docs/design/artwork-request-3.manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(path.join(OUT, "README.md"), "Artwork request 3 (docs/design/artwork-request-3.md). For each request: upload <key>/<key>-3d.png to the ChatGPT image editor, paint the selection over the magenta area of the named *.guide.png, paste the prompt from the manifest, and save the result under the exact file name. *.edit-mask.png and *.erased.png are for the intake tool.\n");
console.log(`${requests.length} requests → ${path.relative(root, OUT)}`);
