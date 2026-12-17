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
  // Logical name -> hashed file (assets/rise-art-map.js). "s" is the small-screen
  // file, "t" the thumbnail; a missing size falls back to the full one.
  const FILES = window.AcademicArenaRiseArt || {};
  const art = (id, size) => (size && FILES[`${id}@${size}`]) || FILES[id] || null;
  // Item key -> artwork. A key without a file (titles, or a future item) is drawn as its name.
  const ITEM_ART = Object.freeze({
    "rise.scene.night-laps": "scene-night-laps", "rise.scene.sunrise-stadium": "scene-sunrise-stadium", "rise.scene.the-summit": "scene-the-summit",
    "rise.emblem.spark-crest": "emblem-spark-crest", "rise.emblem.ridgeline-crest": "emblem-ridgeline-crest",
    "rise.frame.relay": "frame-relay", "rise.accent.velocity": "accent-velocity", "rise.banner.ascent-champion": "banner-ascent-champion",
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
  // Intrinsic sizes, so nothing shifts while a picture arrives.
  const ITEM_SIZE = { scene: [240, 300], accent: [240, 240], frame: [200, 200], banner: [450, 140], emblem: [160, 194] };
  // Which file suits a reward shown on its own, small (a card) or large (inspection, reveal).
  const itemFile = (item, large) => {
    const slot = item?.split(".")[1];
    const name = ITEM_ART[item];
    if (!name) return null;
    if (slot === "scene" || slot === "accent") return art(name, large ? "s" : "t");
    if (slot === "banner") return art(name, large ? "" : "s");
    return art(name, large ? "" : "t");
  };

  // The picture of one reward, on its own.
  function itemArt(item, label, { small = true, eager = false } = {}) {
    const src = itemFile(item, !small);
    if (!src) return el("span", { class: "rs-title-art", "aria-hidden": "true" }, el("span", { text: label || "Title" }));
    const [width, height] = ITEM_SIZE[item.split(".")[1]];
    return el("img", { class: `rs-item-art rs-art-${item.split(".")[1]}`, src, alt: "", loading: eager ? null : "lazy", decoding: "async", width, height });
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
  // The title and banner are a nameplate below the picture, never on it, so
  // nothing about a character (hands, belongings, a wheelchair) is hidden.
  // loadout: { slot: itemKey }; labels: { itemKey: label }.
  function stage({ look, loadout = {}, labels = {}, small = false, name = "Your character" }) {
    const wearing = Object.values(loadout).map((key) => labels[key]).filter(Boolean);
    const root = el("div", { class: `rs-stage${small ? " rs-small" : ""}`, role: "img",
      "aria-label": `${name}${wearing.length ? `, with ${wearing.join(", ")}` : ""}` });
    const scene = ITEM_ART[loadout.scene] || "scene-warm-up";
    root.append(el("img", { class: "rs-scene", src: art(scene, "s"), srcset: small ? null : `${art(scene, "s")} 480w, ${art(scene)} 960w`,
      sizes: small ? null : "(max-width: 750px) 94vw, 460px", alt: "", width: 960, height: 1200, decoding: "async", fetchpriority: small ? null : "high" }));
    if (loadout.accent) root.append(el("img", { class: "rs-accent", src: art(ITEM_ART[loadout.accent], small ? "s" : ""), alt: "", width: 960, height: 1200, decoding: "async" }));
    // Ground shade between the scene and the figure, so the figure sits in the picture.
    root.append(el("i", { class: "rs-ground", "aria-hidden": "true" }), figure(look, "full"));
    if (loadout.frame) {
      root.append(el("div", { class: "rs-portrait" }, figure(look, "portrait"), el("img", { class: "rs-frame", src: art(ITEM_ART[loadout.frame], small ? "t" : ""), alt: "", width: 600, height: 600 })));
    }
    if (loadout.emblem) root.append(el("img", { class: "rs-emblem", src: art(ITEM_ART[loadout.emblem], small ? "t" : ""), alt: "", width: 160, height: 194 }));
    const plate = loadout.banner || loadout.title
      ? el("div", { class: "rs-nameplate" }, el("div", { class: `rs-plate${loadout.banner ? " rs-banner" : ""}` },
        loadout.banner ? el("img", { src: art(ITEM_ART[loadout.banner], small ? "s" : ""), alt: "", width: 900, height: 281 }) : null,
        el("span", { text: labels[loadout.title] || labels[loadout.banner] || "" })))
      : null;
    const whole = plate ? el("div", { class: "rs-look" }, root, plate) : root;
    // Small stages sit on pages that are usually hidden: fetch their art only when shown.
    if (small) for (const image of whole.querySelectorAll("img")) image.loading = "lazy";
    return whole;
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

  // Rewards between here and the next new one that the student already has (from
  // an earlier season or a staff grant), so the two XP figures never look at odds.
  function alreadyOwnedNext() {
    const { progress, track } = state.data;
    if (!progress || progress.complete) return [];
    return track.filter((row) => row.tier === progress.tier + 1 && owns(row.item)).map((row) => row.label);
  }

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

  // The XP inside the current tier interval, for the words under the bar.
  function interval() {
    const progress = state.data.progress;
    const t = state.journey.thresholds;
    if (!progress || progress.complete || t[progress.tier] === undefined) return null;
    const from = progress.tier ? t[progress.tier - 1] : 0;
    return { tier: progress.tier, into: Math.max(0, progress.xp - from), size: t[progress.tier] - from };
  }

  // The bar is this tier's stretch only, never the whole season, and says so.
  function meter(label) {
    const value = Math.round(segment() * 100);
    const bar = el("i");
    bar.style.setProperty("--fill", `${value}%`);
    const span = interval();
    const words = span ? `${number(span.into)} of ${number(span.size)} XP in this tier` : null;
    return el("div", { class: "rs-tier" },
      el("div", { class: "rs-meter", role: "progressbar", "aria-label": label, "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": value, "aria-valuetext": words }, bar),
      span ? el("p", { class: "rs-tier-span" }, el("span", { text: span.tier ? `Tier ${span.tier}` : "Start" }), el("b", { text: words }), el("span", { text: `Tier ${span.tier + 1}` })) : null);
  }

  function changeNote() {
    const change = state.journey.change;
    const progress = state.data.progress;
    if (!change || !progress) return null;
    const xp = progress.xp - change.previousXp;
    const tiers = progress.tier - change.previousTier;
    if (!xp && !tiers) return null;
    const text = xp < 0 || tiers < 0 ? "Your records were updated and your total changed."
      : `+${number(xp)} XP${tiers > 0 ? ` and ${tiers} new tier${tiers > 1 ? "s" : ""}` : ""} in the last few days.`;
    return el("p", { class: "rs-change" }, el("b", { text: xp < 0 || tiers < 0 ? "Updated" : "Recent progress" }), ` ${text}`);
  }

  function ticket() {
    const reward = nextReward();
    const { progress } = state.data;
    if (progress?.complete) {
      return el("div", { class: "rs-ticket rs-ticket-done" }, el("div", { class: "rs-ticket-art" }, itemArt("rise.scene.the-summit", "The Summit")),
        el("div", {}, el("p", { class: "rs-kicker", text: "Season complete" }), el("h3", { text: "Summit reached" }),
          el("p", { text: "Every checkpoint reached. All your rewards are yours to keep." })),
        el("button", { type: "button", class: "button-solid", text: "Open Collection", onclick: () => go("collection") }));
    }
    if (!reward) return null;
    const skipped = alreadyOwnedNext().length > 0 && !owns(reward.item);
    return el("div", { class: "rs-ticket" }, el("div", { class: "rs-ticket-art" }, itemArt(reward.item, reward.label, { small: false, eager: true })),
      el("div", {}, el("p", { class: "rs-kicker", text: `${skipped ? "Next new reward" : "Next reward"} · Tier ${reward.tier}` }), el("h3", { text: reward.label }),
        el("p", { text: owns(reward.item) ? `${SLOT_NAMES[reward.slot]} · already yours` : reward.toGo !== null ? `${SLOT_NAMES[reward.slot]} · ${number(reward.toGo)} XP to go` : SLOT_NAMES[reward.slot] })),
      el("button", { type: "button", class: "button-solid", text: "View Arena Pass", onclick: () => go("pass") }));
  }

  function nextLine() {
    const { progress } = state.data;
    if (progress.xpToNextTier === null) return "";
    const have = alreadyOwnedNext();
    return `${number(progress.xpToNextTier)} XP to tier ${progress.tier + 1}${have.length ? ` · you already own ${have.join(" and ")}` : ""}`;
  }
  // On a phone the next objective sits above the character.
  function nextChip() {
    const reward = state.data.progress ? nextReward() : null;
    if (!reward || owns(reward.item) || reward.toGo === null) return null;
    return el("button", { type: "button", class: "rs-next-chip", onclick: () => go("pass") },
      el("span", { text: "Next" }), el("b", { text: reward.label }), el("em", { text: `${number(reward.toGo)} XP` }));
  }

  const ZONE_NAMES = ["Training grounds", "Relay stadium", "Night district", "Ridgeline", "Championship summit"];
  function trail() {
    const { progress } = state.data;
    const zone = progress.complete ? 4 : Math.min(4, Math.floor(progress.tier / 2));
    return el("div", { class: "rs-trail" },
      el("p", { text: `Zone ${zone + 1} of 5 · ${ZONE_NAMES[zone]}` }),
      el("ol", { "aria-hidden": "true" }, Array.from({ length: 10 }, (_, i) =>
        el("li", { "data-state": i < progress.tier ? "done" : i === progress.tier && !progress.complete ? "next" : "locked" }))));
  }

  function hero() {
    const { data } = state;
    const progress = data.progress;
    const head = el("header", { class: "rs-hero-head" },
      el("p", { class: "rs-kicker", text: data.season ? `Academic Arena: Rise · ${data.season.synthetic ? "Fictional test season" : "Season"}` : "Academic Arena: Rise" }),
      el("h1", { id: "arena-title", class: "rs-season", tabindex: "-1", text: data.season ? data.season.title : "My Arena" }),
      data.state === "closed" ? el("p", { class: "rs-flag", text: "This season has ended. Your results and rewards are kept." }) : null,
      changeNote(),
      nextChip());
    const panel = el("div", { class: "rs-hero-copy" });
    if (progress) {
      panel.append(
        el("div", { class: "rs-score" },
          el("p", {}, el("strong", { text: number(progress.xp) }), el("span", { text: "Season XP" })),
          el("p", {}, el("strong", { text: `${progress.tier}` }), el("span", { text: "of 10 tiers" }))),
        meter(progress.complete ? "Season complete" : "Progress to the next tier"),
        el("p", { class: "rs-next-line", text: progress.complete ? "Every tier reached." : nextLine() }),
        trail(),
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
    return el("section", { class: `rs-hero${progress?.complete ? " rs-hero-complete" : ""}`, "aria-label": "Your season" },
      head,
      el("div", { class: "rs-hero-stage" },
        stage({ look: state.look, loadout: data.loadout, labels: labels() }),
        el("button", { type: "button", class: "rs-stage-edit", text: state.look ? "Edit in Character Studio" : "Choose your character", onclick: () => go("avatar") })),
      panel);
  }

  function missionBoard() {
    const weeks = state.data.weeks;
    if (!weeks.length) return null;
    // A season that has ended has no current week to work on, only its record.
    const ended = state.data.state === "closed";
    // The first week still waiting on records, else the last one.
    const found = weeks.find((week) => week.attendance === "pending") || weeks.at(-1);
    // A week still waiting on records shows nothing as missed: activities may not be in either.
    const focus = found.attendance === "pending"
      ? { ...found, quiz: found.quiz === "not-met" ? "pending" : found.quiz, workshop: found.workshop === "not-met" ? "pending" : found.workshop }
      : found;
    return el("section", { class: "rs-board", "aria-labelledby": "rs-board-title" },
      el("p", { class: "rs-kicker", text: ended ? "Season record" : "Mission board" }),
      el("h2", { id: "rs-board-title", text: ended ? "Your weeks" : focus.label || `Week ${focus.week}` }),
      ended ? null : el("ul", { class: "rs-missions" }, Object.entries(MISSION_NAMES).filter(([kind]) => focus[kind] !== "not-applicable").map(([kind, name]) =>
        el("li", { "data-state": focus[kind] }, el("span", { class: "rs-tick", "aria-hidden": "true" }), el("b", { text: name }), el("em", { text: MISSION_WORDS[focus[kind]] })))),
      !ended && state.data.progress?.awaitingVerification ? el("p", { class: "rs-note", text: "Some weeks are still being verified. Waiting weeks don't count against you." }) : null,
      el("h3", { text: "Weekly goals this season" }),
      el("ol", { class: "rs-weeks" }, weeks.map((week) => el("li", { "data-state": week.attendance, title: `${week.label || `Week ${week.week}`}: ${MISSION_WORDS[week.attendance]}` },
        el("span", { "aria-hidden": "true", text: week.week }), el("span", { class: "sr-only", text: `${week.label || `Week ${week.week}`}: ${MISSION_WORDS[week.attendance]}` })))),
      el("p", { class: "rs-legend", "aria-hidden": "true" }, ["met", "pending", "not-met"].map((key) => el("span", { "data-state": key, text: MISSION_WORDS[key] }))));
  }

  const achievementName = (key) => key === "momentum-4" ? "Four weeks of momentum" : key === "momentum-8" ? "Eight weeks of momentum"
    : key.startsWith("pass:") ? `Completed the ${state.data.history.find((row) => row.key === key.slice(5))?.title || (state.data.season?.key === key.slice(5) ? state.data.season.title : "season")} Arena Pass` : "Achievement";

  // Eight steps: achievements unlock at four and eight weeks in a row.
  function ladder(current) {
    return el("ol", { class: "rs-ladder", "aria-hidden": "true" }, Array.from({ length: 8 }, (_, i) =>
      el("li", { "data-on": i < current ? "yes" : "no", "data-mark": i === 3 || i === 7 ? String(i + 1) : null })));
  }

  // A run continues across seasons. When it is longer than this season's met
  // weeks, the rest was carried over; a reset anywhere would make it shorter.
  function carriedWeeks() {
    const run = state.data.progress?.momentum.current || 0;
    const met = state.data.weeks.filter((week) => week.attendance === "met").length;
    return Math.max(0, run - met);
  }

  function momentum() {
    const progress = state.data.progress;
    const owned = state.data.owned.length;
    return el("section", { class: "rs-side", "aria-label": "Momentum and achievements" },
      progress ? el("div", { class: "rs-momentum" },
        el("p", { class: "rs-kicker", text: "Momentum" }),
        el("p", { class: "rs-big" }, el("strong", { text: number(progress.momentum.current) }), el("span", { text: progress.momentum.current === 1 ? "week in a row" : "weeks in a row" })),
        ladder(progress.momentum.current),
        carriedWeeks() ? el("p", { class: "rs-carried", text: `Includes ${carriedWeeks()} ${carriedWeeks() === 1 ? "week" : "weeks"} carried over from an earlier season.` }) : null,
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
    const rows = [...state.data.receipts].sort((a, b) => Number(major(b)) - Number(major(a)));
    if (!rows.length) return null;
    const [lead, ...rest] = rows;
    return el("section", { class: "rs-new", "aria-label": "Newly earned" },
      el("div", { class: "rs-new-lead" }, itemArt(lead.item, lead.label, { small: false })),
      el("div", { class: "rs-new-copy" }, el("p", { class: "rs-kicker", text: "Newly earned" }),
        el("h2", { text: lead.label }),
        el("p", { text: rows.length === 1 ? "1 new reward" : `and ${rest.length} more new ${rest.length === 1 ? "reward" : "rewards"}` }),
        rest.length ? el("ul", {}, rest.slice(0, 6).map((row) => el("li", { title: row.label }, itemArt(row.item, row.label), el("span", { class: "sr-only", text: row.label })))) : null),
      el("button", { type: "button", class: "button-solid", text: "Reveal", onclick: () => openReveal(state.data.receipts) }));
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
    const wearing = { ...state.data.loadout, [row.slot]: row.item };
    dialog.className = `rs-dialog rs-reveal${complete ? " rs-finale" : ""}${major(row) ? "" : " rs-minor"}`;
    dialog.replaceChildren(
      el("div", { class: "rs-reveal-art" },
        stage({ look: state.look, loadout: wearing, labels: labels(), small: !complete })),
      el("div", { class: "rs-reveal-copy" },
        complete ? el("img", { class: "rs-seal", src: art("insignia-ascent"), alt: "", width: 360, height: 380 }) : el("div", { class: "rs-reveal-prize" }, itemArt(row.item, row.label, { small: false, eager: true })),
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
    dialog.querySelector(".rs-actions button")?.focus({ preventScroll: true });
    dialog.scrollTop = 0;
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
    state, el, art, stage, itemArt, tabs, go, equip, load, owns, fresh, rewards, labels, errorPanel, number, segment, achievementName,
    SLOT_NAMES, onRender: (listener) => listeners.push(listener),
  });

  window.addEventListener("arena:session", (event) => onSession(event.detail));
  const announced = window.AcademicArenaSession?.latest?.();
  if (announced) onSession(announced);
})();
