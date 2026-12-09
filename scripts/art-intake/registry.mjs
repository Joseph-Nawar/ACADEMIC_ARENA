// OFFLINE artwork intake: the candidate registry and its rules (pure, no I/O
// beyond what the caller passes in). Candidates live in the git-ignored
// art-intake/ workspace until the owner approves them; registering a
// candidate never touches the production allowlists or migrations. Promotion
// is a separate, reviewed PR (see docs/design/artwork-integration-spec.md).

// The original production cast (the baseline that edits are registered to).
export const PRODUCTION_KEYS = Object.freeze(["omar", "mariam", "youssef", "amara", "tariq", "habiba2", "malek", "nour2", "zein"]);

// Delivery geometry, measured from the production art (scripts/art-intake/measure.mjs).
export const FAMILIES = Object.freeze({
  ink: Object.freeze({
    suffix: "-ink.png", height: 840, minAspect: 0.6, maxAspect: 0.85, topMargin: 0.008, maxKb: 800,
    // Portrait window as fractions of the figure height: centre below the figure top, and size.
    portrait: Object.freeze({ cy: 0.2, size: 0.5 }), face: Object.freeze({ suffix: "-face.png", size: 256, maxKb: 150 }),
  }),
  cartoon3d: Object.freeze({
    suffix: "-3d.png", width: 418, height: 418, topMargin: 0.024, maxKb: 400,
    // Production 3D portraits are a fixed crop of the 418 square (create_3d_assets.py:
    // box 78,14 to 340,276); new art keeps that window, centred on the head column.
    portrait: Object.freeze({ fixed: Object.freeze({ cy: 145, size: 262 }) }), face: Object.freeze({ suffix: "-3d-face.jpg", size: 180, maxKb: 40, backdrop: "#FBEBDC", quality: 0.86 }),
  }),
});

// Minimum source sizes for a clean downscale (≈1.2× the delivery height).
export const MIN_SOURCE_FIGURE_HEIGHT = Object.freeze({ ink: 1000, cartoon3d: 500 });

const IDENTITY_WORDS = /\b(male|female|man|woman|boy|girl|hijab|muslim|christian|jewish|black|white|arab|african|asian|latin[ao]?|religio|ethnic|skin|disabled|wheelchair|deaf|blind|gay|trans)\b/iu;

export function keyErrors(key, registry = {}) {
  const errors = [];
  if (!/^[a-z][a-z0-9]{1,15}$/u.test(key)) errors.push("key must be 2-16 lowercase letters or digits, starting with a letter");
  if (PRODUCTION_KEYS.includes(key)) errors.push(`"${key}" is a production character; replacement art for it goes through the edit workflow`);
  if (registry[key] && registry[key].status === "approved") errors.push(`"${key}" is already approved`);
  return errors;
}

export function labelErrors(label) {
  const errors = [];
  if (!/^[A-Z][A-Z ]{1,11}$/u.test(label)) errors.push("label must be 2-12 capital letters (a mood word such as FOCUSED)");
  if (IDENTITY_WORDS.test(label)) errors.push("label must describe a mood, never an identity");
  return errors;
}

// Classifies a delivery for one family. `info` is the analysis of the file as
// delivered; `usable` is the analysis after any flat backdrop was removed
// (or the same object when the file already had transparency).
export function deliveryReport(info, usable, family) {
  const problems = []; const fixes = []; const notes = [];
  const bg = info.background;
  if (bg.checker) {
    problems.push("the background is a painted transparency checkerboard, not real transparency: ask for a transparent PNG again, or for a flat #00FF00 background");
    return { ok: false, problems, fixes, notes };
  }
  if (info.transparent < 0.02 && !bg.solid) {
    problems.push("no transparency and no flat backdrop to remove: ask for a transparent PNG or a flat #00FF00 background");
    return { ok: false, problems, fixes, notes };
  }
  if (info.transparent < 0.02) fixes.push(`no transparency: the flat backdrop rgb(${bg.color.join(",")}) was removed (check the edges in the preview)`);
  const box = usable.bbox;
  if (!box) { problems.push("the image is empty"); return { ok: false, problems, fixes, notes }; }
  // Opaque pixels on the edge row/column mean the art is cut off; a merely
  // tight margin is fine (the placer adds the production headroom).
  if (box.y0 === 0) problems.push("the head is cut off at the top edge: ask for a transparent margin above the hair or headwear");
  else if (box.y0 < usable.height * 0.005) notes.push("very little space above the head (not clipped): headroom is added when the figure is placed");
  if (box.x0 === 0 || box.x1 === usable.width - 1) problems.push("the figure is cut off at a side edge (an arm or bag): ask for a little more space at the sides");
  else if (box.x0 < usable.width * 0.005 || box.x1 > usable.width * 0.995) notes.push("the figure almost touches a side edge (not clipped)");
  const min = MIN_SOURCE_FIGURE_HEIGHT[family];
  if (box.h < min) problems.push(`the figure is only ${box.h} px tall; at least ${min} px is needed for a clean downscale`);
  if (usable.height - 1 - box.y1 > usable.height * 0.02) notes.push("the figure does not reach the bottom edge: it will be bottom-aligned (production figures are cut at the thigh or hip)");
  const aspect = box.w / box.h;
  if (family === "ink" && aspect > FAMILIES.ink.maxAspect) notes.push(`a wide pose (figure aspect ${aspect.toFixed(2)}): it is shrunk to fit ${FAMILIES.ink.maxAspect}, so it looks smaller on the board`);
  if (family === "cartoon3d" && aspect > 0.95) notes.push(`a wide pose (figure aspect ${aspect.toFixed(2)}, production 0.71-0.88): it will look smaller on the podium`);
  return { ok: problems.length === 0, problems, fixes, notes };
}

