// Campus Wins V2 (student-facing): the scripted-contract suite (production build, page.route fixtures of
// docs/campus-wins-v2/12-phase-1-api-contract.md) and the fictional offline demo suite (demo build).
// Fictional data only. Set AA_SHOTS=1 to also write review screenshots to .demo-shots/.
import assert from "node:assert/strict";
import { join } from "node:path";
import { runCampusWinsAccessibilityTests } from "./campus-wins-a11y.spec.mjs";
import { ALL_OFF, ALL_ON, ID, createServer, digest, install, item, notification, post, ready, requestsTo, v2Look } from "./campus-wins-v2-harness.mjs";

const NO_OVERFLOW = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
const feedCards = (page) => page.locator("#wins-feed .win-post");

async function open(browser, s, { viewport = { width: 1280, height: 900 }, path = "/", baseUrl, reducedMotion = "no-preference", clock = false, errors = [] } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  await install(page, s);
  if (clock) await page.clock.install();
  await page.goto(baseUrl + path);
  await ready(page);
  return { page, context, errors };
}

const dataset = (page) => page.evaluate(() => ({ ...document.documentElement.dataset }));
const unreadOf = (s) => s.notifications.filter((n) => !n.read && n.available !== false).length;

function ownCharacter(over = {}) {
  return { saved: true, activeLook: "v2", revision: 1, classic: null, v2: v2Look({ character: "kofi" }), showOnLeaderboard: false, showOnCampusWins: true, studioEnabled: true, owned: ["essentials", "champion", "podium", "elite"], grants: [], publication: "not_saved", ...over };
}

async function shot(page, root, name) {
  if (process.env.AA_SHOTS && root) await page.screenshot({ path: join(root, ".demo-shots", name + ".png"), fullPage: true });
}

// ---------------------------------------------------------------------------------------------------------------------
async function flagsOff(browser, baseUrl) {
  const s = createServer({ features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: ALL_OFF },
    feed: () => ({ items: [] }) });
  const { page, context, errors } = await open(browser, s, { baseUrl });
  assert.equal(await page.locator(".wins-sneak").isVisible(), true, "the current promo stays");
  assert.match(await page.locator(".wins-sneak h2").textContent(), /CELEBRATE EACH OTHER/);
  assert.equal(await page.locator("#around-campus").isVisible(), false);
  assert.equal(await page.locator("#notif-wrap").isVisible(), false, "no bell");
  assert.equal(await page.locator(".new-dot").count(), 0, "no dot nodes are created");
  assert.equal(await page.locator("#wins-source").isVisible(), false);
  assert.equal(await page.locator("#wins-view").isVisible(), false);
  assert.equal(await page.locator("#arena-celebrate").count(), 0);
  await page.locator('.nav-link[data-page="wins"]').click();
  assert.equal(await page.locator(".wins-guardrail").textContent(), "Every win is reviewed by staff before it appears.");
  await page.waitForFunction(() => document.getElementById("wins-status").dataset.state === "empty");
  assert.equal(await page.evaluate(() => location.search), "?page=wins", "the address follows the page");
  await page.locator('.nav-link[data-page="leaderboard"]').click();
  assert.equal(await page.evaluate(() => location.search), "", "home has a clean address");
  const touched = s.requests.map((r) => r.path).filter((path) => /notifications|wins-seen|recognition|\/home$|\/latest$|engagement|celebrat/.test(path));
  assert.deepEqual(touched, [], "a switched-off feature makes no requests");
  assert.deepEqual(errors, []);
  await context.close();

  // Without a campusWins object at all (an older server), and with every API failing, the page behaves the same.
  const legacy = createServer({ features: { studentSignIn: true, avatarPersonalization: false, welcomeDialog: false, characterStudioV2: false }, feed: () => ({ posts: [] }) });
  const old = await open(browser, legacy, { baseUrl });
  assert.equal(await old.page.locator(".wins-sneak").isVisible(), true);
  assert.equal(await old.page.locator("#notif-wrap").isVisible(), false);
  await old.context.close();
  const down = createServer({ feed: () => { throw new Error("x"); } });
  down.features = { error: "unavailable" };
  const failing = await open(browser, down, { baseUrl });
  assert.equal(await failing.page.locator(".wins-sneak").isVisible(), true, "when switches cannot be read, everything stays as today");
  assert.equal(await failing.page.locator("#notif-wrap").isVisible(), false);
  await failing.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function feedAndFilters(browser, baseUrl, root) {
  const s = createServer({ posts: {} });
  const { page, context, errors } = await open(browser, s, { baseUrl, path: "/?page=wins" });
  assert.equal(await page.locator("#page-wins").isVisible(), true, "?page=wins opens the wins page");
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed article").length === 3);
  assert.equal(await page.locator("#wins-feed .win-digest").count(), 1);
  assert.equal(await feedCards(page).count(), 2);
  const student = page.locator('#wins-feed .win-post[data-source="student"]');
  const podium = page.locator('#wins-feed .win-post[data-tier="podium"]');
  assert.equal(await student.locator(".win-chip-student").textContent(), "STUDENT WIN");
  assert.equal(await podium.locator(".win-chip-celebration").textContent(), "CELEBRATION");
  assert.equal(await podium.locator(".celebration-attribution").textContent(), "PODIUM FINISH · WEEK 5");
  assert.equal(await podium.locator(".sticker-text").textContent(), "ON THE PODIUM!");
  assert.equal(await podium.locator(".tier-art svg").count(), 1, "tier artwork");
  assert.equal(await podium.locator(".win-avatar img").count(), 1, "no look fields: the neutral figure");
  assert.match(await podium.locator(".win-avatar img").getAttribute("src"), /illustrated\/neutral\/portrait\.webp$/);
  assert.equal(await podium.locator(".react-btn").first().getAttribute("aria-label"), "Cheer for Fictional Podium's podium finish with Heart, 1 so far");
  assert.equal(await page.locator(".wins-guardrail").textContent(), "Student wins are reviewed by staff before they appear. Celebrations are automatic and share only what each student has chosen.");
  assert.match(await page.locator("#wins-feed .win-digest .sticker-text").textContent(), /5 students celebrated in Week 5/);
  assert.equal(await page.locator("#wins-feed .win-digest .digest-face").count(), 3);
  await shot(page, root, "feed-desktop-1280");

  // Direct reaction: only that card changes, nothing is refetched.
  const feedGets = requestsTo(s, "/api/public/campus-wins", "GET").length;
  const heart = podium.locator(".react-btn").first();
  await heart.click();
  await page.waitForFunction(() => document.querySelector('.win-post[data-tier="podium"] .react-btn').textContent.includes("2"));
  assert.equal(await heart.getAttribute("aria-pressed"), "true");
  assert.match(await heart.getAttribute("aria-label"), /with Heart, 2 so far/);
  assert.equal(await student.locator(".react-btn").first().textContent(), "❤️ 3", "other cards are untouched");
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").length, feedGets, "no reload after a reaction");
  await podium.locator(".react-btn").nth(1).click();
  await page.waitForFunction(() => document.querySelector('.win-post[data-tier="podium"] .react-btn').textContent.includes("1"));
  assert.equal(await podium.locator(".react-btn").nth(1).getAttribute("aria-pressed"), "true");
  assert.equal(await heart.getAttribute("aria-pressed"), "false", "switching moves the reaction");

  // Load more follows the cursor and appends without duplicates.
  assert.equal(await page.locator("#wins-more").isVisible(), true);
  await page.locator("#wins-more").click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed article").length === 5);
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, "?cursor=page2");
  assert.equal(await page.locator("#wins-more").isVisible(), false, "no cursor, no button");
  const elite = page.locator('#wins-feed .win-post[data-tier="elite"]');
  assert.equal(await elite.locator(".celebration-attribution").textContent(), "TOP TEN · WEEK 5", "the Elite variant is supported");
  assert.equal(await elite.locator(".sticker-text").textContent(), "TOP TEN!");

  // Source filter next to the category filters; the address follows.
  assert.equal(await page.locator("#wins-source .wins-filter").count(), 3);
  await page.locator('#wins-source [data-source="celebrations"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2 && !document.querySelector("#wins-feed .win-digest"));
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, "?source=celebrations");
  assert.equal(await page.evaluate(() => location.search), "?page=wins&source=celebrations");
  assert.equal(await page.locator('#wins-source [data-source="celebrations"]').getAttribute("aria-pressed"), "true");
  const champion = page.locator('#wins-feed .win-post[data-tier="champion"]');
  assert.equal(await champion.locator(".celebration-portrait svg").count(), 1, "the consented look is drawn by the shared renderer");
  assert.equal(await champion.locator(".celebration-attribution").textContent(), "CHAMPION · WEEK 5");
  assert.equal(await podium.locator(".celebration-portrait").count(), 1, "Podium cards feature the consented look too");
  assert.equal(await page.locator("#wins-source").evaluate((node) => getComputedStyle(node).display !== "none"), true);
  await page.locator('#wins-source [data-source="students"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#wins-feed .win-post[data-source="student"]').length === 2);
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, "?source=students");
  await page.locator('.wins-filter[data-filter="academic"]').click();
  await page.waitForFunction(() => true);
  assert.match(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, /category=academic/);
  assert.match(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, /source=students/);
  await page.locator('.wins-filter[data-filter="all"]').click();
  await page.locator('#wins-source [data-source="all"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-digest").length === 1);
  assert.equal(await page.evaluate(() => location.search), "?page=wins");

  // The digest opens the Celebrations list for its period.
  await page.locator("#wins-feed .win-digest .digest-open").click();
  assert.equal(await page.evaluate(() => location.search), "?page=wins&source=celebrations&period=Week+5");
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2 && !document.querySelector("#wins-feed .win-digest"));
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").at(-1).query, "?source=celebrations&period=Week+5");
  assert.equal(await page.locator("#wins-feed .win-digest").count(), 0);
  assert.deepEqual(errors, []);
  await context.close();

  // Direct link with filters; an unknown source and an invalid period are ignored.
  const linked = await open(browser, createServer(), { baseUrl, path: "/?page=wins&source=celebrations&period=Week%205" });
  await linked.page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2);
  assert.equal(await linked.page.locator('#wins-source [data-source="celebrations"]').getAttribute("aria-pressed"), "true");
  await linked.context.close();
  const bad = createServer();
  const odd = await open(browser, bad, { baseUrl, path: "/?page=wins&source=bogus&period=%3Cb%3E" });
  assert.equal(await odd.page.locator("#page-wins").isVisible(), true);
  assert.equal(requestsTo(bad, "/api/public/campus-wins", "GET").every((r) => !r.query.includes("bogus") && !r.query.includes("%3Cb")), true);
  await odd.context.close();

  // Unknown routes mean home; the address is cleaned.
  for (const path of ["/?page=staff", "/?page=bogus", "/?win=not-a-uuid", "/?foo=1", "/?page=wins%0A"]) {
    const home = await open(browser, createServer(), { baseUrl, path });
    const onWins = await home.page.locator("#page-wins").isVisible();
    if (path === "/?page=wins%0A") { await home.context.close(); continue; }
    assert.equal(onWins, false, path);
    assert.equal(await home.page.locator("#page-leaderboard").isVisible(), true, path);
    assert.equal(await home.page.evaluate(() => location.search), "", path);
    await home.context.close();
  }
}

