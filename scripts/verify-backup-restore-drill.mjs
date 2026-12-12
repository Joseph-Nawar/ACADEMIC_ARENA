#!/usr/bin/env node
// End-to-end encrypted backup + restore drill on the complete Phase 1 schema (local, fictional data only).
//   npx supabase db reset --local --version 202612090001 && node scripts/verify-phase1-upgrade.mjs   # populated, upgraded database
//   node scripts/verify-backup-restore-drill.mjs /abs/scratch/dir/outside/repo
// Adds recognition state (achievements, public celebrations, consent epochs and allowances, notifications, reactions), exports it with
// scripts/db-backup.sh, rebuilds a freshly migrated database, restores, and compares everything that must survive.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";

const root = new URL("..", import.meta.url).pathname;
const scratch = process.argv[2];
if (!scratch || !path.isAbsolute(scratch) || scratch.startsWith(root)) throw new Error("Give an absolute scratch directory outside the repository.");
mkdirSync(scratch, { recursive: true, mode: 0o700 });
const supabase = (args) => execFileSync("npx", ["--no-install", "supabase", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const env = Object.fromEntries(supabase(["status", "--env", "--output-format", "text"]).split("\n").map((l) => l.match(/^([A-Z_]+)=(["']?)(.*)\2$/u)).filter(Boolean).map((m) => [m[1], m[3]]));
if (!/@127\.0\.0\.1:/u.test(env.DB_URL || "")) throw new Error("Refusing a non-local database.");
const psql = (sql) => execFileSync("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-At", "-q", "-F", "\t"], { input: sql, encoding: "utf8" }).trim();
const lines = (sql) => psql(sql).split("\n").filter(Boolean);
let failures = 0;
const check = (ok, label, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); if (!ok) failures += 1; };
const sha = (rows) => createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16);

// Tables a backup deliberately does not carry (see scripts/db-backup.sh): transient credentials and migration-seeded configuration.
const EXCLUDED = new Set(["auth.schema_migrations", "auth.refresh_tokens", "auth.sessions", "auth.mfa_amr_claims", "auth.mfa_challenges", "auth.one_time_tokens", "auth.flow_state", "auth.audit_log_entries",
  "auth.saml_relay_states", "app_private.bff_sessions", "app_private.login_rate_limit_buckets", "app_private.credential_sync_operations", "app_private.auth_diagnostic_events", "app_private.role_permissions",
  "app_private.runtime_controls", "app_private.student_feature_controls", "app_private.cosmetic_collections", "app_private.character_v2_fields", "app_private.character_v2_values", "app_private.rank_reward_rules",
  "app_private.feature_flags", "app_private.feature_flag_dependencies", "app_private.recognition_config", "app_private.recognition_status",
  // Release 2 migration-seeded configuration (templates, prompt bank, limits) comes from the migrations, not the backup.
  "app_private.campus_win_templates", "app_private.contribution_config", "app_private.prompt_bank",
  // Rise policy and reward catalogue are seeded by migrations too (scripts/verify-rise-drill.mjs covers Rise data).
  "app_private.rise_policies", "app_private.rise_catalogue"]);
const dataTables = () => lines(`select table_schema||'.'||table_name from information_schema.tables where table_type='BASE TABLE'
  and ((table_schema in ('app_private','public')) or table_name = 'users' and table_schema = 'auth') order by 1`).filter((t) => !EXCLUDED.has(t));
const tableRows = (table) => {
  const [schema, name] = table.split(".");
  const cols = lines(`select column_name from information_schema.columns where table_schema='${schema}' and table_name='${name}' and column_name not in ('updated_at_trigger') order by ordinal_position`);
  // Generated/identity columns and timestamps restore verbatim; compare whole rows.
  return lines(`select row(${cols.map((c) => `"${c}"`).join(",")})::text from ${table} order by 1`);
};
const capture = () => Object.fromEntries(dataTables().map((t) => [t, tableRows(t)]));

const cutoffValue = new Date(Date.now() - 50 * 60000).toISOString();
// ---- 1. Build realistic recognition state on top of the populated, upgraded database ----
const S = (n) => `20000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
psql(`
begin;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake','notifications','achievement_notifications','auto_celebrations','celebration_popups','home_wins_preview']) f;
select app_private.operator_set_celebration_cutoff(timestamptz '${cutoffValue}');
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values ('51000000-0000-4000-8000-000000000201', '2026-27:week-4', 'academic_rank', 'Week 4', clock_timestamp());
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count)
  values ('52000000-0000-4000-8000-000000000201', 98201, '2026-27', 'Week 4', 'level_only', now(), now(), false, 1, 6);
insert into public.published_level_rows (snapshot_id, level, position, public_name) select '52000000-0000-4000-8000-000000000201', 4, p, 'Upgrade ' || p from generate_series(1, 6) p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('52000000-0000-4000-8000-000000000201', 4, 1, '${S(3)}'), ('52000000-0000-4000-8000-000000000201', 4, 2, '${S(4)}'), ('52000000-0000-4000-8000-000000000201', 4, 3, '${S(5)}'), ('52000000-0000-4000-8000-000000000201', 4, 4, '${S(6)}');
insert into app_private.reward_period_snapshots (snapshot_id, period_id) values ('52000000-0000-4000-8000-000000000201', '51000000-0000-4000-8000-000000000201');
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  ('${S(3)}', 'champion', '51000000-0000-4000-8000-000000000201', 4, 1, 98201, now()), ('${S(4)}', 'podium', '51000000-0000-4000-8000-000000000201', 4, 2, 98201, now()),
  ('${S(5)}', 'podium', '51000000-0000-4000-8000-000000000201', 4, 3, 98201, now()), ('${S(6)}', 'elite', '51000000-0000-4000-8000-000000000201', 4, 4, 98201, now());
insert into app_private.reward_events (period_id, event_kind, reason_code) values ('51000000-0000-4000-8000-000000000201', 'processed', 'v98201-grant-g1-r4');
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at) values ('${S(3)}', true, now() - interval '1 hour'), ('${S(4)}', true, now() - interval '1 hour'), ('${S(5)}', true, now() - interval '1 hour');
select app_private.sync_recognition(200);
commit;
`);
// Release 2 state: described wins (approved and pending), a rejected one with a reason, staff recognitions (accepted, invited), a scheduled prompt and a teaching term.
psql(`
begin;
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family)
select '${S(3)}', 'concept_clicked', 'approved', 'student', 'Recursion finally clicked.', now() - interval '2 hours', a.public_display_name, 'amara', 'cartoon3d' from app_private.accounts a where a.id = '${S(3)}';
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at)
select id, template_key, public_author_name, approved_avatar_key, approved_avatar_family, moderated_at from app_private.campus_wins_submissions where owner_account_id = '${S(3)}' and template_key = 'concept_clicked';
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description, created_at)
values ('${S(4)}', 'first_build', 'pending', 'student', 'My first working app.', now() - interval '1 day');
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description, created_at, moderated_at, moderation_reason_code)
values ('${S(6)}', 'small_step', 'rejected', 'student', 'One hour of study before breakfast.', now() - interval '3 days', now() - interval '3 days', 'not_a_fit');
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, source_kind, description, moderated_at, public_author_name)
select '${S(5)}', 'staff_teamwork', 'approved', 'staff', 'Thank you for keeping the group calm.', now() - interval '1 hour', a.public_display_name from app_private.accounts a where a.id = '${S(5)}';
insert into public.campus_wins_public (post_id, template_key, public_author_name, published_at)
select id, template_key, public_author_name, moderated_at from app_private.campus_wins_submissions where owner_account_id = '${S(5)}' and source_kind = 'staff';
insert into app_private.staff_recognitions (recipient_account_id, created_by, request_key, template_key, context, state, post_id, responded_at, created_at, expires_at)
select owner_account_id, '${S(3)}', gen_random_uuid(), template_key, description, 'accepted', id, moderated_at, now() - interval '2 hours', now() + interval '28 days' from app_private.campus_wins_submissions where source_kind = 'staff' and owner_account_id = '${S(5)}';
insert into app_private.staff_recognitions (recipient_account_id, created_by, request_key, template_key, context, expires_at)
values ('${S(6)}', '${S(3)}', gen_random_uuid(), 'staff_effort', 'Great effort this week.', now() + interval '30 days');
insert into app_private.prompt_schedule (week_start, prompt_key, scheduled_by)
select date_trunc('week', now() + interval '7 days')::date, prompt_key, '${S(3)}' from app_private.prompt_bank order by prompt_key limit 1;
insert into app_private.teaching_terms (label, start_date, end_date) values ('Fall drill term', date '2026-09-20', date '2027-01-20');
commit;`);
// Student 5 withdraws and re-consents without restoring (consent epoch moved, allowance absent); a reaction produces a grouped notice.
psql(`
begin;
update app_private.student_recognition_settings set auto_celebrate = false where account_id = '${S(5)}';
select app_private.sync_recognition(200);
update app_private.student_recognition_settings set auto_celebrate = true, consented_at = clock_timestamp() where account_id = '${S(5)}';
select app_private.sync_recognition(200);
commit;`);
psql(`select app_private.sync_recognition(200)`);
const counts = () => Object.fromEntries(["achievements", "notifications", "student_recognition_settings", "recognition_work"].map((t) => [t, Number(psql(`select count(*) from app_private.${t}`))]));
const stateBefore = counts();
console.log("recognition state:", JSON.stringify(stateBefore));
check(stateBefore.achievements >= 4 && stateBefore.notifications >= 3, "recognition, consent and notification records exist before the backup");
check(Number(psql("select count(*) from app_private.staff_recognitions")) === 2 && Number(psql("select count(*) from app_private.campus_wins_submissions where description is not null")) >= 4, "Release 2 descriptions and staff recognitions exist before the backup");

// What a rolled-back probe sees with the flags on and a fixed cutoff: visible celebrations and each student's notices.
const CUTOFF = "now() - interval '2 hours'";
const probe = (extra = "") => lines(`
begin;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake','notifications','achievement_notifications','auto_celebrations','celebration_popups']) f;
update app_private.recognition_config set celebration_cutoff = timestamptz '${cutoffValue}' where singleton;
${extra}
select 'visible', row(v.post_id)::text from app_private.visible_campus_wins v where v.source_kind <> 'student' order by 2;
select 'notice', n.recipient_account_id::text || ':' || n.kind || ':' || coalesce(n.celebrated_at is not null, false)::text || ':' || coalesce(n.read_at is not null, false)::text from app_private.notifications n order by 2;
rollback;`);
void CUTOFF;
const visibleBefore = probe();
check(visibleBefore.some((l) => l.startsWith("visible")), "celebrations are visible before the backup (probe, rolled back)", `${visibleBefore.filter((l) => l.startsWith("visible")).length} posts`);
const flagsBefore = psql("select string_agg(flag_key, ',' order by flag_key) from app_private.feature_flags where enabled");
// Flags go back to off (a production backup is taken from a live system; flags are never part of it).
psql("select app_private.operator_set_feature_flag(flag_key, false) from app_private.feature_flags where enabled");
const configBefore = psql("select celebration_cutoff::text||'|'||celebrations_enabled_since::text||'|'||institution_timezone from app_private.recognition_config");
const before = capture();
console.log("data tables:", Object.keys(before).length, "rows:", Object.values(before).reduce((a, r) => a + r.length, 0));

// ---- 2. Encrypted export ----
const pass = path.join(scratch, "drill-passphrase");
writeFileSync(pass, randomBytes(24).toString("base64url"), { mode: 0o600 });
const backup = path.join(scratch, "phase1-drill.aabk");
for (const f of [backup, `${backup}.sha256`]) if (existsSync(f)) rmSync(f);
const dbBackup = (args) => execFileSync("bash", [path.join(root, "scripts/db-backup.sh"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, AA_BACKUP_PASSPHRASE_FILE: pass }, stdio: ["ignore", "pipe", "pipe"] });
console.log(dbBackup(["export", "local", backup]).trim().split("\n")[0]);
const raw = execFileSync("bash", ["-c", `head -c 4096 '${backup}' | strings | grep -c -E 'Fictional Upgrade|CREATE|INSERT' || true`], { encoding: "utf8" }).trim();
check(raw === "0", "the export contains no readable table data or names (encrypted)");

// ---- 3. Rebuild a freshly migrated database and restore ----
supabase(["db", "reset", "--local"]);
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", "fresh target: every feature flag is off");
check(psql("select count(*) from app_private.achievements") === "0", "fresh target holds no recognition data");
// The guard refuses a target with a flag on (checked in a rolled-back transaction so the target stays freshly migrated).
let refused = false;
try { execFileSync("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-q", "-At", "-c", "begin", "-c", "select app_private.operator_set_feature_flag('notifications', true)", "-f", path.join(root, "scripts/restore-guard.sql"), "-c", "rollback"], { stdio: "ignore" }); } catch { refused = true; }
check(refused, "restore refuses a target that has a feature flag on");
console.log(dbBackup(["restore", "local", backup]).trim().split("\n")[0]);

// ---- 4. Compare ----
const after = capture();
for (const table of Object.keys(before)) {
  let a = after[table] || [];
  if (table === "app_private.audit_events") { const added = a.filter((row) => /config_restored/u.test(row)); check(a.length === before[table].length + 1 && added.length === 1, "the restore wrote exactly one audit row (recognition.config_restored)"); a = a.filter((row) => !/config_restored/u.test(row)); }
  const ok = a.length === before[table].length && sha(a) === sha(before[table]);
  if (!ok || ["app_private.achievements", "app_private.notifications", "app_private.staff_recognitions", "app_private.prompt_schedule", "app_private.campus_wins_submissions", "app_private.student_recognition_settings", "public.campus_wins_public", "app_private.cosmetic_entitlements", "public.student_avatar_configs"].includes(table)) {
    check(ok, `${table}: ${before[table].length} rows`, ok ? `hash ${sha(a)}` : `after ${a.length} rows, hash differs`);
  } else if (!ok) check(false, table);
}
check(Object.keys(before).every((t) => sha((after[t] || []).filter((row) => !/config_restored/u.test(row))) === sha(before[t])), "every data table restored byte-for-byte equal", `${Object.keys(before).length} tables`);
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", `all feature flags remain off after the restore (source had: ${flagsBefore || "none"})`);
const configAfter = psql("select celebration_cutoff::text||'|'||celebrations_enabled_since::text||'|'||institution_timezone from app_private.recognition_config");
check(configAfter === configBefore, "recognition cutoff, first-enabled time and timezone are restored exactly", configAfter);
let doubled = false;
try { psql("select app_private.restore_recognition_config(now(), now(), 'Africa/Cairo')"); } catch { doubled = true; }
check(doubled, "the restore function refuses to run again on a configured database");
// Consent epochs / allowances unchanged: the visible set and the notices match once the same cutoff is applied.
const visibleAfter = probe();
check(JSON.stringify(visibleAfter) === JSON.stringify(visibleBefore), "with the same cutoff and flags, visible celebrations and notices are identical (consent epochs and allowances intact)");
// Restore must not republish or duplicate anything.
const idempotent = probe("select 'sync', (app_private.sync_recognition(500))::text;").filter((l) => l.startsWith("sync"));
const counts2 = counts();
const synced = psql(`begin; select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake','notifications','achievement_notifications','auto_celebrations','celebration_popups']) f; update app_private.recognition_config set celebration_cutoff = timestamptz '${cutoffValue}' where singleton; select app_private.sync_recognition(500)::text; select (select count(*) from app_private.achievements)||','||(select count(*) from app_private.notifications)||','||(select count(*) from public.campus_wins_public)||','||(select count(*) from app_private.campus_wins_submissions); rollback;`).split("\n");
const [a1, n1, p1, s1] = synced.at(-1).split(",").map(Number);
check(a1 === stateBefore.achievements && n1 === stateBefore.notifications, "a sync after the restore (flags on, cutoff set) creates no new achievement and no duplicate notification", `achievements ${a1}, notifications ${n1}`);
check(p1 === before["public.campus_wins_public"].length && s1 === before["app_private.campus_wins_submissions"].length, "…and republishes nothing", `${p1} public rows, ${s1} submissions`);
check(JSON.stringify(counts2) === JSON.stringify(stateBefore), "recognition record counts are unchanged by the drill", JSON.stringify(counts2));
// Existing safeguards still hold.
check(psql("select count(*) from auth.sessions") === "0" && psql("select count(*) from app_private.bff_sessions") === "0", "no session or credential state came back from the backup");
void idempotent;
console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nBackup and restore drill passed.");
rmSync(backup, { force: true }); rmSync(`${backup}.sha256`, { force: true }); rmSync(pass, { force: true });
process.exit(failures ? 1 : 0);
