/* Campus Wins Composer V2 (Release 2). Pure logic first (state machine, validation copy, limit copy, preview data), then the
   dialog. Student text is plain text everywhere: every string is written with textContent, never as markup. The server is
   the authority on every rule; this module only tells the student early and kindly. */
(function attachComposer(root, factory) {
  const api = factory(root);
  root.AcademicArenaComposer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createComposer(root) {
  "use strict";

  const MAX_LENGTH = 140;
  const STEPS = Object.freeze(["category", "template", "details", "review"]);
  const STEP_TITLES = Object.freeze({ category: "Choose a category", template: "Choose your win", details: "Add a line", review: "Check and send" });

  const MODERATION = "A teacher reads every win before it appears. Pending and declined text is never shown to anyone else.";
  const PRIVACY = "Keep it about you: no names of other people, phone numbers, emails, links or grades.";

  const catalogue = () => root.AcademicArenaWinCatalog;
  const textRule = () => root.AcademicArenaWinText;

  // ---- Validation copy: one kind, specific sentence per reason code of AcademicArenaWinText.checkText ----------------
  const REASON_COPY = Object.freeze({
    too_long: `That is a little long. Please keep it to ${MAX_LENGTH} characters.`,
    markup: "Please use plain words. Symbols like < > { } [ ] | ; = and quotation marks can't be used.",
    link: "Links and web addresses can't be shared on Campus Wins. A few plain words about your win are enough.",
    private: "Please leave out email addresses, phone numbers and other personal details.",
    formula: "Please start with a letter or a number, not a symbol.",
    characters: "Some characters in your note can't be shown. Try typing it again without special or hidden characters.",
  });
  const REASON_FALLBACK = "That note can't be used. Please try different words.";
  const reasonMessage = (reason) => REASON_COPY[reason] || REASON_FALLBACK;

  // Live check of the optional description. `text` is what would be sent (null when empty).
  function validateText(raw) {
    const value = typeof raw === "string" ? raw : "";
    const length = Array.from(value.normalize("NFKC").replace(/\s+/gu, " ").trim()).length;
    const rule = textRule();
    const checked = rule ? rule.checkText(value) : { ok: false, reason: "unavailable" };
    if (checked.ok) return { ok: true, text: checked.text, length, remaining: MAX_LENGTH - length, message: "" };
    return { ok: false, text: null, reason: checked.reason, length, remaining: MAX_LENGTH - length, message: reasonMessage(checked.reason) };
  }

  // ---- Limits: what getContributionStatus() means for the student, before they type ----------------------------------
  function whenText(iso, now = Date.now()) {
    const at = Date.parse(iso);
    if (!Number.isFinite(at) || at <= now) return "";
    const hours = (at - now) / 3_600_000;
    if (hours <= 36) return "tomorrow";
    return new Date(at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
  }

  const LIMIT_COPY = Object.freeze({
    submission_pending: () => ({ code: "submission_pending", title: "A win is already waiting for review",
      text: "A teacher will read it soon. Once it has been decided you can share your next one." }),
    daily_limit: (when) => ({ code: "daily_limit", title: "You have shared today's win",
      text: when ? `Come back tomorrow. You can share again ${when === "tomorrow" ? "from tomorrow" : "from " + when}.` : "Come back tomorrow." }),
    weekly_cap: (when, limit) => ({ code: "weekly_cap", title: "You have shared this week's wins",
      text: `That is all ${limit || "your"} wins for this week. Come back next week${when && when !== "tomorrow" ? ` (from ${when})` : ""}.` }),
    public_name_required: () => ({ code: "public_name_required", title: "Your public name isn't approved yet",
      text: "Staff need to approve your public name before you can share a win." }),
  });

  // null when the student may write now; otherwise { code, title, text }.
  function blockFor(status, now = Date.now()) {
    if (!status || status.enabled !== true) return { code: "disabled", title: "Sharing isn't open right now", text: "Please try again later." };
    const when = whenText(status.nextAvailableAt, now);
    if (status.pending === true) return LIMIT_COPY.submission_pending();
    if (status.weekly && status.weekly.limit > 0 && status.weekly.used >= status.weekly.limit) return LIMIT_COPY.weekly_cap(when, status.weekly.limit);
    if (status.daily && status.daily.limit > 0 && status.daily.used >= status.daily.limit) return LIMIT_COPY.daily_limit(when);
    return null;
  }

  // What to do with a failed submit. kind: "blocked" (inline notice, draft kept), "text" (back to the note), "template",
  // "retry" (network), "close" (feature off), "login" (session ended).
  function describeFailure(error, now = Date.now()) {
    const code = error && error.code;
    if (code === "daily_limit") return { kind: "blocked", ...LIMIT_COPY.daily_limit(whenText(error.nextAvailableAt, now)) };
    if (code === "weekly_cap") return { kind: "blocked", ...LIMIT_COPY.weekly_cap("", 0) };
    if (code === "submission_pending") return { kind: "blocked", ...LIMIT_COPY.submission_pending() };
    if (code === "public_name_required") return { kind: "blocked", ...LIMIT_COPY.public_name_required() };
    if (code === "invalid_description") {
      const reason = error.details && error.details[0] && error.details[0].message;
      return { kind: "text", reason, message: reasonMessage(reason) };
    }
    if (code === "invalid_achievement") return { kind: "template", message: "That win isn't available. Please pick another one." };
    if (code === "not_found") return { kind: "close", message: "Sharing a win isn't open right now. Please try again later." };
    if (code === "unauthorized") return { kind: "login", message: "Your session has ended. Sign in again to share your win." };
    if (code === "password_change_required") return { kind: "blocked", code, title: "Change your temporary password first", text: "Then you can share a win." };
    return { kind: "retry", message: "We couldn't send your win just now. Nothing was lost: check your connection and try again." };
  }

  // ---- The flow as a pure state machine ----------------------------------------------------------------------------
  const categoryOfKey = (key) => (catalogue() ? catalogue().categoryOf(key) : null);

  function initialState({ prompt = null, templateKey = null } = {}) {
    const key = prompt ? prompt.templateKey : templateKey;
    const category = key ? categoryOfKey(key) : null;
    const base = { text: "", phase: "idle", sentId: null, promptTemplate: null };
    if (!key || !category) return { ...base, step: "category", category: null, templateKey: null, promptKey: null, promptText: "" };
    return { ...base, step: "details", category, templateKey: key, promptKey: prompt ? prompt.key : null, promptText: prompt ? prompt.text : "",
      promptTemplate: prompt ? prompt.templateKey : null };
  }

  function reduce(state, action) {
    const next = { ...state };
    switch (action.type) {
      case "category":
        if (!catalogue() || !catalogue().category(action.key)) return state;
        next.category = action.key;
        if (next.templateKey && categoryOfKey(next.templateKey) !== action.key) next.templateKey = null;
        next.step = "template";
        return next;
      case "template": {
        const category = categoryOfKey(action.key);
        if (!category) return state;
        next.templateKey = action.key;
        next.category = category;
        // The prompt is only attributed while the chosen win is the one the prompt asked for.
        if (state.promptKey && state.promptTemplate !== action.key) { next.promptKey = null; next.promptText = ""; }
        next.step = "details";
        return next;
      }
      case "text":
        next.text = typeof action.value === "string" ? action.value : "";
        return next;
      case "detach_prompt":
        next.promptKey = null;
        next.promptText = "";
        return next;
      case "review":
        if (!state.templateKey || !validateText(state.text).ok) return state;
        next.step = "review";
        return next;
      case "back":
        next.step = state.step === "review" ? "details" : state.step === "details" ? "template" : state.step === "template" ? "category" : state.step;
        if (state.step === "details" && !state.category) next.step = "category";
        return next;
      case "step":
        return STEPS.includes(action.step) ? { ...state, step: action.step } : state;
      case "sending":
        return { ...state, phase: "sending" };
      case "failed":
        return { ...state, phase: "idle" };
      case "sent":
        return { ...state, phase: "sent", sentId: action.id || null };
      default:
        return state;
    }
  }

  // Typed text is the only thing a discard confirmation protects.
  const isDirty = (state) => state.phase !== "sent" && state.text.trim() !== "";

  // What the live preview card is drawn from: the same fields a published post carries.
  function previewPost({ templateKey, text = "", look = null, promptText = "", author = "You", created = "Just now" }) {
    const catalog = catalogue();
    const topic = catalog ? catalog.categoryOf(templateKey) : null;
    const legacy = catalog && catalog.legacyCategory[templateKey];
    const post = { id: "preview", author, type: templateKey, category: legacy || topic || "other", created, counts: [0, 0, 0], source: "student" };
    if (topic && topic !== post.category) post.topic = topic;
    const checked = validateText(text);
    if (checked.ok && checked.text) post.description = checked.text;
    if (promptText) post.prompt = promptText;
    if (look && look.v2) post.v2 = look.v2;
    else if (look && look.avatar && look.style) Object.assign(post, { avatar: look.avatar, style: look.style });
    return post;
  }

  const logic = Object.freeze({
    MAX_LENGTH, STEPS, STEP_TITLES, MODERATION, PRIVACY, REASON_COPY, reasonMessage, validateText, whenText, blockFor, describeFailure,
    initialState, reduce, isDirty, previewPost,
  });

  // =====================================================================================================================
  // Dialog
  // =====================================================================================================================
  function create(host) {
    const $ = (id) => document.getElementById(id);
    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const button = (label, className, onClick) => {
      const node = el("button", className, label);
      node.type = "button";
      if (onClick) node.addEventListener("click", onClick);
      return node;
    };

    let state = initialState();
    let built = false;
    let active = false;
    let epoch = 0;
    let opener = null;
    let look = null;
    let prompt = null;
    let status = null;
    let notice = null; // inline failure/limit notice at the review step: { title, text, retry }
    let blocked = null; // whole-dialog limit panel before the student types
    let confirming = false;
    let checking = false;
    let savedDraft = null; // kept in memory only when the session ends mid-write
    const refs = {};

    const backdrop = () => $("composer-backdrop");
    const dialog = () => backdrop().querySelector(".dialog");
    const isActive = () => active && !backdrop().hidden;

    function build() {
      if (built) return;
      built = true;
      const root_ = $("composer-v2");
      const head = el("div", "cv2-head");
      refs.title = el("h2", "cv2-title", "SHARE A WIN ✦");
      refs.title.id = "cv2-title";
      refs.title.tabIndex = -1;
      refs.close = button("×", "cv2-close", () => requestClose());
      refs.close.setAttribute("aria-label", "Close");
      head.append(refs.title, refs.close);
      refs.progress = el("p", "cv2-progress");
      refs.pips = el("div", "cv2-pips");
      refs.pips.setAttribute("aria-hidden", "true");
      for (let index = 0; index < STEPS.length; index += 1) refs.pips.append(el("span", "cv2-pip"));
      refs.main = el("div", "cv2-main");
      refs.main.id = "cv2-main";
      refs.live = el("p", "cv2-live");
      refs.live.id = "cv2-live";
      refs.live.setAttribute("role", "status");
      refs.live.setAttribute("aria-live", "polite");
      refs.foot = el("div", "cv2-foot");
      root_.append(head, refs.progress, refs.pips, refs.main, refs.live, refs.foot);
      backdrop().addEventListener("keydown", onKeydown);
    }

    function onKeydown(event) {
      if (!isActive() || event.key !== "Tab") return;
      const focusable = [...dialog().querySelectorAll("button, textarea, input, select, a[href], [tabindex='0']")]
        .filter((node) => !node.disabled && node.getClientRects().length > 0);
      if (!focusable.length) return;
      // Move focus ourselves: WebKit's default order skips buttons and would let focus escape.
      event.preventDefault();
      const index = focusable.indexOf(document.activeElement);
      const target = event.shiftKey
        ? focusable[index <= 0 ? focusable.length - 1 : index - 1]
        : focusable[index === -1 || index === focusable.length - 1 ? 0 : index + 1];
      target.focus();
    }

    // -------------------------------------------------------------------- rendering helpers
    const setLive = (message) => { refs.live.textContent = message; };

    function chrome(stepLabel) {
      const flow = STEPS.includes(state.step) && !blocked && !checking && state.phase !== "sent";
      refs.progress.hidden = !flow;
      refs.pips.hidden = !flow;
      if (flow) {
        const index = STEPS.indexOf(state.step);
        refs.progress.textContent = `STEP ${index + 1} OF ${STEPS.length} · ${(stepLabel || STEP_TITLES[state.step]).toUpperCase()}`;
        refs.pips.querySelectorAll(".cv2-pip").forEach((pip, i) => { pip.classList.toggle("is-done", i <= index); });
      }
    }

    function heading(text) {
      const h = el("h3", "cv2-step-title", text);
      h.tabIndex = -1;
      h.id = "cv2-step-title";
      return h;
    }

    function noticeBox() {
      if (!notice) return null;
      const box = el("div", "cv2-notice");
      box.setAttribute("role", "alert");
      box.append(el("strong", "", notice.title), el("span", "", notice.text));
      return box;
    }

    function moderationNote() {
      const p = el("p", "cv2-note", MODERATION);
      p.id = "cv2-moderation";
      return p;
    }

    // -------------------------------------------------------------------- steps
    function stepLoading() {
      refs.main.replaceChildren(el("p", "cv2-loading", "Checking what you can share today…"));
      refs.foot.replaceChildren(button("CANCEL", "outline-btn", () => requestClose()));
      setLive("Checking what you can share today…");
      chrome();
    }

    function stepBlocked() {
      refs.main.replaceChildren();
      const panel = el("div", "cv2-blocked");
      const icon = el("span", "cv2-blocked-icon", blocked.code === "daily_limit" || blocked.code === "weekly_cap" ? "⏳" : "✦");
      icon.setAttribute("aria-hidden", "true");
      const h = heading(blocked.title);
      panel.append(icon, h, el("p", "", blocked.text));
      if (blocked.retry) panel.append(button("TRY AGAIN", "button-solid", () => void begin()));
      refs.main.append(panel);
      const buttons = [button("CLOSE", "outline-btn", () => requestClose())];
      if (blocked.code !== "disabled" && !blocked.retry) {
        buttons.push(button("SEE MY WINS", "outline-btn", () => { close(); host.navigate({ page: "wins", view: "mine", source: "all" }); }));
      }
      refs.foot.replaceChildren(...buttons);
      chrome();
      setLive(`${blocked.title}. ${blocked.text}`);
    }

    function stepCategory() {
      const h = heading("What kind of win is it?");
      const grid = el("div", "cv2-cats");
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-labelledby", "cv2-step-title");
      for (const category of catalogue().categories) {
        const b = button("", "cv2-cat");
        b.dataset.tone = category.tone;
        b.dataset.category = category.key;
        const icon = el("span", "cv2-cat-icon", category.icon);
        icon.setAttribute("aria-hidden", "true");
        b.append(icon, el("b", "", category.label), el("small", "", category.hint));
        if (state.category === category.key) b.setAttribute("aria-pressed", "true");
        b.addEventListener("click", () => go({ type: "category", key: category.key }, "heading"));
        grid.append(b);
      }
      refs.main.replaceChildren(h);
      if (prompt) {
        const row = el("div", "cv2-prompt");
        const text = el("p", "cv2-prompt-text");
        text.append(el("b", "cv2-prompt-kicker", "THIS WEEK"), document.createTextNode(prompt.text));
        const go_ = button("ANSWER THIS WEEK'S PROMPT", "outline-btn cv2-prompt-go", () => {
          state = initialState({ prompt });
          render("heading");
        });
        row.append(text, go_);
        refs.main.append(row);
      }
      refs.main.append(grid, moderationNote());
      refs.foot.replaceChildren(button("CANCEL", "outline-btn", () => requestClose()));
      chrome();
    }

    function stepTemplate() {
      const category = catalogue().category(state.category);
      const h = heading(`${category.icon} ${category.label}: pick the one that fits`);
      const list = el("div", "cv2-tpls");
      list.setAttribute("role", "group");
      list.setAttribute("aria-labelledby", "cv2-step-title");
      for (const item of catalogue().guided(state.category)) {
        const b = button("", "cv2-tpl");
        b.dataset.tone = item.tone;
        b.dataset.template = item.key;
        const icon = el("span", "cv2-tpl-icon", item.icon);
        icon.setAttribute("aria-hidden", "true");
        const text = el("span", "cv2-tpl-text");
        text.append(el("b", "", item.label), el("small", "", item.title));
        b.append(icon, text);
        if (prompt && prompt.templateKey === item.key) b.append(el("span", "cv2-tpl-tag", "THIS WEEK"));
        if (state.templateKey === item.key) b.setAttribute("aria-pressed", "true");
        b.addEventListener("click", () => go({ type: "template", key: item.key }, "heading"));
        list.append(b);
      }
      const nb = noticeBox();
      refs.main.replaceChildren(h, ...(nb ? [nb] : []), list);
      refs.foot.replaceChildren(button("BACK", "outline-btn", () => go({ type: "back" }, "heading")));
      chrome();
    }

    function previewSection(textValue) {
      const section = el("section", "cv2-preview");
      section.setAttribute("aria-labelledby", "cv2-prev-h");
      const previewHeading = el("h4", "cv2-prev-h", "PREVIEW");
      previewHeading.id = "cv2-prev-h";
      section.append(previewHeading);
      refs.previewCard = el("div", "cv2-prev-card");
      section.append(refs.previewCard, el("p", "cv2-prev-note", "This is how it looks after a teacher approves it."));
      paintPreview(textValue);
      return section;
    }

    function paintPreview(textValue) {
      const post = previewPost({ templateKey: state.templateKey, text: textValue, look, promptText: state.promptText });
      const card = host.renderPreview(post);
      refs.previewCard.replaceChildren(...(card ? [card] : []));
    }

    function stepDetails() {
      const item = catalogue().templates[state.templateKey];
      const h = heading("Add a line (optional)");
      const summary = el("p", "cv2-picked");
      const icon = el("span", "", item.icon);
      icon.setAttribute("aria-hidden", "true");
      summary.append(icon, document.createTextNode(` ${item.label}`));
      const form = el("div", "cv2-form");
      if (state.promptKey) {
        const chip = el("div", "cv2-prompt-chip");
        chip.append(el("span", "", `Answering this week's prompt: ${state.promptText}`),
          button("NOT THIS ONE", "cv2-link", () => { state = reduce(state, { type: "detach_prompt" }); paintPreview(refs.text.value); chip.remove(); refs.text.focus(); }));
        form.append(chip);
      }
      const label = el("label", "cv2-label", "Tell people a little more (optional)");
      label.htmlFor = "cv2-text";
      refs.text = el("textarea", "cv2-text");
      refs.text.id = "cv2-text";
      refs.text.rows = 3;
      refs.text.autocomplete = "off";
      refs.text.spellcheck = true;
      refs.text.value = state.text;
      refs.text.setAttribute("aria-describedby", "cv2-hint cv2-count cv2-error");
      const meta = el("div", "cv2-meta");
      const hint = el("p", "cv2-hint", PRIVACY);
      hint.id = "cv2-hint";
      refs.count = el("span", "cv2-count");
      refs.count.id = "cv2-count";
      meta.append(hint, refs.count);
      refs.error = el("p", "cv2-error");
      refs.error.id = "cv2-error";
      refs.error.setAttribute("role", "status");
      refs.error.setAttribute("aria-live", "polite");
      form.append(label, refs.text, meta, refs.error);
      const side = previewSection(state.text);
      const layout = el("div", "cv2-details");
      layout.append(form, side);
      refs.main.replaceChildren(h, summary, layout, moderationNote());
      refs.next = button("CHECK IT ↗", "button-solid", () => go({ type: "review" }, "heading"));
      refs.foot.replaceChildren(button("BACK", "outline-btn", () => go({ type: "back" }, "heading")), refs.next);
      refs.text.addEventListener("input", onInput);
      onInput();
      chrome();
    }

    function onInput() {
      state = reduce(state, { type: "text", value: refs.text.value });
      const result = validateText(refs.text.value);
      refs.count.textContent = `${result.length} / ${MAX_LENGTH}`;
      refs.count.dataset.over = String(result.length > MAX_LENGTH);
      refs.error.textContent = result.ok ? "" : result.message;
      if (result.ok) refs.text.removeAttribute("aria-invalid"); else refs.text.setAttribute("aria-invalid", "true");
      refs.next.disabled = !result.ok;
      paintPreview(refs.text.value);
    }

    function stepReview() {
      const h = heading("Ready to send?");
      const card = el("div", "cv2-prev-card");
      refs.previewCard = card;
      paintPreview(state.text);
      const nb = noticeBox();
      refs.main.replaceChildren(h, ...(nb ? [nb] : []), card, moderationNote(), el("p", "cv2-hint", PRIVACY));
      const sending = state.phase === "sending";
      const stopped = notice && notice.final === true;
      refs.send = button(sending ? "SENDING…" : "SEND FOR REVIEW", "button-solid", () => void submit());
      refs.send.disabled = sending || stopped;
      const back = button("BACK", "outline-btn", () => go({ type: "back" }, "heading"));
      back.disabled = sending;
      refs.foot.replaceChildren(back, refs.send);
      chrome();
    }

    function stepSent() {
      refs.main.replaceChildren();
      const panel = el("div", "cv2-sent");
      const icon = el("span", "cv2-blocked-icon", "✦");
      icon.setAttribute("aria-hidden", "true");
      panel.append(icon, heading("Sent for review"),
        el("p", "", "Thank you. A teacher will read your win before it appears on Campus Wins."),
        el("p", "", "What happens next: you can follow it under Mine. If it is approved it joins the feed; if not, you will see a kind note about why."),
        moderationNote());
      refs.main.append(panel);
      refs.foot.replaceChildren(button("SEE MY WINS", "outline-btn", () => { close(); host.navigate({ page: "wins", view: "mine", source: "all" }); }),
        button("DONE", "button-solid", () => close()));
      chrome();
      setLive("Sent for review. A teacher will read your win before it appears.");
    }

    function confirmDiscard() {
      confirming = true;
      const box = el("div", "cv2-confirm");
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", "Discard your draft?");
      const keep = button("KEEP EDITING", "outline-btn", () => cancelConfirm());
      const question = el("p", "", "Discard what you wrote? It has not been sent.");
      question.id = "cv2-discard-q";
      keep.setAttribute("aria-describedby", "cv2-discard-q");
      box.append(question, keep, button("DISCARD", "button-solid", () => { savedDraft = null; close(); }));
      refs.foot.replaceChildren(box);
      keep.focus();
    }

    function cancelConfirm() {
      confirming = false;
      render("keep");
      (refs.text && refs.main.contains(refs.text) ? refs.text : refs.main.querySelector(".cv2-step-title") || refs.title).focus();
    }

    // -------------------------------------------------------------------- flow
    function render(focus = "keep") {
      if (!active) return;
      confirming = false;
      if (!blocked && state.phase !== "sent") setLive("");
      if (blocked) stepBlocked();
      else if (state.phase === "sent") stepSent();
      else if (state.step === "category") stepCategory();
      else if (state.step === "template") stepTemplate();
      else if (state.step === "details") stepDetails();
      else stepReview();
      if (focus === "heading") {
        const h = refs.main.querySelector(".cv2-step-title");
        (h || refs.title).focus({ preventScroll: false });
        refs.main.scrollTop = 0;
        dialog().scrollTop = 0;
      }
    }

    function go(action, focus) {
      state = reduce(state, action);
      notice = null;
      setLive("");
      render(focus);
    }

    async function begin(options = {}) {
      const mine = ++epoch;
      blocked = null;
      notice = null;
      checking = true;
      stepLoading();
      refs.title.focus();
      try {
        [status, look, prompt] = await Promise.all([
          host.api.student.getContributionStatus(),
          host.ownConsentedLook().catch(() => ({})),
          host.ensurePrompt().catch(() => null),
        ]);
      } catch (error) {
        if (mine !== epoch) return;
        checking = false;
        if (error && error.code === "unauthorized") { close({ restoreFocus: false }); host.sessionEnded("Your session has ended. Sign in again to share a win."); return; }
        blocked = { code: "retry", retry: true, title: "We couldn't check your limits", text: "Please check your connection and try again." };
        render("heading");
        return;
      }
      if (mine !== epoch) return;
      checking = false;
      const result = status;
      if (!result || result.enabled !== true) {
        close({ restoreFocus: true });
        host.announce("wins-status", "Sharing a win isn't open right now. Please try again later.", "unavailable");
        return;
      }
      const block = blockFor(result);
      if (block) { blocked = block; render("heading"); return; }
      if (savedDraft && !options.prompt) { state = savedDraft; savedDraft = null; notice = null; }
      else state = initialState({ prompt: options.prompt && catalogue().isStudentTemplate(options.prompt.templateKey) ? options.prompt : null });
      render("heading");
    }

    async function submit() {
      if (state.phase === "sending") return;
      const checked = validateText(state.text);
      if (!checked.ok) { state = reduce(state, { type: "step", step: "details" }); render("heading"); return; }
      const mine = epoch;
      state = reduce(state, { type: "sending" });
      notice = null;
      render("keep");
      refs.send.focus();
      setLive("Sending your win…");
      const input = { type: state.templateKey };
      if (checked.text) input.description = checked.text;
      if (state.promptKey) input.promptKey = state.promptKey;
      try {
        const result = await host.api.student.submitAchievement(input);
        if (mine !== epoch) return;
        state = reduce(state, { type: "sent", id: result && result.id });
        savedDraft = null;
        render("heading");
        host.afterSubmit({ id: result && result.id, type: input.type, description: input.description || "", promptKey: input.promptKey || null });
      } catch (error) {
        if (mine !== epoch) return;
        state = reduce(state, { type: "failed" });
        const failure = describeFailure(error);
        if (failure.kind === "close") { close(); host.announce("wins-status", failure.message, "unavailable"); return; }
        if (failure.kind === "login") { savedDraft = { ...state, step: "details" }; close({ restoreFocus: false }); host.sessionEnded(failure.message); return; }
        if (failure.kind === "text") { state = reduce(state, { type: "step", step: "details" }); render("heading"); refs.error.textContent = failure.message; refs.text.setAttribute("aria-invalid", "true"); return; }
        if (failure.kind === "template") { state = reduce(state, { type: "step", step: "template" }); notice = { title: "Pick another win", text: failure.message, final: false }; render("heading"); return; }
        notice = failure.kind === "blocked"
          ? { title: failure.title, text: `${failure.text} Your note is kept here.`, final: failure.code !== "password_change_required" }
          : { title: "Not sent yet", text: failure.message, final: false };
        render("keep");
        (notice.final ? refs.foot.querySelector("button") : refs.send).focus();
      }
    }

    // -------------------------------------------------------------------- open / close
    function open(options = {}) {
      build();
      active = true;
      opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const modal = dialog();
      modal.classList.add("composer-v2");
      modal.setAttribute("aria-labelledby", "cv2-title");
      for (const node of modal.children) if (node.id !== "composer-v2") node.hidden = true;
      $("composer-v2").hidden = false;
      backdrop().hidden = false;
      document.documentElement.dataset.composerOpen = "true";
      state = initialState();
      void begin(options);
    }

    function close({ restoreFocus = true } = {}) {
      if (!active) return;
      active = false;
      epoch += 1;
      confirming = false;
      backdrop().hidden = true;
      delete document.documentElement.dataset.composerOpen;
      const target = opener && opener.isConnected ? opener : $("open-composer");
      opener = null;
      if (restoreFocus && target && target.getClientRects().length) target.focus();
    }

    // Escape, the backdrop and the close button all come here: typed text asks first; sending never closes.
    function requestClose() {
      if (!isActive()) return false;
      if (state.phase === "sending") return true;
      if (confirming) { cancelConfirm(); return true; }
      if (!blocked && isDirty(state)) { confirmDiscard(); return true; }
      savedDraft = null;
      close();
      return true;
    }

    return Object.freeze({ open, close, requestClose, isActive, forceClose: () => close({ restoreFocus: false }) });
  }

  return Object.freeze({ ...logic, logic, create });
});
