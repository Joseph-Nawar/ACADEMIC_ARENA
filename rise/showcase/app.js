import { createWorld, buildView, simulateImport, finishSeason, startNextSeason, equip, rewardById, wearable, CHARACTERS, SCENARIOS, TYPE_LABEL } from "./model.js";
import { h, rewardThumb, artStatus, animate, reducedMotion } from "./shared.js";
import * as athlete from "./athlete.js";
import * as circuit from "./circuit.js";
import * as vault from "./vault.js";

const DIRECTIONS = { athlete, circuit, vault };
const VIEWS = ["arena", "pass", "collection"];
const params = new URLSearchParams(location.search);
const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

const state = {
  direction: pick(params.get("d"), Object.keys(DIRECTIONS), "athlete"),
  view: pick(params.get("view"), VIEWS, "arena"),
  scenario: pick(params.get("s"), SCENARIOS.map(([k]) => k), "partway"),
  character: pick(params.get("c"), CHARACTERS.map(([k]) => k), "ines"),
  world: null, preview: null, selected: null, labOpen: false,
};

const root = document.getElementById("stage");
const lab = document.getElementById("lab");
const dialog = document.getElementById("reveal");
const live = document.getElementById("live");
const announce = (text) => { live.textContent = ""; requestAnimationFrame(() => { live.textContent = text; }); };

function load() {
  state.world = createWorld(state.scenario);
  state.preview = null;
  state.selected = null;
  if (dialog.open) dialog.close();
}

const app = {
  get view() { return buildView(state.world); },
};

function context() {
  const view = buildView(state.world);
  return {
    view, preview: state.preview, selected: state.selected, character: state.character,
    characterName: CHARACTERS.find(([k]) => k === state.character)[1], actions,
  };
}

const actions = {
  go(view) { state.view = view; state.preview = null; state.selected = null; render({ view: true }); window.scrollTo(0, 0); },
  select(tier) { state.selected = tier; state.preview = null; render(); revealDetail(); },
  preview(id) {
    state.preview = state.preview === id ? null : id;
    announce(state.preview ? `Previewing ${rewardById(id).name}. Nothing is saved.` : "Preview closed.");
    render({ changed: true });
  },
  equip(id) {
    if (!equip(state.world, id)) return;
    state.preview = null;
    state.world.fresh = state.world.fresh.filter((entry) => entry !== id);
    announce(buildView(state.world).equipped[rewardById(id).type] === id ? `${rewardById(id).name} equipped on the demo character.` : `${rewardById(id).name} taken off.`);
    render({ changed: true });
  },
  importWeek() {
    const result = simulateImport(state.world);
    if (!result) return announce("No more weeks to verify this season.");
    announce(`Fictional import committed for teaching week ${result.week}. Season XP ${result.fromXp} to ${result.toXp}.`);
    render({ imported: true });
    return openReveal(900);
  },
  finish() {
    finishSeason(state.world);
    announce("Season completed with fictional weeks.");
    render({ changed: true });
    openReveal(300);
  },
  nextSeason() {
    if (!startNextSeason(state.world)) return;
    state.selected = null;
    announce("Season archived. A new season has started. Your rewards and lifetime XP remain.");
    state.view = "collection";
    render({ view: true });
  },
  reset() { load(); announce("Fictional preview reset."); render({ view: true }); openReveal(); },
};

