// Roster items accepted for the build after visual inspection of the
// rendered result at full size and 2x (owner decision 2026-12-03: the
// rendered appearance decides; registration residuals are kept as evidence
// in docs/design/roster-intake-ledger.json). Owner visual and licence
// approval still applies to every item.
// Reward overlays: [field, value] or [field, value, overlay file] (existing
// catalogue keys only). Individual edits: varsity (top.varsity), Champion
// coat & cape (back.cape), Podium medal (neck.medal). Combined edits:
// Champion cape (back.cape), Podium medal, Elite pin (neck.elitepin).
const ALL3 = [["top", "varsity"], ["back", "cape"], ["neck", "medal"]];
const COMBINED = [["back", "cape"], ["neck", "medal"], ["neck", "elitepin"]];
export const REWARDS = {
  // Individual reward edits (all three per character).
  amani: ALL3, ari: ALL3, dina: ALL3, habiba2: ALL3, hassan: ALL3, ines: ALL3, malek: ALL3,
  mariam: ALL3, salwa: ALL3, sara: ALL3, tobi: ALL3, zahra: ALL3, zein: ALL3,
  // Rana's medal was drawn gold: shipped recoloured to silver (roster-silver.mjs).
  rana: [["top", "varsity"], ["back", "cape"], ["neck", "medal", "neck-medal.silver.png"]],
  // Combined reward edits, split with per-character regions (roster-regions.mjs).
  amara: COMBINED, jude: COMBINED, kofi: COMBINED, nour2: COMBINED, rami: COMBINED, tariq: COMBINED, youssef: COMBINED,
  leo: [["back", "cape"], ["neck", "medal"]],
  mira: [["back", "cape"], ["neck", "medal"]],
};
// Inspected and held back, with the reason.
export const HELD = {
  "leo/neck.elitepin": "the extracted badge is clipped (camera strap overlaps it)",
  "mira/neck.elitepin": "the pin region misses the badge; needs a re-annotated region",
};
// Accepted, with a note for the owner's review.
export const NOTES = {
  "zahra/top.varsity": "the source keeps the vest's high maroon collar under the varsity collar (reads as an inner layer)",
  "rana/top.varsity": "varsity patch is a letter 'A', not the laurel used elsewhere",
  "tobi/top.varsity": "a little of the original blue hood shows behind the shoulders (reads as an inner layer)",
  "ines/top.varsity": "the original hoodie's hood shows at the shoulder (reads as an inner layer)",
};

// Everyday outfits (roster-outfits.mjs): the outfit edit's body region over
// the character's own head, inspected at sheet scale and at the head and
// shoulders. top.<value> overlays (existing catalogue keys).
export const OUTFITS = {"amani":["blazer","cardigan","hoodie"],"amara":["cardigan","denim","hoodie"],"ari":["blazer","cardigan","hoodie"],"dina":["blazer","cardigan","hoodie"],"habiba2":["blazer","cardigan","hoodie"],"hassan":["cardigan","hoodie"],"ines":["blazer","cardigan"],"jude":["denim","sweater"],"kofi":["denim","hoodie","sweater"],"leo":["denim","sweater"],"malek":["blazer","cardigan","hoodie"],"mariam":["blazer","cardigan","hoodie"],"mira":["cardigan","hoodie","sweater"],"nour2":["cardigan","hoodie","sweater"],"rami":["denim","hoodie","sweater"],"rana":["blazer","hoodie"],"salwa":["blazer","cardigan","hoodie"],"sara":["blazer","hoodie"],"tariq":["overshirt","sweater"],"tobi":["blazer","cardigan","hoodie"],"youssef":["denim","hoodie","sweater"],"zahra":["blazer","cardigan","hoodie"],"zein":["blazer","cardigan","hoodie"]};
// Held: these combined looks carry their own new hairstyle over the shoulders,
// so the outfit cannot be worn independently of that hairstyle.
export const OUTFITS_HELD = {
  "jude/top.overshirt": "the look's locs fall over the shoulder",
  "leo/top.hoodie": "the look's long waves fall over the shoulders",
  "tariq/top.denim": "the look's braid falls over the shoulder",
};
