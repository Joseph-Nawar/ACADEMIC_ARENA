import assert from "node:assert/strict";
import test from "node:test";
import "../../assets/campus-wins-core.js";

const core = globalThis.AcademicArenaCampusWinsCore;
const WIN = "9f8c1c3a-5a0e-4c53-9d3b-2f6f2b0a7e11";
const NOTE = "d0000000-0000-4000-8000-000000000001";

test("router_reads_only_allowlisted_values_and_everything_else_is_home", () => {
  assert.deepEqual(core.parseRoute(""), { page: "home" });
  assert.deepEqual(core.parseRoute("?page=wins"), { page: "wins", view: "feed", source: "all" });
  assert.deepEqual(core.parseRoute("?page=wins&mine=1"), { page: "wins", view: "mine", source: "all" });
  assert.deepEqual(core.parseRoute("?mine=1"), { page: "wins", view: "mine", source: "all" });
  assert.deepEqual(core.parseRoute(`?win=${WIN}`), { page: "wins", view: "post", win: WIN, source: "all" });
  assert.deepEqual(core.parseRoute("?page=wins&source=celebrations&period=Week%205"),
    { page: "wins", view: "feed", source: "celebrations", period: "Week 5" });
  assert.deepEqual(core.parseRoute("?page=wins&source=students"), { page: "wins", view: "feed", source: "students" });
  // Unknown pages, malformed ids and unknown sources never reach the app.
  for (const search of ["?page=staff", "?page=avatar", "?page=../../x", "?win=not-a-uuid", `?win=${WIN.toUpperCase()}`, "?win=", "?source=bogus",
    "?foo=bar", "?page=leaderboard", "?mine=0", "#wins", "?page=wins%00"]) {
    const route = core.parseRoute(search);
    if (search === "?page=wins%00") assert.equal(route.page, "home");
    else assert.deepEqual(route, { page: "home" }, search);
  }
  // An unknown source with the wins page named falls back to the plain feed.
  assert.deepEqual(core.parseRoute("?page=wins&source=bogus"), { page: "wins", view: "feed", source: "all" });
  // A period is only honoured for Celebrations and only in its validated shape.
  assert.equal(core.parseRoute("?page=wins&period=Week%205").period, undefined);
  assert.equal(core.parseRoute("?page=wins&source=celebrations&period=%3Cscript%3E").period, undefined);
  assert.equal(core.parseRoute(`?page=wins&source=celebrations&period=${"a".repeat(49)}`).period, undefined);
  assert.equal(core.parseRoute("?page=wins&source=celebrations&period=-bad").period, undefined);
});

test("router_round_trips_through_build_search", () => {
  for (const route of [
    { page: "wins", view: "feed", source: "all" },
    { page: "wins", view: "feed", source: "celebrations", period: "Week 5" },
    { page: "wins", view: "feed", source: "students" },
    { page: "wins", view: "mine", source: "all" },
    { page: "wins", view: "post", win: WIN, source: "all" },
  ]) assert.deepEqual(core.parseRoute(core.buildSearch(route)), route);
  assert.equal(core.buildSearch({ page: "home" }), "");
  assert.equal(core.buildSearch(null), "");
  assert.equal(core.buildSearch({ page: "wins", view: "post", win: "x" }), "?page=wins", "an invalid id is never written to the address bar");
  assert.equal(core.buildSearch({ page: "wins", view: "feed", source: "students", period: "Week 5" }), "?page=wins&source=students");
});

