// Local-only walkthrough of Arena: Rise: the production build, the real Pages
// Functions and the isolated Rise database stack, seeded with fictional
// accounts and participation. Loopback only; never a hosted project.
//
//   node scripts/rise-stack.mjs reset
//   node scripts/rise-preview.mjs /absolute/path/outside/the/repo/credentials.json
//
// Ctrl+C stops the server. `node scripts/rise-stack.mjs reset` starts over.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env as stackEnv, sync } from "./rise-stack.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = process.argv[2];
const port = Number(process.env.AA_RISE_PREVIEW_PORT ?? 8790);
if (!output || !path.isAbsolute(output) || path.resolve(output).startsWith(root)) {
  console.error("Pass an absolute credentials file path outside the repository.");
  process.exit(2);
}
sync();
const status = Object.fromEntries(execFileSync("npx", ["--no-install", "supabase", "status", "--env", "--output-format", "text"], { cwd: root, env: stackEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  .split("\n").map((line) => line.match(/^([A-Z_]+)=(["']?)(.*)\2$/u)).filter(Boolean).map((match) => [match[1], match[3]]));
if (!/^http:\/\/127\.0\.0\.1:55321$/u.test(status.API_URL ?? "")) throw new Error("The isolated Rise stack is not running: node scripts/rise-stack.mjs reset");
process.env.AA_SUPABASE_DB_URL = status.DB_URL;
const { psql, asUser, setRiseFlags, importRows, weeksJson, weeklyRow, closeSeason } = await import("../tests/m2/rise-fixtures.mjs");

// ---------- accounts with real local sign-ins ----------
async function account(username, role, publicName = null) {
  const email = `${username}@academic-arena.test`;
  const password = `${randomBytes(12).toString("base64url")}Aa1!`;
  const response = await fetch(`${status.API_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!response.ok) throw new Error(`Fictional user creation failed (${response.status}). Run "node scripts/rise-stack.mjs reset" first.`);
  const user = await response.json();
  const id = randomUUID();
  psql(`insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
          values ('${id}', '${user.id}', 'active', false, ${publicName ? `'${publicName}'` : "null"});
        insert into app_private.identity_mappings (account_id, username_normalized, provider_email) values ('${id}', '${username}', '${email}');
        insert into app_private.account_role_grants (account_id, role_name) values ('${id}', '${role}');`);
  return { id, userId: user.id, username, role, password };
}

const admin = await account("demo.staff", "admin");
const PEOPLE = [
  ["layla", "Laila Farouk", "Partway: several rewards, unseen reveals, one finished season"],
  ["omar", "Omar Adel", "New student: nothing recorded yet"],
  ["sami", "Sami Nabil", "Season complete: all ten rewards"],
  ["nour", "Nour Hany", "Joined late (week 5)"],
  ["karim", "Karim Saad", "Came back after missing three weeks"],
  ["hana", "Hana Magdy", "One fully excused week"],
];
const students = {};
for (const [key, name] of PEOPLE) students[key] = await account(`demo.${key}`, "student", name);

psql(`select app_private.operator_set_student_feature('student_sign_in', true);
      select app_private.operator_set_student_feature('avatar_personalization', true);
      select app_private.operator_set_student_feature('character_studio_v2', true);
      update app_private.runtime_controls set allow_fictional_account_lifecycle = true where singleton;`);
setRiseFlags(true);

// ---------- seasons ----------
const roster = (key, entries) => entries.map(([student, from = 1]) => ({ season_id: key, student_ref: `ref-${student.username}`, username: student.username, from_week: String(from), to_week: "" }));
function season(key, title, entries, weeks) {
  const id = psql(`${asUser(admin)} select public.rise_create_season('${key}', '${title}', 'weekly', true, '${JSON.stringify(weeksJson(weeks))}'::jsonb);`);
  importRows(admin, id, "roster", roster(key, entries));
  psql(`${asUser(admin)} select public.rise_set_season_status('${id}', null, 'open');`);
  return id;
}
// pattern: one character per week. f = attended and quiz, F = attended, quiz and
// workshop, m = missed, e = fully excused, . = no record yet.
function record(id, key, student, pattern) {
  const weekly = [];
  const activities = [];
  [...pattern].forEach((mark, index) => {
    const week = index + 1;
    if (mark === ".") return;
    const row = weeklyRow(key, student, week, mark === "m" ? 1 : mark === "e" ? 0 : 5, mark === "e" ? 0 : 5);
    if (mark === "e") row.excused_count = "5";
    weekly.push(row);
    for (const kind of mark === "F" ? ["quiz", "workshop"] : mark === "f" ? ["quiz"] : []) {
      activities.push({ season_id: key, teaching_week: String(week), activity_id: `${kind}-${week}`, kind, student_ref: row.student_ref, status: "verified", correction_reason: "" });
    }
  });
  if (weekly.length) importRows(admin, id, "weekly", weekly);
  if (activities.length) importRows(admin, id, "activities", activities);
}
function finalise(id, upTo) {
  for (let week = 1; week <= upTo; week += 1) {
    const readiness = JSON.parse(psql(`${asUser(admin)} select public.rise_week_readiness('${id}', ${week});`));
    psql(`${asUser(admin)} select public.rise_finalize_week('${id}', ${readiness.revision}, ${week}, ${readiness.incomplete});`);
  }
}

// An earlier, finished season so the Collection has history.
const earlier = season("first-steps", "First Steps", [[students.layla]], 6);
record(earlier, "first-steps", students.layla, "ffmf..");
finalise(earlier, 4);
closeSeason(admin, earlier);
psql(`${asUser(admin)} select public.rise_set_season_status('${earlier}', null, 'archived');`);
psql("update app_private.rise_unlock_receipts set acknowledged_at = now() where acknowledged_at is null;");

const ascent = season("ascent", "Ascent", [[students.layla], [students.omar], [students.sami], [students.nour, 5], [students.karim], [students.hana]], 10);
record(ascent, "ascent", students.layla, "ffff");
record(ascent, "ascent", students.sami, "FFFFFFF");
record(ascent, "ascent", students.nour, "....fff");
record(ascent, "ascent", students.karim, "fffmmmf");
record(ascent, "ascent", students.hana, "ffeffff");
finalise(ascent, 7);
for (let i = 0; i < 20; i += 1) if (psql(`${asUser(admin)} select public.rise_process_season('${ascent}');`) === "0") break;

// ---------- the app ----------
execFileSync("npm", ["run", "build:production"], { cwd: root, stdio: "ignore" });
const devVars = path.join(root, ".dev.vars");
const marker = "# written by scripts/rise-preview.mjs";
if (existsSync(devVars) && !readFileSync(devVars, "utf8").startsWith(marker)) throw new Error(".dev.vars already exists; refusing to overwrite it.");
const key = () => randomBytes(32).toString("base64url");
writeFileSync(devVars, [marker, `SUPABASE_URL=${status.API_URL}`, `SUPABASE_ANON_KEY=${status.ANON_KEY}`, `SUPABASE_SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`,
  `SESSION_JWE_KEY=${key()}`, `RATE_LIMIT_HMAC_KEY=${key()}`, "ENVIRONMENT=test", ""].join("\n"), { mode: 0o600 });
writeFileSync(output, `${JSON.stringify({ url: `http://127.0.0.1:${port}`, note: "Fictional local accounts. Staff sign-in asks to set up an authenticator code.",
  accounts: [{ who: "Staff", username: admin.username, password: admin.password },
    ...PEOPLE.map(([name, , about]) => ({ who: about, username: students[name].username, password: students[name].password }))] }, null, 2)}\n`, { mode: 0o600 });
const child = spawn("npx", ["--no-install", "wrangler", "pages", "dev", "dist", "--ip", "127.0.0.1", "--port", String(port)], { cwd: root, stdio: "ignore" });
const cleanup = () => { rmSync(devVars, { force: true }); child.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
child.on("exit", cleanup);
// Give most students a saved character, through the same API the studio uses (Hana keeps none).
const url = `http://127.0.0.1:${port}`;
for (let i = 0; i < 120; i += 1) {
  if (await fetch(`${url}/api/features`).then((r) => r.ok, () => false)) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
for (const [name, base] of [["layla", "salwa"], ["omar", "omar"], ["sami", "sara"], ["nour", "nour2"], ["karim", "tariq"]]) {
  const login = await fetch(`${url}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: JSON.stringify({ username: students[name].username, password: students[name].password }) });
  const session = await login.json().catch(() => ({}));
  const saved = await fetch(`${url}/api/me/avatar`, { method: "PUT", headers: { "Content-Type": "application/json", Origin: url, Cookie: (login.headers.get("set-cookie") ?? "").split(";")[0], "X-CSRF-Token": session.csrfToken ?? "" },
    body: JSON.stringify({ avatar: { base, style: "cartoon3d", tone: "mint", badge: "" } }) });
  if (!saved.ok) console.warn(`(No saved character for ${name}: ${login.status}/${saved.status}.)`);
}
console.log(`Arena: Rise preview: http://127.0.0.1:${port}  (sign-ins written to ${output})`);