// Output canvas for a family given the trimmed figure aspect.
export function deliveryCanvas(family, figureAspect) {
  const f = FAMILIES[family];
  if (family === "cartoon3d") return { width: f.width, height: f.height, topMargin: f.topMargin };
  const aspect = Math.min(f.maxAspect, Math.max(f.minAspect, figureAspect * (1 - f.topMargin)));
  return { width: Math.round(f.height * aspect), height: f.height, topMargin: f.topMargin };
}

// Default portrait window (pixels) from the delivered figure box and head column.
export function portraitWindow(family, box, headX, override) {
  if (override) return override;
  const p = FAMILIES[family].portrait;
  if (p.fixed) return { cx: Math.round(Math.min(418 - p.fixed.size / 2, Math.max(p.fixed.size / 2, headX))), cy: p.fixed.cy, size: p.fixed.size };
  return { cx: Math.round(headX), cy: Math.round(box.y0 + box.h * p.cy), size: Math.round(box.h * p.size) };
}

// The edits needed to promote approved candidates (a draft for the promotion PR;
// never applied by the intake tools).
export function promotionDraft(registry) {
  const approved = Object.entries(registry).filter(([, entry]) => entry.status === "approved");
  const keys = [...PRODUCTION_KEYS, ...approved.map(([key]) => key)];
  const quoted = keys.map((key) => `'${key}'`).join(", ");
  const labels = approved.map(([key, entry]) => `${key} → ${entry.label}`);
  return {
    keys,
    files: approved.flatMap(([key]) => [`${key}-ink.png`, `${key}-face.png`, `${key}-3d.png`, `${key}-3d-face.jpg`].map((f) => `assets/characters/${f}`)),
    edits: [
      `assets/app.js: characterIds and characterLabels (${labels.join(", ") || "none"})`,
      "assets/data-access.js: CHARACTER_IDS",
      "functions/lib/validation.js: CHARACTER_IDS (the CSV importer reuses it)",
      "assets/staff.js: CHARACTERS (and CHARACTER_NOTES for visible traits staff must know, e.g. a mobility aid)",
      "index.html: the studio count text",
    ],
    sql: [
      "-- Draft only: copy into a NEW append-only migration in the promotion PR.",
      ...[
        ["public.student_avatar_configs", "student_avatar_configs_character_key_check", "character_key", false],
        ["app_private.campus_wins_submissions", "campus_wins_submissions_approved_avatar_key_check", "approved_avatar_key", true],
        ["public.published_leaderboard_rows", "published_leaderboard_rows_avatar_key_check", "avatar_key", false],
        ["public.campus_wins_public", "campus_wins_public_avatar_key_check", "avatar_key", false],
        ["app_private.published_level_row_artwork", "published_level_row_artwork_character_key_check", "character_key", false],
      ].map(([table, name, column, nullable]) =>
        `alter table ${table} drop constraint ${name},\n  add constraint ${name} check (${nullable ? `${column} is null or ` : ""}${column} in (${quoted}));`),
      "-- Then redefine public.save_own_avatar_preferences (copy the latest definition; extend only the not in (...) list).",
    ].join("\n"),
  };
}
