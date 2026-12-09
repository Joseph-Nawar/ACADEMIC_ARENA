import { TEMPLATE_CATEGORIES } from "../../../lib/campus-wins.js";
import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { decodeFeedCursor, encodeFeedCursor, mapItem, mapPost, validPeriodId } from "../../../lib/wins-v3.js";

const PAGE = 24;

// Ordering is decided in the database (two lanes, student:celebration 2:1, no popularity); this route only
// validates the filters, maps rows and carries the per-lane cursors.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "all";
  // Public names are students / celebrations; the database speaks student / system. Both spellings are accepted.
  const SOURCE_NAMES = { all: "all", students: "student", student: "student", celebrations: "system", system: "system" };
  const rawSource = url.searchParams.get("source") || "all";
  const source = Object.hasOwn(SOURCE_NAMES, rawSource) ? SOURCE_NAMES[rawSource] : null;
  const period = url.searchParams.get("period");
  if (!["all", "academic", "consistency", "community"].includes(category) || !source ||
      (period !== null && !validPeriodId(period))) {
    return jsonResponse({ error: "invalid_filter" }, 400);
  }
  const cursor = decodeFeedCursor(url.searchParams.get("cursor"));
  if (!cursor) return jsonResponse({ error: "invalid_filter" }, 400);
  // A student-template category only ever describes student posts.
  const effectiveSource = category !== "all" && source === "all" ? "student" : source;
  const templates = Object.keys(TEMPLATE_CATEGORIES).filter((key) => category === "all" || TEMPLATE_CATEGORIES[key] === category);
  const client = anonymousAuthClient(env);
  let { data, error } = await client.rpc("public_campus_wins_v3", {
    p_templates: templates, p_source: effectiveSource, p_period_id: period,
    p_student_before: cursor.student.time, p_student_before_id: cursor.student.id,
    p_celebration_before: cursor.celebration.time, p_celebration_before_id: cursor.celebration.id, p_limit: PAGE,
  });
  if (error?.code === "PGRST202") {
    // Database not yet migrated to v3: the unchanged student-only feed.
    ({ data, error } = await client.rpc("public_campus_wins_v2", { p_templates: templates }));
    if (!error && Array.isArray(data)) {
      const posts = data.map((row) => mapPost({ ...row, source_kind: "student" }));
      return jsonResponse({ posts, items: posts.map((post) => ({ kind: "post", post })), next: null });
    }
  }
  if (error || !Array.isArray(data)) return jsonResponse({ error: "unavailable" }, 503);
  const page = data.slice(0, PAGE);
  let student = cursor.student.time ? { time: cursor.student.time, id: cursor.student.id } : null;
  let celebration = cursor.celebration.time ? { time: cursor.celebration.time, id: cursor.celebration.id } : null;
  for (const row of page) {
    if (row.lane === "student") student = { time: row.published_at, id: row.sort_key };
    else celebration = { time: row.published_at, id: row.sort_key };
  }
  const next = data.length > PAGE ? encodeFeedCursor(student, celebration) : null;
  const items = page.map(mapItem);
  return jsonResponse({ posts: items.filter((item) => item.kind === "post").map((item) => item.post), items, next });
}
