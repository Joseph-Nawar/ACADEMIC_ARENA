import { TEMPLATE_CATEGORIES } from "../../../lib/campus-wins.js";
import { anonymousAuthClient } from "../../../lib/provider.js";
import { jsonResponse } from "../../../lib/response.js";
import { decodeCursor, encodeCursor, interleave, mapItem, mapPost, validPeriodLabel } from "../../../lib/wins-v3.js";

const PAGE = 24;

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "all";
  const source = url.searchParams.get("source") || "all";
  const period = url.searchParams.get("period");
  if (!["all", "academic", "consistency", "community"].includes(category) || !["all", "student", "system"].includes(source) ||
      (period !== null && !validPeriodLabel(period))) {
    return jsonResponse({ error: "invalid_filter" }, 400);
  }
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  if (!cursor) return jsonResponse({ error: "invalid_filter" }, 400);
  // A student-template category only ever describes student posts.
  const effectiveSource = category !== "all" && source === "all" ? "student" : source;
  const templates = Object.keys(TEMPLATE_CATEGORIES).filter((key) => category === "all" || TEMPLATE_CATEGORIES[key] === category);
  const client = anonymousAuthClient(env);
  let { data, error } = await client.rpc("public_campus_wins_v3", {
    p_templates: templates, p_source: effectiveSource, p_period: period, p_before: cursor.time, p_before_id: cursor.id, p_limit: PAGE + 1,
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
  const last = page.at(-1);
  const next = data.length > PAGE && last ? encodeCursor(last.published_at, last.sort_key) : null;
  const items = interleave(page.map(mapItem));
  return jsonResponse({ posts: items.filter((item) => item.kind === "post").map((item) => item.post), items, next });
}
