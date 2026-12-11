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
// Release 2: the two extra switches (every Phase 1 switch stays on, so these specs exercise the full surface).
export const R2_ON = { ...ALL_ON, composerV2: true, staffRecognition: true };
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
    // Release 2 scripted state: limits, the weekly prompt, recognitions addressed to the student, and what POST /api/me/achievements does.
    contribution: { enabled: true, daily: { limit: 1, used: 0 }, weekly: { limit: 5, used: 0 }, pending: false, nextAvailableAt: null },
    prompt: null,
    recognitions: [],
    submitted: [],
    submitFail: null, // { status, body } for the next POST (cleared once used unless sticky)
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
    if (path === "/api/public/campus-wins/prompt") return json(route, { prompt: s.prompt });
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
    if (path === "/api/me/achievements" && method === "POST") {
      if (s.submitFail) { const failure = s.submitFail; if (!failure.sticky) s.submitFail = null; return json(route, failure.body, failure.status); }
      const created = { id: ID.note(900 + s.submitted.length), type: body.type, status: "pending", created: "Just now", ...(body.description ? { description: body.description } : {}) };
      s.submitted.push(body);
      s.submissions.unshift(created);
      s.contribution = { ...s.contribution, pending: true, daily: { ...s.contribution.daily, used: s.contribution.daily.used + 1 } };
      return json(route, { state: "pending", id: created.id }, 201);
    }
    if (path === "/api/me/achievements") return json(route, { submissions: s.submissions });
    if (path === "/api/me/contribution") return json(route, s.contribution);
    if (path === "/api/me/recognitions" && method === "GET") return json(route, { items: s.recognitions });
    match = path.match(/^\/api\/me\/recognitions\/([0-9a-f-]{36})\/(accept|decline|revoke)$/);
    if (match) {
      const found = s.recognitions.find((entry) => entry.id === match[1]);
      if (!found) return json(route, { error: "not_found" }, 404);
      if (match[2] === "accept") { found.state = "accepted"; found.postId = ID.note(700); return json(route, { postId: found.postId }); }
      s.recognitions = s.recognitions.filter((entry) => entry !== found);
      return json(route, { ok: true });
    }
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

