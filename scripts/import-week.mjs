// Operator CLI for one weekly leaderboard. Runs only on the authorized
// operator's device, reads the official workbook directly, and prints counts,
// levels and ranks only: never a name, email, student number or score.
//
//   node scripts/import-week.mjs check     --workbook F.xlsx --week 6 --expect 33,25,18
//   node scripts/import-week.mjs reconcile --workbook F.xlsx --week 6 --expect 33,25,18 --roster R.csv [--roster R2.csv]
//                                          [--target REF|local] [--new-roster NEW.csv]
//   node scripts/import-week.mjs import    --workbook F.xlsx --week 6 --expect 33,25,18 --roster R.csv [--roster R2.csv]
//                                          --year 2026-27 --target REF|local [--confirm-production]
//   node scripts/import-week.mjs baseline  --target REF|local --out FILE.json
//   node scripts/import-week.mjs compare   --target REF|local --baseline FILE.json
//
// import stores the week as an unpublished draft (or completes a week whose top
// ten is already live). Publishing stays a staff action in Staff Desk (AAL2).
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { parseWeekWorkbook, reconcile } from "./lib/week-workbook.mjs";
import { ROSTER_COLUMNS, usernameProblem, validateRoster } from "./lib/student-roster.mjs";
import { connect } from "./student-accounts.mjs";

const die = (message) => { console.error(`error: ${message}`); process.exit(1); };
const [command, ...rest] = process.argv.slice(2);
const { values } = parseArgs({ args: rest, strict: true, options: {
  workbook: { type: "string" }, week: { type: "string" }, year: { type: "string" }, expect: { type: "string" },
  roster: { type: "string", multiple: true }, "new-roster": { type: "string" }, target: { type: "string" },
  out: { type: "string" }, baseline: { type: "string" }, "confirm-production": { type: "boolean" },
} });

const literal = (value) => {
  const tag = `aa_${randomBytes(8).toString("hex")}`;
  return `$${tag}$${value}$${tag}$`;
};

// Private output files never go inside a git repository.
function privateOutput(file) {
  if (!file || existsSync(file)) die("the output must be a new file");
  const directory = realpathSync(path.dirname(path.resolve(file)));
  for (let dir = directory; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, ".git"))) die("the output must be outside every git repository");
    if (dir === path.dirname(dir)) break;
  }
  return path.join(directory, path.basename(file));
}

function loadWorkbook() {
  const week = Number(values.week);
  if (!values.workbook || !/^[1-9]\d?$/u.test(values.week || "")) die("--workbook and --week are required");
  const expect = /^\d+,\d+,\d+$/u.test(values.expect || "") ? values.expect.split(",").map(Number) : die("--expect needs the Level 4,5,6 counts, e.g. 33,25,18");
  const parsed = parseWeekWorkbook(readFileSync(values.workbook), { expect });
  if (!parsed.ok) { for (const problem of parsed.problems) console.error(`  ${problem}`); die("the workbook was rejected; nothing was changed"); }
  console.log(`workbook: ${parsed.students.length} students (Levels 4/5/6: ${expect.join("/")}), ranks verified (${parsed.basis})`);
  return { week, ...parsed };
}

function loadRosters() {
  if (!values.roster?.length) die("--roster is required");
  const rows = [];
  for (const file of values.roster) {
    const text = readFileSync(file, "utf8").replace(/^\uFEFF/u, "");
    const lines = text.split(/\r?\n/u).filter((line) => line.trim()).slice(1).map((line) => line.split(",").map((value) => value.trim()));
    const domains = [...new Set(lines.map((fields) => (fields[1] || "").toLowerCase().split("@")[1]).filter(Boolean))];
    const checked = validateRoster(text, { emailDomains: domains, fictional: domains.includes("academic-arena.test") });
    if (!checked.ok) die(`a roster is invalid (${checked.errors.length} problem(s)); run student-accounts.mjs validate`);
    rows.push(...lines.map(([rosterRef, email, username]) => ({ rosterRef, email: email.toLowerCase(), username: username.toLowerCase() })));
  }
  for (const key of ["rosterRef", "email", "username"]) if (new Set(rows.map((row) => row[key])).size !== rows.length) die(`the rosters repeat a ${key}`);
  return rows;
}

