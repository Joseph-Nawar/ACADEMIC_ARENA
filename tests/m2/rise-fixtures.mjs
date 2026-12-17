// Fictional Rise data set up directly in the local database (never hosted).
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";

export const databaseUrl = process.env.AA_SUPABASE_DB_URL ?? "";
assert.ok(/@(127\.0\.0\.1|\[::1\])/u.test(databaseUrl), "a loopback database URL is required");

const args = [databaseUrl, "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-At", "-q"];

export const psql = (sql) => execFileSync("psql", args, { input: sql, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] }).trim();

// Never rejects: resolves { ok, out, code } so races can be asserted.
export const psqlAsync = (sql) => new Promise((resolve) => {
  const child = execFile("psql", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
    resolve({ ok: !error, out: stdout.trim(), code: /ERROR:\s+([0-9A-Z]{5})/u.exec(stderr)?.[1] ?? null, stderr }));
  child.stdin.end(sql);
});

export const literal = (value) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  assert.ok(!text.includes("$v$"));
  return `$v$${text}$v$`;
};

export const asUser = (account, aal = "aal2") =>
  `select set_config('request.jwt.claims', ${literal({ sub: account.userId, role: "authenticated", aal })}, false) \\g /dev/null
   select set_config('request.jwt.claim.sub', '${account.userId}', false) \\g /dev/null
`;

export function createAccounts(prefix, roles) {
  const accounts = roles.map((role, i) => ({ role, userId: randomUUID(), id: randomUUID(), username: `${prefix}-${i + 1}` }));
  psql(`
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
    select (a ->> 'userId')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', (a ->> 'username') || '@example.test', '', now(), '{}', '{}', now(), now(), false, false
    from jsonb_array_elements(${literal(accounts)}::jsonb) a;
    insert into app_private.accounts (id, provider_user_id, status, force_password_change)
    select (a ->> 'id')::uuid, (a ->> 'userId')::uuid, 'active', false from jsonb_array_elements(${literal(accounts)}::jsonb) a;
    insert into app_private.identity_mappings (account_id, username_normalized, provider_email)
    select (a ->> 'id')::uuid, a ->> 'username', (a ->> 'username') || '@example.test' from jsonb_array_elements(${literal(accounts)}::jsonb) a;
    insert into app_private.account_role_grants (account_id, role_name)
    select (a ->> 'id')::uuid, a ->> 'role' from jsonb_array_elements(${literal(accounts)}::jsonb) a;`);
  return accounts;
}

export function setRiseFlags(on) {
  const order = ["rise_import", "rise_progression", "rise_rewards", "rise_student_view", "rise_notifications"];
  psql(order.map((flag) => `select app_private.operator_set_feature_flag('${flag}', ${on}) \\g /dev/null`).join("\n"));
}

export const sha = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

export const previewSql = (season, kind, rows) =>
  `select public.rise_preview_import('${season}', '${kind}', 'patch', null, '${sha(rows)}', ${literal(rows)}::jsonb) ->> 'previewId';`;

export function importRows(staff, season, kind, rows, { ack = 0, reason = null } = {}) {
  const preview = JSON.parse(psql(`${asUser(staff)} select public.rise_preview_import('${season}', '${kind}', 'patch', null, '${sha(rows)}', ${literal(rows)}::jsonb);`));
  assert.equal(preview.errorCount, 0, JSON.stringify(preview.errors));
  return JSON.parse(psql(`${asUser(staff)} select public.rise_commit_import('${preview.previewId}', ${ack}, ${reason ? `'${reason}'` : "null"});`));
}

export const weeksJson = (count) => Array.from({ length: count }, (_, i) => ({ week: i + 1, teaching: true, opportunities: ["quiz", "workshop"] }));

// An open synthetic weekly-contract season with a roster of `students`.
export function openWeeklySeason(admin, students, { key, weeks = 10 }) {
  const season = psql(`${asUser(admin)} select public.rise_create_season('${key}', 'Fictional ${key}', 'weekly', true, ${literal(weeksJson(weeks))}::jsonb);`);
  importRows(admin, season, "roster", students.map((student) => ({ season_id: key, student_ref: `ref-${student.username}`, username: student.username, from_week: "1", to_week: "" })));
  psql(`${asUser(admin)} select public.rise_set_season_status('${season}', null, 'open');`);
  return season;
}

export const weeklyRow = (key, student, week, attended, eligible = 5, reason = "") => ({
  season_id: key, teaching_week: String(week), student_ref: `ref-${student.username}`, attended_count: String(attended),
  eligible_count: String(eligible), excused_count: "0", cancelled_count: "0", completeness: "complete", correction_reason: reason,
});

export function closeSeason(admin, season) {
  for (let i = 0; i < 100; i += 1) if (psql(`${asUser(admin)} select public.rise_process_season('${season}');`) === "0") break;
  psql(`${asUser(admin)} select public.rise_set_season_status('${season}', null, 'closed');`);
}