test("notification_links_are_validated_and_become_routes_never_urls", () => {
  assert.deepEqual(core.safeLink(`/?win=${WIN}`), { page: "wins", view: "post", win: WIN, source: "all" });
  assert.deepEqual(core.safeLink("/?page=wins&mine=1"), { page: "wins", view: "mine", source: "all" });
  for (const link of [undefined, null, 5, "", "/", "https://evil.example/?win=" + WIN, "//evil.example", "javascript:alert(1)",
    `/?win=${WIN}&x=1`, `/?win=${WIN}#x`, "/?page=wins", "/?page=wins&mine=1&x=1", "/?page=staff", "/other?win=" + WIN, `/?win=${WIN.toUpperCase()}`,
    "/?page=wins&source=celebrations", `x/?win=${WIN}`, "/?" + "a".repeat(100)]) {
    assert.equal(core.safeLink(link), null, String(link));
  }
});

test("cursors_are_opaque_but_bounded_and_pages_merge_without_duplicates", () => {
  assert.equal(core.validCursor("abc.DEF-123_=~"), true);
  for (const bad of ["", " a", "a b", "a\nb", "x".repeat(513), null, 5, "é"]) assert.equal(core.validCursor(bad), false, String(bad));
  assert.equal(core.feedQuery({}), "");
  assert.equal(core.feedQuery({ category: "all", source: "all" }), "");
  assert.equal(core.feedQuery({ category: "academic", source: "celebrations", period: "Week 5", cursor: "c1" }), "category=academic&source=celebrations&period=Week+5&cursor=c1");
  assert.equal(core.feedQuery({ category: "../x", source: "x", period: "<b>", cursor: "bad cursor" }), "", "invalid values are never sent");
  const a = { kind: "post", post: { id: "a" } };
  const b = { kind: "post", post: { id: "b" } };
  const digest = { kind: "digest", period: "Week 5" };
  const merged = core.appendItems([a, digest], [digest, b, a, { kind: "post", post: { id: "c" } }]);
  assert.deepEqual(merged.map(core.itemKey), ["post:a", "digest:Week 5", "post:b", "post:c"]);
  assert.equal(core.appendItems([], [{ kind: "post" }]).length, 0, "an item without an identity is dropped");
});

test("celebration_cards_name_the_tier_period_and_the_post_in_reaction_labels", () => {
  assert.equal(core.attribution("podium", "Week 5"), "PODIUM FINISH · WEEK 5");
  assert.equal(core.attribution("champion", "Week 5"), "CHAMPION · WEEK 5");
  assert.equal(core.attribution("elite", ""), "TOP TEN");
  assert.equal(core.tierOf({ type: "rank_podium" }), "podium");
  assert.equal(core.tierOf({ type: "top3" }), null);
  assert.equal(core.reactionLabel({ author: "Sara", type: "rank_podium" }, 0, 3), "Cheer for Sara's podium finish with Heart, 3 so far");
  assert.equal(core.reactionLabel({ author: "Sara", type: "project" }, 2, -1), "Cheer for Sara's finished project with Fire, 0 so far");
  assert.deepEqual(core.digestCopy({ period: "Week 5", count: 5, champions: 1 }),
    { headline: "5 students celebrated in Week 5", detail: "1 Champion among them.", action: "SEE ALL 5 CELEBRATIONS ↗" });
  assert.equal(core.digestCopy({ period: "Week 5", count: 3, champions: 0 }).detail, "Every celebration has its own card.");
});

