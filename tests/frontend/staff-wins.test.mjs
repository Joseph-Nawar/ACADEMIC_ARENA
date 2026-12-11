import assert from "node:assert/strict";
import test from "node:test";
import "../../assets/win-text.js";
import "../../assets/win-catalog.js";
import "../../assets/staff-wins.js";

const wins = globalThis.AcademicArenaStaffWins;
const catalog = globalThis.AcademicArenaWinCatalog;
const NOW = Date.parse("2026-12-10T12:00:00Z");
const ago = (hours) => new Date(NOW - hours * 3600000).toISOString();
const win = (id, over = {}) => ({ id, author: "Fictional A", type: "project", created: "9 Dec 2026", createdAt: ago(5), status: "pending", source: "student", ...over });

test("preview model uses the catalogue for title, icon, tone and category", () => {
  const model = wins.previewModel(win("w1", { type: "concept_clicked", description: "It clicked.", prompt: "What clicked?" }), catalog);
  assert.equal(model.title, "IT CLICKED!");
  assert.equal(model.icon, "💡");
  assert.equal(model.tone, "blue");
  assert.equal(model.categoryKey, "academic");
  assert.equal(model.categoryLabel, "Academic");
  assert.equal(model.description, "It clicked.");
  assert.equal(model.prompt, "What clicked?");
  assert.equal(model.sourceLabel, "Student");
  // Phase 1 templates map to their Release 2 category through the catalogue, not the legacy value.
  assert.equal(wins.previewModel(win("w2", { type: "helped", category: "community" }), catalog).categoryKey, "helping");
  assert.equal(wins.previewModel(win("w3", { type: "workshop", category: "consistency" }), catalog).categoryKey, "campus");
});

test("celebrations and staff recognitions have their own source, label and category", () => {
  const system = wins.previewModel(win("s1", { type: "rank_podium", source: "system", period: "Week 5", description: "ignored" }), catalog);
  assert.equal(system.source, "system");
  assert.equal(system.sourceLabel, "Celebration");
  assert.equal(system.rowTitle, "Podium finish · Week 5");
  assert.equal(system.categoryKey, "celebration");
  assert.equal(system.description, "", "automatic celebrations never carry a description");
  const staff = wins.previewModel(win("t1", { type: "staff_effort", source: "staff" }), catalog);
  assert.equal(staff.sourceLabel, "Staff recognition");
  assert.equal(staff.categoryKey, "recognition");
  assert.equal(staff.title, "GREAT EFFORT!");
});

test("queue sorts oldest first and keeps undated items last in server order", () => {
  const models = [
    wins.previewModel(win("new", { createdAt: ago(1) })),
    wins.previewModel(win("undated-1", { createdAt: undefined })),
    wins.previewModel(win("old", { createdAt: ago(30) })),
    wins.previewModel(win("undated-2", { createdAt: undefined })),
    wins.previewModel(win("mid", { createdAt: ago(10) })),
  ];
  assert.deepEqual(wins.sortOldestFirst(models).map((m) => m.id), ["old", "mid", "new", "undated-1", "undated-2"]);
  assert.deepEqual(models.map((m) => m.id), ["new", "undated-1", "old", "undated-2", "mid"], "the input is not mutated");
});