// On a phone the panel describing a chosen reward can sit off screen.
function revealDetail() {
  const panel = root.querySelector("[data-detail]");
  if (!panel) return;
  const { top, bottom, height } = panel.getBoundingClientRect();
  const visible = Math.min(bottom, window.innerHeight) - Math.max(top, 0);
  if (visible >= Math.min(height, window.innerHeight * 0.6)) return;
  panel.scrollIntoView({ block: height > window.innerHeight * 0.8 ? "start" : "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
}

// ---------- reward reveal ----------
let revealTimer;
function openReveal(delay = 0) {
  clearTimeout(revealTimer);
  revealTimer = setTimeout(showReveal, delay);
}
function showReveal() {
  const id = state.world.queue[0];
  if (!id) return;
  const view = buildView(state.world);
  const tier = view.tiers.find((entry) => entry.reward.id === id);
  if (!tier) { state.world.queue.shift(); return; }
  const { reward } = tier;
  const remaining = state.world.queue.length - 1;
  const finale = view.complete && tier.tier === 10;
  const next = (then) => {
    state.world.queue.shift();
    dialog.close();
    then?.();
    openReveal(150);
  };
  dialog.className = `reveal reveal-${state.direction}${finale ? " reveal-finale" : ""}`;
  dialog.replaceChildren(h("div", { class: "reveal-body" },
    h("div", { class: "reveal-rays", "aria-hidden": "true" }),
    h("p", { class: "reveal-kicker" }, finale ? "Season complete" : `Tier ${tier.tier} reached`),
    rewardThumb(reward, "reveal-art"),
    h("h2", { id: "reveal-title" }, reward.name),
    h("p", { class: "reveal-type" }, TYPE_LABEL[reward.type], " · yours to keep"),
    artStatus(reward),
    h("div", { class: "reveal-actions" },
      wearable(reward) && h("button", { type: "button", class: "btn btn-strong", onclick: () => next(() => actions.equip(id)) }, "Equip now"),
      h("button", { type: "button", class: "btn", onclick: () => next() }, remaining > 0 ? `Next reward (${remaining} more)` : "Keep in collection")),
    h("button", { type: "button", class: "reveal-close", "aria-label": "Dismiss reward reveal", onclick: () => { state.world.queue = []; dialog.close(); } }, "×")));
  dialog.showModal();
  animate(dialog.querySelector(".reveal-art"), [{ transform: "translateY(40px) scale(.6) rotate(-6deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 650, easing: "cubic-bezier(.2,.9,.25,1.2)" });
}
dialog.addEventListener("cancel", () => { state.world.queue = []; });

// ---------- prototype lab (development only) ----------
function renderLab() {
  const view = buildView(state.world);
  const select = (label, value, options, onchange) => h("label", { class: "lab-field" }, h("span", null, label),
    h("select", { "data-focus": `lab-${label}`, onchange: (event) => onchange(event.target.value) },
      options.map(([key, text]) => h("option", { value: key, selected: key === value }, text))));
  const button = (text, onclick, disabled) => h("button", { type: "button", class: "lab-btn", "data-focus": `lab-${text}`, disabled, onclick }, text);
  lab.replaceChildren(
    h("div", { class: "lab-top" },
      h("p", { class: "lab-name" }, h("strong", null, "Rise lab"), h("span", null, "Prototype · fictional data")),
      h("div", { class: "lab-directions", role: "group", "aria-label": "Design direction" },
        Object.entries(DIRECTIONS).map(([key, direction], i) => h("button", {
          type: "button", class: "lab-direction", "data-focus": `dir-${key}`, "aria-pressed": String(state.direction === key),
          onclick: () => { state.direction = key; state.preview = null; state.selected = null; render({ view: true }); },
        }, h("b", null, "ABC"[i]), h("span", null, direction.name)))),
      h("button", { type: "button", class: "lab-btn lab-toggle", "data-focus": "lab-toggle", "aria-expanded": String(state.labOpen), "aria-controls": "lab-tools", onclick: () => { state.labOpen = !state.labOpen; renderLab(); lab.querySelector(".lab-toggle").focus(); } }, "Controls")),
    h("div", { class: `lab-tools${state.labOpen ? " is-open" : ""}`, id: "lab-tools" },
      select("Scenario", state.scenario, SCENARIOS, (value) => { state.scenario = value; load(); render({ view: true }); openReveal(); }),
      select("Character", state.character, CHARACTERS, (value) => { state.character = value; render({ changed: true }); }),
      button("Simulate verified import", actions.importWeek, !view.canImport),
      button("Finish season", actions.finish, view.complete && !view.canImport),
      button("Start next season", actions.nextSeason, !view.complete),
      button("Reset", actions.reset)));
}

export function render(flags = {}) {
  const focused = document.activeElement?.dataset?.focus;
  const scroll = window.scrollY;
  const direction = DIRECTIONS[state.direction];
  const current = context();
  document.body.dataset.direction = state.direction;
  document.title = `Rise · ${direction.name} · ${state.view}`;
  const page = direction.render(current, state.view);
  root.replaceChildren(page.el);
  renderLab();
  if (!flags.view) window.scrollTo(0, scroll);
  page.mounted?.(flags);
  if (flags.changed) animate(root.querySelector("[data-avatar] .avatar-body"), [{ filter: "brightness(2.2)", transform: "translateY(10px) scale(.97)" }, { filter: "none", transform: "none" }], { duration: 520, easing: "ease-out" });
  if (focused) document.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  const url = new URLSearchParams({ d: state.direction, view: state.view, s: state.scenario, c: state.character });
  history.replaceState(null, "", `?${url}`);
}

load();
render({ view: true });
openReveal(400);
window.riseShowcase = Object.freeze({ view: () => app.view });
