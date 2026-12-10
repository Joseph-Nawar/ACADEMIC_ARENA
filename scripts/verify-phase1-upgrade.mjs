#!/usr/bin/env node
// Populated-database upgrade drill (local, fictional data only): merged Phase 1A-1 baseline -> full Phase 1.
//   npx supabase db reset --local --version 202612090001      # baseline schema (+ seed)
//   node scripts/verify-phase1-upgrade.mjs                      # seeds, snapshots, upgrades, compares, probes
// Compares row counts and SHA-256 hashes of every baseline table (baseline columns only), behavioural outputs of the
// existing public functions, real Auth sign-in before and after, and then proves that nothing historical is
// celebrated when the recognition flags are later switched on for a test and switched back off.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
const run = (args) => execFileSync("npx", ["--no-install", "supabase", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const env = Object.fromEntries(run(["status", "--env", "--output-format", "text"]).split("\n").map((l) => l.match(/^([A-Z_]+)=(["']?)(.*)\2$/u)).filter(Boolean).map((m) => [m[1], m[3]]));
if (!/@127\.0\.0\.1:/u.test(env.DB_URL || "")) throw new Error("Refusing a non-local database.");
const psql = (sql) => execFileSync("psql", [env.DB_URL, "-v", "ON_ERROR_STOP=1", "-At", "-q", "-F", "\t"], { input: sql, encoding: "utf8" }).trim();
const lines = (sql) => psql(sql).split("\n").filter(Boolean);
let failures = 0;
const check = (ok, label, detail = "") => { console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); if (!ok) failures += 1; };
const sha = (rows) => createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16);

if (psql("select count(*) from information_schema.tables where table_schema='app_private' and table_name='recognition_config'") !== "0") {
  throw new Error("The recognition migrations are already applied; reset to 202612090001 first.");
}

// ---- 1. Seed a realistic fictional baseline ----
psql(`
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
select ('10000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fictional-up' || n || '@example.test', extensions.crypt('fictional-upgrade-pass-' || n, extensions.gen_salt('bf')), now(), '{}', '{}', now(), now(), false, false, '', '', '', '', '', '', '', ''
from generate_series(1, 14) as n;
insert into app_private.accounts (id, provider_user_id, status, force_password_change, public_display_name)
select ('20000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, ('10000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'active', false, 'Fictional Upgrade ' || n
from generate_series(1, 14) as n;
insert into app_private.account_role_grants (account_id, role_name)
select ('20000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, case when n = 1 then 'admin' when n = 2 then 'moderator' else 'student' end from generate_series(1, 14) as n;
update app_private.student_feature_controls set student_sign_in = true, avatar_personalization = true, cosmetic_rewards = true, character_studio_v2 = true;
insert into public.student_avatar_configs (account_id, character_key, family, tone, badge, show_on_campus_wins)
select ('20000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, (array['mariam','omar','amara','zein'])[1 + n % 4], 'cartoon3d', 'coral', '★', n % 2 = 0 from generate_series(3, 12) as n;
insert into app_private.reward_periods (id, period_key, source_kind, label, created_at) values
  ('51000000-0000-4000-8000-000000000101', '2026-27:week-1', 'academic_rank', 'Week 1', now() - interval '60 days'),
  ('51000000-0000-4000-8000-000000000102', '2026-27:week-2', 'academic_rank', 'Week 2', now() - interval '53 days'),
  ('51000000-0000-4000-8000-000000000103', '2026-27:week-3', 'academic_rank', 'Week 3', now() - interval '46 days');
insert into public.published_leaderboard_snapshots (id, version_number, academic_year, release_label, board_format, published_at, first_published_at, is_current, board_count, row_count) values
  ('52000000-0000-4000-8000-000000000101', 98101, '2026-27', 'Week 1', 'level_only', now() - interval '60 days', now() - interval '60 days', false, 1, 6),
  ('52000000-0000-4000-8000-000000000102', 98102, '2026-27', 'Week 2', 'level_only', now() - interval '53 days', now() - interval '53 days', false, 1, 6),
  ('52000000-0000-4000-8000-000000000103', 98103, '2026-27', 'Week 3', 'level_only', now() - interval '46 days', now() - interval '46 days', true, 1, 6);
insert into public.published_level_rows (snapshot_id, level, position, public_name)
select s.id, 4, p, 'Upgrade ' || p from public.published_leaderboard_snapshots as s, generate_series(1, 6) as p where s.version_number between 98100 and 98200;
insert into app_private.published_level_row_links (snapshot_id, level, position, account_id)
select s.id, 4, p, ('20000000-0000-4000-8000-0000000001' || lpad((2 + p)::text, 2, '0'))::uuid from public.published_leaderboard_snapshots as s, generate_series(1, 3) as p where s.version_number between 98100 and 98200;
insert into app_private.reward_period_snapshots (snapshot_id, period_id)
select ('52000000-0000-4000-8000-000000000' || n)::uuid, ('51000000-0000-4000-8000-000000000' || n)::uuid from unnest(array['101','102','103']) as n;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at)
select ('20000000-0000-4000-8000-0000000001' || lpad((2 + p)::text, 2, '0'))::uuid, case when p = 1 then 'champion' else 'podium' end, ('51000000-0000-4000-8000-000000000' || w)::uuid, 4, p, 98000 + w::int, now() - interval '40 days'
from unnest(array['101','102','103']) as w, generate_series(1, 3) as p;
insert into app_private.cosmetic_entitlements (account_id, collection_key, period_id, evidence_level, evidence_position, evidence_version, granted_at, revoked_at, revoke_reason)
values ('20000000-0000-4000-8000-000000000110', 'podium', '51000000-0000-4000-8000-000000000101', 4, 3, 98101, now() - interval '55 days', now() - interval '50 days', 'result_corrected');
insert into app_private.reward_events (period_id, event_kind, reason_code) values
  ('51000000-0000-4000-8000-000000000101', 'processed', 'v98101-grant-g1-r3'), ('51000000-0000-4000-8000-000000000102', 'processed', 'v98102-grant-g1-r3'), ('51000000-0000-4000-8000-000000000103', 'processed', 'v98103-grant-g1-r3');
insert into app_private.campus_wins_submissions (id, owner_account_id, template_key, status, created_at, public_author_name, approved_avatar_key, approved_avatar_family, moderated_at) values
  ('30000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000103', 'top3',     'pending',  now() - interval '1 day', null, null, null, null),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000104', 'workshop', 'approved', now() - interval '20 days', 'Fictional Upgrade 4', 'amara', 'cartoon3d', now() - interval '19 days'),
  ('30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000105', 'project',  'approved', now() - interval '15 days', 'Fictional Upgrade 5', 'omar', 'cartoon3d', now() - interval '14 days'),
  ('30000000-0000-4000-8000-000000000104', '20000000-0000-4000-8000-000000000106', 'helped',   'hidden',   now() - interval '12 days', 'Fictional Upgrade 6', 'zein', 'cartoon3d', now() - interval '11 days'),
  ('30000000-0000-4000-8000-000000000105', '20000000-0000-4000-8000-000000000107', 'top3',     'rejected', now() - interval '10 days', null, null, null, now() - interval '9 days'),
  ('30000000-0000-4000-8000-000000000106', '20000000-0000-4000-8000-000000000108', 'helped',   'removed',  now() - interval '9 days', 'Fictional Upgrade 8', 'mariam', 'cartoon3d', now() - interval '8 days');
insert into public.campus_wins_public (post_id, template_key, public_author_name, avatar_key, avatar_family, published_at, heart_count, clap_count, fire_count) values
  ('30000000-0000-4000-8000-000000000102', 'workshop', 'Fictional Upgrade 4', 'amara', 'cartoon3d', now() - interval '19 days', 1, 0, 1),
  ('30000000-0000-4000-8000-000000000103', 'project',  'Fictional Upgrade 5', 'omar', 'cartoon3d', now() - interval '14 days', 0, 1, 0);
insert into app_private.campus_wins_reactions (post_id, owner_account_id, reaction_key) values
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000105', 'heart'),
  ('30000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000106', 'fire'),
  ('30000000-0000-4000-8000-000000000103', '20000000-0000-4000-8000-000000000104', 'clap');
insert into app_private.audit_events (actor_account_id, target_account_id, action_key, reason_code)
values ('20000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000104', 'campus_wins.approve', 'fictional'),
       ('20000000-0000-4000-8000-000000000102', '20000000-0000-4000-8000-000000000106', 'campus_wins.hide', 'fictional');
commit;
`);

// ---- 2. Snapshot every baseline table (baseline columns only) ----
const TABLES = ["app_private.accounts", "app_private.account_role_grants", "app_private.identity_mappings", "app_private.audit_events",
  "app_private.campus_wins_reactions", "app_private.campus_wins_submissions", "app_private.cosmetic_entitlements", "app_private.reward_events",
  "app_private.reward_periods", "app_private.reward_period_snapshots", "app_private.published_level_row_links", "app_private.published_level_row_artwork",
  "app_private.student_feature_controls", "app_private.feature_flags", "app_private.feature_flag_dependencies", "app_private.role_permissions",
  "app_private.runtime_controls", "app_private.cosmetic_collections", "app_private.rank_reward_rules", "app_private.character_v2_fields", "app_private.character_v2_values",
  "public.campus_wins_public", "public.published_leaderboard_snapshots", "public.published_level_rows", "public.published_leaderboard_rows", "public.student_avatar_configs", "auth.users"];
const ENCODED = new Set(["auth.users"]); // hash only the identity columns; GoTrue owns the rest
const columns = {};
const snapshot = () => Object.fromEntries(TABLES.map((table) => {
  if (!columns[table]) {
    const [schema, name] = table.split(".");
    const all = lines(`select column_name from information_schema.columns where table_schema='${schema}' and table_name='${name}' order by ordinal_position`);
    columns[table] = ENCODED.has(table) ? ["id", "email", "encrypted_password", "email_confirmed_at"] : all;
  }
  const cols = columns[table].map((c) => `"${c}"`).join(", ");
  return [table, lines(`select row(${cols})::text from ${table} order by 1`)];
}));
const behaviour = () => ({
  feedV2: sha(lines("select row_to_json(f)::text from public.public_campus_wins_v2(array['top3','workshop','project','helped']) f order by 1")),
  featureState: lines("select public.public_feature_state_v2()::text").join(""),
  levelRows: sha(lines("select snapshot_id||':'||level||':'||position||':'||public_name from public.published_level_rows order by 1")),
});
const apiUrl = env.API_URL;
const signIn = async (n) => {
  const response = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: env.ANON_KEY, "content-type": "application/json" }, body: JSON.stringify({ email: `fictional-up${n}@example.test`, password: `fictional-upgrade-pass-${n}` }) });
  const body = await response.json();
  return { status: response.status, user: body.user?.id };
};

const before = snapshot();
const behaviourBefore = behaviour();
const authBefore = [await signIn(1), await signIn(5)];
const counts = Object.fromEntries(Object.entries(before).map(([t, rows]) => [t, rows.length]));
console.log("baseline rows:", JSON.stringify(counts));
check(authBefore.every((a) => a.status === 200), "baseline Auth sign-in works for the fictional admin and a student");

// ---- 3. Upgrade to the complete Phase 1 schema ----
console.log(run(["migration", "up", "--local"]).trim().split("\n").slice(-6).join("\n"));
const after = snapshot();
const behaviourAfter = behaviour();
const authAfter = [await signIn(1), await signIn(5)];

for (const table of TABLES) {
  const b = before[table], a = new Set(after[table]);
  const missing = b.filter((row) => !a.has(row));
  const additive = !["app_private.feature_flags", "app_private.feature_flag_dependencies", "app_private.role_permissions", "app_private.runtime_controls", "app_private.audit_events"].includes(table);
  const ok = missing.length === 0 && (!additive || after[table].length === b.length);
  check(ok, `${table}: ${b.length} rows, hash ${sha(b)}`, ok ? (after[table].length > b.length ? `+${after[table].length - b.length} migration-seeded rows` : "identical") : `${missing.length} rows changed or lost`);
}
check(JSON.stringify(behaviourBefore) === JSON.stringify(behaviourAfter), "public feed (v2), feature state and leaderboard rows give identical output", JSON.stringify(behaviourAfter.featureState).slice(0, 80));
check(authAfter.every((a, i) => a.status === 200 && a.user === authBefore[i].user), "Auth sign-in after the upgrade returns the same users");

// ---- 4. Disabled defaults and nothing historical published ----
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", "every feature flag is still disabled");
const newFlags = lines("select flag_key from app_private.feature_flags order by 1");
console.log("flags:", newFlags.join(", "));
const NEW = ["app_private.recognition_config", "app_private.recognition_status", "app_private.achievements", "app_private.notifications", "app_private.student_recognition_settings",
  "app_private.recognition_work", "app_private.recognition_allowances", "app_private.celebration_invitations", "app_private.reaction_ledger", "app_private.engagement_weeks", "app_private.engagement_visits"];
for (const table of NEW) {
  const exists = psql(`select to_regclass('${table}') is not null`) === "t";
  if (!exists) { console.log(`     (${table} not present under that name; skipped)`); continue; }
  const n = Number(psql(`select count(*) from ${table}`));
  check(table.endsWith("recognition_config") || table.endsWith("recognition_status") ? n <= 1 : n === 0, `${table} holds ${n} rows after the upgrade`);
}
check(psql("select count(*) from public.campus_wins_public where post_id not in ('30000000-0000-4000-8000-000000000102','30000000-0000-4000-8000-000000000103')") === "0", "no celebration post was published by the upgrade");
check(psql("select count(*) from app_private.campus_wins_submissions where source_kind <> 'student'") === "0", "every historical post is still a student post");

// ---- 5. Switching recognition on later must not celebrate this history ----
const probe = lines(`
begin;
select app_private.operator_set_feature_flag(f, true) from unnest(array['recognition_intake','auto_celebrations','notifications','achievement_notifications','celebration_popups']) f;
insert into app_private.student_recognition_settings (account_id, auto_celebrate, consented_at)
select account_id, true, now() from app_private.account_role_grants where role_name = 'student';
select 'synced', (app_private.sync_recognition(200))::text;
select 'public_system_posts', count(*) from app_private.campus_wins_submissions where source_kind <> 'student';
select 'visible_celebrations', count(*) from app_private.visible_campus_wins where source_kind <> 'student';
select 'notifications', count(*) from app_private.notifications;
select 'celebration_feed_rows', count(*) from public.public_campus_wins_v3(null, 'system', null, null, null, null, null, 50);
rollback;`);
console.log(probe.join("\n"));
const val = (key) => Number((probe.find((l) => l.startsWith(`${key}\t`)) || "").split("\t")[1]);
check(val("visible_celebrations") === 0 && val("celebration_feed_rows") === 0, "with recognition switched on (flags + consent) and no cutoff, no historical celebration becomes visible");
check(val("notifications") === 0, "and no notification is created for historical achievements", `${val("notifications")} notifications`);
check(psql("select count(*) from app_private.feature_flags where enabled") === "0", "the probe was rolled back; flags are off again");

console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nUpgrade drill passed.");
process.exit(failures ? 1 : 0);
