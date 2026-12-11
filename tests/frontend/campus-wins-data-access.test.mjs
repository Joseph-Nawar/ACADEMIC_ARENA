import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import "../../assets/win-text.js";
import "../../assets/win-catalog.js";
import "../../assets/data-access.js";

const { createArenaDataAccess } = globalThis.AcademicArenaDataAccess;
const root = fileURLToPath(new URL("../../", import.meta.url));
const demoFixture = JSON.parse(readFileSync(join(root, "fixtures/demo/academic-arena.json"), "utf8"));
const demoV2 = JSON.parse(readFileSync(join(root, "assets/demo/campus-wins-v2.json"), "utf8"));

const WIN = "9f8c1c3a-5a0e-4c53-9d3b-2f6f2b0a7e11";
const NOTE = "d0000000-0000-4000-8000-000000000001";
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

function recorder(handler) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(url, "https://arena.test");
    calls.push({ path: parsed.pathname, search: parsed.search, method: options.method, body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers });
    return handler(parsed, options);
  };
  return { calls, fetchImpl };
}

const system = (over = {}) => ({ id: WIN, author: "Sara", type: "rank_podium", source: "system", tier: "podium", period: "Week 5", created: "5 Dec 2026",
  createdAt: "2026-12-05T10:00:00.000Z", counts: [1, 2, 3], ...over });

test("feed_items_are_posts_and_digests_with_allowlisted_fields_only", async () => {
  const { fetchImpl } = recorder(() => response({
    items: [
      { kind: "post", post: system({ author_id: "private", email: "x@example.invalid", note: "free text", tier: "champion" }) },
      { kind: "post", post: { id: "p2", author: "Omar", type: "project", source: "student", created: "4 Dec 2026", createdAt: "2026-12-04T10:00:00.000Z", counts: [0, 0, 0], myReaction: "fire" } },
      { kind: "digest", period: "Week 5", count: 5, champions: 1, createdAt: "2026-12-05T10:00:00.000Z", faces: [{ avatar: "omar", style: "cartoon3d" }, {}, { v2: { bogus: 1 } }, { avatar: "x" }], secret: "x" },
      { kind: "digest", period: "<b>", count: 3, champions: 0, faces: [] },
      { kind: "digest", period: "Week 6", count: 0, champions: 0, faces: [] },
      { kind: "post", post: { id: "p3", author: "Bad", type: "rank_unknown", created: "x", counts: [0, 0, 0] } },
      { kind: "other" }, null, 7,
    ],
    next: "abc123",
  }));
  const feed = await createArenaDataAccess({ mode: "production", fetchImpl }).public.getFeed({});
  assert.equal(feed.state, "ok");
  assert.equal(feed.next, "abc123");
  assert.equal(feed.items.length, 3, "malformed items are dropped, not repaired");
  const [celebration, student, digest] = feed.items;
  assert.deepEqual(celebration, { kind: "post", post: { id: WIN, author: "Sara", type: "rank_podium", category: "academic", created: "5 Dec 2026", counts: [1, 2, 3],
    source: "system", tier: "podium", period: "Week 5", createdAt: "2026-12-05T10:00:00.000Z" } }, "the tier always follows the template key, private fields never survive");
  assert.deepEqual(student.post, { id: "p2", author: "Omar", type: "project", category: "academic", topic: "projects", created: "4 Dec 2026", counts: [0, 0, 0], source: "student", createdAt: "2026-12-04T10:00:00.000Z" },
    "the viewer reaction is never taken from a public item");
  assert.deepEqual(digest, { kind: "digest", period: "Week 5", periodId: "Week 5", count: 5, champions: 1, createdAt: "2026-12-05T10:00:00.000Z",
    faces: [{ avatar: "omar", style: "cartoon3d" }, {}, {}] });
});

test("feed_requests_carry_only_validated_filters_and_the_cursor", async () => {
  const { calls, fetchImpl } = recorder(() => response({ items: [], next: null }));
  const api = createArenaDataAccess({ mode: "production", fetchImpl });
  await api.public.getFeed({});
  await api.public.getFeed({ category: "academic", source: "celebrations", period: "Week 5", cursor: "c-1" });
  await api.public.getFeed({ category: "nope", source: "nope", period: "<x>" });
  assert.deepEqual(calls.map((call) => call.path + call.search), [
    "/api/public/campus-wins",
    "/api/public/campus-wins?category=academic&source=celebrations&period=Week+5&cursor=c-1",
    "/api/public/campus-wins",
  ]);
  await assert.rejects(() => api.public.getFeed({ cursor: "bad cursor" }), { code: "invalid_cursor" });
  await assert.rejects(() => api.public.getFeed({ cursor: "x".repeat(600) }), { code: "invalid_cursor" });
});

