/* Campus Wins V2 interface: celebration and student post cards, the feed (source filter, load more,
   single post), the home "Around Campus" strip, the new-activity dot and the Mine view.
   Every server string is written with textContent. SVG comes only from the shared character
   renderer (through the host) or from the fixed artwork below. All server calls go through the
   data-access layer handed in by app.js. */
(function attachCampusWinsUi(root) {
  "use strict";

  const core = root.AcademicArenaCampusWinsCore;
  const MOTION_KEY = "arena-celebration-motion";
  const SEEN_KEY = "arena-wins-seen";
  const reactionTypes = ["heart", "clap", "fire"];
  const reactionIcons = ["❤️", "👏", "🔥"];

  // Fixed artwork in the podium's ink-outline language (trusted static markup, no data).
  const ART = Object.freeze({
    champion: '<svg viewBox="0 0 82 62" aria-hidden="true" focusable="false"><path d="M7 46 5 10l24 22L41 5l17 27L78 10l-4 36H7Z" fill="#f4c856" stroke="#182526" stroke-width="4.5" stroke-linejoin="round"/><path d="M9 53h63" stroke="#182526" stroke-width="7" stroke-linecap="round"/></svg>',
    podium: '<svg viewBox="0 0 64 84" aria-hidden="true" focusable="false"><path d="M16 3h13l7 26H22Z" fill="#ef6f56" stroke="#182526" stroke-width="3.5" stroke-linejoin="round"/><path d="M48 3H35l-7 26h14Z" fill="#76bbb1" stroke="#182526" stroke-width="3.5" stroke-linejoin="round"/><circle cx="32" cy="55" r="22" fill="#f4c856" stroke="#182526" stroke-width="4"/><path d="m32 42 4.3 8.8 9.7 1.4-7 6.8 1.7 9.6-8.7-4.6-8.7 4.6 1.7-9.6-7-6.8 9.7-1.4Z" fill="#fffdf7" stroke="#182526" stroke-width="2.8" stroke-linejoin="round"/></svg>',
    elite: '<svg viewBox="0 0 64 80" aria-hidden="true" focusable="false"><path d="M32 4c11 0 20 8 20 19 0 14-20 38-20 38S12 37 12 23C12 12 21 4 32 4Z" fill="#76bbb1" stroke="#182526" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="23" r="8.5" fill="#fffdf7" stroke="#182526" stroke-width="3.5"/><path d="M20 72h24" stroke="#182526" stroke-width="5" stroke-linecap="round"/></svg>',
  });

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function staticArt(host, markup) {
    const wrapper = el("span", "tier-art");
    wrapper.setAttribute("aria-hidden", "true");
    // Constant markup from ART above; never data.
    wrapper.innerHTML = markup;
    host.append(wrapper);
    return wrapper;
  }

  const prefersReducedMotion = () => {
    try { return root.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
  };
  function storageGet(key) {
    try { return root.localStorage.getItem(key); } catch { return null; }
  }
  function storageSet(key, value) {
    try { root.localStorage.setItem(key, value); } catch { /* storage unavailable: the choice lasts for this visit only */ }
  }
  // The student's own celebration-animation choice (local to this browser). Reduced motion always wins.
  const motion = Object.freeze({
    reduced: prefersReducedMotion,
    enabled: () => storageGet(MOTION_KEY) !== "off",
    allowed: () => !prefersReducedMotion() && storageGet(MOTION_KEY) !== "off",
    set: (on) => storageSet(MOTION_KEY, on ? "on" : "off"),
  });

  function create(host) {
    const { api, mode } = host;
    const $ = (id) => document.getElementById(id);
    const cardPosts = new WeakMap();
    const state = { category: "all", source: "all", period: "", view: "feed", win: null, items: [], next: null, seq: 0, loadingMore: false, singleSeq: 0 };
    let homeSeq = 0;
    let homeShown = false;
    let winsViewTracked = false;
    const activity = { latest: null, serverSeen: undefined, dotNodes: [] };

    const extras = { previewCelebration: () => {}, onSettingsChanged: () => {} };
    // The notification centre is built after this module; it hands back what the Mine view calls.
    const attachNotifications = (more) => Object.assign(extras, more);
    const flags = () => host.getCampusFlags();
    const anyFlag = () => Object.values(flags()).some(Boolean);
    const sourceChips = () => flags().autoCelebrations === true;

    // ---------------------------------------------------------------- reactions
    const currentReaction = (post) => (host.viewerReactions.has(post.id) ? host.viewerReactions.get(post.id) : post.myReaction);

    function paintReactions(container, post) {
      const chosenReaction = currentReaction(post);
      container.querySelectorAll(".react-btn").forEach((button, index) => {
        const chosen = chosenReaction === reactionTypes[index];
        button.classList.toggle("chosen", chosen);
        button.setAttribute("aria-pressed", String(chosen));
        button.setAttribute("aria-label", core.reactionLabel(post, index, post.counts[index]));
        button.textContent = `${reactionIcons[index]} ${post.counts[index]}`;
      });
    }

    function applyReactionLocally(postId, previous, next) {
      const seen = new Set();
      document.querySelectorAll(".win-reactions[data-post-id]").forEach((container) => {
        if (container.dataset.postId !== postId) return;
        const post = cardPosts.get(container);
        if (post && !seen.has(post)) {
          seen.add(post);
          const previousIndex = reactionTypes.indexOf(previous);
          const nextIndex = reactionTypes.indexOf(next);
          if (previousIndex >= 0) post.counts[previousIndex] = Math.max(0, post.counts[previousIndex] - 1);
          if (nextIndex >= 0) post.counts[nextIndex] += 1;
          post.myReaction = next;
        }
        if (post) paintReactions(container, post);
      });
    }

    async function react(post, reaction) {
      if (mode === "production" && !host.getSession().authenticated) {
        host.showLogin("Sign in with your Arena account to react.");
        return;
      }
      const previous = currentReaction(post) || null;
      try {
        const result = await api.student.setReaction(post.id, reaction);
        if (result && Object.hasOwn(result, "activeReaction")) {
          host.viewerReactions.set(post.id, result.activeReaction);
          // Only the cards of this post change: the feed and the home strip stay in step.
          applyReactionLocally(post.id, previous, result.activeReaction);
        }
      } catch (error) {
        host.announce("wins-status", error?.code === "not_found"
          ? "That post is no longer available."
          : "Your reaction could not be saved. Please sign in and try again.", "unavailable");
      }
    }

    function renderReactions(post) {
      const container = el("div", "win-reactions");
      container.dataset.postId = post.id;
      cardPosts.set(container, post);
      reactionTypes.forEach((reaction) => {
        const button = el("button", "react-btn");
        button.type = "button";
        // Until student sign-in is enabled, counts are read-only (no dead-end sign-in prompt).
        if (!host.getFeatures().studentSignIn) {
          button.disabled = true;
          button.title = "Reactions open when student accounts launch.";
        }
        button.addEventListener("click", () => void react(post, reaction));
        container.append(button);
      });
      paintReactions(container, post);
      return container;
    }

    // ------------------------------------------------------------------- cards
    function lookInto(avatar, className, look) {
      // The author's consented look (V2 through the shared renderer, or their classic face), else a neutral figure.
      if (host.setV2Art(avatar, className, look && look.v2 ? look : null, "portrait", "")) return;
      const image = el("img");
      image.src = look && look.avatar ? host.faceArtwork(look.avatar, look.style) : host.NEUTRAL_THUMB;
      image.alt = "";
      avatar.dataset.art = look && look.avatar ? "personal" : "neutral";
      avatar.append(image);
    }

    function renderStudentCard(post, compact) {
      const template = host.templates[post.type];
      if (!template) return null;
      const card = el("article", `win-post${compact ? " is-compact" : ""}`);
      card.dataset.source = "student";
      card.setAttribute("aria-label", `${post.author}: ${template.title}`);
      const header = el("header");
      const avatar = el("span", "win-avatar");
      lookInto(avatar, "win-v2", post);
      const details = el("div", "win-details");
      details.append(el("p", "win-author", post.author), el("span", "win-sub", `${post.created} · ${post.category}`));
      header.append(avatar, details);
      if (sourceChips()) header.append(el("span", "win-chip win-chip-student", "STUDENT WIN"));

      const tile = el("div", "win-sticker");
      tile.dataset.theme = template.tone;
      const title = el("div", "sticker-text", template.title);
      const icon = el("span", "sticker-icon", template.icon);
      icon.setAttribute("aria-hidden", "true");
      tile.append(title, icon);
      card.append(header, tile, renderReactions(post));
      return card;
    }

    function renderCelebrationCard(post, compact) {
      const tier = core.tierOf(post);
      if (!tier) return null;
      const copy = core.TIER_COPY[tier];
      const card = el("article", `win-post is-celebration${compact ? " is-compact" : ""}`);
      card.dataset.source = "system";
      card.dataset.tier = tier;
      card.setAttribute("aria-label", `${post.author}: ${copy.title.replace("!", "")}${post.period ? ", " + post.period : ""}`);
      const header = el("header");
      const avatar = el("span", "win-avatar");
      lookInto(avatar, "win-v2", post);
      const details = el("div", "win-details");
      details.append(el("p", "win-author", post.author), el("span", "win-sub", post.created));
      header.append(avatar, details, el("span", "win-chip win-chip-celebration", "CELEBRATION"));

      const tile = el("div", "win-sticker celebration-sticker");
      tile.dataset.theme = copy.theme;
      const text = el("div", "celebration-text");
      text.append(el("div", "sticker-text", copy.title), el("div", "celebration-attribution", core.attribution(tier, post.period)));
      const figure = el("div", "celebration-figure");
      staticArt(figure, ART[tier]);
      // The student's current, consented look (neutral figure when none is shared) is the centre of every
      // individual Champion and Podium card; the medal sits on its corner.
      if (tier === "champion" || tier === "podium") {
        const frame = el("span", "celebration-portrait");
        frame.setAttribute("aria-hidden", "true");
        lookInto(frame, "celebration-v2", post);
        figure.append(frame);
      }
      tile.append(text, figure);
      card.append(header, tile, renderReactions(post));
      return card;
    }

    function renderPostCard(post, { compact = false } = {}) {
      return core.tierOf(post) ? renderCelebrationCard(post, compact) : renderStudentCard(post, compact);
    }

    function renderDigestCard(digest, { compact = false } = {}) {
      const copy = core.digestCopy(digest);
      const card = el("article", `win-digest${compact ? " is-compact" : ""}`);
      card.dataset.period = digest.period;
      card.setAttribute("aria-label", copy.headline);
      const band = el("div", "win-sticker digest-sticker");
      band.dataset.theme = "gold";
      const faces = el("div", "digest-faces");
      faces.setAttribute("aria-hidden", "true");
      for (const face of digest.faces.length ? digest.faces : [{}]) {
        const frame = el("span", "digest-face");
        lookInto(frame, "digest-v2", face);
        faces.append(frame);
      }
      const text = el("div", "digest-text");
      text.append(el("div", "celebration-attribution", "CELEBRATIONS · " + digest.period.toUpperCase()), el("h3", "sticker-text", copy.headline));
      band.append(text, faces);
      const foot = el("div", "digest-foot");
      foot.append(el("p", "digest-detail", copy.detail));
      const open = el("button", "outline-btn digest-open", copy.action);
      open.type = "button";
      open.addEventListener("click", () => {
        track("home_to_feed", "system", compact);
        host.navigate({ page: "wins", view: "feed", source: "celebrations", period: digest.periodId || digest.period });
      });
      foot.append(open);
      card.append(band, foot);
      return card;
    }

    function renderItem(item, options) {
      return item.kind === "digest" ? renderDigestCard(item, options) : renderPostCard(item.post, options);
    }

    // ---------------------------------------------------------- instrumentation
    function track(event, source, onlyHome) {
      if (flags().engagementMetrics !== true) return;
      if (event === "home_to_feed" && onlyHome === false) return;
      api.public.trackEngagement(event, source);
    }

    // ------------------------------------------------------------------- feed
    function syncControls() {
      document.querySelectorAll(".wins-filter[data-filter]").forEach((button) => {
        const active = button.dataset.filter === state.category;
        button.classList.toggle("current", active);
        button.setAttribute("aria-pressed", String(active));
      });
      document.querySelectorAll("#wins-source [data-source]").forEach((button) => {
        const active = button.dataset.source === state.source;
        button.classList.toggle("current", active);
        button.setAttribute("aria-pressed", String(active));
      });
      document.querySelectorAll("#wins-view [data-view]").forEach((button) => {
        const active = button.dataset.view === (state.view === "mine" ? "mine" : "feed");
        button.classList.toggle("current", active);
        button.setAttribute("aria-pressed", String(active));
      });
    }

    function syncChrome() {
      const student = host.isStudent();
      $("wins-source").hidden = !sourceChips();
      $("wins-view").hidden = !(student && anyFlag());
      const mine = state.view === "mine";
      document.querySelector("#page-wins .wins-toolbar .wins-filters[aria-label='Filter achievements']").hidden = mine;
      $("wins-source").hidden = mine || !sourceChips();
      $("wins-feed").hidden = mine;
      $("wins-more-wrap").hidden = mine || !state.next;
      $("wins-mine").hidden = !mine;
      $("pending-panel").hidden = mine || $("pending-panel").dataset.has !== "1";
      const guardText = sourceChips()
        ? "Student wins are reviewed by staff before they appear. Celebrations are automatic and share only what each student has chosen."
        : "Every win is reviewed by staff before it appears.";
      document.querySelector("#page-wins .wins-guardrail").textContent = guardText;
      $("wins-guard-more").textContent = guardText;
      if (mine) $("wins-status").textContent = "";
      syncControls();
    }

    function emptyCopy() {
      return state.source === "celebrations" ? "No celebrations are on Campus Wins yet." : "No approved wins are available in this category yet.";
    }

    // A short, encouraging, actionable empty state (no composer of its own: it opens the existing one).
    function renderEmpty() {
      const filtered = state.category !== "all" || state.source !== "all";
      const student = host.isStudent();
      const canSignIn = host.getFeatures().studentSignIn === true;
      const celebrations = state.source === "celebrations";
      const box = el("section", "wins-empty");
      box.id = "wins-empty";
      const [title, text] = celebrations
        ? ["NO CELEBRATIONS YET", "Celebrations appear here when students reach the podium and choose to share it."]
        : filtered
          ? ["NOTHING HERE YET", "No approved wins in this view yet. Try all wins, or share something of your own."]
          : ["BE THE FIRST ON CAMPUS WINS", "Share a project, a milestone or something you're proud of. Staff review every win before it appears."];
      box.append(el("h2", "", title), el("p", "", text));
      const actions = el("div", "wins-empty-actions");
      if (filtered) {
        const all = el("button", "outline-btn", "SEE ALL WINS");
        all.type = "button";
        all.id = "wins-empty-all";
        all.addEventListener("click", () => { state.category = "all"; setSource("all"); });
        actions.append(all);
      }
      if (student) {
        const share = el("button", "button-solid", "+ SHARE A WIN");
        share.type = "button";
        share.id = "wins-empty-share";
        share.addEventListener("click", () => host.openComposer());
        actions.append(share);
      } else if (canSignIn) {
        const sign = el("button", "button-solid", "SIGN IN TO SHARE");
        sign.type = "button";
        sign.id = "wins-empty-sign";
        sign.addEventListener("click", () => host.showLogin("Sign in with your Arena account to share a win."));
        actions.append(sign);
      } else {
        box.append(el("p", "wins-empty-note", "Sharing opens when student accounts launch."));
      }
      if (actions.children.length) box.append(actions);
      $("wins-feed").append(box);
    }

    function paintFeed() {
      const feed = $("wins-feed");
      feed.replaceChildren();
      const own = state.source === "celebrations" ? [] : host.previewPosts().map((post) => ({ kind: "post", post }));
      const items = [...own, ...state.items];
      for (const item of items) {
        const card = renderItem(item);
        if (card) feed.append(card);
      }
      $("wins-more-wrap").hidden = state.view === "mine" || !state.next;
      return items.length;
    }

    async function loadFeed({ append = false } = {}) {
      const sequence = ++state.seq;
      if (!append) host.announce("wins-status", "Loading approved Campus Wins…", "loading");
      const result = await api.public.getFeed({
        category: state.category, source: state.source, period: state.period || undefined,
        cursor: append ? state.next : undefined,
      });
      if (sequence !== state.seq) return;
      state.loadingMore = false;
      const button = $("wins-more");
      button.disabled = false;
      button.textContent = "LOAD MORE";
      if (result.state === "unavailable") {
        if (append) {
          host.announce("wins-status", "More wins could not be loaded. Try again.", "unavailable");
          return;
        }
        state.items = [];
        state.next = null;
        $("wins-feed").replaceChildren();
        $("wins-more-wrap").hidden = true;
        host.announce("wins-status", "Campus Wins are temporarily unavailable. Please try again later.", "unavailable");
        const retry = el("button", "outline-btn wins-retry", "TRY AGAIN");
        retry.type = "button";
        retry.addEventListener("click", () => void loadFeed());
        $("wins-feed").append(retry);
        return;
      }
      state.items = append ? core.appendItems(state.items, result.items) : result.items;
      state.next = result.next;
      const count = paintFeed();
      if (!count) {
        host.announce("wins-status", emptyCopy(), "empty");
        renderEmpty();
        return;
      }
      host.announce("wins-status", append ? "More Campus Wins loaded." : "Showing approved Campus Wins.", "ready");
    }

    async function loadMore() {
      if (!state.next || state.loadingMore) return;
      state.loadingMore = true;
      const button = $("wins-more");
      button.disabled = true;
      button.textContent = "LOADING…";
      await loadFeed({ append: true });
    }

    // ---------------------------------------------------------------- single post
    async function showSingle(id) {
      const sequence = ++state.singleSeq;
      const box = $("wins-single");
      box.hidden = false;
      box.replaceChildren(el("p", "wins-single-note", "Opening the post…"));
      const result = await api.public.getWin(id);
      if (sequence !== state.singleSeq) return;
      box.replaceChildren();
      const head = el("div", "wins-single-head");
      const back = el("button", "outline-btn", "SEE ALL CAMPUS WINS");
      back.type = "button";
      back.addEventListener("click", () => host.navigate({ page: "wins", view: "feed", source: "all" }));
      if (result.state === "ok") {
        head.append(el("p", "wins-single-note", "One post, shared with you."), back);
        const card = renderPostCard(result.post);
        box.append(head);
        if (card) {
          card.classList.add("is-target");
          card.tabIndex = -1;
          box.append(card);
          card.scrollIntoView({ block: "center", behavior: motion.reduced() ? "auto" : "smooth" });
        }
        return;
      }
      const message = result.state === "not_found"
        ? "This post is no longer available. It may have been withdrawn or removed."
        : "This post couldn't be opened right now. Please try again later.";
      const note = el("p", "wins-single-note", message);
      note.setAttribute("role", "status");
      head.append(note, back);
      box.append(head);
    }

    function clearSingle() {
      state.singleSeq += 1;
      state.win = null;
      $("wins-single").hidden = true;
      $("wins-single").replaceChildren();
    }

    // --------------------------------------------------------------------- route
    function route() {
      if (state.view === "mine") return { page: "wins", view: "mine", source: "all" };
      if (state.view === "post" && state.win) return { page: "wins", view: "post", win: state.win, source: "all" };
      const result = { page: "wins", view: "feed", source: state.source };
      if (state.period && state.source === "celebrations") result.period = state.period;
      return result;
    }

    // Applies a parsed route to the wins page state and draws it.
    function setRoute(next) {
      const previousFeedKey = `${state.source}|${state.period}`;
      const wasMine = state.view === "mine";
      state.view = next.view === "mine" ? "mine" : next.view === "post" ? "post" : "feed";
      if (next.view === "post") {
        state.win = next.win;
        void showSingle(next.win);
      } else {
        clearSingle();
      }
      if (next.view === "feed" || next.view === "post") {
        state.source = sourceChips() || next.source === "all" ? next.source : "all";
        state.period = state.source === "celebrations" ? next.period || "" : "";
      }
      syncChrome();
      if (state.view === "mine") void renderMine();
      return { feedChanged: wasMine || previousFeedKey !== `${state.source}|${state.period}` };
    }

    function enter() {
      if (!winsViewTracked) {
        winsViewTracked = true;
        track("wins_view");
      }
      markSeen();
      syncChrome();
    }

    // ---------------------------------------------------------------- new activity
    function ensureDots() {
      if (activity.dotNodes.length) return;
      const targets = [document.querySelector('.nav-link[data-page="wins"]'), $("around-kicker")];
      for (const target of targets) {
        if (!target) continue;
        const dot = el("span", "new-dot");
        dot.hidden = true;
        dot.setAttribute("aria-hidden", "true");
        const label = el("span", "sr-only", "New activity");
        label.hidden = true;
        target.append(dot, label);
        activity.dotNodes.push(dot, label);
      }
    }

    function seenAt() {
      const local = storageGet(SEEN_KEY);
      const candidates = [local, activity.serverSeen].filter((value) => typeof value === "string" && Number.isFinite(Date.parse(value)));
      return candidates.sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
    }

    function updateDot() {
      const shortcut = $("wins-new");
      if (flags().homeWinsPreview !== true) {
        activity.dotNodes.forEach((node) => { node.hidden = true; });
        if (shortcut) shortcut.hidden = true;
        return;
      }
      ensureDots();
      const fresh = core.hasNewActivity(activity.latest, seenAt()) && host.currentPage() !== "wins";
      activity.dotNodes.forEach((node) => { node.hidden = !fresh; });
      // The same server-backed "unseen" state, as a quiet shortcut high on the home page; gone once the feed has been seen.
      if (shortcut) shortcut.hidden = !fresh;
    }

    async function refreshLatest() {
      if (flags().homeWinsPreview !== true) return;
      const { latestAt } = await api.public.getLatest();
      if (latestAt && (!activity.latest || Date.parse(latestAt) > Date.parse(activity.latest))) activity.latest = latestAt;
      updateDot();
    }

    // The server summary is authoritative for a signed-in student with notifications on.
    function setSummary(summary) {
      if (summary && summary.enabled) {
        activity.serverSeen = summary.winsSeenAt || null;
        if (summary.latestWinAt && (!activity.latest || Date.parse(summary.latestWinAt) > Date.parse(activity.latest))) activity.latest = summary.latestWinAt;
      } else {
        activity.serverSeen = undefined;
      }
      updateDot();
    }

    function markSeen() {
      if (flags().homeWinsPreview !== true) return;
      const stamp = activity.latest || new Date().toISOString();
      storageSet(SEEN_KEY, stamp);
      if (host.isStudent() && activity.serverSeen !== undefined) {
        activity.serverSeen = stamp;
        void api.student.setWinsSeen(stamp).catch(() => {});
      }
      updateDot();
    }

    // ----------------------------------------------------------------- home strip
    function updateRailButtons() {
      const list = $("around-list");
      const max = list.scrollWidth - list.clientWidth - 2;
      $("around-prev").disabled = list.scrollLeft <= 2;
      $("around-next").disabled = list.scrollLeft >= max;
    }

    function slide(direction) {
      const list = $("around-list");
      const first = list.firstElementChild;
      const step = first ? first.getBoundingClientRect().width + 12 : list.clientWidth;
      list.scrollBy({ left: direction * step, behavior: motion.reduced() ? "auto" : "smooth" });
    }

    async function loadHome() {
      const sequence = ++homeSeq;
      const promo = document.querySelector(".wins-sneak");
      const strip = $("around-campus");
      const restore = () => {
        strip.hidden = true;
        promo.hidden = false;
      };
      if (flags().homeWinsPreview !== true) {
        restore();
        return;
      }
      const result = await api.public.getHome();
      if (sequence !== homeSeq) return;
      if (result.state !== "ok" || !result.items.length) {
        restore();
        return;
      }
      const list = $("around-list");
      list.replaceChildren();
      for (const item of result.items.slice(0, 3)) {
        const card = renderItem(item, { compact: true });
        if (!card) continue;
        const entry = el("li", "around-item");
        entry.append(card);
        list.append(entry);
      }
      if (!list.children.length) {
        restore();
        return;
      }
      promo.hidden = true;
      strip.hidden = false;
      updateRailButtons();
      updateDot();
      if (!homeShown) {
        homeShown = true;
        track("home_preview_view");
      }
    }

    // ------------------------------------------------------------------ Mine view
    function mineBlock(title, introText) {
      const block = el("section", "mine-block");
      const heading = el("h2", "mine-heading", title);
      block.append(heading);
      if (introText) block.append(el("p", "mine-intro", introText));
      return block;
    }

    function statusLine() {
      const line = el("p", "mine-status");
      line.setAttribute("role", "status");
      line.setAttribute("aria-live", "polite");
      return line;
    }

    function switchRow(id, label, checked, onChange, hint) {
      const row = el("label", "optin-row mine-switch");
      const input = el("input");
      input.type = "checkbox";
      input.id = id;
      input.checked = checked;
      input.setAttribute("role", "switch");
      const text = el("span");
      text.append(el("b", "", label));
      if (hint) text.append(el("small", "", hint));
      row.append(input, text);
      input.addEventListener("change", () => void onChange(input));
      return { row, input };
    }

    const SUBMISSION_LABELS = Object.freeze({ pending: "awaiting staff review", approved: "published", rejected: "not approved", not_shown: "no longer shown" });

    function renderRecognitionList(recognition) {
      const list = el("ul", "mine-list");
      list.id = "mine-celebrations";
      for (const item of recognition.items) {
        const copy = core.TIER_COPY[item.tier];
        const stateCopy = core.recognitionState(item.state);
        const row = el("li", "mine-row");
        row.dataset.state = item.state;
        const art = el("span", "mine-art");
        staticArt(art, ART[item.tier]);
        const body = el("div", "mine-row-body");
        body.append(el("strong", "", core.attribution(item.tier, item.period) || copy.label), el("span", "mine-row-text", stateCopy.text));
        const chip = el("span", "mine-state", stateCopy.label);
        chip.dataset.state = item.state;
        row.append(art, body, chip);
        if (item.state === "public" && item.postId) {
          const open = el("button", "outline-btn mine-open", "VIEW POST");
          open.type = "button";
          open.setAttribute("aria-label", `View post: my ${copy.descriptor}${item.period ? " in " + item.period : ""}`);
          open.addEventListener("click", () => host.navigate({ page: "wins", view: "post", win: item.postId, source: "all" }));
          row.append(open);
        }
        list.append(row);
      }
      return list;
    }

    async function renderMine() {
      const rootNode = $("wins-mine");
      const sequence = ++state.seq;
      rootNode.replaceChildren();
      if (!host.isStudent()) {
        const wrap = el("section", "mine-block");
        wrap.append(el("h2", "mine-heading", "MY CAMPUS WINS"), el("p", "mine-intro", "Sign in with your Arena student account to see your own wins, celebrations and preferences."));
        const sign = el("button", "button-solid", "SIGN IN");
        sign.type = "button";
        sign.addEventListener("click", () => host.showLogin("Sign in with your Arena account to see your Campus Wins."));
        wrap.append(sign);
        rootNode.append(wrap);
        return;
      }
      const loading = el("p", "mine-intro", "Loading your Campus Wins…");
      loading.setAttribute("role", "status");
      rootNode.append(loading);
      const f = flags();
      const wantsRecognition = f.autoCelebrations || f.achievementNotifications;
      const [recognitionResult, settingsResult, submissionsResult] = await Promise.allSettled([
        wantsRecognition ? api.student.getRecognition() : Promise.resolve(null),
        f.notifications ? api.student.getNotificationSettings() : Promise.resolve(null),
        api.student.getMySubmissions(),
      ]);
      if (sequence !== state.seq || state.view !== "mine") return;
      rootNode.replaceChildren();
      const intro = el("div", "mine-head");
      intro.append(el("p", "mine-lede", "Your own corner of Campus Wins. Nothing here is visible to classmates unless you choose it."));
      if (mode === "demo") intro.append(el("p", "demo-note", "Fictional demo data. Nothing here is real."));
      rootNode.append(intro);

      // Automatic celebrations: a plain explanation of exactly what is shared.
      if (wantsRecognition) {
        const block = mineBlock("AUTOMATIC CELEBRATIONS");
        if (recognitionResult.status !== "fulfilled") {
          block.append(el("p", "mine-intro", "Your celebrations couldn't be loaded right now. Please try again later."));
        } else {
          const recognition = recognitionResult.value;
          const status = statusLine();
          const explain = el("div", "mine-explain");
          explain.id = "mine-explain";
          explain.append(el("p", "", "When you reach the podium or finish as Champion, Campus Wins can share a celebration card. It shows only:"));
          const bullets = el("ul", "mine-bullets");
          for (const line of [
            "your approved display name",
            "your tier and the period, like “Podium · Week 5”",
            "your character look, only if you have allowed Campus Wins to show it in My Character; otherwise a neutral figure",
          ]) bullets.append(el("li", "", line));
          explain.append(bullets, el("p", "", "It never shows grades, scores or attendance. This is entirely your choice, and you can change it whenever you like."));
          const { row, input } = switchRow("mine-auto", "Celebrate my podium and Champion finishes on Campus Wins", recognition.autoCelebrate, async (box) => {
            box.disabled = true;
            try {
              const saved = await api.student.setAutoCelebrate(box.checked);
              status.textContent = saved.autoCelebrate ? "Automatic celebrations are on." : "Automatic celebrations are off.";
              recognition.autoCelebrate = saved.autoCelebrate;
              recognition.canRestore = saved.canRestore;
              refreshRestore();
            } catch {
              box.checked = !box.checked;
              status.textContent = "That couldn't be saved. Please try again.";
            } finally {
              box.disabled = false;
            }
          });
          block.append(explain, row, status);

          const restoreBox = el("div", "mine-restore");
          const refreshRestore = () => {
            restoreBox.replaceChildren();
            if (recognition.canRestore <= 0) return;
            restoreBox.append(el("p", "mine-intro",
              `You have ${recognition.canRestore} earlier ${recognition.canRestore === 1 ? "celebration" : "celebrations"} from before this feature. Restoring them is optional and needs automatic celebrations to be on.`));
            const restore = el("button", "outline-btn", `RESTORE MY EARLIER CELEBRATIONS (${recognition.canRestore})`);
            restore.type = "button";
            restore.id = "mine-restore";
            restore.disabled = !recognition.autoCelebrate;
            restore.addEventListener("click", async () => {
              restore.disabled = true;
              try {
                const done = await api.student.restoreRecognition();
                host.announce("wins-status", done.restored === 1 ? "Restored 1 earlier celebration." : `Restored ${done.restored} earlier celebrations.`, "ready");
                if (sequence === state.seq) void renderMine();
              } catch {
                status.textContent = "They couldn't be restored right now. Please try again later.";
                restore.disabled = false;
              }
            });
            restoreBox.append(restore);
          };
          refreshRestore();
          block.append(restoreBox);

          const listBlock = mineBlock("MY CELEBRATIONS");
          listBlock.append(recognition.items.length
            ? renderRecognitionList(recognition)
            : el("p", "mine-intro", "No celebrations yet. They appear here when you finish on the podium."));
          rootNode.append(block, listBlock);
        }
        if (recognitionResult.status !== "fulfilled") rootNode.append(block);
      }

      // Own submissions.
      const mySubs = mineBlock("MY SUBMITTED WINS");
      const subs = submissionsResult.status === "fulfilled" ? submissionsResult.value : null;
      if (subs === null) mySubs.append(el("p", "mine-intro", "Your submissions couldn't be loaded right now."));
      else if (!subs.length) mySubs.append(el("p", "mine-intro", "You haven't shared a win yet. Whenever you're ready, you can share one."));
      else {
        const list = el("ul", "mine-list");
        for (const item of subs.slice(0, 10)) {
          const row = el("li", "mine-row");
          const body = el("div", "mine-row-body");
          body.append(el("strong", "", host.templates[item.type]?.title || "Win"), el("span", "mine-row-text", item.created));
          const chip = el("span", "mine-state", SUBMISSION_LABELS[item.status] || "");
          chip.dataset.state = item.status;
          row.append(body, chip);
          list.append(row);
        }
        mySubs.append(list);
      }
      const share = el("button", "outline-btn", "+ SHARE A WIN");
      share.type = "button";
      share.addEventListener("click", () => host.openComposer());
      mySubs.append(share);
      rootNode.append(mySubs);

      // Notification preferences.
      if (f.notifications) {
        const prefs = mineBlock("NOTIFICATIONS", "Choose what reaches your bell. You can change these at any time.");
        if (settingsResult.status !== "fulfilled") {
          prefs.append(el("p", "mine-intro", "Your preferences couldn't be loaded right now."));
        } else {
          const settings = { ...settingsResult.value };
          const status = statusLine();
          const defs = [
            ["achievements", "Tell me when I reach the podium or finish as Champion"],
            ["moderation", "Tell me how staff reviewed my submitted wins"],
            ["reactions", "Tell me when classmates cheer my wins"],
            ["popups", "Show a small celebration when something new is earned"],
          ];
          for (const [key, label] of defs) {
            const { row } = switchRow(`mine-pref-${key}`, label, settings[key], async (box) => {
              const previous = settings[key];
              settings[key] = box.checked;
              box.disabled = true;
              try {
                Object.assign(settings, await api.student.setNotificationSettings(settings));
                status.textContent = "Saved.";
                extras.onSettingsChanged(settings);
              } catch {
                settings[key] = previous;
                box.checked = previous;
                status.textContent = "That couldn't be saved. Please try again.";
              } finally {
                box.disabled = false;
              }
            });
            prefs.append(row);
          }
          prefs.append(status);
        }
        rootNode.append(prefs);
      }

      // Celebration animation (this browser only; reduced motion always wins).
      if (wantsRecognition || f.celebrationPopups) {
        const anim = mineBlock("CELEBRATION ANIMATION");
        const reduced = motion.reduced();
        const { row, input } = switchRow("mine-motion", "Play the celebration animation", motion.enabled() && !reduced, (box) => { motion.set(box.checked); },
          reduced ? "Your device asks for reduced motion, so celebrations stay still." : "Saved in this browser only.");
        input.disabled = reduced;
        anim.append(row);
        if (mode === "demo") {
          const demo = el("div", "mine-demo");
          demo.append(el("p", "demo-note", "Demo only: preview the celebrations."));
          for (const tier of ["champion", "podium"]) {
            const preview = el("button", "outline-btn", `PREVIEW ${tier.toUpperCase()} CELEBRATION`);
            preview.type = "button";
            preview.addEventListener("click", () => extras.previewCelebration(tier));
            demo.append(preview);
          }
          anim.append(demo);
        }
        rootNode.append(anim);
      }
    }

    function refresh() {
      if (state.view === "mine") return renderMine();
      if (state.view === "post" && state.win) void showSingle(state.win);
      return loadFeed();
    }

    function leavePost() {
      if (state.view === "post") {
        clearSingle();
        state.view = "feed";
      }
    }

    function setSource(source) {
      leavePost();
      state.source = core.SOURCES.includes(source) ? source : "all";
      if (state.source !== "celebrations") state.period = "";
      host.navigate(route(), { quiet: true });
      syncControls();
      void loadFeed();
    }

    function setCategory(category) {
      leavePost();
      state.category = core.CATEGORIES.includes(category) ? category : "all";
      syncControls();
      void loadFeed();
    }

    function bind() {
      $("wins-more").addEventListener("click", () => void loadMore());
      document.querySelectorAll("#wins-source [data-source]").forEach((button) => button.addEventListener("click", () => setSource(button.dataset.source)));
      document.querySelectorAll("#wins-view [data-view]").forEach((button) => button.addEventListener("click", () => {
        host.navigate(button.dataset.view === "mine" ? { page: "wins", view: "mine", source: "all" } : { page: "wins", view: "feed", source: state.source, ...(state.period ? { period: state.period } : {}) });
      }));
      $("around-see").addEventListener("click", () => {
        track("home_to_feed");
        host.navigate({ page: "wins", view: "feed", source: "all" });
      });
      $("around-share").addEventListener("click", () => host.openComposer());
      $("wins-new").addEventListener("click", () => {
        track("home_to_feed");
        host.navigate({ page: "wins", view: "feed", source: "all" });
      });
      $("around-prev").addEventListener("click", () => slide(-1));
      $("around-next").addEventListener("click", () => slide(1));
      $("around-list").addEventListener("scroll", updateRailButtons, { passive: true });
      window.addEventListener("resize", updateRailButtons);
    }

    return Object.freeze({
      state, bind, renderPostCard, renderDigestCard, renderItem, renderReactions, loadFeed, loadMore, setCategory, setSource, setRoute, route, enter, refresh, syncChrome,
      loadHome, refreshLatest, setSummary, markSeen, updateDot, renderMine, track, attachNotifications,
      artFor: (tier) => ART[tier],
    });
  }

  root.AcademicArenaCampusWinsUI = Object.freeze({ create, motion, ART });
})(globalThis);
