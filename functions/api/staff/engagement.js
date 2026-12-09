import { jsonResponse } from "../../lib/response.js";
import { staffRpc } from "../../lib/wins-v3.js";

const cell = (value) => (value === "<5" ? "<5" : String(Number.isSafeInteger(Number(value)) ? Number(value) : "<5"));
const hours = (value) => (value === null || value === undefined ? null : Math.max(0, Number(value)) || 0);

export async function onRequestGet({ request, env }) {
  const weeks = Number(new URL(request.url).searchParams.get("weeks") || 8);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, {
    mutation: false, rpc: "staff_engagement_summary", args: { p_weeks: weeks },
    map: (data) => ({ weeks: (Array.isArray(data) ? data : []).map((row) => ({
      week: String(row.week).slice(0, 10),
      students: { visitors: cell(row.visitors), reactors: cell(row.reactors), authors: cell(row.authors), repeatAuthors: cell(row.repeat_authors) },
      posts: { student: row.student_posts | 0, system: row.system_posts | 0 }, reacted: cell(row.reacted),
      medianFirstReactionHours: hours(row.median_first_reaction_hours), moderationMedianHours: hours(row.moderation_median_hours) })) }),
  });
}
