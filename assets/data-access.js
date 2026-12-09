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
  const CATEGORIES = new Set(["all", "academic", "consistency", "community"]);
  const TEMPLATES = Object.freeze({
    top3: { category: "academic" },
    workshop: { category: "consistency" },
    project: { category: "academic" },
    helped: { category: "community" },
  });
  const FIXTURE_PATH = "/fixtures/demo/academic-arena.json";
  const DEMO_V2_PATH = "/fixtures/demo/campus-wins-v2.json";
  const DEMO_LATEST_AT = "2026-12-08T09:00:00.000Z";
  const CAMPUS_WINS_FLAGS = ["notifications", "achievementNotifications", "autoCelebrations", "celebrationPopups", "homeWinsPreview", "engagementMetrics"];
  const ENGAGEMENT_EVENTS = new Set(["wins_view", "home_preview_view", "home_to_feed", "notification_open"]);
  const NOTIFICATION_KINDS = new Set(["achievement.earned", "submission.approved", "submission.rejected", "reactions.received"]);
  const FEEDBACK_CODES = new Set(["not_a_fit", "unclear", "duplicate", "other"]);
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
  const PUBLICATION_STATES = new Set(["live", "draft", "previous", "withdrawn"]);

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
  const SOURCES = new Set(["all", "students", "celebrations"]);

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
    const type = system || Object.hasOwn(TEMPLATES, value.type) ? value.type : null;
    const created = text(value.created);
    const counts = Array.isArray(value.counts) && value.counts.length === 3
      ? value.counts.map((count) => Number.isSafeInteger(count) && count >= 0 ? count : 0)
      : [0, 0, 0];
    if (!id || !author || !type || !created) return null;
    // Release B2 (issue #25): the author's consented current look, or none
    // at all (the page draws a neutral figure). Never a default character.
    const win = { id, author, type, category: system ? "academic" : TEMPLATES[type].category, created, counts };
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
    } else if (value.source === "student") {
      win.source = "student";
    }
    const createdAt = isoOrNull(value.createdAt);
    if (createdAt && (system || value.source === "student")) win.createdAt = createdAt;
    if (includeViewerReaction) win.myReaction = REACTIONS.has(value.myReaction) ? value.myReaction : null;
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
  function validFilters(filters = {}) {
    const level = String(filters.level || "");
    if (!["4", "5", "6"].includes(level)) {
      throw new ArenaDataError("Choose a valid level.", "invalid_filters");
    }
    return { level };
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
          : [];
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

    async function demoPosts() {
      const [fixture, v2] = await Promise.all([loadFixture(), loadDemoV2()]);
      const own = storageRead("arena-v1-demo-reactions", {});
      return {
        students: fixture.wins.map((post) => demoDecorate(post, own, "student")).filter(Boolean),
        celebrations: v2.celebrations.map((post) => demoDecorate(post, own, "system")).filter(Boolean),
        digests: v2.digests.map(sanitizeDigest).filter(Boolean),
      };
    }

    async function demoPost(id) {
      const { students, celebrations } = await demoPosts();
      return [...celebrations, ...students].find((post) => post.id === id) || null;
    }

    const DEMO_PAGE = 3;
    async function demoFeed({ category, source, period, cursor }) {
      const { students, celebrations, digests } = await demoPosts();
      const post = (item) => ({ kind: "post", post: item });
      let items;
      let next = null;
      if (source === "celebrations") {
        const all = celebrations.filter((item) => !period || item.period === period || item.periodId === period);
        const offset = cursor && /^o\d{1,4}$/.test(cursor) ? Number(cursor.slice(1)) : 0;
        items = all.slice(offset, offset + DEMO_PAGE).map(post);
        if (offset + DEMO_PAGE < all.length) next = "o" + (offset + DEMO_PAGE);
      } else {
        const own = students.filter((item) => category === "all" || item.category === category).map(post);
        // The digest stands in for a period's celebrations in the "All" feed only.
        items = source === "students" || category !== "all" ? own : [...digests.map((digest) => ({ ...digest })), ...own];
      }
      return { state: items.length ? "ok" : "empty", items, next };
    }

    async function demoHome() {
      const { students, celebrations, digests } = await demoPosts();
      const champion = celebrations.find((item) => item.tier === "champion");
      const items = [champion && { kind: "post", post: champion }, digests[0], students[0] && { kind: "post", post: students[0] }].filter(Boolean).slice(0, 3);
      return { state: items.length ? "ok" : "empty", items };
    }

    const demoState = () => ({ read: [], invitations: {}, settings: { achievements: true, moderation: true, reactions: true, popups: true }, auto: false, restored: false, seen: null,
      ...storageRead("arena-v1-demo-notifications", {}) });
    const demoSave = (state) => storageWrite("arena-v1-demo-notifications", state);
    async function demoNotifications() {
      const v2 = await loadDemoV2();
      const state = demoState();
      const now = Date.now();
      return (Array.isArray(v2.notifications) ? v2.notifications : []).map((item) => {
        const read = item.read === true || state.read.includes(item.id);
        const invitation = item.invitation ? (state.invitations[item.id] || item.invitation) : undefined;
        return sanitizeNotification({ ...item, createdAt: new Date(now - (Number(item.ageMinutes) || 0) * 60000).toISOString(), read, invitation });
      }).filter(Boolean);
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
        if (source === "student" || source === "system") body.source = source;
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
          return {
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
      async submitAchievement(input) {
        const type = input && input.type;
        if (!Object.hasOwn(TEMPLATES, type)) throw new ArenaDataError("Choose an approved achievement.", "invalid_achievement");
        if (mode === "demo") {
          const pending = storageRead("arena-v1-demo-pending", []);
          const item = { id: "local-demo-" + Date.now(), type, status: "pending" };
          const next = [item, ...pending].slice(0, 10);
          if (!storageWrite("arena-v1-demo-pending", next)) {
            throw new ArenaDataError("Browser storage is unavailable. Your preview submission was not saved.", "storage_unavailable");
          }
          return { state: "pending", id: item.id };
        }
        return request("POST", "/me/achievements", { type });
      },
      async getMySubmissions() {
        if (mode === "demo") return [];
        const payload = await request("GET", "/me/achievements");
        return Array.isArray(payload?.submissions)
          ? payload.submissions
              .filter((item) => item && UUID.test(item.id) && Object.hasOwn(TEMPLATES, item.type) && SUBMISSION_STATES.has(item.status))
              .map((item) => ({ id: item.id, type: item.type, status: item.status, created: text(item.created) }))
          : [];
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

    const staff = {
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
        return { posts: Array.isArray(payload.posts) ? payload.posts.map(sanitizeWin).filter(Boolean) : [] };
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
        return { posts: Array.isArray(payload.posts) ? payload.posts.map(sanitizeWin).filter(Boolean) : [] };
      },
      async moderateCampusWin(postId, decision) {
        const id = text(postId);
        if (!id || !["approved", "rejected", "hidden", "removed"].includes(decision)) {
          throw new ArenaDataError("Choose a valid moderation decision.", "invalid_moderation");
        }
        if (mode === "demo") throw new ArenaDataError("Staff moderation is unavailable in the fictional preview.", "unauthorized");
        return request("POST", "/staff/campus-wins/" + encodeURIComponent(id) + "/moderation", { decision });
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
        // Cells are counts or the string "<5"; nothing else is shown.
        const cell = (v) => (v === "<5" ? "<5" : Number.isSafeInteger(v) && v >= 0 ? v : "<5");
        const hours = (v) => (v === null || v === undefined ? null : v === "<5" ? "<5" : typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null);
        return Array.isArray(p?.weeks) ? p.weeks.slice(0, 12).filter((w) => typeof w?.week === "string").map((w) => ({
          week: w.week.slice(0, 20),
          students: { visitors: cell(w.students?.visitors), reactors: cell(w.students?.reactors), authors: cell(w.students?.authors), repeatAuthors: cell(w.students?.repeatAuthors) },
          posts: { student: cell(w.posts?.student), system: cell(w.posts?.system) },
          reacted: cell(w.reacted),
          medianFirstReactionHours: hours(w.medianFirstReactionHours), moderationMedianHours: hours(w.moderationMedianHours),
        })) : [];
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