// ---------------------------------------------------------------------------------------------------------------------
// Release 2 Staff Desk scripted BFF (staffR2*): moderation queue, summary, recognition, prompts, terms, limits, engagement.
// Append-only block used by campus-wins-release2-staff.spec.mjs. Fictional data only.
export const STAFF_R2_ADMIN = { authenticated: true, csrfToken: "x".repeat(43), user: { role: "admin", mustChangePassword: false, mfaRequired: false } };
export const STAFF_R2_MODERATOR = { ...STAFF_R2_ADMIN, user: { ...STAFF_R2_ADMIN.user, role: "moderator" } };
export const STAFF_R2_PUBLISHER = { ...STAFF_R2_ADMIN, user: { ...STAFF_R2_ADMIN.user, role: "publisher" } };
export const STAFF_R2_FLAGS = { ...ALL_ON, composerV2: true, staffRecognition: true };
export const staffR2Id = (n) => `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STAFF_R2_NOW = Date.now();
const staffR2Iso = (minutesAgo) => new Date(STAFF_R2_NOW - minutesAgo * 60000).toISOString();
// The Monday (UTC date string) of the current week, plus n weeks.
export function staffR2Monday(plusWeeks = 0) {
  const d = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + plusWeeks * 7);
  return d.toISOString().slice(0, 10);
}

export function staffR2Win(n, over = {}) {
  const base = [
    { type: "concept_clicked", author: "Fictional Amira", minutes: 300, description: "Recursion finally made sense after the tutorial.", prompt: "What clicked for you this week?" },
    { type: "project", author: "Fictional Karim", minutes: 120, description: "" },
    { type: "hackathon", author: "Fictional Layla", minutes: 45, description: "Our team of four built a bus tracker." },
    { type: "helped", author: "Fictional Omar", minutes: 600, description: "Walked a classmate through pointers." },
    { type: "internship", author: "Fictional Salma", minutes: 20, description: "" },
  ][(n - 1) % 5];
  return { id: staffR2Id(n), author: base.author, type: base.type, source: "student", created: "9 Dec 2026", createdAt: staffR2Iso(base.minutes), counts: [0, 0, 0],
    ...(base.description ? { description: base.description } : {}), ...(base.prompt ? { prompt: base.prompt } : {}), status: "pending", ...over };
}

// Mutable scenario state. Tests change fields (conflict, fail, errors, holds) between steps.
export function staffR2State(over = {}) {
  const monday = staffR2Monday(0);
  const state = {
    pending: [staffR2Win(1), staffR2Win(2), staffR2Win(3), staffR2Win(4), staffR2Win(5)],
    history: {
      approved: [{ ...post("podium"), id: ID.podium, source: "system", status: "approved", createdAt: staffR2Iso(900) }, { ...staffR2Win(6, { status: "approved", description: "Approved description." }) }],
      hidden: [{ ...staffR2Win(7, { status: "hidden" }) }],
      rejected: [{ ...staffR2Win(8, { status: "rejected", reason: "unclear", description: "x y z fine" }) }],
      removed: [],
    },
    decided7d: 12, median: 3.5,
    conflict: new Set(), gone: new Set(), failures: {}, holds: {}, calls: [],
    students: [{ id: staffR2Id(101), name: "Fictional Nour Hassan" }, { id: staffR2Id(102), name: "Fictional Nora Adel" }, { id: staffR2Id(103), name: "Fictional Noura Samir" }],
    recognitions: [
      { id: staffR2Id(201), recipient: "Fictional Nour Hassan", type: "staff_effort", status: "invited", createdAt: staffR2Iso(60), expiresAt: staffR2Iso(-60 * 24 * 29), mine: true, context: "Great work on the lab." },
      { id: staffR2Id(202), recipient: "Fictional Nora Adel", type: "staff_teamwork", status: "published", createdAt: staffR2Iso(60 * 30), expiresAt: staffR2Iso(-60), mine: false },
      { id: staffR2Id(203), recipient: "Fictional Noura Samir", type: "staff_project", status: "closed", createdAt: staffR2Iso(60 * 90), expiresAt: staffR2Iso(60 * 10), mine: true },
      { id: staffR2Id(204), recipient: "Fictional Omar Fathy", type: "staff_helping", status: "withdrawn", createdAt: staffR2Iso(60 * 50), expiresAt: staffR2Iso(60 * 10), mine: true },
    ],
    createErrors: [], requestKeysSeen: new Map(), created: [],
    bank: [
      { key: "p_clicked", text: "What clicked for you this week?", type: "reflection", active: true },
      { key: "p_helped", text: "Who helped you this week, and how?", type: "community", active: true },
      { key: "p_proud", text: "Share one thing you are proud of.", type: "reflection", active: true },
      { key: "p_old", text: "Retired prompt for testing.", type: "reflection", active: false },
    ],
    schedule: Array.from({ length: 14 }, (_, i) => ({ week: staffR2Monday(i), key: i === 1 ? "p_clicked" : null, text: i === 1 ? "What clicked for you this week?" : i === 3 ? null : "Who helped you this week, and how?", origin: i === 1 ? "scheduled" : i === 3 ? "none" : "rotation" })),
    terms: [{ id: staffR2Id(301), label: "Autumn 2026", start: "2026-10-05", end: "2027-01-22" }],
    limits: { daily: 1, weekly: 5, promptRotation: true },
    monday,
    ...over,
  };
  return state;
}

export function staffR2Install(s, state) {
  const json = (route, payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
  s.staff.state = state;
  s.staff.handler = async (route, path, method, body, url) => {
    state.calls.push({ method, path, query: url.search, body: body ?? null });
    if (state.holds[path]) await state.holds[path];
    const forced = state.failures[path];
    if (forced && (forced.method ? forced.method === method : true)) {
      if (forced.once) delete state.failures[path];
      return json(route, forced.body || { error: "request_failed" }, forced.status || 500);
    }
    const queueOf = () => state.pending;
    if (path === "/api/staff/campus-wins/pending") return json(route, { posts: queueOf() });
    if (path === "/api/staff/campus-wins/history") return json(route, { posts: state.history[url.searchParams.get("status")] || [] });
    if (path === "/api/staff/campus-wins/summary") {
      const dated = state.pending.map((p) => Date.parse(p.createdAt)).filter(Number.isFinite);
      return json(route, { pending: state.pending.length, oldestPendingAt: dated.length ? new Date(Math.min(...dated)).toISOString() : null, decided7d: state.decided7d, medianTurnaroundHours: state.median });
    }
    let match = path.match(/^\/api\/staff\/campus-wins\/([0-9a-f-]{36})\/moderation$/);
    if (match) {
      if (state.gone.has(match[1])) return json(route, { error: "not_found" }, 404);
      if (state.conflict.has(match[1])) { state.pending = state.pending.filter((p) => p.id !== match[1]); return json(route, { error: "invalid_transition" }, 409); }
      const target = status(body.decision);
      const found = state.pending.find((p) => p.id === match[1]) || Object.values(state.history).flat().find((p) => p.id === match[1]);
      state.pending = state.pending.filter((p) => p.id !== match[1]);
      for (const key of Object.keys(state.history)) state.history[key] = state.history[key].filter((p) => p.id !== match[1]);
      if (found && state.history[target]) state.history[target].push({ ...found, status: target, ...(body.reason ? { reason: body.reason } : {}) });
      return json(route, { ok: true });
    }
    function status(decision) { return { approved: "approved", rejected: "rejected", hidden: "hidden", removed: "removed" }[decision]; }
    if (path === "/api/staff/campus-wins/limits") {
      if (method === "PUT") { state.limits = { ...state.limits, daily: body.daily, weekly: body.weekly }; return json(route, { daily: body.daily, weekly: body.weekly }); }
      return json(route, state.limits);
    }
    if (path === "/api/staff/recognitions/students") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      return json(route, { students: state.students.filter((student) => student.name.toLowerCase().includes(q)) });
    }
    if (path === "/api/staff/recognitions" && method === "POST") {
      const queued = state.createErrors.shift();
      if (queued) return json(route, { error: queued.code }, queued.status || 409);
      if (state.requestKeysSeen.has(body.requestKey)) return json(route, { id: state.requestKeysSeen.get(body.requestKey) });
      const id = staffR2Id(400 + state.created.length);
      state.requestKeysSeen.set(body.requestKey, id);
      state.created.push({ id, ...body });
      const student = state.students.find((entry) => entry.id === body.studentId);
      state.recognitions.unshift({ id, recipient: student?.name || "Student", type: body.type, status: "invited", createdAt: new Date().toISOString(), expiresAt: staffR2Iso(-60 * 24 * 30), mine: true, ...(body.context ? { context: body.context } : {}) });
      return json(route, { id });
    }
    if (path === "/api/staff/recognitions") return json(route, { items: state.recognitions });
    match = path.match(/^\/api\/staff\/recognitions\/([0-9a-f-]{36})\/withdraw$/);
    if (match) {
      const item = state.recognitions.find((entry) => entry.id === match[1]);
      if (!item) return json(route, { error: "not_found" }, 404);
      item.status = "withdrawn";
      return json(route, { ok: true });
    }
    if (path === "/api/staff/prompts" && method === "GET") return json(route, { schedule: state.schedule, bank: state.bank });
    if (path === "/api/staff/prompts" && method === "POST") {
      const week = state.schedule.find((entry) => entry.week === body.week);
      if (!week) return json(route, { error: "not_found" }, 404);
      if (body.key) { const prompt = state.bank.find((entry) => entry.key === body.key); Object.assign(week, { key: body.key, text: prompt.text, origin: "scheduled" }); }
      else Object.assign(week, { key: null, text: "Who helped you this week, and how?", origin: "rotation" });
      return json(route, { ok: true });
    }
    if (path === "/api/staff/prompts/terms" && method === "GET") return json(route, { terms: state.terms });
    if (path === "/api/staff/prompts/terms" && method === "POST") { state.terms.push({ id: staffR2Id(310 + state.terms.length), ...body }); return json(route, { ok: true }); }
    match = path.match(/^\/api\/staff\/prompts\/terms\/([0-9a-f-]{36})\/remove$/);
    if (match) { state.terms = state.terms.filter((term) => term.id !== match[1]); return json(route, { ok: true }); }
    if (path === "/api/staff/engagement") {
      return json(route, { weeks: [{ week: "2026-W49", visitors: { weekly: 40 }, reactions: { currentReactors: "<5", postsWithReaction: 12, medianFirstReactionHours: 1.5 }, authors: { distinct: 6, repeatWithin4Weeks: "<5", studentPosts: 9 },
        celebrations: { published: 5 }, moderation: { medianTurnaroundHours: null },
        contributions: { repeatWithin8Weeks: 7, categories: { academic: 12, projects: 8, career: "<5", helping: 6 } }, prompts: { viewers: 31, authors: 9, converted: 7, conversionPct: 29.0 },
        recognition: { issued: 8, accepted: "<5" }, reactionCoveragePct: 64.5 }] });
    }
    if (path === "/api/staff/recognition/health") return json(route, { flags: { recognitionIntake: true, autoCelebrations: true, notifications: true }, cutoff: null, lastSuccessAt: staffR2Iso(5), stale: false, pending: 0, retrying: 0, stalled: 0, reconcileSuggested: 0, failures: [] });
    if (path === "/api/staff/leaderboards/history") return json(route, { publications: [] });
    if (path === "/api/staff/rewards") return json(route, { periods: [] });
    return json(route, { error: "not_found" }, 404);
  };
  return state;
}

export const catalogItem = (n, over = {}) => ({ id: ID.note(500 + n), type: "staff_helping", state: "invited", createdAt: iso(60), expiresAt: new Date(HARNESS_NOW + 20 * 86400000).toISOString(), context: "You explained the lab setup.", ...over });
export const winPost = (type, over = {}) => ({ id: ID.note(300 + Math.floor(Math.random() * 1000)), author: "Fictional Student", type, source: "student", created: "8 Dec 2026", createdAt: iso(90), counts: [1, 0, 0], ...over });
