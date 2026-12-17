// Measures Rise on a fictional cohort in a local database: the time of every
// staff call and the storage one season takes. Each call runs as one statement,
// as it does through the API, so it can be compared with the statement timeout.
//
//   AA_SUPABASE_DB_URL=postgresql://... node scripts/rise-workload.mjs [students] [weeks]
import { asUser, closeSeason, createAccounts, psql, previewSql, setRiseFlags, literal, weeksJson } from "../tests/m2/rise-fixtures.mjs";

const studentCount = Number(process.argv[2] ?? 1000);
const weeks = Number(process.argv[3] ?? 12);
const perWeek = 5;
const key = `load-${Date.now().toString(36)}`;
const timings = new Map();

function timed(name, sql) {
  const started = performance.now();
  const out = psql(sql);
  const list = timings.get(name) ?? [];
  list.push(performance.now() - started);
  timings.set(name, list);
  return out;
}

const size = () => psql(`select coalesce(sum(pg_total_relation_size(oid)), 0) from pg_class where relnamespace = 'app_private'::regnamespace and relkind = 'r' and relname like 'rise\\_%';`);

psql("update app_private.student_feature_controls set student_sign_in = true;");
const [admin, ...students] = createAccounts(key, ["admin", ...Array(studentCount).fill("student")]);
setRiseFlags(true);
const sizeBefore = Number(size());
const season = psql(`${asUser(admin)} select public.rise_create_season('${key}', 'Fictional load', 'sessions', true, ${literal(weeksJson(weeks))}::jsonb);`);

const send = (name, kind, rows) => {
  // Files are bounded at 6000 rows; larger cohorts upload several.
  for (let start = 0; start < rows.length; start += 5000) {
    const id = timed(`${name}: preview`, `${asUser(admin)} ${previewSql(season, kind, rows.slice(start, start + 5000))}`);
    const result = JSON.parse(timed(`${name}: commit`, `${asUser(admin)} select public.rise_commit_import('${id}', 0, null);`));
    let remaining = result.remaining;
    while (remaining > 0) remaining = Number(timed("process 100", `${asUser(admin)} select public.rise_process_season('${season}');`));
  }
};
const drain = (first) => {
  let remaining = Number(first);
  while (remaining > 0) remaining = Number(timed("process 100", `${asUser(admin)} select public.rise_process_season('${season}');`));
};

send("roster", "roster", students.map((s) => ({ season_id: key, student_ref: `ref-${s.username}`, username: s.username, from_week: "1", to_week: "" })));
const sessions = Array.from({ length: weeks * perWeek }, (_, i) => ({ week: Math.floor(i / perWeek) + 1, id: `s${i + 1}` }));
send("schedule", "schedule", sessions.map((s) => ({ season_id: key, teaching_week: String(s.week), session_id: s.id, course_ref: "c1", cancelled: "no" })));
send("enrolment", "enrolment", students.map((s) => ({ season_id: key, student_ref: `ref-${s.username}`, course_ref: "c1", from_week: "1", to_week: String(weeks) })));
drain(timed("open season", `${asUser(admin)} select public.rise_set_season_status('${season}', null, 'open');`));

for (let week = 1; week <= weeks; week += 1) {
  send("attendance week", "sessions", students.flatMap((student, n) => sessions.filter((s) => s.week === week).map((s, i) => ({
    season_id: key, teaching_week: String(week), session_id: s.id, student_ref: `ref-${student.username}`,
    status: (n + week + i) % 7 === 0 ? "absent" : "attended", correction_reason: "" }))));
  timed("week readiness", `${asUser(admin)} select public.rise_week_readiness('${season}', ${week});`);
  drain(timed("finalise week", `${asUser(admin)} select public.rise_finalize_week('${season}', null, ${week}, 0);`));
}
timed("staff overview", `${asUser(admin)} select public.rise_staff_overview();`);
timed("student view", `${asUser(students[0], "aal1")} select public.my_rise();`);
const sizeAfter = Number(size());

console.log(`students=${studentCount} weeks=${weeks} sessions/week=${perWeek}`);
console.log("call | runs | median ms | max ms");
for (const [name, list] of timings) {
  const sorted = [...list].sort((a, b) => a - b);
  console.log(`${name} | ${list.length} | ${sorted[Math.floor(sorted.length / 2)].toFixed(0)} | ${sorted.at(-1).toFixed(0)}`);
}
console.log(`storage for one season: ${((sizeAfter - sizeBefore) / 1024 / 1024).toFixed(1)} MB (${((sizeAfter - sizeBefore) / studentCount / 1024).toFixed(1)} KB per student)`);
console.log(psql(`select 'ledger rows=' || (select count(*) from app_private.rise_xp_ledger where season_id = '${season}')
  || ' records=' || (select count(*) from app_private.rise_records where season_id = '${season}');`));
closeSeason(admin, season);
setRiseFlags(false);