test("notification_copy_is_fixed_grouped_and_never_raw_server_text", () => {
  const reactions = (count) => core.describeNotification({ kind: "reactions.received", count });
  assert.equal(reactions(1).title, "A classmate cheered your win");
  assert.equal(reactions(3).title, "3 classmates cheered your win");
  assert.equal(reactions(0).title, "A classmate cheered your win");
  assert.equal(core.describeNotification({ kind: "achievement.earned", tier: "podium", period: "Week 5" }).title, "You reached the podium in Week 5");
  assert.equal(core.describeNotification({ kind: "achievement.earned", tier: "champion", period: "Week 5" }).title, "You were Champion in Week 5");
  assert.equal(core.describeNotification({ kind: "achievement.earned", tier: "elite" }).title, "You made the top ten");
  const open = core.describeNotification({ kind: "achievement.earned", tier: "podium", period: "Week 5", invitation: "open" });
  assert.equal(open.invitation, "open");
  assert.match(open.body, /approved name, the tier and the week/);
  assert.equal(core.describeNotification({ kind: "achievement.earned", tier: "podium", invitation: "accepted" }).invitation, "accepted");
  assert.equal(core.describeNotification({ kind: "submission.approved" }).title, "Your win is on Campus Wins");
  // Rejections use one fixed sentence per code; an unknown code and a smuggled reviewer note both fall back to the neutral one.
  const sentences = new Set();
  for (const feedback of core.FEEDBACK) {
    const copy = core.describeNotification({ kind: "submission.rejected", feedback, note: "SECRET REVIEWER TEXT", body: "RAW" });
    assert.doesNotMatch(JSON.stringify(copy), /SECRET|RAW/);
    sentences.add(copy.body);
  }
  assert.equal(sentences.size, 8, "Release 2 adds four feedback codes, each with its own sentence");
  assert.equal(core.describeNotification({ kind: "submission.rejected", feedback: "<img src=x>" }).body, core.rejectionCopy("other"));
  assert.equal(core.describeNotification({ kind: "something.new", title: "RAW" }).title, "Campus Wins update");
  assert.equal(core.describeNotification(null).title, "Campus Wins update");
});

test("bell_label_and_badge_never_show_more_than_nine_plus", () => {
  assert.equal(core.badgeText(0), "");
  assert.equal(core.badgeText(-3), "");
  assert.equal(core.badgeText(1), "1");
  assert.equal(core.badgeText(9), "9");
  assert.equal(core.badgeText(10), "9+");
  assert.equal(core.badgeText(1234), "9+");
  assert.equal(core.badgeText("5"), "");
  assert.equal(core.bellLabel(0), "Notifications");
  assert.equal(core.bellLabel(2), "Notifications, 2 unread");
  assert.equal(core.bellLabel(40), "Notifications, 9+ unread");
});

test("relative_time_is_calm_and_tolerates_bad_input", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(core.relativeTime("2026-12-09T11:59:40Z", now), "just now");
  assert.equal(core.relativeTime("2026-12-09T11:30:00Z", now), "30 min ago");
  assert.equal(core.relativeTime("2026-12-09T09:00:00Z", now), "3 h ago");
  assert.equal(core.relativeTime("2026-12-07T12:00:00Z", now), "2 d ago");
  assert.equal(core.relativeTime("2026-12-09T13:00:00Z", now), "just now", "a clock-skewed future time is not negative");
  assert.equal(core.relativeTime("nonsense", now), "");
});

test("new_activity_dot_is_a_comparison_never_a_count", () => {
  assert.equal(core.hasNewActivity("2026-12-09T10:00:00Z", "2026-12-09T09:00:00Z"), true);
  assert.equal(core.hasNewActivity("2026-12-09T10:00:00Z", "2026-12-09T10:00:00Z"), false);
  assert.equal(core.hasNewActivity("2026-12-09T10:00:00Z", "2026-12-09T11:00:00Z"), false);
  assert.equal(core.hasNewActivity("2026-12-09T10:00:00Z", null), true, "never looked: there is something to see");
  assert.equal(core.hasNewActivity(null, null), false, "an empty feed is never new");
  assert.equal(core.hasNewActivity("garbage", "2026-12-09T10:00:00Z"), false);
  assert.equal(typeof core.hasNewActivity("2026-12-09T10:00:00Z", null), "boolean");
});

