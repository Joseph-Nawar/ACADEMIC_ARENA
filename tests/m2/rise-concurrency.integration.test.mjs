// Rise under concurrency, against a real local database: racing commits, a
// double commit, racing processors and equipping while a correction revokes.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { asUser, closeSeason, createAccounts, importRows, openWeeklySeason, previewSql, psql, psqlAsync, setRiseFlags, weeklyRow } from "./rise-fixtures.mjs";

const tag = `rc${Date.now().toString(36)}`;
let admin;
let publisher;
let students;
let season;

before(() => {
  psql("update app_private.student_feature_controls set student_sign_in = true;");
  const accounts = createAccounts(tag, ["admin", "publisher", ...Array(6).fill("student")]);
  [admin, publisher, ...students] = accounts;
  setRiseFlags(true);
  season = openWeeklySeason(admin, students, { key: `${tag}-s`, weeks: 8 });
});
after(() => {
  closeSeason(admin, season);
  setRiseFlags(false);
});

const rows = (week, attended, reason) => students.map((student) => weeklyRow(`${tag}-s`, student, week, attended, 5, reason));
const preview = (staff, data) => psql(`${asUser(staff)} ${previewSql(season, "weekly", data)}`);
// Holds its transaction open so the second caller really overlaps it.
const slowly = (staff, statement) => psqlAsync(`${asUser(staff)} begin; ${statement} select pg_sleep(0.6); commit;`);
const commit = (id, reason = "null") => `select public.rise_commit_import('${id}', 0, ${reason});`;
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("two commits prepared on the same revision: exactly one wins", async () => {
  const first = preview(admin, rows(1, 5));
  const second = preview(publisher, rows(1, 2));
  const running = slowly(admin, commit(first));
  await later(200);
  const results = await Promise.all([running, psqlAsync(`${asUser(publisher)} ${commit(second)}`)]);
  assert.deepEqual(results.map((r) => r.ok), [true, false]);
  assert.equal(results[1].code, "AAI02");
  assert.equal(psql(`select count(*) from app_private.rise_records where season_id = '${season}' and payload ->> 'attended' = '5';`), "6");
});

test("the same preview committed twice at once applies once", async () => {
  const id = preview(admin, rows(2, 5));
  const running = slowly(admin, commit(id));
  await later(200);
  const results = await Promise.all([running, psqlAsync(`${asUser(admin)} ${commit(id)}`)]);
  assert.deepEqual(results.map((r) => r.ok), [true, false]);
  assert.equal(results[1].code, "AAI02");
  assert.equal(psql(`select count(*) from app_private.rise_import_batches where season_id = '${season}' and kind = 'weekly';`), "2");
});

test("concurrent processors and finalisation never double-count", async () => {
  for (const week of [1, 2]) psql(`${asUser(admin)} select public.rise_finalize_week('${season}', null, ${week}, 0);`);
  importRows(admin, season, "weekly", [...rows(3, 5), ...rows(4, 5)]);
  const results = await Promise.all([
    psqlAsync(`${asUser(admin)} select public.rise_finalize_week('${season}', null, 3, 0);`),
    psqlAsync(`${asUser(admin)} select public.rise_finalize_week('${season}', null, 4, 0);`),
    psqlAsync(`${asUser(admin)} select public.rise_recalculate_season('${season}');`),
    psqlAsync(`${asUser(publisher)} select public.rise_process_season('${season}');`),
  ]);
  assert.deepEqual(results.map((r) => r.ok), [true, true, true, true], results.map((r) => r.stderr).join());
  assert.equal(psql(`select count(*) from app_private.rise_reconcile_queue where season_id = '${season}';`), "0");
  assert.equal(psql(`select string_agg(distinct p.xp::text || ':' || l.total::text, ',') from app_private.rise_season_progress p
    join (select account_id, sum(delta) as total from app_private.rise_xp_ledger where season_id = '${season}' group by 1) l using (account_id)
    where p.season_id = '${season}';`), "400:400");
  assert.equal(psql(`select count(*) from (select account_id, week_no, source from app_private.rise_xp_ledger
    where season_id = '${season}' group by 1, 2, 3 having count(*) > 1) d;`), "0", "one award per student, week and source");
});

test("equipping while a correction revokes the item never leaves a locked item equipped", async () => {
  const student = students[0];
  // Six of eight weeks (600 of 640): the accent (tier 7, from 416) is owned.
  importRows(admin, season, "weekly", [...rows(5, 5), ...rows(6, 5)]);
  for (const week of [5, 6]) psql(`${asUser(admin)} select public.rise_finalize_week('${season}', null, ${week}, 0);`);
  const equip = `select public.rise_equip('accent', 'rise.accent.velocity');`;
  assert.equal((await psqlAsync(`${asUser(student, "aal1")} ${equip}`)).ok, true);
  // Three weeks turn out to be absences: 300 XP, below the accent.
  const id = preview(admin, [4, 5, 6].flatMap((week) => rows(week, 0, "register_error")));
  const correction = slowly(admin, commit(id, "'register_error'"));
  const attempts = [];
  for (let i = 0; i < 8; i += 1) {
    await later(120);
    attempts.push(psqlAsync(`${asUser(student, "aal1")} ${equip}`));
  }
  const results = await Promise.all([correction, ...attempts]);
  assert.equal(results[0].ok, true, results[0].stderr);
  for (const attempt of results.slice(1)) assert.ok(attempt.ok || attempt.code === "AAC01", attempt.stderr);
  const unowned = psql(`select count(*) from app_private.rise_loadouts l where not app_private.rise_owns(l.account_id, l.item_key);`);
  // The read model filters too, but the stored state must also be clean once the dust settles.
  const view = JSON.parse(psql(`${asUser(student, "aal1")} select public.my_rise();`));
  assert.equal(view.loadout.accent, undefined, "a revoked item is never shown as equipped");
  assert.equal(unowned, "0");
});
