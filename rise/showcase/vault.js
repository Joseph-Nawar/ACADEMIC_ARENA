// Direction C: The Champion's Vault. A collection gallery at night: the
// character under one light, ten glass cases to inspect, and a hall of history.
import { h, markup, avatar, worn, titleText, artStatus, rewardThumb, rewardActions, tierState, STATE_TEXT, tierSummary, tierName, WEEK_STATUS, missionText, comeback, lookArt, animate } from "./shared.js";
import { sceneArt, emblemArt, lockIcon } from "./art.js";
import { TYPE_LABEL } from "./model.js";

export const name = "Champion's vault";

const nav = (app, view) => h("nav", { class: "vlt-nav", "aria-label": "Sections" },
  h("p", { class: "vlt-mark" }, "The vault"),
  h("div", null, [["arena", "My arena"], ["pass", "Ten cases"], ["collection", "Hall of history"]].map(([key, label]) =>
    h("button", { type: "button", "data-focus": `nav-${key}`, "aria-current": view === key ? "page" : undefined, onclick: () => app.actions.go(key) }, label))));

const glass = (app, tier, className = "") => h("div", { class: `vlt-glass is-${tierState(app, tier)} ${className}` },
  h("div", { class: "vlt-object" }, rewardThumb(tier.reward)),
  !tier.owned && markup(lockIcon(), "vlt-lock"));

function arena(app) {
  const v = app.view;
  const scene = worn(app).scene;
  const latest = [...v.tiers].reverse().find((t) => t.owned);
  const next = v.next ? v.tiers[v.next.tier - 1] : null;
  return [
    h("section", { class: "vlt-hall", "aria-labelledby": "vlt-title" },
      scene ? markup(sceneArt(scene), "vlt-hall-scene") : null,
      h("div", { class: "vlt-banner left", "aria-hidden": "true" }, h("span", null, v.seasonName)),
      h("div", { class: "vlt-banner right", "aria-hidden": "true" }, h("span", null, `Season ${v.seasonNumber}`)),
      h("header", null,
        h("p", { class: "vlt-kicker" }, v.onBreak ? "The vault rests this week" : v.complete ? "Season complete" : `Season ${v.seasonNumber} · week ${v.weekNumber} of ${v.teachingWeeks}`),
        h("h1", { id: "vlt-title" }, titleText(app)),
        h("p", { class: "vlt-count" }, h("b", null, String(v.tiersReached)), " of 10 pieces · ", h("b", { "data-xp": true }, String(v.xp)), ` / ${v.target} XP`)),
      h("div", { class: "vlt-centre" },
        h("div", { class: "vlt-beam", "aria-hidden": "true" }),
        avatar(app, { scene: false, className: "vlt-figure" }),
        h("div", { class: "vlt-plinth" },
          h("div", { class: "vlt-progress", role: "progressbar", "aria-label": "Season progress", "aria-valuemin": "0", "aria-valuemax": String(v.target), "aria-valuenow": String(Math.min(v.xp, v.target)) },
            h("i", { css: { "--to": String(v.progress) } })),
          h("p", null, "Demo student"))),
      h("aside", { class: "vlt-side left", "aria-label": "Latest piece" },
        h("p", { class: "vlt-kicker" }, "Newest piece"),
        latest ? [glass(app, latest), h("h2", null, latest.reward.name), h("p", null, `${TYPE_LABEL[latest.reward.type]} · tier ${latest.tier}`)]
          : [h("div", { class: "vlt-glass is-empty" }), h("h2", null, "Empty, for now"), h("p", null, "Your first piece arrives at 40 XP.")]),
      h("aside", { class: "vlt-side right", "aria-label": "Next piece" },
        h("p", { class: "vlt-kicker" }, next ? "Under glass" : "Collection"),
        next ? [glass(app, next), h("h2", null, next.reward.name), h("p", null, h("b", null, `${v.next.toGo} XP`), " to unlock")]
          : [h("div", { class: "vlt-glass is-complete" }, h("div", { class: "vlt-object" }, markup(emblemArt("emblem.spark")))), h("h2", null, "Complete"), h("p", null, "All ten are yours.")])),
    h("div", { class: "vlt-floor" },
      h("section", { class: "vlt-commissions", "aria-labelledby": "vlt-com-title" },
        h("h2", { id: "vlt-com-title" }, v.onBreak ? "No commissions this week" : "This week's commissions"),
        v.onBreak
          ? h("p", { class: "vlt-muted" }, "A scheduled break. Nothing is due and your lamps stay lit.")
          : h("ul", null, v.missions.map((m) => {
            const text = missionText(m, v);
            return h("li", { class: m.done ? "done" : "" }, h("span", { class: "vlt-seal", "aria-hidden": "true" }, m.done ? "✓" : ""),
              h("div", null, h("strong", null, text.name), h("small", null, text.detail)), h("em", null, m.done ? "Sealed" : "Open"));
          })),
        comeback(v) && h("p", { class: "vlt-pending", role: "note" }, `Welcome back. ${comeback(v)}`),
        v.pendingWeeks.length > 0 && h("p", { class: "vlt-pending", role: "note" }, `Week ${v.pendingWeeks.map((w) => w.label).join(", ")}: awaiting verification. Nothing is taken away while it is checked.`)),
      h("section", { class: "vlt-lamps", "aria-labelledby": "vlt-lamp-title" },
        h("h2", { id: "vlt-lamp-title" }, "Momentum"),
        h("p", { class: "vlt-muted" }, h("b", null, String(v.momentum.current)), " weeks lit in a row · best ", h("b", null, String(v.momentum.best))),
        h("ol", null, v.form.map((w) => {
          const [icon, text] = WEEK_STATUS[w.status];
          return h("li", { class: `is-${w.status}${w.current ? " is-now" : ""}`, "aria-label": `${w.label ? `Week ${w.label}` : "Break"}: ${text}` },
            h("span", { "aria-hidden": "true" }, icon), h("small", { "aria-hidden": "true" }, w.label ?? "‖"));
        })))),
  ];
}

