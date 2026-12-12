// Direction A: The Athlete's Journey. A sports-career profile: stadium hero,
// broadcast typography, a match-day mission sheet and a season form guide.
import { h, markup, avatar, worn, titleText, artStatus, rewardThumb, rewardActions, tierState, STATE_TEXT, tierSummary, WEEK_STATUS, missionText, comeback, lookArt, animate } from "./shared.js";
import { sceneArt, emblemArt, lockIcon } from "./art.js";
import { TYPE_LABEL } from "./model.js";

export const name = "Athlete's journey";
const pad = (n) => String(n).padStart(2, "0");

const nav = (app, view) => h("nav", { class: "ath-nav", "aria-label": "Sections" },
  [["arena", "My arena"], ["pass", "Season road"], ["collection", "Locker room"]].map(([key, label]) =>
    h("button", { type: "button", "data-focus": `nav-${key}`, "aria-current": view === key ? "page" : undefined, onclick: () => app.actions.go(key) }, h("span", null, label))));

const backdrop = (app) => {
  const scene = worn(app).scene;
  return markup(sceneArt(scene ?? "scene.nightlaps"), `ath-backdrop${scene ? "" : " is-default"}`);
};

function seasonLine(v) {
  if (v.complete) return "Season complete";
  if (v.onBreak) return "Break week · your run is safe";
  return `Teaching week ${v.weekNumber} of ${v.teachingWeeks}`;
}

function hero(app) {
  const v = app.view;
  const next = v.next;
  return h("section", { class: "ath-hero", "aria-labelledby": "ath-title" },
    backdrop(app),
    h("p", { class: "ath-word", "aria-hidden": "true" }, v.seasonName),
    h("div", { class: "ath-id" },
      h("p", { class: "ath-eyebrow" }, `Season ${v.seasonNumber} · ${seasonLine(v)}`),
      h("h1", { id: "ath-title" }, v.seasonName),
      h("p", { class: "ath-title-tag" }, titleText(app)),
      h("div", { class: "ath-tier" },
        h("p", { class: "ath-tier-num" }, h("small", null, "Tier"), h("strong", null, pad(v.tiersReached))),
        h("div", { class: "ath-meter" },
          h("p", null, h("b", { "data-xp": true }, String(v.xp)), ` / ${v.target} XP`),
          h("div", { class: "ath-bar", role: "progressbar", "aria-label": "Season progress", "aria-valuemin": "0", "aria-valuemax": String(v.target), "aria-valuenow": String(Math.min(v.xp, v.target)) },
            h("i", { css: { "--to": String(v.progress) } }),
            v.tiers.map((t) => h("span", { css: { left: `${t.percent}%` }, class: t.reached ? "on" : "" })))))),
    avatar(app, { scene: false, className: "ath-figure" }),
    next
      ? h("aside", { class: "ath-ticket", "aria-label": "Next reward" },
        h("p", { class: "ath-ticket-head" }, "Next reward · tier ", String(next.tier)),
        rewardThumb(next.reward, "ath-ticket-art"),
        h("h2", null, next.reward.name),
        h("p", { class: "ath-togo" }, h("b", null, String(next.toGo)), " XP to go"),
        artStatus(next.reward))
      : h("aside", { class: "ath-ticket is-final", "aria-label": "Season complete" },
        h("p", { class: "ath-ticket-head" }, "Full time"),
        h("p", { class: "ath-final" }, "10/10"),
        h("h2", null, "Season complete"),
        h("p", { class: "ath-togo" }, "Every reward is yours to keep.")));
}

const scoreboard = (v) => h("dl", { class: "ath-board" },
  [["Season XP", v.xp], ["Lifetime XP", v.lifetimeXp], ["Weeks in a row", v.momentum.current], ["Personal best", v.momentum.best]]
    .map(([label, value]) => h("div", null, h("dt", null, label), h("dd", null, String(value)))));

