// Shared scripted BFF for the Campus Wins V2 browser specs: the exact contract of
// docs/campus-wins-v2/12-phase-1-api-contract.md answered through page.route(), with every
// request recorded. Fictional data only.
export const ID = {
  champion: "c0000000-0000-4000-8000-000000000001",
  podium: "c0000000-0000-4000-8000-000000000002",
  elite: "c0000000-0000-4000-8000-000000000003",
  student: "5a000000-0000-4000-8000-000000000001",
  student2: "5a000000-0000-4000-8000-000000000002",
  gone: "9f000000-0000-4000-8000-0000000000aa",
  note: (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
};

export const ALL_ON = { notifications: true, achievementNotifications: true, autoCelebrations: true, celebrationPopups: true, homeWinsPreview: true, engagementMetrics: true };
export const ALL_OFF = Object.fromEntries(Object.keys(ALL_ON).map((key) => [key, false]));

export function v2Look(changes = {}) {
  return { v: 2, skin: "s07", face: "oval", build: "regular", hair: "braids", hairColor: "h01", eyes: "almond", eyeColor: "e02",
    brows: "soft", nose: "button", mouth: "smile", facialHair: "none", blush: "none", liner: "none", lips: "none", details: [],
    headwear: "none", headwearColor: "c11", glasses: "round", glassesColor: "f01", hearing: "none", mobility: "none", earrings: "none",
    top: "hoodie", topColor: "c11", bottom: "jeans", bottomColor: "c16", shoes: "sneakers", shoesColor: "c03",
    neck: "none", neckColor: "c05", back: "none", backColor: "c05", backdrop: "mint", sticker: "spark", ...changes };
}

const HARNESS_NOW = Date.now(); // fixed: two calls for the same minute must give the same instant
const iso = (minutesAgo) => new Date(HARNESS_NOW - minutesAgo * 60000).toISOString();

export function post(kind, over = {}) {
  const base = {
    champion: { id: ID.champion, author: "Fictional Champion", type: "rank_champion", source: "system", tier: "champion", period: "Week 5", v2: v2Look({ character: "kofi" }) },
    podium: { id: ID.podium, author: "Fictional Podium", type: "rank_podium", source: "system", tier: "podium", period: "Week 5" },
    elite: { id: ID.elite, author: "Fictional Elite", type: "rank_elite", source: "system", tier: "elite", period: "Week 5" },
    student: { id: ID.student, author: "Fictional Student", type: "project", source: "student", avatar: "omar", style: "cartoon3d" },
    student2: { id: ID.student2, author: "Fictional Helper", type: "helped", source: "student" },
  }[kind];
  return { created: "5 Dec 2026", createdAt: iso(60), counts: [3, 2, 1], ...base, ...over };
}

export const digest = (over = {}) => ({ kind: "digest", period: "Week 5", count: 5, champions: 1, faces: [{ v2: v2Look({ character: "kofi" }) }, {}, { avatar: "omar", style: "cartoon3d" }], createdAt: iso(30), ...over });
export const item = (value) => ({ kind: "post", post: value });

export function createServer(options = {}) {
  const s = {
    features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: ALL_ON },
    session: { authenticated: true, csrfToken: "x".repeat(43), user: { role: "student", mustChangePassword: false } },
    reactions: {}, // viewer's own reactions by post id
    latestAt: iso(10), winsSeenAt: null, serverSeen: null,
    summary: { enabled: true, unread: 3, latestWinAt: iso(10), winsSeenAt: null, celebration: null, popups: true },
    notifications: [],
    settings: { achievements: true, moderation: true, reactions: true, popups: true },
    recognition: { autoCelebrate: false, canRestore: 0, items: [] },
    character: null, // GET /api/me/character body (null => 404)
    submissions: [],
    staff: {},
    feed: (query) => defaultFeed(query),
    posts: {},
    requests: [],
    holds: {},
    ...options,
  };
  return s;
}

function defaultFeed(query) {
  const source = query.get("source") || "all";
  const cursor = query.get("cursor");
  if (source === "celebrations") return { items: [item(post("champion")), item(post("podium"))], next: null };
  if (source === "students") return { items: [item(post("student")), item(post("student2"))], next: null };
  if (cursor === "page2") return { items: [item(post("elite")), item(post("student2"))], next: null };
  return { items: [digest(), item(post("student")), item(post("podium", { counts: [1, 1, 1] }))], next: "page2" };
}

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

