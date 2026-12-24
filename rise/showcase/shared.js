// Small DOM helpers and the pieces every direction shares. The character is
// drawn by the repository's own renderer, so the prototypes show exactly the
// production artwork.
import { sceneArt, frameArt, emblemArt, rewardArt } from "./art.js";
import { rewardById, TYPE_LABEL, wearable } from "./model.js";

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = value;
    else if (key === "css") for (const [name, v] of Object.entries(value)) el.style.setProperty(name, v);
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(9).filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

// Trusted strings only: our own SVG builders and the repository renderer.
export function markup(source, className) {
  const el = document.createElement("div");
  if (className) el.className = className;
  el.innerHTML = source;
  return el;
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const animate = (el, frames, options) => (reducedMotion() || !el?.animate ? null : el.animate(frames, options));

const renderer = () => window.AcademicArenaAvatarRenderer;

export function characterArt(character, { context = "full", label } = {}) {
  const config = { ...window.AcademicArenaAvatarCatalog.DEFAULT_CONFIG, details: [], ...renderer().illustrated.nativeLook(character), character, sticker: "none" };
  return renderer().render(config, { context, backdrop: false, sticker: false, title: label, decorative: !label });
}

// A complete approved look (used only for existing leaderboard artwork).
export function lookArt(character, lookId, label) {
  const patch = renderer().illustrated.lookPatch(character, lookId);
  if (!patch) return null;
  const config = { ...window.AcademicArenaAvatarCatalog.DEFAULT_CONFIG, details: [], ...renderer().illustrated.nativeLook(character), ...patch, character, sticker: "none" };
  return renderer().render(config, { context: "full", backdrop: false, sticker: false, title: label });
}

// Character plus whatever is equipped or being previewed. `scene: false` when
// the direction paints the equipped scene itself.
export function avatar(app, { scene = true, frame = true, emblem = true, className = "" } = {}) {
  const worn = { ...app.view.equipped };
  const trial = app.preview && rewardById(app.preview);
  if (trial && wearable(trial)) worn[trial.type] = trial.id;
  return h("div", { class: `avatar ${className}`, "data-avatar": true, "data-scene": worn.scene, "data-frame": worn.frame },
    scene && worn.scene && markup(sceneArt(worn.scene), "avatar-scene"),
    markup(characterArt(app.character, { label: `${app.characterName}, your fictional character` }), "avatar-body"),
    frame && worn.frame && markup(frameArt(worn.frame), "avatar-frame"),
    emblem && worn.emblem && markup(emblemArt(worn.emblem), "avatar-emblem"),
    trial && h("span", { class: "avatar-trying" }, "Trying on: ", trial.name));
}

export const worn = (app) => {
  const trial = app.preview && rewardById(app.preview);
  return { ...app.view.equipped, ...(trial && wearable(trial) ? { [trial.type]: trial.id } : {}) };
};
export const titleText = (app) => rewardById(worn(app).title)?.name ?? "No title yet";

export const artStatus = (reward) => h("span", { class: `art-status art-${reward.art}` },
  reward.art === "concept" ? "Concept only: no character artwork yet" : "Provisional artwork");

// Artwork is decorative: the reward's name is always written next to it.
export const rewardThumb = (reward, className = "") => {
  const node = markup(rewardArt(reward), `reward-thumb ${className}`);
  node.setAttribute("aria-hidden", "true");
  return node;
};

export function tierState(app, tier) {
  if (!tier.owned) return "locked";
  if (app.view.equipped[tier.reward.type] === tier.reward.id) return "equipped";
  return tier.fresh ? "new" : "owned";
}
export const STATE_TEXT = { locked: "Locked", owned: "Unlocked", new: "New", equipped: "Equipped" };

// Preview / equip buttons for one tier, the same actions in every direction.
export function rewardActions(app, tier) {
  const { reward } = tier;
  if (!wearable(reward)) return h("p", { class: "action-note" }, "Cannot be worn until artwork exists for the characters.");
  const equipped = app.view.equipped[reward.type] === reward.id;
  return h("div", { class: "reward-actions" },
    h("button", { type: "button", class: "btn", "data-focus": `preview-${reward.id}`, "aria-pressed": String(app.preview === reward.id), onclick: () => app.actions.preview(reward.id) },
      app.preview === reward.id ? "Stop preview" : "Preview"),
    tier.owned && h("button", { type: "button", class: "btn btn-strong", "data-focus": `equip-${reward.id}`, onclick: () => app.actions.equip(reward.id) },
      equipped ? "Take off" : "Equip"),
    !tier.owned && h("span", { class: "action-note" }, `Unlocks at ${tier.threshold} XP`));
}

export const tierSummary = (tier) => `Tier ${tier.tier}: ${tier.reward.name}, ${TYPE_LABEL[tier.reward.type].toLowerCase()}`;

// The spoken name of a tier button. Its visible parts are hidden from the
// accessibility tree so the two never disagree.
export const tierName = (tier, state) => h("span", { class: "visually-hidden" }, `${tierSummary(tier)}. ${STATE_TEXT[state]}. ${tier.threshold} XP.`);

export const WEEK_STATUS = {
  met: ["✓", "On target"], missed: ["–", "Below target"], pending: ["?", "Awaiting verification"],
  break: ["‖", "Break"], exempt: ["·", "Excused week"], open: ["•", "In progress"], upcoming: ["", "Not started"], "not-enrolled": ["", "Before you joined"],
};

// Shown after an interrupted run: what is kept, and that a new run can start now.
export const comeback = (view) => (view.momentum.current === 0 && view.momentum.best > 0 && !view.complete && !view.onBreak
  ? `Your best run of ${view.momentum.best} and everything you have collected are still yours. This week can start a new one.`
  : null);

export const missionText = (mission, view) => ({
  attendance: { name: "Attend 80% of sessions", detail: view.onBreak ? "No classes this week" : `${mission.progress} verified so far · ${mission.goal} of ${mission.of} needed` },
  quiz: { name: "Take part in a quiz", detail: mission.done ? "Verified · +10 XP" : "10 XP once verified" },
  workshop: { name: "Join a workshop", detail: mission.done ? "Verified · +10 XP" : "10 XP once verified" },
}[mission.id]);
