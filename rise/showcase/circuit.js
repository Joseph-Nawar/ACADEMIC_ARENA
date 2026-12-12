// Direction B: The Circuit. The season is a place: an illustrated route with
// ten checkpoints, a base camp for this week and a stamped passport.
import { h, markup, avatar, characterArt, lookArt, titleText, worn, artStatus, rewardThumb, rewardActions, tierState, STATE_TEXT, tierSummary, WEEK_STATUS, missionText, comeback, animate, reducedMotion } from "./shared.js";
import { sceneArt, lockIcon } from "./art.js";
import { TYPE_LABEL } from "./model.js";
import { ROUTES, worldSvg, legLengths } from "./world-map.js";

export const name = "The circuit";
const layoutNow = () => (window.matchMedia("(max-width: 760px)").matches ? "tall" : "wide");
let lastScroll = null;

const where = (v) => {
  if (v.complete) return "You reached the summit";
  if (v.track === 0) return "At the start line";
  const passed = v.tiersReached;
  return passed === 0 ? "Heading to checkpoint 1" : `Between checkpoint ${passed} and ${passed + 1}`;
};

function header(app, view) {
  const v = app.view;
  return h("div", { class: "cir-head" },
    h("nav", { class: "cir-nav", "aria-label": "Sections" },
      [["arena", "Base camp"], ["pass", "The route"], ["collection", "Passport"]].map(([key, label]) =>
        h("button", { type: "button", "data-focus": `nav-${key}`, "aria-current": view === key ? "page" : undefined, onclick: () => app.actions.go(key) }, label))),
    h("dl", { class: "cir-hud" },
      h("div", null, h("dt", null, "Season XP"), h("dd", null, h("b", { "data-xp": true }, String(v.xp)), ` / ${v.target}`)),
      h("div", null, h("dt", null, "Checkpoints"), h("dd", null, h("b", null, String(v.tiersReached)), " / 10")),
      h("div", null, h("dt", null, "Run"), h("dd", null, h("b", null, String(v.momentum.current)), ` · best ${v.momentum.best}`))));
}

// ---------- the route ----------
function route(app) {
  const v = app.view;
  const layout = layoutNow();
  const geometry = ROUTES[layout];
  const selected = v.tiers[(app.selected ?? v.next?.tier ?? 10) - 1];
  const state = tierState(app, selected);
  const svgBox = markup(worldSvg(layout), "cir-map");
  const percent = ([x, y]) => ({ left: `${(x / geometry.width) * 100}%`, top: `${(y / geometry.height) * 100}%` });
  const nodes = h("ol", { class: "cir-nodes", "aria-label": "Ten checkpoints" }, v.tiers.map((t) => {
    const s = tierState(app, t);
    return h("li", { css: percent(geometry.points[t.tier]) },
      h("button", {
        type: "button", class: `cir-node is-${s}${v.next?.tier === t.tier ? " is-next" : ""}`, "data-focus": `tier-${t.tier}`, "aria-current": selected.tier === t.tier ? "true" : undefined,
        "aria-label": `${tierSummary(t)}. ${STATE_TEXT[s]}. ${t.threshold} XP.`, onclick: () => app.actions.select(t.tier),
      }, t.owned ? rewardThumb(t.reward, "cir-node-art") : markup(lockIcon(), "cir-node-lock"), h("b", { "aria-hidden": "true" }, String(t.tier))),
      h("span", { class: "cir-node-label", "aria-hidden": "true" }, t.reward.name, h("small", null, t.owned ? STATE_TEXT[s] : `${t.threshold} XP`)));
  }));
  const token = h("div", { class: "cir-token", role: "img", "aria-label": `You are here: ${where(v)}` },
    markup(characterArt(app.character, { context: "face" }), "cir-token-face"), h("span", null, "You"));
  const world = h("div", { class: "cir-canvas", css: { "aspect-ratio": `${geometry.width} / ${geometry.height}` } }, svgBox, nodes, token);
  const scroller = h("div", { class: "cir-scroll", tabindex: "0", role: "region", "aria-label": "Season route map. Scroll, or use the arrow buttons.", onscroll: (event) => { lastScroll = event.target.scrollLeft; } }, world);
  const pan = (direction) => scroller.scrollBy({ left: direction * scroller.clientWidth * 0.6, behavior: reducedMotion() ? "auto" : "smooth" });

  const card = h("section", { class: "cir-card", "data-detail": true, "aria-labelledby": "cir-card-title", "aria-live": "polite", "data-state": state },
    h("div", { class: "cir-card-stage" },
      worn(app).scene ? markup(sceneArt(worn(app).scene), "cir-card-scene") : null,
      avatar(app, { scene: false })),
    h("div", { class: "cir-card-info" },
      h("p", { class: "cir-kicker" }, `Checkpoint ${selected.tier} · ${STATE_TEXT[state]}`),
      h("div", { class: "cir-card-reward" },
        rewardThumb(selected.reward, "cir-card-art"),
        h("div", null, h("h2", { id: "cir-card-title" }, selected.reward.name), h("p", null, `${TYPE_LABEL[selected.reward.type]} · ${selected.threshold} XP`), artStatus(selected.reward))),
      h("p", { class: "cir-distance" }, selected.owned ? "Collected. It stays yours." : `${selected.threshold - v.xp} XP from where you are.`),
      rewardActions(app, selected)));

  return {
    el: h("div", null,
      h("div", { class: "cir-title" },
        h("h1", null, v.complete ? "Summit reached" : "The circuit"),
        h("p", null, `${where(v)}. `, v.next ? `${v.next.toGo} XP to ${v.next.reward.name}.` : "Every checkpoint is stamped.")),
      h("div", { class: "cir-frame" },
        scroller,
        layout === "wide" && h("button", { type: "button", class: "cir-arrow left", "data-focus": "pan-left", "aria-label": "Look back along the route", onclick: () => pan(-1) }, "‹"),
        layout === "wide" && h("button", { type: "button", class: "cir-arrow right", "data-focus": "pan-right", "aria-label": "Look ahead along the route", onclick: () => pan(1) }, "›")),
      card),
    mounted(flags) {
      const svg = svgBox.querySelector("svg");
      const road = svg.querySelector(".cir-road");
      const lit = svg.querySelector(".cir-lit");
      const lengths = legLengths(svg, layout);
      const total = road.getTotalLength();
      const at = (track) => {
        const i = Math.min(9, Math.floor(track));
        return lengths[i] + (track - i) * (lengths[i + 1] - lengths[i]);
      };
      const paint = (length) => {
        lit.style.strokeDasharray = `${Math.max(0.01, length)} ${total + 100}`;
        lit.style.opacity = length > 0.5 ? "1" : "0";
        const point = road.getPointAtLength(length);
        token.style.left = `${(point.x / geometry.width) * 100}%`;
        token.style.top = `${(point.y / geometry.height) * 100}%`;
      };
      const to = at(v.track);
      const from = flags.imported && v.lastImport ? at(v.lastImport.fromTrack) : flags.view ? at(Math.max(0, v.track - 1.2)) : to;
      const centre = (behavior) => {
        if (layout !== "wide") return;
        const focusX = (road.getPointAtLength(app.selected ? lengths[app.selected] : to).x / geometry.width) * world.clientWidth;
        scroller.scrollTo({ left: focusX - scroller.clientWidth * 0.46, behavior });
      };
      if (flags.view) centre("auto");
      else {
        if (lastScroll !== null) scroller.scrollLeft = lastScroll;
        if (flags.imported) centre(reducedMotion() ? "auto" : "smooth");
      }
      if (reducedMotion() || from === to) { paint(to); return; }
      const started = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - started) / 1100);
        paint(from + (to - from) * (1 - (1 - t) ** 3));
        if (t < 1 && token.isConnected) requestAnimationFrame(step);
      };
      paint(from);
      requestAnimationFrame(step);
    },
  };
}