function sheet(app) {
  const v = app.view;
  return h("section", { class: "ath-sheet", "aria-labelledby": "ath-missions" },
    h("header", null, h("h2", { id: "ath-missions" }, v.onBreak ? "Rest week" : "This week's sheet"),
      h("span", null, v.onBreak ? "Nothing due" : `Week ${v.weekNumber}`)),
    v.onBreak
      ? h("p", { class: "ath-rest" }, "No classes, no missions. Your run of ", h("b", null, String(v.momentum.current)), " carries over to the next teaching week.")
      : h("ol", null, v.missions.map((m, i) => {
        const text = missionText(m, v);
        return h("li", { class: m.done ? "done" : "" },
          h("b", null, pad(i + 1)),
          h("div", null, h("strong", null, text.name), h("small", null, text.detail)),
          h("span", { class: "ath-check" }, m.done ? "Done" : "Open"));
      })),
    v.pendingWeeks.length > 0 && h("p", { class: "ath-pending", role: "note" },
      h("b", null, "Awaiting verification. "), `Week ${v.pendingWeeks.map((w) => w.label).join(", ")} has sessions not yet confirmed. Nothing is deducted.`),
    comeback(v) && h("p", { class: "ath-pending", role: "note" }, h("b", null, "Welcome back. "), comeback(v)),
    h("p", { class: "ath-foot" }, "Attendance is worth up to 100 XP a week. Quiz and workshop XP is capped at 20."));
}

function formGuide(v) {
  return h("section", { class: "ath-form", "aria-labelledby": "ath-form-title" },
    h("header", null, h("h2", { id: "ath-form-title" }, "Form guide"), h("span", null, `Best run ${v.momentum.best}`)),
    h("ol", null, v.form.map((w) => {
      const [icon, text] = WEEK_STATUS[w.status];
      return h("li", { class: `is-${w.status}${w.current ? " is-now" : ""}`, "aria-label": `${w.label ? `Week ${w.label}` : "Break"}: ${text}${w.xp ? `, ${w.xp} XP` : ""}` },
        h("span", { class: "ath-pill", "aria-hidden": "true" }, icon),
        h("small", { "aria-hidden": "true" }, w.label ? `W${w.label}` : "Brk"));
    })),
    h("p", { class: "ath-legend" }, "✓ on target  – below target  ? being verified  ‖ break"));
}

function arena(app) {
  const v = app.view;
  return [
    hero(app),
    scoreboard(v),
    h("div", { class: "ath-columns" }, sheet(app), formGuide(v)),
  ];
}

function road(app) {
  const v = app.view;
  const selected = v.tiers[(app.selected ?? v.next?.tier ?? 10) - 1];
  const state = tierState(app, selected);
  return [
    h("section", { class: "ath-road", "aria-labelledby": "ath-road-title" },
      backdrop(app),
      h("header", null, h("p", { class: "ath-eyebrow" }, `Season ${v.seasonNumber} · ${v.xp} of ${v.target} XP`), h("h1", { id: "ath-road-title" }, "Season road")),
      h("div", { class: "ath-spot" },
        avatar(app, { scene: false, className: "ath-spot-figure" }),
        h("article", { class: "ath-card", "data-detail": true, "data-state": state, "aria-live": "polite" },
          h("p", { class: "ath-card-num", "aria-hidden": "true" }, pad(selected.tier)),
          h("p", { class: "ath-card-state" }, state === "locked" ? markup(lockIcon(), "ath-lock") : null, `${STATE_TEXT[state]} · ${TYPE_LABEL[selected.reward.type]}`),
          rewardThumb(selected.reward, "ath-card-art"),
          h("h2", null, selected.reward.name),
          artStatus(selected.reward),
          rewardActions(app, selected))),
      h("ol", { class: "ath-rail", "aria-label": "Ten season tiers" }, v.tiers.map((t) => {
        const s = tierState(app, t);
        return h("li", null, h("button", {
          type: "button", class: `ath-jersey is-${s}`, "data-focus": `tier-${t.tier}`, "aria-current": t.tier === selected.tier ? "true" : undefined,
          "aria-label": `${tierSummary(t)}. ${STATE_TEXT[s]}. ${t.threshold} XP.`, onclick: () => app.actions.select(t.tier),
        }, h("b", null, pad(t.tier)), rewardThumb(t.reward, "ath-jersey-art"), h("small", null, t.owned ? STATE_TEXT[s] : `${t.threshold} XP`)));
      }))),
  ];
}