function cases(app) {
  const v = app.view;
  const selected = app.selected ? v.tiers[app.selected - 1] : null;
  const state = selected && tierState(app, selected);
  return [
    h("header", { class: "vlt-head" }, h("h1", null, "Ten cases"), h("p", null, `${v.tiers.filter((t) => t.owned).length} open · ${v.xp} of ${v.target} XP. Choose a case to inspect it.`)),
    selected && h("section", { class: "vlt-inspect", "data-detail": true, "aria-labelledby": "vlt-inspect-title", "aria-live": "polite", "data-state": state },
      h("div", { class: "vlt-turntable" }, h("div", { class: "vlt-beam", "aria-hidden": "true" }), glass(app, selected, "large"), h("div", { class: "vlt-disc", "aria-hidden": "true" })),
      h("div", { class: "vlt-placard" },
        h("p", { class: "vlt-kicker" }, `Case ${selected.tier} · ${STATE_TEXT[state]}`),
        h("h2", { id: "vlt-inspect-title" }, selected.reward.name),
        h("p", null, `${TYPE_LABEL[selected.reward.type]} from season ${v.seasonNumber}. ${selected.owned ? "Permanently yours." : `${selected.threshold - v.xp} XP to go.`}`),
        artStatus(selected.reward),
        rewardActions(app, selected),
        h("button", { type: "button", class: "vlt-close", "data-focus": "close-case", onclick: () => app.actions.select(null) }, "Close case")),
      worn(app).scene && markup(sceneArt(worn(app).scene), "vlt-wear-scene"),
      avatar(app, { scene: false, className: "vlt-wear" })),
    h("ol", { class: "vlt-wall" }, v.tiers.map((t) => {
      const s = tierState(app, t);
      return h("li", null, h("button", {
        type: "button", class: `vlt-case is-${s}`, "data-focus": `tier-${t.tier}`, "aria-pressed": String(selected?.tier === t.tier),
        onclick: () => app.actions.select(selected?.tier === t.tier ? null : t.tier),
      }, tierName(t, s), h("span", { class: "vlt-num", "aria-hidden": "true" }, String(t.tier).padStart(2, "0")), glass(app, t), h("span", { class: "vlt-name", "aria-hidden": "true" }, t.reward.name), h("span", { class: "vlt-state", "aria-hidden": "true" }, t.owned ? STATE_TEXT[s] : `${t.threshold} XP`)));
    })),
  ];
}