// ---------- base camp ----------
function camp(app) {
  const v = app.view;
  const scene = worn(app).scene;
  const stones = h("ol", { class: "cir-stones", "aria-label": "Weekly run" }, v.form.map((w) => {
    const [icon, text] = WEEK_STATUS[w.status];
    return h("li", { class: `is-${w.status}${w.current ? " is-now" : ""}`, "aria-label": `${w.label ? `Week ${w.label}` : "Break"}: ${text}` },
      h("span", { "aria-hidden": "true" }, icon), h("small", { "aria-hidden": "true" }, w.label ?? "Break"));
  }));
  const el = h("div", { class: "cir-camp" },
    h("section", { class: "cir-hero", "aria-labelledby": "cir-camp-title" },
      markup(sceneArt(scene ?? "scene.summit"), "cir-hero-sky"),
      avatar(app, { scene: false, className: "cir-hero-figure" }),
      h("div", { class: "cir-signboard" },
        h("p", { class: "cir-kicker" }, `Season ${v.seasonNumber}: ${v.seasonName} · ${v.onBreak ? "Break week" : `Week ${v.weekNumber} of ${v.teachingWeeks}`}`),
        h("h1", { id: "cir-camp-title" }, where(v)),
        h("p", { class: "cir-title-tag" }, titleText(app)),
        v.next
          ? h("p", { class: "cir-next" }, rewardThumb(v.next.reward, "cir-next-art"), h("span", null, h("b", null, `${v.next.toGo} XP`), ` to checkpoint ${v.next.tier}: ${v.next.reward.name}`))
          : h("p", { class: "cir-next" }, h("span", null, "All ten checkpoints stamped. Start the next season when it opens.")),
        h("button", { type: "button", class: "btn btn-strong", "data-focus": "open-route", onclick: () => app.actions.go("pass") }, "Open the route map"))),
    h("section", { class: "cir-signs", "aria-labelledby": "cir-signs-title" },
      h("h2", { id: "cir-signs-title" }, v.onBreak ? "Camp is closed for the break" : "This week's trail"),
      v.onBreak
        ? h("p", { class: "cir-rest" }, "No classes and nothing to do. Your run is safe until teaching starts again.")
        : h("ul", null, v.missions.map((m) => {
          const text = missionText(m, v);
          return h("li", { class: m.done ? "done" : "" },
            h("span", { class: "cir-post", "aria-hidden": "true" }),
            h("div", { class: "cir-sign" }, h("strong", null, text.name), h("small", null, text.detail), h("em", null, m.done ? "Reached" : "Ahead")));
        })),
      comeback(v) && h("p", { class: "cir-pending", role: "note" }, `Welcome back. ${comeback(v)}`),
      v.pendingWeeks.length > 0 && h("p", { class: "cir-pending", role: "note" }, `Week ${v.pendingWeeks.map((w) => w.label).join(", ")} is still being verified. Your position only moves forward when it is.`)),
    h("section", { class: "cir-river", "aria-labelledby": "cir-river-title" },
      h("div", null, h("h2", { id: "cir-river-title" }, "Stepping stones"), h("p", null, `${v.momentum.current} in a row now · best ever ${v.momentum.best}. Breaks and excused weeks never sink a stone.`)),
      stones));
  return { el, mounted(flags) {
    if (flags.view) el.querySelectorAll(".cir-sign").forEach((sign, i) => animate(sign, [{ transform: "rotate(-7deg) translateY(16px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, delay: 90 * i, fill: "backwards" }));
  } };
}

// ---------- passport ----------
function passport(app) {
  const v = app.view;
  const honour = lookArt(app.character, "reward-coat", "Champion coat, an existing leaderboard reward");
  const stamp = (text, sub, inner, tone, earned, extra) => h("li", { class: `cir-stamp ${earned ? `tone-${tone}` : "is-empty"}` },
    h("div", { class: "cir-ink" }, inner), h("strong", null, text), h("small", null, sub), extra);
  const el = h("div", { class: "cir-passport" },
    h("h1", null, "Passport"),
    h("div", { class: "cir-book" },
      h("section", { class: "cir-page", "aria-labelledby": "cir-holder" },
        h("p", { class: "cir-kicker" }, "Arena passport · fictional"),
        h("div", { class: "cir-photo" }, avatar(app, { frame: true })),
        h("h2", { id: "cir-holder" }, "Demo student"),
        h("p", { class: "cir-title-tag" }, titleText(app)),
        h("dl", null,
          h("div", null, h("dt", null, "Lifetime XP"), h("dd", null, String(v.lifetimeXp))),
          h("div", null, h("dt", null, "Longest run"), h("dd", null, `${v.momentum.best} weeks`)),
          h("div", null, h("dt", null, "Seasons"), h("dd", null, String(v.history.length + 1))))),
      h("section", { class: "cir-page", "aria-labelledby": "cir-stamps-title" },
        h("h2", { id: "cir-stamps-title" }, `Season ${v.seasonNumber} stamps`),
        h("ul", { class: "cir-stamps" }, v.tiers.map((t, i) => {
          const s = tierState(app, t);
          return stamp(t.reward.name, t.owned ? STATE_TEXT[s] : `${t.threshold} XP`, t.owned ? rewardThumb(t.reward) : h("b", { "aria-hidden": "true" }, String(t.tier)), i % 3, t.owned,
            t.owned && t.reward.type !== "apparel" && h("button", { type: "button", class: "cir-mini", "data-focus": `equip-${t.reward.id}`, "aria-label": `${s === "equipped" ? "Take off" : "Equip"} ${t.reward.name}`, onclick: () => app.actions.equip(t.reward.id) }, s === "equipped" ? "Take off" : "Equip"));
        })))),
    h("div", { class: "cir-book" },
      h("section", { class: "cir-page", "aria-labelledby": "cir-past" },
        h("h2", { id: "cir-past" }, "Journeys and milestones"),
        h("ul", { class: "cir-journeys" },
          v.history.map((s) => h("li", null, h("strong", null, s.name), h("span", null, `${s.xp} XP · ${s.tiers}/10 · best run ${s.best}`))),
          v.history.length === 0 && h("li", null, h("strong", null, "No past seasons yet"), h("span", null, "This is your first."))),
        h("ul", { class: "cir-stamps small" }, v.achievements.map((a, i) => stamp(a.name, a.earned ? "Earned" : a.how, h("b", { "aria-hidden": "true" }, a.earned ? "★" : "·"), (i + 1) % 3, a.earned)))),
      h("section", { class: "cir-page", "aria-labelledby": "cir-honours" },
        h("h2", { id: "cir-honours" }, "Leaderboard honours"),
        honour ? markup(honour, "cir-honour-art") : null,
        h("p", { class: "cir-note" }, "Shown with approved artwork as an example. Elite, Podium and Champion rewards come from the leaderboard and are not changed by the season."))));
  return { el };
}

export function render(app, view) {
  const body = view === "pass" ? route(app) : view === "collection" ? passport(app) : camp(app);
  const el = h("div", { class: `cir cir-view-${view}` }, header(app, view), body.el);
  return { el, mounted: (flags) => body.mounted?.(flags) };
}

// The route's geometry differs between phones and wider screens.
window.matchMedia("(max-width: 760px)").addEventListener("change", () => {
  if (document.body.dataset.direction === "circuit") import("./app.js").then((module) => module.render({ view: true }));
});
