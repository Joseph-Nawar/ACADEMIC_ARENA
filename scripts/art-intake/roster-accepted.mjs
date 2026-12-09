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
  // Elite pin: Tariq's accepted pin, transferred (roster-pin-transfer.py).
  leo: COMBINED, mira: COMBINED,
};
// Inspected and held back, with the reason.
export const HELD = {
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
export const OUTFITS = {"amani":["blazer","cardigan","hoodie"],"amara":["cardigan","denim","hoodie"],"ari":["blazer","cardigan","hoodie"],"dina":["blazer","cardigan","hoodie"],"habiba2":["blazer","cardigan","hoodie"],"hassan":["cardigan","hoodie"],"ines":["blazer","cardigan"],"jude":["denim","sweater"],"kofi":["denim","hoodie","sweater"],"leo":["denim","sweater"],"malek":["blazer","cardigan","hoodie"],"mariam":["blazer","cardigan","hoodie"],"mira":["cardigan","hoodie","sweater"],"nour2":["cardigan","hoodie","sweater"],"rami":["denim","hoodie","sweater"],"rana":["blazer","hoodie"],"salwa":["blazer","cardigan","hoodie"],"sara":["blazer","hoodie"],"tariq":["overshirt","sweater"],"tobi":[],"youssef":["denim","hoodie","sweater"],"zahra":["blazer","cardigan","hoodie"],"zein":["blazer","cardigan","hoodie"]};
// Held: these combined looks carry their own new hairstyle over the shoulders,
// so the outfit cannot be worn independently of that hairstyle.
export const OUTFITS_HELD = {
  "tobi/top.blazer": "the edit's re-rendered jaw sits off the original head: a wedge of lower face/beard shows beside the chin (needs a bespoke head alignment)",
  "tobi/top.cardigan": "the edit's re-rendered jaw sits off the original head: a wedge of lower face/beard shows beside the chin (needs a bespoke head alignment)",
  "tobi/top.hoodie": "the edit's re-rendered jaw sits off the original head: a wedge of lower face/beard shows beside the chin (needs a bespoke head alignment)",
  "jude/top.overshirt": "the look's locs fall over the shoulder",
  "leo/top.hoodie": "the look's long waves fall over the shoulders",
  "tariq/top.denim": "the look's braid falls over the shoulder",
};

// Hairstyles and headscarf styles by head swap (roster-styles.mjs): the
// style edit's head over the character's body without its head zone, with a
// feathered neck. [field, value]: hair.<style> or headwear.<scarf style>.
export const STYLES = {"amani":[["headwear","draped"],["headwear","sport"],["headwear","wrap"]],"amara":[["hair","braids"],["hair","bun"],["hair","puff"]],"ari":[["hair","afro"],["hair","cornrows"],["hair","fade"]],"dina":[["hair","bun"],["hair","wavybob"],["hair","wavylong"]],"habiba2":[["headwear","draped"],["headwear","sport"]],"hassan":[["hair","crop"],["hair","fade"]],"ines":[["hair","braids"],["hair","bun"],["hair","wavylong"]],"jude":[["hair","buzz"],["hair","locs"],["hair","wavybob"]],"kofi":[["hair","afro"],["hair","braids"],["hair","fade"]],"leo":[["hair","bun"],["hair","shag"],["hair","wavylong"]],"malek":[["hair","crop"],["hair","fade"],["hair","sidepart"]],"mariam":[["hair","bun"],["hair","wavybob"],["hair","wavylong"]],"mira":[["hair","braids"],["hair","puff"],["hair","wavylong"]],"nour2":[["hair","braids"],["hair","bun"],["hair","ponytail"]],"rami":[["hair","crop"],["hair","fade"],["hair","locs"]],"rana":[["headwear","draped"],["headwear","sport"],["headwear","wrap"]],"salwa":[["headwear","draped"],["headwear","wrap"]],"sara":[["headwear","sport"],["headwear","wrap"]],"tariq":[["hair","crop"],["hair","locs"],["hair","wavylong"]],"tobi":[["hair","cornrows"],["hair","fade"]],"youssef":[["hair","crop"],["hair","locs"],["hair","sidepart"]],"zahra":[["hair","afro"],["hair","bun"]],"zein":[["hair","crop"],["hair","fade"]]};
export const STYLES_HELD = {
  "tariq/hair.crop": "a faded remnant of his own low bun shows beside the head (removing it deeper opens a hole in the hood)",
  "tariq/hair.locs": "a faded remnant of his own low bun shows beside the head",
  "tariq/hair.wavylong": "a faded remnant of his own low bun shows beside the head",
  "jude/hair.locs": "the new locs are cut straight at chin level (auburn locs are not separable from the hoodie below the chin)",
  "leo/hair.bun": "a straight cut through the hair at the hat brim, left side",
  "kofi/hair.fade": "his own shoulder-length locs stay below the fade (reads as a different, mixed style)",
  "kofi/hair.afro": "his own locs hang below the afro (seen in the app on the podium, 2026-12-03)",
  "nour2/hair.braids": "shoulder repair (donor fill) works, but the style's own head layer leaves a ragged strand edge beside the left headphone cup",
  "nour2/hair.ponytail": "shoulder repair works, but the style's head layer leaves a ragged strand edge beside the left headphone cup",
  "mira/hair.braids": "shoulder repair works, but the style's head layer carries white headphone slivers and leaf-green remnants at the shoulder line (needs a bespoke head-layer cleanup)",
  "mira/hair.wavylong": "shoulder repair works, but the style's head layer carries white headphone slivers at the shoulder line (needs a bespoke head-layer cleanup)",
  "mira/hair.puff": "her own curls stay at the sides below the puff with a soft cut",
  "ines/hair.bun": "her own braids stay below the bun with a visible soft cut",
};

// Accessories from the accessory edits (roster-accessories.mjs): the neck
// item is the edit's changed pixels below the chin, over the character's own
// look. [field, value] (existing catalogue keys).
export const ACCESSORIES = {
  youssef: [["neck", "headphones"]], amara: [["neck", "headphones"]], tariq: [["neck", "headphones"]], kofi: [["neck", "headphones"]],
  rami: [["neck", "headphones"]], leo: [["neck", "headphones"]],
  nour2: [["neck", "lanyard"]], jude: [["neck", "lanyard"]], mira: [["neck", "lanyard"]],
};
export const ACCESSORIES_HELD = {
  "*/glasses.round": "frames extracted from the accessory edits are fragmented and stair-stepped (thin line art, small registration offsets); transfer of Omar's glasses was rejected earlier for perspective",
  "*/earrings.studs": "the studs are a few pixels each and not separable from the redrawn ears",
};

// Outfit colourways (roster-outfit-colours.mjs): six colours per accepted
// outfit, drawn over that outfit. Accepted after the contact sheet
// (docs/design/evidence/roster-intake-2026-12-03/outfit-colours.jpg).
export const OUTFIT_COLOURS = ["amara/hoodie", "dina/hoodie", "habiba2/hoodie", "hassan/hoodie", "jude/sweater", "kofi/hoodie",
  "kofi/sweater", "malek/hoodie", "mariam/hoodie", "mira/hoodie", "mira/sweater", "nour2/hoodie", "rami/denim", "rami/hoodie", "salwa/hoodie", "tariq/sweater",
  "tobi/hoodie", "youssef/denim"];
export const OUTFIT_COLOURS_HELD = {
  "ari/hoodie": "the two-tone hoodie takes the colour in patches, and the backpack and crutch cuffs pick it up",
  "zahra/hoodie": "the dark trousers and chair frame pick up speckles of the colour",
  "kofi/denim": "the denim wash is two-toned: only some seams and folds take the colour",
  "amani/hoodie": "only part of the hoodie takes the colour (tote and arm split it)",
  "amara/denim": "the sleeves keep the denim colour",
  "jude/denim": "the laptop takes the colour; the jacket barely does",
  "leo/denim": "the camera strap side keeps the denim colour",
  "nour2/sweater": "the knit leaves blotches of the old colour",
  "rami/sweater": "a patch on the chest (under the stethoscope) keeps the old colour",
  "rana/hoodie": "the tablet takes the colour",
  "sara/hoodie": "the headscarf takes the colour",
  "youssef/hoodie": "the open overshirt splits the hoodie; half keeps its colour",
  "youssef/sweater": "the left sleeve keeps the old colour",
  "zein/hoodie": "patches of the old colour remain",
  "*/blazer": "dark blazers recolour only in part",
  "*/cardigan": "cable knit recolours in patches",
};

// Hair colour x style combinations that are not offered (a bounded correction
// pass 2026-12-04 did not clear the defect): the copper tones colour part of
// the brows or the hairline. "<character>/<style or own>": [colours].
export const HAIR_COLOUR_HELD = {
  "tobi/own": ["h06", "h07"], "tobi/cornrows": ["h06", "h07"], "tobi/fade": ["h06", "h07"],
  "kofi/braids": ["h06", "h07"],
  "zahra/bun": ["h06", "h07"],
};