function history(app) {
  const v = app.view;
  const honour = lookArt(app.character, "reward-coat", "Champion coat, an existing leaderboard reward");
  return [
    h("header", { class: "vlt-head" }, h("h1", null, "Hall of history"), h("p", null, "Every season stays on the wall. Lifetime XP never resets.")),
    h("p", { class: "vlt-engraved" }, h("b", null, String(v.lifetimeXp)), h("span", null, "Lifetime XP")),
    h("div", { class: "vlt-gallery" },
      h("ol", { class: "vlt-timeline", "aria-label": "Seasons" },
        h("li", { class: "now" },
          h("h2", null, `Season ${v.seasonNumber}: ${v.seasonName}`),
          h("p", null, `${v.complete ? "Complete" : "In progress"} · ${v.xp} XP · ${v.tiersReached} of 10 pieces`),
          h("ul", null, v.tiers.filter((t) => t.owned).map((t) => h("li", null,
            h("button", { type: "button", class: `vlt-mini is-${tierState(app, t)}`, "data-focus": `equip-${t.reward.id}`, disabled: t.reward.type === "apparel", onclick: () => app.actions.equip(t.reward.id) },
              rewardThumb(t.reward), h("span", null, t.reward.name), " ", tierState(app, t) === "equipped" && h("b", null, "Equipped"),
              t.reward.type !== "apparel" && h("span", { class: "visually-hidden" }, tierState(app, t) === "equipped" ? ", take off" : ", equip")))))),
        [...v.history].reverse().map((s) => h("li", null, h("h2", null, s.name), h("p", null, `Archived · ${s.xp} XP · ${s.tiers} of 10 pieces · best run ${s.best}`))),
        v.history.length === 0 && h("li", { class: "empty" }, h("h2", null, "Your first season"), h("p", null, "Archived seasons will hang here."))),
      h("section", { class: "vlt-portrait", "aria-labelledby": "vlt-honour-title" },
        honour && markup(honour, "vlt-portrait-art"),
        h("h2", { id: "vlt-honour-title" }, "Leaderboard honour"),
        h("p", null, "An existing Champion reward, shown as an example with approved artwork. The season does not grant or change it."))),
    h("ul", { class: "vlt-plaques", "aria-label": "Achievements" }, v.achievements.map((a, i) => h("li", { class: a.earned ? "on" : "" },
      markup(a.earned ? emblemArt(i % 2 ? "emblem.ridge" : "emblem.spark") : lockIcon(), "vlt-plaque-icon"), h("strong", null, a.name), h("small", null, a.earned ? "Earned" : a.how)))),
  ];
}

export function render(app, view) {
  const body = view === "pass" ? cases(app) : view === "collection" ? history(app) : arena(app);
  const el = h("div", { class: `vlt vlt-view-${view}` }, nav(app, view), body);
  return {
    el,
    mounted(flags) {
      if (flags.view) {
        animate(el.querySelector(".vlt-figure"), [{ filter: "brightness(0)", opacity: 0 }, { filter: "brightness(0)", opacity: 1, offset: 0.35 }, { filter: "none", opacity: 1 }], { duration: 1100, easing: "ease-out" });
        el.querySelectorAll(".vlt-wall li").forEach((item, i) => animate(item, [{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 55 * i, fill: "backwards" }));
      }
      animate(el.querySelector(".vlt-turntable .vlt-object"), [{ transform: "rotateY(-80deg) scale(.8)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, easing: "cubic-bezier(.2,.8,.2,1)" });
      if (flags.imported) animate(el.querySelector("[data-xp]"), [{ color: "#fff", transform: "scale(2)" }, { transform: "scale(1)" }], { duration: 800 });
    },
  };
}
