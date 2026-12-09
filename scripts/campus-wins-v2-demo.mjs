// Local-only synthetic demo of Campus Wins V2 using the REAL implementation: production build, Pages
// Functions, local Supabase, fictional accounts, V2 flags switched on in THIS local database only.
// Never hosted; refuses anything but a loopback stack. Usage:
//   npm run supabase:start && npm run supabase:reset
//   node scripts/campus-wins-v2-demo.mjs /absolute/path/outside/repo/credentials.json
// After code changes, restart ONLY the server (the seeded fictional data and the credentials file are kept):
//   node scripts/campus-wins-v2-demo.mjs /absolute/path/outside/repo/credentials.json --serve-only
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const output = process.argv[2];
if (!output || path.resolve(output).startsWith(root)) {
  console.error("Pass a credentials file path outside the repository.");
  process.exit(2);
}
const statusText = execFileSync("npx", ["--no-install", "supabase", "status", "--env", "--output-format", "text"], { cwd: root, encoding: "utf8" });
const status = Object.fromEntries(statusText.split("\n").map((line) => line.match(/^([A-Z_]+)=(["']?)(.*)\2$/u)).filter(Boolean).map((m) => [m[1], m[3]]));
const apiUrl = status.API_URL;
if (!apiUrl || !/^http:\/\/127\.0\.0\.1:/u.test(apiUrl)) throw new Error("Local Supabase is not running on loopback.");
const serveOnly = process.argv[3] === "--serve-only";
const key = () => randomBytes(32).toString("base64url");
const sql = (statement) => {
  try {
    return execFileSync("npx", ["--no-install", "supabase", "db", "query", "--local", statement], { cwd: root, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  } catch (error) {
    throw new Error(`local SQL failed: ${`${error.stderr || ""}${error.stdout || ""}`.trim().slice(-700)}`);
  }
};

async function account(label, role, publicName) {
  const email = `${label}-${randomUUID().slice(0, 8)}@academic-arena.test`;
  const password = `${randomBytes(18).toString("base64url")}Aa1!`;
  const response = await fetch(`${apiUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!response.ok) throw new Error(`fixture user creation failed: ${response.status}`);
  const user = await response.json();
  const accountId = randomUUID();
  const username = `${label}.${randomUUID().slice(0, 4)}`;
  sql(`insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name) values ('${accountId}', '${user.id}', 'active', false, ${publicName ? `'${publicName}'` : "null"})`);
  sql(`insert into app_private.identity_mappings (account_id, username_normalized, provider_email) values ('${accountId}', '${username}', '${email}')`);
  sql(`insert into app_private.account_role_grants (account_id, role_name) values ('${accountId}', '${role}')`);
  return { role, username, password, accountId, publicName };
}

if (!serveOnly) {
const names = ["Laila Farouk", "Karim Saad", "Mona Adel", "Omar Nabil", "Salma Hany", "Youssef Tarek", "Nour Hassan", "Hana Samir",
  "Tamer Gaber", "Dalia Fouad", "Ziad Mansour", "Rana Wahba"];
const accounts = [await account("demo-admin", "admin"), await account("demo-mod", "moderator")];
for (const name of names) accounts.push(await account("demo-student", "student", name));
const students = accounts.filter((entry) => entry.role === "student").map((entry) => entry.accountId);
const list = (indexes) => indexes.map((i) => `'${students[i]}'`).join(", ");

// One transaction of fictional history. Periods: "Week 12" (new), "Week 11" (new), "Week 3" (historical).
sql(`
do $demo$ begin
update app_private.student_feature_controls set student_sign_in = true, cosmetic_rewards = true, avatar_personalization = true;
perform app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake','notifications','achievement_notifications','auto_celebrations','celebration_popups','home_wins_preview']) as f;
perform app_private.operator_set_celebration_cutoff(now() - interval '45 minutes');
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values
  ('51000000-0000-4000-8000-000000000012', '2026-27:week-12', 'academic_rank', 'Week 12', clock_timestamp()),
  ('51000000-0000-4000-8000-000000000011', '2026-27:week-11', 'academic_rank', 'Week 11', clock_timestamp() - interval '10 minutes'),
  ('51000000-0000-4000-8000-000000000003', '2026-27:week-3', 'academic_rank', 'Week 3', now() - interval '3 days');
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count) values
  ('52000000-0000-4000-8000-000000000012', 99012, '2026-27', 'Week 12', 'level_only', now(), now(), false, 1, 10),
  ('52000000-0000-4000-8000-000000000011', 99011, '2026-27', 'Week 11', 'level_only', now(), now(), false, 1, 10),
  ('52000000-0000-4000-8000-000000000003', 99003, '2026-27', 'Week 3', 'level_only', now(), now(), false, 1, 10);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select s.id, 4, p, 'Demo ' || p from public.published_leaderboard_snapshots as s, generate_series(1, 4) as p where s.version_number between 99000 and 99100;
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select '52000000-0000-4000-8000-000000000012', l, p, 'Demo level ' || l || ' ' || p from generate_series(5, 6) as l, generate_series(1, 3) as p;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id) values
  ('52000000-0000-4000-8000-000000000012', 4, 1, '${students[0]}'), ('52000000-0000-4000-8000-000000000012', 4, 2, '${students[1]}'),
  ('52000000-0000-4000-8000-000000000012', 4, 3, '${students[2]}'), ('52000000-0000-4000-8000-000000000012', 4, 4, '${students[3]}'),
  ('52000000-0000-4000-8000-000000000012', 5, 1, '${students[8]}'), ('52000000-0000-4000-8000-000000000012', 5, 2, '${students[9]}'),
  ('52000000-0000-4000-8000-000000000012', 5, 3, '${students[10]}'), ('52000000-0000-4000-8000-000000000012', 6, 1, '${students[11]}'), ('52000000-0000-4000-8000-000000000012', 6, 2, '${students[6]}'),
  ('52000000-0000-4000-8000-000000000011', 4, 1, '${students[1]}'), ('52000000-0000-4000-8000-000000000011', 4, 2, '${students[0]}'),
  ('52000000-0000-4000-8000-000000000003', 4, 1, '${students[2]}');
insert into app_private.reward_period_snapshots (snapshot_id, period_id)
select ('52000000-0000-4000-8000-0000000000' || lpad(p::text, 2, '0'))::uuid, ('51000000-0000-4000-8000-0000000000' || lpad(p::text, 2, '0'))::uuid from unnest(array[12, 11, 3]) as p;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at) values
  ('${students[0]}', 'champion', '51000000-0000-4000-8000-000000000012', 4, 1, 99012, now()),
  ('${students[1]}', 'podium',   '51000000-0000-4000-8000-000000000012', 4, 2, 99012, now()),
  ('${students[2]}', 'podium',   '51000000-0000-4000-8000-000000000012', 4, 3, 99012, now()),
  ('${students[3]}', 'elite',    '51000000-0000-4000-8000-000000000012', 4, 4, 99012, now()),
  ('${students[8]}', 'champion', '51000000-0000-4000-8000-000000000012', 5, 1, 99012, now()),
  ('${students[9]}', 'podium',   '51000000-0000-4000-8000-000000000012', 5, 2, 99012, now()),
  ('${students[10]}', 'podium',  '51000000-0000-4000-8000-000000000012', 5, 3, 99012, now()),
  ('${students[11]}', 'champion', '51000000-0000-4000-8000-000000000012', 6, 1, 99012, now()),
  ('${students[6]}', 'podium',   '51000000-0000-4000-8000-000000000012', 6, 2, 99012, now()),
  ('${students[1]}', 'champion', '51000000-0000-4000-8000-000000000011', 4, 1, 99011, now()),
  ('${students[0]}', 'podium',   '51000000-0000-4000-8000-000000000011', 4, 2, 99011, now()),
  ('${students[2]}', 'champion', '51000000-0000-4000-8000-000000000003', 4, 1, 99003, now());
insert into app_private.reward_events (period_id, event_kind, reason_code) values
  ('51000000-0000-4000-8000-000000000012', 'processed', 'v99012-grant-g1-r4'),
  ('51000000-0000-4000-8000-000000000011', 'processed', 'v99011-grant-g1-r2'),
  ('51000000-0000-4000-8000-000000000003', 'processed', 'v99003-grant-g1-r1');
-- Consent: students 0-2 opted in an hour ago; student 3 has not (awaiting consent, invitation shown).
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at)
select a, true, now() - interval '1 hour' from unnest(array[${list([0, 1, 2, 8, 9, 10, 11])}]::uuid[]) as a;
-- Character Studio consent is SEPARATE: students 0, 1, 8, 9 share their look on Campus Wins; 2 and 11 have a look but keep it private (neutral figure); 10 has none.
insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_campus_wins) values
  ('${students[0]}', 'mariam', 'cartoon3d', 'coral', '★', true), ('${students[1]}', 'omar', 'cartoon3d', 'gold', '⚡', true),
  ('${students[8]}', 'youssef', 'cartoon3d', 'mint', '✦', true), ('${students[9]}', 'amara', 'cartoon3d', 'lilac', '♥', true),
  ('${students[2]}', 'tariq', 'cartoon3d', 'blue', '★', false), ('${students[11]}', 'habiba2', 'cartoon3d', 'paper', '✦', false),
  ('${students[4]}', 'amara', 'cartoon3d', 'mint', '✦', true), ('${students[5]}', 'omar', 'cartoon3d', 'coral', '⚡', true);
-- Two ordinary student wins (approved, with looks) from students 4 and 5, with a few reactions.
insert into app_private.campus_wins_submissions (owner_account_id, template_key, status, moderated_at, public_author_name, approved_avatar_key, approved_avatar_family)
values ('${students[4]}', 'workshop', 'approved', now() - interval '20 minutes', 'Salma Hany', 'amara', 'cartoon3d'),
       ('${students[5]}', 'project', 'approved', now() - interval '5 minutes', 'Youssef Tarek', 'omar', 'cartoon3d');
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at, heart_count, clap_count, fire_count)
select id, template_key, public_author_name, approved_avatar_key, approved_avatar_family, moderated_at, 2, 1, 1 from app_private.campus_wins_submissions where owner_account_id in (${list([4, 5])});
perform app_private.sync_recognition(200);
end $demo$`);
writeFileSync(output, JSON.stringify(accounts.map(({ role, username, password, publicName }) => ({ role, username, password, publicName })), null, 2), { mode: 0o600 });
console.log(`Fictional demo credentials written to ${output}`);
console.log("Students 1-3 and 9-12 opted in (public celebrations; 1, 2, 9, 10 also share their character, 3 and 12 keep it private, 11 has none); student 4 earned Elite (private notice only) and student 7 earned a Podium without consent (private notice + invitation); students 5-6 have ordinary wins.");

}
else if (!existsSync(output)) throw new Error("--serve-only needs the credentials file from the first run.");
execFileSync("npm", ["run", "build:production"], { cwd: root, stdio: "ignore" });
const devVars = path.join(root, ".dev.vars");
if (existsSync(devVars)) throw new Error(".dev.vars already exists; refusing to overwrite it.");
writeFileSync(devVars, [
  `SUPABASE_URL=${apiUrl}`, `SUPABASE_ANON_KEY=${status.ANON_KEY}`, `SUPABASE_SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`,
  `SESSION_JWE_KEY=${key()}`, `RATE_LIMIT_HMAC_KEY=${key()}`, "ENVIRONMENT=test", "",
].join("\n"), { mode: 0o600 });
const child = spawn("npx", ["--no-install", "wrangler", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", "8789"], { cwd: root, stdio: "ignore" });
const cleanup = () => { rmSync(devVars, { force: true }); child.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
console.log("Campus Wins V2 demo: http://127.0.0.1:8789 (Ctrl+C to stop)");
