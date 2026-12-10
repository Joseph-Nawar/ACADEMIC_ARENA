/* Campus Wins V2: pure logic shared by the page and the tests (no DOM, no network).
   Router parsing and allowlists, cursor/page merging, notification copy, safe link
   validation, the new-activity rule and the celebration scheduler. Everything that
   comes from the server is treated as untrusted data and only ever mapped to fixed
   copy or to allowlisted values here. */
(function attachCampusWinsCore(root, factory) {
  const api = factory();
  root.AcademicArenaCampusWinsCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createCore() {
  "use strict";

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const PERIOD = /^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$/;
  const SOURCES = Object.freeze(["all", "students", "celebrations", "staff"]);
  // Phase 1 categories plus the Release 2 ones (the page offers whichever set its flags allow).
  const CATEGORIES = Object.freeze(["all", "academic", "consistency", "community", "projects", "certifications", "progress", "competitions",
    "career", "helping", "campus", "other"]);
  const TIERS = Object.freeze(["champion", "podium", "elite"]);
  const NOTIFICATION_KINDS = Object.freeze(["achievement.earned", "submission.approved", "submission.rejected", "reactions.received", "recognition.invited"]);
  const FEEDBACK = Object.freeze(["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate", "description_removed"]);
  const SYSTEM_TYPES = Object.freeze({ rank_champion: "champion", rank_podium: "podium", rank_elite: "elite" });
  const POLL_INTERVAL_MS = 120_000;
  const REFOCUS_AFTER_MS = 60_000;
  const MAX_UNREAD_SHOWN = 9;

  // ---- Router -----------------------------------------------------------
  // Query-string router: ?page=wins, ?win=<uuid>, ?mine=1, ?source=&period=.
  // Anything unknown or malformed falls back to home; nothing else is read.
  function first(params, name) {
    const value = params.get(name);
    return typeof value === "string" ? value : null;
  }

  function parseRoute(search) {
    let params;
    try {
      params = new URLSearchParams(typeof search === "string" ? search : "");
    } catch {
      return { page: "home" };
    }
    const page = first(params, "page");
    const win = first(params, "win");
    const mine = first(params, "mine");
    if (page !== null && page !== "wins") return { page: "home" };
    if (win !== null) {
      return UUID.test(win) ? { page: "wins", view: "post", win, source: "all" } : { page: "home" };
    }
    if (page === null && mine === null && first(params, "source") === null) return { page: "home" };
    if (mine === "1") return { page: "wins", view: "mine", source: "all" };
    const sourceValue = first(params, "source");
    const source = SOURCES.includes(sourceValue) ? sourceValue : "all";
    const periodValue = first(params, "period");
    const route = { page: "wins", view: "feed", source };
    // A period only narrows the Celebrations list.
    if (source === "celebrations" && periodValue !== null && PERIOD.test(periodValue)) route.period = periodValue;
    if (page === null && source === "all") return { page: "home" };
    return route;
  }

  function buildSearch(route) {
    if (!route || route.page !== "wins") return "";
    if (route.view === "post" && UUID.test(String(route.win))) return "?win=" + route.win;
    if (route.view === "mine") return "?page=wins&mine=1";
    const params = new URLSearchParams({ page: "wins" });
    if (SOURCES.includes(route.source) && route.source !== "all") params.set("source", route.source);
    if (route.source === "celebrations" && typeof route.period === "string" && PERIOD.test(route.period)) params.set("period", route.period);
    return "?" + params.toString();
  }

  // The only destinations a notification may carry (contract: "/?win=<uuid>" or
  // "/?page=wins&mine=1"). Returns a router route, never a URL to assign.
  function safeLink(link) {
    if (typeof link !== "string" || link.length > 80 || !link.startsWith("/?")) return null;
    const route = parseRoute(link.slice(1));
    if (route.page !== "wins") return null;
    if (route.view === "post") return link === "/?win=" + route.win ? route : null;
    if (route.view === "mine") return link === "/?page=wins&mine=1" ? route : null;
    return null;
  }

  // ---- Feed cursor and paging ------------------------------------------
  function validCursor(value) {
    return typeof value === "string" && /^[\x21-\x7e]{1,512}$/.test(value);
  }

  function feedQuery(input = {}) {
    const params = new URLSearchParams();
    if (CATEGORIES.includes(input.category) && input.category !== "all") params.set("category", input.category);
    if (SOURCES.includes(input.source) && input.source !== "all") params.set("source", input.source);
    if (typeof input.period === "string" && PERIOD.test(input.period)) params.set("period", input.period);
    if (validCursor(input.cursor)) params.set("cursor", input.cursor);
    return params.toString();
  }

  function itemKey(item) {
    if (!item) return "";
    if (item.kind === "digest") return item.periodId || item.period ? "digest:" + (item.periodId || item.period) : "";
    return item.post && item.post.id ? "post:" + item.post.id : "";
  }

  // Appends a further page, dropping anything already shown (a post that moved
  // between pages, or a repeated request).
  function appendItems(shown, more) {
    const seen = new Set(shown.map(itemKey));
    const merged = shown.slice();
    for (const item of more) {
      const key = itemKey(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }

  // ---- Presentation copy ------------------------------------------------
  const TIER_COPY = Object.freeze({
    champion: { title: "CHAMPION!", label: "CHAMPION", descriptor: "champion finish", theme: "gold", major: true },
    podium: { title: "ON THE PODIUM!", label: "PODIUM FINISH", descriptor: "podium finish", theme: "mint", major: false },
    elite: { title: "TOP TEN!", label: "TOP TEN", descriptor: "top ten finish", theme: "blue", major: false },
  });

  function tierOf(post) {
    if (!post) return null;
    if (TIERS.includes(post.tier)) return post.tier;
    return SYSTEM_TYPES[post.type] || null;
  }

  function attribution(tier, period) {
    const copy = TIER_COPY[tier];
    if (!copy) return "";
    return period ? `${copy.label} · ${period.toUpperCase()}` : copy.label;
  }

  const STUDENT_TITLES = Object.freeze({
    top3: ["TOP THREE!", "top three win"], workshop: ["WORKSHOP WIN!", "workshop win"],
    project: ["PROJECT DONE!", "finished project"], helped: ["BETTER TOGETHER!", "helping hand"],
  });

  const catalogue = () => globalThis.AcademicArenaWinCatalog || null;
  const isStaffPost = (post) => Boolean(post) && (post.source === "staff" || Boolean(catalogue() && catalogue().isStaffTemplate(post.type)));

  function postDescriptor(post) {
    const tier = tierOf(post);
    if (tier) return TIER_COPY[tier].descriptor;
    if (isStaffPost(post)) return "staff recognition";
    return STUDENT_TITLES[post && post.type] ? STUDENT_TITLES[post.type][1] : "win";
  }

  const REACTION_NAMES = Object.freeze(["Heart", "Clap", "Fire"]);
  function reactionLabel(post, index, count) {
    const name = REACTION_NAMES[index] || "Reaction";
    const total = Number.isSafeInteger(count) && count >= 0 ? count : 0;
    return `Cheer for ${post.author}'s ${postDescriptor(post)} with ${name}, ${total} so far`;
  }

  function digestCopy(digest) {
    const count = digest.count;
    const noun = count === 1 ? "student" : "students";
    const headline = `${count} ${noun} celebrated in ${digest.period}`;
    const detail = digest.champions > 0
      ? `${digest.champions} ${digest.champions === 1 ? "Champion" : "Champions"} among them.`
      : "Every celebration has its own card.";
    return { headline, detail, action: `SEE ALL ${count} CELEBRATIONS ↗` };
  }

  const RECOGNITION_STATES = Object.freeze({
    public: ["On Campus Wins", "Classmates can see and cheer this celebration."],
    private: ["Private", "Only you can see this one."],
    withdrawn: ["Withdrawn", "Results were corrected, so this celebration was quietly taken down."],
    awaiting_consent: ["Waiting for your choice", "Nothing is shared until you decide."],
    earlier: ["Earned earlier", "From before celebrations began. You can restore it if you like."],
  });

  function recognitionState(state) {
    const entry = RECOGNITION_STATES[state];
    return entry ? { label: entry[0], text: entry[1] } : { label: "Private", text: RECOGNITION_STATES.private[1] };
  }

  // ---- Notifications ----------------------------------------------------
  function badgeText(unread) {
    if (!Number.isSafeInteger(unread) || unread <= 0) return "";
    return unread > MAX_UNREAD_SHOWN ? `${MAX_UNREAD_SHOWN}+` : String(unread);
  }

  function bellLabel(unread) {
    if (!Number.isSafeInteger(unread) || unread <= 0) return "Notifications";
    return `Notifications, ${unread > MAX_UNREAD_SHOWN ? `${MAX_UNREAD_SHOWN}+` : unread} unread`;
  }

  // Fixed copy per feedback code. Free text from a reviewer is never shown.
  const REJECTION_COPY = Object.freeze({
    not_a_fit: "This one wasn't the right fit for Campus Wins this time. You are welcome to share another milestone.",
    unclear: "Staff couldn't tell which milestone this was. Feel free to try again.",
    duplicate: "This looked like a milestone you have already shared. Another one is always welcome.",
    other: "It wasn't published this time. You can share another milestone whenever you like.",
    private_info: "The note seemed to include personal details, like a name or a number, so staff couldn't publish it. Leave those out and share again whenever you like.",
    link_or_contact: "Campus Wins can't show links or contact details, so this one wasn't published. A few plain words about your win are all it needs.",
    inappropriate: "This one wasn't the right fit for a shared space like Campus Wins. You are welcome to share another milestone.",
    description_removed: "Your win was published without your note. Staff took the note out so the rest could go up.",
  });

  function rejectionCopy(code) {
    return REJECTION_COPY[FEEDBACK.includes(code) ? code : "other"];
  }

  function tierSentence(tier, period) {
    const where = period ? ` in ${period}` : "";
    if (tier === "champion") return `You were Champion${where}`;
    if (tier === "elite") return `You made the top ten${where}`;
    return `You reached the podium${where}`;
  }

  // Returns { title, body, tone, invitation, openLabel }. Never uses raw server text.
  function describeNotification(notification) {
    const n = notification || {};
    switch (n.kind) {
      case "achievement.earned": {
        const title = tierSentence(n.tier, n.period);
        if (n.invitation === "open") {
          return { title, body: "Would you like to celebrate it on Campus Wins? Only your approved name, the tier and the week are shared.", tone: "achievement", invitation: "open", openLabel: "" };
        }
        if (n.invitation === "accepted") return { title, body: "You chose to celebrate this on Campus Wins.", tone: "achievement", invitation: "accepted", openLabel: "SEE IT" };
        if (n.invitation === "declined") return { title, body: "You chose to keep this private.", tone: "achievement", invitation: "declined", openLabel: "" };
        return { title, body: "Well done. This is yours to enjoy.", tone: "achievement", invitation: null, openLabel: "SEE MY CELEBRATIONS" };
      }
      case "submission.approved":
        return { title: "Your win is on Campus Wins", body: n.feedback === "description_removed" ? rejectionCopy("description_removed") : "Staff approved it. Classmates can cheer for it now.", tone: "moderation", invitation: null, openLabel: "SEE POST" };
      case "submission.rejected":
        return { title: "Your win wasn't published", body: rejectionCopy(n.feedback), tone: "moderation", invitation: null, openLabel: "" };
      case "reactions.received": {
        const count = Number.isSafeInteger(n.count) && n.count > 0 ? n.count : 1;
        const title = count === 1 ? "A classmate cheered your win" : `${count} classmates cheered your win`;
        return { title, body: "Open the post to see the cheers.", tone: "reaction", invitation: null, openLabel: "SEE POST" };
      }
      case "recognition.invited":
        return { title: "Arena staff would like to recognise you", body: "Open My Wins to read it and choose. Nothing is shared unless you accept.", tone: "recognition", invitation: null, openLabel: "SEE INVITATION" };
      default:
        return { title: "Campus Wins update", body: "", tone: "info", invitation: null, openLabel: "" };
    }
  }

  function relativeTime(iso, now = Date.now()) {
    const then = Date.parse(iso);
    if (!Number.isFinite(then)) return "";
    const seconds = Math.max(0, Math.round((now - then) / 1000));
    if (seconds < 60) return "just now";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    if (days < 7) return `${days} d ago`;
    return new Date(then).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  // ---- New-activity dot --------------------------------------------------
  // Never a number. True when something was published after the visitor last looked.
  function hasNewActivity(latestWinAt, winsSeenAt) {
    const latest = Date.parse(latestWinAt);
    if (!Number.isFinite(latest)) return false;
    const seen = Date.parse(winsSeenAt);
    return !Number.isFinite(seen) || latest > seen;
  }

  // ---- Polling -----------------------------------------------------------
  function shouldPoll({ reason, visible, signedIn, enabled, lastAt = 0, now = Date.now() }) {
    if (!signedIn || !enabled) return false;
    if (reason === "load") return true;
    if (!visible) return false;
    if (reason === "refocus") return now - lastAt > REFOCUS_AFTER_MS;
    if (reason === "tick") return true;
    return false;
  }

  // ---- Celebration scheduler --------------------------------------------
  // Decides, from facts only, whether a pending personal celebration is shown now,
  // deferred (kept for a later check) or skipped for this page session.
  //   show   : show the card now (and tell the server it was shown).
  //   defer  : something else needs the person's attention; try again shortly.
  //   skip   : not shown in this page session (already shown, switched off, or the
  //            page session already had its one celebration). Nothing is dropped
  //            on the server: only `celebrated` marks it as shown.
  function celebrationDecision(facts) {
    const f = facts || {};
    const celebration = f.celebration;
    if (!celebration || typeof celebration !== "object" || !UUID.test(String(celebration.id)) || !TIERS.includes(celebration.tier)) {
      return { action: "skip", reason: "none" };
    }
    if (f.enabled !== true) return { action: "skip", reason: "disabled" };
    if (f.popups !== true) return { action: "skip", reason: "popups-off" };
    if (f.shownIds && f.shownIds.has(celebration.id)) return { action: "skip", reason: "already-shown" };
    if (f.celebrationShownThisSession === true) return { action: "skip", reason: "session-limit" };
    if (f.visible === false) return { action: "defer", reason: "hidden" };
    if (f.studioDirty === true) return { action: "defer", reason: "studio-dirty" };
    if (f.dialogOpen === true) return { action: "defer", reason: "dialog-open" };
    if (f.focusInField === true) return { action: "defer", reason: "typing" };
    if (f.inboxOpen === true) return { action: "defer", reason: "inbox-open" };
    return { action: "show", reason: "ready", major: TIER_COPY[celebration.tier].major };
  }

  // What the "see it" button of a personal pop-up may honestly say, from the student's actual state: only an
  // achievement that already has a public post offers to open it; one still waiting for a choice never implies a post.
  const MINE_ROUTE = Object.freeze({ page: "wins", view: "mine", source: "all" });
  function celebrationAction(celebration, recognition) {
    const fallback = { label: "OPEN MY CAMPUS WINS ↗", route: MINE_ROUTE, shared: false, note: "" };
    if (!celebration || !recognition || !Array.isArray(recognition.items)) return fallback;
    const period = typeof celebration.period === "string" ? celebration.period : "";
    const item = recognition.items.find((entry) => entry && entry.tier === celebration.tier && entry.period === period);
    if (!item) return fallback;
    if (item.state === "public" && UUID.test(String(item.postId))) {
      return { label: "SEE MY CELEBRATION ↗", route: { page: "wins", view: "post", win: item.postId, source: "all" }, shared: true, note: "" };
    }
    if (item.state === "awaiting_consent") {
      return { label: "CHOOSE IF IT'S SHARED ↗", route: MINE_ROUTE, shared: false, note: "Private to you until you choose to share it." };
    }
    return fallback;
  }

  function celebrationCopy(celebration) {
    const tier = celebration.tier;
    const period = typeof celebration.period === "string" && PERIOD.test(celebration.period) ? celebration.period : "";
    const where = period ? ` in ${period}` : "";
    if (tier === "champion") {
      return { kicker: "CAMPUS CHAMPION", title: "CHAMPION!", text: `You finished first${where}. That took steady effort, week after week.`, major: true };
    }
    if (tier === "elite") {
      return { kicker: "TOP TEN", title: "TOP TEN!", text: `You made the top ten${where}. Nicely done.`, major: false };
    }
    return { kicker: "ON THE PODIUM", title: "ON THE PODIUM!", text: `You reached the podium${where}. Well earned.`, major: false };
  }

  // ---- Release 2: categories, recognitions -------------------------------------------------------------------------
  // The category a post belongs to for tone, label and filters: the Release 2 one (topic) when the server sends it.
  function categoryLabel(post) {
    const key = post && (post.topic || post.category);
    const found = catalogue() && catalogue().category(key);
    if (found) return found.label;
    return typeof key === "string" && key ? key.charAt(0).toUpperCase() + key.slice(1) : "";
  }

  // Days until an invitation lapses, as honest copy (never a countdown that pressures).
  function expiryText(expiresAt, now = Date.now()) {
    const end = Date.parse(expiresAt);
    if (!Number.isFinite(end)) return "";
    const days = Math.ceil((end - now) / 86_400_000);
    if (days <= 0) return "Closes today";
    if (days === 1) return "Open until tomorrow";
    if (days <= 14) return `Open for ${days} more days`;
    return `Open until ${new Date(end).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
  }

  const RECOGNITION_FROM = "Arena staff";
  // A recognition addressed to the student, as fixed wording from the catalogue (the context line is shown by the caller as plain text).
  function describeRecognition(item, now = Date.now()) {
    const template = catalogue() && catalogue().templates[item && item.type];
    return {
      title: template ? template.title : "RECOGNITION",
      label: template ? template.label : "Recognition",
      icon: template ? template.icon : "✦",
      tone: template ? template.tone : "gold",
      from: RECOGNITION_FROM,
      expires: item && item.state === "invited" ? expiryText(item.expiresAt, now) : "",
    };
  }

  // ---- Settings ----------------------------------------------------------
  const SETTING_KEYS = Object.freeze(["achievements", "moderation", "reactions", "popups"]);
  function cleanSettings(value) {
    if (!value || typeof value !== "object") return null;
    const result = {};
    for (const key of SETTING_KEYS) {
      if (typeof value[key] !== "boolean") return null;
      result[key] = value[key];
    }
    return result;
  }

  return Object.freeze({
    UUID, PERIOD, SOURCES, CATEGORIES, TIERS, NOTIFICATION_KINDS, FEEDBACK, SYSTEM_TYPES, SETTING_KEYS, TIER_COPY,
    POLL_INTERVAL_MS, REFOCUS_AFTER_MS,
    parseRoute, buildSearch, safeLink, validCursor, feedQuery, itemKey, appendItems, tierOf, attribution, postDescriptor,
    reactionLabel, categoryLabel, expiryText, describeRecognition, isStaffPost, RECOGNITION_FROM, digestCopy, recognitionState, badgeText, bellLabel, rejectionCopy, describeNotification, relativeTime,
    hasNewActivity, shouldPoll, celebrationDecision, celebrationCopy, celebrationAction, cleanSettings,
  });
});
