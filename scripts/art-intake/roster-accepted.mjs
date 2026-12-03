// Roster items accepted for the build after registration (<= 15) and visual
// inspection at full size and 2x (docs/design/roster-intake-progress.md).
// Every item remains subject to owner visual and licence approval.
// Reward overlays: field, value (existing catalogue keys only).
export const REWARDS = {
  amani: [["back", "cape"]],
  dina: [["top", "varsity"], ["back", "cape"], ["neck", "medal"]],
  habiba2: [["top", "varsity"], ["back", "cape"], ["neck", "medal"]],
  rana: [["top", "varsity"], ["back", "cape"]],
  sara: [["neck", "medal"]],
  zahra: [["top", "varsity"], ["back", "cape"], ["neck", "medal"]],
  zein: [["top", "varsity"], ["back", "cape"], ["neck", "medal"]],
};
// Inspected and held back, with the reason.
export const HELD = {
  "rana/neck.medal": "medal drawn gold, not silver: reads as a Champion item; owner review",
};
// Accepted, with a note for the owner's review.
export const NOTES = {
  "zahra/top.varsity": "the source keeps the vest's high maroon collar behind the varsity collar",
  "rana/top.varsity": "varsity patch is a letter 'A', not the laurel used elsewhere",
};
