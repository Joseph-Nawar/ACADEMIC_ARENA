import { TEMPLATE_CATEGORIES } from "../../../lib/campus-wins.js";
import { LEGACY_CATEGORIES, STUDENT_CATEGORIES } from "../../../lib/win-catalog.js";
import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { decodeFeedCursor, encodeFeedCursor, mapItem, mapPost, validPeriodId } from "../../../lib/wins-v3.js";

const PAGE = 24;
// Public names are students / celebrations / staff; the database speaks student / system / staff. Both spellings are accepted.
const SOURCE_NAMES = { all: "all", students: "student", student: "student", celebrations: "system", system: "system", staff: "staff" };
const LEGACY_FILTERS = ["academic", "consistency", "community"];

// Ordering is decided in the database (three lanes, student : celebration 2 : 1, accepted staff recognition
// supplementing, no popularity); this route only validates the filters, maps rows and carries the per-lane cursors.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "all";
  const rawSource = url.searchParams.get("source") || "all";
  const source = Object.hasOwn(SOURCE_NAMES, rawSource) ? SOURCE_NAMES[rawSource] : null;
  const period = url.searchParams.get("period");
  const newCategory = Object.hasOwn(STUDENT_CATEGORIES, category);
  if (!(category === "all" || newCategory || LEGACY_FILTERS.includes(category)) || !source || (period !== null && !validPeriodId(period))) {
    return jsonResponse({ error: "invalid_filter" }, 400);
  }
  const cursor = decodeFeedCursor(url.searchParams.get("cursor"));
  if (!cursor) return jsonResponse({ error: "invalid_filter" }, 400);
  // A category only ever describes student wins.
  const effectiveSource = category !== "all" && source === "all" ? "student" : source;
  if (category !== "all" && effectiveSource !== "student") return jsonResponse({ error: "invalid_filter" }, 400);

  const client = anonymousAuthClient(env);
  let templates = null;
  if (category !== "all") {
    // "academic" exists in both vocabularies; the database flag says which one is in force (default: Phase 1).
    let composer = newCategory && category !== "academic";
    if (category === "academic") {
      const state = await client.rpc("public_feature_state_v4");
      composer = !state.error && (Array.isArray(state.data) ? state.data[0] : state.data)?.wins_composer_v2 === true;
    }
    templates = composer ? STUDENT_CATEGORIES[category] : LEGACY_CATEGORIES[category];
  }

  let { data, error } = await client.rpc("public_campus_wins_v4", {
    p_templates: templates, p_source: effectiveSource, p_period_id: period,
    p_student_before: cursor.student.time, p_student_before_id: cursor.student.id,
    p_celebration_before: cursor.celebration.time, p_celebration_before_id: cursor.celebration.id,
    p_staff_before: cursor.staff.time, p_staff_before_id: cursor.staff.id, p_limit: PAGE,
  });
  if (error?.code === "PGRST202" && effectiveSource !== "staff") {
    // Database not yet migrated to Release 2: the Phase 1 feed.
    ({ data, error } = await client.rpc("public_campus_wins_v3", {
      p_templates: templates || Object.keys(TEMPLATE_CATEGORIES), p_source: effectiveSource, p_period_id: period,
      p_student_before: cursor.student.time, p_student_before_id: cursor.student.id,
      p_celebration_before: cursor.celebration.time, p_celebration_before_id: cursor.celebration.id, p_limit: PAGE,
    }));
  }
  if (error?.code === "PGRST202") {
    ({ data, error } = await client.rpc("public_campus_wins_v2", { p_templates: templates || Object.keys(TEMPLATE_CATEGORIES) }));
    if (!error && Array.isArray(data)) {
      const posts = data.map((row) => mapPost({ ...row, source_kind: "student" }));
      return jsonResponse({ posts, items: posts.map((post) => ({ kind: "post", post })), next: null });
    }
  }
  if (error || !Array.isArray(data)) return jsonResponse({ error: "unavailable" }, 503);
  const page = data.slice(0, PAGE);
  let student = cursor.student.time ? { time: cursor.student.time, id: cursor.student.id } : null;
  let celebration = cursor.celebration.time ? { time: cursor.celebration.time, id: cursor.celebration.id } : null;
  let staff = cursor.staff.time ? { time: cursor.staff.time, id: cursor.staff.id } : null;
  for (const row of page) {
    const lane = { time: row.published_at, id: row.sort_key };
    if (row.lane === "student") student = lane;
    else if (row.lane === "staff") staff = lane;
    else celebration = lane;
  }
  const next = data.length > PAGE ? encodeFeedCursor(student, celebration, staff) : null;
  const items = page.map(mapItem);
  return jsonResponse({ posts: items.filter((item) => item.kind === "post").map((item) => item.post), items, next });
}
