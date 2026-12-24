/* Browser data boundary. Production requests go only to same-origin BFF routes. */
(function attachDataAccess(root, factory) {
  const api = factory(root);
  root.AcademicArenaDataAccess = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis, function createModule(root) {
  "use strict";

  const CHARACTER_IDS = new Set(["omar", "mariam", "youssef", "amara", "tariq", "habiba2", "malek", "nour2", "zein",
    "kofi", "salwa", "dina", "rami", "amani", "jude", "zahra", "hassan", "mira", "tobi", "rana", "leo", "ines", "sara", "ari"]);
  const AVATAR_STYLES = new Set(["ink", "cartoon3d"]);
  const TONES = new Set(["mint", "coral", "gold", "paper", "blue", "lilac"]);
  const BADGES = new Set(["✦", "⚡", "♥", "★", ""]);
  const ROLES = new Set(["student", "moderator", "staff", "publisher", "admin"]);
  const REACTIONS = new Set(["heart", "clap", "fire"]);
  // Feed filters: Phase 1 vocabulary plus the Release 2 categories (the server decides which set applies).
  const CATEGORIES = new Set(["all", "academic", "consistency", "community", "projects", "certifications", "progress",
    "competitions", "career", "helping", "campus", "other"]);
  const TEMPLATES = Object.freeze({
    top3: { category: "academic" },
    workshop: { category: "consistency" },
    project: { category: "academic" },
    helped: { category: "community" },
  });
  const FIXTURE_PATH = "/fixtures/demo/academic-arena.json";
  const DEMO_V2_PATH = "/fixtures/demo/campus-wins-v2.json";
  const DEMO_LATEST_AT = "2026-12-08T09:00:00.000Z";
  const CAMPUS_WINS_FLAGS = ["notifications", "achievementNotifications", "autoCelebrations", "celebrationPopups", "homeWinsPreview", "engagementMetrics",
    "composerV2", "staffRecognition"];
  const ENGAGEMENT_EVENTS = new Set(["wins_view", "home_preview_view", "home_to_feed", "notification_open", "prompt_view"]);
  const NOTIFICATION_KINDS = new Set(["achievement.earned", "submission.approved", "submission.rejected", "reactions.received", "recognition.invited"]);
  const FEEDBACK_CODES = new Set(["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate", "description_removed"]);
  const REJECT_REASONS = ["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate"];
  const STAFF_RECOGNITION_STATUSES = new Set(["invited", "published", "withdrawn", "closed"]);
  const MODERATION_STATUSES = new Set(["pending", "approved", "rejected", "hidden", "removed", "withdrawn"]);
  const INVITATIONS = new Set(["open", "accepted", "declined"]);
  const RECOGNITION_STATES = new Set(["public", "private", "withdrawn", "awaiting_consent", "earlier"]);
  const NOTIFICATION_LINK = /^\/\?(win=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|page=wins&mine=1)$/;
  const DEFAULT_API_BASE = "/api";

  class ArenaDataError extends Error {
    constructor(message, code = "request_failed", details = []) {
      super(message);
      this.name = "ArenaDataError";
      this.code = code;
      this.details = details;
    }
  }

  const SERVER_ERROR_CODE = /^[a-z_]{2,40}$/;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const SUBMISSION_STATES = new Set(["pending", "approved", "rejected", "not_shown"]);
  const PUBLICATION_STATES = new Set(["live", "week_live", "draft", "previous", "withdrawn"]);

  function text(value, fallback = "") {
    return typeof value === "string" ? value.trim().slice(0, 120) : fallback;
  }

  function safeApiBase(value) {
    if (typeof value !== "string" || !/^\/(?!\/)[A-Za-z0-9/_-]*$/.test(value)) return DEFAULT_API_BASE;
    return value.replace(/\/+$/, "") || DEFAULT_API_BASE;
  }

  function sanitizeAvatar(value) {
    if (!value || typeof value !== "object") return null;
    const base = CHARACTER_IDS.has(value.base) ? value.base : null;
    const style = AVATAR_STYLES.has(value.style) ? value.style : null;
    if (!base || !style) return null;
    return {
      base,
      style,
      tone: TONES.has(value.tone) ? value.tone : "mint",
      badge: BADGES.has(value.badge) ? value.badge : "✦",
    };
  }

  // Server-computed public status of a student's own saved character. Anything
  // unexpected is "unknown", which the studio never presents as public.
  const CHARACTER_PUBLICATION_STATES = new Set(["not_saved", "saved_private", "display_off", "awaiting_link", "public"]);
  function publicationState(value) {
    return CHARACTER_PUBLICATION_STATES.has(value) ? value : "unknown";
  }

  function sanitizeBoardRow(value) {
    if (!value || typeof value !== "object") return null;
    const position = Number(value.position);
    const name = text(value.name);
    if (!Number.isInteger(position) || position < 1 || position > 10 || !name) return null;
    // A student's own opted-in character, only when every artwork field is allowlisted.
    if (value.personalized === true && CHARACTER_IDS.has(value.avatar) && AVATAR_STYLES.has(value.style) &&
        TONES.has(value.tone) && BADGES.has(value.badge)) {
      return { position, name, avatar: value.avatar, style: value.style, tone: value.tone, badge: value.badge, personalized: true };
    }
    // Character V2: a compact, versioned config of catalog keys. The server has
    // already authorized it (ownership, consent, link); the browser only checks
    // its shape, so nothing outside the trusted catalog is ever drawn.
    const v2 = globalThis.AcademicArenaAvatarCatalog;
    if (value.personalized === true && value.v2 && v2) {
      const check = v2.validateConfig(value.v2, { ownedItems: new Set(Object.keys(v2.items)) });
      if (check.ok) return { position, name, v2: check.config, personalized: true };
    }
    // Otherwise the staff-approved character for this publication row, if any;
    // with none, the page shows a neutral illustration.
    // A V2 row this page can't verify falls back to that row's reviewed default.
    if ((value.personalized !== true || value.v2) && CHARACTER_IDS.has(value.avatar)) return { position, name, avatar: value.avatar, personalized: false };
    return { position, name, personalized: false };
  }

  // A public V2 look: the server already checked ownership, so every catalogue
  // item counts as owned here; only shape and catalogue membership matter.
  function validV2(value) {
    const catalog = root.AcademicArenaAvatarCatalog;
    if (!catalog) return null;
    const result = catalog.validateConfig(value, { ownedItems: new Set(Object.keys(catalog.items)) });
    return result.ok ? result.config : null;
  }

  // The signed-in student's own character state from /api/me/character.
  function sanitizeCharacterState(value) {
    const catalog = root.AcademicArenaAvatarCatalog;
    if (!value || typeof value !== "object" || !catalog) return null;
    const owned = Array.isArray(value.owned) ? value.owned.filter((name) => Object.hasOwn(catalog.collections, name)) : [];
    const ownedItems = new Set(Object.keys(catalog.items).filter((key) => owned.includes(catalog.items[key].collection)));
    const v2Check = value.v2 ? catalog.validateConfig(value.v2, { ownedItems }) : null;
    return {
      activeLook: value.activeLook === "v2" || value.activeLook === "classic" ? value.activeLook : null,
      revision: Number.isSafeInteger(value.revision) && value.revision >= 0 ? value.revision : 0,
      classic: value.classic ? sanitizeAvatar(value.classic) : null,
      v2: v2Check?.ok ? v2Check.config : null,
      showOnLeaderboard: value.showOnLeaderboard === true,
      showOnCampusWins: value.showOnCampusWins === true,
      studioEnabled: value.studioEnabled === true,
      owned: owned.includes("essentials") ? owned : ["essentials", ...owned],
      grants: Array.isArray(value.grants)
        ? value.grants.filter((grant) => grant && owned.includes(grant.collection) && typeof grant.period === "string")
          .slice(0, 50).map((grant) => ({ collection: grant.collection, period: text(grant.period), grantedAt: text(grant.grantedAt) }))
        : [],
      publication: publicationState(value.publication),
      stale: value.stale === true,
    };
  }

  // Campus Wins V2: celebrations are system posts with their own template keys.
  const SYSTEM_TYPES = Object.freeze({ rank_champion: "champion", rank_podium: "podium", rank_elite: "elite" });
  const TIERS = new Set(["champion", "podium", "elite"]);
  const PERIOD_LABEL = /^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$/;
  const SOURCES = new Set(["all", "students", "celebrations", "staff"]);
  const PROMPT_KEY = /^[a-z][a-z0-9_]{2,47}$/;

  // Release 2 helpers. The catalogue and the text rule are separate assets; without them (tests, old pages) the four
  // Phase 1 templates still work and descriptions are dropped rather than shown unchecked.
  const catalogue = () => root.AcademicArenaWinCatalog || null;
  const textRule = () => root.AcademicArenaWinText || null;
  function plainDescription(value) {
    const rule = textRule();
    if (typeof value !== "string" || !rule) return "";
    const checked = rule.checkText(value);
    return checked.ok && checked.text ? checked.text : "";
  }
  function plainLine(value, max) {
    return typeof value === "string" && !/[\u0000-\u001f\u007f<>`]/.test(value) ? value.trim().slice(0, max) : "";
  }
  function templateInfo(type) {
    const catalog = catalogue();
    // category keeps the Phase 1 meaning for the four original templates; topic is the Release 2 category (cards, filters).
    if (Object.hasOwn(TEMPLATES, type)) return { source: "student", category: TEMPLATES[type].category, topic: catalog?.categoryOf(type) || TEMPLATES[type].category };
    if (catalog?.isStudentTemplate(type)) return { source: "student", category: catalog.categoryOf(type), topic: catalog.categoryOf(type) };
    if (catalog?.isStaffTemplate(type)) return { source: "staff", category: "recognition", topic: "recognition" };
    return null;
  }

  function isoOrNull(value) {
    return typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : null;
  }

  function cursorOrNull(value) {
    return typeof value === "string" && /^[\x21-\x7e]{1,512}$/.test(value) ? value : null;
  }

  function sanitizeWin(value, includeViewerReaction = false) {
    if (!value || typeof value !== "object") return null;
    const id = text(value.id);
    const author = text(value.author);
    const avatar = CHARACTER_IDS.has(value.avatar) ? value.avatar : null;
    const style = AVATAR_STYLES.has(value.style) ? value.style : null;
    const system = Object.hasOwn(SYSTEM_TYPES, value.type);
    const info = system ? null : templateInfo(value.type);
    const type = system || info ? value.type : null;
    const created = text(value.created);
    const counts = Array.isArray(value.counts) && value.counts.length === 3
      ? value.counts.map((count) => Number.isSafeInteger(count) && count >= 0 ? count : 0)
      : [0, 0, 0];
    if (!id || !author || !type || !created) return null;
    // Release B2 (issue #25): the author's consented current look, or none
    // at all (the page draws a neutral figure). Never a default character.
    const win = { id, author, type, category: system ? "academic" : info.category, created, counts };
    if (info && info.topic !== info.category) win.topic = info.topic;
    const v2 = value.v2 ? validV2(value.v2) : null;
    if (v2) win.v2 = v2;
    else if (avatar && style) Object.assign(win, { avatar, style });
    if (system) {
      // A celebration must say which tier and period it celebrates; its tier
      // always agrees with its template key.
      const period = typeof value.period === "string" && PERIOD_LABEL.test(value.period) ? value.period : "";
      Object.assign(win, { source: "system", tier: SYSTEM_TYPES[type] });
      if (period) win.period = period;
      if (typeof value.periodId === "string" && PERIOD_LABEL.test(value.periodId)) win.periodId = value.periodId;
    } else if (info.source === "staff") {
      // A staff recognition: a plain thank-you with no score, XP or rank implied.
      win.source = "staff";
    } else if (value.source === "student") {
      win.source = "student";
    }
    // Student-written text: re-checked here and only ever drawn with textContent. A value that fails the rule is dropped.
    const description = system ? "" : plainDescription(value.description);
    if (description) win.description = description;
    const prompt = system || info.source !== "student" ? "" : plainLine(value.prompt, 110);
    if (prompt) win.prompt = prompt;
    const createdAt = isoOrNull(value.createdAt);
    if (createdAt && (system || value.source === "student" || value.source === "staff")) win.createdAt = createdAt;
    if (includeViewerReaction) win.myReaction = REACTIONS.has(value.myReaction) ? value.myReaction : null;
    return win;
  }

  // A Staff Desk queue row: the public card fields plus what only a reviewer sees (status, full description, the
  // prompt it answers, the last reason code and exact time). Never rendered with innerHTML.
  function sanitizeQueueItem(value) {
    const win = sanitizeWin(value, false);
    if (!win) return null;
    win.status = MODERATION_STATUSES.has(value.status) ? value.status : "pending";
    if (typeof value.moderated === "string") win.moderated = text(value.moderated);
    if (REJECT_REASONS.includes(value.reason) || value.reason === "description_removed") win.reason = value.reason;
    const created = isoOrNull(value.createdAt);
    if (created) win.createdAt = created;
    if (value.source === "system" && win.source !== "system") win.source = "system";
    return win;
  }

  // A look for a digest face: consented V2 or classic, otherwise a neutral figure ({}).
  function sanitizeFace(value) {
    if (!value || typeof value !== "object") return {};
    const v2 = value.v2 ? validV2(value.v2) : null;
    if (v2) return { v2 };
    if (CHARACTER_IDS.has(value.avatar) && AVATAR_STYLES.has(value.style)) return { avatar: value.avatar, style: value.style };
    return {};
  }

  function sanitizeDigest(value) {
    if (!value || typeof value !== "object") return null;
    const period = typeof value.period === "string" && PERIOD_LABEL.test(value.period) ? value.period : "";
    const count = Number.isSafeInteger(value.count) && value.count >= 1 && value.count <= 100000 ? value.count : 0;
    if (!period || !count) return null;
    const champions = Number.isSafeInteger(value.champions) && value.champions >= 0 ? Math.min(value.champions, count) : 0;
    const faces = Array.isArray(value.faces) ? value.faces.slice(0, 3).map(sanitizeFace) : [];
    // The stable period id drives the "see all" filter (labels can repeat); demo data falls back to the label.
    const periodId = typeof value.periodId === "string" && PERIOD_LABEL.test(value.periodId) ? value.periodId : period;
    const digest = { kind: "digest", period, periodId, count, champions, faces };
    const createdAt = isoOrNull(value.createdAt);
    if (createdAt) digest.createdAt = createdAt;
    return digest;
  }

  // One feed item of the V2 contract; anything malformed is dropped, never repaired.
  function sanitizeFeedItem(value) {
    if (!value || typeof value !== "object") return null;
    if (value.kind === "digest") return sanitizeDigest(value);
    if (value.kind === "post") {
      const post = sanitizeWin(value.post, false);
      return post ? { kind: "post", post } : null;
    }
    return null;
  }

  function sanitizeFeedPage(payload) {
    if (!payload || typeof payload !== "object") return null;
    // The V1 shape ({ posts }) is still understood until every deployment answers with items.
    const raw = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.posts)
      ? payload.posts.map((post) => ({ kind: "post", post })) : null;
    if (!raw) return null;
    return { items: raw.map(sanitizeFeedItem).filter(Boolean), next: cursorOrNull(payload.next) };
  }

  function sanitizeCelebration(value) {
    if (!value || typeof value !== "object" || !UUID.test(String(value.id)) || !TIERS.has(value.tier)) return null;
    const period = typeof value.period === "string" && PERIOD_LABEL.test(value.period) ? value.period : "";
    return { id: value.id, tier: value.tier, period };
  }

  function sanitizeNotification(value) {
    if (!value || typeof value !== "object" || !UUID.test(String(value.id)) || !NOTIFICATION_KINDS.has(value.kind)) return null;
    const createdAt = isoOrNull(value.createdAt);
    if (!createdAt) return null;
    const available = value.available !== false;
    const item = {
      id: value.id,
      kind: value.kind,
      count: Number.isSafeInteger(value.count) && value.count >= 1 ? Math.min(value.count, 100000) : 1,
      createdAt,
      read: value.read === true,
      available,
    };
    if (TIERS.has(value.tier)) item.tier = value.tier;
    if (typeof value.period === "string" && PERIOD_LABEL.test(value.period)) item.period = value.period;
    if (INVITATIONS.has(value.invitation)) item.invitation = value.invitation;
    if (FEEDBACK_CODES.has(value.feedback)) item.feedback = value.feedback;
    if (value.kind === "recognition.invited" && UUID.test(String(value.recognitionId))) item.recognitionId = value.recognitionId;
    // An unavailable item never carries a destination; any other link must be one of the two known shapes.
    if (available && typeof value.link === "string" && NOTIFICATION_LINK.test(value.link)) item.link = value.link;
    return item;
  }

  function sanitizeRecognitionItem(value) {
    if (!value || typeof value !== "object" || !TIERS.has(value.tier) || !RECOGNITION_STATES.has(value.state)) return null;
    const period = typeof value.period === "string" && PERIOD_LABEL.test(value.period) ? value.period : "";
    const item = { tier: value.tier, period, state: value.state };
    if (UUID.test(String(value.postId)) && value.state === "public") item.postId = value.postId;
    const earnedAt = isoOrNull(value.earnedAt);
    if (earnedAt) item.earnedAt = earnedAt;
    return item;
  }

  function sanitizeRecognition(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.items)) throw new ArenaDataError("Recognition is unavailable.", "unavailable");
    return {
      autoCelebrate: value.autoCelebrate === true,
      canRestore: Number.isSafeInteger(value.canRestore) && value.canRestore >= 0 ? value.canRestore : 0,
      items: value.items.slice(0, 100).map(sanitizeRecognitionItem).filter(Boolean),
    };
  }

  function cleanSettings(value) {
    if (!value || typeof value !== "object") return null;
    const result = {};
    for (const key of ["achievements", "moderation", "reactions", "popups"]) {
      if (typeof value[key] !== "boolean") return null;
      result[key] = value[key];
    }
    return result;
  }

  function sanitizeSession(value) {
    if (!value || value.authenticated !== true || !value.user || typeof value.user !== "object") {
      return { authenticated: false };
    }
    const role = ROLES.has(value.user.role) ? value.user.role : "student";
    const user = {
      role,
      mustChangePassword: value.user.mustChangePassword === true,
    };
    if (role !== "student") {
      user.mfaRequired = value.user.mfaRequired === true;
      user.mfaSetupRequired = value.user.mfaSetupRequired === true;
    }
    const avatar = sanitizeAvatar(value.user.avatar);
    if (avatar) user.avatar = avatar;
    return { authenticated: true, user };
  }

  // V1 public boards are level-only: Level 4, 5, or 6.
  const WEEK_KEY = /^20\d{2}-\d{2}:[1-9]\d?$/;
  function validFilters(filters = {}) {
    const level = String(filters.level || "");
    if (!["4", "5", "6"].includes(level)) {
      throw new ArenaDataError("Choose a valid level.", "invalid_filters");
    }
    return filters.week ? { level, week: WEEK_KEY.test(filters.week) ? filters.week : "" } : { level };
  }

  // Published weeks, oldest first. Anything unexpected is dropped, never guessed.
  function sanitizeWeeks(value) {
    return (Array.isArray(value) ? value : []).slice(0, 60)
      .filter((item) => item && WEEK_KEY.test(item.key) && item.key === `${item.year}:${item.week}`)
      .map((item) => ({ key: item.key, year: item.year, week: item.week, latest: item.latest === true,
        basis: item.basis === "weight_then_grades" ? item.basis : "quizzes_then_scores" }))
      .sort((a, b) => a.year.localeCompare(b.year) || a.week - b.week);
  }

  function copyCounts(counts) {
    return Array.isArray(counts) && counts.length === 3
      ? counts.map((count) => Number.isSafeInteger(count) && count >= 0 ? count : 0)
      : [0, 0, 0];
  }

  function createArenaDataAccess(options = {}) {
    const runtime = root.ARENA_CONFIG || {};
    const requestedMode = options.mode === "demo"
      ? "demo"
      : options.mode === "production"
        ? "production"
        : runtime.mode === "demo" ? "demo" : "production";
    const hostname = String(options.hostname ?? root.location?.hostname ?? "").toLowerCase();
    const isLoopbackHost = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
    const mode = requestedMode === "demo" && isLoopbackHost ? "demo" : "production";
    const apiBase = safeApiBase(options.apiBase || runtime.apiBase);
    const fetchImpl = options.fetchImpl || (typeof root.fetch === "function" ? root.fetch.bind(root) : null);
    const storage = options.storage || (() => {
      try { return root.localStorage; } catch { return null; }
    })();
    let csrfToken = "";
    let fixturePromise;

    async function request(method, route, body, csrf = true) {
      if (!fetchImpl) throw new ArenaDataError("Service unavailable.", "unavailable");
      const headers = { Accept: "application/json" };
      const options = { method, mode: "same-origin", redirect: "error", credentials: "same-origin", headers, cache: "no-store" };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
      }
      if (csrf && csrfToken && !["GET", "HEAD"].includes(method)) headers["X-CSRF-Token"] = csrfToken;
      let response;
      try {
        response = await fetchImpl(apiBase + route, options);
      } catch {
        throw new ArenaDataError("Service unavailable.", "unavailable");
      }
      let payload = {};
      try { payload = await response.json(); } catch {}
      if (!response.ok) {
        if (route === "/auth/login" && [401, 429].includes(response.status)) {
          throw new ArenaDataError("Could not sign you in. Check your details or try again later.",
            response.status === 429 ? "rate_limited" : "invalid_credentials");
        }
        const serverCode = typeof payload?.error === "string" && SERVER_ERROR_CODE.test(payload.error) ? payload.error : "";
        const details = Array.isArray(payload?.errors)
          ? payload.errors.slice(0, 25).map((item) => ({
              line: Number.isSafeInteger(item?.line) ? item.line : 0,
              message: text(item?.message, "Invalid value."),
            }))
          : typeof payload?.reason === "string" && SERVER_ERROR_CODE.test(payload.reason) ? [{ line: 0, message: payload.reason }] : [];
        throw new ArenaDataError("Request could not be completed.",
          response.status === 401 ? "unauthorized" : serverCode || "request_failed", details);
      }
      return payload;
    }

    async function loadFixture() {
      if (mode !== "demo") throw new ArenaDataError("Fictional fixtures are disabled.", "fixture_disabled");
      if (!fixturePromise) {
        fixturePromise = requestFixture();
      }
      return fixturePromise;
    }

    async function requestFixture() {
      if (!fetchImpl) throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
      let response;
      try {
        response = await fetchImpl(FIXTURE_PATH, {
          method: "GET",
          mode: "same-origin",
          redirect: "error",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
      } catch {
        throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
      }
      if (!response.ok) throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
      try {
        const fixture = await response.json();
        if (fixture?.mode !== "fictional-demo" || !Array.isArray(fixture.students) || !Array.isArray(fixture.wins)) {
          throw new Error("invalid fixture");
        }
        return fixture;
      } catch {
        throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
      }
    }

    function storageRead(key, fallback) {
      try {
        const raw = storage?.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    }

    function storageWrite(key, value) {
      try {
        storage?.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    }

    function demoRows(students, filters) {
      if (filters.level === "4") {
        return students.slice(0, 10).map((student, index) => sanitizeBoardRow({
          position: index + 1,
          name: student.name,
          avatar: student.avatar,
          style: student.style,
          ...(student.v2 ? { v2: student.v2, personalized: true } : {}),
        })).filter(Boolean);
      }
      const scope = "level|" + filters.level;
      function score(student) {
        let value = 2166136261;
        for (const character of scope + "|" + student.avatar) {
          value ^= character.charCodeAt(0);
          value = Math.imul(value, 16777619) >>> 0;
        }
        return value;
      }
      return [...students]
        .sort((first, second) => score(first) - score(second))
        .slice(0, 10)
        .map((student, index) => sanitizeBoardRow({
          position: index + 1,
          name: student.name,
          avatar: student.avatar,
          style: student.style,
          ...(student.v2 ? { v2: student.v2, personalized: true } : {}),
        }))
        .filter(Boolean);
    }

    let featuresRequest;
    function featuresPayload() {
      if (!featuresRequest) featuresRequest = request("GET", "/public/features");
      return featuresRequest;
    }

    // ---- Fictional demo of Campus Wins V2 (assets/demo/campus-wins-v2.json, copied only into demo builds) ----
    let demoV2Promise;
    function loadDemoV2() {
      if (mode !== "demo") throw new ArenaDataError("Fictional fixtures are disabled.", "fixture_disabled");
      if (!demoV2Promise) {
        demoV2Promise = (async () => {
          const response = await fetchImpl(DEMO_V2_PATH, { method: "GET", mode: "same-origin", redirect: "error", credentials: "same-origin", headers: { Accept: "application/json" }, cache: "no-store" });
          if (!response.ok) throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
          const data = await response.json();
          if (data?.mode !== "fictional-demo" || !Array.isArray(data.celebrations)) throw new ArenaDataError("Demo fixture unavailable.", "unavailable");
          return data;
        })();
        demoV2Promise.catch(() => { demoV2Promise = undefined; });
      }
      return demoV2Promise;
    }

    function demoDecorate(post, own, source) {
      const myReaction = REACTIONS.has(own[post.id]) ? own[post.id] : null;
      const counts = copyCounts(post.counts);
      if (myReaction) counts[["heart", "clap", "fire"].indexOf(myReaction)] += 1;
      return sanitizeWin({ ...post, source, counts, myReaction }, true);
    }

    const demoRecognitionState = () => ({ accepted: [], declined: [], revoked: [], ...storageRead("arena-v1-demo-recognitions", {}) });
    const demoNotificationId = (inviteId) => inviteId.replace(/^e3/, "e4");

    async function demoPosts() {
      const [fixture, v2] = await Promise.all([loadFixture(), loadDemoV2()]);
      const own = storageRead("arena-v1-demo-reactions", {});
      const r2 = v2.r2 || {};
      const recognitions = demoRecognitionState();
      const acceptedStaff = (r2.invites || []).filter((invite) => recognitions.accepted.includes(invite.id) && !recognitions.revoked.includes(invite.id)).map((invite) => invite.post);
      const students = [...(r2.students || []), ...fixture.wins].map((post) => demoDecorate(post, own, "student")).filter(Boolean)
        .sort((a, b) => (b.createdAt ? Date.parse(b.createdAt) : 0) - (a.createdAt ? Date.parse(a.createdAt) : 0));
      return {
        students,
        staff: [...acceptedStaff, ...(r2.staff || [])].map((post) => demoDecorate(post, own, "staff")).filter(Boolean),
        celebrations: v2.celebrations.map((post) => demoDecorate(post, own, "system")).filter(Boolean),
        digests: v2.digests.map(sanitizeDigest).filter(Boolean),
      };
    }

    async function demoPost(id) {
      const { students, celebrations, staff } = await demoPosts();
      return [...celebrations, ...students, ...staff].find((post) => post.id === id) || null;
    }

    const DEMO_PAGE = 3;
    async function demoFeed({ category, source, period, cursor }) {
      const { students, celebrations, digests, staff } = await demoPosts();
      const post = (item) => ({ kind: "post", post: item });
      let items;
      let next = null;
      if (source === "staff") {
        items = staff.map(post);
      } else if (source === "celebrations") {
        const all = celebrations.filter((item) => !period || item.period === period || item.periodId === period);
        const offset = cursor && /^o\d{1,4}$/.test(cursor) ? Number(cursor.slice(1)) : 0;
        items = all.slice(offset, offset + DEMO_PAGE).map(post);
        if (offset + DEMO_PAGE < all.length) next = "o" + (offset + DEMO_PAGE);
      } else {
        const own = students.filter((item) => category === "all" || item.category === category || item.topic === category).map(post);
        // The digest stands in for a period's celebrations in the "All" feed only.
        if (source === "students" || category !== "all") items = own;
        else {
          // Staff recognitions are woven in sparsely (never popularity-ranked): after the 2nd and 5th student wins.
          const woven = [...own];
          staff.slice(0, 2).forEach((item, index) => woven.splice(2 + index * 3, 0, post(item)));
          items = [...digests.map((digest) => ({ ...digest })), ...woven];
        }
      }
      return { state: items.length ? "ok" : "empty", items, next };
    }

    async function demoHome() {
      const { students, celebrations, digests } = await demoPosts();
      const champion = celebrations.find((item) => item.tier === "champion");
      const items = [champion && { kind: "post", post: champion }, digests[0], students[0] && { kind: "post", post: students[0] }].filter(Boolean).slice(0, 3);
      return { state: items.length ? "ok" : "empty", items };
    }

    // The fictional preview mirrors the production limits (one a day, five a week) so the composer shows real feedback.
    const DEMO_LIMITS = { daily: 1, weekly: 5 };
    function demoUsage(items) {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
      const mine = (Array.isArray(items) ? items : []).filter((item) => typeof item?.createdAt === "string");
      return { daily: mine.filter((item) => item.createdAt.slice(0, 10) === today).length,
        weekly: mine.filter((item) => now.getTime() - Date.parse(item.createdAt) < 7 * 86400000).length, nextDay: tomorrow };
    }

    const demoState = () => ({ read: [], invitations: {}, settings: { achievements: true, moderation: true, reactions: true, popups: true }, auto: false, restored: false, seen: null,
      ...storageRead("arena-v1-demo-notifications", {}) });
    const demoSave = (state) => storageWrite("arena-v1-demo-notifications", state);
    async function demoNotifications() {
      const v2 = await loadDemoV2();
      const state = demoState();
      const now = Date.now();
      const base = (Array.isArray(v2.notifications) ? v2.notifications : []).map((item) => {
        const read = item.read === true || state.read.includes(item.id);
        const invitation = item.invitation ? (state.invitations[item.id] || item.invitation) : undefined;
        return sanitizeNotification({ ...item, createdAt: new Date(now - (Number(item.ageMinutes) || 0) * 60000).toISOString(), read, invitation });
      }).filter(Boolean);
      const recognitions = demoRecognitionState();
      const invites = (v2.r2?.invites || []).filter((invite) => !recognitions.declined.includes(invite.id) && !recognitions.revoked.includes(invite.id)).map((invite) => {
        const id = demoNotificationId(invite.id);
        return sanitizeNotification({ id, kind: "recognition.invited", recognitionId: invite.id, link: "/?page=wins&mine=1",
          createdAt: new Date(now - (Number(invite.ageMinutes) || 0) * 60000).toISOString(),
          read: state.read.includes(id) || recognitions.accepted.includes(invite.id) });
      }).filter(Boolean);
      return [...invites, ...base].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }

    const publicApi = {
      async getCatalog(filters) {
        const level = String(filters?.level || "");
        const semester = String(filters?.semester || "");
        if (!["4", "5", "6"].includes(level) || !["1", "2"].includes(semester)) {
          throw new ArenaDataError("Choose a valid level and semester.", "invalid_filters");
        }
        if (mode === "demo") {
          try {
            const fixture = await loadFixture();
            return { state: "ok", groups: fixture.catalog.groups, modules: fixture.catalog.modules };
          } catch {
            return { state: "unavailable", groups: [], modules: {} };
          }
        }
        try {
          const query = new URLSearchParams({ level, semester });
          const payload = await request("GET", "/public/catalog?" + query.toString());
          if (!payload || typeof payload !== "object" || !Array.isArray(payload.groups) ||
              !payload.modules || typeof payload.modules !== "object" || Array.isArray(payload.modules)) {
            return { state: "unavailable", groups: [], modules: {} };
          }
          const groups = Array.isArray(payload.groups)
            ? payload.groups.filter((group) => group && typeof group.key === "string" && typeof group.label === "string")
                .map((group) => ({ key: group.key.slice(0, 60), label: group.label.slice(0, 80) }))
            : [];
          if (payload.groups.length > 0 && groups.length === 0) {
            return { state: "unavailable", groups: [], modules: {} };
          }
          const modules = {};
          if (payload.modules && typeof payload.modules === "object" && !Array.isArray(payload.modules)) {
            for (const [group, items] of Object.entries(payload.modules)) {
              if (Array.isArray(items)) {
                modules[group.slice(0, 60)] = items
                  .filter((item) => item && typeof item.key === "string" && typeof item.label === "string")
                  .map((item) => ({ key: item.key.slice(0, 60), label: item.label.slice(0, 80) }));
              }
            }
          }
          return { state: groups.length ? "ok" : "empty", groups, modules };
        } catch {
          return { state: "unavailable", groups: [], modules: {} };
        }
      },

      // Rollout switches decided by the database owner; anything unexpected means off.
      async getFeatures() {
        const off = { studentSignIn: false, avatarPersonalization: false, welcomeDialog: false, characterStudioV2: false };
        if (mode === "demo") return { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true };
        try {
          const payload = await featuresPayload();
          return {
            studentSignIn: payload?.studentSignIn === true,
            avatarPersonalization: payload?.avatarPersonalization === true,
            welcomeDialog: payload?.welcomeDialog === true,
            characterStudioV2: payload?.characterStudioV2 === true,
          };
        } catch {
          return off;
        }
      },

      // Campus Wins V2 switches (effective booleans from the server; any failure means all off).
      async getCampusWinsFeatures() {
        const off = Object.fromEntries(CAMPUS_WINS_FLAGS.map((flag) => [flag, false]));
        // The fictional demo shows every surface except first-party counters (it makes no network calls).
        if (mode === "demo") return { ...Object.fromEntries(CAMPUS_WINS_FLAGS.map((flag) => [flag, true])), engagementMetrics: false };
        try {
          const raw = (await featuresPayload())?.campusWins;
          if (!raw || typeof raw !== "object") return off;
          return Object.fromEntries(CAMPUS_WINS_FLAGS.map((flag) => [flag, raw[flag] === true]));
        } catch {
          return off;
        }
      },

      // The weekly prompt in force, or null (flag off, nothing scheduled, outside a teaching term).
      async getWeeklyPrompt() {
        const clean = (value) => {
          const key = typeof value?.key === "string" && PROMPT_KEY.test(value.key) ? value.key : "";
          const promptText = plainLine(value?.text, 110);
          const catalog = catalogue();
          if (!key || !promptText || !catalog?.isStudentTemplate(value?.templateKey) || !catalog.category(value?.category)) return null;
          return { key, text: promptText, templateKey: value.templateKey, category: value.category,
            weekStart: /^\d{4}-\d{2}-\d{2}$/.test(String(value.weekStart)) ? value.weekStart : "", weekEnd: /^\d{4}-\d{2}-\d{2}$/.test(String(value.weekEnd)) ? value.weekEnd : "" };
        };
        if (mode === "demo") {
          try { return { prompt: clean((await loadDemoV2()).r2?.prompt) }; } catch { return { prompt: null }; }
        }
        try {
          return { prompt: clean((await request("GET", "/public/campus-wins/prompt"))?.prompt) };
        } catch {
          return { prompt: null };
        }
      },

      // The V2 feed: posts and digests, one page at a time (keyset cursor).
      async getFeed(input = {}) {
        const category = CATEGORIES.has(input.category) ? input.category : "all";
        const source = SOURCES.has(input.source) ? input.source : "all";
        const period = typeof input.period === "string" && PERIOD_LABEL.test(input.period) ? input.period : "";
        const cursor = input.cursor === undefined || input.cursor === null ? null : cursorOrNull(input.cursor);
        if (input.cursor !== undefined && input.cursor !== null && !cursor) throw new ArenaDataError("Invalid page.", "invalid_cursor");
        if (mode === "demo") {
          try {
            return await demoFeed({ category, source, period, cursor });
          } catch {
            return { state: "unavailable", items: [], next: null };
          }
        }
        const params = new URLSearchParams();
        if (category !== "all") params.set("category", category);
        if (source !== "all") params.set("source", source);
        if (period) params.set("period", period);
        if (cursor) params.set("cursor", cursor);
        try {
          const query = params.toString();
          const page = sanitizeFeedPage(await request("GET", "/public/campus-wins" + (query ? "?" + query : "")));
          if (!page) return { state: "unavailable", items: [], next: null };
          return { state: page.items.length ? "ok" : "empty", items: page.items, next: page.items.length ? page.next : null };
        } catch {
          return { state: "unavailable", items: [], next: null };
        }
      },

      // One public post by id. "not_found" is identical for every hidden reason.
      async getWin(id) {
        if (!UUID.test(String(id))) return { state: "not_found", post: null };
        if (mode === "demo") {
          try {
            const post = await demoPost(String(id));
            return post ? { state: "ok", post } : { state: "not_found", post: null };
          } catch {
            return { state: "unavailable", post: null };
          }
        }
        try {
          const post = sanitizeWin((await request("GET", "/public/campus-wins/" + encodeURIComponent(id)))?.post);
          return post ? { state: "ok", post } : { state: "unavailable", post: null };
        } catch (error) {
          return error?.code === "not_found" ? { state: "not_found", post: null } : { state: "unavailable", post: null };
        }
      },

      async getLatest() {
        if (mode === "demo") return { latestAt: DEMO_LATEST_AT };
        try {
          return { latestAt: isoOrNull((await request("GET", "/public/campus-wins/latest"))?.latestAt) };
        } catch {
          return { latestAt: null };
        }
      },

      // At most three items for the home strip; empty when the preview is off.
      async getHome() {
        if (mode === "demo") {
          try {
            return await demoHome();
          } catch {
            return { state: "unavailable", items: [] };
          }
        }
        try {
          const payload = await request("GET", "/public/campus-wins/home");
          const items = Array.isArray(payload?.items) ? payload.items.slice(0, 3).map(sanitizeFeedItem).filter(Boolean) : [];
          return { state: items.length ? "ok" : "empty", items };
        } catch {
          return { state: "unavailable", items: [] };
        }
      },

      // Fire and forget first-party counters: an event name and at most a coarse source. Never throws.
      trackEngagement(event, source) {
        if (mode === "demo" || !ENGAGEMENT_EVENTS.has(event)) return;
        const body = { event };
        if (source === "student" || source === "system" || source === "staff") body.source = source;
        void request("POST", "/public/engagement", body).catch(() => {});
      },

      async getLeaderboard(input) {
        const filters = validFilters(input);
        if (mode === "demo") {
          try {
            const fixture = await loadFixture();
            const rows = demoRows(fixture.students, filters);
            return rows.length
              ? { state: "ok", publishedAt: fixture.publishedAt || null, releaseLabel: "Fictional demo", rows }
              : { state: "empty", publishedAt: null, releaseLabel: null, rows: [] };
          } catch {
            return { state: "unavailable", publishedAt: null, releaseLabel: null, rows: [] };
          }
        }
        const unavailable = { state: "unavailable", publishedAt: null, releaseLabel: null, rows: [] };
        const query = new URLSearchParams(filters);
        try {
          const payload = await request("GET", "/public/leaderboards?" + query.toString());
          if (!payload || typeof payload !== "object" || !Array.isArray(payload.rows) || payload.rows.length > 10) {
            return unavailable;
          }
          const rows = payload.rows.map(sanitizeBoardRow).filter(Boolean);
          if (rows.length !== payload.rows.length) return unavailable;
          const label = text(payload.releaseLabel);
          const week = WEEK_KEY.test(payload.week) ? payload.week : null;
          // Never show one week's rows under another week's label.
          if (filters.week && rows.length && week !== filters.week) return unavailable;
          return {
            week,
            weeks: sanitizeWeeks(payload.weeks),
            state: rows.length ? "ok" : "empty",
            publishedAt: text(payload.publishedAt) || null,
            releaseLabel: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(label) ? label : null,
            rows,
          };
        } catch {
          return unavailable;
        }
      },

      async getWins(category = "all") {
        if (!CATEGORIES.has(category)) throw new ArenaDataError("Choose an approved category.", "invalid_filter");
        if (mode === "demo") {
          try {
            const fixture = await loadFixture();
            const own = storageRead("arena-v1-demo-reactions", {});
            const posts = fixture.wins
              .filter((post) => category === "all" || TEMPLATES[post.type]?.category === category)
              .map((post) => {
                const myReaction = REACTIONS.has(own[post.id]) ? own[post.id] : null;
                const counts = copyCounts(post.counts);
                if (myReaction) counts[["heart", "clap", "fire"].indexOf(myReaction)] += 1;
                return sanitizeWin({ ...post, counts, myReaction }, true);
              })
              .filter(Boolean);
            return { state: posts.length ? "ok" : "empty", posts };
          } catch {
            return { state: "unavailable", posts: [] };
          }
        }
        try {
          const query = new URLSearchParams({ category });
          const payload = await request("GET", "/public/campus-wins?" + query.toString());
          if (!payload || typeof payload !== "object" || !Array.isArray(payload.posts)) {
            return { state: "unavailable", posts: [] };
          }
          const posts = payload.posts.map(sanitizeWin).filter(Boolean);
          if (posts.length !== payload.posts.length) return { state: "unavailable", posts: [] };
          return { state: posts.length ? "ok" : "empty", posts };
        } catch {
          return { state: "unavailable", posts: [] };
        }
      },
    };

    const auth = {
      async getSession() {
        if (mode === "demo") return { authenticated: false };
        try {
          const payload = await request("GET", "/auth/session", undefined, false);
          csrfToken = text(payload.csrfToken);
          return sanitizeSession(payload);
        } catch (error) {
          // Keep the CSRF token through a transient failure: the session may still be valid.
          if (error?.code === "unauthorized") csrfToken = "";
          // A network or server failure is "couldn't check", not "signed out":
          // the caller may retry instead of showing a false SIGN IN state.
          return error?.code === "unauthorized" ? { authenticated: false } : { authenticated: false, unavailable: true };
        }
      },
      async signIn(credentials) {
        if (mode === "demo") throw new ArenaDataError("Sign-in is not connected in the fictional preview.", "unavailable");
        if (!credentials || typeof credentials.username !== "string" || typeof credentials.password !== "string" ||
            credentials.username.length < 2 || credentials.username.length > 80 ||
            credentials.password.length < 1 || credentials.password.length > 256) {
          throw new ArenaDataError("Invalid username or password.", "invalid_credentials");
        }
        try {
          const payload = await request("POST", "/auth/login", {
            username: credentials.username,
            password: credentials.password,
          }, false);
          csrfToken = text(payload.csrfToken);
          return sanitizeSession(payload);
        } catch (error) {
          if (error.code === "invalid_credentials" || error.code === "rate_limited") throw error;
          throw new ArenaDataError("Sign-in is temporarily unavailable.", "unavailable");
        }
      },
      async signOut() {
        if (mode === "demo") return { authenticated: false };
        await request("POST", "/auth/logout", {});
        csrfToken = "";
        return { authenticated: false };
      },
      async changePassword(oldPassword, newPassword) {
        if (mode === "demo") throw new ArenaDataError("Password changes are not connected in the fictional preview.", "unavailable");
        if (typeof oldPassword !== "string" || typeof newPassword !== "string" ||
            newPassword.length < 15 || newPassword.length > 128) {
          throw new ArenaDataError("Choose a new password with at least 15 characters.", "invalid_password");
        }
        const payload = await request("POST", "/auth/change-password", { oldPassword, newPassword });
        // Students are signed straight back in with the new password; staff
        // (and any fallback) sign in again themselves.
        if (payload?.changed === true && payload?.authenticated === true) {
          csrfToken = text(payload.csrfToken);
          return { changed: true, ...sanitizeSession(payload) };
        }
        if (payload?.changed === true) {
          csrfToken = "";
          return { changed: true, authenticated: false };
        }
        return payload;
      },
      async enrollMfa() {
        if (mode === "demo") throw new ArenaDataError("Staff MFA is unavailable in the fictional preview.", "unavailable");
        const payload = await request("POST", "/auth/mfa/enroll", {});
        if (typeof payload?.secret !== "string" || payload.secret.length < 16) {
          throw new ArenaDataError("Staff security setup is temporarily unavailable.", "unavailable");
        }
        return { secret: payload.secret };
      },
      async verifyMfa(code) {
        if (mode === "demo") throw new ArenaDataError("Staff MFA is unavailable in the fictional preview.", "unavailable");
        if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
          throw new ArenaDataError("Enter the six-digit authenticator code.", "invalid_code");
        }
        const payload = await request("POST", "/auth/mfa/verify", { code });
        const nextSession = sanitizeSession(payload);
        if (!nextSession.authenticated || nextSession.user.mfaRequired) {
          throw new ArenaDataError("Staff verification could not be completed.", "verification_failed");
        }
        return nextSession;
      },
    };

    const student = {
      // The student's own level and rank in one published week (never a score).
      async getStanding(week) {
        if (mode === "demo" || !WEEK_KEY.test(week)) return { state: "unavailable" };
        const payload = await request("GET", "/me/standing?" + new URLSearchParams({ week }).toString());
        if (payload?.state === "ranked" && [4, 5, 6].includes(payload.level) && Number.isSafeInteger(payload.position) && payload.position > 0) {
          return { state: "ranked", level: payload.level, position: payload.position };
        }
        return { state: payload?.state === "absent" ? "absent" : "unavailable" };
      },
      async getMyCharacter() {
        if (mode === "demo") {
          const saved = sanitizeAvatar(storageRead("arena-v1-demo-avatar", null));
          return saved ? { ...saved, showOnLeaderboard: storageRead("arena-v1-demo-show", false) === true } : null;
        }
        try {
          const payload = await request("GET", "/me/avatar");
          const saved = sanitizeAvatar(payload.avatar);
          if (!saved) return payload.avatar == null ? null : { unreadable: true, publication: "unknown" };
          return { ...saved, showOnLeaderboard: payload.showOnLeaderboard === true, publication: publicationState(payload.publication) };
        } catch (error) {
          if (error.code === "unauthorized") return null;
          throw error;
        }
      },
      async saveCharacter(input, showOnLeaderboard) {
        const avatar = sanitizeAvatar(input);
        if (!avatar) throw new ArenaDataError("Choose a valid character.", "invalid_avatar");
        const withChoice = typeof showOnLeaderboard === "boolean";
        if (mode === "demo") {
          if (!storageWrite("arena-v1-demo-avatar", avatar) || (withChoice && !storageWrite("arena-v1-demo-show", showOnLeaderboard))) {
            throw new ArenaDataError("Browser storage is unavailable. Your preview change was not saved.", "storage_unavailable");
          }
          return { saved: true, avatar, showOnLeaderboard: withChoice ? showOnLeaderboard : storageRead("arena-v1-demo-show", false) === true };
        }
        const payload = await request("PUT", "/me/avatar", withChoice ? { avatar, showOnLeaderboard } : { avatar });
        return { saved: payload?.saved === true, avatar: sanitizeAvatar(payload?.avatar), showOnLeaderboard: payload?.showOnLeaderboard === true,
          publication: publicationState(payload?.publication) };
      },
      // Arena: Rise (production only). The server sends an allowlisted projection
      // of the student's own progression; the browser never computes XP or tiers.
      async getRise() {
        if (mode === "demo") return { state: "unavailable" };
        const payload = await request("GET", "/me/rise");
        return payload && typeof payload.state === "string" ? payload : { state: "unavailable" };
      },
      async riseJourney() {
        const payload = await request("POST", "/me/rise/journey");
        return { thresholds: Array.isArray(payload?.thresholds) ? payload.thresholds : [], change: payload?.change || null };
      },
      async equipRise(slot, item) {
        await request("PUT", "/me/rise/equip", { slot, item });
      },
      async acknowledgeRise(ids) {
        await request("POST", "/me/rise/receipts", { ids });
      },
      // Character V2 (production only; the fictional demo keeps it in the studio).
      async getCharacterV2() {
        if (mode === "demo") throw new ArenaDataError("Not connected in the fictional preview.", "unavailable");
        const state = sanitizeCharacterState(await request("GET", "/me/character"));
        if (!state) throw new ArenaDataError("Character data is unavailable.", "unavailable");
        return state;
      },
      async saveCharacterV2(input) {
        if (mode === "demo") throw new ArenaDataError("Not connected in the fictional preview.", "unavailable");
        const body = {
          expectedRevision: input?.expectedRevision,
          activeLook: input?.activeLook,
          v2: input?.v2 ?? null,
          showOnLeaderboard: input?.showOnLeaderboard === true,
          showOnCampusWins: input?.showOnCampusWins === true,
        };
        if (!Number.isSafeInteger(body.expectedRevision) || !["classic", "v2"].includes(body.activeLook) || (body.v2 !== null && !validV2(body.v2))) {
          throw new ArenaDataError("Choose a valid character.", "invalid_character");
        }
        const state = sanitizeCharacterState(await request("PUT", "/me/character", body));
        if (!state) throw new ArenaDataError("Character data is unavailable.", "unavailable");
        return state;
      },
      // A win: a guided template plus an optional plain-text description (max 140) and the weekly prompt it answers.
      // The Phase 1 body {type} is still sent for a template-only submission of one of the four original templates.
      async submitAchievement(input) {
        const type = input && input.type;
        const catalog = catalogue();
        const legacy = Object.hasOwn(TEMPLATES, type);
        if (!legacy && !catalog?.isStudentTemplate(type)) throw new ArenaDataError("Choose an approved achievement.", "invalid_achievement");
        let description = null;
        if (input.description !== undefined && input.description !== null && input.description !== "") {
          const rule = textRule();
          const checked = rule ? rule.checkText(input.description) : { ok: false, reason: "unavailable" };
          if (!checked.ok) throw new ArenaDataError("Check the description.", "invalid_description", [{ line: 0, message: checked.reason }]);
          description = checked.text;
        }
        const promptKey = typeof input.promptKey === "string" && PROMPT_KEY.test(input.promptKey) ? input.promptKey : null;
        if (mode === "demo") {
          const pending = storageRead("arena-v1-demo-pending", []);
          const usage = demoUsage(pending);
          if (pending.some((item) => item.status === "pending")) throw new ArenaDataError("A win is already waiting for review.", "submission_pending");
          if (usage.daily >= DEMO_LIMITS.daily) throw new ArenaDataError("Daily limit reached.", "daily_limit");
          if (usage.weekly >= DEMO_LIMITS.weekly) throw new ArenaDataError("Weekly limit reached.", "weekly_cap");
          const item = { id: "local-demo-" + Date.now(), type, status: "pending", createdAt: new Date().toISOString(),
            ...(description ? { description } : {}), ...(promptKey ? { promptKey } : {}) };
          const next = [item, ...pending].slice(0, 10);
          if (!storageWrite("arena-v1-demo-pending", next)) {
            throw new ArenaDataError("Browser storage is unavailable. Your preview submission was not saved.", "storage_unavailable");
          }
          return { state: "pending", id: item.id };
        }
        if (legacy && description === null && promptKey === null) return request("POST", "/me/achievements", { type });
        return request("POST", "/me/achievements", { type, ...(description ? { description } : {}), ...(promptKey ? { promptKey } : {}) });
      },
      // How much the student may still share, so the composer can say so before they type.
      async getContributionStatus() {
        const off = { enabled: false };
        const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
        if (mode === "demo") {
          const items = storageRead("arena-v1-demo-pending", []);
          const usage = demoUsage(items);
          return { enabled: true, daily: { limit: DEMO_LIMITS.daily, used: usage.daily }, weekly: { limit: DEMO_LIMITS.weekly, used: usage.weekly },
            pending: items.some((item) => item.status === "pending"), nextAvailableAt: usage.daily >= DEMO_LIMITS.daily ? usage.nextDay : null };
        }
        try {
          const p = await request("GET", "/me/contribution");
          if (p?.enabled !== true) return off;
          return { enabled: true, daily: { limit: count(p.daily?.limit), used: count(p.daily?.used) }, weekly: { limit: count(p.weekly?.limit), used: count(p.weekly?.used) },
            pending: p.pending === true, nextAvailableAt: isoOrNull(p.nextAvailableAt) };
        } catch (error) {
          if (error?.code === "unauthorized") throw error;
          return off;
        }
      },
      async getMySubmissions() {
        if (mode === "demo") {
          return storageRead("arena-v1-demo-pending", []).filter((item) => item && typeof item.id === "string" && (Object.hasOwn(TEMPLATES, item.type) || catalogue()?.isStudentTemplate(item.type)))
            .map((item) => ({ id: item.id, type: item.type, status: SUBMISSION_STATES.has(item.status) ? item.status : "pending", created: "Just now",
              ...(plainDescription(item.description) ? { description: plainDescription(item.description) } : {}) }));
        }
        const payload = await request("GET", "/me/achievements");
        return Array.isArray(payload?.submissions)
          ? payload.submissions
              .filter((item) => item && UUID.test(item.id) && (Object.hasOwn(TEMPLATES, item.type) || catalogue()?.isStudentTemplate(item.type)) && SUBMISSION_STATES.has(item.status))
              .map((item) => ({ id: item.id, type: item.type, status: item.status, created: text(item.created),
                ...(plainDescription(item.description) ? { description: plainDescription(item.description) } : {}),
                ...(FEEDBACK_CODES.has(item.feedback) ? { feedback: item.feedback } : {}) }))
          : [];
      },
      // Staff recognitions addressed to this student: open invitations and the ones already accepted.
      async listMyRecognitions() {
        const sanitize = (item) => {
          const catalog = catalogue();
          if (!item || !catalog?.isStaffTemplate(item.type) || !["invited", "accepted"].includes(item.state)) return null;
          const out = { id: String(item.id), type: item.type, state: item.state, createdAt: isoOrNull(item.createdAt), expiresAt: isoOrNull(item.expiresAt) };
          const context = plainDescription(item.context);
          if (context) out.context = context;
          if (item.state === "accepted" && UUID.test(String(item.postId))) out.postId = item.postId;
          return out;
        };
        if (mode === "demo") {
          const v2 = await loadDemoV2();
          const state = demoRecognitionState();
          const now = Date.now();
          return (v2.r2?.invites || []).filter((invite) => !state.declined.includes(invite.id) && !state.revoked.includes(invite.id))
            .map((invite) => sanitize({ id: invite.id, type: invite.type, context: invite.context, state: state.accepted.includes(invite.id) ? "accepted" : "invited",
              createdAt: new Date(now - (Number(invite.ageMinutes) || 0) * 60000).toISOString(), expiresAt: new Date(now + 20 * 86400000).toISOString(),
              postId: invite.post?.id })).filter((item) => item && (item.state === "invited" || UUID.test(String(item.postId)))).filter(Boolean);
        }
        const payload = await request("GET", "/me/recognitions");
        return Array.isArray(payload?.items) ? payload.items.slice(0, 20).map(sanitize).filter(Boolean) : [];
      },
      async acceptRecognition(id) {
        if (mode === "demo") {
          const state = demoRecognitionState();
          if (!state.accepted.includes(id)) state.accepted.push(id);
          storageWrite("arena-v1-demo-recognitions", state);
          return { ok: true, postId: null };
        }
        if (!UUID.test(String(id))) throw new ArenaDataError("Choose an invitation.", "invalid_request");
        const p = await request("POST", "/me/recognitions/" + encodeURIComponent(id) + "/accept", {});
        return { ok: true, postId: UUID.test(String(p?.postId)) ? p.postId : null };
      },
      async declineRecognition(id) {
        if (mode === "demo") {
          const state = demoRecognitionState();
          if (!state.declined.includes(id)) state.declined.push(id);
          storageWrite("arena-v1-demo-recognitions", state);
          return { ok: true };
        }
        if (!UUID.test(String(id))) throw new ArenaDataError("Choose an invitation.", "invalid_request");
        await request("POST", "/me/recognitions/" + encodeURIComponent(id) + "/decline", {});
        return { ok: true };
      },
      // Taking an accepted recognition down is always available, even if the feature is later switched off.
      async revokeRecognition(id) {
        if (mode === "demo") {
          const state = demoRecognitionState();
          if (!state.revoked.includes(id)) state.revoked.push(id);
          storageWrite("arena-v1-demo-recognitions", state);
          return { ok: true };
        }
        if (!UUID.test(String(id))) throw new ArenaDataError("Choose a recognition.", "invalid_request");
        await request("POST", "/me/recognitions/" + encodeURIComponent(id) + "/revoke", {});
        return { ok: true };
      },
      async getMyReactions() {
        if (mode === "demo") return {};
        const payload = await request("GET", "/me/campus-win-reactions");
        const result = {};
        if (payload?.reactions && typeof payload.reactions === "object") {
          for (const [id, reaction] of Object.entries(payload.reactions)) {
            if (UUID.test(id) && REACTIONS.has(reaction)) result[id] = reaction;
          }
        }
        return result;
      },
      async setReaction(postId, reaction) {
        const id = text(postId);
        if (!id || !REACTIONS.has(reaction)) throw new ArenaDataError("Choose a valid reaction.", "invalid_reaction");
        if (mode === "demo") {
          const reactions = storageRead("arena-v1-demo-reactions", {});
          const selected = reactions[id];
          if (selected === reaction) delete reactions[id];
          else reactions[id] = reaction;
          if (!storageWrite("arena-v1-demo-reactions", reactions)) {
            throw new ArenaDataError("Browser storage is unavailable. Your preview reaction was not saved.", "storage_unavailable");
          }
          return { activeReaction: reactions[id] || null };
        }
        const payload = await request("PUT", "/public/campus-wins/" + encodeURIComponent(id) + "/reaction", { reaction });
        return { activeReaction: REACTIONS.has(payload.activeReaction) ? payload.activeReaction : null };
      },

      // ---- Campus Wins V2: notifications, celebrations, recognition (students only) ----
      async getNotificationSummary() {
        if (mode === "demo") {
          const notifications = await demoNotifications();
          const state = demoState();
          return { enabled: true, unread: notifications.filter((item) => !item.read && item.available).length, latestWinAt: DEMO_LATEST_AT,
            winsSeenAt: isoOrNull(state.seen), celebration: null, popups: state.settings.popups === true };
        }
        const payload = await request("GET", "/me/notifications/summary");
        return {
          enabled: payload?.enabled === true,
          unread: Number.isSafeInteger(payload?.unread) && payload.unread >= 0 ? payload.unread : 0,
          latestWinAt: isoOrNull(payload?.latestWinAt),
          winsSeenAt: isoOrNull(payload?.winsSeenAt),
          celebration: sanitizeCelebration(payload?.celebration),
          popups: payload?.popups === true,
        };
      },
      async listNotifications(input = {}) {
        const limit = Number.isSafeInteger(input.limit) ? Math.min(30, Math.max(1, input.limit)) : 10;
        const cursor = input.cursor ? cursorOrNull(input.cursor) : null;
        if (input.cursor && !cursor) throw new ArenaDataError("Invalid page.", "invalid_cursor");
        if (mode === "demo") {
          const all = await demoNotifications();
          const offset = cursor && /^o\d{1,4}$/.test(cursor) ? Number(cursor.slice(1)) : 0;
          return { items: all.slice(offset, offset + limit), next: offset + limit < all.length ? "o" + (offset + limit) : null };
        }
        const params = new URLSearchParams({ limit: String(limit) });
        if (cursor) params.set("cursor", cursor);
        const payload = await request("GET", "/me/notifications?" + params.toString());
        if (!Array.isArray(payload?.items)) throw new ArenaDataError("Notifications are unavailable.", "unavailable");
        return { items: payload.items.map(sanitizeNotification).filter(Boolean), next: cursorOrNull(payload.next) };
      },
      async markNotificationsRead(input) {
        const all = input?.all === true;
        const ids = Array.isArray(input?.ids) ? input.ids.filter((id) => UUID.test(String(id))).slice(0, 100) : [];
        if (!all && !ids.length) throw new ArenaDataError("Choose notifications.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          const known = (await demoNotifications()).map((item) => item.id);
          state.read = [...new Set([...state.read, ...(all ? known : ids)])];
          demoSave(state);
          return { unread: (await demoNotifications()).filter((item) => !item.read && item.available).length };
        }
        const payload = await request("POST", "/me/notifications/read", all ? { all: true } : { ids });
        return { unread: Number.isSafeInteger(payload?.unread) && payload.unread >= 0 ? payload.unread : 0 };
      },
      // One session at a time may show a celebration; false means another device or tab holds it (or it is gone).
      async claimCelebration(notificationId) {
        if (!UUID.test(String(notificationId))) throw new ArenaDataError("Choose a notification.", "invalid_request");
        if (mode === "demo") return { claimed: true };
        const payload = await request("POST", "/me/notifications/" + encodeURIComponent(notificationId) + "/claim", {});
        return { claimed: payload?.claimed === true };
      },
      async markCelebrated(notificationId) {
        if (!UUID.test(String(notificationId))) throw new ArenaDataError("Choose a notification.", "invalid_request");
        if (mode === "demo") return { ok: true };
        await request("POST", "/me/notifications/" + encodeURIComponent(notificationId) + "/celebrated", {});
        return { ok: true };
      },
      async setWinsSeen(seenAt) {
        const when = isoOrNull(seenAt);
        if (!when) throw new ArenaDataError("Invalid time.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          state.seen = when;
          demoSave(state);
          return { ok: true };
        }
        await request("POST", "/me/wins-seen", { seenAt: when });
        return { ok: true };
      },
      async getNotificationSettings() {
        if (mode === "demo") return { ...demoState().settings };
        const settings = cleanSettings(await request("GET", "/me/notification-settings"));
        if (!settings) throw new ArenaDataError("Settings are unavailable.", "unavailable");
        return settings;
      },
      async setNotificationSettings(input) {
        const settings = cleanSettings(input);
        if (!settings) throw new ArenaDataError("Choose valid settings.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          state.settings = settings;
          demoSave(state);
          return { ...settings };
        }
        const saved = cleanSettings(await request("PUT", "/me/notification-settings", settings));
        if (!saved) throw new ArenaDataError("Settings are unavailable.", "unavailable");
        return saved;
      },
      async getRecognition() {
        if (mode === "demo") {
          const [v2, state] = [await loadDemoV2(), demoState()];
          const items = (v2.recognition?.items || []).map(sanitizeRecognitionItem).filter(Boolean);
          return { autoCelebrate: state.auto === true, canRestore: state.restored ? 0 : items.filter((item) => item.state === "earlier").length, items };
        }
        return sanitizeRecognition(await request("GET", "/me/recognition"));
      },
      async setAutoCelebrate(autoCelebrate) {
        if (typeof autoCelebrate !== "boolean") throw new ArenaDataError("Choose on or off.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          state.auto = autoCelebrate;
          demoSave(state);
          const v2 = await loadDemoV2();
          return { autoCelebrate, canRestore: state.restored ? 0 : (v2.recognition?.items || []).filter((item) => item.state === "earlier").length };
        }
        const payload = await request("PUT", "/me/recognition", { autoCelebrate });
        return { autoCelebrate: payload?.autoCelebrate === true,
          canRestore: Number.isSafeInteger(payload?.canRestore) && payload.canRestore >= 0 ? payload.canRestore : 0 };
      },
      async restoreRecognition() {
        if (mode === "demo") {
          const state = demoState();
          state.restored = true;
          demoSave(state);
          return { restored: 2 };
        }
        const payload = await request("POST", "/me/recognition/restore", {});
        return { restored: Number.isSafeInteger(payload?.restored) && payload.restored >= 0 ? payload.restored : 0 };
      },
      async acceptCelebration(notificationId) {
        if (!UUID.test(String(notificationId))) throw new ArenaDataError("Choose a notification.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          state.invitations[notificationId] = "accepted";
          state.auto = true;
          if (!state.read.includes(notificationId)) state.read.push(notificationId);
          demoSave(state);
          return { autoCelebrate: true, posted: true };
        }
        const payload = await request("POST", "/me/celebrations/" + encodeURIComponent(notificationId) + "/accept", {});
        return { autoCelebrate: true, posted: payload?.posted === true };
      },
      async declineCelebration(notificationId) {
        if (!UUID.test(String(notificationId))) throw new ArenaDataError("Choose a notification.", "invalid_request");
        if (mode === "demo") {
          const state = demoState();
          state.invitations[notificationId] = "declined";
          if (!state.read.includes(notificationId)) state.read.push(notificationId);
          demoSave(state);
          return { ok: true };
        }
        await request("POST", "/me/celebrations/" + encodeURIComponent(notificationId) + "/decline", {});
        return { ok: true };
      },
    };

    const riseOnly = () => {
      if (mode === "demo") throw new ArenaDataError("Rise is unavailable in the fictional preview.", "unauthorized");
    };
    const staff = {
      async riseOverview() {
        riseOnly();
        return (await request("GET", "/staff/rise")).overview;
      },
      async riseTemplate(kind) {
        riseOnly();
        return request("GET", "/staff/rise/template?" + new URLSearchParams({ kind }).toString());
      },
      async riseCreateSeason(input) {
        riseOnly();
        return request("POST", "/staff/rise/seasons", input);
      },
      async riseAction(action, seasonId, extra = {}) {
        riseOnly();
        return request("POST", "/staff/rise/season", { action, seasonId, ...extra });
      },
      async risePreview(input) {
        riseOnly();
        return (await request("POST", "/staff/rise/imports/preview", input)).preview;
      },
      async riseCommit(input) {
        riseOnly();
        return (await request("POST", "/staff/rise/imports/commit", input)).result;
      },
      async uploadRankings(academicYear, releaseLabel, csv) {
        if (mode === "demo") throw new ArenaDataError("Staff publishing is unavailable in the fictional preview.", "unauthorized");
        if (typeof academicYear !== "string" || typeof releaseLabel !== "string" || typeof csv !== "string" || csv.length > 16384) {
          throw new ArenaDataError("Choose a CSV file of at most 16 KB.", "invalid_upload");
        }
        return request("POST", "/staff/leaderboards/drafts", { academicYear, releaseLabel, csv });
      },
      // Staff-reviewed default board characters for one publication.
      async boardCharacters(publicationId) {
        if (mode === "demo") throw new ArenaDataError("Board characters are unavailable in the fictional preview.", "unauthorized");
        if (!UUID.test(String(publicationId))) throw new ArenaDataError("Choose a publication.", "invalid_publication");
        const payload = await request("GET", "/staff/leaderboards/artwork?" + new URLSearchParams({ publicationId }).toString());
        return Array.isArray(payload?.rows) ? payload.rows.filter((row) => row && [4, 5, 6].includes(row.level) &&
          Number.isInteger(row.position) && typeof row.publicName === "string")
          .map((row) => ({ level: row.level, position: row.position, publicName: row.publicName,
            character: CHARACTER_IDS.has(row.character) ? row.character : null })) : [];
      },
      async approveBoardCharacters(publicationId, assignments) {
        if (mode === "demo") throw new ArenaDataError("Board characters are unavailable in the fictional preview.", "unauthorized");
        const clean = (Array.isArray(assignments) ? assignments : []).filter((item) => CHARACTER_IDS.has(item.character))
          .map((item) => ({ level: item.level, rank: item.rank, character: item.character }));
        return request("POST", "/staff/leaderboards/artwork", { publicationId, assignments: clean });
      },
      // Admin-only private ranking links (level,rank,username).
      async previewRankingLinks(publicationId, csv) {
        if (mode === "demo") throw new ArenaDataError("Account links are unavailable in the fictional preview.", "unauthorized");
        if (!UUID.test(String(publicationId)) || typeof csv !== "string" || csv.length > 4096) {
          throw new ArenaDataError("Choose a publication and a link file of at most 4 KB.", "invalid_upload");
        }
        return request("POST", "/staff/leaderboards/links/preview", { publicationId, csv });
      },
      // The links already approved for one publication (admin-only, AAL2). The
      // approve call replaces the whole set, so staff start from this list.
      async rankingLinks(publicationId) {
        if (mode === "demo") throw new ArenaDataError("Account links are unavailable in the fictional preview.", "unauthorized");
        if (!UUID.test(String(publicationId))) throw new ArenaDataError("Choose a publication.", "invalid_request");
        const payload = await request("GET", `/staff/leaderboards/links?publicationId=${encodeURIComponent(publicationId)}`);
        return Array.isArray(payload?.links) ? payload.links.filter((item) => item && [4, 5, 6].includes(item.level) &&
          Number.isInteger(item.position) && item.position >= 1 && item.position <= 10 &&
          typeof item.username === "string" && /^[a-z0-9][a-z0-9._-]{2,31}$/u.test(item.username))
          .map((item) => ({ level: item.level, position: item.position, publicName: text(item.publicName), username: item.username })) : [];
      },
      async approveRankingLinks(publicationId, csv) {
        if (mode === "demo") throw new ArenaDataError("Account links are unavailable in the fictional preview.", "unauthorized");
        if (!UUID.test(String(publicationId)) || typeof csv !== "string" || csv.length > 4096) {
          throw new ArenaDataError("Choose a publication and a link file of at most 4 KB.", "invalid_upload");
        }
        return request("POST", "/staff/leaderboards/links/approve", { publicationId, csv });
      },
      async publicationHistory() {
        if (mode === "demo") return [];
        const payload = await request("GET", "/staff/leaderboards/history");
        return Array.isArray(payload?.publications)
          ? payload.publications.filter((item) => item && UUID.test(item.id) && PUBLICATION_STATES.has(item.state))
          : [];
      },
      async withdrawLeaderboard() {
        if (mode === "demo") throw new ArenaDataError("Staff publishing is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/leaderboards/withdraw", {});
      },
      async listCampusWinHistory(status) {
        if (mode === "demo" || !["approved", "hidden", "rejected", "removed"].includes(status)) return { posts: [] };
        const payload = await request("GET", "/staff/campus-wins/history?" + new URLSearchParams({ status }).toString());
        return { posts: Array.isArray(payload.posts) ? payload.posts.map(sanitizeQueueItem).filter(Boolean) : [] };
      },
      async setPublicName(username, publicName) {
        if (mode === "demo") throw new ArenaDataError("Account management is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/accounts/public-name", { username, publicName });
      },
      async publishLeaderboard(publicationId) {
        const id = text(publicationId);
        if (!id) throw new ArenaDataError("Choose a validated publication.", "invalid_publication");
        if (mode === "demo") throw new ArenaDataError("Staff publishing is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/leaderboards/publish", { publicationId: id });
      },
      async listPendingCampusWins() {
        if (mode === "demo") return { posts: [] };
        const payload = await request("GET", "/staff/campus-wins/pending");
        return { posts: Array.isArray(payload.posts) ? payload.posts.map(sanitizeQueueItem).filter(Boolean) : [] };
      },
      // decision approved | rejected | hidden | removed. options.reason (rejections only) is one of the reason codes;
      // options.clearDescription approves the win without its description.
      async moderateCampusWin(postId, decision, options = {}) {
        const id = text(postId);
        if (!id || !["approved", "rejected", "hidden", "removed"].includes(decision)) {
          throw new ArenaDataError("Choose a valid moderation decision.", "invalid_moderation");
        }
        const body = { decision };
        if (options.reason !== undefined && options.reason !== null) {
          if (decision !== "rejected" || !REJECT_REASONS.includes(options.reason)) throw new ArenaDataError("Choose a valid reason.", "invalid_moderation");
          body.reason = options.reason;
        }
        if (options.clearDescription === true) {
          if (decision !== "approved") throw new ArenaDataError("Choose a valid moderation decision.", "invalid_moderation");
          body.clearDescription = true;
        }
        if (mode === "demo") throw new ArenaDataError("Staff moderation is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/campus-wins/" + encodeURIComponent(id) + "/moderation", body);
      },
      // Queue health: waiting, oldest wait, recent turnaround (hours, null when there is too little data).
      async moderationSummary() {
        if (mode === "demo") return { pending: 0, oldestPendingAt: null, decided7d: 0, medianTurnaroundHours: null };
        const p = await request("GET", "/staff/campus-wins/summary");
        const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
        return { pending: n(p?.pending), oldestPendingAt: isoOrNull(p?.oldestPendingAt), decided7d: n(p?.decided7d),
          medianTurnaroundHours: typeof p?.medianTurnaroundHours === "number" && Number.isFinite(p.medianTurnaroundHours) && p.medianTurnaroundHours >= 0 ? Math.round(p.medianTurnaroundHours * 10) / 10 : null };
      },
      // Administrators: the submission limits (audited server-side).
      async getContributionLimits() {
        if (mode === "demo") throw new ArenaDataError("Limits are unavailable in the fictional preview.", "unauthorized");
        const p = await request("GET", "/staff/campus-wins/limits");
        const n = (v) => (Number.isSafeInteger(v) && v >= 1 ? v : 0);
        return { daily: n(p?.daily), weekly: n(p?.weekly), promptRotation: p?.promptRotation === true };
      },
      async setContributionLimits(input) {
        const daily = input?.daily;
        const weekly = input?.weekly;
        if (!Number.isInteger(daily) || !Number.isInteger(weekly) || daily < 1 || daily > 10 || weekly < daily || weekly > 30) {
          throw new ArenaDataError("Daily must be 1 to 10, and weekly from the daily value up to 30.", "invalid_request");
        }
        if (mode === "demo") throw new ArenaDataError("Limits are unavailable in the fictional preview.", "unauthorized");
        await request("PUT", "/staff/campus-wins/limits", { daily, weekly });
        return { daily, weekly };
      },
      // ---- Staff recognition (moderator/admin, AAL2): search by approved public name, invite, history, withdraw ----
      async searchRecognitionStudents(query) {
        const q = typeof query === "string" ? query.normalize("NFKC").trim().slice(0, 60) : "";
        if (mode === "demo" || q.length < 3) return [];
        const p = await request("GET", "/staff/recognitions/students?" + new URLSearchParams({ q }).toString());
        return Array.isArray(p?.students) ? p.students.slice(0, 10).filter((item) => item && UUID.test(String(item.id)) && text(item.name))
          .map((item) => ({ id: item.id, name: text(item.name) })) : [];
      },
      // requestKey is a fresh UUID per confirmation; a retry with the same key never sends a second invitation.
      async createRecognition(input) {
        const catalog = catalogue();
        if (!UUID.test(String(input?.studentId)) || !catalog?.isStaffTemplate(input?.type) || !UUID.test(String(input?.requestKey))) {
          throw new ArenaDataError("Choose a student and a recognition.", "invalid_request");
        }
        let context = null;
        if (input.context !== undefined && input.context !== null && input.context !== "") {
          const rule = textRule();
          const checked = rule ? rule.checkText(input.context) : { ok: false, reason: "unavailable" };
          if (!checked.ok) throw new ArenaDataError("Check the note.", "invalid_description", [{ line: 0, message: checked.reason }]);
          context = checked.text;
        }
        if (mode === "demo") throw new ArenaDataError("Staff recognition is unavailable in the fictional preview.", "unauthorized");
        const p = await request("POST", "/staff/recognitions", { studentId: input.studentId, type: input.type, requestKey: input.requestKey, ...(context ? { context } : {}) });
        return { id: UUID.test(String(p?.id)) ? p.id : null };
      },
      async listRecognitions() {
        if (mode === "demo") return [];
        const p = await request("GET", "/staff/recognitions");
        const catalog = catalogue();
        return Array.isArray(p?.items) ? p.items.slice(0, 200).filter((item) => item && UUID.test(String(item.id)) && catalog?.isStaffTemplate(item.type) && STAFF_RECOGNITION_STATUSES.has(item.status))
          .map((item) => ({ id: item.id, recipient: text(item.recipient), type: item.type, status: item.status, createdAt: isoOrNull(item.createdAt), expiresAt: isoOrNull(item.expiresAt),
            mine: item.mine === true, ...(plainDescription(item.context) ? { context: plainDescription(item.context) } : {}) })) : [];
      },
      async withdrawRecognition(id) {
        if (!UUID.test(String(id))) throw new ArenaDataError("Choose a recognition.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Staff recognition is unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/recognitions/" + encodeURIComponent(id) + "/withdraw", {});
        return { ok: true };
      },
      // ---- Weekly prompts (moderators schedule; administrators set teaching terms) ----
      async promptSchedule() {
        if (mode === "demo") return { schedule: [], bank: [] };
        const p = await request("GET", "/staff/prompts");
        const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "");
        return {
          schedule: Array.isArray(p?.schedule) ? p.schedule.slice(0, 26).filter((item) => date(item?.week)).map((item) => ({ week: date(item.week),
            key: typeof item.key === "string" && PROMPT_KEY.test(item.key) ? item.key : null, text: plainLine(item.text, 110) || null,
            origin: ["scheduled", "rotation", "none"].includes(item.origin) ? item.origin : "none" })) : [],
          bank: Array.isArray(p?.bank) ? p.bank.slice(0, 80).filter((item) => typeof item?.key === "string" && PROMPT_KEY.test(item.key))
            .map((item) => ({ key: item.key, text: plainLine(item.text, 110), type: plainLine(item.type, 32), active: item.active === true })) : [],
        };
      },
      async schedulePrompt(week, key) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(week)) || !PROMPT_KEY.test(String(key))) throw new ArenaDataError("Choose a week and a prompt.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Prompts are unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/prompts", { week, key });
        return { ok: true };
      },
      async clearPrompt(week) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(week))) throw new ArenaDataError("Choose a week.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Prompts are unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/prompts", { week });
        return { ok: true };
      },
      async teachingTerms() {
        if (mode === "demo") return [];
        const p = await request("GET", "/staff/prompts/terms");
        const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "");
        return Array.isArray(p?.terms) ? p.terms.slice(0, 40).filter((item) => UUID.test(String(item?.id)) && date(item.start) && date(item.end))
          .map((item) => ({ id: item.id, label: text(item.label), start: date(item.start), end: date(item.end) })) : [];
      },
      async saveTeachingTerm(input) {
        const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "");
        const label = text(input?.label).slice(0, 60);
        if (!label || !date(input?.start) || !date(input?.end) || input.end < input.start) throw new ArenaDataError("Give the term a name and valid dates.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Prompts are unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/prompts/terms", { label, start: input.start, end: input.end });
        return { ok: true };
      },
      async removeTeachingTerm(id) {
        if (!UUID.test(String(id))) throw new ArenaDataError("Choose a term.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Prompts are unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/prompts/terms/" + encodeURIComponent(id) + "/remove", {});
        return { ok: true };
      },
      async rewardPeriods() {
        if (mode === "demo") return [];
        const payload = await request("GET", "/staff/rewards");
        return Array.isArray(payload?.periods) ? payload.periods.filter((item) => item && typeof item.key === "string") : [];
      },
      async previewRewards(publicationId, rawPeriodKey) {
        const periodKey = String(rawPeriodKey ?? "").trim().toLowerCase();
        if (mode === "demo") throw new ArenaDataError("Rewards are unavailable in the fictional preview.", "unauthorized");
        if (!UUID.test(String(publicationId)) || !/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(String(periodKey))) {
          throw new ArenaDataError("Choose a publication and an earning period like 2026-27:week-05.", "invalid_request");
        }
        return (await request("POST", "/staff/rewards/preview", { publicationId, periodKey })).preview;
      },
      async processRewards(input) {
        if (mode === "demo") throw new ArenaDataError("Rewards are unavailable in the fictional preview.", "unauthorized");
        const body = { publicationId: input?.publicationId, periodKey: String(input?.periodKey ?? "").trim().toLowerCase(), periodLabel: input?.periodLabel, mode: input?.mode,
          expectedChanges: input?.expectedChanges };
        if (!UUID.test(String(body.publicationId)) || !/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(String(body.periodKey)) ||
            !/^[A-Za-z0-9][A-Za-z0-9 ._:-]{0,47}$/u.test(String(body.periodLabel)) || !["grant", "reconcile"].includes(body.mode) ||
            !Number.isSafeInteger(body.expectedChanges)) {
          throw new ArenaDataError("Check the publication, period and label.", "invalid_request");
        }
        return (await request("POST", "/staff/rewards/process", body)).result;
      },
      // ---- Recognition operations (admin, verified staff session) ----
      async recognitionHealth() {
        if (mode === "demo") throw new ArenaDataError("Recognition is unavailable in the fictional preview.", "unauthorized");
        const p = await request("GET", "/staff/recognition/health");
        const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
        const word = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
        return {
          flags: { recognitionIntake: p?.flags?.recognitionIntake === true, autoCelebrations: p?.flags?.autoCelebrations === true, notifications: p?.flags?.notifications === true },
          cutoff: isoOrNull(p?.cutoff), lastSuccessAt: isoOrNull(p?.lastSuccessAt), stale: p?.stale === true,
          pending: int(p?.pending), retrying: int(p?.retrying), stalled: int(p?.stalled), reconcileSuggested: int(p?.reconcileSuggested),
          failures: Array.isArray(p?.failures) ? p.failures.slice(0, 50).filter((item) => item && /^[A-Za-z0-9_-]{1,64}$/.test(String(item.ref)))
            .map((item) => ({ ref: item.ref, period: word(item.period, 48), step: word(item.step, 40), sqlstate: word(item.sqlstate, 8), attempts: int(item.attempts), state: word(item.state, 20) })) : [],
        };
      },
      async recognitionPreview(periodKey) {
        const key = String(periodKey ?? "").trim().toLowerCase();
        if (mode === "demo") throw new ArenaDataError("Recognition is unavailable in the fictional preview.", "unauthorized");
        if (!/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(key)) throw new ArenaDataError("Use a period key like 2026-27:week-05.", "invalid_request");
        const p = await request("GET", "/staff/recognition/preview?" + new URLSearchParams({ periodKey: key }).toString());
        const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
        return { period: text(p?.period), label: typeof p?.label === "string" && PERIOD_LABEL.test(p.label) ? p.label : "",
          entitled: { champion: int(p?.entitled?.champion), podium: int(p?.entitled?.podium), elite: int(p?.entitled?.elite) },
          historical: p?.historical === true, wouldPublish: int(p?.wouldPublish) };
      },
      async recognitionSync() {
        if (mode === "demo") throw new ArenaDataError("Recognition is unavailable in the fictional preview.", "unauthorized");
        const r = (await request("POST", "/staff/recognition/sync", {}))?.result || {};
        const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
        return { busy: r.busy === true, examined: int(r.examined), recorded: int(r.recorded), failed: int(r.failed), stalled: int(r.stalled) };
      },
      async recognitionRetry(ref) {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(ref))) throw new ArenaDataError("Choose an item.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Recognition is unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/recognition/retry", { ref });
        return { ok: true };
      },
      async recognitionReconcile(periodKey) {
        const key = String(periodKey ?? "").trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(key)) throw new ArenaDataError("Use a period key like 2026-27:week-05.", "invalid_request");
        if (mode === "demo") throw new ArenaDataError("Recognition is unavailable in the fictional preview.", "unauthorized");
        await request("POST", "/staff/recognition/reconcile", { periodKey: key });
        return { ok: true };
      },
      async engagement(weeks = 8) {
        const count = Number.isSafeInteger(weeks) ? Math.min(12, Math.max(1, weeks)) : 8;
        if (mode === "demo") throw new ArenaDataError("Engagement is unavailable in the fictional preview.", "unauthorized");
        const p = await request("GET", "/staff/engagement?" + new URLSearchParams({ weeks: String(count) }).toString());
        // Cells are counts or the string "<5"; nothing else is shown. Medians arrive only with at least five observations.
        const cell = (v) => (v === "<5" ? "<5" : typeof v === "string" && /^\d{1,7}$/.test(v) ? Number(v) : Number.isSafeInteger(v) && v >= 0 ? v : "<5");
        const hours = (v) => (v === null || v === undefined ? null : v === "<5" ? "<5" : typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null);
        const pct = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 10) / 10 : null);
        return Array.isArray(p?.weeks) ? p.weeks.slice(0, 12).filter((w) => typeof w?.week === "string").map((w) => {
          const cats = {};
          if (w.contributions?.categories && typeof w.contributions.categories === "object") {
            for (const [key, value] of Object.entries(w.contributions.categories)) if (catalogue()?.category(key)) cats[key] = cell(value);
          }
          return {
            week: w.week.slice(0, 20),
            students: { visitors: cell(w.visitors?.weekly), reactors: cell(w.reactions?.currentReactors), authors: cell(w.authors?.distinct), repeatAuthors: cell(w.authors?.repeatWithin4Weeks) },
            posts: { student: cell(w.authors?.studentPosts), system: cell(w.celebrations?.published) },
            reacted: cell(w.reactions?.postsWithReaction),
            medianFirstReactionHours: hours(w.reactions?.medianFirstReactionHours), moderationMedianHours: hours(w.moderation?.medianTurnaroundHours),
            release2: {
              repeatAuthors8w: cell(w.contributions?.repeatWithin8Weeks), categories: cats,
              promptViewers: cell(w.prompts?.viewers), promptAuthors: cell(w.prompts?.authors), promptConverted: cell(w.prompts?.converted), promptConversionPct: pct(w.prompts?.conversionPct),
              recognitionsIssued: cell(w.recognition?.issued), recognitionsAccepted: cell(w.recognition?.accepted), reactionCoveragePct: pct(w.reactionCoveragePct),
            },
          };
        }) : [];
      },
      async provisionStudent(input) {
        if (!input || typeof input.username !== "string" || typeof input.temporaryPassword !== "string" ||
            input.username.length < 2 || input.username.length > 80 ||
            input.temporaryPassword.length < 15 || input.temporaryPassword.length > 256) {
          throw new ArenaDataError("Provide a valid staff-issued username and initial password.", "invalid_account");
        }
        if (mode === "demo") throw new ArenaDataError("Account provisioning is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/accounts", {
          username: input.username,
          temporaryPassword: input.temporaryPassword,
        });
      },
    };

    return Object.freeze({ mode, public: Object.freeze(publicApi), auth: Object.freeze(auth), student: Object.freeze(student), staff: Object.freeze(staff) });
  }

  return { createArenaDataAccess, ArenaDataError };
});