export async function install(page, s) {
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const body = request.postData() ? JSON.parse(request.postData()) : undefined;
    s.requests.push({ method, path, query: url.search, body });
    if (s.holds[path]) await s.holds[path];
    if (path === "/api/public/features") return json(route, s.features);
    if (path === "/api/auth/session") return s.session ? json(route, s.session) : json(route, { error: "unauthorized" }, 401);
    if (path === "/api/auth/logout") { s.session = null; return json(route, { signedOut: true }); }
    if (path === "/api/public/leaderboards") return json(route, { rows: [] });
    if (path === "/api/public/campus-wins" && method === "GET") {
      let feed;
      try { feed = s.feed(url.searchParams); } catch { return json(route, { error: "unavailable" }, 503); }
      return feed && feed.error ? json(route, feed, 503) : json(route, feed);
    }
    if (path === "/api/public/campus-wins/latest") return json(route, { latestAt: s.latestAt });
    if (path === "/api/public/campus-wins/home") return json(route, s.home ? s.home() : { items: [item(post("champion")), digest(), item(post("student"))] });
    if (path === "/api/public/engagement") return route.fulfill({ status: 204 });
    let match = path.match(/^\/api\/public\/campus-wins\/([0-9a-f-]{36})\/reaction$/);
    if (match) {
      const next = body.reaction === s.reactions[match[1]] ? null : body.reaction;
      if (next) s.reactions[match[1]] = next; else delete s.reactions[match[1]];
      return json(route, { activeReaction: next });
    }
    match = path.match(/^\/api\/public\/campus-wins\/([0-9a-f-]{36})$/);
    if (match) {
      if (s.postDown) return json(route, { error: "unavailable" }, 503);
      const found = s.posts[match[1]];
      return found ? json(route, { post: found }) : json(route, { error: "not_found" }, 404);
    }
    if (!s.session) return json(route, { error: "unauthorized" }, 401);
    if (path === "/api/me/avatar") return json(route, { avatar: null, showOnLeaderboard: false, publication: "not_saved" });
    if (path === "/api/me/character") return s.character ? json(route, s.character) : json(route, { error: "not_found" }, 404);
    if (path === "/api/me/achievements") return json(route, { submissions: s.submissions });
    if (path === "/api/me/campus-win-reactions") return json(route, { reactions: s.reactions });
    if (path === "/api/me/notifications/summary") return json(route, s.summary);
    if (path === "/api/me/notifications") {
      const cursor = url.searchParams.get("cursor");
      const limit = Number(url.searchParams.get("limit") || 10);
      const start = cursor ? Number(cursor.slice(1)) : 0;
      const items = s.notifications.slice(start, start + limit);
      return json(route, { items, next: start + limit < s.notifications.length ? "o" + (start + limit) : null });
    }
    if (path === "/api/me/notifications/read") {
      for (const n of s.notifications) if (body.all || body.ids?.includes(n.id)) n.read = true;
      s.summary.unread = s.notifications.filter((n) => !n.read && n.available !== false).length;
      return json(route, { unread: s.summary.unread });
    }
    match = path.match(/^\/api\/me\/notifications\/([0-9a-f-]{36})\/claim$/);
    if (match) {
      const free = s.summary.celebration?.id === match[1] && !s.claimDenied && !s.claimedIds?.has(match[1]);
      if (free) (s.claimedIds ||= new Set()).add(match[1]);
      return json(route, { claimed: free });
    }
    match = path.match(/^\/api\/me\/notifications\/([0-9a-f-]{36})\/celebrated$/);
    if (match) { if (s.summary.celebration?.id === match[1]) s.summary.celebration = null; return json(route, { ok: true }); }
    if (path === "/api/me/wins-seen") { s.serverSeen = body.seenAt; s.summary.winsSeenAt = body.seenAt; return json(route, { ok: true }); }
    if (path === "/api/me/notification-settings") {
      if (method === "PUT") Object.assign(s.settings, body);
      return json(route, s.settings);
    }
    if (path === "/api/me/recognition" && method === "GET") return json(route, s.recognition);
    if (path === "/api/me/recognition" && method === "PUT") { s.recognition.autoCelebrate = body.autoCelebrate; return json(route, { autoCelebrate: body.autoCelebrate, canRestore: s.recognition.canRestore }); }
    if (path === "/api/me/recognition/restore") { const restored = s.recognition.canRestore; s.recognition.canRestore = 0; return json(route, { restored }); }
    match = path.match(/^\/api\/me\/celebrations\/([0-9a-f-]{36})\/(accept|decline)$/);
    if (match) {
      const n = s.notifications.find((entry) => entry.id === match[1]);
      if (n) { n.invitation = match[2] === "accept" ? "accepted" : "declined"; n.read = true; }
      s.summary.unread = s.notifications.filter((entry) => !entry.read && entry.available !== false).length;
      return match[2] === "accept" ? json(route, { autoCelebrate: true, posted: true }) : json(route, { ok: true });
    }
    if (path.startsWith("/api/staff/")) return s.staff.handler ? s.staff.handler(route, path, method, body, url) : json(route, { error: "not_found" }, 404);
    return json(route, { error: "not_found" }, 404);
  });
}

export const notification = (n, over = {}) => ({ id: ID.note(n), kind: "reactions.received", category: "reaction", count: 1, createdAt: iso(5 * n), read: false, available: true, ...over });

export const ready = (page) => page.waitForFunction(() => document.documentElement.dataset.appReady === "true", null, { timeout: 8000 });
export const requestsTo = (s, path, method) => s.requests.filter((r) => r.path === path && (!method || r.method === method));