function locker(app) {
  const v = app.view;
  const honour = lookArt(app.character, "reward-coat", "Champion coat, an existing leaderboard reward");
  return [
    h("section", { class: "ath-lockers", "aria-labelledby": "ath-locker-title" },
      h("header", null, h("h1", { id: "ath-locker-title" }, "Locker room"), h("p", null, `Season ${v.seasonNumber}: ${v.tiers.filter((t) => t.owned).length} of 10 collected`)),
      h("ul", null, v.tiers.map((t) => {
        const s = tierState(app, t);
        return h("li", { class: `ath-locker is-${s}` },
          h("p", { class: "ath-plate" }, `No. ${pad(t.tier)}`),
          h("div", { class: "ath-inside" }, t.owned ? rewardThumb(t.reward) : markup(lockIcon(), "ath-door-lock")),
          h("h2", null, t.reward.name),
          h("p", { class: "ath-locker-state" }, t.owned ? `${STATE_TEXT[s]} · ${TYPE_LABEL[t.reward.type]}` : `Opens at ${t.threshold} XP`),
          t.owned && t.reward.type !== "apparel" && h("button", { type: "button", class: "btn", "data-focus": `equip-${t.reward.id}`, onclick: () => app.actions.equip(t.reward.id) }, s === "equipped" ? "Take off" : "Equip"));
      }))),
    h("div", { class: "ath-columns" },
      h("section", { class: "ath-career", "aria-labelledby": "ath-career-title" },
        h("header", null, h("h2", { id: "ath-career-title" }, "Career"), h("span", null, `${v.lifetimeXp} lifetime XP`)),
        h("table", null,
          h("thead", null, h("tr", null, ["Season", "XP", "Tiers", "Best run"].map((c) => h("th", { scope: "col" }, c)))),
          h("tbody", null,
            v.history.map((s) => h("tr", null, h("th", { scope: "row" }, s.name), h("td", null, String(s.xp)), h("td", null, `${s.tiers}/10`), h("td", null, String(s.best)))),
            h("tr", { class: "now" }, h("th", { scope: "row" }, `Season ${v.seasonNumber} (now)`), h("td", null, String(v.xp)), h("td", null, `${v.tiersReached}/10`), h("td", null, String(v.momentum.best))))),
        h("ul", { class: "ath-honours" }, v.achievements.map((a) => h("li", { class: a.earned ? "on" : "" },
          markup(a.earned ? emblemArt("emblem.spark") : lockIcon(), "ath-badge"), h("div", null, h("strong", null, a.name), h("small", null, a.earned ? "Earned" : a.how)))))),
      honour && h("section", { class: "ath-shelf", "aria-labelledby": "ath-shelf-title" },
        h("header", null, h("h2", { id: "ath-shelf-title" }, "Leaderboard honours")),
        markup(honour, "ath-shelf-art"),
        h("p", null, "Existing Elite, Podium and Champion rewards stay exactly as they are. This example shows approved artwork; it is not part of the season."))),
  ];
}

export function render(app, view) {
  const body = view === "pass" ? road(app) : view === "collection" ? locker(app) : arena(app);
  const el = h("div", { class: `ath ath-view-${view}` }, nav(app, view), body);
  return {
    el,
    mounted(flags) {
      if (flags.view) animate(el.querySelector(".ath-figure, .ath-spot-figure"), [{ transform: "translateX(46px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 700, easing: "cubic-bezier(.2,.8,.2,1)" });
      animate(el.querySelector(".ath-bar i"), [{ transform: `scaleX(${flags.imported && app.view.lastImport ? Math.min(1, app.view.lastImport.fromXp / app.view.target) : flags.view ? 0 : app.view.progress})` }, { transform: `scaleX(${app.view.progress})` }], { duration: 900, easing: "cubic-bezier(.2,.8,.2,1)" });
      if (flags.imported) animate(el.querySelector("[data-xp]"), [{ transform: "scale(1.9)", color: "#fff" }, { transform: "scale(1)" }], { duration: 800 });
    },
  };
}