test("feed_understands_the_v1_posts_shape_and_reports_empty_and_unavailable_honestly", async () => {
  const legacy = recorder(() => response({ posts: [{ id: "p1", author: "Omar", type: "top3", created: "now", counts: [1, 0, 0] }] }));
  const page = await createArenaDataAccess({ mode: "production", fetchImpl: legacy.fetchImpl }).public.getFeed({});
  assert.equal(page.state, "ok");
  assert.equal(page.items[0].kind, "post");
  const empty = await createArenaDataAccess({ mode: "production", fetchImpl: async () => response({ items: [], next: "stale-cursor" }) }).public.getFeed({});
  assert.deepEqual(empty, { state: "empty", items: [], next: null }, "an empty page never offers another page");
  for (const bad of [() => response({}), () => response("x"), () => { throw new Error("down"); }, () => response({ error: "unavailable" }, 503)]) {
    const result = await createArenaDataAccess({ mode: "production", fetchImpl: async () => bad() }).public.getFeed({});
    assert.deepEqual(result, { state: "unavailable", items: [], next: null });
  }
  const oddCursor = await createArenaDataAccess({ mode: "production", fetchImpl: async () => response({ items: [{ kind: "digest", period: "Week 5", count: 2, champions: 0, faces: [] }], next: "has space" }) }).public.getFeed({});
  assert.equal(oddCursor.next, null, "a malformed cursor is dropped");
});

test("single_post_distinguishes_not_found_from_unavailable_and_rejects_non_uuid_ids_locally", async () => {
  const { calls, fetchImpl } = recorder((url) => url.pathname.endsWith(WIN) ? response({ post: system() }) : response({ error: "not_found" }, 404));
  const api = createArenaDataAccess({ mode: "production", fetchImpl });
  assert.equal((await api.public.getWin(WIN)).state, "ok");
  assert.equal((await api.public.getWin("9f8c1c3a-5a0e-4c53-9d3b-2f6f2b0a7e22")).state, "not_found");
  assert.deepEqual(await api.public.getWin("../../x"), { state: "not_found", post: null });
  assert.equal(calls.length, 2, "a malformed id never reaches the network");
  const down = createArenaDataAccess({ mode: "production", fetchImpl: async () => response({ error: "unavailable" }, 503) });
  assert.equal((await down.public.getWin(WIN)).state, "unavailable");
  const garbage = createArenaDataAccess({ mode: "production", fetchImpl: async () => response({ post: { id: WIN } }) });
  assert.equal((await garbage.public.getWin(WIN)).state, "unavailable");
});

test("latest_and_home_follow_the_contract_and_cap_the_strip_at_three", async () => {
  const { fetchImpl } = recorder((url) => url.pathname.endsWith("/latest")
    ? response({ latestAt: "2026-12-08T09:00:00.000Z" })
    : response({ items: [1, 2, 3, 4].map((n) => ({ kind: "post", post: system({ id: `9f8c1c3a-5a0e-4c53-9d3b-2f6f2b0a7e0${n}` }) })) }));
  const api = createArenaDataAccess({ mode: "production", fetchImpl });
  assert.deepEqual(await api.public.getLatest(), { latestAt: "2026-12-08T09:00:00.000Z" });
  assert.equal((await api.public.getHome()).items.length, 3);
  const off = createArenaDataAccess({ mode: "production", fetchImpl: async () => response({ items: [] }) });
  assert.deepEqual(await off.public.getHome(), { state: "empty", items: [] });
  assert.deepEqual(await off.public.getLatest(), { latestAt: null });
  const broken = createArenaDataAccess({ mode: "production", fetchImpl: async () => { throw new Error("x"); } });
  assert.deepEqual(await broken.public.getLatest(), { latestAt: null });
  assert.equal((await broken.public.getHome()).state, "unavailable");
});

