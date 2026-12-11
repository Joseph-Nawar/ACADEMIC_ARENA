#!/usr/bin/env node
// Targeted mutation tests for the Campus Wins consent / visibility / authorization invariants.
// Each mutation weakens ONE rule inside a rolled-back transaction (the pgTAP file's own ROLLBACK reverts it, nothing
// persists) and the matching pgTAP file must then FAIL. A surviving mutation means the invariant is untested.
// Needs the local stack running:  npm run supabase:start && npm run supabase:reset && node scripts/mutation-tests.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const M = "supabase/migrations/";
const FILES = { core: "202612100001_recognition_core.sql", vis: "202612100002_recognition_visibility.sql", notif: "202612100003_notifications_and_celebration_effects.sql",
  feed: "202612100004_feed_v3_and_engagement.sql", r2a: "202612110001_composer_core.sql", r2b: "202612110002_staff_recognition.sql", r2c: "202612110003_prompts_feed_engagement.sql", rb: "202611270001_release_b_character_v2_and_rewards.sql" };
const T = { lifecycle: "supabase/tests/v24_recognition_hardening.test.sql", feed: "supabase/tests/v23_feed_v3_engagement.test.sql",
  composer: "supabase/tests/v26_composer_v2.test.sql", staffRec: "supabase/tests/v27_staff_recognition_prompts.test.sql", hardening: "supabase/tests/v29_release2_hardening.test.sql" };

const MUTATIONS = [
  { name: "an old allowance bypasses a withdrawal", file: "vis", fn: "app_private.recognition_has_allowance", old: "and allowance.created_at >= settings.consented_at", neu: "", test: "lifecycle" },
  { name: "re-consent restores earlier celebrations by itself", file: "vis", view: "app_private.visible_campus_wins", old: "(achievement.first_earned_at >= settings.consented_at\n       or app_private.recognition_has_allowance(account.id, achievement.id))", neu: "true", test: "lifecycle" },
  { name: "consent epoch is not moved forward on re-enable", file: "vis", fn: "public.save_my_recognition_settings", old: "consented_at = case when excluded.auto_celebrate then ts else app_private.student_recognition_settings.consented_at end", neu: "consented_at = app_private.student_recognition_settings.consented_at", test: "lifecycle" },
  { name: "read-time authority ignores a revoked or downgraded entitlement", file: "core", fn: "app_private.authoritative_tier", old: "tier.weight = least(entitled.weight, reference.weight)", neu: "tier.weight = entitled.weight", test: "lifecycle" },
  { name: "the notification reads stale state (no authoritative tier check)", file: "notif", fn: "app_private.notification_available", old: "app_private.authoritative_tier(a.account_id, a.period_id) is not null", neu: "true", test: "lifecycle" },
  { name: "a suspended reactor is counted", file: "notif", fn: "app_private.reaction_notice_count", old: "and reactor.status = 'active'", neu: "", test: "lifecycle" },
  { name: "an expired invitation can be accepted", file: "notif", fn: "public.accept_celebration_invitation", old: "or notice.expires_at <= pg_catalog.clock_timestamp()", neu: "", test: "lifecycle" },
  { name: "a celebration can be claimed by two sessions", file: "notif", fn: "public.claim_celebration", old: "and (n.celebration_claimed_at is null or n.celebration_claimed_at < pg_catalog.clock_timestamp() - interval '2 minutes')", neu: "", test: "lifecycle" },
  { name: "the visibility view skips the feature flag", file: "vis", view: "app_private.visible_campus_wins", old: "and (select app_private.feature_enabled('auto_celebrations'))", neu: "", test: "feed" },
  { name: "character consent is ignored on Campus Wins", file: "rb", fn: "app_private.public_character", old: "when 'campus_wins' then avatar.show_on_campus_wins", neu: "when 'campus_wins' then true", test: "feed" },
  { name: "staff engagement ignores its feature flag", file: "feed", fn: "public.staff_engagement_summary", old: "if not app_private.feature_enabled('engagement_metrics') then", neu: "if false then", test: "feed" },
  { name: "small groups are not suppressed", file: "feed", fn: "public.staff_engagement_summary", old: "case when stats.visitors between 1 and 4 then '<5' else stats.visitors::text end", neu: "stats.visitors::text", test: "feed" },
  { name: "weekly visitors are counted from daily hashes", file: "feed", fn: "public.staff_engagement_summary", old: "(select pg_catalog.count(distinct v.actor_hash) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as visitors", neu: "(select pg_catalog.count(*) from app_private.engagement_visits as v where v.week_start = wk.start and v.event = 'wins_view') as visitors", test: "feed" },
  { name: "digests are grouped by display label instead of period id", file: "feed", fn: "public.public_campus_wins_v3", old: "select 'digest'::text as kind, per.period_id as unit_id, per.latest as unit_time", neu: "select 'digest'::text as kind, (select x.period_id from per x order by x.period_id limit 1) as unit_id, per.latest as unit_time", test: "feed" },
  { name: "a celebration shows the character without consent (digest faces)", file: "feed", fn: "public.public_campus_wins_v3", old: "left join lateral app_private.public_character(top.owner_account_id, 'campus_wins') as face on true", neu: "left join lateral (select avatar.character_key as avatar_key, avatar.family as avatar_family, avatar.tone as avatar_tone, avatar.badge as avatar_badge, null::jsonb as character_v2 from public.student_avatar_configs avatar where avatar.account_id = top.owner_account_id) as face on true", test: "feed" },
  // Release 2
  { name: "the daily submission limit is not enforced", file: "r2a", fn: "public.submit_campus_win_v2", old: "if usage_row.daily_used >= config.manual_daily_limit then", neu: "if false then", test: "composer" },
  { name: "a second pending submission is accepted", file: "r2a", fn: "public.submit_campus_win_v2", old: "submission.status = 'pending' and submission.source_kind = 'student'", neu: "false", test: "composer" },
  { name: "an expired staff recognition can be accepted", file: "r2b", fn: "public.accept_staff_recognition", old: "or rec.expires_at <= pg_catalog.clock_timestamp()", neu: "", test: "staffRec" },
  { name: "another student can accept a staff recognition", file: "r2b", fn: "public.accept_staff_recognition", old: "where r.id = p_id and r.recipient_account_id = me for update", neu: "where r.id = p_id for update", test: "staffRec" },
  { name: "staff recognition posts stay public when the flag is off", file: "r2b", view: "app_private.visible_campus_wins", old: "where (select app_private.feature_enabled('staff_recognition'))\n  and exists", neu: "where true\n  and exists", test: "staffRec" },
  { name: "the recognition cooldown is measured from creation, not acceptance", file: "r2b", fn: "public.create_staff_recognition", old: "or (r.state in ('accepted', 'declined') and r.responded_at >", neu: "or (r.state in ('accepted', 'declined') and r.created_at >", test: "hardening" },
  { name: "a declined recognition can be re-sent at once", file: "r2b", fn: "public.create_staff_recognition", old: "r.state in ('accepted', 'declined') and r.responded_at", neu: "r.state = 'accepted' and r.responded_at", test: "hardening" },
  { name: "the seven-day invitation cap is not enforced", file: "r2b", fn: "public.create_staff_recognition", old: "interval '7 days') >= 5 then", neu: "interval '7 days') >= 5000 then", test: "hardening" },
  { name: "a request key can be reused with a different note", file: "r2b", fn: "public.create_staff_recognition", old: "or prior.context is distinct from cleaned then", neu: "then", test: "hardening" },
  { name: "prompts are attributed to any template", file: "r2a", fn: "public.submit_campus_win_v2", old: " and prompt_now.template_key = p_template_key then", neu: " then", test: "hardening" },
  { name: "prompt conversion divides all attributed authors by viewers", file: "r2c", fn: "public.staff_engagement_summary", old: "pg_catalog.round(100.0 * stats.prompt_converted / stats.prompt_viewers, 1)", neu: "pg_catalog.round(100.0 * stats.prompt_authors / stats.prompt_viewers, 1)", test: "hardening" },
];