const WORDS = ["amber", "autumn", "bright", "calm", "cedar", "clear", "cobalt", "coral", "dawn", "ember", "fern", "golden", "harbor", "indigo",
  "ivory", "juniper", "lunar", "maple", "meadow", "misty", "mossy", "ocean", "olive", "orchid", "pebble", "pine", "quiet", "river", "sage",
  "silver", "solar", "spring", "stone", "summit", "swift", "tidal", "valley", "velvet", "willow", "winter"];
function newUsername(student, taken) {
  for (;;) {
    const name = Array.from({ length: 3 }, () => WORDS[randomInt(WORDS.length)]).join("-");
    if (taken.has(name) || usernameProblem(name, { rosterRef: student.studentId, email: student.email })) continue;
    taken.add(name);
    return name;
  }
}

async function reconciled(connection) {
  const book = loadWorkbook();
  const roster = loadRosters();
  const result = reconcile(book.students, roster);
  for (const problem of result.problems) console.error(`  ${problem}`);
  if (result.problems.length) die("identity conflicts must be resolved from university records; nothing was changed");
  console.log(`reconciliation: ${result.returning.length} in the roster, ${result.added.length} new, ${result.absent.length} roster students not ranked this week`);
  let missing = null;
  if (connection) {
    const emails = [...new Set([...roster.map((row) => row.email), ...book.students.map((row) => row.email)])];
    const state = new Map((await connection.sql(`select provider_email, account_username, account_status, account_roles
      from app_private.operator_student_provisioning_state(array(select jsonb_array_elements_text(${literal(JSON.stringify(emails))}::jsonb)))`))
      .map((row) => [row.provider_email, row]));
    const wrong = roster.filter((row) => state.get(row.email)?.account_username && state.get(row.email).account_username !== row.username).length;
    if (wrong) die(`${wrong} account(s) have another username than the roster; nothing was changed`);
    missing = book.students.filter((student) => !state.get(student.email)?.account_username);
    const suspended = book.students.filter((student) => state.get(student.email)?.account_status === "suspended").length;
    console.log(`accounts: ${book.students.length - missing.length} of ${book.students.length} ranked students have their account, ${missing.length} missing, ${suspended} suspended; ` +
      `${result.absent.filter((row) => state.get(row.email)?.account_username).length} of ${result.absent.length} unranked students keep theirs`);
  }
  return { book, roster, result, missing };
}

async function importWeek() {
  if (!/^20\d{2}-\d{2}$/u.test(values.year || "")) die("--year is required, e.g. 2026-27");
  const connection = await connect(values.target);
  if (connection.production && !values["confirm-production"]) die("this is production: add --confirm-production after the owner's approval");
  const { book, missing } = await reconciled(connection);
  if (missing.length) die("provision the missing accounts first (student-accounts.mjs provision); nothing was imported");
  const rows = book.students.map((student) => ({ email: student.email, name: student.name, level: student.level, position: student.position,
    weight: student.weight, total: student.total, original_rank: student.originalRank }));
  const [outcome] = await connection.sql(`select result, version_number, entries, artwork_carried
    from app_private.operator_import_week(${literal(values.year)}, ${book.week}::smallint, ${literal(book.basis)}, ${literal(JSON.stringify(rows))}::jsonb)`);
  // Read everything back and compare with the workbook.
  const stored = await connection.sql(`select mapping.provider_email as email, entry.level, entry.position, entry.weight_score::text as weight,
      entry.total_score::text as total, entry.original_rank
    from app_private.leaderboard_entries as entry
    join public.published_leaderboard_snapshots as snapshot on snapshot.id = entry.snapshot_id and snapshot.version_number = ${Number(outcome.version_number)}
    join app_private.identity_mappings as mapping on mapping.account_id = entry.account_id`);
  const line = (row) => [row.email, row.level, row.position, Number(row.weight), Number(row.total), row.original_rank].join("|");
  const same = stored.length === rows.length && stored.map(line).sort().join("\n") === rows.map(line).sort().join("\n");
  if (!same) die(`version ${outcome.version_number} does not match the workbook: do not publish it`);
  console.log(`Week ${book.week}: ${outcome.result} (version ${outcome.version_number}); ${stored.length} stored entries match the workbook exactly; ` +
    `${outcome.artwork_carried} reviewed default characters carried over by account`);
  if (outcome.result === "draft") console.log("Nothing is public yet. Review the draft in Staff Desk, then publish it there.");
}

