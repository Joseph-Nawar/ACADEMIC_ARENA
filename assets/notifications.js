/* Campus Wins V2: the notification centre (bell, panel, polling), the shared toast region and the
   one reusable celebration card. Quiet by design: ordinary activity is only a dot, small personal
   updates are a small toast, and a podium or Champion finish is one dismissible card, shown once,
   never while someone is typing, in a dialog or editing their character, and never with sound.
   Server text is never rendered: only fixed copy chosen by allowlisted codes (campus-wins-core.js). */
(function attachNotifications(root) {
  "use strict";

  const core = root.AcademicArenaCampusWinsCore;
  const uiModule = root.AcademicArenaCampusWinsUI;
  const $ = (id) => document.getElementById(id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ------------------------------------------------------------------ toast
  // One shared role="status" region. Auto-hides after 5 s, paused while hovered or focused.
  const TOAST_MS = 5000;
  const MAX_TOASTS = 3;

  function toast(message, { tone = "info", duration = TOAST_MS } = {}) {
    const region = $("arena-toast");
    if (!region || typeof message !== "string" || !message) return null;
    for (const existing of region.querySelectorAll(".arena-toast-item")) {
      if (existing.dataset.message === message) return existing;
    }
    const item = el("div", "arena-toast-item");
    item.dataset.tone = ["info", "success", "notice"].includes(tone) ? tone : "info";
    item.dataset.message = message;
    const text = el("p", "arena-toast-text", message);
    const close = el("button", "arena-toast-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss message");
    item.append(text, close);
    let timer = 0;
    const remove = () => { clearTimeout(timer); item.remove(); };
    const start = () => { clearTimeout(timer); timer = setTimeout(remove, duration); };
    close.addEventListener("click", remove);
    item.addEventListener("mouseenter", () => clearTimeout(timer));
    item.addEventListener("mouseleave", start);
    item.addEventListener("focusin", () => clearTimeout(timer));
    item.addEventListener("focusout", start);
    region.append(item);
    while (region.querySelectorAll(".arena-toast-item").length > MAX_TOASTS) region.querySelector(".arena-toast-item").remove();
    start();
    return item;
  }

  function create(host) {
    const { api, mode } = host;
    const flags = () => host.getCampusFlags();
    const state = {
      epoch: 0, summary: null, lastAt: 0, timer: 0, items: [], next: null, open: false,
      pending: null, celebrationShown: false, deferTimer: 0, toasted: new Set(), opened: false, panelSeq: 0,
    };
    const shownIds = new Set();
    let announcer = null;
    let celebrationReturnFocus = null;
    let confettiTimer = 0;

    const enabled = () => flags().notifications === true && host.isStudent();

    function announce(message) {
      if (!announcer) {
        announcer = el("p", "sr-only");
        announcer.id = "arena-announce";
        $("arena-toast").append(announcer);
      }
      announcer.textContent = "";
      // A tick later, so a repeated sentence is announced again.
      setTimeout(() => { announcer.textContent = message; }, 40);
    }

    // ------------------------------------------------------------ bell
    function paintBell() {
      const wrap = $("notif-wrap");
      const show = enabled() && state.summary?.enabled === true;
      wrap.hidden = !show;
      if (!show) return;
      const unread = state.summary.unread;
      const badge = $("notif-badge");
      badge.hidden = unread <= 0;
      badge.textContent = core.badgeText(unread);
      $("notif-entry").setAttribute("aria-label", core.bellLabel(unread));
    }

    // ------------------------------------------------------------ panel
    function setStatus(message) {
      $("notif-status").textContent = message;
    }

    function itemTitleFor(item) {
      return core.describeNotification(item).title;
    }

    async function markRead(ids) {
      const targets = ids === "all" ? { all: true } : { ids };
      try {
        const result = await api.student.markNotificationsRead(targets);
        for (const item of state.items) if (ids === "all" || ids.includes(item.id)) item.read = true;
        if (state.summary) state.summary.unread = result.unread;
        paintBell();
        renderList();
        return true;
      } catch {
        setStatus("That couldn't be saved. Please try again.");
        return false;
      }
    }

    function openDestination(item) {
      const route = core.safeLink(item.link);
      if (!route) return;
      if (!item.read) void markRead([item.id]);
      closePanel({ restoreFocus: false });
      // An invitation opens My Wins and brings that invitation into view.
      if (item.kind === "recognition.invited" && item.recognitionId) host.focusRecognition(item.recognitionId);
      host.navigate(route);
    }

    async function answerInvitation(item, accept) {
      const buttons = document.querySelectorAll(`.notif-item[data-id="${item.id}"] .notif-choice`);
      buttons.forEach((button) => { button.disabled = true; });
      try {
        if (accept) {
          const result = await api.student.acceptCelebration(item.id);
          item.invitation = "accepted";
          toast(result.posted ? "Your celebration is on Campus Wins." : "Automatic celebrations are on. We'll share it when it's ready.", { tone: "success" });
        } else {
          await api.student.declineCelebration(item.id);
          item.invitation = "declined";
          toast("Kept private. Nothing was shared.", { tone: "notice" });
        }
        item.read = true;
        host.onRecognitionChanged();
        refreshSummarySilently();
        renderList();
      } catch {
        buttons.forEach((button) => { button.disabled = false; });
        setStatus("That couldn't be saved. Please try again.");
      }
    }

    function renderItem(item) {
      const copy = core.describeNotification(item);
      const li = el("li", "notif-item");
      li.dataset.id = item.id;
      li.dataset.kind = item.kind;
      li.dataset.unread = String(!item.read);
      li.dataset.tone = copy.tone;
      const mark = el("span", "notif-mark");
      mark.setAttribute("aria-hidden", "true");
      const body = el("div", "notif-body");
      const title = el("p", "notif-title");
      if (!item.read) title.append(el("span", "sr-only", "Unread. "));
      title.append(document.createTextNode(copy.title));
      const text = el("p", "notif-text", copy.body);
      const time = el("time", "notif-time", core.relativeTime(item.createdAt));
      time.dateTime = item.createdAt;
      body.append(title, text);
      if (!item.available) body.append(el("p", "notif-gone", "This post is no longer available."));
      body.append(time);

      const actions = el("div", "notif-actions");
      if (copy.invitation === "open") {
        const yes = el("button", "outline-btn notif-choice", "CELEBRATE ON CAMPUS WINS");
        const no = el("button", "outline-btn notif-choice", "KEEP PRIVATE");
        yes.type = "button";
        no.type = "button";
        yes.addEventListener("click", () => void answerInvitation(item, true));
        no.addEventListener("click", () => void answerInvitation(item, false));
        actions.append(yes, no);
      } else if (item.available && core.safeLink(item.link) && copy.openLabel) {
        const open = el("button", "outline-btn notif-open", copy.openLabel);
        open.type = "button";
        open.setAttribute("aria-label", `${copy.openLabel.toLowerCase()}: ${copy.title}`);
        open.addEventListener("click", () => openDestination(item));
        actions.append(open);
      }
      if (!item.read && copy.invitation !== "open") {
        const read = el("button", "notif-read", "Mark read");
        read.type = "button";
        read.setAttribute("aria-label", `Mark read: ${copy.title}`);
        read.addEventListener("click", () => void markRead([item.id]));
        actions.append(read);
      }
      if (actions.children.length) body.append(actions);
      li.append(mark, body);
      return li;
    }

    function renderList() {
      const list = $("notif-list");
      list.replaceChildren();
      for (const item of state.items) list.append(renderItem(item));
      $("notif-more").hidden = !state.next;
      $("notif-read-all").hidden = !state.items.some((item) => !item.read && item.available !== false);
      if (!state.items.length && state.panelLoaded) {
        const empty = el("li", "notif-empty");
        const img = el("img");
        img.src = host.NEUTRAL_THUMB;
        img.alt = "";
        empty.append(img, el("p", "", "Nothing yet. When something happens on Campus Wins, you'll see it here."));
        list.append(empty);
      }
    }

    async function loadPanel({ append = false, silent = false } = {}) {
      const sequence = ++state.panelSeq;
      if (!silent) setStatus(append ? "Loading older notifications…" : "Loading notifications…");
      try {
        const page = await api.student.listNotifications({ limit: 10, cursor: append ? state.next : undefined });
        if (sequence !== state.panelSeq) return;
        state.items = append ? [...state.items, ...page.items.filter((item) => !state.items.some((known) => known.id === item.id))] : page.items;
        state.next = page.next;
        state.panelLoaded = true;
        setStatus("");
        renderList();
      } catch {
        if (sequence !== state.panelSeq || silent) return;
        setStatus("Notifications couldn't be loaded.");
        const list = $("notif-list");
        list.replaceChildren();
        const retry = el("button", "outline-btn", "TRY AGAIN");
        retry.type = "button";
        retry.addEventListener("click", () => void loadPanel());
        const row = el("li", "notif-empty");
        row.append(retry);
        list.append(row);
      }
    }

    function openPanel() {
      if (state.open) return;
      state.open = true;
      // A celebration already on screen has been acknowledged (and its notice is listed below): step aside, never overlap.
      hideCelebration();
      $("notif-panel").hidden = false;
      $("notif-entry").setAttribute("aria-expanded", "true");
      $("notif-demo").textContent = mode === "demo" ? "Fictional demo notifications. Nothing here is real." : "";
      $("notif-demo").hidden = mode !== "demo";
      document.documentElement.dataset.notifOpen = "true";
      if (!state.opened) {
        state.opened = true;
        host.track("notification_open");
      }
      void loadPanel();
      $("notif-title").focus();
    }

    function closePanel({ restoreFocus = true } = {}) {
      if (!state.open) return;
      state.open = false;
      $("notif-panel").hidden = true;
      $("notif-entry").setAttribute("aria-expanded", "false");
      delete document.documentElement.dataset.notifOpen;
      if (restoreFocus) $("notif-entry").focus();
    }

    // ------------------------------------------------------------ small toasts
    async function detectSmallUpdates() {
      try {
        const page = await api.student.listNotifications({ limit: 5 });
        const fresh = page.items.find((item) => !item.read && item.kind.startsWith("submission.") && !state.toasted.has(item.id));
        for (const item of page.items) if (item.kind.startsWith("submission.")) state.toasted.add(item.id);
        if (!fresh) return;
        toast(fresh.kind === "submission.approved"
          ? "Your win was approved and is on Campus Wins."
          : "Staff have reviewed your win. Open your notifications to read more.", { tone: "notice" });
      } catch { /* a missed toast is harmless: the bell still counts it */ }
    }

    // ------------------------------------------------------------ celebration
    function isStudioDirty() {
      const flag = $("v2-dirty");
      return Boolean(flag && !flag.hidden && flag.getClientRects().length > 0);
    }
    const isDialogOpen = () => document.querySelector(".dialog-backdrop:not([hidden])") !== null;
    function isFocusInField() {
      const active = document.activeElement;
      return Boolean(active && active !== document.body && (active.matches("input, textarea, select") || active.isContentEditable));
    }

    function clearConfetti() {
      clearTimeout(confettiTimer);
      const confetti = document.querySelector("#arena-celebrate .arena-confetti");
      if (confetti) confetti.replaceChildren();
    }

    function hideCelebration() {
      const card = $("arena-celebrate");
      if (!card || card.hidden) return;
      clearConfetti();
      const hadFocus = card.contains(document.activeElement);
      card.hidden = true;
      if (hadFocus) {
        const target = celebrationReturnFocus && celebrationReturnFocus.isConnected ? celebrationReturnFocus : document.body;
        if (typeof target.focus === "function") target.focus({ preventScroll: true });
      }
      celebrationReturnFocus = null;
    }

    // The one celebration mechanism. Never moves focus by itself; never plays sound.
    async function showCelebration(celebration, { look = null, recognition = null } = {}) {
      const action = core.celebrationAction(celebration, recognition);
      const copy = core.celebrationCopy(celebration);
      let card = $("arena-celebrate");
      if (!card) {
        card = el("section", "arena-celebrate");
        card.id = "arena-celebrate";
        card.setAttribute("aria-labelledby", "arena-celebrate-title");
        card.setAttribute("aria-describedby", "arena-celebrate-text");
        document.body.append(card);
      }
      clearConfetti();
      card.replaceChildren();
      celebrationReturnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const motionOn = uiModule.motion.allowed();
      card.dataset.tier = celebration.tier;
      card.dataset.motion = motionOn ? "on" : "off";
      const confetti = el("div", "arena-confetti");
      confetti.setAttribute("aria-hidden", "true");
      const inner = el("div", "arena-celebrate-card");
      const close = el("button", "arena-celebrate-x", "×");
      close.type = "button";
      close.setAttribute("aria-label", "Close celebration");
      close.addEventListener("click", hideCelebration);
      const visual = el("div", "arena-celebrate-visual");
      const art = el("span", "arena-celebrate-art");
      art.setAttribute("aria-hidden", "true");
      art.innerHTML = uiModule.ART[celebration.tier] || uiModule.ART.podium; // fixed artwork, never data
      visual.append(art);
      if (celebration.tier === "champion") {
        const frame = el("span", "arena-celebrate-portrait");
        frame.setAttribute("aria-hidden", "true");
        const figure = look && look.v2 ? look : null;
        if (!host.setV2Art(frame, "arena-celebrate-v2", figure, "portrait", "")) {
          const image = el("img");
          image.src = look && look.avatar ? host.faceArtwork(look.avatar, look.style) : host.NEUTRAL_THUMB;
          image.alt = "";
          frame.append(image);
        }
        visual.append(frame);
      }
      const text = el("div", "arena-celebrate-copy");
      const title = el("h2", "", copy.title);
      title.id = "arena-celebrate-title";
      const body = el("p", "", copy.text);
      body.id = "arena-celebrate-text";
      text.append(el("div", "arena-celebrate-kicker", `✦ ${copy.kicker}`), title, body);
      if (action.note) text.append(el("p", "arena-celebrate-note", action.note));
      const actions = el("div", "arena-celebrate-actions");
      const see = el("button", "button-solid", action.label);
      see.type = "button";
      see.addEventListener("click", () => {
        hideCelebration();
        host.navigate(action.route);
      });
      const later = el("button", "outline-btn", "CLOSE");
      later.type = "button";
      later.addEventListener("click", hideCelebration);
      actions.append(see, later);
      inner.append(close, visual, text, actions);
      card.append(confetti, inner);
      card.hidden = false;
      announce(`${copy.title.replace("!", "")} ${copy.text}`);
      // Confetti only for a Champion, only with motion welcome; gone after a few seconds.
      if (motionOn && celebration.tier === "champion") {
        const colours = ["c-gold", "c-coral", "c-mint", "c-ink"];
        for (let index = 0; index < 28; index += 1) {
          const piece = el("i", colours[index % colours.length]);
          piece.style.setProperty("--x", `${(index * 37) % 100}%`);
          piece.style.setProperty("--d", `${((index * 53) % 90) / 100}s`);
          confetti.append(piece);
        }
        confettiTimer = setTimeout(clearConfetti, 3200);
      }
    }

    function stopDeferTimer() {
      clearInterval(state.deferTimer);
      state.deferTimer = 0;
    }

    // Evaluated on load and refocus; a deferred celebration is retried until the person is free.
    async function evaluateCelebration() {
      const summary = state.summary;
      const decision = core.celebrationDecision({
        celebration: state.pending, enabled: enabled() && flags().celebrationPopups === true,
        popups: summary?.popups === true, shownIds, celebrationShownThisSession: state.celebrationShown,
        studioDirty: isStudioDirty(), dialogOpen: isDialogOpen(), focusInField: isFocusInField(),
        visible: document.visibilityState === "visible", inboxOpen: state.open,
      });
      if (decision.action === "defer") {
        if (!state.deferTimer) state.deferTimer = setInterval(() => void evaluateCelebration(), 2500);
        return;
      }
      stopDeferTimer();
      if (decision.action !== "show") return;
      const celebration = state.pending;
      state.pending = null;
      shownIds.add(celebration.id);
      const epoch = state.epoch;
      // Claim first: only one session (device, tab) may show it. A failed or refused claim shows nothing and
      // the server lease simply expires, so a closed tab can never swallow a celebration for good.
      const claim = await api.student.claimCelebration(celebration.id).catch(() => ({ claimed: false }));
      if (!claim.claimed || epoch !== state.epoch) return;
      state.celebrationShown = true;
      const look = celebration.tier === "champion" ? await host.loadOwnLook().catch(() => ({})) : null;
      // One small read, once per celebration, so the button describes the student's real state.
      const recognition = flags().autoCelebrations === true || flags().achievementNotifications === true
        ? await api.student.getRecognition().catch(() => null) : null;
      if (epoch !== state.epoch) return;
      if (state.open) {
        // The inbox was opened while this was being prepared: never show over it. The notice itself is in the inbox;
        // nothing is marked as celebrated, so the server offers it again once its short claim lapses.
        state.celebrationShown = false;
        shownIds.delete(celebration.id);
        return;
      }
      await showCelebration(celebration, { look, recognition });
      // Finalised only once it is actually on screen (persists across devices).
      void api.student.markCelebrated(celebration.id).catch(() => {});
    }

    // ------------------------------------------------------------ polling
    function stopTimer() {
      clearInterval(state.timer);
      state.timer = 0;
    }

    function startTimer() {
      stopTimer();
      if (!enabled() || state.summary?.enabled !== true || document.visibilityState !== "visible") return;
      state.timer = setInterval(() => void refresh("tick"), core.POLL_INTERVAL_MS);
    }

    async function refresh(reason) {
      const now = Date.now();
      if (!core.shouldPoll({ reason, visible: document.visibilityState === "visible", signedIn: host.isStudent(),
        enabled: flags().notifications === true, lastAt: state.lastAt, now })) return;
      if (state.polling) return;
      state.polling = true;
      state.lastAt = now;
      const epoch = state.epoch;
      try {
        const summary = await api.student.getNotificationSummary();
        if (epoch !== state.epoch) return;
        const before = state.summary;
        state.summary = summary;
        paintBell();
        host.activity.setSummary(summary);
        if (summary.enabled && before && summary.unread > before.unread) {
          announce(`You have ${summary.unread} unread ${summary.unread === 1 ? "notification" : "notifications"}.`);
          void detectSmallUpdates();
          if (state.open) void loadPanel({ silent: true });
        }
        state.pending = summary.celebration;
        if (summary.celebration) await evaluateCelebration();
        if (!before) startTimer();
      } catch {
        // A failed check is silent: the bell keeps its last count and the next poll tries again.
      } finally {
        state.polling = false;
      }
    }

    async function refreshSummarySilently() {
      try {
        const summary = await api.student.getNotificationSummary();
        state.summary = summary;
        paintBell();
      } catch { /* keep the last count */ }
    }

    // ------------------------------------------------------------ session lifecycle
    function reset() {
      state.epoch += 1;
      state.summary = null;
      state.items = [];
      state.next = null;
      state.pending = null;
      state.panelLoaded = false;
      state.celebrationShown = false;
      state.polling = false;
      state.lastAt = 0;
      shownIds.clear();
      stopTimer();
      stopDeferTimer();
      closePanel({ restoreFocus: false });
      hideCelebration();
      $("notif-wrap").hidden = true;
      $("notif-badge").hidden = true;
      $("notif-list").replaceChildren();
    }

    function onSessionChanged() {
      reset();
      host.activity.setSummary(null);
      if (enabled()) void refresh("load");
    }

    function bind() {
      $("notif-entry").addEventListener("click", () => (state.open ? closePanel() : openPanel()));
      $("notif-close").addEventListener("click", () => closePanel());
      $("notif-read-all").addEventListener("click", () => void markRead("all"));
      $("notif-more").addEventListener("click", () => void loadPanel({ append: true }));
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (state.open && !isDialogOpen()) {
          event.preventDefault();
          closePanel();
          return;
        }
        const card = $("arena-celebrate");
        if (card && !card.hidden && !isDialogOpen() && !isFocusInField()) hideCelebration();
      });
      document.addEventListener("click", (event) => {
        if (state.open && !$("notif-wrap").contains(event.target)) closePanel({ restoreFocus: false });
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          void refresh("refocus");
          startTimer();
        } else {
          stopTimer();
        }
      });
      window.addEventListener("focus", () => void refresh("refocus"));
    }

    return Object.freeze({
      bind, onSessionChanged, refresh, toast, showCelebration, hideCelebration, closePanel, openPanel, reset,
      markRead, summary: () => state.summary, evaluateCelebration, setPending: (celebration) => { state.pending = celebration; },
    });
  }

  root.AcademicArenaNotifications = Object.freeze({ create, toast });
})(globalThis);