function dbUrl() {
  const out = execFileSync("npx", ["--no-install", "supabase", "status", "--env", "--output-format", "text"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const found = out.split("\n").map((line) => line.match(/^DB_URL=(["']?)(.*)\1$/u)).find(Boolean);
  const url = found?.[2];
  if (typeof url !== "string" || !url.includes("@127.0.0.1:")) throw new Error("local database is not running (npm run supabase:start)");
  return url;
}
function definition(source, spec) {
  const pattern = spec.view
    ? new RegExp(`create (?:or replace )?view ${spec.view.replace(".", "\\.")} as[\\s\\S]*?;\\n(?=revoke|\\n)`, "u")
    : new RegExp(`create (?:or replace )?function ${spec.fn.replace(".", "\\.")}\\([\\s\\S]*?\\bas \\$\\$[\\s\\S]*?\\$\\$;`, "u");
  const found = source.match(pattern);
  if (!found) throw new Error(`definition not found: ${spec.fn || spec.view}`);
  return found[0].replace(/^create (?:or replace )?/u, "create or replace ");
}

const url = dbUrl();
const execute = (mutated, test) => {
  const script = `begin;\ncreate extension if not exists pgtap with schema extensions;\n${mutated}\n${readFileSync(T[test], "utf8")}`;
  const run = spawnSync("psql", [url, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=0"], { input: script, encoding: "utf8", maxBuffer: 1 << 26 });
  const output = `${run.stdout}\n${run.stderr}`;
  return /^not ok/mu.test(output) || /ERROR:/u.test(output) || /planned \d+ tests but ran/u.test(output);
};
// The unmutated suites must be clean, otherwise "killed" would mean nothing.
for (const test of Object.keys(T)) if (execute("", test)) throw new Error(`baseline ${test} is not clean; reset the database first`);
let survived = 0;
for (const spec of MUTATIONS) {
  const original = definition(readFileSync(M + FILES[spec.file], "utf8"), spec);
  if (!original.includes(spec.old)) throw new Error(`mutation text not found for: ${spec.name}`);
  const mutated = original.replace(spec.old, spec.neu);
  const killed = execute(mutated, spec.test);
  process.stdout.write(`${killed ? "KILLED  " : "SURVIVED"}  ${spec.name}\n`);
  if (!killed) survived += 1;
}
process.stdout.write(`\n${MUTATIONS.length - survived}/${MUTATIONS.length} mutations killed.\n`);
process.exit(survived === 0 ? 0 : 1);