async function feedStates(browser, baseUrl) {
  // Error with retry, then recovery; empty copy; a failing second page keeps what is shown.
  let fail = true;
  const s = createServer({ feed: (query) => {
    if (fail) return { error: "unavailable" };
    return query.get("source") === "celebrations" ? { items: [], next: null } : { items: [item(post("student"))], next: query.get("cursor") ? null : "again" };
  } });
  const { page, context } = await open(browser, s, { baseUrl, path: "/?page=wins" });
  s.requests.length = 0;
  // 200 with an error body counts as no usable items; use a real failure for the error state.
  await page.route("**/api/public/campus-wins?**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' }), { times: 1 });
  await page.locator('.wins-filter[data-filter="community"]').click();
  await page.waitForFunction(() => document.getElementById("wins-status").dataset.state === "unavailable");
  assert.match(await page.locator("#wins-status").textContent(), /temporarily unavailable/);
  assert.equal(await page.locator("#wins-feed .wins-retry").count(), 1);
  fail = false;
  await page.locator("#wins-feed .wins-retry").click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 1);
  await page.locator('#wins-source [data-source="celebrations"]').click();
  await page.waitForFunction(() => document.getElementById("wins-status").dataset.state === "empty");
  assert.equal(await page.locator("#wins-status").textContent(), "No celebrations are on Campus Wins yet.");
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function singlePost(browser, baseUrl, root) {
  const s = createServer();
  s.posts[ID.podium] = post("podium");
  const { page, context, errors } = await open(browser, s, { baseUrl, path: `/?win=${ID.podium}` });
  await page.locator("#wins-single .win-post.is-target").waitFor({ state: "visible" });
  assert.equal(await page.locator("#page-wins").isVisible(), true);
  assert.equal(await page.evaluate(() => location.search), `?win=${ID.podium}`);
  assert.equal(await page.locator("#wins-single .celebration-attribution").textContent(), "PODIUM FINISH · WEEK 5");
  assert.equal(await page.locator("#wins-single").evaluate((node) => node.getBoundingClientRect().top < innerHeight), true, "scrolled into view");
  await shot(page, root, "single-post-desktop-1280");
  await page.locator("#wins-single .outline-btn").click();
  assert.equal(await page.locator("#wins-single").isVisible(), false);
  assert.equal(await page.evaluate(() => location.search), "?page=wins");
  assert.deepEqual(errors, []);
  await context.close();

  // Hidden, withdrawn, removed and unknown all read the same, calmly.
  const missing = await open(browser, createServer(), { baseUrl, path: `/?win=${ID.gone}` });
  await missing.page.locator("#wins-single .wins-single-note").waitFor({ state: "visible" });
  assert.match(await missing.page.locator("#wins-single .wins-single-note").textContent(), /no longer available/);
  assert.equal(await missing.page.locator("#wins-single .win-post").count(), 0);
  assert.equal(await missing.page.locator("#wins-single .outline-btn").count(), 1, "a way back to the feed");
  await shot(missing.page, root, "single-post-unavailable-desktop-1280");
  await missing.context.close();

  // A server failure is not "no longer available".
  const down = createServer({ postDown: true });
  const failing = await open(browser, down, { baseUrl, path: `/?win=${ID.podium}` });
  await failing.page.locator("#wins-single .wins-single-note").waitFor();
  assert.match(await failing.page.locator("#wins-single .wins-single-note").textContent(), /couldn't be opened/);
  await failing.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function homeStrip(browser, baseUrl, root) {
  const s = createServer();
  s.home = () => ({ items: [item(post("podium", { counts: [1, 1, 1] })), digest(), item(post("student"))] });
  s.feed = () => ({ items: [digest(), item(post("podium", { counts: [1, 1, 1] })), item(post("student"))], next: null });
  const { page, context, errors } = await open(browser, s, { baseUrl });
  await page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await page.locator(".wins-sneak").isVisible(), false, "the promo is replaced");
  assert.equal(await page.locator("#around-campus").isVisible(), true);
  assert.equal(await page.locator("#around-kicker").textContent(), "✦ CAMPUS WINS" + "New activity");
  assert.equal(await page.locator("#around-title").textContent(), "AROUND CAMPUS.");
  assert.equal(await page.locator("#around-list .win-post.is-compact").count(), 2);
  assert.equal(await page.locator("#around-list .win-digest.is-compact").count(), 1);
  assert.equal(await page.locator("#around-share").isVisible(), true, "students can share from the strip");
  assert.equal(await page.locator("#around-prev").isVisible(), false, "desktop shows all three at once");
  assert.equal(requestsTo(s, "/api/public/engagement").length, 1);
  assert.deepEqual(requestsTo(s, "/api/public/engagement")[0].body, { event: "home_preview_view" });
  await shot(page, root, "home-strip-desktop-1280");

  // New-activity dot: a dot and hidden text, never a number; cleared when the wins page is shown.
  const nav = page.locator('.nav-link[data-page="wins"]');
  assert.equal(await nav.locator(".new-dot").isVisible(), true);
  assert.equal(await nav.locator(".sr-only").textContent(), "New activity");
  assert.equal(await nav.locator(".new-dot").textContent(), "");
  assert.equal(await page.locator("#around-kicker .new-dot").isVisible(), true);

  // A reaction in the strip updates only that card and the same post in the feed (already on the page).
  const stripHeart = page.locator('#around-list .win-post[data-tier="podium"] .react-btn').first();
  const before = requestsTo(s, "/api/public/campus-wins", "GET").length;
  await stripHeart.click();
  await page.waitForFunction(() => document.querySelector('#around-list .win-post[data-tier="podium"] .react-btn').textContent.includes("2"));
  assert.equal(await stripHeart.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('#wins-feed .win-post[data-tier="podium"] .react-btn').first().textContent(), "❤️ 2", "the full feed stays in sync");
  assert.equal(await page.locator('#around-list .win-post[data-source="student"] .react-btn').first().textContent(), "❤️ 3");
  assert.equal(requestsTo(s, "/api/public/campus-wins", "GET").length, before, "no feed reload");

  await page.locator("#around-see").click();
  assert.equal(await page.locator("#page-wins").isVisible(), true);
  assert.equal(await nav.locator(".new-dot").isVisible(), false, "the dot clears when the wins page is shown");
  assert.equal((await page.evaluate(() => localStorage.getItem("arena-wins-seen"))).length > 10, true);
  const seen = requestsTo(s, "/api/me/wins-seen", "POST");
  assert.equal(seen.length, 1, "a student's seen time is kept on the server");
  assert.equal(seen[0].body.seenAt, s.latestAt);
  assert.ok(requestsTo(s, "/api/public/engagement").some((r) => r.body.event === "home_to_feed"));
  assert.ok(requestsTo(s, "/api/public/engagement").some((r) => r.body.event === "wins_view"));
  await page.locator('.nav-link[data-page="leaderboard"]').click();
  assert.equal(await nav.locator(".new-dot").isVisible(), false);
  assert.equal(await page.locator("#around-kicker .new-dot").isVisible(), false);
  for (const request of requestsTo(s, "/api/public/engagement")) assert.deepEqual(Object.keys(request.body).filter((key) => !["event", "source"].includes(key)), [], "counters carry no identifiers");

  // The share shortcut reuses the composer.
  await page.locator("#around-share").click();
  assert.equal(await page.locator("#composer-backdrop").isVisible(), true);
  assert.deepEqual(errors, []);
  await context.close();

  // Server-side cursor: already seen on another device means no dot.
  const seenServer = createServer({ summary: { enabled: true, unread: 0, latestWinAt: new Date(Date.now() - 600000).toISOString(), winsSeenAt: new Date().toISOString(), celebration: null, popups: true } });
  const other = await open(browser, seenServer, { baseUrl });
  await other.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await other.page.locator(".new-dot").evaluateAll((nodes) => nodes.every((node) => node.hidden)), true);
  await other.context.close();

  // Anonymous: localStorage only, never the server.
  const anon = createServer({ session: null });
  const visitor = await open(browser, anon, { baseUrl });
  await visitor.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await visitor.page.locator('.nav-link[data-page="wins"] .new-dot').isVisible(), true);
  assert.equal(await visitor.page.locator("#around-share").isVisible(), false, "sharing is for students");
  assert.equal(await visitor.page.locator("#notif-wrap").isVisible(), false);
  await visitor.page.locator("#around-see").click();
  assert.equal(await visitor.page.locator('.nav-link[data-page="wins"] .new-dot').isVisible(), false);
  assert.equal(requestsTo(anon, "/api/me/wins-seen").length, 0);
  assert.equal(requestsTo(anon, "/api/me/notifications/summary").length, 0);
  await visitor.page.locator('.nav-link[data-page="leaderboard"]').click();
  await visitor.page.reload();
  await ready(visitor.page);
  await visitor.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await visitor.page.locator('.nav-link[data-page="wins"] .new-dot').isVisible(), false, "remembered in this browser");
  anon.latestAt = new Date(Date.now() + 3600_000).toISOString(); // something newer is published
  await visitor.page.reload();
  await ready(visitor.page);
  await visitor.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await visitor.page.locator('.nav-link[data-page="wins"] .new-dot').isVisible(), true, "a newer win brings the dot back");
  await visitor.context.close();

  // Empty home feed: the current promo stays exactly as it is.
  const empty = createServer();
  empty.home = () => ({ items: [] });
  const quiet = await open(browser, empty, { baseUrl });
  await quiet.page.waitForTimeout(300);
  assert.equal(await quiet.page.locator(".wins-sneak").isVisible(), true);
  assert.equal(await quiet.page.locator("#around-campus").isVisible(), false);
  await quiet.context.close();
}