test("source and category filters combine", () => {
  const models = [
    win("a", { type: "concept_clicked" }), win("b", { type: "project" }), win("c", { type: "rank_elite", source: "system", period: "Week 5" }),
    win("d", { type: "staff_teamwork", source: "staff" }), win("e", { type: "assessment_done" }),
  ].map((post) => wins.previewModel(post, catalog));
  const ids = (filters) => wins.filterQueue(models, filters).map((m) => m.id);
  assert.deepEqual(ids({}), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(ids({ source: "student" }), ["a", "b", "e"]);
  assert.deepEqual(ids({ source: "system" }), ["c"]);
  assert.deepEqual(ids({ source: "staff" }), ["d"]);
  assert.deepEqual(ids({ category: "academic" }), ["a", "e"]);
  assert.deepEqual(ids({ source: "student", category: "projects" }), ["b"]);
  assert.deepEqual(ids({ source: "system", category: "academic" }), [], "a celebration has no student category");
  const counts = wins.categoryCounts(models, catalog);
  assert.deepEqual(counts.map((entry) => [entry.key, entry.count]), [["academic", 2], ["projects", 1], ["recognition", 1], ["celebration", 1]]);
});

test("allowed decisions: celebrations can only be hidden or removed", () => {
  assert.deepEqual(wins.allowedDecisions("pending", "student").map(([, d]) => d), ["approved", "rejected"]);
  assert.deepEqual(wins.allowedDecisions("approved", "system").map(([, d]) => d), ["hidden", "removed"]);
  assert.deepEqual(wins.allowedDecisions("hidden", "system").map(([, d]) => d), ["removed"], "a moderator can never restore a celebration");
  assert.deepEqual(wins.allowedDecisions("hidden", "student").map(([, d]) => d), ["approved", "removed"]);
  assert.deepEqual(wins.allowedDecisions("rejected", "student"), []);
});

test("reject reasons are the seven private codes and a reason is required", () => {
  assert.deepEqual(wins.REJECT_REASONS.map(([code]) => code), ["not_a_fit", "unclear", "duplicate", "other", "private_info", "link_or_contact", "inappropriate"]);
  assert.equal(wins.REASON_LABELS.not_a_fit, "Not a fit for Campus Wins");
  assert.equal(wins.REASON_LABELS.private_info, "Contains private information");
  assert.equal(wins.REASON_LABELS.link_or_contact, "Contains a link or contact detail");
  assert.deepEqual(wins.validateReason("unclear"), { ok: true, reason: "unclear" });
  for (const bad of [undefined, "", "spam", "description_removed", null]) {
    const result = wins.validateReason(bad);
    assert.equal(result.ok, false, String(bad));
    assert.match(result.message, /private feedback/);
  }
});

test("summary tiles are honest about empty and unknown values", () => {
  const tiles = (summary) => Object.fromEntries(wins.summaryModel(summary, NOW).map((t) => [t.label, t.value]));
  assert.deepEqual(tiles({ pending: 4, oldestPendingAt: ago(5), decided7d: 12, medianTurnaroundHours: 3.5 }),
    { Waiting: "4", "Oldest wait": "5 h", "Median turnaround": "3.5 h", "Decided in 7 days": "12" });
  assert.deepEqual(tiles({ pending: 0, oldestPendingAt: null, decided7d: 0, medianTurnaroundHours: null }),
    { Waiting: "0", "Oldest wait": "None waiting", "Median turnaround": "Not enough data yet", "Decided in 7 days": "0" });
  assert.equal(tiles({ pending: 2, oldestPendingAt: null, decided7d: 1, medianTurnaroundHours: 0.4 })["Oldest wait"], "Unknown");
  assert.equal(tiles({ pending: 2, oldestPendingAt: null, decided7d: 1, medianTurnaroundHours: 0.4 })["Median turnaround"], "24 min");
  assert.deepEqual(Object.values(tiles(null)), ["Unavailable", "Unavailable", "Unavailable", "Unavailable"]);
});

test("waiting time formats", () => {
  assert.equal(wins.formatWait(10 * 1000), "under a minute");
  assert.equal(wins.formatWait(12 * 60000), "12 min");
  assert.equal(wins.formatWait(5 * 3600000), "5 h");
  assert.equal(wins.formatWait(47 * 3600000), "47 h");
  assert.equal(wins.formatWait(72 * 3600000), "3 d");
  assert.equal(wins.formatWait(-5), "–");
  assert.equal(wins.formatAge(ago(5), NOW), "5 h ago");
  assert.equal(wins.formatAge("garbage", NOW), "");
  assert.equal(wins.formatHours(72), "3 d");
  assert.equal(wins.formatHours(2), "2 h");
});

const key = (k, extra = {}) => ({ key: k, target: { tagName: "LI" }, ...extra });

test("shortcuts: j/k and arrows move, a approves, r rejects", () => {
  const state = { decidable: true, pickerOpen: false };
  assert.equal(wins.shortcutAction(key("j"), state), "next");
  assert.equal(wins.shortcutAction(key("ArrowDown"), state), "next");
  assert.equal(wins.shortcutAction(key("k"), state), "prev");
  assert.equal(wins.shortcutAction(key("ArrowUp"), state), "prev");
  assert.equal(wins.shortcutAction(key("a"), state), "approve");
  assert.equal(wins.shortcutAction(key("r"), state), "reject");
  assert.equal(wins.shortcutAction(key("x"), state), null);
  assert.equal(wins.shortcutAction(key("Enter"), state), null);
});

test("shortcuts never fire while typing or with a modifier", () => {
  const state = { decidable: true, pickerOpen: false };
  for (const tagName of ["INPUT", "SELECT", "TEXTAREA", "input"]) assert.equal(wins.shortcutAction({ key: "a", target: { tagName } }, state), null, tagName);
  assert.equal(wins.shortcutAction({ key: "a", target: { tagName: "DIV", isContentEditable: true } }, state), null);
  for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"]) assert.equal(wins.shortcutAction(key("a", { [modifier]: true }), state), null, modifier);
  assert.equal(wins.shortcutAction(key("j", { isComposing: true }), state), null);
});

test("approve and reject only in the pending queue and not while the picker is open", () => {
  assert.equal(wins.shortcutAction(key("a"), { decidable: false, pickerOpen: false }), null);
  assert.equal(wins.shortcutAction(key("r"), { decidable: false, pickerOpen: false }), null);
  assert.equal(wins.shortcutAction(key("j"), { decidable: false, pickerOpen: false }), "next", "navigation works in every queue");
  assert.equal(wins.shortcutAction(key("a"), { decidable: true, pickerOpen: true }), null);
  assert.equal(wins.shortcutAction(key("Escape"), { decidable: true, pickerOpen: true }), "cancel");
  assert.equal(wins.shortcutAction({ key: "Escape", target: { tagName: "INPUT" } }, { pickerOpen: true }), "cancel", "Escape closes the picker even from a radio");
  assert.equal(wins.shortcutAction(key("Escape"), { pickerOpen: false }), null);
});

test("row and listbox movement", () => {
  assert.equal(wins.moveIndex(-1, 3, 1), 0);
  assert.equal(wins.moveIndex(-1, 3, -1), 2);
  assert.equal(wins.moveIndex(2, 3, 1), 2, "rows do not wrap");
  assert.equal(wins.moveIndex(0, 3, -1), 0);
  assert.equal(wins.moveIndex(0, 0, 1), -1);
  assert.equal(wins.nextOptionIndex(-1, 3, "ArrowDown"), 0);
  assert.equal(wins.nextOptionIndex(2, 3, "ArrowDown"), 0, "listbox wraps");
  assert.equal(wins.nextOptionIndex(0, 3, "ArrowUp"), 2);
  assert.equal(wins.nextOptionIndex(1, 3, "Home"), 0);
  assert.equal(wins.nextOptionIndex(1, 3, "End"), 2);
  assert.equal(wins.nextOptionIndex(0, 0, "ArrowDown"), -1);
});

test("a concurrent decision is recognised from the server code", () => {
  assert.equal(wins.isAlreadyDecided({ code: "invalid_transition" }), true);
  assert.equal(wins.isAlreadyDecided({ code: "not_found" }), true);
  assert.equal(wins.isAlreadyDecided({ code: "unavailable" }), false);
  assert.equal(wins.isAlreadyDecided(null), false);
  assert.equal(wins.decisionDone("approved", "pending", { clearDescription: true }), "Approved without the description.");
  assert.equal(wins.decisionDone("approved", "hidden"), "Restored.");
});

test("request keys: a retry of the same confirmation reuses the key, anything else gets a fresh one", () => {
  let counter = 0;
  const keys = wins.createRequestKeys(() => `key-${++counter}`);
  const signature = wins.recognitionSignature("student-1", "staff_effort", "Well done");
  const first = keys.keyFor(signature);
  assert.equal(keys.keyFor(signature), first, "retry after an error");
  assert.equal(keys.keyFor(signature), first);
  assert.notEqual(keys.keyFor(wins.recognitionSignature("student-1", "staff_effort", "Well done!")), first, "changed note");
  const second = keys.peek();
  assert.notEqual(keys.keyFor(wins.recognitionSignature("student-2", "staff_effort", "Well done!")), second, "changed student");
  keys.done();
  assert.equal(keys.peek(), null);
  const third = keys.keyFor(signature);
  assert.notEqual(third, first, "a finished send never reuses its key");
  assert.equal(counter, 4);
});

test("recognition notes: plain text only, with a specific message per reason", () => {
  assert.deepEqual(wins.noteProblem(""), { ok: true, text: null });
  assert.deepEqual(wins.noteProblem("  Great   work today  "), { ok: true, text: "Great work today" });
  const cases = { too_long: "a".repeat(141), markup: "<b>hi</b>", link: "see www.example.com", private: "mail me a@b.co", formula: "-great work", characters: "hid​den" };
  for (const [reason, value] of Object.entries(cases)) {
    const result = wins.noteProblem(value);
    assert.equal(result.ok, false, reason);
    assert.equal(result.reason, reason);
    assert.equal(result.message, wins.NOTE_MESSAGES[reason]);
  }
  assert.equal(wins.noteProblem("a".repeat(140)).ok, true);
  assert.equal(wins.noteLength("  Hello  "), 5);
});

test("recognition error copy is specific", () => {
  assert.equal(wins.recognitionError({ code: "duplicate_recognition" }), "This recognition was sent to this student recently, so it can't be sent again yet.");
  assert.equal(wins.recognitionError({ code: "too_many_open" }), "This student has had several recognitions recently. Please try again later.");
  assert.match(wins.recognitionError({ code: "not_found" }), /could not be found/);
  assert.equal(wins.recognitionError({ code: "invalid_description", details: [{ message: "link" }] }), wins.NOTE_MESSAGES.link);
  assert.match(wins.recognitionError({ code: "rate_limited" }), /Too many requests/);
  assert.match(wins.recognitionError({ code: "unavailable" }), /Nothing is duplicated/);
});

test("recognition preview line and history rows", () => {
  assert.equal(wins.recognitionPreviewLine("Fictional Nour", "staff_effort", catalog), "Arena staff → Fictional Nour: GREAT EFFORT!");
  assert.equal(wins.recognitionPreviewLine("", "staff_effort", catalog), "");
  assert.equal(wins.recognitionPreviewLine("Nour", "top3", catalog), "", "only staff templates");
  assert.match(wins.CONSENT_COPY, /invited privately.*only if they accept.*No points, XP or rank/);
  const row = (status) => wins.recognitionRowModel({ id: "x", recipient: "Nour", type: "staff_teamwork", status, createdAt: ago(1), mine: true }, catalog);
  assert.deepEqual(["invited", "published", "withdrawn", "closed"].map((s) => row(s).statusLabel), ["Invited", "Published", "Withdrawn", "Closed"]);
  assert.deepEqual(["invited", "published", "withdrawn", "closed"].map((s) => row(s).canWithdraw), [true, true, false, false]);
  assert.equal(row("closed").templateLabel, "Excellent teamwork");
  assert.ok(!Object.values(wins.RECOGNITION_STATUS).some((label) => /declin/i.test(label)), "a decline is never shown");
});

test("weeks are Mondays and format without time zone drift", () => {
  assert.equal(wins.isMonday("2026-12-14"), true);
  assert.equal(wins.isMonday("2026-12-15"), false);
  assert.equal(wins.isMonday("2026-02-30"), false);
  assert.equal(wins.formatWeek("2026-12-14"), "Mon 14 Dec 2026");
  assert.equal(wins.formatDate("2027-01-22"), "22 Jan 2027");
  assert.equal(wins.addDays("2026-12-28", 7), "2027-01-04");
  assert.equal(wins.formatWeek("nonsense"), "");
});

test("upcoming weeks: sorted, from the current week, at most twelve, Mondays only", () => {
  const schedule = [];
  for (let i = -3; i < 16; i += 1) schedule.push({ week: wins.addDays("2026-12-07", i * 7), key: null, text: null, origin: "rotation" });
  schedule.push({ week: "2026-12-16", key: null, text: null, origin: "none" });
  schedule.reverse();
  const weeks = wins.upcomingWeeks(schedule, "2026-12-10", 12);
  assert.equal(weeks.length, 12);
  assert.equal(weeks[0].week, "2026-12-07", "the week that contains today stays");
  assert.equal(weeks[11].week, "2027-02-22");
  assert.ok(weeks.every((entry, index) => index === 0 || entry.week > weeks[index - 1].week));
  assert.equal(wins.originLabel("scheduled"), "Scheduled");
  assert.equal(wins.originLabel("rotation"), "Automatic rotation");
  assert.equal(wins.originLabel("whatever"), "None");
  assert.deepEqual(wins.upcomingWeeks(null, "2026-12-10"), []);
});

test("teaching term and limits validation", () => {
  assert.equal(wins.validateTerm({ label: " ", start: "2026-10-05", end: "2027-01-22" }).ok, false);
  assert.match(wins.validateTerm({ label: "T", start: "", end: "2027-01-22" }).message, /start/);
  assert.match(wins.validateTerm({ label: "T", start: "2026-10-05", end: "" }).message, /end date/);
  assert.match(wins.validateTerm({ label: "T", start: "2027-02-01", end: "2027-01-22" }).message, /on or after/);
  assert.deepEqual(wins.validateTerm({ label: " Autumn ", start: "2026-10-05", end: "2026-10-05" }), { ok: true, value: { label: "Autumn", start: "2026-10-05", end: "2026-10-05" } });
  assert.deepEqual(wins.validateLimits("2", "10"), { ok: true, value: { daily: 2, weekly: 10 } });
  assert.equal(wins.validateLimits("0", "5").field, "daily");
  assert.equal(wins.validateLimits("11", "30").field, "daily");
  assert.equal(wins.validateLimits("1.5", "5").field, "daily");
  assert.equal(wins.validateLimits("", "5").ok, false);
  assert.equal(wins.validateLimits("3", "2").field, "weekly", "weekly cannot be below daily");
  assert.equal(wins.validateLimits("3", "31").field, "weekly");
  assert.match(wins.validateLimits("3", "2").message, /from 3/);
});

test("release 2 engagement cells keep <5 as given and name top categories", () => {
  const week = { week: "2026-W49", release2: { repeatAuthors8w: 7, categories: { academic: 12, projects: 8, career: "<5", helping: 6 }, promptViewers: "<5", promptAuthors: 9, promptConverted: 7, promptConversionPct: 29,
    recognitionsIssued: 8, recognitionsAccepted: "<5", reactionCoveragePct: null } };
  assert.deepEqual(wins.release2Cells(week, catalog), ["2026-W49", "7", "<5", "9", "7", "29%", "8", "<5", "–", "Academic 12, Projects 8, Helping classmates 6"]);
  assert.deepEqual(wins.topCategories({ academic: "<5", projects: "<5" }, catalog, 3), ["Academic <5", "Projects <5"]);
  assert.deepEqual(wins.release2Cells({ week: "2026-W50" }, catalog).slice(-1), ["–"]);
});
