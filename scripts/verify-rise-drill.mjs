#!/usr/bin/env node
// Arena: Rise migration, recovery, rollback and backup drill (local, fictional data only).
//   node scripts/rise-stack.mjs start
//   node scripts/rise-stack.mjs exec node scripts/verify-rise-drill.mjs /abs/scratch/dir/outside/repo
// It RESETS that local database. It: builds a populated database at the last pre-Rise migration (saved characters,
// leaderboard rewards, Campus Wins), applies the Rise migrations one by one and compares every earlier table;
// interrupts reconciliation and resumes it; rolls Rise back with its switches; then takes an encrypted backup,
// rebuilds a fresh database, restores and compares every table.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const scratch = process.argv[2];
if (!scratch || !path.isAbsolute(scratch) || scratch.startsWith(root)) throw new Error("Give an absolute scratch directory outside the repository.");
mkdirSync(scratch, { recursive: true, mode: 0o700 });
const supabase = (args) => execFileSync("npx", ["--no-install", "supabase", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const env = Object.fromEntries(supabase(["status", "--env", "--output-format", "text"]).split("\n").map((l) => l.match(/^([A-Z_]+)=(["']?)(.*)\2$/u)).filter(Boolean).map((m) => [m[1], m[3]]));
if (!/@127\.0\.0\.1:55322\//u.test(env.DB_URL || "")) throw new Error("Run through scripts/rise-stack.mjs: this drill resets only the isolated Rise database.");
process.env.AA_SUPABASE_DB_URL = env.DB_URL;
const fx = await import("../tests/m2/rise-fixtures.mjs");
const { psql, asUser } = fx;

let failures = 0;
const check = (ok, label, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); if (!ok) failures += 1; };
const lines = (sql) => psql(sql).split("\n").filter(Boolean);
const sha = (rows) => createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16);
const pre = "202612110003";
const migrations = readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.slice(0, 12) > pre).sort();

// Every data table a backup carries (see scripts/db-backup.sh).
const backupScript = execFileSync("cat", [path.join(root, "scripts/db-backup.sh")], { encoding: "utf8" });
const excluded = new Set([...backupScript.matchAll(/-x ([a-z_]+\.[a-z0-9_]+)/gu)].map((m) => m[1]));
const tables = () => lines(`select table_schema || '.' || table_name from information_schema.tables where table_type = 'BASE TABLE'
  and (table_schema in ('app_private', 'public') or (table_schema = 'auth' and table_name = 'users')) order by 1`).filter((t) => !excluded.has(t));
const columns = (table) => lines(`select column_name from information_schema.columns where table_schema || '.' || table_name = '${table}' order by ordinal_position`);
const capture = (shape) => Object.fromEntries(Object.entries(shape).map(([table, cols]) =>
  [table, lines(`select row(${cols.map((c) => `"${c}"`).join(",")})::text from ${table} order by 1`)]));
const shapeNow = () => Object.fromEntries(tables().map((t) => [t, columns(t)]));

// ---- 1. A populated database from before Rise ----
console.log(`resetting to ${pre}, before: ${migrations.join(", ")}`);
supabase(["db", "reset", "--local", "--version", pre]);
check(psql("select to_regclass('app_private.rise_seasons') is null") === "t", "the baseline has no Rise schema");
const [admin, ...students] = fx.createAccounts(`drill-${randomBytes(3).toString("hex")}`, ["admin", ...Array(30).fill("student")]);
const ids = students.map((s) => `'${s.id}'`).join(",");
psql(`
  begin;
  update app_private.student_feature_controls set student_sign_in = true, avatar_personalization = true, cosmetic_rewards = true, character_studio_v2 = true;
  insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_campus_wins)
  select id, (array['mariam','omar','amara','zein'])[1 + (row_number() over (order by id))::int % 4], 'cartoon3d', 'coral', '★', true
  from app_private.accounts where id in (${ids});
  insert into app_private.reward_periods (id, period_key, source_kind, label) values ('51000000-0000-4000-8000-000000000901', '2026-27:week-1', 'academic_rank', 'Week 1');
  insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
  values ('${students[0].id}', 'champion', '51000000-0000-4000-8000-000000000901', 4, 1, 1, now()),
         ('${students[1].id}', 'podium', '51000000-0000-4000-8000-000000000901', 4, 2, 1, now());
  insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, description, source_kind)
  values ('${students[2].id}', 'first_build', 'pending', 'A fictional first build.', 'student');
  commit;`);
const oldShape = shapeNow();
const oldData = capture(oldShape);
const rows = (data) => Object.values(data).reduce((n, list) => n + list.length, 0);
console.log(`baseline: ${Object.keys(oldShape).length} tables, ${rows(oldData)} rows`);

// ---- 2. Upgrade, one migration and one transaction at a time ----
for (const file of migrations) {
  execFileSync("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-q", "--single-transaction", "-f", path.join(root, "supabase/migrations", file)], { stdio: ["ignore", "pipe", "pipe"] });
}
const upgraded = capture(oldShape);
const seeded = new Set(["app_private.feature_flags", "app_private.feature_flag_dependencies", "app_private.role_permissions", "app_private.audit_events"]);
const changed = Object.keys(oldShape).filter((table) => {
  const now = new Set(upgraded[table]);
  return oldData[table].some((row) => !now.has(row)) || (!seeded.has(table) && upgraded[table].length !== oldData[table].length);
});
check(changed.length === 0, "every earlier row is unchanged, and nothing was added outside seeded configuration", changed.join(", ") || `${Object.keys(oldShape).length} tables`);
check(sha(upgraded["public.student_avatar_configs"]) === sha(oldData["public.student_avatar_configs"]), "saved characters preserved", `${oldData["public.student_avatar_configs"].length} rows`);
check(sha(upgraded["app_private.cosmetic_entitlements"]) === sha(oldData["app_private.cosmetic_entitlements"]), "leaderboard rewards preserved", `${oldData["app_private.cosmetic_entitlements"].length} rows`);
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", "no migration switched anything on");

// ---- 3. Interrupted reconciliation ----
psql("update app_private.runtime_controls set allow_fictional_account_lifecycle = true");
fx.setRiseFlags(true);
const key = "drill-season";
const season = fx.openWeeklySeason(admin, students, { key, weeks: 6 });
const weekly = [1, 2, 3, 4].flatMap((week) => students.map((student, i) => fx.weeklyRow(key, student, week, 2 + ((i + week) % 4))));
// Progression off while the data arrives: everything is stored and queued, nothing calculated.
psql("select app_private.operator_set_feature_flag(f, false) from unnest(array['rise_notifications','rise_rewards','rise_progression']) f");
fx.importRows(admin, season, "weekly", weekly);
for (const week of [1, 2, 3, 4]) {
  const ready = JSON.parse(psql(`${asUser(admin)} select public.rise_week_readiness('${season}', ${week});`));
  psql(`${asUser(admin)} select public.rise_finalize_week('${season}', ${ready.revision}, ${week}, ${ready.incomplete});`);
}
fx.setRiseFlags(true);
const queued = () => Number(psql(`select count(*) from app_private.rise_reconcile_queue where season_id = '${season}'`));
check(queued() === students.length, "all students are queued, none lost", `${queued()}`);
const outcome = () => lines(`
  select 'progress', account_id, xp, target, tiers_reached, complete, momentum_current, momentum_best from app_private.rise_season_progress order by 2;
  select 'week', account_id, week_no, md5((to_jsonb(w) - 'updated_at')::text) from app_private.rise_week_progress w order by 2, 3;
  select 'ledger', account_id, week_no, source, sum(delta), count(*) from app_private.rise_xp_ledger group by 2, 3, 4 order by 2, 3, 4;
  select 'item', account_id, item_key, source_ref, revoked_at is null from app_private.rise_entitlements order by 2, 3, 4;
  select 'receipt', account_id, item_key, count(*) from app_private.rise_unlock_receipts group by 2, 3 order by 2, 3;
  select 'achievement', account_id, count(*) from app_private.rise_account_achievements group by 2 order by 2;`);
// The answer an uninterrupted run gives, computed and then rolled back.
const expected = lines(`begin;
  select app_private.rise_process('${season}', 500) \\g /dev/null
  select 'progress', account_id, xp, target, tiers_reached, complete, momentum_current, momentum_best from app_private.rise_season_progress order by 2;
  select 'week', account_id, week_no, md5((to_jsonb(w) - 'updated_at')::text) from app_private.rise_week_progress w order by 2, 3;
  select 'ledger', account_id, week_no, source, sum(delta), count(*) from app_private.rise_xp_ledger group by 2, 3, 4 order by 2, 3, 4;
  select 'item', account_id, item_key, source_ref, revoked_at is null from app_private.rise_entitlements order by 2, 3, 4;
  select 'receipt', account_id, item_key, count(*) from app_private.rise_unlock_receipts group by 2, 3 order by 2, 3;
  select 'achievement', account_id, count(*) from app_private.rise_account_achievements group by 2 order by 2;
  rollback;`);
check(expected.length > students.length && queued() === students.length, "reference result computed and rolled back", `${expected.length} facts`);
psql(`select app_private.rise_process('${season}', 7)`);
check(queued() === students.length - 7, "a partial step commits its students only", `${queued()} waiting`);
// Kill a connection in the middle of the next step.
const victim = spawn("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-q", "-c", "set application_name = 'rise_victim'", "-c", "begin",
  "-c", `select app_private.rise_process('${season}', 500)`, "-c", "select pg_sleep(60)", "-c", "commit"], { stdio: "ignore" });
const exited = new Promise((resolve) => victim.on("exit", resolve));
for (let i = 0; i < 200; i += 1) {
  if (psql("select count(*) from pg_stat_activity where application_name = 'rise_victim' and wait_event = 'PgSleep'") === "1") break;
  await new Promise((resolve) => setTimeout(resolve, 100));
}
check(psql("select count(pg_terminate_backend(pid)) from pg_stat_activity where application_name = 'rise_victim'") === "1", "the second step was killed before it committed");
await exited;
check(queued() === students.length - 7, "the killed step left nothing half done", `${queued()} waiting`);
for (let i = 0; i < 20 && queued() > 0; i += 1) psql(`select app_private.rise_process('${season}', 6)`);
check(queued() === 0 && JSON.stringify(outcome()) === JSON.stringify(expected), "after resuming, the result equals an uninterrupted run", sha(outcome()));
psql(`${asUser(admin)} select public.rise_recalculate_season('${season}');`);
psql(`select app_private.rise_process('${season}', 500)`);
check(JSON.stringify(outcome()) === JSON.stringify(expected), "reprocessing adds no XP, reward, receipt or achievement");

// ---- 4. Rollback by switches ----
const earned = students.find((s) => Number(psql(`select count(*) from app_private.rise_entitlements e join app_private.rise_catalogue c using (item_key) where account_id = '${s.id}' and c.slot = 'title'`)) > 0);
check(Boolean(earned), "a student earned a title to equip");
psql(`${asUser(earned, "aal1")} select public.rise_equip('title', 'rise.title.kickoff');`);
psql(`${asUser(earned, "aal1")} select public.rise_journey();`);
check(psql("select count(*) from app_private.rise_student_marks") !== "0", "a change note exists to be backed up");
const kept = capture(shapeNow());
fx.setRiseFlags(false);
const refused = (sql) => { try { psql(sql); return false; } catch (error) { return /AAI\d\d/u.test(String(error.stderr)); } };
check(refused(`${asUser(earned, "aal1")} select public.my_rise();`) && refused(`${asUser(admin)} select public.rise_staff_overview();`), "with every switch off, student and staff functions refuse");
const off = capture(shapeNow());
check(["app_private.rise_entitlements", "app_private.rise_loadouts", "app_private.rise_xp_ledger", "public.student_avatar_configs", "app_private.cosmetic_entitlements"]
  .every((t) => sha(off[t]) === sha(kept[t])), "switching off removes no reward, equip choice, ledger row or saved character");
fx.setRiseFlags(true);
check(JSON.parse(psql(`${asUser(earned, "aal1")} select public.my_rise();`)).loadout.title === "rise.title.kickoff", "switching on again restores the same state");
fx.setRiseFlags(false);

// ---- 5. Encrypted backup, fresh database, restore ----
const fullShape = shapeNow();
const before = capture(fullShape);
check(Object.keys(fullShape).filter((t) => t.startsWith("app_private.rise_")).every((t) => !excluded.has(t)), "every Rise data table is in the backup",
  `${Object.keys(fullShape).filter((t) => t.startsWith("app_private.rise_")).length} tables`);
const pass = path.join(scratch, "rise-drill-passphrase");
writeFileSync(pass, randomBytes(24).toString("base64url"), { mode: 0o600 });
const backup = path.join(scratch, "rise-drill.aabk");
for (const file of [backup, `${backup}.sha256`]) if (existsSync(file)) rmSync(file);
const dbBackup = (args) => execFileSync("bash", [path.join(root, "scripts/db-backup.sh"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, AA_BACKUP_PASSPHRASE_FILE: pass }, stdio: ["ignore", "pipe", "pipe"] });
dbBackup(["export", "local", backup]);
supabase(["db", "reset", "--local"]);
check(psql("select count(*) from app_private.rise_seasons") === "0", "the restore target is fresh");
dbBackup(["restore", "local", backup]);
const after = capture(fullShape);
const differs = Object.keys(fullShape).filter((t) => sha(after[t].filter((r) => !/config_restored/u.test(r))) !== sha(before[t]));
check(differs.length === 0, "every data table restored equal", differs.join(", ") || `${Object.keys(fullShape).length} tables, ${rows(before)} rows`);
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", "every switch is off after the restore");
// The restored database keeps working: new ledger rows do not collide, rewards are still enforced.
psql("update app_private.runtime_controls set allow_fictional_account_lifecycle = true");
fx.setRiseFlags(true);
fx.importRows(admin, season, "weekly", [fx.weeklyRow(key, earned, 1, 0, 5, "register_error")], { reason: "register_error" });
psql(`select app_private.rise_process('${season}', 500)`);
check(psql(`select count(*) from app_private.rise_xp_ledger where account_id = '${earned.id}' and reason = 'correction'`) !== "0", "a correction after the restore is recorded");
let unearned = "";
try { psql(`${asUser(earned, "aal1")} select public.rise_equip('scene', 'rise.scene.the-summit');`); } catch (error) { unearned = /AAC01/u.exec(String(error.stderr))?.[0] ?? ""; }
check(unearned === "AAC01", "an unearned reward cannot be equipped after the restore");

rmSync(backup, { force: true }); rmSync(`${backup}.sha256`, { force: true }); rmSync(pass, { force: true });
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nRise drill passed.");
process.exit(failures ? 1 : 0);