async function homeStripMobile(browser, baseUrl, root) {
  const s = createServer();
  const { page, context } = await open(browser, s, { baseUrl, viewport: { width: 375, height: 812 } });
  await page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  const geometry = await page.evaluate(() => {
    const list = document.getElementById("around-list");
    const box = (id) => { const rect = document.getElementById(id).getBoundingClientRect(); return { w: rect.width, h: rect.height, visible: rect.width > 0 }; };
    return { scrolls: list.scrollWidth > list.clientWidth, snap: getComputedStyle(list).scrollSnapType, prev: box("around-prev"), next: box("around-next"),
      prevDisabled: document.getElementById("around-prev").disabled, overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
  });
  assert.equal(geometry.scrolls, true, "a horizontal row on a phone");
  assert.match(geometry.snap, /x/);
  assert.equal(geometry.prev.visible && geometry.next.visible, true, "visible previous and next buttons");
  assert.ok(geometry.prev.w >= 44 && geometry.prev.h >= 44 && geometry.next.w >= 44, "44px touch targets");
  assert.equal(geometry.prevDisabled, true);
  assert.equal(geometry.overflow, true);
  await page.locator("#around-next").click();
  await page.waitForFunction(() => document.getElementById("around-list").scrollLeft > 100);
  assert.equal(await page.locator("#around-prev").isDisabled(), false);
  await shot(page, root, "home-strip-mobile-375");
  await context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
function inboxFixture() {
  const list = [
    notification(1, { kind: "achievement.earned", category: "achievement", tier: "podium", period: "Week 6", invitation: "open", link: "/?page=wins&mine=1" }),
    notification(2, { kind: "reactions.received", count: 3, link: `/?win=${ID.podium}` }),
    notification(3, { kind: "submission.rejected", category: "moderation", feedback: "unclear", note: "RAW REVIEWER TEXT", link: "https://evil.example/" }),
    notification(4, { kind: "reactions.received", available: false, link: `/?win=${ID.gone}` }),
    notification(5, { kind: "submission.approved", category: "moderation", read: true, link: `/?win=${ID.student}` }),
    notification(6, { kind: "achievement.earned", category: "achievement", tier: "champion", period: "Week 5", invitation: "accepted", read: true, link: `/?win=${ID.champion}` }),
  ];
  for (let n = 7; n <= 12; n += 1) list.push(notification(n, { count: n, read: true, link: `/?win=${ID.podium}` }));
  return list;
}

async function notificationPanel(browser, baseUrl, root) {
  const s = createServer({ notifications: inboxFixture() });
  s.summary.unread = unreadOf(s);
  s.posts[ID.podium] = post("podium");
  const { page, context, errors } = await open(browser, s, { baseUrl });
  const bell = page.locator("#notif-entry");
  await bell.waitFor({ state: "visible" });
  assert.equal(await bell.getAttribute("aria-label"), "Notifications, 3 unread");
  assert.equal(await bell.getAttribute("aria-haspopup"), "dialog");
  assert.equal(await bell.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator("#notif-badge").textContent(), "3");
  assert.equal(await page.locator("#notif-panel").isVisible(), false);
  // The bell sits before the account button in the top bar.
  assert.equal(await page.evaluate(() => document.getElementById("notif-wrap").nextElementSibling.id), "account-entry");

  await bell.click();
  await page.locator("#notif-panel").waitFor({ state: "visible" });
  assert.equal(await bell.getAttribute("aria-expanded"), "true");
  assert.equal(await page.evaluate(() => document.activeElement.id), "notif-title", "focus moves into the panel");
  assert.equal(await page.locator("#notif-panel").getAttribute("aria-modal"), "false", "non-modal");
  await page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 10);
  assert.equal(await page.locator("#notif-panel a").count(), 0, "no free-form links: navigation goes through the router");
  const titles = await page.locator("#notif-list .notif-title").allTextContents();
  assert.ok(titles.some((title) => title.includes("3 classmates cheered your win")), "grouped reaction copy");
  assert.ok(titles.some((title) => title.includes("You reached the podium in Week 6")));
  const rejected = page.locator('.notif-item[data-kind="submission.rejected"]');
  assert.match(await rejected.locator(".notif-text").textContent(), /couldn't tell which milestone/);
  assert.equal((await page.locator("#notif-list").textContent()).includes("RAW REVIEWER"), false, "reviewer text is never shown");
  assert.equal(await rejected.locator(".notif-open").count(), 0, "an unsafe destination offers no button");
  const gone = page.locator(`.notif-item[data-id="${s.notifications[3].id}"]`);
  assert.match(await gone.locator(".notif-gone").textContent(), /no longer available/);
  assert.equal(await gone.locator(".notif-open").count(), 0, "no link for an unavailable item");
  assert.equal(await page.locator('.notif-item[data-unread="true"] .sr-only').first().textContent(), "Unread. ", "unread is spoken, not only coloured");
  assert.equal(await page.locator("#notif-more").isVisible(), true);
  await shot(page, root, "notifications-desktop-1280");

  // Invitation: two choices with equal visual weight.
  const invite = page.locator('.notif-item[data-kind="achievement.earned"]').first();
  const [yes, no] = await invite.locator(".notif-choice").all();
  assert.deepEqual([await yes.textContent(), await no.textContent()], ["CELEBRATE ON CAMPUS WINS", "KEEP PRIVATE"]);
  const style = (button) => button.evaluate((node) => { const css = getComputedStyle(node); return [css.backgroundColor, css.borderTopColor, css.borderTopWidth, css.fontWeight, css.fontSize, css.minHeight, node.className]; });
  assert.deepEqual(await style(yes), await style(no));
  const sizes = [await yes.boundingBox(), await no.boundingBox()];
  assert.ok(sizes.every((box) => box.height >= 44));

  // Open a destination: through the router, marks it read, closes the panel.
  await page.locator(`.notif-item[data-id="${s.notifications[1].id}"] .notif-open`).click();
  await page.locator("#notif-panel").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => location.search), `?win=${ID.podium}`);
  await page.locator("#wins-single .win-post").waitFor();
  assert.deepEqual(requestsTo(s, "/api/me/notifications/read").at(-1).body, { ids: [s.notifications[1].id] });
  assert.equal(await bell.getAttribute("aria-label"), "Notifications, 2 unread");

  // Escape closes and returns focus to the bell.
  await bell.click();
  await page.locator("#notif-panel").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#notif-panel").isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "notif-entry");
  // Keyboard operable: Enter on the bell opens it; the close button also returns focus.
  await bell.focus();
  await page.keyboard.press("Enter");
  await page.locator("#notif-panel").waitFor({ state: "visible" });
  await page.locator("#notif-close").click();
  assert.equal(await page.evaluate(() => document.activeElement.id), "notif-entry");

  // Mark one, then all.
  await bell.click();
  await page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 10);
  await page.locator(`.notif-item[data-id="${s.notifications[2].id}"] .notif-read`).click();
  await page.waitForFunction(() => document.getElementById("notif-entry").getAttribute("aria-label") === "Notifications, 1 unread");
  assert.deepEqual(requestsTo(s, "/api/me/notifications/read").at(-1).body, { ids: [s.notifications[2].id] });
  assert.equal(await page.locator(`.notif-item[data-id="${s.notifications[2].id}"]`).getAttribute("data-unread"), "false");

  // Accept: the server posts the celebration; a toast confirms; the item settles.
  await yes.click();
  await page.waitForFunction(() => document.querySelector("#arena-toast .arena-toast-item"));
  assert.match(await page.locator("#arena-toast .arena-toast-item").first().textContent(), /Your celebration is on Campus Wins/);
  assert.equal(requestsTo(s, `/api/me/celebrations/${ID.note(1)}/accept`, "POST").length, 1);
  assert.equal(await page.locator(`.notif-item[data-id="${ID.note(1)}"] .notif-choice`).count(), 0);
  assert.equal(await page.locator("#arena-toast").getAttribute("role"), "status", "one shared status region");
  assert.equal(await bell.getAttribute("aria-label"), "Notifications", "everything is read");
  assert.equal(await page.locator("#notif-badge").isVisible(), false);
  assert.equal(await page.locator("#notif-read-all").isVisible(), false);

  // Show older.
  await page.locator("#notif-more").click();
  await page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 12);
  assert.equal(requestsTo(s, "/api/me/notifications", "GET").at(-1).query, "?limit=10&cursor=o10");
  assert.equal(await page.locator("#notif-more").isVisible(), false);

  // Outside click closes (focus is not stolen).
  await page.mouse.click(8, 700);
  assert.equal(await page.locator("#notif-panel").isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();

  // Decline, plus mark-all-read, with the badge and its 9+ cap.
  const d = createServer({ notifications: inboxFixture().map((n, index) => (index < 11 ? { ...n, read: false } : n)) });
  d.notifications[0].invitation = "open";
  d.summary.unread = unreadOf(d);
  const second = await open(browser, d, { baseUrl });
  assert.equal(await second.page.locator("#notif-badge").textContent(), "9+");
  assert.equal(await second.page.locator("#notif-entry").getAttribute("aria-label"), "Notifications, 9+ unread");
  await second.page.locator("#notif-entry").click();
  await second.page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 10);
  await second.page.locator(".notif-choice").nth(1).click();
  await second.page.waitForFunction(() => /Kept private/.test(document.getElementById("arena-toast").textContent));
  assert.equal(requestsTo(d, `/api/me/celebrations/${ID.note(1)}/decline`, "POST").length, 1);
  await second.page.locator("#notif-read-all").click();
  await second.page.waitForFunction(() => document.getElementById("notif-badge").hidden);
  assert.deepEqual(requestsTo(d, "/api/me/notifications/read").at(-1).body, { all: true });
  await second.context.close();

  // Empty, error and off states.
  const empty = createServer();
  empty.summary = { enabled: true, unread: 0, latestWinAt: null, winsSeenAt: null, celebration: null, popups: true };
  const e = await open(browser, empty, { baseUrl });
  await e.page.locator("#notif-entry").click();
  await e.page.locator(".notif-empty").waitFor();
  assert.match(await e.page.locator(".notif-empty").textContent(), /Nothing yet/);
  assert.equal(await e.page.locator(".notif-empty img").count(), 1, "the neutral trophy");
  await shot(e.page, root, "notifications-empty-desktop-1280");
  await e.context.close();
  const failing = createServer({ notifications: inboxFixture() });
  const f = await open(browser, failing, { baseUrl });
  await f.page.route("**/api/me/notifications?**", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"unavailable"}' }));
  await f.page.locator("#notif-entry").click();
  await f.page.waitForFunction(() => /couldn't be loaded/.test(document.getElementById("notif-status").textContent));
  assert.equal(await f.page.locator("#notif-list button").textContent(), "TRY AGAIN");
  await f.context.close();
  for (const off of [{ ...ALL_ON, notifications: false }, null]) {
    const gate = createServer({ notifications: inboxFixture() });
    if (off) gate.features.campusWins = off; else gate.summary.enabled = false;
    const g = await open(browser, gate, { baseUrl });
    await g.page.waitForTimeout(200);
    assert.equal(await g.page.locator("#notif-wrap").isVisible(), false);
    await g.context.close();
  }
  // Staff and signed-out visitors never see the bell.
  for (const session of [null, { authenticated: true, csrfToken: "x".repeat(43), user: { role: "moderator", mustChangePassword: false, mfaRequired: false } }]) {
    const other = createServer({ session });
    const o = await open(browser, other, { baseUrl });
    await o.page.waitForTimeout(150);
    assert.equal(await o.page.locator("#notif-wrap").isVisible(), false);
    assert.equal(requestsTo(other, "/api/me/notifications/summary").length, 0);
    await o.context.close();
  }
}

