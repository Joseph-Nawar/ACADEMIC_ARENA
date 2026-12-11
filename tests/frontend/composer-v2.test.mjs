import assert from "node:assert/strict";
import test from "node:test";
import "../../assets/win-text.js";
import "../../assets/win-catalog.js";
import "../../assets/campus-wins-core.js";
import "../../assets/composer-v2.js";

const core = globalThis.AcademicArenaCampusWinsCore;
const composer = globalThis.AcademicArenaComposer;
const NOW = Date.parse("2026-12-10T10:00:00Z");

test("every_rejection_reason_has_its_own_kind_message", () => {
  const cases = { too_long: "x".repeat(141), markup: "a <b> c", link: "see www.example.com", private: "mail me a@b.co", formula: "-nice day", characters: "a​b" };
  const seen = new Set();
  for (const [reason, text] of Object.entries(cases)) {
    const result = composer.validateText(text);
    assert.equal(result.ok, false);
    assert.equal(result.reason, reason);
    assert.equal(result.message, composer.REASON_COPY[reason]);
    assert.doesNotMatch(result.message, /invalid|error|illegal|you must/i);
    seen.add(result.message);
  }
  assert.equal(seen.size, 6);
  assert.equal(composer.reasonMessage("unknown"), composer.reasonMessage(undefined));
});

test("empty_and_plain_text_are_valid_and_counted_in_characters", () => {
  assert.deepEqual(composer.validateText(""), { ok: true, text: null, length: 0, remaining: 140, message: "" });
  const ok = composer.validateText("  Built my first app!  ");
  assert.equal(ok.ok, true);
  assert.equal(ok.text, "Built my first app!");
  assert.equal(composer.validateText("a".repeat(140)).ok, true);
  assert.equal(composer.validateText("a".repeat(141)).remaining, -1);
});

test("limits_are_explained_before_typing", () => {
  const base = { enabled: true, daily: { limit: 1, used: 0 }, weekly: { limit: 5, used: 0 }, pending: false, nextAvailableAt: null };
  assert.equal(composer.blockFor(base, NOW), null);
  assert.equal(composer.blockFor({ enabled: false }, NOW).code, "disabled");
  assert.equal(composer.blockFor({ ...base, pending: true }, NOW).title, "A win is already waiting for review");
  const daily = composer.blockFor({ ...base, daily: { limit: 1, used: 1 }, nextAvailableAt: "2026-12-11T00:00:00Z" }, NOW);
  assert.equal(daily.title, "You have shared today's win");
  assert.match(daily.text, /Come back tomorrow/);
  assert.equal(composer.blockFor({ ...base, weekly: { limit: 5, used: 5 } }, NOW).code, "weekly_cap");
  assert.equal(composer.blockFor({ ...base, pending: true, daily: { limit: 1, used: 1 } }, NOW).code, "submission_pending", "pending is the most useful reason");
});

test("failures_map_to_a_recoverable_action", () => {
  const f = (code, extra) => composer.describeFailure({ code, ...extra }, NOW);
  assert.equal(f("daily_limit").kind, "blocked");
  assert.equal(f("weekly_cap").code, "weekly_cap");
  assert.equal(f("submission_pending").kind, "blocked");
  assert.equal(f("public_name_required").kind, "blocked");
  assert.deepEqual(f("invalid_description", { details: [{ message: "link" }] }), { kind: "text", reason: "link", message: composer.REASON_COPY.link });
  assert.equal(f("invalid_achievement").kind, "template");
  assert.equal(f("not_found").kind, "close");
  assert.equal(f("unauthorized").kind, "login");
  assert.equal(f("request_failed").kind, "retry");
  assert.match(f("unavailable").message, /Nothing was lost/);
});

test("the_flow_moves_category_template_details_review_and_keeps_input", () => {
  let state = composer.initialState();
  assert.equal(state.step, "category");
  state = composer.reduce(state, { type: "category", key: "projects" });
  assert.equal(state.step, "template");
  state = composer.reduce(state, { type: "template", key: "first_build" });
  assert.equal(state.step, "details");
  assert.equal(state.category, "projects");
  state = composer.reduce(state, { type: "text", value: "Shipped it" });
  assert.equal(composer.isDirty(state), true);
  state = composer.reduce(state, { type: "review" });
  assert.equal(state.step, "review");
  state = composer.reduce(state, { type: "back" });
  assert.deepEqual([state.step, state.text], ["details", "Shipped it"]);
  // An invalid note cannot reach review; unknown keys are ignored.
  const bad = composer.reduce(state, { type: "text", value: "go to www.x.com" });
  assert.equal(composer.reduce(bad, { type: "review" }).step, "details");
  assert.equal(composer.reduce(state, { type: "template", key: "nope" }), state);
  assert.equal(composer.reduce(state, { type: "category", key: "nope" }), state);
  const sent = composer.reduce(composer.reduce(state, { type: "sending" }), { type: "sent", id: "x" });
  assert.equal(composer.isDirty(sent), false);
  assert.equal(composer.reduce(composer.reduce(state, { type: "sending" }), { type: "failed" }).text, "Shipped it");
});