test("campus_wins_switches_default_to_off_and_share_the_one_features_request", async () => {
  const names = ["notifications", "achievementNotifications", "autoCelebrations", "celebrationPopups", "homeWinsPreview", "engagementMetrics", "composerV2", "staffRecognition"];
  const allOff = Object.fromEntries(names.map((name) => [name, false]));
  const { calls, fetchImpl } = recorder(() => response({ studentSignIn: true, campusWins: { notifications: true, autoCelebrations: "yes", homeWinsPreview: true, extra: true } }));
  const api = createArenaDataAccess({ mode: "production", fetchImpl });
  assert.equal((await api.public.getFeatures()).studentSignIn, true);
  assert.deepEqual(await api.public.getCampusWinsFeatures(), { ...allOff, notifications: true, homeWinsPreview: true });
  assert.equal(calls.length, 1, "the page reads /api/public/features once");
  for (const body of [{}, { campusWins: null }, { campusWins: "on" }, { campusWins: [] }]) {
    assert.deepEqual(await createArenaDataAccess({ mode: "production", fetchImpl: async () => response(body) }).public.getCampusWinsFeatures(), allOff);
  }
  assert.deepEqual(await createArenaDataAccess({ mode: "production", fetchImpl: async () => { throw new Error("x"); } }).public.getCampusWinsFeatures(), allOff);
});