async function notificationSheetMobile(browser, baseUrl, root) {
  const s = createServer({ notifications: inboxFixture() });
  s.summary.unread = unreadOf(s);
  const { page, context } = await open(browser, s, { baseUrl, viewport: { width: 375, height: 812 } });
  await page.locator("#notif-entry").click();
  await page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 10);
  const sheet = await page.locator("#notif-panel").boundingBox();
  assert.ok(sheet.x <= 1 && sheet.y <= 1 && sheet.width >= 374 && sheet.height >= 810, "a full-height sheet at phone widths");
  const targets = await page.evaluate(() => [...document.querySelectorAll("#notif-panel button")].filter((b) => b.getClientRects().length).map((b) => [b.className, Math.round(b.getBoundingClientRect().height), Math.round(b.getBoundingClientRect().width)]));
  for (const [name, height, width] of targets) assert.ok(height >= 36 && width >= 36, `${name} is a tappable size (${width}x${height})`);
  for (const className of ["notif-close", "notif-read", "notif-choice", "notif-open"]) {
    for (const [name, height] of targets.filter(([n]) => n.split(" ").includes(className))) assert.ok(height >= 44, `${name} is at least 44px tall (${height})`);
  }
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  const clipped = await page.evaluate(() => [...document.querySelectorAll("#notif-panel *")].filter((node) => node.getBoundingClientRect().right > innerWidth + 1).map((node) => `${node.tagName.toLowerCase()}.${node.className} right=${Math.round(node.getBoundingClientRect().right)} of ${innerWidth}`).slice(0, 6));
  assert.deepEqual(clipped, [], "nothing clipped on the right");
  await shot(page, root, "notifications-mobile-375");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "notif-entry");
  await context.close();
}


