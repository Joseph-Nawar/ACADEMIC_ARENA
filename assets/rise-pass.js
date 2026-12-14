// The Arena Pass circuit (ten checkpoints across five zones) and the reward
// inspection dialog it shares with The Collection.
//
// Four separate things: GEOMETRY (where the route and checkpoints are), the
// zone artwork (images), the checkpoint buttons (hit areas) and the reward
// state (from the server). Changing art or layout never changes a tier.
(() => {
  "use strict";

  const rise = window.AcademicArenaRise;
  const $ = (id) => document.getElementById(id);
  if (!rise) return;
  const { el, art, itemArt, stage, state, number, SLOT_NAMES } = rise;
  const SVG = "http://www.w3.org/2000/svg";

  const ZONES = [
    ["zone-training", "Training grounds"], ["zone-stadium", "Relay stadium"], ["zone-night", "Night district"],
    ["zone-ridge", "Ridgeline"], ["zone-summit", "Championship summit"],
  ];
  // Percent of the zone square. "wide": zones run left to right. "tall": top to bottom.
  const GEOMETRY = {
    wide: { entry: [0, 76], a: [27, 68], b: [73, 60], exit: [100, 76], end: [62, 48] },
    tall: { entry: [50, 0], a: [28, 30], b: [70, 68], exit: [50, 100], end: [54, 62] },
  };
  const narrow = window.matchMedia("(max-width: 750px)");
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const tierRows = (tier) => state.data.track.filter((row) => row.tier === tier);
  const threshold = (tier) => state.journey.thresholds[tier - 1];
  const reached = () => state.data.progress?.tier || 0;
  const complete = () => state.data.progress?.complete === true;

  // ---------- inspection ----------
  const dialog = $("rise-inspect");
  let opener = null;
  let inspecting = null;
  function drawInspect() {
    const row = rise.rewards().find((item) => item.item === inspecting);
    if (!row) { dialog.close(); return; }
    const owned = rise.owns(row.item);
    const equipped = state.data.loadout[row.slot] === row.item;
    const toGo = row.tier && threshold(row.tier) !== undefined ? Math.max(0, threshold(row.tier) - (state.data.progress?.xp || 0)) : null;
    dialog.replaceChildren(
      el("div", { class: "rs-inspect-stage" },
        stage({ look: state.look, loadout: { ...state.data.loadout, [row.slot]: row.item }, labels: rise.labels(), small: true, name: `Preview of ${row.label} on your character` }),
        owned ? null : el("p", { class: "rs-preview-tag", text: "Preview only" })),
      el("div", { class: "rs-inspect-copy" },
        el("p", { class: "rs-kicker", text: `${SLOT_NAMES[row.slot]}${row.tier ? ` · Tier ${row.tier}` : ""}` }),
        el("h2", { id: "rise-inspect-title", text: row.label }),
        el("div", { class: "rs-inspect-art", "data-owned": owned ? "yes" : "no" }, itemArt(row.item, row.label, { small: false })),
        el("p", { class: "rs-state", "data-state": equipped ? "equipped" : owned ? "owned" : "locked",
          text: equipped ? "Equipped" : owned ? "Owned · yours to keep" : toGo !== null ? (toGo > 0 ? `Locked · ${number(toGo)} XP to go` : "Locked · being confirmed") : "Locked" }),
        el("p", { class: "rs-note", text: "Only you can see your equipped season rewards. They don't appear on leaderboards or Campus Wins." }),
        el("div", { class: "rs-actions" },
          owned ? el("button", { type: "button", class: "button-solid", text: equipped ? "Remove" : "Equip",
            onclick: async () => { await rise.equip(row.slot, equipped ? null : row.item); if (dialog.open) { drawInspect(); dialog.querySelector(".rs-actions button")?.focus(); } } }) : null,
          el("button", { type: "button", text: "Close", onclick: () => dialog.close() }))));
  }
  function inspect(item) {
    opener = document.activeElement;
    inspecting = item;
    drawInspect();
    dialog.showModal();
    dialog.querySelector(".rs-actions button")?.focus();
  }
  dialog.addEventListener("close", () => {
    dialog.replaceChildren();
    // The page may have been redrawn while the dialog was open: find the same control again.
    const again = opener?.isConnected ? opener : document.querySelector(`.page:not([hidden]) [data-item="${inspecting}"]`);
    inspecting = null;
    again?.focus?.();
  });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  window.AcademicArenaRiseInspect = inspect;

  // ---------- route ----------
  function fractions() {
    // fraction[t] = how much of the stretch ending at tier t has been covered.
    const tier = reached();
    return Array.from({ length: 11 }, (_, t) => (t === 0 ? 1 : t <= tier || complete() ? 1 : t === tier + 1 && state.data.progress ? rise.segment() : 0));
  }
  // The route pieces inside one zone: [from, to, tier they lead to, share start, share end].
  function pieces(zone, shape) {
    const g = GEOMETRY[shape];
    const last = zone === ZONES.length - 1;
    const b = last ? g.end : g.b;
    const first = zone * 2 + 1;
    const list = [
      [g.entry, g.a, first, zone ? 0.5 : 0, 1],
      [g.a, b, first + 1, 0, 1],
    ];
    if (!last) list.push([b, g.exit, first + 2, 0, 0.5]);
    return list;
  }
  function curve([x1, y1], [x2, y2], shape) {
    return shape === "wide" ? `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`
      : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
  }
  function svg(tag, attributes) {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }
  function route(zone, shape, covered) {
    const root = svg("svg", { viewBox: "0 0 100 100", class: "rp-route", "aria-hidden": "true", focusable: "false" });
    const here = [];
    for (const [from, to, tier, start, end] of pieces(zone, shape)) {
      const d = curve(from, to, shape);
      root.append(svg("path", { d, class: "rp-track" }), svg("path", { d, class: "rp-lane" }));
      // The part of this piece that is lit.
      const lit = Math.min(1, Math.max(0, (covered[tier] - start) / (end - start)));
      if (lit > 0) {
        const path = svg("path", { d, class: "rp-lit", pathLength: 100, "stroke-dasharray": `${(lit * 100).toFixed(1)} 200` });
        root.append(path);
      }
      if (tier === reached() + 1 && !complete() && state.data.progress && covered[tier] >= start && (covered[tier] < end || end === 1)) {
        here.push({ d, share: lit });
      }
    }
    return { root, here };
  }
  const place = (node, [x, y]) => { node.style.setProperty("--x", `${x}%`); node.style.setProperty("--y", `${y}%`); };

  function checkpoint(tier) {
    const rows = tierRows(tier);
    const owned = rows.length > 0 && rows.every((row) => rise.owns(row.item));
    const equipped = rows.some((row) => state.data.loadout[row.slot] === row.item);
    const passed = tier <= reached();
    const nextUp = tier === reached() + 1 && !complete() && Boolean(state.data.progress);
    const words = equipped ? "Equipped" : owned ? (passed ? "Unlocked" : "Already yours") : passed ? "Reached" : nextUp ? "Next" : "Locked";
    const label = rows.map((row) => row.label).join(" and ") || "Checkpoint";
    const button = el("button", { type: "button", class: "rp-stop", "data-tier": tier, "data-item": rows[0]?.item,
      "data-state": owned || passed ? "done" : nextUp ? "next" : "locked", "data-equipped": equipped ? "yes" : "no",
      "aria-label": `Tier ${tier}: ${label}. ${words}. Open details.`, onclick: () => rows[0] && inspect(rows[0].item) },
      el("span", { class: "rp-medal" }, rows[0] ? itemArt(rows[0].item, rows[0].label) : null, el("b", { "aria-hidden": "true", text: tier })),
      el("span", { class: "rp-label" }, el("strong", { text: label }), el("em", { text: words }),
        rows.some((row) => rise.fresh(row.item)) ? el("i", { text: "New" }) : null));
    return button;
  }

  let markerPaths = [];
  function zoneNode(index, shape, covered) {
    const [file, name] = ZONES[index];
    const g = GEOMETRY[shape];
    const { root, here } = route(index, shape, covered);
    // A zone's picture is fetched only as it comes near (watchZones). The browser's own
    // lazy loading reaches far enough ahead to pull the whole circuit at once.
    // Phones get the 600 px file: the picture sits behind the route and labels.
    const picture = el("img", { class: "rp-art", alt: "", decoding: "async", width: 1000, height: 1000, "data-zone-file": file });
    // Its own thumbnail shows underneath until the full picture has decoded, so a zone is never blank.
    picture.style.setProperty("background-image", `url("${art(file, "t")}")`);
    const node = el("li", { class: "rp-zone", "data-zone": index }, picture,
      el("h2", { class: "rp-zone-name" }, el("span", { text: `Zone ${index + 1}` }), ` ${name}`));
    node.append(root);
    const a = checkpoint(index * 2 + 1);
    const b = checkpoint(index * 2 + 2);
    place(a, g.a);
    place(b, index === ZONES.length - 1 ? g.end : g.b);
    if (index === ZONES.length - 1) b.classList.add("rp-summit");
    node.append(a, b);
    if (here.length) markerPaths.push({ node, root, here: here.at(-1) });
    return node;
  }
  function marker(node, root, here) {
    const probe = svg("path", { d: here.d, fill: "none" });
    root.append(probe);
    const point = probe.getPointAtLength(probe.getTotalLength() * here.share);
    probe.remove();
    const pin = el("div", { class: "rp-you", "aria-hidden": "true" }, el("span", { text: "You" }));
    place(pin, [Math.min(94, Math.max(6, point.x)), point.y]);
    node.append(pin);
  }

  function currentZone() {
    if (complete()) return ZONES.length - 1;
    return Math.min(ZONES.length - 1, Math.floor(reached() / 2));
  }
  function scrollToZone(index, smooth) {
    const map = $("pass-body").querySelector(".rp-map");
    const zone = map?.querySelector(`[data-zone="${index}"]`);
    if (!zone) return;
    load(zone.querySelector(".rp-art"));
    const behavior = smooth && !reduceMotion() ? "smooth" : "auto";
    if (narrow.matches) {
      if (smooth) zone.scrollIntoView({ behavior, block: "center" });
    } else map.scrollTo({ left: zone.offsetLeft - (map.clientWidth - zone.offsetWidth) / 2, behavior });
  }

  // The whole season at a glance; each part jumps to its zone.
  function overview() {
    return el("nav", { class: "rp-mini", "aria-label": "Season overview" }, el("ol", {}, ZONES.map(([file, name], index) => {
      const tiers = [index * 2 + 1, index * 2 + 2];
      const done = tiers.filter((tier) => tier <= reached()).length;
      const here = state.data.progress && !complete() && index === currentZone();
      return el("li", {}, el("button", { type: "button", "data-zone-jump": index, "aria-current": here ? "step" : null,
        "aria-label": `Zone ${index + 1}, ${name}: ${done} of 2 checkpoints reached. Show it.`, onclick: () => scrollToZone(index, true) },
        el("img", { src: art(file, "t"), alt: "", loading: "lazy", decoding: "async", width: 160, height: 160 }),
        el("span", { text: name }),
        el("i", { "aria-hidden": "true" }, tiers.map((tier) => el("b", { "data-state": tier <= reached() ? "done" : "locked" })))));
    })));
  }

  function list() {
    return el("section", { class: "rp-list", "aria-labelledby": "rp-list-title" },
      el("h2", { id: "rp-list-title", text: "All rewards" }),
      el("ol", {}, state.data.track.map((row) => el("li", {},
        el("button", { type: "button", "data-item": row.item, onclick: () => inspect(row.item) },
          el("b", { text: row.tier }), el("span", { text: row.label }),
          el("em", { text: `${SLOT_NAMES[row.slot]} · ${rise.owns(row.item) ? "Owned" : "Locked"}` }))))));
  }

  function load(picture) {
    const file = picture.dataset.zoneFile;
    if (!file) return;
    delete picture.dataset.zoneFile;
    picture.sizes = "(max-width: 750px) 50vw, 580px";
    picture.srcset = `${art(file, "s")} 600w, ${art(file)} 1000w`;
    picture.src = art(file, "s");
  }
  let watcher = null;
  function watchZones(map, shape) {
    watcher?.disconnect();
    watcher = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) { load(entry.target.querySelector(".rp-art")); watcher.unobserve(entry.target); }
    }, shape === "wide" ? { root: map, rootMargin: "0px 80px" } : { rootMargin: "160px 0px" });
    for (const zone of map.querySelectorAll(".rp-zone")) watcher.observe(zone);
  }

  // No open circuit, but this student has been through one: say which, and where it is kept.
  function archived(season) {
    return el("div", { class: "rs-empty rp-archived" },
      el("h2", { text: `${season.title} is archived` }),
      el("p", { text: season.complete ? "You completed the circuit. Your results and rewards are kept."
        : `You finished at tier ${season.tier} of 10 with ${number(season.xp)} XP. Your results and earned rewards are kept.` }),
      el("div", { class: "rs-actions" },
        el("button", { type: "button", class: "button-solid", text: "Open The Collection", onclick: () => rise.go("collection") }),
        el("button", { type: "button", text: "View season history", onclick: () => {
          rise.go("collection");
          const heading = $("rc-history-title");
          heading?.scrollIntoView({ block: "start" });
          heading?.focus({ preventScroll: true });
        } })));
  }

  let shownFor = null;
  let lastScroll = null;
  function renderPass() {
    const body = $("pass-body");
    if (state.status === "error") { body.replaceChildren(rise.errorPanel()); return; }
    if (state.status !== "ready") return;
    const { data } = state;
    const previous = body.querySelector(".rp-map");
    if (previous) lastScroll = previous.scrollLeft;
    const header = el("header", { class: "rp-head" },
      el("div", {},
        el("p", { class: "rs-kicker", text: data.season ? `Arena Pass · ${data.season.synthetic ? "Fictional test season" : "Season"}` : "Arena Pass" }),
        el("h1", { id: "pass-title", class: "rs-season", tabindex: "-1", text: data.season ? `The ${data.season.title} circuit` : "The circuit" }),
        el("p", { class: "rp-sub", text: data.progress ? (data.progress.complete ? "Circuit complete. All ten rewards are yours."
          : `${number(data.progress.xp)} XP · tier ${data.progress.tier} of 10${data.progress.xpToNextTier !== null ? ` · ${number(data.progress.xpToNextTier)} XP to the next checkpoint` : ""}`)
          : data.state === "pending" ? "Your records are still being verified. Look ahead while you wait."
            : !data.track.length && data.history.length ? "No circuit is running for you right now." : "Ten checkpoints, five zones, ten rewards." })));
    if (!data.track.length) {
      body.replaceChildren(rise.tabs("pass"), header, data.history.length ? archived(data.history[0])
        : el("div", { class: "rs-empty" }, el("h2", { text: "No circuit yet" }), el("p", { text: "The map appears when a season opens." })));
      return;
    }
    const shape = narrow.matches ? "tall" : "wide";
    const covered = fractions();
    markerPaths = [];
    const map = el("ol", { class: `rp-map rp-${shape}`, "aria-label": "Season route, five zones", tabindex: shape === "wide" ? "0" : null },
      ZONES.map((_, index) => zoneNode(index, shape, covered)));
    const controls = el("div", { class: "rp-controls" },
      data.progress ? el("button", { type: "button", class: "button-solid", text: complete() ? "Go to the summit" : "Jump to my position", onclick: () => scrollToZone(currentZone(), true) }) : null,
      shape === "wide" ? [["← Earlier", -1], ["Later →", 1]].map(([text, step]) => el("button", { type: "button", text,
        onclick: () => map.scrollBy({ left: step * (map.querySelector(".rp-zone").offsetWidth), behavior: reduceMotion() ? "auto" : "smooth" }) })) : null);
    map.addEventListener("keydown", (event) => {
      const stop = event.target.closest(".rp-stop");
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!stop || !step) return;
      const next = map.querySelector(`.rp-stop[data-tier="${Number(stop.dataset.tier) + step}"]`);
      if (next) { event.preventDefault(); next.focus(); next.scrollIntoView({ block: "nearest", inline: "center" }); }
    });
    const focusedTier = previous?.contains(document.activeElement) ? document.activeElement.dataset.tier : null;
    body.replaceChildren(rise.tabs("pass"), header, overview(), controls, map, list());
    for (const { node, root, here } of markerPaths) marker(node, root, here);
    if (focusedTier) map.querySelector(`.rp-stop[data-tier="${focusedTier}"]`)?.focus({ preventScroll: true });
    if ($("page-pass").hidden) { shownFor = null; return; }
    if (shownFor !== data.season?.key) { shownFor = data.season?.key; scrollToZone(currentZone(), false); }
    else if (lastScroll !== null) map.scrollLeft = lastScroll;
    // After the map is positioned, so only what is on screen is asked for.
    watchZones(map, shape);
  }

  narrow.addEventListener("change", () => { if (state.status === "ready") renderPass(); });
  rise.onRender(() => {
    renderPass();
    if (dialog.open) { if (state.status === "ready") drawInspect(); else dialog.close(); }
  });
  window.addEventListener("arena:page", (event) => {
    if (event.detail === "pass" && state.status === "ready") { shownFor = null; renderPass(); } else shownFor = null;
  });
})();
