// Arena: Rise for the signed-in student: shared state, the character stage,
// My Arena, navigation and reward reveals. rise-pass.js and rise-collection.js
// draw the other two pages from the same state.
//
// Everything shown comes from GET /api/me/rise. The browser never computes XP,
// awards a tier or grants an item, and when Rise is off, the request fails or
// the session is not a student's, nothing here appears at all.
(() => {
  "use strict";

  const R = window.AcademicArenaAvatarRenderer;
  const $ = (id) => document.getElementById(id);
  const nav = $("rise-nav");
  if (!R || !nav) return;

  const PAGES = ["arena", "pass", "collection"];
  const ART = "assets/rise/";
  // Item key -> artwork. A key without a file (titles, or a future item) is drawn as its name.
  const ITEM_ART = Object.freeze({
    "rise.scene.night-laps": "scene-night-laps", "rise.scene.sunrise-stadium": "scene-sunrise-stadium", "rise.scene.the-summit": "scene-the-summit",
    "rise.emblem.spark-crest": "emblem-spark-crest.svg", "rise.emblem.ridgeline-crest": "emblem-ridgeline-crest.svg",
    "rise.frame.relay": "frame-relay.svg", "rise.accent.velocity": "accent-velocity.svg", "rise.banner.ascent-champion": "banner-ascent-champion.svg",
  });
  const SLOT_NAMES = Object.freeze({ title: "Title", emblem: "Emblem", scene: "Environment", frame: "Profile frame", accent: "Accent", banner: "Banner" });
  const MAJOR = new Set(["scene", "frame", "banner"]);
  const MAJOR_ITEMS = new Set(["rise.emblem.ridgeline-crest"]);

  // ---------- small DOM helpers ----------
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return node;
  }
  const fileFor = (item, small) => {
    const name = ITEM_ART[item];
    if (!name) return null;
    return name.startsWith("scene-") ? `${ART}${name}${small ? "-480" : ""}.webp` : `${ART}${name}`;
  };
  const sizeFor = (item) => item.startsWith("rise.scene.") ? { width: 480, height: 600 }
    : item.startsWith("rise.banner.") ? { width: 900, height: 200 } : item.startsWith("rise.accent.") ? { width: 480, height: 600 } : { width: 240, height: 248 };

  // The picture of one reward, on its own.
  function itemArt(item, label, { small = true } = {}) {
    const src = item && fileFor(item, small);
    if (!src) return el("span", { class: "rs-title-art", "aria-hidden": "true" }, el("span", { text: label || "Title" }));
    return el("img", { class: `rs-item-art rs-art-${item.split(".")[1]}`, src, alt: "", loading: "lazy", decoding: "async", ...sizeFor(item) });
  }

  // ---------- the character stage ----------
  // look: { kind: "v2", config } | { kind: "classic", base } | null.
  function figure(look, context) {
    const host = el("div", { class: "rs-figure", "data-kind": look?.kind || "none" });
    if (look?.kind === "v2" && R.illustrated?.supports(look.config)) {
      // The same renderer and catalogue the studio uses; the SVG is built from validated constants.
      host.innerHTML = R.render(look.config, { context, backdrop: false, sticker: false, frame: false, decorative: true });
    } else if (look?.kind === "classic") {
      host.append(el("img", { src: `assets/characters/${look.base}-3d${context === "portrait" ? "-face.jpg" : ".png"}`, alt: "", width: 418, height: 418, decoding: "async" }));
    } else if (context === "portrait") {
      // The renderer draws its neutral trophy for a look with no character. On
      // the full stage nothing is drawn, so the scene itself can be seen.
      host.innerHTML = R.render(window.AcademicArenaAvatarCatalog.DEFAULT_CONFIG, { context, decorative: true });
    }
    return host;
  }

  // Every slot is its own layer behind or beside the figure; none masks it.
  // loadout: { slot: itemKey }; labels: { itemKey: label }.
  function stage({ look, loadout = {}, labels = {}, small = false, name = "Your character" }) {
    const wearing = Object.values(loadout).map((key) => labels[key]).filter(Boolean);
    const root = el("div", { class: `rs-stage${small ? " rs-small" : ""}`, role: "img",
      "aria-label": `${name}${wearing.length ? `, with ${wearing.join(", ")}` : ""}` });
    root.append(el("img", { class: "rs-scene", src: fileFor(loadout.scene, small) || `${ART}scene-warm-up${small ? "-480" : ""}.webp`, alt: "", width: 960, height: 1200, decoding: "async" }));
    if (loadout.accent) root.append(el("img", { class: "rs-accent", src: fileFor(loadout.accent), alt: "", width: 480, height: 600 }));
    root.append(figure(look, "full"));
    if (loadout.frame) {
      root.append(el("div", { class: "rs-portrait" }, figure(look, "portrait"), el("img", { class: "rs-frame", src: fileFor(loadout.frame), alt: "", width: 200, height: 200 })));
    }
    if (loadout.emblem) root.append(el("img", { class: "rs-emblem", src: fileFor(loadout.emblem), alt: "", width: 240, height: 248 }));
    if (loadout.banner || loadout.title) {
      root.append(el("div", { class: `rs-plate${loadout.banner ? " rs-banner" : ""}` },
        loadout.banner ? el("img", { src: fileFor(loadout.banner), alt: "", width: 900, height: 200 }) : null,
        el("span", { text: labels[loadout.title] || labels[loadout.banner] || "" })));
    }
    return root;
  }

  // ---------- state ----------
  const state = { status: "off", data: null, journey: { thresholds: [], change: null }, look: null, hasCharacter: false, notice: "" };
  const listeners = [];
  let api = null;
  let detail = null;
  let epoch = 0;
  let loadSeq = 0;
  let lastLoad = 0;
  let landed = false;
  let navigated = false;

  const labels = () => Object.fromEntries([...(state.data?.track || []), ...(state.data?.owned || [])].map((row) => [row.item, row.label]));
  const owns = (item) => (state.data?.owned || []).some((row) => row.item === item);
  const fresh = (item) => (state.data?.receipts || []).some((row) => row.item === item);
  // Every reward the student can see: the season track plus anything else they own.
  function rewards() {
    const rows = (state.data?.track || []).map((row) => ({ ...row, owned: owns(row.item) || row.owned }));
    for (const row of state.data?.owned || []) if (!rows.some((known) => known.item === row.item)) rows.push({ ...row, tier: null, owned: true });
    return rows;
  }
  function render() {
    const on = state.status !== "off";
    nav.hidden = !on;
    document.documentElement.dataset.rise = on ? "on" : "off";
    renderArena();
    for (const listener of listeners) listener();
  }
  const current = () => PAGES.find((page) => $(`page-${page}`)?.hidden === false) || null;
  function go(page) {
    detail?.showPage(page);
    // Move focus to the new page's heading, so keyboard and screen-reader users follow.
    const heading = $(`${page}-title`);
    heading?.focus({ preventScroll: true });
  }

  async function lookFor(features) {
    try {
      if (features.characterStudioV2) {
        const saved = await api.student.getCharacterV2();
        if (saved.activeLook === "v2" && saved.v2) return { kind: "v2", config: saved.v2 };
        return saved.classic ? { kind: "classic", base: saved.classic.base } : null;
      }
      const saved = await api.student.getMyCharacter();
      return saved?.base ? { kind: "classic", base: saved.base } : null;
    } catch { return null; }
  }

  async function load({ quiet = false } = {}) {
    const at = epoch;
    const mine = ++loadSeq;
    lastLoad = Date.now();
    const superseded = () => at !== epoch || mine !== loadSeq;
    try {
      const data = await api.student.getRise();
      if (superseded()) return;
      if (data.state === "unavailable") { clear(); return; }
      const [journey, look] = await Promise.all([
        data.progress ? api.student.riseJourney().catch(() => null) : null,
        lookFor(detail.features()),
      ]);
      if (superseded()) return;
      state.data = data;
      state.journey = journey || { thresholds: [], change: null };
      state.look = look;
      state.status = "ready";
      state.notice = "";
      render();
      land();
      reveal();
    } catch (error) {
      if (superseded()) return;
      if (error?.code === "unauthorized") { detail?.sessionEnded?.(); return; }
      // Keep what is on screen; say plainly that it may be out of date. If there
      // is nothing yet, show nothing rather than a page that looks like a zero.
      if (state.status === "ready" || state.status === "error") {
        if (!quiet) { state.notice = "We couldn't refresh just now. What you see may be out of date."; render(); }
        if (state.status === "error") render();
      } else if (current()) { state.status = "error"; render(); }
    }
  }

  // A signed-in student starts on My Arena, unless they asked for something else.
  function land() {
    if (landed) return;
    landed = true;
    if (navigated || window.location.search || current()) return;
    if (document.querySelector("#page-leaderboard")?.hidden === false) detail?.showPage("arena");
  }

  function clear() {
    const leaving = current();
    state.status = "off";
    state.data = null;
    state.look = null;
    state.journey = { thresholds: [], change: null };
    state.notice = "";
    closeReveal(false);
    document.querySelectorAll("dialog.rs-dialog").forEach((node) => node.close());
    render();
    for (const page of PAGES) $(`${page}-body`)?.replaceChildren();
    if (leaving) detail?.showPage("leaderboard");
  }

  async function equip(slot, item) {
    const at = epoch;
    try {
      await api.student.equipRise(slot, item);
    } catch (error) {
      if (at !== epoch) return false;
      if (error?.code === "unauthorized") { detail?.sessionEnded?.(); return false; }
      announce(error?.code === "item_not_owned" ? "You don't own that reward yet, so it wasn't equipped."
        : "That change wasn't saved. Try again in a moment.");
      await load({ quiet: true });
      return false;
    }
    if (at !== epoch) return false;
    const loadout = { ...state.data.loadout };
    if (item) loadout[slot] = item; else delete loadout[slot];
    state.data = { ...state.data, loadout };
    announce(item ? `${labels()[item]} equipped. Only you can see it.` : `${SLOT_NAMES[slot]} removed.`);
    render();
    return true;
  }

  function announce(message) {
    const node = $("rise-announce");
    node.textContent = "";
    window.setTimeout(() => { node.textContent = message; }, 30);
  }

  // ---------- shared page furniture ----------
  function tabs(active) {
    return el("nav", { class: "rs-tabs", "aria-label": "Arena pages" },
      [["arena", "My Arena"], ["pass", "Arena Pass"], ["collection", "The Collection"]].map(([page, label]) =>
        el("button", { type: "button", "aria-current": page === active ? "page" : null, text: label, onclick: () => go(page) })));
  }
  function errorPanel() {
    return el("div", { class: "rs-empty", role: "alert" },
      el("h2", { text: "Rise didn't load" }), el("p", { text: "Nothing is lost. Your progress and rewards are safe on the server." }),
      el("button", { type: "button", class: "button-solid", text: "Try again", onclick: () => void load() }));
  }

  // ---------- My Arena ----------
  const MISSION_WORDS = Object.freeze({ met: "Done", "not-met": "Not reached", pending: "Not in yet", "not-applicable": "Not this week" });
  const MISSION_NAMES = Object.freeze({ attendance: "Weekly attendance goal", quiz: "Quiz", workshop: "Workshop" });
  const number = (value) => Number(value || 0).toLocaleString("en-GB");

  // The next tier's first unowned reward, and how far away it is.
  function nextReward() {
    const { progress, track } = state.data;
    if (!progress || progress.complete) return null;
    // The next reward the student doesn't already have (one may be owned from an earlier season).
    const ahead = track.filter((row) => row.tier > progress.tier);
    const next = ahead.find((row) => !owns(row.item)) || ahead[0];
    return next ? { ...next, toGo: state.journey.thresholds[next.tier - 1] !== undefined ? Math.max(0, state.journey.thresholds[next.tier - 1] - progress.xp) : progress.xpToNextTier } : null;
  }

  // Progress between the tier reached and the next one, from server thresholds.
  function segment() {
    const progress = state.data.progress;
    const t = state.journey.thresholds;
    if (!progress || progress.complete) return 1;
    const from = progress.tier ? t[progress.tier - 1] : 0;
    const to = t[progress.tier];
    return to > from ? Math.min(1, Math.max(0, (progress.xp - from) / (to - from))) : 0;
  }

  function meter(label) {
    const value = Math.round(segment() * 100);
    const bar = el("i");
    bar.style.setProperty("--fill", `${value}%`);
    return el("div", { class: "rs-meter", role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": value }, bar);
  }

  function changeNote() {
    const change = state.journey.change;
    const progress = state.data.progress;
    if (!change || !progress) return null;
    const xp = progress.xp - change.previousXp;
    const tiers = progress.tier - change.previousTier;
    if (!xp && !tiers) return null;
    const text = xp < 0 || tiers < 0 ? "Your records were updated and your total changed."
      : `+${number(xp)} XP${tiers > 0 ? ` and ${tiers} new tier${tiers > 1 ? "s" : ""}` : ""} since you last looked.`;
    return el("p", { class: "rs-change" }, el("b", { text: xp < 0 || tiers < 0 ? "Updated" : "New" }), ` ${text}`);
  }

  function ticket() {
    const reward = nextReward();
    const { progress } = state.data;
    if (progress?.complete) {
      return el("div", { class: "rs-ticket rs-ticket-done" }, el("div", { class: "rs-ticket-art" }, itemArt("rise.scene.the-summit", "The Summit")),
        el("div", {}, el("p", { class: "rs-kicker", text: "Season complete" }), el("h3", { text: "Summit reached" }),
          el("p", { text: "All ten rewards are yours to keep." })),
        el("button", { type: "button", class: "button-solid", text: "Open Collection", onclick: () => go("collection") }));
    }
    if (!reward) return null;
    return el("div", { class: "rs-ticket" }, el("div", { class: "rs-ticket-art" }, itemArt(reward.item, reward.label)),
      el("div", {}, el("p", { class: "rs-kicker", text: `Next reward · Tier ${reward.tier}` }), el("h3", { text: reward.label }),
        el("p", { text: owns(reward.item) ? `${SLOT_NAMES[reward.slot]} · already yours` : reward.toGo !== null ? `${SLOT_NAMES[reward.slot]} · ${number(reward.toGo)} XP to go` : SLOT_NAMES[reward.slot] })),
      el("button", { type: "button", class: "button-solid", text: "View Arena Pass", onclick: () => go("pass") }));
  }

  function hero() {
    const { data } = state;
    const progress = data.progress;
    const panel = el("div", { class: "rs-hero-copy" },
      el("p", { class: "rs-kicker", text: data.season ? `Academic Arena: Rise · ${data.season.synthetic ? "Fictional test season" : "Season"}` : "Academic Arena: Rise" }),
      el("h1", { id: "arena-title", class: "rs-season", tabindex: "-1", text: data.season ? data.season.title : "My Arena" }),
      data.state === "closed" ? el("p", { class: "rs-flag", text: "This season has ended. Your results and rewards are kept." }) : null,
      changeNote());
    if (progress) {
      panel.append(
        el("div", { class: "rs-score" },
          el("p", {}, el("strong", { text: number(progress.xp) }), el("span", { text: "Season XP" })),
          el("p", {}, el("strong", { text: `${progress.tier}` }), el("span", { text: "of 10 tiers" }))),
        meter(progress.complete ? "Season complete" : "Progress to the next tier"),
        el("p", { class: "rs-next-line", text: progress.complete ? "Every tier reached." : progress.xpToNextTier !== null ? `${number(progress.xpToNextTier)} XP to tier ${progress.tier + 1}` : "" }),
        ticket());
    } else if (data.state === "pending") {
      panel.append(el("div", { class: "rs-empty rs-on-dark" }, el("h2", { text: "Your season is being set up" }),
        el("p", { text: "Your first participation records haven't been verified yet. Nothing has been counted against you." }),
        el("button", { type: "button", class: "button-solid", text: "Explore the Arena Pass", onclick: () => go("pass") })));
    } else {
      panel.append(el("div", { class: "rs-empty rs-on-dark" }, el("h2", { text: "No season is running for you" }),
        el("p", { text: "When a new season opens, your progress appears here. Everything you've earned stays in your Collection." }),
        el("button", { type: "button", class: "button-solid", text: "Open Collection", onclick: () => go("collection") })));
    }
    return el("section", { class: "rs-hero", "aria-label": "Your season" },
      el("div", { class: "rs-hero-stage" },
        stage({ look: state.look, loadout: data.loadout, labels: labels() }),
        el("button", { type: "button", class: "rs-stage-edit", text: state.look ? "Edit in Character Studio" : "Choose your character", onclick: () => go("avatar") })),
      panel);
  }

  function missionBoard() {
    const weeks = state.data.weeks;
    if (!weeks.length) return null;
    // The first week still waiting on records, else the last one.
    const found = weeks.find((week) => week.attendance === "pending") || weeks.at(-1);
    // A week still waiting on records shows nothing as missed: activities may not be in either.
    const focus = found.attendance === "pending"
      ? { ...found, quiz: found.quiz === "not-met" ? "pending" : found.quiz, workshop: found.workshop === "not-met" ? "pending" : found.workshop }
      : found;
    return el("section", { class: "rs-board", "aria-labelledby": "rs-board-title" },
      el("p", { class: "rs-kicker", text: "Mission board" }),
      el("h2", { id: "rs-board-title", text: focus.label || `Week ${focus.week}` }),
      el("ul", { class: "rs-missions" }, Object.entries(MISSION_NAMES).filter(([kind]) => focus[kind] !== "not-applicable").map(([kind, name]) =>
        el("li", { "data-state": focus[kind] }, el("span", { class: "rs-tick", "aria-hidden": "true" }), el("b", { text: name }), el("em", { text: MISSION_WORDS[focus[kind]] })))),
      state.data.progress?.awaitingVerification ? el("p", { class: "rs-note", text: "Some weeks are still being verified. Waiting weeks don't count against you." }) : null,
      el("h3", { text: "Weekly goals this season" }),
      el("ol", { class: "rs-weeks" }, weeks.map((week) => el("li", { "data-state": week.attendance, title: `${week.label || `Week ${week.week}`}: ${MISSION_WORDS[week.attendance]}` },
        el("span", { "aria-hidden": "true", text: week.week }), el("span", { class: "sr-only", text: `${week.label || `Week ${week.week}`}: ${MISSION_WORDS[week.attendance]}` })))),
      el("p", { class: "rs-legend", "aria-hidden": "true" }, ["met", "pending", "not-met"].map((key) => el("span", { "data-state": key, text: MISSION_WORDS[key] }))));
  }

  const achievementName = (key) => key === "momentum-4" ? "Four weeks of momentum" : key === "momentum-8" ? "Eight weeks of momentum"
    : key.startsWith("pass:") ? `Completed the ${state.data.history.find((row) => row.key === key.slice(5))?.title || (state.data.season?.key === key.slice(5) ? state.data.season.title : "season")} Arena Pass` : "Achievement";

  function momentum() {
    const progress = state.data.progress;
    const owned = state.data.owned.length;
    return el("section", { class: "rs-side", "aria-label": "Momentum and achievements" },
      progress ? el("div", { class: "rs-momentum" },
        el("p", { class: "rs-kicker", text: "Momentum" }),
        el("p", { class: "rs-big" }, el("strong", { text: number(progress.momentum.current) }), el("span", { text: progress.momentum.current === 1 ? "week in a row" : "weeks in a row" })),
        el("p", { text: `Personal best: ${number(progress.momentum.best)}` }),
        el("p", { class: "rs-note", text: progress.momentum.graceAvailable ? "Your grace week is unused: one missed week won't break your run." : "Your grace week is used for this season." })) : null,
      el("div", { class: "rs-highlights" },
        el("p", { class: "rs-kicker", text: "Lifetime" }),
        el("p", { class: "rs-big" }, el("strong", { text: number(state.data.lifetimeXp) }), el("span", { text: "XP" })),
        state.data.achievements.length
          ? el("ul", {}, state.data.achievements.slice(-3).map((key) => el("li", { text: achievementName(key) })))
          : el("p", { class: "rs-note", text: "Achievements appear here as you build momentum and finish seasons." }),
        el("button", { type: "button", class: "rs-link", text: `Open The Collection (${owned} ${owned === 1 ? "reward" : "rewards"}) →`, onclick: () => go("collection") })));
  }

  function newShelf() {
    const rows = state.data.receipts;
    if (!rows.length) return null;
    return el("section", { class: "rs-new", "aria-label": "Newly earned" },
      el("div", {}, el("p", { class: "rs-kicker", text: "Newly earned" }), el("h2", { text: `${rows.length} new ${rows.length === 1 ? "reward" : "rewards"}` })),
      el("ul", {}, rows.map((row) => el("li", {}, itemArt(row.item, row.label), el("b", { text: row.label })))),
      el("button", { type: "button", class: "button-solid", text: "Reveal", onclick: () => openReveal(rows) }));
  }

  function renderArena() {
    const body = $("arena-body");
    if (!body) return;
    if (state.status === "error") { body.replaceChildren(errorPanel()); return; }
    if (state.status !== "ready") return;
    const { data } = state;
    body.replaceChildren(...[
      tabs("arena"),
      state.notice ? el("p", { class: "rs-banner-note", role: "status", text: state.notice }) : null,
      data.updating ? el("p", { class: "rs-banner-note", role: "status", text: "New records arrived and your totals are still being updated." }) : null,
      data.progress?.correctedAt ? el("p", { class: "rs-banner-note", text: "Staff corrected some records this season. Your totals reflect the correction." }) : null,
      hero(),
      newShelf(),
      el("div", { class: "rs-columns" }, missionBoard(), momentum()),
    ].filter(Boolean));
  }

  // ---------- reveals ----------
  const dialog = $("rise-reveal");
  let queue = [];
  let position = 0;
  const seenThisTab = new Set();
  const major = (row) => MAJOR.has(row.slot) || MAJOR_ITEMS.has(row.item);

  // Opens by itself once per tab for unseen major rewards, on a Rise page only.
  // Small ones wait on the "newly earned" shelf until the student asks.
  function reveal() {
    if (dialog.open) {
      // Another tab may have acknowledged these already.
      if (!queue.slice(position).some((row) => state.data?.receipts.some((known) => known.id === row.id))) closeReveal(false);
      return;
    }
    if (!current() || document.visibilityState !== "visible" || document.querySelector("dialog[open]")) return;
    const unseen = (state.data?.receipts || []).filter((row) => !seenThisTab.has(row.id));
    if (unseen.some(major)) openReveal(unseen);
  }
  function openReveal(rows) {
    queue = [...rows].sort((a, b) => Number(major(a)) - Number(major(b)));
    // Lead with the biggest moments.
    queue.reverse();
    position = 0;
    for (const row of queue) seenThisTab.add(row.id);
    drawReveal();
    dialog.showModal();
  }
  function drawReveal() {
    const row = queue[position];
    const complete = state.data.progress?.complete && row.item === "rise.scene.the-summit";
    const equipped = state.data.loadout[row.slot] === row.item;
    const last = position === queue.length - 1;
    dialog.className = `rs-dialog rs-reveal${complete ? " rs-finale" : ""}${major(row) ? "" : " rs-minor"}`;
    dialog.replaceChildren(
      el("div", { class: "rs-reveal-art" },
        row.slot === "title" ? itemArt(row.item, row.label)
          : stage({ look: state.look, loadout: { ...state.data.loadout, [row.slot]: row.item }, labels: labels(), small: true })),
      el("div", { class: "rs-reveal-copy" },
        el("p", { class: "rs-kicker", text: complete ? `${state.data.season.title} complete` : `${SLOT_NAMES[row.slot]} unlocked` }),
        el("h2", { id: "rise-reveal-title", text: complete ? "You reached the summit" : row.label }),
        el("p", { text: complete ? `${row.label} is yours, along with every reward on the way up.`
          : "Earned through your participation, and yours to keep." }),
        el("div", { class: "rs-actions" },
          equipped ? el("p", { class: "rs-equipped-word", text: "Equipped" })
            : el("button", { type: "button", class: "button-solid", text: "Equip it", onclick: async () => { if (await equip(row.slot, row.item)) drawReveal(); } }),
          el("button", { type: "button", text: "View in Collection", onclick: () => { closeReveal(true); go("collection"); } }),
          el("button", { type: "button", text: last ? "Done" : `Next (${position + 1} of ${queue.length})`, onclick: () => advance() })),
        queue.length > 1 && !last ? el("button", { type: "button", class: "rs-link", text: "Skip all", onclick: () => closeReveal(true) }) : null));
    dialog.querySelector(".rs-actions button")?.focus();
  }
  async function acknowledge(rows) {
    const at = epoch;
    const ids = rows.map((row) => row.id).filter((id) => state.data?.receipts.some((known) => known.id === id));
    if (!ids.length) return;
    try {
      await api.student.acknowledgeRise(ids);
    } catch { return; } // Still unseen on the server: it will be offered again. Ownership is unaffected.
    if (at !== epoch || !state.data) return;
    state.data = { ...state.data, receipts: state.data.receipts.filter((row) => !ids.includes(row.id)) };
    render();
  }
  function advance() {
    void acknowledge([queue[position]]);
    position += 1;
    if (position >= queue.length) { closeReveal(false); return; }
    drawReveal();
  }
  function closeReveal(dismissed) {
    const rest = dismissed ? queue.slice(position) : [];
    queue = [];
    position = 0;
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
    if (rest.length) void acknowledge(rest);
  }
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); closeReveal(true); });

  // ---------- session ----------
  function eligible(next) {
    if (!next?.api || next.api.mode !== "production") return false;
    const session = next.session || {};
    return session.authenticated === true && session.user?.role === "student" && session.user?.mustChangePassword !== true &&
      next.features?.().studentSignIn === true;
  }
  function onSession(next) {
    detail = next;
    api = next.api;
    epoch += 1;
    seenThisTab.clear();
    if (!eligible(next)) { landed = false; if (state.status !== "off") clear(); return; }
    void load();
  }

  document.addEventListener("click", (event) => { if (event.target.closest?.(".nav-link")) navigated = true; }, true);
  window.addEventListener("arena:page", (event) => {
    if (!PAGES.includes(event.detail) || state.status === "off" || !detail || !eligible(detail)) return;
    render();
    if (Date.now() - lastLoad > 2_000) void load({ quiet: true });
    else reveal();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.status !== "off" && Date.now() - lastLoad > 30_000) void load({ quiet: true });
  });
  window.addEventListener("arena:v2-saved", () => { if (state.status !== "off") void load({ quiet: true }); });

  window.AcademicArenaRise = Object.freeze({
    state, el, stage, itemArt, tabs, go, equip, load, owns, fresh, rewards, labels, errorPanel, number, segment, achievementName,
    SLOT_NAMES, onRender: (listener) => listeners.push(listener),
  });

  window.addEventListener("arena:session", (event) => onSession(event.detail));
  const announced = window.AcademicArenaSession?.latest?.();
  if (announced) onSession(announced);
})();
