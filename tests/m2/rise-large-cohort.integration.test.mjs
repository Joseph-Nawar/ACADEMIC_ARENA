// A cohort larger than one preview sample and one processing step, through the
// real Staff Desk: the preview must say it is only a sample, and the committed
// totals must be counted over everyone. Also what happens to an abandoned
// preview. Fictional accounts on the local stack only.
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { json } from "./bff-fixtures.mjs";
import { call, staffSession } from "./m3-helpers.mjs";
import { asUser, createAccounts, openWeeklySeason, psql, setRiseFlags } from "./rise-fixtures.mjs";
import { serveHttps } from "./rise-https.mjs";

const COHORT = 230; // more than the 200-student sample and the 100-student processing step
const key = `large-${Date.now().toString(36)}`;
const csv = (header, rows) => `${[header, ...rows].map((row) => row.join(",")).join("\n")}\n`;
const ACTIVITY = ["season_id", "teaching_week", "activity_id", "kind", "student_ref", "status", "correction_reason"];

test(`Rise: a ${COHORT}-student import is previewed as a sample and committed exactly`, async (context) => {
  let browser = null;
  context.after(() => browser?.close());
  context.after(() => {
    psql(`update app_private.rise_seasons set status = 'closed' where season_key = '${key}' and status = 'open';`);
    setRiseFlags(false);
  });
  setRiseFlags(true);
  const [seeder] = createAccounts(`${key}-admin`, ["admin"]);
  const students = createAccounts(key, Array(COHORT).fill("student"));
  const season = openWeeklySeason(seeder, students, { key });
  const admin = await staffSession(context, "rise-large", "admin");
  const activity = (who) => csv(ACTIVITY, who.map((student) => [key, "1", "quiz-1", "quiz", `ref-${student.username}`, "verified", ""]));
  const count = (where) => Number(psql(`select count(*) from app_private.rise_season_progress where season_id = '${season}' and ${where};`));

  // An abandoned preview cannot be committed after its thirty minutes, and only the owner clears it.
  const stale = await json(await call(admin, "/api/staff/rise/imports/preview", { method: "POST",
    body: { seasonId: season, kind: "activities", mode: "patch", weeks: [], csv: activity(students.slice(0, 3)) } }));
  assert.equal(stale.preview.impact.sampled, 3);
  psql(`update app_private.rise_import_previews set expires_at = now() - interval '1 second' where id = '${stale.preview.previewId}';`);
  const late = await call(admin, "/api/staff/rise/imports/commit", { method: "POST",
    body: { previewId: stale.preview.previewId, acknowledgedUnmatched: 0, reason: null } });
  assert.deepEqual([late.status, (await json(late)).error], [409, "preview_out_of_date"]);
  assert.ok(Number(psql("select app_private.operator_purge_expired_rise_previews();")) >= 1);
  assert.equal(psql(`select count(*) from app_private.rise_import_previews where season_id = '${season}';`), "0");
  assert.equal(count("xp > 0"), 0, "a preview changes nothing");

  const SITE = await serveHttps(context, 8797);
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", ignoreHTTPSErrors: true });
  await ctx.addInitScript(() => localStorage.setItem("arena-welcome-dismissed", "v1"));
  const at = admin.cookie.indexOf("=");
  await ctx.addCookies([{ name: admin.cookie.slice(0, at), value: admin.cookie.slice(at + 1), url: SITE, secure: true, httpOnly: true, sameSite: "Strict" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${SITE}/`);
  await page.waitForFunction(() => document.documentElement.dataset.session === "staff");
  await page.locator("#staff-nav").evaluate((node) => node.click());
  await page.locator("#staff-rise").waitFor({ state: "visible" });
  await page.selectOption("#rise-season", { label: `Fictional ${key} (open)` });

  await page.selectOption("#rise-kind", "activities");
  await page.setInputFiles("#rise-file", { name: "activities.csv", mimeType: "text/csv", buffer: Buffer.from(activity(students)) });
  await page.locator("#staff-rise").getByRole("button", { name: "PREVIEW", exact: true }).click();
  await page.locator("#rise-preview .rise-sample").waitFor();
  const preview = await page.locator("#rise-preview").textContent();
  assert.match(preview, new RegExp(`SAMPLE ESTIMATE ONLY\\. The figures below come from 200 of the ${COHORT} affected students`, "u"));
  assert.match(preview, /Within the sample of 200: XP rises for 200 /u);
  assert.doesNotMatch(preview, new RegExp(`Effect on|rises for ${COHORT}`, "u"), "a sample is never worded as the whole group");
  assert.equal(await page.locator("#rise-committed").isVisible(), false);
  assert.equal(count("xp > 0"), 0);

  await page.locator("#staff-rise").getByRole("button", { name: "COMMIT THESE CHANGES", exact: true }).click();
  const committed = page.locator("#rise-committed");
  await committed.filter({ hasText: `Exact totals for all ${COHORT} students` }).waitFor({ timeout: 60000 });
  assert.doesNotMatch(await committed.textContent(), /sample|estimate/iu);

  // The authoritative result, counted in the database and matched by the screen and the API.
  assert.equal(count("xp > 0"), COHORT, "every student was processed, not only the sample");
  const overview = await json(await call(admin, "/api/staff/rise"));
  const mine = overview.overview.seasons.find((item) => item.id === season);
  assert.deepEqual([mine.participants, mine.queued, mine.summary.processed], [COHORT, 0, COHORT]);
  const shown = await committed.locator("tr").evaluateAll((rows) => rows.slice(1).map((row) => Number(row.cells[2].textContent)));
  assert.deepEqual(shown, mine.summary.tiers);
  assert.equal(shown.reduce((sum, value) => sum + value, 0), COHORT);
  for (const [tier, value] of shown.entries()) assert.equal(value, count(`tiers_reached = ${tier}`), `tier ${tier}`);
  assert.equal(psql(`${asUser(seeder)} select public.rise_process_season('${season}');`), "0", "nothing is left queued");
  const report = psql(`select detailed_rows || ' ' || batches from app_private.operator_rise_retention_report() where season_key = '${key}';`);
  assert.equal(report, `${COHORT} 2`, "the retention report counts the roster and activity batches and what they hold");
  assert.deepEqual(errors, []);
});
