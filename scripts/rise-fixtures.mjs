// Regenerates the FICTIONAL participation datasets in rise/fixtures/.
// Deterministic: running it again must not change any file.
import { mkdir, writeFile } from "node:fs/promises";
import { CONTRACTS, SUPPORT_COLUMNS, toCsv } from "../rise/engine/imports.js";
import { seeded } from "../rise/engine/simulate.js";

const dir = new URL("../rise/fixtures/", import.meta.url);
await mkdir(new URL("templates/", dir), { recursive: true });
await mkdir(new URL("examples/", dir), { recursive: true });

const support = (kind, rows) => [SUPPORT_COLUMNS[kind].join(","), ...rows.map((r) => SUPPORT_COLUMNS[kind].map((c) => r[c]).join(","))].join("\n") + "\n";
const write = (path, text) => writeFile(new URL(path, dir), text, "utf8");

for (const name of Object.keys(CONTRACTS)) await write(`templates/${name}.template.csv`, toCsv(name, []));
for (const name of Object.keys(SUPPORT_COLUMNS)) await write(`templates/${name}.template.csv`, support(name, []));

const season_id = "demo-s1";
// Eleven calendar weeks: ten teaching weeks and one break after week 5.
const calendar = Array.from({ length: 11 }, (_, i) => ({ season_id, teaching_week: i + 1, teaching: i === 5 ? "no" : "yes", label: i === 5 ? "Break" : `Week ${i < 5 ? i + 1 : i}` }));
const teaching = calendar.filter((w) => w.teaching === "yes").map((w) => w.teaching_week);
const courses = { "course-a": 2, "course-b": 2, "course-c": 1, "course-d": 3 };
const schedule = teaching.flatMap((week) => Object.entries(courses).flatMap(([course, n]) => Array.from({ length: n }, (_, i) => ({
  season_id, teaching_week: week, session_id: `${course}-w${week}-${i + 1}`, course_ref: course,
  cancelled: week === 4 && course === "course-c" ? "yes" : "no",
}))));
// demo-s01..s03: five sessions a week. s04: three (course-d). s05: enrols late.
const enrolment = [
  ...["demo-s01", "demo-s02", "demo-s03"].flatMap((student_ref) => ["course-a", "course-b", "course-c"].map((course_ref) => ({ season_id, student_ref, course_ref, from_week: 1, to_week: 11 }))),
  { season_id, student_ref: "demo-s04", course_ref: "course-d", from_week: 1, to_week: 11 },
  ...["course-a", "course-b", "course-c"].map((course_ref) => ({ season_id, student_ref: "demo-s05", course_ref, from_week: 7, to_week: 11 })),
];
await write("examples/calendar.csv", support("calendar", calendar));
await write("examples/schedule.csv", support("schedule", schedule));
await write("examples/enrolment.csv", support("enrolment", enrolment));

const random = seeded(20261212);
const rates = { "demo-s01": 0.9, "demo-s02": 0.75, "demo-s03": 0.55, "demo-s04": 0.85, "demo-s05": 0.8 };
const rows = [];
const weekly = [];
const activities = [];
for (const week of teaching.filter((w) => w <= 5)) {
  for (const [student_ref, rate] of Object.entries(rates)) {
    const mine = schedule.filter((s) => s.teaching_week === week && enrolment.some((e) => e.student_ref === student_ref && e.course_ref === s.course_ref && week >= e.from_week));
    let attended = 0; let excused = 0; let cancelled = 0;
    for (const session of mine) {
      if (session.cancelled === "yes") { cancelled += 1; continue; }
      const roll = random();
      let status = roll < rate ? "attended" : "absent";
      if (student_ref === "demo-s02" && week === 3) status = "excused";
      if (student_ref === "demo-s03" && week === 5 && session.session_id.startsWith("course-b")) status = "unknown";
      // One register never arrives: "missing", which is not "absent".
      if (student_ref === "demo-s01" && session.session_id === "course-b-w5-2") continue;
      if (status === "attended") attended += 1;
      if (status === "excused") excused += 1;
      rows.push({ season_id, teaching_week: week, session_id: session.session_id, student_ref, status, correction_reason: "" });
    }
    if (mine.length) weekly.push({ season_id, teaching_week: week, student_ref, attended_count: attended, eligible_count: mine.length - excused - cancelled, excused_count: excused, cancelled_count: cancelled, completeness: week === 5 ? "partial" : "complete", correction_reason: "" });
    if (random() < 0.5 && mine.length) activities.push({ season_id, teaching_week: week, activity_id: `quiz-w${week}`, kind: "quiz", student_ref, status: "verified", correction_reason: "" });
    if (random() < 0.3 && mine.length) activities.push({ season_id, teaching_week: week, activity_id: `workshop-w${week}`, kind: "workshop", student_ref, status: week === 5 ? "pending" : "verified", correction_reason: "" });
  }
}
await write("examples/sessions.weeks1-5.csv", toCsv("sessions", rows));
await write("examples/weekly.weeks1-5.csv", toCsv("weekly", weekly));
await write("examples/activities.weeks1-5.csv", toCsv("activities", activities));

const first = rows.find((r) => r.status === "absent");
await write("examples/sessions.correction.csv", toCsv("sessions", [{ ...first, status: "attended", correction_reason: "register_error" }]));
await write("examples/sessions.correction-without-reason.csv", toCsv("sessions", [{ ...first, status: "attended" }]));
await write("examples/sessions.duplicate-rows.csv", toCsv("sessions", [rows[0], rows[0], rows[1]]));
await write("examples/sessions.conflicting-rows.csv", toCsv("sessions", [rows[0], { ...rows[0], status: rows[0].status === "absent" ? "attended" : "absent" }]));
await write("examples/sessions.unmatched-student.csv", toCsv("sessions", [{ ...rows[0], student_ref: "demo-s99" }, rows[0]]));
await write("examples/sessions.week2-replacement.csv", toCsv("sessions", rows.filter((r) => r.teaching_week === 2 && r.student_ref !== "demo-s03")));
await write("examples/sessions.invalid.csv", `${CONTRACTS.sessions.columns.join(",")}\n${season_id},1,course-a-w1-1,demo-s01,present,\n`);
console.log("Wrote rise/fixtures/");