// Digests only: proves that identities, credentials, characters and published
// rankings did not change, without storing any of them.
async function snapshotState() {
  const connection = await connect(values.target);
  const digest = (text) => `encode(extensions.digest(${text}, 'sha256'), 'hex')`;
  const accounts = await connection.sql(`select ${digest("account.id::text")} as key,
      ${digest(`concat_ws('|', account.id, account.provider_user_id, account.status, mapping.username_normalized, mapping.provider_email, auth_user.id, lower(auth_user.email), account.public_display_name,
        (select string_agg(role_grant.role_name, ',' order by role_grant.role_name) from app_private.account_role_grants as role_grant where role_grant.account_id = account.id))`)} as identity,
      ${digest("concat_ws('|', auth_user.encrypted_password, account.credential_epoch)")} as credentials,
      ${digest("coalesce((select to_jsonb(avatar)::text from public.student_avatar_configs as avatar where avatar.account_id = account.id), 'none')")} as character
    from app_private.accounts as account
    left join app_private.identity_mappings as mapping on mapping.account_id = account.id
    left join auth.users as auth_user on auth_user.id = account.provider_user_id`);
  const rankings = await connection.sql(`select 'v' || snapshot.version_number as key,
      ${digest(`(select string_agg(concat_ws('|', r.level, r.position, r.public_name, l.account_id, a.character_key), E'\\n' order by r.level, r.position)
        from public.published_level_rows as r
        left join app_private.published_level_row_links as l on (l.snapshot_id, l.level, l.position) = (r.snapshot_id, r.level, r.position)
        left join app_private.published_level_row_artwork as a on (a.snapshot_id, a.level, a.position) = (r.snapshot_id, r.level, r.position)
        where r.snapshot_id = snapshot.id)`)} as ranking
    from public.published_leaderboard_snapshots as snapshot where snapshot.first_published_at is not null`);
  return { accounts, rankings };
}

if (command === "check") {
  loadWorkbook();
} else if (command === "reconcile") {
  const output = values["new-roster"] ? privateOutput(values["new-roster"]) : null;
  const { roster, result } = await reconciled(values.target ? await connect(values.target) : null);
  if (output && result.added.length) {
    const taken = new Set(roster.map((row) => row.username));
    const lines = result.added.map((student) => [student.studentId, student.email, newUsername(student, taken), "yes"].join(","));
    writeFileSync(output, `${[ROSTER_COLUMNS.join(","), ...lines].join("\n")}\n`, { mode: 0o600, flag: "wx" });
    console.log(`${lines.length} new student(s) written to a private roster for student-accounts.mjs provision`);
  }
} else if (command === "import") {
  await importWeek();
} else if (command === "baseline") {
  const output = privateOutput(values.out);
  const state = await snapshotState();
  writeFileSync(output, JSON.stringify({ target: values.target, takenAt: new Date().toISOString(), ...state }), { mode: 0o600, flag: "wx" });
  console.log(`baseline: ${state.accounts.length} accounts and ${state.rankings.length} published ranking(s), digests only`);
} else if (command === "compare") {
  const before = JSON.parse(readFileSync(values.baseline, "utf8"));
  if (before.target !== values.target) die("the baseline is from another project");
  const after = await snapshotState();
  const now = new Map(after.accounts.map((row) => [row.key, row]));
  const changed = { missing: 0, identity: 0, credentials: 0, character: 0, rankings: 0 };
  for (const row of before.accounts) {
    const current = now.get(row.key);
    if (!current) { changed.missing += 1; continue; }
    for (const part of ["identity", "credentials", "character"]) if (current[part] !== row[part]) changed[part] += 1;
  }
  const rankings = new Map(after.rankings.map((row) => [row.key, row.ranking]));
  changed.rankings = before.rankings.filter((row) => rankings.get(row.key) !== row.ranking).length;
  console.log(`compared ${before.accounts.length} accounts and ${before.rankings.length} ranking(s) since ${before.takenAt}: ${JSON.stringify(changed)}; ${after.accounts.length - before.accounts.length + changed.missing} account(s) added`);
  if (Object.values(changed).some(Boolean)) {
    console.log("On the live site students may change their own password or character meanwhile; check the change times before treating those two as a problem.");
    process.exit(1);
  }
} else die("use check, reconcile, import, baseline or compare");
