// The Collection (display cases and season history) and the season gear panel
// inside Character Studio. Both change only this student's private loadout.
(() => {
  "use strict";

  const rise = window.AcademicArenaRise;
  const inspect = window.AcademicArenaRiseInspect;
  const $ = (id) => document.getElementById(id);
  if (!rise || !inspect) return;
  const { el, art, itemArt, stage, state, number, SLOT_NAMES } = rise;

  const SLOT_ORDER = ["title", "emblem", "scene", "frame", "accent", "banner"];
  const FILTERS = [["all", "All"], ["owned", "Owned"], ["title", "Titles"], ["emblem", "Emblems"], ["scene", "Environments"],
    ["frame", "Frames"], ["accent", "Accents"], ["banner", "Banners"]];
  let filter = "all";

  function caseFor(row) {
    const owned = rise.owns(row.item);
    const equipped = state.data.loadout[row.slot] === row.item;
    const isNew = rise.fresh(row.item);
    const words = equipped ? "Equipped" : owned ? "Owned" : "Locked";
    // By key, not tier: an archived season has no track, and the final reward keeps its place.
    const crown = row.item === "rise.scene.the-summit";
    return el("li", { class: crown ? "rc-crown" : null }, el("button", { type: "button", class: "rc-case", "data-item": row.item, "data-slot": row.slot,
      "data-state": equipped ? "equipped" : owned ? "owned" : "locked",
      "aria-label": `${row.label}, ${SLOT_NAMES[row.slot]}. ${words}${isNew ? ", new" : ""}. Open details.`, onclick: () => inspect(row.item) },
      el("span", { class: "rc-glass" }, itemArt(row.item, row.label, { small: !crown }), isNew ? el("i", { text: "New" }) : null),
      el("strong", { text: row.label }),
      el("em", { text: `${SLOT_NAMES[row.slot]} · ${words}${!owned && row.tier ? ` · Tier ${row.tier}` : ""}` })));
  }

  function history() {
    const past = state.data.history;
    return el("section", { class: "rc-history", "aria-labelledby": "rc-history-title" },
      el("h2", { id: "rc-history-title", tabindex: "-1", text: "Season history" }),
      past.length ? el("ol", {}, past.map((season) => el("li", { "data-complete": season.complete ? "yes" : "no" },
        el("img", { src: art("insignia-ascent", "t"), alt: "", width: 128, height: 135, loading: "lazy", decoding: "async" }),
        el("div", {}, el("h3", { text: season.title }), el("p", { text: season.complete ? "Completed · every tier reached" : `Finished at tier ${season.tier} of 10` })),
        el("dl", {}, el("div", {}, el("dt", { text: "XP" }), el("dd", { text: number(season.xp) })),
          el("div", {}, el("dt", { text: "Best momentum" }), el("dd", { text: number(season.bestMomentum) }))))))
        : el("p", { class: "rs-note", text: "Finished seasons are archived here, with your final tier and personal bests." }));
  }

  // A completed circuit gets its own stage at the top of the room.
  function showcase() {
    const current = state.data.progress?.complete ? state.data.season?.title : null;
    const title = current || state.data.history.find((season) => season.complete)?.title;
    if (!title) return null;
    return el("section", { class: "rc-showcase", "aria-label": `${title}: season complete` },
      el("div", { class: "rc-showcase-stage" }, stage({ look: state.look, loadout: state.data.loadout, labels: rise.labels(), small: true })),
      el("div", { class: "rc-showcase-copy" },
        el("img", { src: art("insignia-ascent"), alt: "", width: 360, height: 380, loading: "lazy", decoding: "async" }),
        el("p", { class: "rs-kicker", text: "Season complete" }),
        el("h2", { text: `${title} champion` }),
        el("p", { text: "Every checkpoint on the circuit reached." })));
  }

  function records() {
    const { data } = state;
    const bests = [data.progress?.momentum.best || 0, ...data.history.map((season) => season.bestMomentum)];
    const tiers = [data.progress?.tier || 0, ...data.history.map((season) => season.tier)];
    return el("section", { class: "rc-records", "aria-labelledby": "rc-records-title" },
      el("h2", { id: "rc-records-title", text: "Achievements and personal bests" }),
      el("dl", {}, [["Lifetime XP", data.lifetimeXp], ["Longest momentum", Math.max(...bests)], ["Highest tier", Math.max(...tiers)]]
        .map(([term, value]) => el("div", {}, el("dt", { text: term }), el("dd", { text: number(value) })))),
      data.achievements.length ? el("ul", {}, data.achievements.map((key) => el("li", { "data-kind": key.startsWith("pass:") ? "pass" : "momentum" },
        key.startsWith("pass:") ? el("img", { src: art("insignia-ascent", "t"), alt: "", width: 128, height: 135, loading: "lazy" })
          : el("span", { "aria-hidden": "true", text: key.split("-")[1] }), rise.achievementName(key))))
        : el("p", { class: "rs-note", text: "No achievements yet. Four weeks in a row earns the first." }));
  }

  function renderCollection() {
    const body = $("collection-body");
    if (state.status === "error") { body.replaceChildren(rise.errorPanel()); return; }
    if (state.status !== "ready") return;
    const rows = rise.rewards();
    const shown = rows.filter((row) => filter === "all" || (filter === "owned" ? rise.owns(row.item) : row.slot === filter));
    const owned = rows.filter((row) => rise.owns(row.item)).length;
    const focused = body.contains(document.activeElement) ? document.activeElement.dataset.filter : null;
    const onHistory = document.activeElement?.id === "rc-history-title";
    body.replaceChildren(...[rise.tabs("collection"),
      el("header", { class: "rc-head" }, el("div", {},
        el("p", { class: "rs-kicker", text: "The Collection" }),
        el("h1", { id: "collection-title", class: "rs-season", tabindex: "-1", text: "What you've earned" }),
        el("p", { text: rows.length ? `${owned} of ${rows.length} rewards owned. Owned rewards are yours for good.` : "Your rewards will be displayed here." })),
        el("img", { src: art("insignia-ascent"), alt: "Ascent season insignia", width: 360, height: 380, decoding: "async" })),
      showcase(),
      el("div", { class: "rc-filters", role: "group", "aria-label": "Show" }, FILTERS.map(([key, label]) =>
        el("button", { type: "button", "data-filter": key, "aria-pressed": filter === key ? "true" : "false", text: label,
          onclick: () => { filter = key; renderCollection(); } }))),
      shown.length ? el("ul", { class: "rc-cases" }, shown.map(caseFor))
        : el("div", { class: "rs-empty" }, el("h2", { text: filter === "owned" ? "Your first display case is waiting" : "Nothing in this group yet" }),
          el("p", { text: "Rewards arrive as you reach checkpoints on the Arena Pass." }),
          el("button", { type: "button", class: "button-solid", text: "View Arena Pass", onclick: () => rise.go("pass") })),
      records(), history()].filter(Boolean));
    if (focused) body.querySelector(`[data-filter="${focused}"]`)?.focus();
    if (onHistory) $("rc-history-title")?.focus({ preventScroll: true });
  }

  // ---------- Character Studio: season gear ----------
  function renderGear() {
    const panel = $("rise-gear");
    if (!panel) return;
    if (state.status !== "ready" || !rise.rewards().length) { panel.hidden = true; panel.replaceChildren(); return; }
    panel.hidden = false;
    const rows = rise.rewards();
    const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.choice : null;
    const groups = SLOT_ORDER.map((slot) => {
      const items = rows.filter((row) => row.slot === slot);
      if (!items.length) return null;
      const equipped = state.data.loadout[slot] || null;
      const option = (row) => {
        const owned = !row || rise.owns(row.item);
        const pressed = (row?.item || null) === equipped;
        return el("button", { type: "button", "data-choice": `${slot}:${row?.item || "none"}`, "data-item": row?.item, "data-locked": owned ? "no" : "yes",
          "aria-pressed": owned ? String(pressed) : null, "aria-label": row ? `${row.label}${owned ? "" : ". Locked, opens a preview"}` : `No ${SLOT_NAMES[slot].toLowerCase()}`,
          onclick: () => (owned ? void rise.equip(slot, row?.item || null) : inspect(row.item)) },
          el("span", { class: "rg-thumb", "aria-hidden": "true" }, row ? itemArt(row.item, row.label) : null),
          el("span", { text: row ? row.label : "None" }), owned ? null : el("em", { text: "Locked · preview" }));
      };
      return el("fieldset", {}, el("legend", { text: SLOT_NAMES[slot] }), el("div", { class: "rg-options" }, option(null), items.map(option)));
    });
    panel.replaceChildren(
      el("div", { class: "rg-preview" }, stage({ look: state.look, loadout: state.data.loadout, labels: rise.labels(), small: true })),
      el("div", { class: "rg-controls" },
        el("p", { class: "rs-kicker", text: "Academic Arena: Rise" }),
        el("h2", { id: "rise-gear-title", tabindex: "-1", text: "Season gear" }),
        el("p", { class: "rs-note", text: "Dress your saved character. Choices save as you make them, only you can see them, and your character, outfit and public display stay exactly as they are." }),
        state.look ? null : el("p", { class: "rs-note", text: "Save a character above to see it wearing your gear." }),
        ...groups.filter(Boolean)));
    if (focused) panel.querySelector(`[data-choice="${focused}"]`)?.focus({ preventScroll: true });
  }

  // The studio is long on a phone: a shortcut near its top jumps to the gear.
  const jump = $("rise-gear-jump");
  jump?.addEventListener("click", () => {
    const heading = $("rise-gear-title");
    if (!heading) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    heading.focus({ preventScroll: true });
  });

  rise.onRender(() => { renderCollection(); renderGear(); if (jump) jump.hidden = $("rise-gear")?.hidden !== false; });
})();