test("polling_runs_on_load_on_refocus_after_a_minute_and_every_two_minutes_only_while_visible_and_signed_in", () => {
  const base = { visible: true, signedIn: true, enabled: true, lastAt: 1_000_000, now: 1_000_000 + 30_000 };
  assert.equal(core.POLL_INTERVAL_MS, 120_000);
  assert.equal(core.shouldPoll({ ...base, reason: "load" }), true);
  assert.equal(core.shouldPoll({ ...base, reason: "load", visible: false }), true, "the first load always checks once");
  assert.equal(core.shouldPoll({ ...base, reason: "refocus" }), false, "refocus within a minute does not poll");
  assert.equal(core.shouldPoll({ ...base, reason: "refocus", now: 1_000_000 + 61_000 }), true);
  assert.equal(core.shouldPoll({ ...base, reason: "refocus", now: 1_000_000 + 61_000, visible: false }), false);
  assert.equal(core.shouldPoll({ ...base, reason: "tick" }), true);
  assert.equal(core.shouldPoll({ ...base, reason: "tick", visible: false }), false, "paused while hidden");
  for (const reason of ["load", "refocus", "tick"]) {
    assert.equal(core.shouldPoll({ ...base, reason, signedIn: false, now: 9_999_999 }), false, `${reason}: signed out`);
    assert.equal(core.shouldPoll({ ...base, reason, enabled: false, now: 9_999_999 }), false, `${reason}: feature off`);
  }
  assert.equal(core.shouldPoll({ ...base, reason: "push" }), false);
});

const facts = (over = {}) => ({
  celebration: { id: NOTE, tier: "champion", period: "Week 5" }, enabled: true, popups: true, shownIds: new Set(),
  celebrationShownThisSession: false, studioDirty: false, dialogOpen: false, focusInField: false, visible: true, ...over,
});

test("celebration_is_shown_once_per_achievement_and_only_when_nothing_else_needs_attention", () => {
  assert.deepEqual(core.celebrationDecision(facts()), { action: "show", reason: "ready", major: true });
  assert.equal(core.celebrationDecision(facts({ celebration: { id: NOTE, tier: "podium", period: "Week 5" } })).major, false);
  // Already shown on this page: never again, even if the server still lists it.
  assert.equal(core.celebrationDecision(facts({ shownIds: new Set([NOTE]) })).action, "skip");
  assert.equal(core.celebrationDecision(facts({ shownIds: new Set([NOTE]) })).reason, "already-shown");
  // One celebration per page session; the next one waits for the next visit (it is not dropped on the server).
  assert.deepEqual(core.celebrationDecision(facts({ celebrationShownThisSession: true })), { action: "skip", reason: "session-limit" });
  // Switches.
  assert.equal(core.celebrationDecision(facts({ popups: false })).reason, "popups-off");
  assert.equal(core.celebrationDecision(facts({ enabled: false })).reason, "disabled");
  // Nothing pending or malformed.
  for (const celebration of [null, undefined, {}, { id: "x", tier: "champion" }, { id: NOTE, tier: "legend" }, "str"]) {
    assert.equal(core.celebrationDecision(facts({ celebration })).action, "skip");
  }
});

test("celebration_is_deferred_not_dropped_while_the_studio_is_dirty_a_dialog_is_open_or_someone_is_typing", () => {
  assert.deepEqual(core.celebrationDecision(facts({ studioDirty: true })), { action: "defer", reason: "studio-dirty" });
  assert.deepEqual(core.celebrationDecision(facts({ dialogOpen: true })), { action: "defer", reason: "dialog-open" });
  assert.deepEqual(core.celebrationDecision(facts({ focusInField: true })), { action: "defer", reason: "typing" });
  assert.deepEqual(core.celebrationDecision(facts({ visible: false })), { action: "defer", reason: "hidden" });
  // Deferral is stateless: the same facts without the blocker show it.
  const blocked = facts({ dialogOpen: true });
  assert.equal(core.celebrationDecision(blocked).action, "defer");
  assert.equal(core.celebrationDecision({ ...blocked, dialogOpen: false }).action, "show");
  // Once-only and the session cap still win over a blocker (nothing to defer).
  assert.equal(core.celebrationDecision(facts({ dialogOpen: true, shownIds: new Set([NOTE]) })).action, "skip");
});