// ---------------------------------------------------------------------------------------------------------------------
// Final visual refinement: honest pop-up button, inbox/pop-up coordination, empty states, home shortcut, mobile density.
async function refinement(browser, baseUrl, root) {
  const champion = { id: ID.note(11), tier: "champion", period: "Week 5" };
  const withCelebration = (celebration, over = {}) => {
    const s = createServer({ character: ownCharacter(), ...over });
    s.summary.celebration = celebration;
    return s;
  };

  // An achievement still waiting for the student's choice never implies a public post.
  const waiting = withCelebration(champion);
  waiting.recognition = { autoCelebrate: false, canRestore: 0, items: [{ tier: "champion", period: "Week 5", state: "awaiting_consent" }] };
  const w = await open(browser, waiting, { baseUrl });
  await w.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.deepEqual(await w.page.locator("#arena-celebrate button").evaluateAll((nodes) => nodes.map((node) => node.textContent)), ["×", "CHOOSE IF IT'S SHARED ↗", "CLOSE"]);
  assert.match(await w.page.locator("#arena-celebrate .arena-celebrate-note").textContent(), /Private to you until you choose/);
  assert.equal(requestsTo(waiting, "/api/me/recognition").length, 1, "one small read, once, to describe the real state");
  await w.page.locator("#arena-celebrate .button-solid").click();
  assert.equal(await w.page.evaluate(() => location.search), "?page=wins&mine=1", "it opens the place where the choice is made");
  await w.context.close();

  // A pop-up never appears over an open inbox; it waits, and appears once the inbox is closed.
  const held = createServer({ character: ownCharacter() });
  const h = await open(browser, held, { baseUrl, clock: true });
  await h.page.locator("#notif-entry").waitFor({ state: "visible" });
  await h.page.locator("#notif-entry").click();
  assert.equal(await h.page.locator("#notif-panel").isVisible(), true);
  held.summary.celebration = champion; // an achievement arrives while the inbox is open
  await h.page.clock.fastForward(125_000);
  await h.page.clock.fastForward(8_000);
  assert.equal(await h.page.locator("#arena-celebrate").isVisible(), false, "not over an open inbox");
  assert.equal(requestsTo(held, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 0, "nothing is marked as shown while it waits");
  await h.page.keyboard.press("Escape");
  await h.page.clock.fastForward(5_000);
  await h.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.equal(requestsTo(held, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 1);
  await h.context.close();

  // Opening the inbox during a celebration: it steps aside, was already acknowledged once, and the notice is in the inbox.
  const during = withCelebration(champion);
  const d = await open(browser, during, { baseUrl });
  await d.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  await d.page.locator("#notif-entry").click();
  assert.equal(await d.page.locator("#arena-celebrate").isVisible(), false, "the celebration steps aside");
  assert.equal(await d.page.locator("#notif-panel").isVisible(), true);
  assert.equal(await d.page.evaluate(() => document.activeElement.id), "notif-title", "focus goes to the inbox");
  assert.equal(requestsTo(during, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 1, "acknowledged exactly once, not lost");
  await d.page.waitForTimeout(3200);
  assert.equal(await d.page.locator("#arena-celebrate").isVisible(), false, "it does not come back over the inbox");
  await d.context.close();

  // Empty states: encouraging and actionable.
  const quiet = createServer({ feed: () => ({ items: [], next: null }) });
  const e = await open(browser, quiet, { baseUrl, path: "/?page=wins" });
  await e.page.locator("#wins-empty").waitFor();
  assert.match(await e.page.locator("#wins-empty h2").textContent(), /BE THE FIRST/);
  assert.equal(await e.page.locator("#wins-empty-share").isVisible(), true, "an eligible student can share");
  assert.equal(await e.page.locator("#wins-empty-all").count(), 0, "nothing to reset in the unfiltered view");
  await e.page.locator("#wins-empty-share").click();
  assert.equal(await e.page.locator("#composer-backdrop").isVisible(), true, "it opens the existing composer");
  await e.page.keyboard.press("Escape");
  await e.page.locator('.wins-filter[data-filter="academic"]').click();
  await e.page.waitForFunction(() => document.querySelector("#wins-empty h2")?.textContent === "NOTHING HERE YET");
  await e.page.locator("#wins-empty-all").click();
  await e.page.waitForFunction(() => document.querySelector('.wins-filter[data-filter="all"]').getAttribute("aria-pressed") === "true");
  await e.page.locator('#wins-source [data-source="celebrations"]').click();
  await e.page.waitForFunction(() => document.querySelector("#wins-empty h2")?.textContent === "NO CELEBRATIONS YET");
  await e.context.close();

  const out = createServer({ session: null, feed: () => ({ items: [], next: null }) });
  const o = await open(browser, out, { baseUrl, path: "/?page=wins" });
  await o.page.locator("#wins-empty").waitFor();
  assert.equal(await o.page.locator("#wins-empty-sign").isVisible(), true, "signed out: invited to sign in");
  assert.equal(await o.page.locator("#wins-empty-share").count(), 0);
  await o.context.close();

  const closed = createServer({ session: null, features: { studentSignIn: false, avatarPersonalization: false, welcomeDialog: false, characterStudioV2: false, campusWins: ALL_OFF }, feed: () => ({ items: [], next: null }) });
  const c = await open(browser, closed, { baseUrl, path: "/?page=wins" });
  await c.page.locator("#wins-empty").waitFor();
  assert.equal(await c.page.locator("#wins-empty button").count(), 0, "sign-in disabled: no dead-end button");
  assert.match(await c.page.locator("#wins-empty").textContent(), /Sharing opens when student accounts launch/);
  await c.context.close();

  // Home shortcut: only for genuinely unseen content, only with the preview switched on, passive once seen, no extra requests.
  const fresh = createServer({ session: null });
  const f = await open(browser, fresh, { baseUrl });
  await f.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await f.page.locator("#wins-new").isVisible(), true, "new wins: a quiet shortcut high on the home page");
  const top = await f.page.locator("#wins-new").evaluate((node) => Math.round(node.getBoundingClientRect().top));
  const around = await f.page.locator("#around-campus").evaluate((node) => Math.round(node.getBoundingClientRect().top + scrollY));
  assert.ok(top < 260 && top < around, `the shortcut sits above the fold (${top}px) and above Around Campus (${around}px)`);
  const before = fresh.requests.length;
  await f.page.locator("#wins-new").click();
  assert.equal(await f.page.evaluate(() => location.search), "?page=wins");
  await f.page.locator('.nav-link[data-page="leaderboard"]').click();
  assert.equal(await f.page.locator("#wins-new").isVisible(), false, "seen: it is gone");
  assert.equal(fresh.requests.slice(before).filter((r) => /latest|home/.test(r.path)).length <= 2, true, "it adds no polling of its own");
  await f.context.close();

  const off = createServer({ session: null, features: { studentSignIn: true, avatarPersonalization: false, welcomeDialog: false, characterStudioV2: false, campusWins: ALL_OFF } });
  const n = await open(browser, off, { baseUrl });
  await n.page.waitForTimeout(400);
  assert.equal(await n.page.locator("#wins-new").isVisible(), false, "feature disabled: hidden");
  await n.context.close();

  const caughtUp = createServer({ summary: { enabled: true, unread: 0, latestWinAt: new Date(Date.now() - 600000).toISOString(), winsSeenAt: new Date().toISOString(), celebration: null, popups: true } });
  const k = await open(browser, caughtUp, { baseUrl });
  await k.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.equal(await k.page.locator("#wins-new").isVisible(), false, "nothing unseen: hidden");
  await k.context.close();

  // Mobile density: real content in the first viewport at the two common phone widths; every control keeps a 44px target.
  for (const width of [375, 390]) {
    const m = createServer();
    const { page, context } = await open(browser, m, { baseUrl, path: "/?page=wins", viewport: { width, height: 812 } });
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post, #wins-feed .win-digest").length > 0);
    const firstTop = await page.locator("#wins-feed .win-post, #wins-feed .win-digest").first().evaluate((node) => Math.round(node.getBoundingClientRect().top));
    await shot(page, root, `wins-mobile-density-${width}`);
    assert.ok(firstTop <= 420, `first feed card starts at ${firstTop}px at ${width}px wide (was ~680)`);
    assert.equal(await page.evaluate(NO_OVERFLOW), true);
    const small = await page.evaluate(() => [...document.querySelectorAll("#page-wins .wins-filter, #page-wins #open-composer, #wins-guard-m summary")]
      .filter((node) => node.getClientRects().length).map((node) => [node.textContent.trim(), Math.round(node.getBoundingClientRect().height)]).filter(([, h]) => h < 44));
    assert.deepEqual(small, [], "touch targets");
    // Every filter capability is still reachable by keyboard and pointer.
    for (const [selector, label] of [['.wins-filter[data-filter="consistency"]', "category"], ['#wins-source [data-source="students"]', "source"], ['#wins-view [data-view="mine"]', "view"]]) {
      const control = page.locator(selector);
      await control.scrollIntoViewIfNeeded();
      assert.equal(await control.isVisible(), true, label);
    }
    // The long explanation is one tap away and keeps its privacy and moderation meaning.
    await page.locator("#wins-guard-m summary").click();
    assert.match(await page.locator("#wins-guard-more").textContent(), /reviewed by staff.*share only what each student has chosen/is);
    await shot(page, root, `wins-mobile-density-${width}`);
    await context.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
async function celebrations(browser, baseUrl, root) {
  const champion = { id: ID.note(9), tier: "champion", period: "Week 5" };
  const fresh = (celebration, over = {}) => {
    const s = createServer({ character: ownCharacter(), ...over });
    s.summary.celebration = celebration;
    return s;
  };

  // Shown once, with the student's consented look, no focus theft, no sound, dismissible.
  const once = fresh(champion);
  once.recognition = { autoCelebrate: true, canRestore: 0, items: [{ tier: "champion", period: "Week 5", state: "public", postId: ID.champion }] };
  const { page, context, errors } = await open(browser, once, { baseUrl });
  await page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.equal(await page.locator("#arena-celebrate-title").textContent(), "CHAMPION!");
  assert.match(await page.locator("#arena-celebrate-text").textContent(), /first in Week 5/);
  assert.equal(await page.locator("#arena-celebrate .arena-celebrate-v2 svg").count(), 1, "their consented look through the shared renderer");
  assert.equal(await page.locator("#arena-celebrate").getAttribute("aria-labelledby"), "arena-celebrate-title");
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true, "focus is not stolen");
  assert.equal(await page.evaluate(() => document.querySelectorAll("audio, video").length), 0, "never any sound");
  assert.equal(await page.locator("#arena-celebrate .arena-confetti i").count() > 0, true, "confetti when motion is welcome");
  await page.waitForFunction(() => /CHAMPION/i.test(document.querySelector("#arena-toast #arena-announce")?.textContent || ""));
  assert.equal(requestsTo(once, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 1, "the server hears it exactly once");
  await shot(page, root, "celebration-champion-desktop-1280");
  assert.deepEqual(await page.locator("#arena-celebrate button").evaluateAll((nodes) => nodes.map((node) => node.textContent)), ["×", "SEE MY CELEBRATION ↗", "CLOSE"]);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#arena-celebrate").isVisible(), false);
  await page.waitForTimeout(3200);
  assert.equal(requestsTo(once, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 1);
  // The server no longer lists it: a later visit shows nothing.
  await page.reload();
  await ready(page);
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#arena-celebrate").isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();

  // No consent for Campus Wins: the neutral figure, never the look.
  const noConsent = fresh(champion, { character: ownCharacter({ showOnCampusWins: false }) });
  const neutral = await open(browser, noConsent, { baseUrl });
  await neutral.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.equal(await neutral.page.locator("#arena-celebrate .arena-celebrate-v2").count(), 0);
  assert.match(await neutral.page.locator("#arena-celebrate .arena-celebrate-portrait img").getAttribute("src"), /illustrated\/neutral\/portrait\.webp$/);
  await neutral.context.close();

  // Deferred while a dialog is open, then shown (not dropped).
  const held = fresh({ ...champion, tier: "podium" });
  let release;
  held.holds["/api/me/notifications/summary"] = new Promise((resolve) => { release = resolve; });
  const d = await open(browser, held, { baseUrl });
  await d.page.locator('.nav-link[data-page="wins"]').click();
  await d.page.locator("#open-composer").click();
  assert.equal(await d.page.locator("#composer-backdrop").isVisible(), true);
  release();
  await d.page.waitForTimeout(900);
  assert.equal(await d.page.locator("#arena-celebrate").isVisible(), false, "not while a dialog is open");
  assert.equal(requestsTo(held, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 0, "nothing is marked as shown while deferred");
  await d.page.locator("#close-composer").click();
  await d.page.locator("#arena-celebrate").waitFor({ state: "visible", timeout: 6000 });
  assert.equal(await d.page.locator("#arena-celebrate").getAttribute("data-tier"), "podium");
  assert.equal(await d.page.locator("#arena-celebrate .arena-celebrate-portrait").count(), 0, "Podium is the compact card");
  assert.equal(await d.page.locator("#arena-celebrate .arena-confetti i").count(), 0, "no confetti for Podium");
  assert.equal(requestsTo(held, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 1);
  await shot(d.page, root, "celebration-podium-desktop-1280");
  await d.page.locator("#arena-celebrate .button-solid").click();
  assert.equal(await d.page.locator("#arena-celebrate").isVisible(), false);
  assert.equal(await d.page.evaluate(() => location.search), "?page=wins&mine=1");
  await d.context.close();

  // Deferred while typing and while the studio has unsaved edits.
  for (const blocker of ["typing", "studio"]) {
    const s = fresh(champion);
    let go;
    s.holds["/api/me/notifications/summary"] = new Promise((resolve) => { go = resolve; });
    const w = await open(browser, s, { baseUrl });
    if (blocker === "typing") {
      await w.page.evaluate(() => { const input = document.createElement("input"); input.id = "probe-field"; input.setAttribute("aria-label", "probe"); document.querySelector(".content").append(input); input.focus(); });
    } else {
      await w.page.evaluate(() => { document.getElementById("page-avatar").hidden = false; document.getElementById("studio-v2").hidden = false; document.getElementById("v2-dirty").hidden = false; });
    }
    go();
    await w.page.waitForTimeout(900);
    assert.equal(await w.page.locator("#arena-celebrate").isVisible(), false, blocker);
    if (blocker === "typing") await w.page.evaluate(() => document.getElementById("probe-field").blur());
    else await w.page.evaluate(() => { document.getElementById("v2-dirty").hidden = true; });
    await w.page.locator("#arena-celebrate").waitFor({ state: "visible", timeout: 6000 });
    await w.context.close();
  }

  // Switches: the student's own, and the server flag.
  for (const [label, session, flags] of [["popups off", { popups: false }, ALL_ON], ["flag off", {}, { ...ALL_ON, celebrationPopups: false }]]) {
    const s = fresh(champion);
    Object.assign(s.summary, session);
    s.features.campusWins = flags;
    const o = await open(browser, s, { baseUrl });
    await o.page.waitForTimeout(500);
    assert.equal(await o.page.locator("#arena-celebrate").count(), 0, label);
    assert.equal(requestsTo(s, `/api/me/notifications/${champion.id}/celebrated`, "POST").length, 0, label);
    await o.context.close();
  }

  // Reduced motion: no confetti and no entry animation; the card is simply there.
  const calm = fresh(champion);
  const r = await open(browser, calm, { baseUrl, reducedMotion: "reduce" });
  await r.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.equal(await r.page.locator("#arena-celebrate").getAttribute("data-motion"), "off");
  assert.equal(await r.page.locator("#arena-celebrate .arena-confetti i").count(), 0);
  assert.equal(await r.page.locator("#arena-celebrate .arena-celebrate-card").evaluate((node) => getComputedStyle(node).animationName), "none");
  await shot(r.page, root, "celebration-reduced-motion-desktop-1280");
  await r.context.close();
  // The student's own animation choice is honoured too.
  const own = fresh(champion);
  const m = await open(browser, own, { baseUrl });
  await m.page.evaluate(() => localStorage.setItem("arena-celebration-motion", "off"));
  own.summary.celebration = { ...champion, id: ID.note(8) };
  await m.page.reload();
  await ready(m.page);
  await m.page.locator("#arena-celebrate").waitFor({ state: "visible" });
  assert.equal(await m.page.locator("#arena-celebrate .arena-confetti i").count(), 0);
  await m.context.close();

  // Small personal update: a toast, found on the poll, not a card.
  const small = createServer({ notifications: [] });
  small.summary.unread = 0;
  const t = await open(browser, small, { baseUrl, clock: true });
  small.notifications = [notification(1, { kind: "submission.approved", category: "moderation", link: `/?win=${ID.student}` })];
  small.summary.unread = 1;
  await t.page.clock.fastForward(125_000);
  await t.page.locator("#arena-toast .arena-toast-item").waitFor();
  assert.match(await t.page.locator("#arena-toast .arena-toast-item").textContent(), /Your win was approved/);
  assert.equal(await t.page.locator("#arena-celebrate").count(), 0, "no card for ordinary activity");
  assert.equal(await t.page.locator("#notif-entry").getAttribute("aria-label"), "Notifications, 1 unread");
  await t.page.clock.fastForward(6000);
  assert.equal(await t.page.locator("#arena-toast .arena-toast-item").count(), 0, "auto-hides");
  await t.context.close();
}

async function polling(browser, baseUrl) {
  const s = createServer();
  const { page, context } = await open(browser, s, { baseUrl, clock: true });
  const summaries = () => requestsTo(s, "/api/me/notifications/summary").length;
  assert.equal(summaries(), 1, "once on load");
  await page.clock.fastForward(125_000);
  await page.waitForFunction(() => true);
  await page.waitForTimeout(100);
  assert.equal(summaries(), 2, "every two minutes while visible");
  const hide = (hidden) => page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await hide(true);
  await page.clock.fastForward(600_000);
  await page.waitForTimeout(100);
  assert.equal(summaries(), 2, "paused while the tab is hidden");
  await hide(false);
  await page.waitForTimeout(150);
  assert.equal(summaries(), 3, "a refocus after more than a minute checks again");
  await hide(true);
  await hide(false);
  await page.waitForTimeout(150);
  assert.equal(summaries(), 3, "a quick refocus does not");
  assert.equal(s.requests.filter((r) => /websocket|push|sound/i.test(r.path)).length, 0);
  await context.close();
  // Signed out: never polls.
  const anon = createServer({ session: null });
  const visitor = await open(browser, anon, { baseUrl, clock: true });
  await visitor.page.clock.fastForward(300_000);
  assert.equal(requestsTo(anon, "/api/me/notifications/summary").length, 0);
  await visitor.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function mineView(browser, baseUrl, root) {
  const s = createServer({
    recognition: { autoCelebrate: false, canRestore: 2, items: [
      { tier: "champion", period: "Week 5", state: "public", postId: ID.champion, earnedAt: "2026-12-05T10:00:00.000Z" },
      { tier: "podium", period: "Week 6", state: "awaiting_consent", earnedAt: "2026-12-08T10:00:00.000Z" },
      { tier: "podium", period: "Week 4", state: "private", earnedAt: "2026-11-28T10:00:00.000Z" },
      { tier: "elite", period: "Week 3", state: "earlier", earnedAt: "2026-11-21T10:00:00.000Z" },
      { tier: "podium", period: "Week 2", state: "withdrawn", earnedAt: "2026-11-14T10:00:00.000Z" },
    ] },
    submissions: [{ id: ID.student, type: "project", status: "pending", created: "5 Dec 2026" }, { id: ID.student2, type: "helped", status: "approved", created: "1 Dec 2026" }],
  });
  s.posts[ID.champion] = post("champion");
  const { page, context, errors } = await open(browser, s, { baseUrl, path: "/?page=wins&mine=1" });
  await page.locator("#wins-mine .mine-block").first().waitFor();
  assert.equal(await page.locator("#wins-mine").isVisible(), true);
  assert.equal(await page.locator("#wins-feed").isVisible(), false);
  assert.equal(await page.locator('#wins-view [data-view="mine"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.evaluate(() => location.search), "?page=wins&mine=1");
  assert.equal(await page.locator("#page-avatar").isVisible(), false, "Mine lives on Campus Wins, not in My Character");
  const explain = await page.locator("#mine-explain").textContent();
  for (const phrase of ["your approved display name", "your tier and the period", "only if you have allowed Campus Wins to show it", "neutral figure", "never shows grades, scores or attendance"]) {
    assert.ok(explain.includes(phrase), phrase);
  }
  assert.equal(await page.locator("#mine-auto").getAttribute("role"), "switch");
  assert.equal(await page.locator("#mine-auto").isChecked(), false);
  assert.deepEqual(await page.locator("#mine-celebrations .mine-state").allTextContents(),
    ["On Campus Wins", "Waiting for your choice", "Private", "Earned earlier", "Withdrawn"]);
  assert.equal(await page.locator("#mine-celebrations .mine-open").count(), 1, "only a public celebration links to its post");
  assert.deepEqual(await page.locator("#wins-mine .mine-block").locator(".mine-heading").allTextContents(),
    ["AUTOMATIC CELEBRATIONS", "MY CELEBRATIONS", "MY SUBMITTED WINS", "NOTIFICATIONS", "CELEBRATION ANIMATION"]);
  assert.match(await page.locator("#wins-mine").textContent(), /awaiting staff review/);
  assert.equal(await page.locator("#mine-restore").textContent(), "RESTORE MY EARLIER CELEBRATIONS (2)");
  assert.equal(await page.locator("#mine-restore").isDisabled(), true, "needs the switch first");
  await shot(page, root, "mine-desktop-1280");

  await page.locator("#mine-auto").check();
  await page.waitForFunction(() => /are on/.test(document.querySelector(".mine-status").textContent));
  assert.deepEqual(requestsTo(s, "/api/me/recognition", "PUT").at(-1).body, { autoCelebrate: true });
  assert.equal(await page.locator("#mine-restore").isDisabled(), false);
  await page.locator("#mine-restore").click();
  await page.waitForFunction(() => !document.getElementById("mine-restore"));
  assert.equal(requestsTo(s, "/api/me/recognition/restore", "POST").length, 1);
  // Preferences save the whole set with exactly the four keys.
  await page.locator("#mine-pref-reactions").uncheck();
  await page.waitForFunction(() => document.querySelectorAll(".mine-status")[1]?.textContent === "Saved.");
  assert.deepEqual(requestsTo(s, "/api/me/notification-settings", "PUT").at(-1).body, { achievements: true, moderation: true, reactions: false, popups: true });
  // The animation choice is local to this browser.
  await page.locator("#mine-motion").uncheck();
  assert.equal(await page.evaluate(() => localStorage.getItem("arena-celebration-motion")), "off");
  // A failed save puts the switch back and says so, gently.
  await page.route("**/api/me/recognition", (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"unavailable"}' }) : route.fallback()));
  await page.locator("#mine-auto").click(); // click, not uncheck(): the switch is meant to bounce back, which uncheck() reports as an error
  await page.waitForFunction(() => /couldn't be saved/.test(document.querySelector(".mine-status").textContent));
  assert.equal(await page.locator("#mine-auto").isChecked(), true);
  // View a public celebration; the toggle returns to the feed.
  await page.locator("#mine-celebrations .mine-open").click();
  await page.locator("#wins-single .win-post").waitFor();
  assert.equal(await page.evaluate(() => location.search), `?win=${ID.champion}`);
  await page.locator('#wins-view [data-view="mine"]').click();
  await page.locator("#wins-mine .mine-block").first().waitFor();
  await page.locator('#wins-view [data-view="feed"]').click();
  await page.waitForFunction(() => !document.getElementById("wins-feed").hidden);
  assert.equal(await page.evaluate(() => location.search), "?page=wins");
  assert.deepEqual(errors, []);
  await context.close();

  // Reduced motion: the animation switch is off and explains why.
  const quiet = createServer();
  const reduced = await open(browser, quiet, { baseUrl, path: "/?page=wins&mine=1", reducedMotion: "reduce" });
  await reduced.page.locator("#mine-motion").waitFor();
  assert.equal(await reduced.page.locator("#mine-motion").isDisabled(), true);
  assert.match(await reduced.page.locator(".mine-switch small").last().textContent(), /reduced motion/);
  await reduced.context.close();
  // Signed out: a calm invitation to sign in, and no private requests.
  const anon = createServer({ session: null });
  const visitor = await open(browser, anon, { baseUrl, path: "/?mine=1" });
  assert.match(await visitor.page.locator("#wins-mine").textContent(), /Sign in with your Arena student account/);
  assert.equal(requestsTo(anon, "/api/me/recognition").length, 0);
  await visitor.context.close();
  // With every switch off a student gets no Mine toggle at all.
  const off = createServer({ features: { studentSignIn: true, avatarPersonalization: true, welcomeDialog: false, characterStudioV2: true, campusWins: ALL_OFF } });
  const plain = await open(browser, off, { baseUrl });
  await plain.page.locator('.nav-link[data-page="wins"]').click();
  assert.equal(await plain.page.locator("#wins-view").isVisible(), false);
  await plain.context.close();
}

async function mobileLayouts(browser, baseUrl, root) {
  const s = createServer({ recognition: { autoCelebrate: true, canRestore: 1, items: [
    { tier: "champion", period: "Week 5", state: "public", postId: ID.champion }, { tier: "podium", period: "Week 6", state: "earlier" } ] } });
  s.summary.celebration = { id: ID.note(9), tier: "champion", period: "Week 5" };
  s.character = ownCharacter();
  const { page, context, errors } = await open(browser, s, { baseUrl, viewport: { width: 375, height: 812 } });
  const clipped = () => page.evaluate(() => [...document.querySelectorAll("main *, #arena-celebrate *")].filter((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && getComputedStyle(node).position !== "fixed" && !node.closest("#around-list, .wins-filter-scroll") && (rect.right > innerWidth + 1 || rect.left < -1);
  }).map((node) => node.className || node.tagName).slice(0, 5));
  await page.locator("#arena-celebrate").waitFor({ state: "visible" });
  await page.waitForTimeout(1200); // the entry animation has settled
  const card = await page.locator("#arena-celebrate .arena-celebrate-card").boundingBox();
  assert.ok(card.x >= 0 && card.x + card.width <= 376, "the celebration spans the bottom without clipping");
  assert.ok(card.y + card.height <= 813);
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  await shot(page, root, "celebration-champion-mobile-375");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  assert.deepEqual(await clipped(), [], "home");
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  await shot(page, root, "home-mobile-375");
  await page.locator('.nav-link[data-page="wins"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed article").length === 3);
  assert.deepEqual(await clipped(), [], "feed");
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  assert.equal(await page.locator("#wins-more").isVisible(), true);
  const more = await page.locator("#wins-more").boundingBox();
  assert.ok(more.height >= 44, "Load more is a 44px target");
  await shot(page, root, "feed-mobile-375");
  await page.locator('#wins-source [data-source="celebrations"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 2);
  assert.deepEqual(await clipped(), [], "celebrations");
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  await shot(page, root, "celebrations-mobile-375");
  await page.locator('#wins-view [data-view="mine"]').click();
  await page.locator("#wins-mine .mine-block").first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll("#wins-mine .mine-block").length >= 4);
  assert.deepEqual(await clipped(), [], "mine");
  assert.equal(await page.evaluate(NO_OVERFLOW), true);
  for (const target of await page.locator("#wins-mine button, #wins-mine input").all()) {
    if (!(await target.isVisible())) continue;
    // A switch is tapped through its whole 44px label row.
    const box = await (await target.evaluateHandle((node) => node.closest("label") || node)).asElement().boundingBox();
    assert.ok(box.height >= 44, "controls are 44px tap targets");
  }
  await shot(page, root, "mine-mobile-375");
  assert.deepEqual(errors, []);
  await context.close();
  // 820 tablet checks.
  const tablet = await open(browser, createServer({ notifications: inboxFixture() }), { baseUrl, viewport: { width: 820, height: 1000 }, path: "/?page=wins" });
  await tablet.page.waitForFunction(() => document.querySelectorAll("#wins-feed article").length === 3);
  assert.equal(await tablet.page.evaluate(NO_OVERFLOW), true);
  await shot(tablet.page, root, "feed-tablet-820");
  await tablet.page.locator("#notif-entry").click();
  await tablet.page.locator("#notif-panel").waitFor({ state: "visible" });
  await shot(tablet.page, root, "notifications-tablet-820");
  await tablet.page.keyboard.press("Escape");
  await tablet.page.locator('.nav-link[data-page="leaderboard"]').click();
  await tablet.page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
  await shot(tablet.page, root, "home-tablet-820");
  assert.equal(await tablet.page.evaluate(NO_OVERFLOW), true);
  await tablet.context.close();
}

// ---------------------------------------------------------------------------------------------------------------------
async function staffDesk(browser, baseUrl, root) {
  const admin = { authenticated: true, csrfToken: "x".repeat(43), user: { role: "admin", mustChangePassword: false, mfaRequired: false } };
  const campusPosts = (status) => ({ posts: [
    { ...post("podium"), id: ID.podium, source: "system" },
    { ...post("student"), id: ID.student, source: "student" },
  ].map((p) => ({ ...p, status })) });
  const calls = [];
  const s = createServer({ session: admin });
  s.staff.handler = (route, path, method, body, url) => {
    calls.push([method, path, body ?? null]);
    const respond = (payload, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
    if (path === "/api/staff/recognition/health") return respond({ flags: { recognitionIntake: true, autoCelebrations: true, notifications: true }, cutoff: "2026-12-01T00:00:00Z", lastSuccessAt: "2026-12-08T09:00:00Z",
      stale: true, pending: 2, retrying: 1, stalled: 1, reconcileSuggested: 0, failures: [{ ref: "ref-7", period: "Week 5", step: "post", sqlstate: "23505", attempts: 8, state: "stalled" }] });
    if (path === "/api/staff/recognition/retry") return respond({ ok: true });
    if (path === "/api/staff/recognition/sync") return respond({ result: { busy: false, examined: 5, recorded: 4, failed: 1, stalled: 0 } });
    if (path === "/api/staff/recognition/preview") return respond({ period: "2026-27:week-05", label: "Week 5", entitled: { champion: 1, podium: 4, elite: 0 }, historical: false, wouldPublish: 5 });
    if (path === "/api/staff/recognition/reconcile") return respond({ ok: true });
    if (path === "/api/staff/engagement") return respond({ weeks: [{ week: "2026-W49", visitors: { weekly: 40 }, reactions: { currentReactors: "<5", postsWithReaction: 12, medianFirstReactionHours: 1.5 }, authors: { distinct: 6, repeatWithin4Weeks: "<5", studentPosts: 9 }, celebrations: { published: 5 }, moderation: { medianTurnaroundHours: null } }] });
    if (path === "/api/staff/campus-wins/pending") return respond({ posts: [] });
    if (path === "/api/staff/campus-wins/history") return respond(campusPosts(url.searchParams.get("status")));
    if (path === "/api/staff/leaderboards/history") return respond({ publications: [] });
    if (path === "/api/staff/rewards") return respond({ periods: [] });
    return respond({ error: "not_found" }, 404);
  };
  const { page, context, errors } = await open(browser, s, { baseUrl });
  await page.locator("#staff-nav").waitFor({ state: "visible" });
  await page.locator("#staff-nav").click();
  await page.locator("#staff-recognition").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.getElementById("rec-health").dataset.state === "stale");
  const health = await page.locator("#rec-health").textContent();
  assert.match(health, /Warning: the sync looks stale/);
  assert.match(health, /pending 2 · retrying 1 · stalled 1/);
  assert.match(health, /cutoff/);
  assert.equal(await page.locator("#rec-failures li").count(), 1);
  assert.match(await page.locator("#rec-failures li").textContent(), /ref-7.*Week 5.*8 attempt/);
  await page.locator("#rec-failures button").click();
  await page.waitForFunction(() => /Retry queued/.test(document.getElementById("staff-status").textContent));
  assert.deepEqual(calls.filter(([, path]) => path.endsWith("/retry")).at(-1), ["POST", "/api/staff/recognition/retry", { ref: "ref-7" }]);
  await page.locator("#rec-sync").click();
  await page.waitForFunction(() => /Sync finished: 5 examined, 4 recorded, 1 failed/.test(document.getElementById("staff-status").textContent));
  await page.locator("#rec-preview-period").fill("2026-27:week-05");
  await page.locator("#rec-preview-form button").click();
  await page.waitForFunction(() => /Champion 1 · Podium 4 · Top ten 0/.test(document.getElementById("rec-preview-result").textContent));
  assert.match(await page.locator("#rec-preview-result").textContent(), /Would publish 5 celebration/);
  // Reconcile needs the key typed again.
  await page.locator("#rec-reconcile-period").fill("2026-27:week-05");
  await page.locator("#rec-reconcile-confirm").fill("2026-27:week-06");
  await page.locator("#rec-reconcile-form button").click();
  await page.waitForFunction(() => /Type the same period key/.test(document.getElementById("staff-status").textContent));
  assert.equal(calls.filter(([, path]) => path.endsWith("/reconcile")).length, 0, "a mismatch changes nothing");
  await page.locator("#rec-reconcile-confirm").fill("2026-27:week-05");
  await page.locator("#rec-reconcile-form button").click();
  await page.waitForFunction(() => /Reconcile requested/.test(document.getElementById("staff-status").textContent));
  assert.deepEqual(calls.filter(([, path]) => path.endsWith("/reconcile")).at(-1), ["POST", "/api/staff/recognition/reconcile", { periodKey: "2026-27:week-05" }]);
  const row = await page.locator("#rec-engagement tbody tr").first().locator("th, td").allTextContents();
  assert.deepEqual(row, ["2026-W49", "40", "<5", "6", "<5", "9", "5", "12", "1.5", "–"], "cells under five arrive as <5 and are shown as given");
  await shot(page, root, "staff-recognition-desktop-1280");

  // Moderation: source chip; celebrations can only be hidden or removed.
  await page.locator('[data-queue="approved"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#moderation-list li").length === 2);
  const approved = await page.locator("#moderation-list li").evaluateAll((items) => items.map((li) => ({ chip: li.querySelector(".source-chip").textContent, text: li.textContent, buttons: [...li.querySelectorAll("button")].map((b) => b.textContent) })));
  assert.equal(approved[0].chip, "Celebration");
  assert.match(approved[0].text, /Podium finish · Week 5/);
  assert.deepEqual(approved[0].buttons, ["HIDE", "REMOVE"]);
  assert.equal(approved[1].chip, "Student");
  await page.locator('[data-queue="hidden"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#moderation-list li").length === 2);
  const hidden = await page.locator("#moderation-list li").evaluateAll((items) => items.map((li) => [...li.querySelectorAll("button")].map((b) => b.textContent)));
  assert.deepEqual(hidden[0], ["REMOVE"], "a moderator can never restore (approve) a celebration");
  assert.deepEqual(hidden[1], ["RESTORE", "REMOVE"]);
  assert.deepEqual(errors, []);
  await context.close();

  // A moderator sees the queue but not the recognition panel.
  const moderator = createServer({ session: { ...admin, user: { ...admin.user, role: "moderator" } } });
  moderator.staff.handler = s.staff.handler;
  const m = await open(browser, moderator, { baseUrl });
  await m.page.locator("#staff-nav").click();
  assert.equal(await m.page.locator("#staff-recognition").isVisible(), false);
  await m.context.close();
}

export async function runCampusWinsV2MockedTests(browser, baseUrl, root) {
  await flagsOff(browser, baseUrl);
  await feedAndFilters(browser, baseUrl, root);
  await feedStates(browser, baseUrl);
  await singlePost(browser, baseUrl, root);
  await homeStrip(browser, baseUrl, root);
  await homeStripMobile(browser, baseUrl, root);
  await notificationPanel(browser, baseUrl, root);
  await notificationSheetMobile(browser, baseUrl, root);
  await celebrations(browser, baseUrl, root);
  await refinement(browser, baseUrl, root);
  await polling(browser, baseUrl);
  await mineView(browser, baseUrl, root);
  await mobileLayouts(browser, baseUrl, root);
  await staffDesk(browser, baseUrl, root);
  await runCampusWinsAccessibilityTests(browser, baseUrl);
}

// ---------------------------------------------------------------------------------------------------------------------
// Fictional demo build: everything visible offline, nothing leaves the browser except the demo fixtures.
export async function runCampusWinsV2DemoTests(browser, baseUrl, root) {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
    const mobile = viewport.width < 500;
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    const requested = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requested.push(new URL(request.url()).pathname));
    await page.goto(baseUrl);
    await ready(page);
    await page.waitForFunction(() => document.querySelectorAll("#around-list .around-item").length === 3);
    assert.equal(await page.locator("#around-title").textContent(), "AROUND CAMPUS.");
    assert.equal(await page.locator("#around-list .win-post[data-tier=champion]").count(), 1);
    assert.equal(await page.locator("#around-list .win-digest").count(), 1);
    assert.equal(await page.locator("#around-list .win-post[data-source=student]").count(), 1);
    assert.equal(await page.locator(".demo-stamp").isVisible(), true, "labelled as a fictional demo");
    assert.equal(await page.evaluate(NO_OVERFLOW), true, "home");
    await page.locator("#notif-entry").waitFor({ state: "visible" });
    assert.equal(await page.locator("#notif-entry").getAttribute("aria-label"), "Notifications, 5 unread", "Release 2 adds two staff-recognition invitations to the three Phase 1 samples");
    await shot(page, root, `demo-home-${viewport.width}`);

    await page.locator('.nav-link[data-page="wins"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 12);
    assert.equal(await page.locator("#wins-feed .win-digest").count(), 1, "the busy week is one digest");
    assert.equal(await page.locator("#wins-feed .win-post").count(), 12, "the four Phase 1 student posts, the six Release 2 student wins and two staff recognitions");
    await shot(page, root, `demo-wins-${viewport.width}`);
    await page.locator("#wins-feed .digest-open").click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 3);
    assert.equal(await page.locator('#wins-feed .win-post[data-tier="champion"]').count(), 1);
    assert.equal(await page.locator('#wins-feed .win-post[data-tier="podium"]').count(), 2);
    assert.equal(await page.locator("#wins-more").isVisible(), true);
    await page.locator("#wins-more").click();
    await page.waitForFunction(() => document.querySelectorAll("#wins-feed .win-post").length === 5);
    assert.equal(await page.locator("#wins-more").isVisible(), false);
    assert.equal(await page.evaluate(NO_OVERFLOW), true, "celebrations");
    await shot(page, root, `demo-celebrations-${viewport.width}`);

    // Reactions work offline and persist for the session.
    const heart = page.locator('#wins-feed .win-post[data-tier="champion"] .react-btn').first();
    const count = await heart.textContent();
    await heart.click();
    await page.waitForFunction((old) => document.querySelector('#wins-feed .win-post[data-tier="champion"] .react-btn').textContent !== old, count);

    // Inbox: samples, an invitation, a quiet unavailable item.
    await page.locator("#notif-entry").click();
    await page.waitForFunction(() => document.querySelectorAll("#notif-list .notif-item").length === 8);
    assert.match(await page.locator("#notif-demo").textContent(), /Fictional demo/);
    assert.equal(await page.locator(".notif-choice").count(), 2, "an opt-in invitation");
    assert.equal(await page.locator(".notif-gone").count(), 1);
    await shot(page, root, `demo-notifications-${viewport.width}`);
    await page.locator(".notif-choice").first().click();
    await page.waitForFunction(() => /Your celebration is on Campus Wins/.test(document.getElementById("arena-toast").textContent));
    await page.keyboard.press("Escape");

    // Mine.
    await page.locator('#wins-view [data-view="mine"]').click();
    await page.locator("#mine-celebrations").waitFor();
    assert.equal(await page.locator("#mine-celebrations .mine-row").count(), 6);
    assert.match(await page.locator("#wins-mine .demo-note").first().textContent(), /Fictional demo data/);
    assert.equal(await page.locator("#mine-auto").isChecked(), true, "the invitation just accepted turned it on");
    assert.equal(await page.evaluate(NO_OVERFLOW), true, "mine");
    await shot(page, root, `demo-mine-${viewport.width}`);
    await page.locator("#wins-mine .mine-demo button").first().click();
    await page.locator("#arena-celebrate").waitFor({ state: "visible" });
    assert.equal(await page.locator("#arena-celebrate-title").textContent(), "CHAMPION!");
    await shot(page, root, `demo-celebration-${viewport.width}`);
    await page.keyboard.press("Escape");

    assert.deepEqual(requested.filter((path) => path.startsWith("/api/")), [], "no network calls in the fictional demo");
    assert.deepEqual(errors, []);
    if (!mobile) {
      // A direct link to a celebration opens the single-post view.
      await page.goto(baseUrl + "/?win=c0000000-0000-4000-8000-000000000001");
      await ready(page);
      await page.locator("#wins-single .win-post.is-target").waitFor();
    }
    await context.close();
  }
}
