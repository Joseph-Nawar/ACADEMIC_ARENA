import { jsonResponse } from "../../lib/response.js";
import { STUDENT_CATEGORIES } from "../../lib/win-catalog.js";
import { staffRpc } from "../../lib/wins-v3.js";

// Counts of 1-4 arrive as "<5" and stay text; medians arrive only when at least five observations exist.
const CATEGORY_KEYS = new Set(Object.keys(STUDENT_CATEGORIES));
const cell = (value) => (value === "<5" ? "<5" : String(Number.isSafeInteger(Number(value)) ? Number(value) : "<5"));
const hours = (value) => (value === null || value === undefined ? null : Math.max(0, Number(value)) || 0);

const pct = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.min(100, Math.max(0, Number(value))));
// {category: count} where counts 1-4 are suppressed to "<5" by the database; keys are limited to known categories.
const categories = (value) => Object.fromEntries(Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {})
  .filter(([key]) => CATEGORY_KEYS.has(key)).map(([key, n]) => [key, cell(n)]));

export async function onRequestGet({ request, env }) {
  const weeks = Number(new URL(request.url).searchParams.get("weeks") || 8);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, {
    mutation: false, rpc: "staff_engagement_summary", args: { p_weeks: weeks },
    map: (data) => ({
      // Metric definitions live in docs/operations/campus-wins-v2-recognition.md; "historical" counts never shrink, "current" ones can.
      weeks: (Array.isArray(data) ? data : []).map((row) => ({
        week: String(row.week).slice(0, 10),
        visitors: { weekly: cell(row.visitors_week), studentDays: cell(row.student_days), homePreview: cell(row.home_preview_students),
          homeToFeed: cell(row.home_to_feed_students), notificationOpen: cell(row.notification_open_students) },
        authors: { distinct: cell(row.authors), studentPosts: cell(row.student_posts), repeatWithin4Weeks: cell(row.repeat_authors_4w) },
        celebrations: { published: cell(row.system_posts) },
        reactions: { historicalReactors: cell(row.reactors_ever), currentReactors: cell(row.reactors_now),
          postsPublished: cell(row.posts_published), postsWithReaction: cell(row.posts_with_reaction),
          medianFirstReactionHours: hours(row.median_first_reaction_hours) },
        moderation: { medianTurnaroundHours: hours(row.moderation_median_hours) },
        optOuts: cell(row.opt_outs),
        // Release 2 (null until the database reports them; small groups arrive as "<5").
        contributions: { repeatWithin8Weeks: cell(row.repeat_authors_8w ?? "<5"),
          categories: categories(row.categories) },
        prompts: { viewers: cell(row.prompt_viewers ?? "<5"), authors: cell(row.prompt_authors ?? "<5"), converted: cell(row.prompt_converted ?? "<5"), conversionPct: pct(row.prompt_conversion_pct) },
        recognition: { issued: cell(row.recognitions_issued ?? "<5"), accepted: cell(row.recognitions_accepted ?? "<5") },
        reactionCoveragePct: pct(row.reaction_coverage_pct),
      })),
    }),
  });
}