test("celebration_copy_is_fixed_and_period_is_validated", () => {
  assert.equal(core.celebrationCopy({ tier: "champion", period: "Week 5" }).title, "CHAMPION!");
  assert.match(core.celebrationCopy({ tier: "champion", period: "Week 5" }).text, /in Week 5/);
  assert.equal(core.celebrationCopy({ tier: "champion", period: "Week 5" }).major, true);
  assert.equal(core.celebrationCopy({ tier: "podium", period: "Week 5" }).major, false);
  assert.doesNotMatch(core.celebrationCopy({ tier: "podium", period: "<img onerror=x>" }).text, /<|onerror/);
});

test("notification_settings_require_exactly_the_four_booleans", () => {
  assert.deepEqual(core.cleanSettings({ achievements: true, moderation: false, reactions: true, popups: false, extra: 1 }),
    { achievements: true, moderation: false, reactions: true, popups: false });
  assert.equal(core.cleanSettings({ achievements: true, moderation: false, reactions: true }), null);
  assert.equal(core.cleanSettings({ achievements: "yes", moderation: false, reactions: true, popups: false }), null);
  assert.equal(core.cleanSettings(null), null);
});

test("recognition_states_have_plain_labels_and_unknown_states_read_as_private", () => {
  for (const [state, label] of [["public", "On Campus Wins"], ["private", "Private"], ["withdrawn", "Withdrawn"], ["awaiting_consent", "Waiting for your choice"], ["earlier", "Earned earlier"]]) {
    assert.equal(core.recognitionState(state).label, label);
  }
  assert.equal(core.recognitionState("nonsense").label, "Private");
});

test("a_pop_up_waits_while_the_inbox_is_open", () => {
  const facts = { celebration: { id: NOTE, tier: "champion", period: "Week 5" }, enabled: true, popups: true, shownIds: new Set(),
    celebrationShownThisSession: false, visible: true, studioDirty: false, dialogOpen: false, focusInField: false };
  assert.equal(core.celebrationDecision(facts).action, "show");
  assert.deepEqual(core.celebrationDecision({ ...facts, inboxOpen: true }), { action: "defer", reason: "inbox-open" });
  // A one-time rule still wins over waiting: an already shown celebration is skipped, never deferred.
  assert.equal(core.celebrationDecision({ ...facts, inboxOpen: true, shownIds: new Set([NOTE]) }).action, "skip");
});

test("the_pop_up_button_never_implies_a_public_post_that_does_not_exist", () => {
  const celebration = { id: NOTE, tier: "podium", period: "Week 5" };
  const mine = { page: "wins", view: "mine", source: "all" };
  const recognition = (state, extra = {}) => ({ items: [{ tier: "podium", period: "Week 5", state, ...extra }] });
  const shared = core.celebrationAction(celebration, recognition("public", { postId: WIN }));
  assert.deepEqual([shared.label, shared.shared, shared.route], ["SEE MY CELEBRATION ↗", true, { page: "wins", view: "post", win: WIN, source: "all" }]);
  const waiting = core.celebrationAction(celebration, recognition("awaiting_consent"));
  assert.deepEqual([waiting.shared, waiting.route], [false, mine]);
  assert.match(waiting.label, /CHOOSE IF IT'S SHARED/u);
  assert.match(waiting.note, /private/iu);
  for (const result of [core.celebrationAction(celebration, null), core.celebrationAction(celebration, { items: [] }),
    core.celebrationAction(celebration, recognition("withdrawn")), core.celebrationAction(celebration, recognition("private")),
    core.celebrationAction(celebration, recognition("public", { postId: "not-a-uuid" })),
    core.celebrationAction({ ...celebration, period: "Week 6" }, recognition("public", { postId: WIN }))]) {
    assert.deepEqual([result.label, result.shared, result.route], ["OPEN MY CAMPUS WINS ↗", false, mine]);
  }
});