test("engagement_counters_send_only_an_allowed_event_name_and_never_throw", async () => {
  const { calls, fetchImpl } = recorder(() => response({}, 204));
  const api = createArenaDataAccess({ mode: "production", fetchImpl });
  api.public.trackEngagement("wins_view");
  api.public.trackEngagement("notification_open", "system");
  api.public.trackEngagement("home_to_feed", "someone@example.invalid");
  api.public.trackEngagement("page_load_with_user_id");
  api.public.trackEngagement(undefined);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(calls.map((call) => [call.path, call.method, call.body]), [
    ["/api/public/engagement", "POST", { event: "wins_view" }],
    ["/api/public/engagement", "POST", { event: "notification_open", source: "system" }],
    ["/api/public/engagement", "POST", { event: "home_to_feed" }],
  ]);
  const failing = createArenaDataAccess({ mode: "production", fetchImpl: async () => { throw new Error("offline"); } });
  assert.doesNotThrow(() => failing.public.trackEngagement("wins_view"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  const demo = recorder(() => response({}));
  createArenaDataAccess({ mode: "demo", hostname: "127.0.0.1", fetchImpl: demo.fetchImpl }).public.trackEngagement("wins_view");
  assert.equal(demo.calls.length, 0, "the fictional demo makes no counter requests");
});

test("notification_summary_and_list_are_allowlisted_and_unavailable_items_lose_their_link", async () => {
  const { calls, fetchImpl } = recorder((url) => url.pathname.endsWith("/summary")
    ? response({ enabled: true, unread: 3, latestWinAt: "2026-12-08T09:00:00Z", winsSeenAt: "bad", celebration: { id: NOTE, tier: "champion", period: "Week 5" }, popups: true, extra: 1 })
    : response({ items: [
      { id: NOTE, kind: "achievement.earned", category: "achievement", count: 1, createdAt: "2026-12-08T09:00:00Z", read: false, available: true, tier: "podium", period: "Week 6", invitation: "open", link: "/?page=wins&mine=1" },
      { id: "d0000000-0000-4000-8000-000000000002", kind: "reactions.received", count: 3, createdAt: "2026-12-08T08:00:00Z", read: true, available: true, link: `/?win=${WIN}` },
      { id: "d0000000-0000-4000-8000-000000000003", kind: "reactions.received", count: 1, createdAt: "2026-12-08T07:00:00Z", read: false, available: false, link: `/?win=${WIN}` },
      { id: "d0000000-0000-4000-8000-000000000004", kind: "submission.rejected", createdAt: "2026-12-08T06:00:00Z", read: false, available: true, feedback: "<script>", note: "raw reviewer text", link: "https://evil.example/" },
      { id: "d0000000-0000-4000-8000-000000000005", kind: "mystery", createdAt: "2026-12-08T06:00:00Z" },
      { id: "not-a-uuid", kind: "submission.approved", createdAt: "2026-12-08T06:00:00Z" },
    ], next: "n1" }));
  const student = createArenaDataAccess({ mode: "production", fetchImpl }).student;
  assert.deepEqual(await student.getNotificationSummary(), { enabled: true, unread: 3, latestWinAt: "2026-12-08T09:00:00Z", winsSeenAt: null,
    celebration: { id: NOTE, tier: "champion", period: "Week 5" }, popups: true });
  const page = await student.listNotifications({ limit: 99 });
  assert.equal(calls[1].search, "?limit=30", "the page size is bounded");
  assert.equal(page.next, "n1");
  assert.equal(page.items.length, 4);
  assert.equal(page.items[0].link, "/?page=wins&mine=1");
  assert.equal(page.items[0].invitation, "open");
  assert.equal(page.items[2].available, false);
  assert.equal(Object.hasOwn(page.items[2], "link"), false, "no destination for a post that is gone");
  assert.equal(Object.hasOwn(page.items[3], "link"), false, "an unknown destination is dropped");
  assert.equal(Object.hasOwn(page.items[3], "feedback"), false);
  assert.equal(JSON.stringify(page).includes("raw reviewer text"), false);
  await assert.rejects(() => student.listNotifications({ cursor: "bad cursor" }), { code: "invalid_cursor" });
});

test("notification_writes_use_the_contract_routes_and_reject_bad_ids_before_the_network", async () => {
  const { calls, fetchImpl } = recorder((url) => {
    if (url.pathname.endsWith("/read")) return response({ unread: 2 });
    if (url.pathname.endsWith("/accept")) return response({ autoCelebrate: true, posted: true });
    return response({ ok: true });
  });
  const student = createArenaDataAccess({ mode: "production", fetchImpl }).student;
  assert.deepEqual(await student.markNotificationsRead({ ids: [NOTE, "bad"] }), { unread: 2 });
  assert.deepEqual(await student.markNotificationsRead({ all: true }), { unread: 2 });
  await student.claimCelebration(NOTE);
  await student.markCelebrated(NOTE);
  await student.setWinsSeen("2026-12-08T09:00:00.000Z");
  assert.deepEqual(await student.acceptCelebration(NOTE), { autoCelebrate: true, posted: true });
  await student.declineCelebration(NOTE);
  assert.deepEqual(calls.map((call) => [call.method, call.path, call.body]), [
    ["POST", "/api/me/notifications/read", { ids: [NOTE] }],
    ["POST", "/api/me/notifications/read", { all: true }],
    ["POST", `/api/me/notifications/${NOTE}/claim`, {}],
    ["POST", `/api/me/notifications/${NOTE}/celebrated`, {}],
    ["POST", "/api/me/wins-seen", { seenAt: "2026-12-08T09:00:00.000Z" }],
    ["POST", `/api/me/celebrations/${NOTE}/accept`, {}],
    ["POST", `/api/me/celebrations/${NOTE}/decline`, {}],
  ]);
  const before = calls.length;
  await assert.rejects(() => student.markNotificationsRead({ ids: ["x"] }), { code: "invalid_request" });
  await assert.rejects(() => student.markNotificationsRead({}), { code: "invalid_request" });
  await assert.rejects(() => student.markCelebrated("x"), { code: "invalid_request" });
  await assert.rejects(() => student.claimCelebration("x"), { code: "invalid_request" });
  await assert.rejects(() => student.acceptCelebration("../x"), { code: "invalid_request" });
  await assert.rejects(() => student.setWinsSeen("yesterday"), { code: "invalid_request" });
  assert.equal(calls.length, before);
  const ids = Array.from({ length: 150 }, (_, n) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`);
  await student.markNotificationsRead({ ids });
  assert.equal(calls.at(-1).body.ids.length, 100, "at most 100 ids per request");
});

test("settings_and_recognition_use_exact_keys_and_known_states", async () => {
  const state = { settings: { achievements: true, moderation: true, reactions: false, popups: true } };
  const { calls, fetchImpl } = recorder((url, options) => {
    if (url.pathname.endsWith("/notification-settings")) return response(options.method === "PUT" ? JSON.parse(options.body) : state.settings);
    if (url.pathname.endsWith("/restore")) return response({ restored: 2 });
    return options.method === "PUT" ? response({ autoCelebrate: true, canRestore: 2 }) : response({ autoCelebrate: false, canRestore: 2, items: [
      { tier: "podium", period: "Week 5", state: "public", postId: WIN, earnedAt: "2026-12-05T10:00:00Z" },
      { tier: "podium", period: "Week 4", state: "private", postId: WIN },
      { tier: "elite", period: "Week 3", state: "earlier" },
      { tier: "legend", period: "Week 3", state: "earlier" },
      { tier: "podium", period: "Week 2", state: "mystery" },
    ] });
  });
  const student = createArenaDataAccess({ mode: "production", fetchImpl }).student;
  assert.deepEqual(await student.getNotificationSettings(), state.settings);
  assert.deepEqual(await student.setNotificationSettings({ ...state.settings, reactions: true, junk: 1 }), { ...state.settings, reactions: true });
  assert.deepEqual(calls[1].body, { achievements: true, moderation: true, reactions: true, popups: true });
  await assert.rejects(() => student.setNotificationSettings({ achievements: true }), { code: "invalid_request" });
  const recognition = await student.getRecognition();
  assert.equal(recognition.canRestore, 2);
  assert.deepEqual(recognition.items.map((item) => item.state), ["public", "private", "earlier"]);
  assert.equal(recognition.items[0].postId, WIN);
  assert.equal(Object.hasOwn(recognition.items[1], "postId"), false, "a private celebration has no public post");
  assert.deepEqual(await student.setAutoCelebrate(true), { autoCelebrate: true, canRestore: 2 });
  assert.deepEqual(calls.at(-1).body, { autoCelebrate: true });
  await assert.rejects(() => student.setAutoCelebrate("yes"), { code: "invalid_request" });
  assert.deepEqual(await student.restoreRecognition(), { restored: 2 });
  assert.equal(calls.at(-1).path, "/api/me/recognition/restore");
});

test("staff_recognition_reads_are_bounded_and_cells_under_five_stay_hidden", async () => {
  const { calls, fetchImpl } = recorder((url) => {
    if (url.pathname.endsWith("/health")) return response({ flags: { recognitionIntake: true, autoCelebrations: 1 }, cutoff: null, lastSuccessAt: "2026-12-08T09:00:00Z", stale: true,
      pending: 2, retrying: 1, stalled: -4, reconcileSuggested: 0, failures: [{ ref: "r-1", period: "Week 5", step: "post", sqlstate: "23505", attempts: 3, state: "stalled", name: "Private Student" }, { ref: "../x" }] });
    if (url.pathname.endsWith("/engagement")) return response({ weeks: [{ week: "2026-W49", visitors: { weekly: "12", studentDays: "<5", homePreview: "<5", homeToFeed: "<5", notificationOpen: "<5" }, authors: { distinct: "3", studentPosts: "7", repeatWithin4Weeks: "<5" }, celebrations: { published: "<5" }, reactions: { historicalReactors: "<5", currentReactors: "<5", postsPublished: "9", postsWithReaction: "9", medianFirstReactionHours: 1.234 }, moderation: { medianTurnaroundHours: null }, optOuts: "<5", contributions: { repeatWithin8Weeks: "<5", categories: { academic: "6", projects: "<5", bogus: "9" } }, prompts: { viewers: "11", authors: "<5", converted: "<5", conversionPct: 18.2 }, recognition: { issued: "<5", accepted: "<5" }, reactionCoveragePct: 64 }] });
    if (url.pathname.endsWith("/preview")) return response({ period: "2026-27:week-05", label: "Week 5", entitled: { champion: 1, podium: 4, elite: 0 }, historical: false, wouldPublish: 5 });
    return response({ ok: true, result: { busy: false, examined: 4, recorded: 4, failed: 0, stalled: 0 } });
  });
  const staff = createArenaDataAccess({ mode: "production", fetchImpl }).staff;
  const health = await staff.recognitionHealth();
  assert.equal(health.stale, true);
  assert.equal(health.stalled, 0);
  assert.deepEqual(health.failures, [{ ref: "r-1", period: "Week 5", step: "post", sqlstate: "23505", attempts: 3, state: "stalled" }], "refs only, no names");
  const weeks = await staff.engagement(99);
  assert.equal(calls.at(-1).search, "?weeks=12");
  assert.deepEqual(weeks[0].students, { visitors: 12, reactors: "<5", authors: 3, repeatAuthors: "<5" });
  assert.deepEqual(weeks[0].release2.categories, { academic: 6, projects: "<5" }, "only known categories, small groups stay hidden");
  assert.equal(weeks[0].release2.promptConversionPct, 18.2);
  assert.equal(weeks[0].release2.reactionCoveragePct, 64);
  assert.equal(weeks[0].medianFirstReactionHours, 1.2);
  assert.equal((await staff.recognitionPreview(" 2026-27:Week-05 ")).wouldPublish, 5);
  assert.equal(calls.at(-1).search, "?periodKey=2026-27%3Aweek-05");
  assert.deepEqual(await staff.recognitionSync(), { busy: false, examined: 4, recorded: 4, failed: 0, stalled: 0 });
  await staff.recognitionRetry("r-1");
  await staff.recognitionReconcile("2026-27:week-05");
  assert.deepEqual(calls.slice(-2).map((call) => [call.path, call.body]), [["/api/staff/recognition/retry", { ref: "r-1" }], ["/api/staff/recognition/reconcile", { periodKey: "2026-27:week-05" }]]);
  const before = calls.length;
  await assert.rejects(() => staff.recognitionRetry("../x"), { code: "invalid_request" });
  await assert.rejects(() => staff.recognitionReconcile("x"), { code: "invalid_request" });
  await assert.rejects(() => staff.recognitionPreview("A B"), { code: "invalid_request" });
  assert.equal(calls.length, before);
});

test("moderation_lists_keep_the_source_tier_and_period_of_a_celebration", async () => {
  const { fetchImpl } = recorder(() => response({ posts: [system(), { id: "p2", author: "Omar", type: "workshop", source: "student", created: "now", counts: [0, 0, 0] }] }));
  const { posts } = await createArenaDataAccess({ mode: "production", fetchImpl }).staff.listCampusWinHistory("approved");
  assert.equal(posts[0].source, "system");
  assert.equal(posts[0].tier, "podium");
  assert.equal(posts[0].period, "Week 5");
  assert.equal(posts[1].source, "student");
});

test("demo_data_is_fictional_complete_and_needs_no_network_beyond_its_fixtures", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === "/fixtures/demo/academic-arena.json") return response(demoFixture);
    if (url === "/fixtures/demo/campus-wins-v2.json") return response(demoV2);
    throw new Error("unexpected request " + url);
  };
  const api = createArenaDataAccess({ mode: "demo", hostname: "127.0.0.1", fetchImpl, storage: undefined });
  assert.deepEqual(await api.public.getCampusWinsFeatures(), { notifications: true, achievementNotifications: true, autoCelebrations: true, celebrationPopups: true, homeWinsPreview: true, engagementMetrics: false, composerV2: true, staffRecognition: true });
  const all = await api.public.getFeed({});
  assert.equal(all.items.filter((item) => item.kind === "digest").length, 1, "the busy week is one digest");
  assert.equal(all.items.filter((item) => item.kind === "post" && item.post.source === "student").length, 10, "the four original student posts are unchanged, with the six Release 2 posts beside them");
  assert.equal(all.items.filter((item) => item.kind === "post" && item.post.source === "staff").length, 2, "staff recognitions are woven in");
  const celebrations = await api.public.getFeed({ source: "celebrations", period: "Week 5" });
  assert.equal(celebrations.items.length, 3);
  assert.match(celebrations.next, /^o3$/);
  const more = await api.public.getFeed({ source: "celebrations", period: "Week 5", cursor: celebrations.next });
  assert.equal(more.items.length, 2);
  assert.equal(more.next, null);
  const tiers = [...celebrations.items, ...more.items].map((item) => item.post.tier).sort();
  assert.deepEqual(tiers, ["champion", "podium", "podium", "podium", "podium"]);
  assert.equal((await api.public.getFeed({ source: "students" })).items.every((item) => item.post.source === "student"), true);
  assert.equal((await api.public.getHome()).items.length, 3);
  assert.equal((await api.public.getWin(demoV2.celebrations[0].id)).state, "ok");
  assert.equal((await api.public.getWin("9f8c1c3a-5a0e-4c53-9d3b-2f6f2b0a7e22")).state, "not_found");
  const notifications = await api.student.listNotifications({ limit: 30 });
  assert.equal(notifications.items.length, 8, "six notifications and two staff-recognition invitations");
  assert.ok(notifications.items.some((item) => item.invitation === "open"), "an opt-in invitation is included");
  assert.ok(notifications.items.some((item) => item.kind === "submission.rejected"));
  assert.ok(notifications.items.some((item) => !item.available), "an unavailable item is included");
  const recognition = await api.student.getRecognition();
  assert.deepEqual([...new Set(recognition.items.map((item) => item.state))].sort(), ["awaiting_consent", "earlier", "private", "public", "withdrawn"]);
  assert.ok(calls.every((url) => url.startsWith("/fixtures/demo/")), "only fixtures are requested");
  // Everything in the demo data is labelled fictional.
  assert.match(demoV2.note, /Fictional/);
  assert.equal(demoV2.mode, "fictional-demo");
});