test("the_prompt_shortcut_preselects_the_template_and_is_attributed_only_while_it_matches", () => {
  const prompt = { key: "finally_understood", text: "What clicked?", templateKey: "concept_clicked", category: "academic" };
  let state = composer.initialState({ prompt });
  assert.deepEqual([state.step, state.templateKey, state.promptKey], ["details", "concept_clicked", "finally_understood"]);
  assert.equal(composer.reduce(state, { type: "template", key: "concept_clicked" }).promptKey, "finally_understood");
  state = composer.reduce(state, { type: "template", key: "assessment_done" });
  assert.equal(state.promptKey, null);
  assert.equal(composer.initialState({ prompt: { ...prompt, templateKey: "bogus" } }).step, "category");
  assert.equal(composer.reduce(composer.initialState({ prompt }), { type: "detach_prompt" }).promptKey, null);
});

test("preview_uses_the_published_post_shape_and_never_unchecked_text", () => {
  const post = composer.previewPost({ templateKey: "first_build", text: " hi  there ", look: { avatar: "omar", style: "cartoon3d" }, promptText: "P" });
  assert.deepEqual([post.type, post.category, post.description, post.prompt, post.avatar, post.source], ["first_build", "projects", "hi there", "P", "omar", "student", "student"].slice(0, 6));
  assert.equal(post.topic, undefined);
  const legacy = composer.previewPost({ templateKey: "top3" });
  assert.deepEqual([legacy.category, legacy.topic], ["academic", undefined]);
  const work = composer.previewPost({ templateKey: "workshop" });
  assert.deepEqual([work.category, work.topic], ["consistency", "campus"]);
  assert.equal(composer.previewPost({ templateKey: "first_build", text: "see www.x.com" }).description, undefined);
  assert.deepEqual(composer.previewPost({ templateKey: "first_build", look: { v2: { v: 2 } } }).v2, { v: 2 });
  assert.equal(composer.previewPost({ templateKey: "first_build" }).avatar, undefined, "no consented look means a neutral figure");
});

test("core_release_2_helpers", () => {
  for (const code of ["private_info", "link_or_contact", "inappropriate", "description_removed"]) {
    assert.ok(core.FEEDBACK.includes(code));
    assert.notEqual(core.rejectionCopy(code), core.rejectionCopy("other"));
    assert.doesNotMatch(core.rejectionCopy(code), /you (did|broke|violated)/i);
  }
  assert.match(core.describeNotification({ kind: "submission.approved", feedback: "description_removed" }).body, /without your note/);
  const invite = core.describeNotification({ kind: "recognition.invited" });
  assert.equal(invite.title, "Arena staff would like to recognise you");
  assert.equal(core.describeNotification({ kind: "recognition.invited", title: "RAW" }).title.includes("RAW"), false);
  assert.ok(core.NOTIFICATION_KINDS.includes("recognition.invited"));
  assert.ok(core.SOURCES.includes("staff"));
  assert.equal(core.feedQuery({ source: "staff", category: "projects" }), "category=projects&source=staff");
  assert.equal(core.postDescriptor({ type: "staff_helping", source: "staff" }), "staff recognition");
  assert.equal(core.postDescriptor({ type: "first_build" }), "win");
  assert.equal(core.categoryLabel({ category: "academic", topic: "campus" }), "Campus and workshops");
  assert.equal(core.categoryLabel({ category: "consistency" }), "Consistency");
  const rec = core.describeRecognition({ type: "staff_helping", state: "invited", expiresAt: new Date(Date.now() + 5 * 86400000).toISOString() });
  assert.deepEqual([rec.title, rec.from], ["THANKS FOR HELPING!", "Arena staff"]);
  assert.match(rec.expires, /Open for \d more days/);
  assert.equal(core.describeRecognition({ type: "staff_helping", state: "accepted" }).expires, "");
  assert.equal(core.expiryText("2026-12-10T10:00:00Z", NOW), "Closes today");
});
