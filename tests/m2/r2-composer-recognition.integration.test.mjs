// Campus Wins Release 2 through the real BFF: plain-text descriptions, one-a-day limits with an audited operator change,
// moderation reason codes and template-only approval, weekly prompts, and staff recognition with student consent.
// Fictional accounts only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { api, json } from "./bff-fixtures.mjs";
import { call, staffSession, studentSession } from "./m3-helpers.mjs";

const feature = (name, value) => execFileSync(process.execPath,
  ["scripts/student-accounts.mjs", "features", "--target", "local", "--set", `${name}=${value}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const feed = async (query = "") => json(await api(`/api/public/campus-wins${query}`));
const name = (admin, session, publicName) =>
  call(admin, "/api/staff/accounts/public-name", { method: "POST", body: { username: session.identity.username, publicName } });

test("Campus Wins Release 2: composer, limits, moderation, prompts, staff recognition", async (context) => {
  context.after(() => { for (const flag of ["wins_composer_v2", "staff_recognition", "notifications", "recognition_intake"]) feature(flag, "off"); });
  const admin = await staffSession(context, "r2-admin", "admin");
  const moderator = await staffSession(context, "r2-mod", "moderator");
  const moderatorAal1 = await staffSession(context, "r2-mod1", "moderator", { mfa: false });
  const ana = await studentSession(context, "r2-ana");
  const ben = await studentSession(context, "r2-ben");
  const cy = await studentSession(context, "r2-cy");
  for (const [session, publicName] of [[ana, "Ana Fictional"], [ben, "Ben Fictional"], [cy, "Cy Fictional"]]) {
    assert.equal((await name(admin, session, publicName)).status, 200);
  }
  const submit = (session, body) => call(session, "/api/me/achievements", { method: "POST", body });

  // ---- everything off: Phase 1 behaviour, Release 2 routes refuse politely
  const off = (await json(await api("/api/public/features"))).campusWins;
  assert.deepEqual([off.composerV2, off.staffRecognition], [false, false]);
  assert.equal((await submit(ana, { type: "concept_clicked", description: "x" })).status, 404, "the composer is not found while it is off");
  assert.equal((await json(await call(ana, "/api/me/contribution"))).enabled, false);
  assert.equal((await json(await api("/api/public/campus-wins/prompt"))).prompt, null, "no prompt while the composer is off");
  assert.equal((await call(moderator, "/api/staff/recognitions")).status, 404, "staff recognition is not found while it is off");
  assert.equal((await submit(ana, { type: "top3" })).status, 201, "the Phase 1 template-only submission still works");
  const legacy = (await json(await call(moderator, "/api/staff/campus-wins/pending"))).posts.find((post) => post.author === "Ana Fictional");
  assert.ok(legacy, "it reaches the queue");
  assert.equal((await call(moderator, `/api/staff/campus-wins/${legacy.id}/moderation`, { method: "POST", body: { decision: "approved" } })).status, 200);

  // ---- composer on
  feature("wins_composer_v2", "on");
  assert.equal((await json(await api("/api/public/features"))).campusWins.composerV2, true);
  const status = await json(await call(ben, "/api/me/contribution"));
  assert.deepEqual([status.enabled, status.daily, status.weekly, status.pending], [true, { limit: 1, used: 0 }, { limit: 5, used: 0 }, false]);

  for (const description of ["<b>hi</b>", "visit https://example.com", "write me at a@b.co", "call 0123 456 789", "=SUM(A1)", "a".repeat(141)]) {
    const response = await submit(ben, { type: "concept_clicked", description });
    assert.equal(response.status, 400, description);
    assert.equal((await json(response)).error, "invalid_description");
  }
  assert.equal((await submit(ben, { type: "concept_clicked", caption: "x" })).status, 400, "unknown fields are refused");
  assert.equal((await submit(ben, { type: "rank_champion" })).status, 400, "system templates cannot be submitted");
  assert.equal((await submit(ben, { type: "concept_clicked", description: 5 })).status, 400);

  const prompt = (await json(await api("/api/public/campus-wins/prompt"))).prompt;
  assert.ok(prompt && prompt.key && prompt.text.length >= 12, "a prompt is in force by rotation");
  const made = await submit(ben, { type: prompt.templateKey, description: "  Recursion   finally clicked  ", promptKey: prompt.key });
  assert.equal(made.status, 201);
  const { id: benWin } = await json(made);
  assert.equal((await submit(ben, { type: "top3" })).status, 409, "one pending at a time");
  const mine = (await json(await call(ben, "/api/me/achievements"))).submissions;
  assert.deepEqual([mine[0].status, mine[0].description], ["pending", "Recursion finally clicked"]);
  assert.equal(JSON.stringify(await feed()).includes("Recursion"), false, "a pending description is never public");

  // ---- moderation: the reviewer sees the description; only a reason code goes back
  assert.equal((await call(ben, "/api/staff/campus-wins/pending")).status, 403);
  assert.equal((await call(moderatorAal1, "/api/staff/campus-wins/pending")).status, 403);
  const queue = (await json(await call(moderator, "/api/staff/campus-wins/pending"))).posts.find((post) => post.id === benWin);
  assert.deepEqual([queue.description, queue.prompt, queue.category, queue.source], ["Recursion finally clicked", prompt.text, prompt.category, "student"]);
  const summary = await json(await call(moderator, "/api/staff/campus-wins/summary"));
  assert.ok(summary.pending >= 1);
  const decide = (session, id, body) => call(session, `/api/staff/campus-wins/${id}/moderation`, { method: "POST", body });
  assert.equal((await decide(moderator, benWin, { decision: "approved", reason: "private_info" })).status, 400, "approvals carry no rejection reason");
  assert.equal((await decide(moderator, benWin, { decision: "rejected", reason: "bogus" })).status, 400);
  assert.equal((await decide(moderator, benWin, { decision: "rejected", reason: "private_info" })).status, 200);
  const afterReject = (await json(await call(ben, "/api/me/achievements"))).submissions[0];
  assert.deepEqual([afterReject.status, afterReject.feedback], ["rejected", "private_info"]);
  assert.equal(JSON.stringify(await feed()).includes("Recursion"), false, "a rejected description is never public");

  // ---- the daily limit, then an audited operator change
  const blocked = await submit(ben, { type: "top3" });
  assert.deepEqual([blocked.status, (await json(blocked)).error], [429, "daily_limit"], "one a day, even after a rejection");
  assert.equal((await call(moderator, "/api/staff/campus-wins/limits")).status, 403, "moderators cannot read limits");
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 0, weekly: 5 } })).status, 400);
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 2, weekly: 5 } })).status, 200);
  assert.deepEqual(await json(await call(admin, "/api/staff/campus-wins/limits")), { daily: 2, weekly: 5, promptRotation: true });
  const second = await submit(ben, { type: "first_build", description: "My first working to-do app" });
  assert.equal(second.status, 201, "the raised limit takes effect immediately");
  const { id: benSecond } = await json(second);
  assert.equal((await decide(moderator, benSecond, { decision: "approved", clearDescription: true })).status, 200, "approve without the description");
  const approved = (await feed()).posts.find((post) => post.id === benSecond);
  assert.ok(approved, "approved");
  assert.equal(approved.description, undefined, "the cleared description never became public");
  assert.equal(approved.source, "student");
  assert.equal((await call(admin, "/api/staff/campus-wins/limits", { method: "PUT", body: { daily: 1, weekly: 5 } })).status, 200);

  // a kept description is public once approved, and the category filter finds it
  const keep = await json(await submit(cy, { type: "cert_earned", description: "Passed my first certificate exam" }));
  assert.equal((await decide(moderator, keep.id, { decision: "approved" })).status, 200);
  const kept = (await feed("?category=certifications")).posts.find((post) => post.id === keep.id);
  assert.equal(kept?.description, "Passed my first certificate exam");
  assert.equal((await feed("?category=projects")).posts.some((post) => post.id === keep.id), false, "a category filter excludes other categories");
  assert.equal((await call(null, "/api/public/campus-wins?category=bogus")).status, 400);

  // ---- weekly prompts: moderators schedule, administrators set teaching terms
  const schedule = await json(await call(moderator, "/api/staff/prompts"));
  assert.ok(schedule.schedule.length >= 8 && schedule.bank.length >= 30, "a schedule and a bank of at least 30 prompts");
  assert.equal((await call(moderator, "/api/staff/prompts/terms")).status, 403, "terms are administrator-only");
  const week = schedule.schedule[1].week;
  const pick = schedule.bank.find((item) => item.active && item.key !== schedule.schedule[1].key);
  assert.equal((await call(moderator, "/api/staff/prompts", { method: "POST", body: { week, key: pick.key } })).status, 200);
  assert.equal((await json(await call(moderator, "/api/staff/prompts"))).schedule[1].origin, "scheduled");
  assert.equal((await call(moderator, "/api/staff/prompts", { method: "POST", body: { week } })).status, 200, "back to the automatic rotation");
  assert.equal((await call(admin, "/api/staff/prompts/terms")).status, 200);

  // ---- staff recognition with student consent
  for (const flag of ["recognition_intake", "notifications", "staff_recognition"]) feature(flag, "on");
  assert.equal((await json(await api("/api/public/features"))).campusWins.staffRecognition, true);
  assert.equal((await call(ben, "/api/staff/recognitions/students?q=Ana")).status, 403, "students cannot search");
  assert.equal((await call(moderatorAal1, "/api/staff/recognitions/students?q=Ana")).status, 403);
  const found = (await json(await call(moderator, "/api/staff/recognitions/students?q=Ana%20Fic"))).students;
  assert.deepEqual(found.map((student) => student.name), ["Ana Fictional"]);
  assert.deepEqual(Object.keys(found[0]).sort(), ["id", "name"], "search never exposes usernames or emails");
  const requestKey = crypto.randomUUID();
  const body = { studentId: found[0].id, type: "staff_teamwork", context: "Thank you for keeping the group calm", requestKey };
  const created = await call(moderator, "/api/staff/recognitions", { method: "POST", body });
  assert.equal(created.status, 201);
  const { id: invitation } = await json(created);
  const retried = await call(moderator, "/api/staff/recognitions", { method: "POST", body });
  assert.deepEqual([retried.status, (await json(retried)).id], [200, invitation], "a retry returns the same invitation");
  assert.equal((await call(moderator, "/api/staff/recognitions", { method: "POST", body: { ...body, requestKey: crypto.randomUUID() } })).status, 409, "no duplicate invitation");
  assert.equal((await call(moderator, "/api/staff/recognitions", { method: "POST", body: { ...body, type: "top3", requestKey: crypto.randomUUID() } })).status, 400);
  assert.equal((await call(moderator, "/api/staff/recognitions", { method: "POST", body: { ...body, context: "email me a@b.co", type: "staff_effort", requestKey: crypto.randomUUID() } })).status, 400);

  assert.equal(JSON.stringify(await feed("?source=staff")).includes("Thank you"), false, "an invitation is never public");
  assert.deepEqual((await json(await call(ben, "/api/me/recognitions"))).items, [], "other students see nothing");
  assert.equal((await call(ben, `/api/me/recognitions/${invitation}/accept`, { method: "POST", body: {} })).status, 404, "only the recipient can answer");
  const inbox = (await json(await call(ana, "/api/me/recognitions"))).items;
  assert.deepEqual([inbox.length, inbox[0].state, inbox[0].type, inbox[0].context], [1, "invited", "staff_teamwork", "Thank you for keeping the group calm"]);
  const notices = (await json(await call(ana, "/api/me/notifications"))).items;
  assert.ok(notices.some((item) => item.kind === "recognition.invited" && item.recognitionId === invitation));
  const history = (await json(await call(moderator, "/api/staff/recognitions"))).items.find((item) => item.id === invitation);
  assert.deepEqual([history.status, history.recipient], ["invited", "Ana Fictional"]);

  const accepted = await call(ana, `/api/me/recognitions/${invitation}/accept`, { method: "POST", body: {} });
  assert.equal(accepted.status, 200);
  const { postId } = await json(accepted);
  assert.ok(postId);
  const again = await call(ana, `/api/me/recognitions/${invitation}/accept`, { method: "POST", body: {} });
  assert.equal((await json(again)).postId, postId, "accepting twice is harmless");
  const staffPost = (await feed("?source=staff")).posts.find((post) => post.id === postId);
  assert.deepEqual([staffPost.source, staffPost.type, staffPost.description, staffPost.author], ["staff", "staff_teamwork", "Thank you for keeping the group calm", "Ana Fictional"]);
  assert.equal(JSON.stringify(staffPost).includes(ana.identity.email), false);
  assert.equal((await feed("?source=students")).posts.some((post) => post.id === postId), false, "staff posts are not student posts");
  assert.equal((await json(await call(moderator, "/api/staff/recognitions"))).items.find((item) => item.id === invitation).status, "published");

  // a decline is private: staff see only "closed"
  const second2 = await json(await call(moderator, "/api/staff/recognitions", { method: "POST", body: { studentId: found[0].id, type: "staff_effort", requestKey: crypto.randomUUID() } }));
  assert.equal((await call(ana, `/api/me/recognitions/${second2.id}/decline`, { method: "POST", body: {} })).status, 200);
  assert.equal((await json(await call(moderator, "/api/staff/recognitions"))).items.find((item) => item.id === second2.id).status, "closed");

  // withdrawal by staff, and the recipient can always remove an accepted recognition (even with the feature off)
  assert.equal((await call(moderator, `/api/staff/recognitions/${invitation}/withdraw`, { method: "POST", body: {} })).status, 200);
  assert.equal((await feed("?source=staff")).posts.some((post) => post.id === postId), false, "withdrawn recognition leaves the feed");
  const third = await json(await call(moderator, "/api/staff/recognitions", { method: "POST", body: { studentId: found[0].id, type: "staff_helping", requestKey: crypto.randomUUID() } }));
  assert.equal((await call(ana, `/api/me/recognitions/${third.id}/accept`, { method: "POST", body: {} })).status, 200);
  feature("staff_recognition", "off");
  assert.equal((await feed("?source=staff")).posts.length, 0, "flag off: staff posts leave every surface");
  assert.equal((await call(ana, `/api/me/recognitions/${third.id}/revoke`, { method: "POST", body: {} })).status, 200, "removal stays available with the flag off");
  assert.equal((await call(moderator, "/api/staff/recognitions")).status, 404);
  feature("staff_recognition", "on");
  assert.equal((await feed("?source=staff")).posts.length, 0, "a revoked recognition never returns");

  // notifications off: the invitation is created without a notice, and the student still sees and answers it
  feature("notifications", "off");
  const quietInvite = await call(moderator, "/api/staff/recognitions", { method: "POST", body: { studentId: found[0].id, type: "staff_initiative", requestKey: crypto.randomUUID() } });
  assert.equal(quietInvite.status, 201);
  const quietId = (await json(quietInvite)).id;
  assert.equal(((await json(await call(ana, "/api/me/notifications"))).items ?? []).some((item) => item.recognitionId === quietId), false, "no notice while notifications are off");
  assert.equal((await json(await call(ana, "/api/me/recognitions"))).items.some((item) => item.id === quietId && item.state === "invited"), true, "but the invitation is listed for the student");
  assert.equal((await call(ana, `/api/me/recognitions/${quietId}/decline`, { method: "POST", body: {} })).status, 200);
  // the decline cooldown: same refusal as an open or accepted one, no hint of the decline
  const repeatInvite = await call(moderator, "/api/staff/recognitions", { method: "POST", body: { studentId: found[0].id, type: "staff_initiative", requestKey: crypto.randomUUID() } });
  assert.deepEqual([repeatInvite.status, (await json(repeatInvite)).error], [409, "duplicate_recognition"]);
  // the same key reused for a different note or student is refused
  const key = crypto.randomUUID();
  const base = { studentId: found[0].id, type: "staff_competition", context: "Great steady effort", requestKey: key };
  assert.equal((await call(moderator, "/api/staff/recognitions", { method: "POST", body: base })).status, 201);
  assert.equal((await call(moderator, "/api/staff/recognitions", { method: "POST", body: { ...base, context: "A different note" } })).status, 400);
  feature("notifications", "on");

  // rollback: composer off hides Release 2 posts and descriptions, keeps legacy ones
  feature("wins_composer_v2", "off");
  const rolledBack = (await feed()).posts;
  assert.equal(rolledBack.some((post) => post.id === keep.id), false, "Release 2 template posts are hidden");
  assert.equal(rolledBack.some((post) => post.id === legacy.id), true, "the Phase 1 post stays");
  assert.equal(rolledBack.some((post) => "description" in post), false, "no description while the composer is off");
  feature("wins_composer_v2", "on");
  assert.equal((await feed()).posts.some((post) => post.id === keep.id), true, "and they return when it is switched back on");
});
