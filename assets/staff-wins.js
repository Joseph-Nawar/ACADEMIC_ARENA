/* Staff Desk for Campus Wins Release 2: the moderation queue, staff recognition, weekly prompts (with teaching terms and
   submission limits for administrators) and the Release 2 engagement cells. Authorization is enforced by the server; this file
   only decides what to show. Every student- or staff-provided string is written with textContent, never innerHTML.
   The first half is pure logic (unit-tested in Node); the second half is the DOM controller used by assets/staff.js. */
(function attachStaffWins(root, factory) {
  const api = factory(root);
  root.AcademicArenaStaffWins = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createModule(root) {
  "use strict";

  // ------------------------------------------------------------------------------------------------ pure logic
  const REJECT_REASONS = Object.freeze([
    ["not_a_fit", "Not a fit for Campus Wins"],
    ["unclear", "Unclear"],
    ["duplicate", "Duplicate"],
    ["other", "Other"],
    ["private_info", "Contains private information"],
    ["link_or_contact", "Contains a link or contact detail"],
    ["inappropriate", "Inappropriate"],
  ]);
  const REASON_LABELS = Object.freeze({ ...Object.fromEntries(REJECT_REASONS), description_removed: "Description removed" });
  const SOURCE_FILTERS = Object.freeze([["all", "All sources"], ["student", "Student"], ["system", "Automatic celebration"], ["staff", "Staff recognition"]]);
  const SOURCE_LABELS = Object.freeze({ student: "Student", system: "Celebration", staff: "Staff recognition" });
  const SYSTEM_TITLES = Object.freeze({ rank_champion: "Champion", rank_podium: "Podium finish", rank_elite: "Top ten" });
  const STATUS_LABELS = Object.freeze({ pending: "Waiting", approved: "Published", hidden: "Hidden", rejected: "Rejected", removed: "Removed" });
  // Decisions allowed per queue (the server is the authority). Celebrations are automatic: only hide or remove.
  const DECISIONS = Object.freeze({
    pending: [["APPROVE", "approved"], ["REJECT", "rejected"]],
    approved: [["HIDE", "hidden"], ["REMOVE", "removed"]],
    hidden: [["RESTORE", "approved"], ["REMOVE", "removed"]],
    rejected: [],
    removed: [],
  });
  const RECOGNITION_STATUS = Object.freeze({ invited: "Invited", published: "Published", withdrawn: "Withdrawn", closed: "Closed" });
  const NOTE_MAX = 140;
  const CONSENT_COPY = "The student is invited privately. It appears on Campus Wins only if they accept. No points, XP or rank are given.";
  const DAYS = Object.freeze(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  const MONTHS = Object.freeze(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);

  const catalogOf = () => root.AcademicArenaWinCatalog || null;

  function allowedDecisions(queue, source) {
    const list = DECISIONS[queue] || [];
    return source === "system" ? list.filter(([, decision]) => decision === "hidden" || decision === "removed") : list;
  }

  function sourceKey(post) {
    return post?.source === "system" ? "system" : post?.source === "staff" ? "staff" : "student";
  }

  function categoryKeyOf(post, catalog = catalogOf()) {
    const source = sourceKey(post);
    if (source === "system") return "celebration";
    if (source === "staff") return "recognition";
    return catalog?.categoryOf(post?.type) || post?.topic || post?.category || "other";
  }

  function categoryLabel(key, catalog = catalogOf()) {
    if (key === "celebration") return "Celebration";
    if (key === "recognition") return "Recognition";
    const found = catalog?.category(key);
    if (found) return found.label;
    return typeof key === "string" && key ? key.charAt(0).toUpperCase() + key.slice(1) : "Other";
  }

  // The data the card preview and the row need; nothing here is ever written with innerHTML.
  function previewModel(post, catalog = catalogOf()) {
    const source = sourceKey(post);
    const template = catalog?.templates?.[post?.type] || null;
    const categoryKey = categoryKeyOf(post, catalog);
    const system = source === "system";
    return {
      id: post.id,
      source,
      sourceLabel: SOURCE_LABELS[source],
      author: post.author,
      type: post.type,
      title: template?.title || (system ? (SYSTEM_TITLES[post.type] || "Celebration").toUpperCase() + "!" : "WIN!"),
      icon: template?.icon || "✦",
      tone: template?.tone || "paper",
      templateLabel: system ? (SYSTEM_TITLES[post.type] || "Celebration") : template?.label || post.type,
      rowTitle: system ? `${SYSTEM_TITLES[post.type] || "Celebration"}${post.period ? " · " + post.period : ""}` : template?.label || post.type,
      categoryKey,
      categoryLabel: categoryLabel(categoryKey, catalog),
      description: !system && typeof post.description === "string" ? post.description : "",
      prompt: typeof post.prompt === "string" ? post.prompt : "",
      period: post.period || "",
      createdAt: post.createdAt || null,
      created: post.created || "",
      status: post.status || "pending",
      reason: post.reason || "",
    };
  }

  // Oldest first; entries without a timestamp keep their server order after the dated ones.
  function sortOldestFirst(models) {
    const time = (model) => (model.createdAt ? Date.parse(model.createdAt) : NaN);
    return models.map((model, index) => ({ model, index, at: time(model) }))
      .sort((a, b) => {
        const aOk = Number.isFinite(a.at);
        const bOk = Number.isFinite(b.at);
        if (aOk && bOk) return a.at - b.at || a.index - b.index;
        if (aOk !== bOk) return aOk ? -1 : 1;
        return a.index - b.index;
      })
      .map((entry) => entry.model);
  }

  function filterQueue(models, { source = "all", category = "all" } = {}) {
    return models.filter((model) => (source === "all" || model.source === source) && (category === "all" || model.categoryKey === category));
  }

  // Category chips: only categories that exist in the loaded list (plus the active one), in catalogue order.
  function categoryCounts(models, catalog = catalogOf()) {
    const counts = new Map();
    for (const model of models) counts.set(model.categoryKey, (counts.get(model.categoryKey) || 0) + 1);
    const order = [...(catalog?.categoryKeys || []), "recognition", "celebration"];
    return [...counts.entries()].sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    }).map(([key, count]) => ({ key, count, label: categoryLabel(key, catalog) }));
  }

  function formatWait(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "–";
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return "under a minute";
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 48) return `${hours} h`;
    return `${Math.floor(hours / 24)} d`;
  }

  function formatHours(hours) {
    if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) return "–";
    if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
    if (hours < 48) return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`;
    return `${Math.round(hours / 24)} d`;
  }

  function formatAge(iso, nowMs) {
    const at = Date.parse(iso);
    if (!Number.isFinite(at)) return "";
    const wait = formatWait(nowMs - at);
    return wait === "under a minute" ? "just now" : wait === "–" ? "" : `${wait} ago`;
  }

  // The four tiles of the queue summary strip, honest about unknown and empty states.
  function summaryModel(summary, nowMs = Date.now()) {
    if (!summary) {
      return ["Waiting", "Oldest wait", "Median turnaround", "Decided in 7 days"].map((label) => ({ label, value: "Unavailable", state: "unknown" }));
    }
    const oldest = summary.pending === 0 ? "None waiting"
      : summary.oldestPendingAt ? formatWait(nowMs - Date.parse(summary.oldestPendingAt)) : "Unknown";
    return [
      { label: "Waiting", value: String(summary.pending), state: summary.pending === 0 ? "empty" : "ok" },
      { label: "Oldest wait", value: oldest, state: summary.pending === 0 || oldest === "Unknown" ? "empty" : "ok" },
      { label: "Median turnaround", value: summary.medianTurnaroundHours === null || summary.medianTurnaroundHours === undefined ? "Not enough data yet" : formatHours(summary.medianTurnaroundHours),
        state: summary.medianTurnaroundHours === null || summary.medianTurnaroundHours === undefined ? "empty" : "ok" },
      { label: "Decided in 7 days", value: String(summary.decided7d), state: "ok" },
    ];
  }

  function validateReason(code) {
    return REJECT_REASONS.some(([key]) => key === code)
      ? { ok: true, reason: code }
      : { ok: false, message: "Choose a reason before rejecting. It is private feedback to the student." };
  }

  const isTypingTarget = (target) => Boolean(target) && (["INPUT", "SELECT", "TEXTAREA"].includes(String(target.tagName || "").toUpperCase()) || target.isContentEditable === true);

  // What a key press means in the queue. Never while typing, never with a modifier held.
  // state: { decidable: this queue accepts approve/reject, pickerOpen: the reject picker of this row is open }
  function shortcutAction(event, state = {}) {
    if (!event || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing) return null;
    if (event.key === "Escape") return state.pickerOpen ? "cancel" : null;
    if (isTypingTarget(event.target)) return null;
    switch (event.key) {
      case "j": case "J": case "ArrowDown": return "next";
      case "k": case "K": case "ArrowUp": return "prev";
      case "a": case "A": return state.decidable && !state.pickerOpen ? "approve" : null;
      case "r": case "R": return state.decidable && !state.pickerOpen ? "reject" : null;
      default: return null;
    }
  }

  // Row movement without wrap-around; -1 means nothing is focused yet.
  function moveIndex(current, count, direction) {
    if (count <= 0) return -1;
    if (current < 0) return direction > 0 ? 0 : count - 1;
    return Math.min(count - 1, Math.max(0, current + direction));
  }

  // Listbox movement (wraps), for the student search.
  function nextOptionIndex(current, count, key) {
    if (count <= 0) return -1;
    if (key === "Home") return 0;
    if (key === "End") return count - 1;
    if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
    if (key === "ArrowUp") return current <= 0 ? count - 1 : current - 1;
    return current;
  }

  function decisionDone(decision, queue, options = {}) {
    if (decision === "approved") return queue === "hidden" ? "Restored." : options.clearDescription ? "Approved without the description." : "Approved.";
    if (decision === "rejected") return "Rejected. The student sees the reason as private feedback.";
    if (decision === "hidden") return "Hidden.";
    return "Removed.";
  }

  const isAlreadyDecided = (error) => error?.code === "invalid_transition" || error?.code === "not_found";

  // ---- staff recognition
  const NOTE_MESSAGES = Object.freeze({
    too_long: `Keep the note to ${NOTE_MAX} characters or fewer.`,
    characters: "Remove special or hidden characters. Plain letters and numbers only.",
    markup: "Remove symbols such as < > or brackets. Plain words only.",
    formula: "The note cannot start with =, +, - or @.",
    private: "Do not include email addresses or long numbers.",
    link: "Do not include links or web addresses.",
  });

  function noteProblem(value, textRule = root.AcademicArenaWinText) {
    const raw = typeof value === "string" ? value : "";
    if (!textRule) return { ok: false, message: "The note check is unavailable. Reload the page." };
    const checked = textRule.checkText(raw);
    if (checked.ok) return { ok: true, text: checked.text };
    return { ok: false, reason: checked.reason, message: NOTE_MESSAGES[checked.reason] || "The note is not allowed. Use plain words." };
  }

  const noteLength = (value) => Array.from(String(value || "").trim()).length;

  function recognitionError(error) {
    const code = error?.code;
    if (code === "duplicate_recognition") return "This recognition was sent to this student recently, so it can't be sent again yet.";
    if (code === "too_many_open") return "This student has had several recognitions recently. Please try again later.";
    if (code === "not_found") return "That student could not be found. Search again.";
    if (code === "invalid_description") return NOTE_MESSAGES[error?.details?.[0]?.message] || "The note is not allowed. Check it and try again.";
    if (code === "unauthorized") return "Your session ended. Sign in again.";
    if (code === "forbidden") return "Your account is not allowed to send recognitions, or staff verification is required.";
    if (code === "rate_limited") return "Too many requests. Wait a moment and try again. The same invitation will not be sent twice.";
    return "The invitation could not be sent. Nothing is duplicated if you try again.";
  }

  // One request key per confirmation. A retry of the same confirmation reuses it; changed content or a finished send gets a new one.
  function createRequestKeys(makeId) {
    let current = null;
    return {
      keyFor(signature) {
        if (!current || current.signature !== signature) current = { signature, key: makeId() };
        return current.key;
      },
      done() { current = null; },
      peek() { return current ? current.key : null; },
    };
  }

  const recognitionSignature = (studentId, type, context) => `${studentId}|${type}|${context || ""}`;

  function recognitionPreviewLine(studentName, templateKey, catalog = catalogOf()) {
    const template = catalog?.isStaffTemplate(templateKey) ? catalog.templates[templateKey] : null;
    if (!studentName || !template) return "";
    return `Arena staff → ${studentName}: ${template.title}`;
  }

  function recognitionRowModel(item, catalog = catalogOf()) {
    const template = catalog?.templates?.[item.type];
    return {
      id: item.id,
      recipient: item.recipient || "Student",
      icon: template?.icon || "✦",
      templateLabel: template?.label || item.type,
      status: item.status,
      statusLabel: RECOGNITION_STATUS[item.status] || "Closed",
      canWithdraw: item.status === "invited" || item.status === "published",
      context: item.context || "",
      createdAt: item.createdAt,
      mine: item.mine === true,
    };
  }

  // ---- weeks, terms and limits
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/;
  function parseYmd(value) {
    const match = ymd.exec(String(value));
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3]) ? date : null;
  }
  const isMonday = (value) => parseYmd(value)?.getUTCDay() === 1;
  function formatDate(value) {
    const date = parseYmd(value);
    return date ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}` : "";
  }
  function formatWeek(value) {
    const date = parseYmd(value);
    return date ? `${DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}` : "";
  }
  const addDays = (value, days) => {
    const date = parseYmd(value);
    if (!date) return "";
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const localYmd = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  // The next `count` weeks (current week included), oldest first. Entries that are not a Monday are dropped.
  function upcomingWeeks(schedule, todayYmd, count = 12) {
    const list = Array.isArray(schedule) ? schedule : [];
    return list.filter((entry) => isMonday(entry?.week) && addDays(entry.week, 6) >= todayYmd)
      .sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0))
      .slice(0, count);
  }

  const ORIGIN_LABELS = Object.freeze({ scheduled: "Scheduled", rotation: "Automatic rotation", none: "None" });
  const originLabel = (origin) => ORIGIN_LABELS[origin] || ORIGIN_LABELS.none;

  function validateTerm({ label, start, end } = {}) {
    const name = typeof label === "string" ? label.trim() : "";
    if (!name) return { ok: false, message: "Give the term a name." };
    if (!parseYmd(start)) return { ok: false, message: "Choose a start date." };
    if (!parseYmd(end)) return { ok: false, message: "Choose an end date." };
    if (end < start) return { ok: false, message: "The end date must be on or after the start date." };
    return { ok: true, value: { label: name.slice(0, 60), start, end } };
  }

  function validateLimits(dailyRaw, weeklyRaw) {
    const whole = (value) => (/^\d{1,3}$/.test(String(value).trim()) ? Number(String(value).trim()) : NaN);
    const daily = whole(dailyRaw);
    const weekly = whole(weeklyRaw);
    if (!Number.isInteger(daily) || daily < 1 || daily > 10) return { ok: false, field: "daily", message: "Daily limit must be a whole number from 1 to 10." };
    if (!Number.isInteger(weekly) || weekly < daily || weekly > 30) return { ok: false, field: "weekly", message: `Weekly limit must be a whole number from ${daily} (the daily limit) to 30.` };
    return { ok: true, value: { daily, weekly } };
  }

  // ---- engagement (Release 2 measures)
  function topCategories(categories, catalog = catalogOf(), count = 3) {
    const entries = Object.entries(categories || {});
    const rank = (value) => (typeof value === "number" ? value : -1);
    return entries.sort((a, b) => rank(b[1]) - rank(a[1]) || (a[0] < b[0] ? -1 : 1)).slice(0, count)
      .map(([key, value]) => `${categoryLabel(key, catalog)} ${value}`);
  }

  function release2Cells(week, catalog = catalogOf()) {
    const r = week.release2 || {};
    const percent = (value) => (value === null || value === undefined ? "–" : `${value}%`);
    const top = topCategories(r.categories, catalog);
    return [week.week, r.repeatAuthors8w ?? "<5", r.promptViewers ?? "<5", r.promptAuthors ?? "<5", r.promptConverted ?? "<5", percent(r.promptConversionPct),
      r.recognitionsIssued ?? "<5", r.recognitionsAccepted ?? "<5", percent(r.reactionCoveragePct), top.length ? top.join(", ") : "–"].map(String);
  }

  const pure = {
    REJECT_REASONS, REASON_LABELS, SOURCE_FILTERS, SOURCE_LABELS, STATUS_LABELS, RECOGNITION_STATUS, NOTE_MAX, CONSENT_COPY, NOTE_MESSAGES,
    allowedDecisions, sourceKey, categoryKeyOf, categoryLabel, previewModel, sortOldestFirst, filterQueue, categoryCounts,
    formatWait, formatHours, formatAge, summaryModel, validateReason, isTypingTarget, shortcutAction, moveIndex, nextOptionIndex,
    decisionDone, isAlreadyDecided, noteProblem, noteLength, recognitionError, createRequestKeys, recognitionSignature,
    recognitionPreviewLine, recognitionRowModel, parseYmd, isMonday, formatDate, formatWeek, addDays, localYmd, upcomingWeeks, originLabel,
    validateTerm, validateLimits, topCategories, release2Cells,
  };

  // ------------------------------------------------------------------------------------------------ DOM controller
  if (typeof document === "undefined") return Object.freeze(pure);

  const $ = (id) => document.getElementById(id);
  const ctx = { api: null, status: () => {}, canModerate: false, isAdmin: false, bound: false, features: null };
  const stamp = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "");

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function btn(label, className, onClick, attrs = {}) {
    const node = h("button", className, label);
    node.type = "button";
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (onClick) node.addEventListener("click", onClick);
    return node;
  }
  function skeletonRows(count) {
    return Array.from({ length: count }, () => {
      const item = h("li", "sw-skeleton");
      item.setAttribute("aria-hidden", "true");
      item.append(h("span", "sw-skeleton-line sw-wide"), h("span", "sw-skeleton-line"), h("span", "sw-skeleton-line sw-short"));
      return item;
    });
  }
  function messageRow(title, detail, retry) {
    const item = h("li", "sw-empty");
    item.tabIndex = -1;
    item.append(h("strong", "", title));
    if (detail) item.append(h("span", "", detail));
    if (retry) item.append(btn("TRY AGAIN", "outline-btn", retry));
    return item;
  }
  function failureText(error, fallback) {
    const messages = {
      unauthorized: "Your session ended. Sign in again.",
      forbidden: "Your account is not allowed to do this, or staff verification is required.",
      invalid_transition: "That change is not allowed for this item's current state.",
      not_found: "That item no longer exists.",
    };
    return messages[error?.code] || fallback;
  }

  // ============================================================ 1. moderation queue
  const mod = { queue: "pending", source: "all", category: "all", posts: [], seq: 0, inflight: new Set(), summarySeq: 0, loaded: false };

  function visiblePosts() {
    return sortOldestFirst(filterQueue(mod.posts, { source: mod.source, category: mod.category }));
  }
  const rowsIn = () => [...$("moderation-list").querySelectorAll(":scope > .sw-row")];
  const rowFor = (id) => rowsIn().find((row) => row.dataset.id === id) || null;

  function setRoving(active) {
    for (const row of rowsIn()) row.tabIndex = row === active ? 0 : -1;
  }
  function focusRow(row) {
    if (!row) return;
    setRoving(row);
    row.focus();
    row.scrollIntoView({ block: "nearest" });
  }

  async function refreshSummary() {
    const seq = ++mod.summarySeq;
    let summary = null;
    try { summary = await ctx.api.staff.moderationSummary(); } catch { summary = null; }
    if (seq !== mod.summarySeq) return;
    const list = $("mod-summary");
    list.replaceChildren();
    for (const tile of summaryModel(summary)) {
      const item = h("li", "sw-tile");
      item.dataset.state = tile.state;
      item.append(h("span", "sw-tile-label", tile.label), h("strong", "sw-tile-value", tile.value));
      list.append(item);
    }
  }

  function renderFilters() {
    const sources = $("mod-source");
    sources.replaceChildren();
    for (const [key, label] of SOURCE_FILTERS) {
      sources.append(btn(label, `sw-chip${mod.source === key ? " current" : ""}`, () => { mod.source = key; applyFilters(); }, { "aria-pressed": String(mod.source === key) }));
    }
    const cats = $("mod-category");
    cats.replaceChildren();
    const counts = categoryCounts(filterQueue(mod.posts, { source: mod.source }));
    const present = counts.some((entry) => entry.key === mod.category);
    if (!present && mod.category !== "all") mod.category = "all";
    const all = btn(`All categories`, `sw-chip${mod.category === "all" ? " current" : ""}`, () => { mod.category = "all"; applyFilters(); }, { "aria-pressed": String(mod.category === "all") });
    cats.append(all);
    for (const entry of counts) {
      cats.append(btn(`${entry.label} (${entry.count})`, `sw-chip${mod.category === entry.key ? " current" : ""}`, () => { mod.category = entry.key; applyFilters(); }, { "aria-pressed": String(mod.category === entry.key) }));
    }
    $("mod-filters").hidden = mod.posts.length === 0;
  }

  function applyFilters() {
    renderFilters();
    renderList();
  }

  function renderCard(model) {
    const card = h("article", "win-post is-compact sw-card");
    card.dataset.source = model.source;
    card.setAttribute("aria-label", `Card preview: ${model.author}, ${model.title}`);
    const header = h("header");
    const details = h("div", "win-details");
    details.append(h("p", "win-author", model.author), h("span", "win-sub", model.created ? `${model.created} · ${model.categoryLabel}` : model.categoryLabel));
    header.append(details);
    const tile = h("div", "win-sticker");
    tile.dataset.theme = model.tone;
    const title = h("div", "sticker-text", model.title);
    const icon = h("span", "sticker-icon", model.icon);
    icon.setAttribute("aria-hidden", "true");
    tile.append(title, icon);
    card.append(header, tile);
    if (model.description) card.append(h("p", "win-message sw-card-text", model.description));
    return card;
  }

  function renderRow(model) {
    const row = h("li", "sw-row");
    row.dataset.id = model.id;
    row.dataset.source = model.source;
    row.tabIndex = -1;
    row.setAttribute("aria-label", `${model.author}: ${model.rowTitle}`);

    const chip = h("span", "source-chip", model.sourceLabel);
    chip.dataset.source = model.source;
    const head = h("div", "sw-row-head");
    head.append(chip, h("strong", "sw-author", model.author), h("span", "sw-title", model.rowTitle));
    if (mod.queue !== "pending") {
      const state = h("span", "staff-state", STATUS_LABELS[model.status] || model.status);
      state.dataset.state = model.status;
      head.append(state);
    }

    const facts = h("dl", "sw-facts");
    const fact = (label, value, className = "") => {
      if (!value) return;
      const group = h("div", className);
      group.append(h("dt", "", label), h("dd", "", value));
      facts.append(group);
    };
    if (model.createdAt) {
      const when = h("div");
      const time = h("time", "", `${formatAge(model.createdAt, Date.now())} · ${stamp(model.createdAt)}`);
      time.dateTime = model.createdAt;
      when.append(h("dt", "", "Submitted"), (() => { const dd = h("dd"); dd.append(time); return dd; })());
      facts.append(when);
    } else fact("Submitted", model.created);
    fact("Template", model.templateLabel);
    fact("Category", model.categoryLabel);
    fact("Prompt answered", model.prompt);
    if (model.reason) fact("Reason given", REASON_LABELS[model.reason] || model.reason);

    const body = h("div", "sw-row-body");
    const text = h("div", "sw-desc-block");
    if (model.source !== "system") {
      text.append(h("p", "sw-desc-label", "Description"));
      text.append(model.description ? h("p", "sw-desc", model.description) : h("p", "sw-desc sw-desc-none", "No description."));
    }
    body.append(facts, text);

    const preview = h("div", "sw-card-wrap");
    preview.append(renderCard(model));
    const grid = h("div", "sw-row-grid");
    grid.append(preview, body);

    const message = h("p", "sw-row-msg");
    message.setAttribute("role", "status");
    const actions = h("div", "staff-actions sw-actions");
    const allowed = allowedDecisions(mod.queue, model.source);
    const approving = mod.queue === "pending" && allowed.some(([, decision]) => decision === "approved");
    // Pending order: Approve, Approve without description (only with a description), Reject.
    if (approving) {
      actions.append(btn("APPROVE", "button-solid sw-approve", () => void decide(model, "approved"), { "aria-keyshortcuts": "A" }));
      if (model.description) actions.append(btn("APPROVE WITHOUT DESCRIPTION", "outline-btn sw-approve-bare", () => void decide(model, "approved", { clearDescription: true })));
      actions.append(btn("REJECT", "outline-btn sw-reject", () => openPicker(row, model), { "aria-keyshortcuts": "R", "aria-expanded": "false" }));
    } else {
      for (const [label, decision] of allowed) actions.append(btn(label, "outline-btn", () => void decide(model, decision)));
    }

    row.append(head, grid, actions, message);
    return row;
  }

  function renderList() {
    const list = $("moderation-list");
    list.replaceChildren();
    list.removeAttribute("aria-busy");
    const visible = visiblePosts();
    if (!mod.posts.length) {
      list.append(messageRow(mod.queue === "pending" ? "Nothing waiting" : "Nothing here.", mod.queue === "pending" ? "New student wins appear here for review, oldest first." : "Items with this status will appear here."));
    } else if (!visible.length) {
      list.append(messageRow("No items match these filters.", "", null));
      const clear = btn("CLEAR FILTERS", "outline-btn", () => { mod.source = "all"; mod.category = "all"; applyFilters(); });
      list.lastElementChild.append(clear);
    } else {
      for (const model of visible) list.append(renderRow(model));
      setRoving(rowsIn()[0]);
    }
    $("mod-count").textContent = mod.posts.length ? `Showing ${visible.length} of ${mod.posts.length}` : "";
    const hint = $("mod-hint");
    hint.hidden = visible.length === 0;
    hint.textContent = mod.queue === "pending"
      ? "Keyboard: J / K or the up and down arrows move between items, A approves, R opens the reject reasons. Every shortcut has a button."
      : "Keyboard: J / K or the up and down arrows move between items.";
  }

  async function loadQueue() {
    const seq = ++mod.seq;
    const list = $("moderation-list");
    list.replaceChildren(...skeletonRows(3));
    list.setAttribute("aria-busy", "true");
    void refreshSummary();
    try {
      const result = mod.queue === "pending" ? await ctx.api.staff.listPendingCampusWins() : await ctx.api.staff.listCampusWinHistory(mod.queue);
      if (seq !== mod.seq) return;
      mod.posts = result.posts.map((post) => previewModel(post));
      mod.loaded = true;
      renderFilters();
      renderList();
    } catch (error) {
      if (seq !== mod.seq) return;
      mod.posts = [];
      renderFilters();
      list.removeAttribute("aria-busy");
      list.replaceChildren(messageRow("The queue could not be loaded.", failureText(error, "Check your connection and try again."), () => void loadQueue()));
      ctx.status("The moderation queue is unavailable.", "unavailable");
    }
  }

  function setQueue(next) {
    mod.queue = next;
    mod.source = "all";
    mod.category = "all";
    document.querySelectorAll("[data-queue]").forEach((element) => {
      const active = element.dataset.queue === next;
      element.classList.toggle("current", active);
      element.setAttribute("aria-pressed", String(active));
    });
    void loadQueue();
  }

  function setRowBusy(row, busy, message = "") {
    if (!row) return;
    row.classList.toggle("is-busy", busy);
    if (busy) row.setAttribute("aria-busy", "true"); else row.removeAttribute("aria-busy");
    row.querySelectorAll("button, input").forEach((control) => { control.disabled = busy; });
    row.querySelector(".sw-row-msg").textContent = message;
    row.querySelector(".sw-row-msg").dataset.state = busy ? "loading" : "";
  }

  function removeFromQueue(id) {
    const rows = rowsIn();
    const index = rows.findIndex((row) => row.dataset.id === id);
    const neighbour = rows[index + 1] || rows[index - 1] || null;
    mod.posts = mod.posts.filter((model) => model.id !== id);
    rows[index]?.remove();
    renderFilters();
    if (!rowsIn().length) {
      renderList();
      $("moderation-list").querySelector(".sw-empty")?.focus();
    } else {
      $("mod-count").textContent = `Showing ${rowsIn().length} of ${mod.posts.length}`;
      focusRow(neighbour);
    }
    void refreshSummary();
  }

  async function decide(model, decision, options = {}) {
    if (mod.inflight.has(model.id)) return;
    if (decision === "removed" && !window.confirm("Remove this post permanently from Campus Wins?")) return;
    const row = rowFor(model.id);
    mod.inflight.add(model.id);
    setRowBusy(row, true, "Saving…");
    try {
      await ctx.api.staff.moderateCampusWin(model.id, decision, options);
      mod.inflight.delete(model.id);
      removeFromQueue(model.id);
      ctx.status(decisionDone(decision, mod.queue, options), "ready");
    } catch (error) {
      mod.inflight.delete(model.id);
      if (isAlreadyDecided(error)) {
        removeFromQueue(model.id);
        ctx.status("Already decided by someone else. The queue has been updated.", "info");
        return;
      }
      setRowBusy(row, false, `${failureText(error, "Not saved. Check your connection and try again.")} Nothing was changed.`);
      row?.querySelector(".sw-row-msg")?.setAttribute("data-state", "unavailable");
      ctx.status("Moderation failed.", "unavailable");
    }
  }

  function closePickers(except = null) {
    for (const picker of document.querySelectorAll("#moderation-list .sw-picker")) {
      if (picker === except) continue;
      const row = picker.closest(".sw-row");
      picker.remove();
      row?.querySelector(".sw-reject")?.setAttribute("aria-expanded", "false");
    }
  }

  function openPicker(row, model) {
    if (!row || mod.inflight.has(model.id)) return;
    const existing = row.querySelector(".sw-picker");
    if (existing) { existing.querySelector("input")?.focus(); return; }
    closePickers();
    const picker = h("fieldset", "sw-picker");
    picker.append(h("legend", "", "Reason for rejecting (required)"));
    picker.append(h("p", "sw-picker-note", "The student sees this reason as private feedback. It is never shown publicly."));
    const group = h("div", "sw-reasons");
    for (const [code, label] of REJECT_REASONS) {
      const id = `reason-${model.id}-${code}`;
      const wrap = h("label", "sw-reason");
      wrap.htmlFor = id;
      const input = h("input");
      input.type = "radio";
      input.name = `reason-${model.id}`;
      input.id = id;
      input.value = code;
      wrap.append(input, h("span", "", label));
      group.append(wrap);
    }
    const error = h("p", "sw-error");
    error.setAttribute("role", "alert");
    const confirm = btn("CONFIRM REJECT", "button-solid", () => {
      const chosen = picker.querySelector("input:checked")?.value;
      const check = validateReason(chosen);
      if (!check.ok) { error.textContent = check.message; picker.querySelector("input")?.focus(); return; }
      error.textContent = "";
      void decide(model, "rejected", { reason: check.reason });
    });
    const cancel = btn("CANCEL", "outline-btn", () => closePicker(row));
    const foot = h("div", "staff-actions");
    foot.append(confirm, cancel);
    picker.append(group, error, foot);
    row.querySelector(".sw-actions").after(picker);
    row.querySelector(".sw-reject")?.setAttribute("aria-expanded", "true");
    picker.querySelector("input").focus();
  }

  function closePicker(row) {
    row.querySelector(".sw-picker")?.remove();
    const reject = row.querySelector(".sw-reject");
    reject?.setAttribute("aria-expanded", "false");
    reject?.focus();
  }

  function onQueueKeydown(event) {
    const row = event.target.closest?.(".sw-row");
    if (!row || row.classList.contains("is-busy")) return;
    const action = shortcutAction(event, { decidable: mod.queue === "pending", pickerOpen: Boolean(row.querySelector(".sw-picker")) });
    if (!action) return;
    event.preventDefault();
    const rows = rowsIn();
    const index = rows.indexOf(row);
    if (action === "next") focusRow(rows[moveIndex(index, rows.length, 1)]);
    else if (action === "prev") focusRow(rows[moveIndex(index, rows.length, -1)]);
    else if (action === "cancel") closePicker(row);
    else {
      const model = mod.posts.find((entry) => entry.id === row.dataset.id);
      if (!model) return;
      if (action === "approve") void decide(model, "approved");
      else openPicker(row, model);
    }
  }

  // ============================================================ 2. staff recognition
  const rec = { student: null, results: [], active: -1, seq: 0, timer: 0, confirming: false, sending: false, historySeq: 0, withdrawing: new Set() };
  const recKeys = createRequestKeys(() => root.crypto.randomUUID());

  const selectedType = () => document.querySelector('input[name="recog-type"]:checked')?.value || "";

  function buildTemplateRadios() {
    const grid = $("recog-template-grid");
    if (grid.childElementCount) return;
    const catalog = catalogOf();
    for (const key of catalog.staffKeys) {
      const template = catalog.templates[key];
      const label = h("label", "sw-template");
      const input = h("input");
      input.type = "radio";
      input.name = "recog-type";
      input.value = key;
      const icon = h("span", "sw-template-icon", template.icon);
      icon.setAttribute("aria-hidden", "true");
      label.append(input, icon, h("span", "sw-template-label", template.label));
      grid.append(label);
    }
  }

  function setSearchStatus(message) { $("recog-search-help").textContent = message; }

  function renderResults() {
    const list = $("recog-results");
    const input = $("recog-search");
    list.replaceChildren();
    rec.results.forEach((student, index) => {
      const option = h("li", "sw-option", student.name);
      option.id = `recog-opt-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === rec.active));
      option.addEventListener("click", () => chooseStudent(student));
      list.append(option);
    });
    const open = rec.results.length > 0;
    list.hidden = !open;
    input.setAttribute("aria-expanded", String(open));
    if (open && rec.active >= 0) input.setAttribute("aria-activedescendant", `recog-opt-${rec.active}`); else input.removeAttribute("aria-activedescendant");
  }

  function chooseStudent(student) {
    rec.student = student;
    rec.results = [];
    rec.active = -1;
    $("recog-search").value = student.name;
    renderResults();
    $("recog-selected").hidden = false;
    $("recog-selected-name").textContent = student.name;
    setSearchStatus("Student selected.");
    onRecogChange();
    $("recog-search").focus();
  }

  async function searchStudents(query) {
    const seq = ++rec.seq;
    try {
      const found = await ctx.api.staff.searchRecognitionStudents(query);
      if (seq !== rec.seq) return;
      rec.results = found;
      rec.active = -1;
      renderResults();
      setSearchStatus(found.length ? `${found.length} student${found.length === 1 ? "" : "s"} found. Use the up and down arrows, then Enter.` : "No student with that approved name.");
    } catch (error) {
      if (seq !== rec.seq) return;
      rec.results = [];
      renderResults();
      setSearchStatus(failureText(error, "The search is unavailable. Try again."));
    }
  }

  function onSearchInput() {
    const value = $("recog-search").value;
    if (rec.student && value !== rec.student.name) {
      rec.student = null;
      $("recog-selected").hidden = true;
      onRecogChange();
    }
    window.clearTimeout(rec.timer);
    ++rec.seq;
    const query = value.normalize("NFKC").trim();
    if (rec.student) return;
    if (query.length < 3) {
      rec.results = [];
      renderResults();
      setSearchStatus("Type at least 3 letters of the name students see on Campus Wins.");
      return;
    }
    rec.timer = window.setTimeout(() => void searchStudents(query), 250);
  }

  function onSearchKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && rec.results.length) {
      if ((event.key === "Home" || event.key === "End") && !event.shiftKey && rec.active < 0) return;
      event.preventDefault();
      rec.active = nextOptionIndex(rec.active, rec.results.length, event.key);
      renderResults();
    } else if (event.key === "Enter" && rec.active >= 0 && rec.results[rec.active]) {
      event.preventDefault();
      chooseStudent(rec.results[rec.active]);
    } else if (event.key === "Escape" && rec.results.length) {
      event.preventDefault();
      rec.results = [];
      rec.active = -1;
      renderResults();
    }
  }

  function noteState() {
    const value = $("recog-note").value;
    const problem = noteProblem(value);
    const length = noteLength(value);
    $("recog-note-count").textContent = String(length);
    const error = $("recog-note-error");
    const bad = !problem.ok;
    error.textContent = bad ? problem.message : "";
    $("recog-note").setAttribute("aria-invalid", String(bad));
    return problem;
  }

  function renderRecogPreview() {
    const box = $("recog-preview-body");
    box.replaceChildren();
    const type = selectedType();
    const line = recognitionPreviewLine(rec.student?.name, type);
    if (!line) {
      box.append(h("p", "sw-help", "Choose a student and a recognition to see how the post will look."));
      return;
    }
    const template = catalogOf().templates[type];
    const problem = noteProblem($("recog-note").value);
    box.append(h("p", "sw-preview-line", line));
    const card = h("article", "win-post is-compact sw-card");
    card.dataset.source = "staff";
    card.setAttribute("aria-label", `Card preview: ${line}`);
    const header = h("header");
    const details = h("div", "win-details");
    details.append(h("p", "win-author", "Arena staff"), h("span", "win-sub", `For ${rec.student.name}`));
    header.append(details, h("span", "win-chip", "STAFF RECOGNITION"));
    const tile = h("div", "win-sticker");
    tile.dataset.theme = template.tone;
    const icon = h("span", "sticker-icon", template.icon);
    icon.setAttribute("aria-hidden", "true");
    tile.append(h("div", "sticker-text", template.title), icon);
    card.append(header, tile);
    if (problem.ok && problem.text) card.append(h("p", "win-message sw-card-text", problem.text));
    box.append(card);
  }

  function onRecogChange() {
    rec.confirming = false;
    $("recog-confirm").hidden = true;
    $("recog-error").textContent = "";
    noteState();
    renderRecogPreview();
  }

  function startReview() {
    $("recog-result").textContent = "";
    const note = noteState();
    if (!rec.student) { $("recog-error").textContent = "Choose a student first."; $("recog-search").focus(); return; }
    if (!selectedType()) { $("recog-error").textContent = "Choose a recognition."; document.querySelector('input[name="recog-type"]').focus(); return; }
    if (!note.ok) { $("recog-error").textContent = note.message; $("recog-note").focus(); return; }
    $("recog-error").textContent = "";
    rec.confirming = true;
    recKeys.keyFor(recognitionSignature(rec.student.id, selectedType(), note.text));
    const template = catalogOf().templates[selectedType()];
    $("recog-confirm-text").textContent = `Send "${template.label}" to ${rec.student.name}${note.text ? ` with the note "${note.text}"` : ""}?`;
    $("recog-confirm").hidden = false;
    $("recog-send").focus();
  }

  async function sendRecognition() {
    if (rec.sending) return;
    const note = noteState();
    const type = selectedType();
    if (!rec.student || !type || !note.ok) { rec.confirming = false; $("recog-confirm").hidden = true; return; }
    const signature = recognitionSignature(rec.student.id, type, note.text);
    // The key belongs to this exact confirmation: a retry after an error reuses it, so a second tap can never send twice.
    const requestKey = recKeys.keyFor(signature);
    rec.sending = true;
    const send = $("recog-send");
    send.disabled = true;
    $("recog-back").disabled = true;
    $("recog-result").textContent = "Sending the invitation…";
    $("recog-error").textContent = "";
    try {
      await ctx.api.staff.createRecognition({ studentId: rec.student.id, type, ...(note.text ? { context: note.text } : {}), requestKey });
      recKeys.done();
      const name = rec.student.name;
      resetRecognitionForm();
      $("recog-result").textContent = `Invitation sent to ${name}. It appears on Campus Wins only if they accept.`;
      ctx.status(`Invitation sent to ${name}.`, "ready");
      void loadRecognitions();
      $("recog-search").focus();
    } catch (error) {
      $("recog-result").textContent = "";
      $("recog-error").textContent = recognitionError(error);
      ctx.status("The invitation was not sent.", "unavailable");
    } finally {
      rec.sending = false;
      send.disabled = false;
      $("recog-back").disabled = false;
    }
  }

  function resetRecognitionForm() {
    rec.student = null;
    rec.results = [];
    rec.active = -1;
    $("recog-search").value = "";
    $("recog-note").value = "";
    document.querySelectorAll('input[name="recog-type"]').forEach((input) => { input.checked = false; });
    $("recog-selected").hidden = true;
    renderResults();
    setSearchStatus("Type at least 3 letters of the name students see on Campus Wins.");
    onRecogChange();
  }

  async function loadRecognitions() {
    const seq = ++rec.historySeq;
    const list = $("recog-history");
    list.replaceChildren(...skeletonRows(2));
    list.setAttribute("aria-busy", "true");
    try {
      const items = await ctx.api.staff.listRecognitions();
      if (seq !== rec.historySeq) return;
      list.removeAttribute("aria-busy");
      list.replaceChildren();
      if (!items.length) list.append(messageRow("No recognitions yet.", "Invitations you send appear here."));
      for (const item of items) list.append(renderRecognition(recognitionRowModel(item)));
    } catch (error) {
      if (seq !== rec.historySeq) return;
      list.removeAttribute("aria-busy");
      list.replaceChildren(messageRow("Recognition history could not be loaded.", failureText(error, "Check your connection and try again."), () => void loadRecognitions()));
    }
  }

  function renderRecognition(model) {
    const item = h("li", "sw-rec-row");
    item.dataset.id = model.id;
    const icon = h("span", "sw-rec-icon", model.icon);
    icon.setAttribute("aria-hidden", "true");
    const main = h("div", "sw-rec-main");
    const head = h("div", "sw-rec-head");
    const state = h("span", "staff-state", model.statusLabel);
    state.dataset.state = model.status;
    head.append(h("strong", "", model.recipient), h("span", "", model.templateLabel), state);
    const meta = h("p", "sw-rec-meta", `${model.createdAt ? stamp(model.createdAt) : ""}${model.mine ? " · sent by you" : ""}`);
    main.append(head, meta);
    if (model.context) main.append(h("p", "sw-rec-note", model.context));
    const msg = h("p", "sw-row-msg");
    msg.setAttribute("role", "status");
    item.append(icon, main);
    if (model.canWithdraw) {
      const withdraw = btn("WITHDRAW", "outline-btn", () => void withdrawRecognition(model, item), { "aria-label": `Withdraw ${model.templateLabel} for ${model.recipient}` });
      const actions = h("div", "staff-actions");
      actions.append(withdraw);
      item.append(actions);
    }
    item.append(msg);
    return item;
  }

  async function withdrawRecognition(model, item) {
    if (rec.withdrawing.has(model.id)) return;
    const wording = model.status === "published"
      ? `Withdraw this recognition for ${model.recipient}? It is removed from Campus Wins.`
      : `Withdraw this invitation for ${model.recipient}? They will no longer be able to accept it.`;
    if (!window.confirm(wording)) return;
    rec.withdrawing.add(model.id);
    const msg = item.querySelector(".sw-row-msg");
    item.querySelectorAll("button").forEach((button) => { button.disabled = true; });
    msg.textContent = "Withdrawing…";
    try {
      await ctx.api.staff.withdrawRecognition(model.id);
      ctx.status(`Recognition for ${model.recipient} withdrawn.`, "ready");
      rec.withdrawing.delete(model.id);
      await loadRecognitions();
    } catch (error) {
      rec.withdrawing.delete(model.id);
      if (error?.code === "not_found") {
        ctx.status("That recognition is already gone. The list was refreshed.", "info");
        await loadRecognitions();
        return;
      }
      item.querySelectorAll("button").forEach((button) => { button.disabled = false; });
      msg.textContent = `${failureText(error, "Not withdrawn. Check your connection and try again.")}`;
      ctx.status("The recognition was not withdrawn.", "unavailable");
    }
  }

  // ============================================================ 3. prompts, teaching terms, limits
  const prompts = { bank: [], weeks: [], seq: 0, focusWeek: "", busy: new Set() };

  function closeEditors() {
    document.querySelectorAll("#prompts-schedule .sw-editor").forEach((editor) => editor.remove());
    document.querySelectorAll("#prompts-schedule .sw-week-change").forEach((button) => button.setAttribute("aria-expanded", "false"));
  }

  function renderWeeks() {
    const list = $("prompts-schedule");
    list.replaceChildren();
    list.removeAttribute("aria-busy");
    if (!prompts.weeks.length) {
      list.append(messageRow("No weeks to show.", "The schedule could not be read. Try again later."));
      return;
    }
    for (const entry of prompts.weeks) {
      const item = h("li", "sw-week");
      item.dataset.week = entry.week;
      const head = h("div", "sw-week-head");
      const state = h("span", "staff-state", originLabel(entry.origin));
      state.dataset.state = entry.origin;
      head.append(h("strong", "", `Week of ${formatWeek(entry.week)}`), state);
      const text = entry.text ? h("p", "sw-prompt-text", entry.text) : h("p", "sw-prompt-text sw-prompt-none", "No prompt is shown this week.");
      const change = btn("CHANGE", "outline-btn sw-week-change", () => toggleEditor(item, entry), {
        "aria-expanded": "false", "aria-label": `Change the prompt for the week of ${formatWeek(entry.week)}`,
      });
      const main = h("div", "sw-week-main");
      main.append(head, text);
      item.append(main, change);
      list.append(item);
    }
    if (prompts.focusWeek) {
      list.querySelector(`[data-week="${prompts.focusWeek}"] .sw-week-change`)?.focus();
      prompts.focusWeek = "";
    }
  }

  function toggleEditor(item, entry) {
    const existing = item.querySelector(".sw-editor");
    closeEditors();
    if (existing) { item.querySelector(".sw-week-change").focus(); return; }
    item.querySelector(".sw-week-change").setAttribute("aria-expanded", "true");
    const editor = h("div", "sw-editor");
    const selectId = `prompt-select-${entry.week}`;
    const label = h("label", "", "Prompt for this week");
    label.htmlFor = selectId;
    const select = h("select");
    select.id = selectId;
    const none = h("option", "", "Choose a prompt…");
    none.value = "";
    select.append(none);
    const groups = new Map();
    for (const prompt of prompts.bank) {
      const type = prompt.type || "Prompts";
      if (!groups.has(type)) { const group = h("optgroup"); group.label = type.charAt(0).toUpperCase() + type.slice(1); groups.set(type, group); select.append(group); }
      const option = h("option", "", prompt.active ? prompt.text : `${prompt.text} (not in rotation)`);
      option.value = prompt.key;
      groups.get(type).append(option);
    }
    if (entry.key) select.value = entry.key;
    const error = h("p", "sw-error");
    error.setAttribute("role", "alert");
    const schedule = btn("SCHEDULE", "button-solid", () => void savePrompt(entry, select.value, error, editor));
    const actions = h("div", "staff-actions");
    actions.append(schedule);
    if (entry.origin === "scheduled") actions.append(btn("CLEAR (USE AUTOMATIC)", "outline-btn", () => void clearPromptWeek(entry, error, editor)));
    actions.append(btn("CANCEL", "outline-btn", () => { closeEditors(); item.querySelector(".sw-week-change").focus(); }));
    editor.append(label, select, error, actions);
    item.append(editor);
    select.focus();
  }

  async function savePrompt(entry, key, error, editor) {
    if (!key) { error.textContent = "Choose a prompt from the list first."; return; }
    if (prompts.busy.has(entry.week)) return;
    prompts.busy.add(entry.week);
    editor.querySelectorAll("button, select").forEach((control) => { control.disabled = true; });
    error.textContent = "";
    try {
      await ctx.api.staff.schedulePrompt(entry.week, key);
      ctx.status(`Prompt scheduled for the week of ${formatWeek(entry.week)}.`, "ready");
      prompts.focusWeek = entry.week;
      prompts.busy.delete(entry.week);
      await loadPrompts();
    } catch (failure) {
      prompts.busy.delete(entry.week);
      editor.querySelectorAll("button, select").forEach((control) => { control.disabled = false; });
      error.textContent = failureText(failure, "Not scheduled. Check your connection and try again.");
      ctx.status("The prompt was not scheduled.", "unavailable");
    }
  }

  async function clearPromptWeek(entry, error, editor) {
    if (prompts.busy.has(entry.week)) return;
    prompts.busy.add(entry.week);
    editor.querySelectorAll("button, select").forEach((control) => { control.disabled = true; });
    error.textContent = "";
    try {
      await ctx.api.staff.clearPrompt(entry.week);
      ctx.status(`The week of ${formatWeek(entry.week)} is back to automatic rotation.`, "ready");
      prompts.focusWeek = entry.week;
      prompts.busy.delete(entry.week);
      await loadPrompts();
    } catch (failure) {
      prompts.busy.delete(entry.week);
      editor.querySelectorAll("button, select").forEach((control) => { control.disabled = false; });
      error.textContent = failureText(failure, "Not cleared. Check your connection and try again.");
      ctx.status("The prompt was not cleared.", "unavailable");
    }
  }

  // background: a reload nobody asked for (opening the desk); it must not close a picker that is in use.
  async function loadPrompts({ background = false } = {}) {
    const seq = ++prompts.seq;
    const list = $("prompts-schedule");
    if (!list.querySelector(".sw-week")) {
      list.replaceChildren(...skeletonRows(3));
      list.setAttribute("aria-busy", "true");
    }
    try {
      const data = await ctx.api.staff.promptSchedule();
      if (seq !== prompts.seq || (background && list.querySelector(".sw-editor"))) return;
      prompts.bank = data.bank;
      prompts.weeks = upcomingWeeks(data.schedule, localYmd(), 12);
      renderWeeks();
    } catch (error) {
      if (seq !== prompts.seq) return;
      list.removeAttribute("aria-busy");
      list.replaceChildren(messageRow("The prompt schedule could not be loaded.", failureText(error, "Check your connection and try again."), () => void loadPrompts()));
    }
  }

  // ---- administrators: teaching terms and submission limits
  async function loadTerms() {
    const list = $("terms-list");
    list.replaceChildren(...skeletonRows(1));
    list.setAttribute("aria-busy", "true");
    try {
      const terms = await ctx.api.staff.teachingTerms();
      list.removeAttribute("aria-busy");
      list.replaceChildren();
      if (!terms.length) list.append(messageRow("No teaching terms defined.", "Without any term, a prompt is shown every week."));
      for (const term of terms.sort((a, b) => (a.start < b.start ? -1 : 1))) {
        const item = h("li", "sw-term");
        const main = h("div", "sw-term-main");
        main.append(h("strong", "", term.label), h("span", "", `${formatDate(term.start)} – ${formatDate(term.end)}`));
        const remove = btn("REMOVE", "outline-btn", async () => {
          if (!window.confirm(`Remove the teaching term "${term.label}"? Prompts will stop outside the remaining terms.`)) return;
          remove.disabled = true;
          try {
            await ctx.api.staff.removeTeachingTerm(term.id);
            ctx.status(`Teaching term "${term.label}" removed.`, "ready");
            await loadTerms();
            void loadPrompts();
            $("term-label").focus();
          } catch (error) {
            remove.disabled = false;
            ctx.status(failureText(error, "The term was not removed."), "unavailable");
          }
        }, { "aria-label": `Remove teaching term ${term.label}` });
        const actions = h("div", "staff-actions");
        actions.append(remove);
        item.append(main, actions);
        list.append(item);
      }
    } catch (error) {
      list.removeAttribute("aria-busy");
      list.replaceChildren(messageRow("Teaching terms could not be loaded.", failureText(error, "Try again."), () => void loadTerms()));
    }
  }

  async function saveTerm(event) {
    event.preventDefault();
    const error = $("term-error");
    const check = validateTerm({ label: $("term-label").value, start: $("term-start").value, end: $("term-end").value });
    if (!check.ok) { error.textContent = check.message; return; }
    error.textContent = "";
    const submit = $("term-save");
    submit.disabled = true;
    try {
      await ctx.api.staff.saveTeachingTerm(check.value);
      $("term-form").reset();
      ctx.status(`Teaching term "${check.value.label}" added.`, "ready");
      await loadTerms();
      void loadPrompts();
    } catch (failure) {
      error.textContent = failureText(failure, "The term was not saved. Check the dates and try again.");
    } finally {
      submit.disabled = false;
    }
  }

  async function loadLimits() {
    const note = $("limits-current");
    try {
      const limits = await ctx.api.staff.getContributionLimits();
      $("limit-daily").value = String(limits.daily);
      $("limit-weekly").value = String(limits.weekly);
      note.textContent = `Currently ${limits.daily} per day and ${limits.weekly} per week for each student.`;
    } catch (error) {
      note.textContent = failureText(error, "The current limits could not be loaded.");
    }
  }

  async function saveLimits(event) {
    event.preventDefault();
    const error = $("limits-error");
    const check = validateLimits($("limit-daily").value, $("limit-weekly").value);
    if (!check.ok) { error.textContent = check.message; $(check.field === "daily" ? "limit-daily" : "limit-weekly").focus(); return; }
    error.textContent = "";
    const submit = $("limits-save");
    submit.disabled = true;
    try {
      const saved = await ctx.api.staff.setContributionLimits(check.value);
      $("limits-current").textContent = `Currently ${saved.daily} per day and ${saved.weekly} per week for each student.`;
      ctx.status(`Limits saved: ${saved.daily} per day, ${saved.weekly} per week. They apply immediately.`, "ready");
    } catch (failure) {
      error.textContent = failureText(failure, "The limits were not saved. Check your connection and try again.");
      ctx.status("The limits were not saved.", "unavailable");
    } finally {
      submit.disabled = false;
    }
  }

  // ============================================================ wiring
  function bind() {
    if (ctx.bound) return;
    ctx.bound = true;
    document.querySelectorAll("[data-queue]").forEach((element) => element.addEventListener("click", () => setQueue(element.dataset.queue)));
    $("moderation-list").addEventListener("keydown", onQueueKeydown);
    $("moderation-list").addEventListener("focusin", (event) => {
      const row = event.target.closest?.(".sw-row");
      if (row && rowsIn().includes(row) && event.target === row) setRoving(row);
    });
    buildTemplateRadios();
    $("recog-search").addEventListener("input", onSearchInput);
    $("recog-search").addEventListener("keydown", onSearchKeydown);
    $("recog-note").addEventListener("input", onRecogChange);
    $("recog-template-grid").addEventListener("change", onRecogChange);
    $("recog-form").addEventListener("submit", (event) => { event.preventDefault(); startReview(); });
    $("recog-send").addEventListener("click", () => void sendRecognition());
    $("recog-back").addEventListener("click", () => { onRecogChange(); $("recog-review").focus(); });
    $("term-form").addEventListener("submit", (event) => void saveTerm(event));
    $("limits-form").addEventListener("submit", (event) => void saveLimits(event));
    renderRecogPreview();
  }

  async function refreshRecognitionVisibility() {
    let on = false;
    try { on = (await ctx.api.public.getCampusWinsFeatures()).staffRecognition === true; } catch { on = false; }
    ctx.features = { staffRecognition: on };
    const show = ctx.canModerate && on;
    $("staff-recognize").hidden = !show;
    if (show) void loadRecognitions();
  }

  function refresh() {
    if (!ctx.canModerate) return;
    void loadQueue();
    void loadPrompts({ background: true });
    if (ctx.isAdmin) { void loadTerms(); void loadLimits(); }
    void refreshRecognitionVisibility();
  }

  function onSession({ api, status, canModerate, isAdmin }) {
    ctx.api = api;
    ctx.status = status;
    ctx.canModerate = canModerate === true;
    ctx.isAdmin = ctx.canModerate && isAdmin === true;
    $("staff-prompts").hidden = !ctx.canModerate;
    $("prompts-admin").hidden = !ctx.isAdmin;
    if (!ctx.canModerate) {
      $("staff-recognize").hidden = true;
      return;
    }
    bind();
    refresh();
  }

  return Object.freeze({ ...pure, onSession, refresh });
});
