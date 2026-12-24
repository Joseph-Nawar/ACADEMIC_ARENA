(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const api = window.AcademicArenaDataAccess.createArenaDataAccess();
  const mode = api.mode;
  const characterIds = ["omar", "mariam", "youssef", "amara", "tariq", "habiba2", "malek", "nour2", "zein",
    "kofi", "salwa", "dina", "rami", "amani", "jude", "zahra", "hassan", "mira", "tobi", "rana", "leo", "ines", "sara", "ari"];
  const characterLabels = ["WAVE", "BOLD", "CHILL", "SPARK", "CASUAL", "BRAVE", "SUNNY", "CREATIVE", "CALM",
    "DREAMY", "DRIVEN", "CHEERFUL", "STEADY", "PLAYFUL", "WITTY", "DARING", "WARM", "CURIOUS", "LIVELY", "CLEVER", "COOL", "BRIGHT", "KIND", "GENTLE"];
  // Comic Original retired (owner decision, 2026-12-08): its artwork's
  // provenance cannot be established, so it is not shipped. A stored "ink"
  // choice is kept exactly as saved (data, API and constraints still accept
  // it) and is drawn as the same character's approved 3D Cartoon art. Only 3D
  // Cartoon is offered for new choices. See docs/design/artwork-provenance.md §9.
  const familyFor = () => "cartoon3d";
  const styles = { cartoon3d: "3D CARTOON" };
  const tones = ["mint", "coral", "gold", "paper", "blue", "lilac"];
  const badges = ["✦", "⚡", "♥", "★", ""];
  const artwork = (base) => `assets/characters/${base}-3d.png`;
  const faceArtwork = (base) => `assets/characters/${base}-3d-face.jpg`;
  // Board artwork: a linked, opted-in student's own character in the style,
  // backdrop and sticker they saved; otherwise the 3D character staff approved
  // for that publication row; with neither, a neutral illustration (never a
  // guess from a name, rank, or record).
  const boardStyle = (row) => (row.personalized ? row.style : "cartoon3d");
  // Neutral illustrated fallback (the trophy; no person, no identity implied).
  const NEUTRAL_FULL = "assets/avatar-v2/illustrated/neutral/full.webp";
  const NEUTRAL_THUMB = "assets/avatar-v2/illustrated/neutral/portrait.webp";
  const boardArtwork = (row) => (row.avatar ? artwork(row.avatar, boardStyle(row)) : NEUTRAL_FULL);
  const boardThumbnail = (row) => (row.avatar ? faceArtwork(row.avatar, boardStyle(row)) : NEUTRAL_THUMB);
  const artKind = (row) => (row.personalized ? "personal" : row.avatar ? "default" : "neutral");
  // Character V2 rows are drawn by the shared renderer (the same one the studio
  // uses), inline: the strict CSP allows no data: images. The SVG is built only
  // from catalog constants after the config passed the catalog validator.
  const V2_TONES = { mint: "mint", coral: "coral", gold: "gold", paper: "paper", sky: "blue", lilac: "lilac" };
  function setV2Art(host, className, row, context, label) {
    let art = host.querySelector(`:scope > .${className}`);
    const renderer = window.AcademicArenaAvatarRenderer;
    // Only illustrated looks are drawn; a look saved with the retired
    // code-built figure falls back to the row's approved default or the
    // neutral trophy (its saved configuration is untouched).
    if (!row?.v2 || !renderer || !renderer.illustrated?.supports(row.v2)) {
      art?.remove();
      return false;
    }
    if (!art) {
      art = document.createElement("span");
      art.className = className;
      host.append(art);
    }
    art.innerHTML = renderer.render(row.v2, { context, backdrop: context !== "full", sticker: false, title: label, decorative: !label });
    return true;
  }
  const legacyTemplates = {
    top3: { title: "TOP THREE!", icon: "🏆", category: "academic", tone: "gold" },
    workshop: { title: "WORKSHOP WIN!", icon: "🎯", category: "consistency", tone: "mint" },
    project: { title: "PROJECT DONE!", icon: "🚀", category: "academic", tone: "blue" },
    helped: { title: "BETTER TOGETHER!", icon: "✦", category: "community", tone: "mint" },
  };
  // Release 2: the 28 student templates and the staff-recognition ones come from the catalogue; the four Phase 1 templates keep
  // their original definitions (and legacy categories) exactly.
  const templates = (() => {
    const all = { ...legacyTemplates };
    const catalog = window.AcademicArenaWinCatalog;
    if (catalog) {
      for (const key of [...catalog.studentKeys, ...catalog.staffKeys]) {
        if (!Object.hasOwn(all, key)) all[key] = { title: catalog.templates[key].title, icon: catalog.templates[key].icon, category: catalog.templates[key].category, tone: catalog.templates[key].tone };
      }
    }
    return Object.freeze(all);
  })();
  const reactionTypes = ["heart", "clap", "fire"];
  const reactionIcons = ["❤️", "👏", "🔥"];
  // V1: one public board per level (4, 5, 6). Semester/module boards are a later version.
  // week: null follows the latest published week; otherwise the week the visitor chose ("2026-27:5").
  const boardState = { level: "4", week: null };
  let boardWeeks = [];
  let shownWeek = null;
  let standingRequest = 0;
  let boardSequence = 0;
  let lastBoardLoad = 0;
  let currentPage = "leaderboard";
  let session = { authenticated: false };
  let pendingSubmission = null;
  let previewPosts = [];
  const viewerReactions = new Map();
  let activeTotpSecret = "";
  const DEFAULT_CHOICES = Object.freeze({ base: "amara", style: "cartoon3d", tone: "mint", badge: "✦" });
  let choices = { ...DEFAULT_CHOICES };
  // What the server last confirmed for the signed-in student: the saved look,
  // their public-display choice, and whether the public board shows it.
  let savedLook = null;
  let publicationState = null;
  // Each state request (refresh or save) supersedes the earlier ones.
  let stateRequest = 0;
  // Every session change goes through applySession(); the epoch lets a slow
  // background session check be discarded if a sign-in, sign-out or password
  // change happened while it was in flight.
  let sessionEpoch = 0;
  let lastSessionCheck = 0;
  let sessionResolved = false;
  let passwordFormOpen = false;
  let lastUsername = "";
  let features = { studentSignIn: false, avatarPersonalization: false, welcomeDialog: false };
  // Campus Wins V2 switches (all off until the server says otherwise) and the modules built from them.
  let campusFlags = { notifications: false, achievementNotifications: false, autoCelebrations: false, celebrationPopups: false, homeWinsPreview: false, engagementMetrics: false,
    composerV2: false, staffRecognition: false };
  const wins = window.AcademicArenaCampusWinsCore;
  let winsUi = null;
  let notifications = null;
  let composerUi = null;
  // Later deferred scripts (staff.js) may load after the first session event
  // fired; they read the latest one from here instead of missing it.
  let lastSessionDetail = null;
  Object.defineProperty(window, "AcademicArenaSession", { value: Object.freeze({ latest: () => lastSessionDetail }) });
  const WELCOME_KEY = "arena-welcome-dismissed";
  const WELCOME_VERSION = "v1";
  let welcomeReturnFocus = null;

  // My Character and other student-only controls need a server-verified student
  // session with a completed password (the fictional demo has no accounts).
  function characterAccess() {
    if (mode === "demo") return true;
    const user = session.user || {};
    return session.authenticated === true && features.studentSignIn === true &&
      user.role === "student" && user.mustChangePassword !== true;
  }

  // Keeps the address bar in step with the wins page (?page=wins, ?win=, ?mine=1, ?source=&period=).
  // replaceState only: no history entries and no hash or path routes.
  function syncUrl() {
    if (!winsUi || !window.history || typeof window.history.replaceState !== "function") return;
    const search = wins.buildSearch(currentPage === "wins" ? winsUi.route() : { page: "home" });
    if (window.location.search !== search) {
      try {
        window.history.replaceState(null, "", window.location.pathname + search + window.location.hash);
      } catch { /* an unusual embedding may refuse; the page works without it */ }
    }
  }

  function showPage(target, route) {
    if (target === "avatar" && !characterAccess()) {
      // A temporary password must be replaced first; anyone else goes to a public page.
      if (session.authenticated && session.user?.mustChangePassword) openLogin();
      target = "leaderboard";
    }
    // Arena: Rise pages exist only while rise.js has a live, server-approved session for them.
    if (["arena", "pass", "collection"].includes(target) && document.documentElement.dataset.rise !== "on") target = "leaderboard";
    currentPage = target;
    document.querySelectorAll(".page").forEach((section) => {
      section.hidden = section.id !== `page-${target}`;
    });
    document.querySelectorAll(".nav-link").forEach((button) => {
      const active = button.dataset.page === (["pass", "collection"].includes(target) ? "arena" : target);
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
    if (target === "wins") {
      // Opening the page from the navigation shows the feed; a route (link, strip, notification) shows what it names.
      const next = route || { page: "wins", view: "feed", source: winsUi.state.source, ...(winsUi.state.period ? { period: winsUi.state.period } : {}) };
      winsUi.setRoute(next);
      // Refetch on every visit so an open tab never keeps showing withdrawn posts.
      if (winsUi.state.view !== "mine") void winsUi.loadFeed();
      winsUi.enter();
    }
    // Refetch on every visit so an open tab never keeps showing withdrawn or replaced standings.
    if (target === "leaderboard") {
      void loadLeaderboard();
      void winsUi?.loadHome();
      void winsUi?.refreshLatest();
    }
    // Links, opt-in and publications change elsewhere: re-ask the server on every visit.
    if (target === "avatar") void refreshPublicationState();
    if (target !== "wins") winsUi?.updateDot();
    window.dispatchEvent(new CustomEvent("arena:page", { detail: target }));
    syncUrl();
  }

  // The single way to go somewhere named by a route object (strip, digest, notification, link).
  function navigate(route, { quiet = false } = {}) {
    if (quiet) return syncUrl();
    if (!route || route.page !== "wins") return showPage("leaderboard");
    return showPage("wins", route);
  }

  function announce(id, message, state = "info") {
    const target = $(id);
    target.textContent = message;
    target.dataset.state = state;
  }

  function updateLevelButtons() {
    document.querySelectorAll(".level-tabs [data-level]").forEach((button) => {
      const active = button.dataset.level === boardState.level;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  // Visible short label; the complete approved name stays available as a tooltip
  // and as the accessible name.
  function setPublicName(element, shortName, fullName) {
    element.replaceChildren();
    if (shortName === fullName) {
      element.textContent = fullName;
      element.removeAttribute("title");
      return;
    }
    const visible = document.createElement("span");
    visible.setAttribute("aria-hidden", "true");
    visible.textContent = shortName;
    const full = document.createElement("span");
    full.className = "sr-only";
    full.textContent = fullName;
    element.append(visible, full);
    element.title = fullName;
  }

  function renderBoard(rows) {
    const podium = document.querySelector(".podium-zone");
    const sheet = document.querySelector(".rank-sheet");
    const list = $("ranking-rows");
    list.replaceChildren();
    podium.hidden = rows.length < 3;
    sheet.hidden = rows.length < 3;
    if (rows.length < 3) return;

    $("podium-label").textContent = `LEVEL ${boardState.level} / TOP 3`;
    const shortNames = window.AcademicArenaDisplayNames.shortDisplayNames(rows.map((row) => row.name));
    const visibleName = (rowData) => shortNames[rows.indexOf(rowData)];
    $("sheet-subtitle").textContent = "Ranks 4 to 10";
    for (let position = 1; position <= 3; position += 1) {
      const row = rows.find((item) => item.position === position);
      const image = $(`art-${position}`);
      const name = $(`name-${position}`);
      if (!row) {
        image.removeAttribute("src");
        image.alt = "";
        image.hidden = false;
        setV2Art(image.closest(".competitor"), "champion-v2", null);
        name.replaceChildren("—");
        name.removeAttribute("title");
        setPersonalTouches(image.closest(".competitor"), {});
        continue;
      }
      const competitor = image.closest(".competitor");
      const custom = setV2Art(competitor, "champion-v2", row, "full", `Character chosen by the rank ${position} student`);
      image.hidden = custom;
      if (custom) image.removeAttribute("src");
      else image.src = boardArtwork(row);
      image.alt = row.personalized ? `Character chosen by the rank ${position} student`
        : row.avatar ? `Illustrated character for rank ${position}` : `Neutral illustration for rank ${position}`;
      competitor.dataset.art = artKind(row);
      competitor.dataset.style = custom ? "v2" : familyFor(row.avatar, boardStyle(row));
      setPersonalTouches(competitor, custom ? { personalized: true, tone: V2_TONES[row.v2.backdrop] || "gold" } : row);
      setPublicName(name, visibleName(row), row.name);
    }
    for (const rowData of rows.filter((row) => row.position > 3).slice(0, 7)) {
      const row = document.createElement("li");
      row.className = "rank-row";
      const position = document.createElement("b");
      position.textContent = String(rowData.position).padStart(2, "0");
      const portrait = document.createElement("span");
      portrait.className = "pic";
      portrait.dataset.art = artKind(rowData) === "neutral" ? "anonymous" : artKind(rowData);
      if (setV2Art(portrait, "pic-v2", rowData, "portrait", "")) {
        portrait.dataset.style = "v2";
      } else {
        const image = document.createElement("img");
        image.src = boardThumbnail(rowData);
        image.alt = "";
        portrait.append(image);
        setPersonalTouches(portrait, rowData);
      }
      const name = document.createElement("span");
      name.className = "person";
      setPublicName(name, visibleName(rowData), rowData.name);
      const arrow = document.createElement("span");
      arrow.className = "arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "›";
      row.append(position, portrait, name, arrow);
      list.append(row);
    }
  }

  // The student's saved backdrop and sticker, only on their own opted-in row.
  // The sticker is decorative (the image's alt text already names the row).
  function setPersonalTouches(container, row) {
    container.querySelector(":scope > .board-sticker")?.remove();
    if (!row.personalized) {
      delete container.dataset.tone;
      return;
    }
    container.dataset.tone = row.tone;
    if (row.badge) {
      const sticker = document.createElement("span");
      sticker.className = "board-sticker";
      sticker.setAttribute("aria-hidden", "true");
      sticker.textContent = row.badge;
      container.append(sticker);
    }
  }

  const weekByKey = (key) => boardWeeks.find((item) => item.key === key) || null;
  // Display only: the release stored as 2026-27 week 6 is shown as Week 10. Its key, order and data stay as they are.
  const weekName = (item) => `Week ${item.key === "2026-27:6" ? 10 : item.week}`;

  // One button per published week, from the server's list. A single week needs no choice.
  function renderWeeks() {
    const tabs = $("week-tabs");
    const active = boardState.week || shownWeek;
    const several = new Set(boardWeeks.map((item) => item.year)).size > 1;
    tabs.hidden = boardWeeks.length < 2;
    const signature = JSON.stringify(boardWeeks);
    if (tabs.dataset.weeks !== signature) {
      tabs.dataset.weeks = signature;
      tabs.replaceChildren(...boardWeeks.map((item) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "tab";
        button.dataset.week = item.key;
        button.textContent = `${weekName(item)}${several ? ` · ${item.year}` : ""}`;
        button.addEventListener("click", () => {
          boardState.week = item.key;
          void loadLeaderboard();
        });
        return button;
      }));
    }
    for (const button of tabs.children) {
      const on = button.dataset.week === active;
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
      if (on && !tabs.hidden) tabs.scrollLeft = Math.max(0, button.offsetLeft - (tabs.clientWidth - button.offsetWidth) / 2);
    }
  }

  function renderBoardHeading(week, releaseLabel) {
    const label = week ? weekName(week) : releaseLabel;
    // Only name a release (e.g. "Week 5") when a publication actually carries that label.
    $("leaderboard-subtitle").textContent = label ? `${label} · Quiz Leaderboard` : "Quiz Leaderboard";
    document.querySelector("#leaderboard-subtitle + span").textContent = week?.basis === "weight_then_grades"
      ? "Ranked by score of weight, then grade sum." : "Ranked by quizzes attended, then quiz scores.";
  }

  // The signed-in student's own rank, always for the week on screen.
  async function loadStanding() {
    const request = ++standingRequest;
    const box = $("week-standing");
    const week = weekByKey(shownWeek);
    if (!week || mode === "demo" || !characterAccess()) {
      box.hidden = true;
      box.textContent = "";
      return;
    }
    let standing;
    try {
      standing = await api.student.getStanding(week.key);
    } catch {
      standing = { state: "unavailable" };
    }
    if (request !== standingRequest) return;
    box.dataset.state = standing.state;
    box.textContent = standing.state === "ranked" ? `Your ${weekName(week)} rank: #${standing.position} in Level ${standing.level}.${standing.position > 10 ? " Only you can see this." : ""}`
      : standing.state === "absent" ? `You’re not on the ${weekName(week)} leaderboard. Your account, character and other weeks are unchanged.` : "";
    box.hidden = !box.textContent;
  }

  // quiet: refresh an already shown board in place, without a loading flash.
  // Any outcome other than a new board still clears it: withdrawn, empty or
  // unavailable standings are never left on screen.
  async function loadLeaderboard({ quiet = false } = {}) {
    lastBoardLoad = Date.now();
    const sequence = ++boardSequence;
    const podium = document.querySelector(".podium-zone");
    quiet = quiet && !podium.hidden;
    const clearBoard = () => {
      podium.hidden = true;
      document.querySelector(".rank-sheet").hidden = true;
      $("ranking-rows").replaceChildren();
    };
    if (!quiet) {
      clearBoard();
      // The previous week's label and own rank leave with its rows.
      standingRequest += 1;
      $("week-standing").hidden = true;
      if (boardState.week) renderBoardHeading(weekByKey(boardState.week), null);
      renderWeeks();
      announce("ranking-status", "Loading approved standings…", "loading");
    }
    const result = await api.public.getLeaderboard(boardState.week ? { level: boardState.level, week: boardState.week } : { level: boardState.level });
    if (sequence !== boardSequence) return;
    if (result.state !== "unavailable") {
      boardWeeks = result.weeks || [];
      if (boardState.week && !weekByKey(boardState.week)) {
        // The chosen week is no longer published: go back to the latest one.
        boardState.week = null;
        shownWeek = null;
        return loadLeaderboard();
      }
      shownWeek = result.week || null;
    } else shownWeek = boardState.week;
    renderWeeks();
    renderBoardHeading(weekByKey(shownWeek), result.releaseLabel);
    if (result.state === "ok") void loadStanding();
    else {
      standingRequest += 1;
      $("week-standing").hidden = true;
    }
    if (result.state !== "ok" || result.rows.length < 3) clearBoard();
    if (result.state === "unavailable") {
      announce("ranking-status", "Standings are temporarily unavailable. Please try again later.", "unavailable");
      return;
    }
    if (result.state === "empty" || !result.rows.length) {
      announce("ranking-status", `No approved standings are published for Level ${boardState.level} yet.`, "empty");
      return;
    }
    if (result.rows.length < 3) {
      announce("ranking-status", "Not enough approved standings are available for a podium yet.", "empty");
      return;
    }
    renderBoard(result.rows);
    announce("ranking-status", `Showing the approved ${weekByKey(shownWeek) ? `${weekName(weekByKey(shownWeek))} ` : ""}Level ${boardState.level} top ten.`, "ready");
  }

  function updateCharacterControls() {
    document.querySelectorAll(".base-btn").forEach((button) => {
      const active = button.dataset.base === choices.base;
      button.classList.toggle("selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll(".style-option").forEach((button) => {
      const active = button.dataset.style === familyFor(choices.base, choices.style);
      button.classList.toggle("selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll(".swatch").forEach((button) => {
      const active = button.dataset.tone === choices.tone;
      button.classList.toggle("selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll(".badge-choice").forEach((button) => {
      const active = button.dataset.badge === choices.badge;
      button.classList.toggle("selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function renderStudio() {
    const stage = $("studio-stage");
    stage.dataset.style = familyFor(choices.base, choices.style);
    stage.dataset.tone = choices.tone;
    $("studio-art").src = artwork(choices.base, choices.style);
    $("studio-art").alt = `Illustrated character in ${styles[familyFor(choices.base, choices.style)]} style`;
    $("studio-badge").textContent = choices.badge;
    $("base-options").querySelectorAll("img").forEach((image) => {
      image.src = artwork(image.dataset.character, choices.style);
    });
    updateCharacterControls();
    renderPublicationState();
  }

  function createPickerOptions() {
    const bases = $("base-options");
    for (let index = 0; index < characterIds.length; index += 1) {
      const id = characterIds[index];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "base-btn";
      button.dataset.base = id;
      const preview = document.createElement("span");
      preview.className = "base-preview";
      const image = document.createElement("img");
      image.dataset.character = id;
      image.alt = "";
      // The studio is hidden until opened: don't download 24 full figures on the board.
      image.loading = "lazy";
      image.decoding = "async";
      preview.append(image);
      const label = document.createElement("span");
      label.className = "base-name";
      label.textContent = characterLabels[index];
      button.append(preview, label);
      button.addEventListener("click", () => {
        choices.base = id;
        renderStudio();
      });
      bases.append(button);
    }

    const stylesContainer = $("style-options");
    for (const [key, label] of Object.entries(styles)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "style-option";
      button.dataset.style = key;
      const image = document.createElement("img");
      image.loading = "lazy";
      image.src = artwork("amara", key);
      image.alt = "";
      const name = document.createElement("span");
      name.textContent = label;
      button.append(image, name);
      button.addEventListener("click", () => {
        choices.style = key;
        renderStudio();
      });
      stylesContainer.append(button);
    }

    for (const button of document.querySelectorAll(".swatch")) {
      button.addEventListener("click", () => {
        choices.tone = button.dataset.tone;
        renderStudio();
      });
    }
    for (const button of document.querySelectorAll(".badge-choice")) {
      button.addEventListener("click", () => {
        choices.badge = button.dataset.badge;
        renderStudio();
      });
    }
  }

  // The header portrait shows the signed-in student's saved character, else the anonymous one.
  function showSavedPortrait() {
    $("nav-portrait").src = artwork(choices.base, choices.style);
    document.querySelector(".mini-photo").dataset.tone = choices.tone;
    document.querySelector(".mini-photo").dataset.art = "personal";
  }

  // Re-reads only the server's publication state (and the saved look it refers
  // to), leaving the student's unsaved picker choices alone. Until the answer
  // arrives the panel says the status is being checked, never an old "public".
  async function refreshPublicationState() {
    if (mode !== "production" || !characterAccess() || publicationState === null) return;
    const epoch = sessionEpoch;
    const request = ++stateRequest;
    // No edits in this tab yet: show what is saved now (it may have been changed
    // on another device). Real edits are kept and flagged as unsaved instead.
    const untouched = savedLook
      ? !hasUnsavedChanges()
      : ["base", "style", "tone", "badge"].every((key) => choices[key] === DEFAULT_CHOICES[key]) && !$("show-on-leaderboard").checked;
    const picked = () => JSON.stringify([choices.base, choices.style, choices.tone, choices.badge, $("show-on-leaderboard").checked]);
    const pickedBefore = picked();
    publicationState = "checking";
    renderPublicationState();
    try {
      const saved = await api.student.getMyCharacter();
      if (epoch !== sessionEpoch || request !== stateRequest) return;
      if (saved?.unreadable) {
        savedLook = null;
        publicationState = "unknown";
      } else if (saved) {
        const { showOnLeaderboard, publication, ...look } = saved;
        savedLook = { ...look, showOnLeaderboard: showOnLeaderboard === true };
        publicationState = publication;
        // Not if the student started editing while the answer was on its way.
        if (untouched && picked() === pickedBefore) {
          choices = { ...choices, ...look };
          $("show-on-leaderboard").checked = showOnLeaderboard === true;
          showSavedPortrait();
          renderStudio();
          return;
        }
      } else {
        savedLook = null;
        publicationState = "not_saved";
      }
    } catch (error) {
      if (epoch !== sessionEpoch || request !== stateRequest) return;
      if (error?.code === "unauthorized") return void sessionEnded();
      publicationState = "unknown";
    }
    renderPublicationState();
  }

  async function loadSavedCharacter() {
    const epoch = sessionEpoch;
    try {
      const saved = await api.student.getMyCharacter();
      if (epoch !== sessionEpoch) return;
      if (saved?.unreadable) {
        // The server holds a character this page cannot draw: say nothing about it.
        savedLook = null;
        publicationState = "unknown";
      } else if (saved) {
        const { showOnLeaderboard, publication, ...look } = saved;
        choices = { ...choices, ...look };
        $("show-on-leaderboard").checked = showOnLeaderboard === true;
        savedLook = { ...look, showOnLeaderboard: showOnLeaderboard === true };
        publicationState = publication;
        showSavedPortrait();
      } else {
        savedLook = null;
        publicationState = "not_saved";
      }
    } catch (error) {
      if (epoch !== sessionEpoch) return;
      if (error?.code === "unauthorized") return void sessionEnded();
      savedLook = null;
      publicationState = "unknown";
      if (mode === "production") $("save-note").textContent = "Your saved character could not be loaded. Try again later.";
    }
    renderStudio();
  }

  // One truthful line about where the saved character is visible. The state
  // comes from the server (see my_character_publication_state); the browser
  // never upgrades it, and unsaved edits are called out as not public.
  const PUBLICATION_COPY = Object.freeze({
    not_saved: ["NOT SAVED YET", "Nothing is saved or public yet. Save to keep this character on your account."],
    saved_private: ["SAVED PRIVATELY", "Only you can see it. Showing characters on public leaderboards isn’t switched on yet, so leaderboards show the default character."],
    display_off: ["PUBLIC DISPLAY OFF", "Saved to your account. Leaderboards show the default character for your rank. To change that, tick “Show my character on public leaderboards” and save."],
    awaiting_link: ["PUBLIC DISPLAY ON · NOT SHOWN YET", "Public display is on, but your character is not on a leaderboard yet. It appears only if you are in a published top 10 and staff have verified which ranking is yours. You don’t need to do anything else."],
    public: ["PUBLIC NOW", "Your character is on a published leaderboard. Changes you save appear there the next time anyone loads it."],
    unknown: ["STATUS UNAVAILABLE", "We couldn’t check whether your character is public. Try again later."],
    checking: ["CHECKING…", "Checking whether your character is on the leaderboard."],
  });

  function hasUnsavedChanges() {
    if (!savedLook) return true;
    return ["base", "style", "tone", "badge"].some((key) => savedLook[key] !== choices[key]) ||
      (features.avatarPersonalization && savedLook.showOnLeaderboard !== $("show-on-leaderboard").checked);
  }

  function renderPublicationState() {
    const panel = $("publication-state");
    const visible = mode === "production" && characterAccess() && publicationState !== null;
    panel.hidden = !visible;
    if (!visible) return;
    const state = Object.hasOwn(PUBLICATION_COPY, publicationState) ? publicationState : "unknown";
    const [label, text] = PUBLICATION_COPY[state];
    // Rewrite only on change, so picker clicks don't re-announce the status.
    if (panel.dataset.state !== state) {
      panel.dataset.state = state;
      $("publication-state-label").textContent = label;
      $("publication-state-text").textContent = text;
    }
    const unsaved = !["not_saved", "unknown", "checking"].includes(state) && hasUnsavedChanges();
    $("publication-state-unsaved").hidden = !unsaved;
  }

  // Back to the default studio look (sign-out on a shared device leaves nothing behind).
  function resetCharacter() {
    choices = { ...DEFAULT_CHOICES };
    savedLook = null;
    publicationState = null;
    $("show-on-leaderboard").checked = false;
    $("save-status").textContent = "";
    resetPortrait();
    renderStudio();
  }

  // The studio's note always matches who is signed in.
  function renderSaveNote() {
    if (mode !== "production") return;
    const user = session.user || {};
    let note = "Sign in with your Arena account to save.";
    if (session.authenticated && user.role !== "student") note = "Saving a character is for student accounts.";
    else if (session.authenticated && user.mustChangePassword) note = "Set your own password first (ACCOUNT, top right), then save your character.";
    else if (session.authenticated) {
      note = features.avatarPersonalization
        ? "Saved to your Arena account."
        : "Saved to your Arena account. Showing characters on public leaderboards isn’t switched on yet.";
    }
    $("save-note").textContent = note;
  }

  function welcomeDismissed() {
    try {
      return window.localStorage.getItem(WELCOME_KEY) === WELCOME_VERSION;
    } catch {
      return false;
    }
  }

  // Shown once per browser (per onboarding version), only when the database
  // owner has enabled student accounts and the welcome switch, and never to a
  // signed-in visitor. Dismissal stores only a version marker.
  function maybeShowWelcome() {
    if (!features.welcomeDialog || !features.studentSignIn || session.authenticated || welcomeDismissed()) return;
    welcomeReturnFocus = document.activeElement;
    $("welcome-backdrop").hidden = false;
    $("welcome-signin").focus();
  }

  function closeWelcome(remember = true) {
    if ($("welcome-backdrop").hidden) return;
    $("welcome-backdrop").hidden = true;
    if (remember) {
      try {
        window.localStorage.setItem(WELCOME_KEY, WELCOME_VERSION);
      } catch {
        // Storage unavailable: the dialog may appear again on a later visit.
      }
    }
    if (welcomeReturnFocus && typeof welcomeReturnFocus.focus === "function") welcomeReturnFocus.focus();
  }

  function trapWelcomeFocus(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeWelcome();
      return;
    }
    trapTab(event, $("welcome-backdrop"));
  }

  // Keeps Tab inside an open modal dialog (only visible, enabled controls count).
  function trapTab(event, container) {
    if (event.key !== "Tab") return;
    const focusable = [...container.querySelectorAll("button, input, select, a[href]")]
      .filter((element) => !element.disabled && element.getClientRects().length > 0);
    if (focusable.length === 0) return;
    // Move focus ourselves: Safari's default Tab order skips buttons and links,
    // so waiting for the browser to reach the first/last control let focus
    // escape the dialog there.
    event.preventDefault();
    const index = focusable.indexOf(document.activeElement);
    const next = event.shiftKey
      ? (index <= 0 ? focusable.length - 1 : index - 1)
      : (index === -1 || index === focusable.length - 1 ? 0 : index + 1);
    focusable[next].focus();
  }

  function openLogin() {
    $("login-backdrop").hidden = false;
    $("login-status").textContent = "";
    renderAccountForms();
    focusAccountAction();
  }

  // Puts focus on the one thing the visitor should do next.
  function focusAccountAction() {
    if ($("login-backdrop").hidden) return;
    const user = session.user || {};
    if (!session.authenticated) {
      if (lastUsername && !$("login-username").value) $("login-username").value = lastUsername;
      ($("login-username").value ? $("login-password") : $("login-username")).focus();
    } else if (!$("password-section").hidden) $("old-password").focus();
    else if (user.mfaRequired) $("mfa-panel").querySelector("form:not([hidden]) button, form:not([hidden]) input")?.focus();
    else if (!$("student-next").hidden) $("open-studio").focus();
    else if (!$("staff-next").hidden) $("open-staff-desk").focus();
    else $("close-account").focus();
  }

  function clearTotpSetup() {
    activeTotpSecret = "";
    $("mfa-secret").textContent = "";
    $("mfa-secret-panel").hidden = true;
    $("mfa-code-form").reset();
  }

  function applySession(next) {
    sessionEpoch += 1;
    sessionResolved = true;
    lastSessionCheck = Date.now();
    const wasAuthenticated = session.authenticated === true;
    session = next && next.authenticated === true ? next : { authenticated: false };
    if (!session.authenticated) {
      passwordFormOpen = false;
      clearTotpSetup();
      $("change-password-form").reset();
      $("password-status").textContent = "";
      if (wasAuthenticated) resetCharacter();
    }
    renderAccountForms();
    void onSessionChanged();
    void loadStanding();
  }

  // The server ended the session (expiry, revocation): show it honestly.
  function sessionEnded(message = "Your session has ended. Sign in again to continue.") {
    applySession({ authenticated: false });
    showLoginRequired(message);
  }

  const submissionLabels = Object.freeze({
    pending: "awaiting staff review",
    approved: "published",
    rejected: "not approved",
    not_shown: "no longer shown",
  });

  function renderSubmissions(submissions) {
    const list = $("my-submissions");
    list.replaceChildren();
    for (const item of submissions.slice(0, 5)) {
      const entry = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = templates[item.type]?.title || "Win";
      const state = document.createElement("span");
      state.className = "staff-state";
      state.dataset.state = item.status;
      state.textContent = submissionLabels[item.status];
      const date = document.createElement("span");
      date.textContent = item.created;
      entry.append(title, state, date);
      // Release 2: the optional note and the kind feedback code (fixed wording, never reviewer text).
      if (item.description) {
        const note = document.createElement("p");
        note.className = "submission-note";
        note.textContent = `“${item.description}”`;
        entry.append(note);
      }
      if (item.feedback) {
        const feedback = document.createElement("p");
        feedback.className = "submission-feedback";
        feedback.textContent = wins.rejectionCopy(item.feedback);
        entry.append(feedback);
      }
      list.append(entry);
    }
    $("pending-description").textContent = submissions.length
      ? "Your recent milestones and their review status."
      : "";
    setPendingPanel(submissions.length > 0);
  }

  // The "submitted for review" panel belongs to the feed view; the Mine view lists submissions itself.
  function setPendingPanel(visible) {
    const panel = $("pending-panel");
    panel.dataset.has = visible ? "1" : "0";
    panel.hidden = !visible || winsUi?.state.view === "mine";
  }

  // Back to the anonymous header portrait (e.g. after sign-out on a shared device).
  function resetPortrait() {
    $("nav-portrait").src = NEUTRAL_THUMB;
    const frame = document.querySelector(".mini-photo");
    frame.dataset.art = "anonymous";
    delete frame.dataset.tone;
  }

  // Runs after every session change: account button, student-private data, staff desk.
  function renderHeader() {
    const user = session.user || {};
    const entry = $("account-entry");
    entry.textContent = session.authenticated ? "ACCOUNT" : "SIGN IN";
    entry.title = session.authenticated ? "Your Arena account" : "Sign in";
    entry.dataset.state = !session.authenticated ? "signed-out"
      : user.mustChangePassword || user.mfaRequired ? "action-needed" : "signed-in";
    document.documentElement.dataset.session = !session.authenticated ? "none"
      : user.role !== "student" ? "staff" : user.mustChangePassword ? "student-setup" : "student";
    const access = characterAccess();
    document.documentElement.dataset.characterAccess = access ? "on" : "off";
    if (!access) {
      // Leave a protected page and close student-only dialogs the moment access ends.
      if (currentPage === "avatar") showPage("leaderboard");
      if (!$("composer-backdrop").hidden) {
        if (composerUi?.isActive()) composerUi.forceClose();
        $("composer-backdrop").hidden = true;
      }
    }
  }

  async function onSessionChanged() {
    const epoch = sessionEpoch;
    if (!session.authenticated) resetPortrait();
    renderHeader();
    renderSaveNote();
    // Shared with staff.js and studio-v2.js: they must use this api instance
    // (it holds the session's CSRF token), and read switches through a getter.
    lastSessionDetail = { session, api, showPage, epoch, features: () => features, sessionEnded, refreshBoard: () => loadLeaderboard() };
    window.dispatchEvent(new CustomEvent("arena:session", { detail: lastSessionDetail }));
    winsUi?.syncChrome();
    notifications?.onSessionChanged();
    if (mode !== "production") return;
    const user = session.user || {};
    const student = session.authenticated && user.role === "student" && !user.mustChangePassword;
    if (session.authenticated) closeWelcome(false);
    viewerReactions.clear();
    if (student) void loadSavedCharacter();
    if (!student) {
      renderSubmissions([]);
      if (currentPage === "wins") void winsUi.refresh();
      return;
    }
    try {
      const [reactions, submissions] = await Promise.all([api.student.getMyReactions(), api.student.getMySubmissions()]);
      if (epoch !== sessionEpoch) return;
      for (const [id, reaction] of Object.entries(reactions)) viewerReactions.set(id, reaction);
      renderSubmissions(submissions);
    } catch {
      renderSubmissions([]);
    }
    if (currentPage === "wins") void winsUi.refresh();
  }

  function accountStatusText() {
    const user = session.user || {};
    if (user.mustChangePassword) return "You’re signed in with a temporary password. Set your own password to continue.";
    if (user.mfaRequired) return "Complete the staff security check to continue.";
    if (user.role !== "student") return "Signed in to your staff account. Staff verification is complete.";
    return "You’re signed in.";
  }

  function renderAccountForms() {
    const authenticated = session.authenticated === true;
    $("login-form").hidden = authenticated;
    $("account-panel").hidden = !authenticated;
    if (!authenticated) {
      $("mfa-panel").hidden = true;
      return;
    }

    const user = session.user || {};
    const mustChangePassword = user.mustChangePassword === true;
    const needsMfa = user.mfaRequired === true;
    const ready = !mustChangePassword && !needsMfa;
    $("account-status").textContent = accountStatusText();
    $("student-next").hidden = !(ready && user.role === "student");
    $("staff-next").hidden = !(ready && user.role !== "student");
    // The password form appears only when it is required (temporary password)
    // or when the person chose CHANGE PASSWORD; otherwise it stays tucked away.
    const showPassword = mustChangePassword || passwordFormOpen;
    $("password-section").hidden = !showPassword;
    $("password-title").textContent = mustChangePassword ? "SET YOUR OWN PASSWORD" : "CHANGE PASSWORD";
    const afterChange = user.role === "student"
      ? "You’ll stay signed in; use it next time you sign in."
      : "You’ll then sign in again with it.";
    $("password-help").textContent = mustChangePassword
      ? `You signed in with a temporary password from university staff. Choose your own (15–128 characters). ${afterChange}`
      : `Choose a new password of 15–128 characters. ${afterChange}`;
    // Lets password managers save the new password for the right account.
    $("password-username").value = lastUsername;
    $("cancel-password-change").hidden = mustChangePassword;
    $("show-password-change").hidden = showPassword;
    $("mfa-panel").hidden = !needsMfa;
    if (!needsMfa) return;
    if (mustChangePassword) {
      $("mfa-status").textContent = "Change your temporary password before setting up staff verification.";
      $("mfa-enroll-form").hidden = true;
      $("mfa-secret-panel").hidden = true;
      $("mfa-code-form").hidden = true;
    } else if (user.mfaSetupRequired === true) {
      $("mfa-status").textContent = activeTotpSecret
        ? "Add the setup key to your authenticator, then enter its current six-digit code."
        : "Staff accounts must set up an authenticator before using staff tools.";
      $("mfa-enroll-form").hidden = Boolean(activeTotpSecret);
      $("mfa-secret-panel").hidden = !activeTotpSecret;
      $("mfa-code-form").hidden = !activeTotpSecret;
    } else {
      $("mfa-status").textContent = "Enter the current six-digit code from your staff authenticator.";
      $("mfa-enroll-form").hidden = true;
      $("mfa-secret-panel").hidden = true;
      $("mfa-code-form").hidden = false;
    }
  }

  function closeLogin() {
    clearTotpSetup();
    $("login-backdrop").hidden = true;
    $("account-entry").focus();
  }

  function showLoginRequired(message) {
    $("login-status").textContent = message;
    openLogin();
    $("login-status").textContent = message;
  }

  // Asks the server who is signed in. A result is dropped if the session
  // changed meanwhile; a failed check is retried once rather than shown as
  // signed out.
  async function renderSession() {
    const epoch = sessionEpoch;
    let next = await api.auth.getSession();
    if (next.unavailable && epoch === sessionEpoch) {
      await new Promise((resolve) => { setTimeout(resolve, 1200); });
      next = await api.auth.getSession();
    }
    if (epoch !== sessionEpoch) return;
    lastSessionCheck = Date.now();
    if (next.unavailable) {
      // Keep a known signed-in state; never show a failed check as "signed out" silently.
      if (!session.authenticated) $("account-entry").title = "Couldn’t check your sign-in. Try again shortly.";
      return;
    }
    // Same person, same state: nothing to re-render (keeps unsaved studio edits and staff messages).
    if (sameSessionState(session, next)) return;
    applySession(next);
  }

  function sameSessionState(current, next) {
    if (!sessionResolved || current.authenticated !== next.authenticated) return false;
    if (!next.authenticated) return true;
    const a = current.user || {};
    const b = next.user || {};
    return ["role", "mustChangePassword", "mfaRequired", "mfaSetupRequired"].every((key) => a[key] === b[key]);
  }

  // The student's own look for their Champion card: only what Campus Wins is allowed to show
  // (their V2 look, or classic face, when "also show it on my Campus Wins posts" is on); otherwise
  // nothing, and the card draws the neutral figure.
  async function ownConsentedLook() {
    if (mode === "demo") return { avatar: choices.base, style: choices.style };
    const state = await api.student.getCharacterV2();
    if (!state.showOnCampusWins) return {};
    if (state.activeLook === "v2" && state.v2) return { v2: state.v2 };
    if (state.classic) return { avatar: state.classic.base, style: state.classic.style };
    return {};
  }

  function createCampusWins() {
    const shared = {
      api, mode,
      getSession: () => session, getFeatures: () => features, getCampusFlags: () => campusFlags,
      isStudent: characterAccess, currentPage: () => currentPage,
      viewerReactions, templates, previewPosts: () => previewPosts,
      showLogin: showLoginRequired, openComposer, navigate, announce,
      setV2Art, faceArtwork, NEUTRAL_THUMB,
    };
    winsUi = window.AcademicArenaCampusWinsUI.create(shared);
    if (window.AcademicArenaComposer?.create) {
      composerUi = window.AcademicArenaComposer.create({
        api, mode, templates, announce, navigate, sessionEnded,
        ownConsentedLook, ensurePrompt: () => winsUi.ensurePrompt(),
        renderPreview: (post) => winsUi.renderPostCard(post, { preview: true }),
        afterSubmit: afterComposerSubmit,
      });
    }
    notifications = window.AcademicArenaNotifications.create({
      ...shared,
      focusRecognition: (id) => winsUi.focusRecognition(id),
      activity: { setSummary: (summary) => winsUi.setSummary(summary) },
      track: (event, source) => winsUi.track(event, source),
      loadOwnLook: ownConsentedLook,
      onRecognitionChanged: () => { if (currentPage === "wins" && winsUi.state.view === "mine") void winsUi.refresh(); },
      onSettingsChanged: () => { void notifications.refresh("load"); },
    });
    winsUi.attachNotifications({
      refreshBell: () => { void notifications.refresh("load"); },
      previewCelebration: async (tier) => {
        const look = tier === "champion" ? await ownConsentedLook().catch(() => ({})) : null;
        await notifications.showCelebration({ id: "00000000-0000-4000-8000-000000000000", tier, period: "Week 5" }, { look });
      },
      onSettingsChanged: () => { void notifications.refresh("load"); },
    });
  }

  function openComposer(options) {
    if (mode === "production" && !session.authenticated) {
      showLoginRequired("Sign in with your Arena account to share a milestone.");
      return;
    }
    if (!characterAccess()) return;
    // Composer V2 (flag): the guided dialog; otherwise the Phase 1 template-only form below.
    if (campusFlags.composerV2 === true && composerUi) {
      composerUi.open({ prompt: options && options.prompt ? options.prompt : null });
      return;
    }
    $("composer-status").textContent = "";
    $("composer-backdrop").hidden = false;
    $("achievement-type").focus();
  }

  async function submitAchievement(event) {
    event.preventDefault();
    const type = $("achievement-type").value;
    try {
      const result = await api.student.submitAchievement({ type });
      pendingSubmission = { type, id: result.id };
      $("composer-backdrop").hidden = true;
      if (mode === "demo") {
        $("pending-description").textContent = `${templates[type].title} · awaiting staff review.`;
        setPendingPanel(true);
      } else {
        renderSubmissions(await api.student.getMySubmissions().catch(() => []));
      }
      $("approve-demo").hidden = mode !== "demo";
      showPage("wins");
      announce("wins-status", "Your milestone was submitted for staff review.", "ready");
    } catch (error) {
      const messages = {
        submission_pending: "You already have a milestone waiting for staff review.",
        weekly_limit: "You can share one milestone every seven days. Please try again later.",
        public_name_required: "Staff need to approve your public name before you can share a milestone.",
        password_change_required: "Change your temporary password before sharing a milestone.",
        forbidden: "Only student accounts can share milestones.",
      };
      $("composer-status").textContent = messages[error?.code] || "The submission could not be saved. Please sign in and try again.";
    }
  }

  // Composer V2 success: the composer shows its own confirmation; here the pending panel and Mine catch up.
  async function afterComposerSubmit({ id, type, description, promptKey }) {
    const prompt = winsUi.currentPrompt();
    pendingSubmission = { type, id, description, prompt: prompt && prompt.key === promptKey ? prompt.text : "" };
    $("approve-demo").hidden = mode !== "demo";
    renderSubmissions(await api.student.getMySubmissions().catch(() => []));
    if (currentPage === "wins" && winsUi.state.view === "mine") void winsUi.refresh();
  }

  // The fictional preview has no moderators: approving locally also closes the stored submission so the next one is allowed.
  function markDemoSubmissionApproved(id) {
    try {
      const key = "arena-v1-demo-pending";
      const items = JSON.parse(window.localStorage.getItem(key) || "[]");
      window.localStorage.setItem(key, JSON.stringify(items.map((item) => (item.id === id ? { ...item, status: "approved" } : item))));
    } catch { /* storage unavailable: the preview keeps its in-memory post */ }
  }

  async function approveDemoSubmission() {
    if (mode !== "demo" || !pendingSubmission) return;
    const template = templates[pendingSubmission.type];
    previewPosts.unshift({
      id: pendingSubmission.id,
      author: "You (demo)",
      avatar: choices.base,
      style: choices.style,
      type: pendingSubmission.type,
      category: template.category,
      created: "just now",
      counts: [0, 0, 0],
      myReaction: null,
      ...(pendingSubmission.description ? { description: pendingSubmission.description } : {}),
      ...(pendingSubmission.prompt ? { prompt: pendingSubmission.prompt } : {}),
    });
    if (campusFlags.composerV2 === true) {
      markDemoSubmissionApproved(pendingSubmission.id);
      renderSubmissions(await api.student.getMySubmissions().catch(() => []));
    }
    previewPosts = previewPosts.slice(0, 10);
    pendingSubmission = null;
    setPendingPanel(false);
    winsUi.setCategory("all");
  }

  async function saveCharacter() {
    if (mode === "production" && !session.authenticated) {
      showLoginRequired("Sign in with your Arena account to save your character.");
      return;
    }
    if (mode === "production" && session.user?.mustChangePassword) {
      openLogin();
      return;
    }
    if (mode === "production" && session.user?.role !== "student") {
      $("save-status").textContent = "Saving a character is for student accounts.";
      return;
    }
    const epoch = sessionEpoch;
    try {
      const publicChoice = features.avatarPersonalization ? $("show-on-leaderboard").checked : undefined;
      const result = await api.student.saveCharacter(choices, publicChoice);
      // A sign-out or another sign-in while the save was in flight: never show
      // this result (or its public state) to whoever is signed in now.
      if (epoch !== sessionEpoch) return;
      showSavedPortrait();
      // The save's answer is authoritative: drop any refresh still in flight.
      stateRequest += 1;
      if (mode === "demo") {
        $("save-status").textContent = "Fictional character saved in this browser. The fictional preview never publishes it.";
      } else {
        // The server's answer after the save is the only source for the state line.
        savedLook = result.avatar ? { ...result.avatar, showOnLeaderboard: result.showOnLeaderboard } : null;
        publicationState = result.avatar ? result.publication : "unknown";
        $("save-status").textContent = "Character saved to your account.";
        renderPublicationState();
        // A classic save makes the classic look the one shown (studio-v2 re-reads).
        window.dispatchEvent(new CustomEvent("arena:classic-saved"));
      }
      if (currentPage === "leaderboard" || publicChoice !== undefined) void loadLeaderboard();
    } catch (error) {
      if (epoch !== sessionEpoch) return;
      if (error?.code === "unauthorized") return void sessionEnded("Your session has ended. Sign in again to save your character.");
      $("save-status").textContent = "Your character could not be saved. Try again later.";
    }
  }

  function closeComposer() {
    // Composer V2 handles its own close (a draft asks before it is discarded).
    if (composerUi?.requestClose()) return;
    $("composer-backdrop").hidden = true;
    $("open-composer").focus();
  }

  function bindEvents() {
    document.querySelectorAll(".level-tabs [data-level]").forEach((button) => button.addEventListener("click", () => {
      boardState.level = button.dataset.level;
      updateLevelButtons();
      void loadLeaderboard();
    }));
    document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.page)));
    $("profile-link").addEventListener("click", () => showPage("avatar"));
    $("create-button").addEventListener("click", () => showPage("avatar"));
    $("see-wins").addEventListener("click", () => showPage("wins"));
    $("save-character").addEventListener("click", () => void saveCharacter());
    $("show-on-leaderboard").addEventListener("change", renderPublicationState);
    $("open-composer").addEventListener("click", openComposer);
    $("close-composer").addEventListener("click", closeComposer);
    $("composer-backdrop").addEventListener("click", (event) => {
      if (event.target === $("composer-backdrop")) closeComposer();
    });
    $("achievement-form").addEventListener("submit", (event) => void submitAchievement(event));
    $("approve-demo").addEventListener("click", () => void approveDemoSubmission());
    document.querySelectorAll(".wins-filter[data-filter]").forEach((button) => button.addEventListener("click", () => winsUi.setCategory(button.dataset.filter)));
    $("account-entry").addEventListener("click", openLogin);
    $("close-login").addEventListener("click", closeLogin);
    $("login-backdrop").addEventListener("click", (event) => {
      if (event.target === $("login-backdrop")) closeLogin();
    });
    $("login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = $("login-form").querySelector('button[type="submit"]');
      button.disabled = true;
      $("login-status").textContent = "Signing in…";
      const username = $("login-username").value;
      try {
        const next = await api.auth.signIn({ username, password: $("login-password").value });
        if (!next.authenticated) throw new Error("Sign-in failed");
        lastUsername = username.trim();
        viewerReactions.clear();
        $("login-form").reset();
        $("login-status").textContent = "";
        applySession(next);
        // A student with their own password is done: close the dialog so the
        // board and My Character are right there. Temporary passwords and
        // staff security checks keep the dialog open for the required step.
        if (next.user.role === "student" && !next.user.mustChangePassword) closeLogin();
        else focusAccountAction();
      } catch (error) {
        $("login-password").value = "";
        $("login-status").textContent = error?.code === "rate_limited"
          ? "Too many attempts. Wait a few minutes, then try again."
          : error?.code === "invalid_credentials"
            ? "Could not sign you in. Check your username and password."
            : "Sign-in is temporarily unavailable. Try again later.";
      } finally {
        button.disabled = false;
      }
    });
    $("mfa-enroll-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("mfa-status").textContent = "Preparing your authenticator setup…";
      try {
        const enrollment = await api.auth.enrollMfa();
        activeTotpSecret = enrollment.secret;
        $("mfa-secret").textContent = enrollment.secret;
        renderAccountForms();
        $("mfa-code").focus();
      } catch {
        $("mfa-status").textContent = "Authenticator setup could not be started. Try again later.";
      }
    });
    $("mfa-code-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = $("mfa-code-form").querySelector('button[type="submit"]');
      button.disabled = true;
      $("mfa-status").textContent = "Checking your authenticator…";
      try {
        const next = await api.auth.verifyMfa($("mfa-code").value);
        if (!next.authenticated || next.user.mfaRequired) throw new Error("MFA verification failed");
        clearTotpSetup();
        applySession(next);
        focusAccountAction();
      } catch {
        $("mfa-code").value = "";
        $("mfa-status").textContent = "Code could not be verified. Check it and try again.";
      } finally {
        button.disabled = false;
      }
    });
    $("show-password-change").addEventListener("click", () => {
      passwordFormOpen = true;
      renderAccountForms();
      $("old-password").focus();
    });
    $("cancel-password-change").addEventListener("click", () => {
      passwordFormOpen = false;
      $("change-password-form").reset();
      $("password-status").textContent = "";
      renderAccountForms();
      $("show-password-change").focus();
    });
    $("change-password-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const oldPassword = $("old-password").value;
      const newPassword = $("new-password").value;
      const problem = newPassword.length < 15 || newPassword.length > 128 ? "Choose a new password of 15–128 characters."
        : newPassword !== $("confirm-password").value ? "The two new passwords don’t match."
          : newPassword === oldPassword ? "Choose a new password that differs from the current one." : "";
      if (problem) {
        $("password-status").textContent = problem;
        return;
      }
      const button = $("change-password-form").querySelector('button[type="submit"]');
      button.disabled = true;
      $("password-status").textContent = "Saving your new password…";
      try {
        const result = await api.auth.changePassword(oldPassword, newPassword);
        if (result?.authenticated === true) {
          // Students stay signed in: no need to retype the new password now.
          passwordFormOpen = false;
          $("change-password-form").reset();
          applySession(result);
          $("account-status").textContent = "Password changed. You’re signed in — use your new password next time.";
          focusAccountAction();
          return;
        }
        // Otherwise the server ended this session: sign in again.
        applySession({ authenticated: false });
        $("login-status").textContent = "Password changed. Sign in with your new password.";
        focusAccountAction();
      } catch (error) {
        if (error?.code === "unauthorized") return void sessionEnded();
        $("old-password").value = "";
        $("password-status").textContent = error?.code === "password_change_unavailable"
          ? "A password reset is in progress for this account. Contact the Arena staff team."
          : error?.code === "password_change_failed"
            ? "Password not changed. Check your current password and try a different new one."
            : error?.code === "password_change_uncertain"
              ? "We couldn’t confirm the change. Sign out, then try your new password; if it doesn’t work, use your current one."
              : "Password change is temporarily unavailable. Try again later.";
      } finally {
        button.disabled = false;
      }
    });
    $("open-staff-desk").addEventListener("click", () => {
      closeLogin();
      showPage("staff");
    });
    $("close-account").addEventListener("click", closeLogin);
    $("open-studio").addEventListener("click", () => {
      closeLogin();
      showPage("avatar");
    });
    $("welcome-close").addEventListener("click", () => closeWelcome());
    $("welcome-explore").addEventListener("click", () => closeWelcome());
    $("welcome-signin").addEventListener("click", () => {
      closeWelcome();
      openLogin();
    });
    $("welcome-backdrop").addEventListener("keydown", trapWelcomeFocus);
    $("login-backdrop").addEventListener("keydown", (event) => trapTab(event, $("login-backdrop")));
    $("welcome-backdrop").addEventListener("click", (event) => {
      if (event.target === $("welcome-backdrop")) closeWelcome();
    });
    $("logout-btn").addEventListener("click", async () => {
      try {
        await api.auth.signOut();
        viewerReactions.clear();
        applySession({ authenticated: false });
        $("login-status").textContent = "You are signed out.";
      } catch {
        $("account-status").textContent = "Sign-out could not be confirmed. Close this browser session and try again.";
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!$("composer-backdrop").hidden) closeComposer();
        if (!$("login-backdrop").hidden) closeLogin();
      }
    });
  }

  async function start() {
    document.documentElement.dataset.appMode = mode;
    $("mode-stamp").hidden = mode !== "demo";
    if (mode === "demo") {
      $("mode-stamp").textContent = "FICTIONAL DEMO";
      $("pending-demo-note").textContent = "This preview control is local to fictional demo data. Real moderation is staff-only.";
    }
    // The hosted staging site only ever holds fictional test data; say so on every page.
    if (/(^|\.)academic-arena-staging\.pages\.dev$/.test(location.hostname)) {
      $("mode-stamp").textContent = "STAGING · FICTIONAL TEST DATA";
      $("mode-stamp").hidden = false;
    }
    $("approve-demo").hidden = mode !== "demo";
    if (mode === "production") $("save-note").textContent = "Sign in with your Arena account to save.";
    createPickerOptions();
    renderStudio();
    updateLevelButtons();
    createCampusWins();
    bindEvents();
    winsUi.bind();
    notifications.bind();
    features = await api.public.getFeatures();
    // Campus Wins V2 switches (the same request as above; all off on any failure).
    campusFlags = await api.public.getCampusWinsFeatures();
    // Student-only navigation and promotions appear only once the owner enables student sign-in.
    document.documentElement.dataset.students = features.studentSignIn ? "on" : "off";
    $("public-avatar-group").hidden = !features.avatarPersonalization;
    // A link may name the wins page (?page=wins, ?win=, ?mine=1, ?source=&period=); anything unknown means home.
    const initialRoute = wins.parseRoute(window.location.search);
    if (initialRoute.page === "wins") showPage("wins", initialRoute);
    else syncUrl();
    await Promise.all([loadLeaderboard(), initialRoute.page === "wins" ? null : winsUi.loadFeed(), renderSession(),
      mode === "demo" ? loadSavedCharacter() : null, winsUi.loadHome(), winsUi.refreshLatest()]);
    document.documentElement.dataset.appReady = "true";
    // A temporary password or a pending staff check must be dealt with first.
    if (session.authenticated && (session.user.mustChangePassword || session.user.mfaRequired)) openLogin();
    else maybeShowWelcome();
    // Re-check after back/forward cache restores or a long time in the background,
    // so the header never keeps showing a stale signed-in or signed-out state.
    window.addEventListener("pageshow", (event) => { if (event.persisted) void renderSession(); });
    window.addEventListener("popstate", () => {
      const route = wins.parseRoute(window.location.search);
      if (route.page === "wins") showPage("wins", route);
      else showPage("leaderboard");
    });
    // A custom-look save changes the shared public-display choice and state.
    window.addEventListener("arena:v2-saved", () => void refreshPublicationState());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && mode === "production" && Date.now() - lastSessionCheck > 60_000) void renderSession();
      // An open board tab refetches when it is shown again after a minute away,
      // so changed or withdrawn characters and standings do not linger.
      if (document.visibilityState === "visible" && currentPage === "leaderboard" && Date.now() - lastBoardLoad > 60_000) void loadLeaderboard({ quiet: true });
      if (document.visibilityState === "visible" && currentPage === "avatar") void refreshPublicationState();
      if (document.visibilityState === "visible" && currentPage === "leaderboard") void winsUi.refreshLatest();
    });
  }

  void start();
})();
