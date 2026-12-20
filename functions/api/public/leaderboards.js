import { anonymousAuthClient } from "../../lib/provider.js";
import { jsonResponse } from "../../lib/response.js";
import { CHARACTER_BADGES, CHARACTER_FAMILIES, CHARACTER_IDS, CHARACTER_TONES } from "../../lib/validation.js";
import { publicConfig } from "../../lib/character-v2.js";
import { parseWeekKey, weekKey } from "../../lib/weeks.js";

// Artwork precedence for each row:
//   1. a linked, active, opted-in student's own look: their complete Character
//      V2 config ({ personalized: true, v2 }, re-validated against the trusted
//      catalogue) or their allowlisted classic character
//      ({ personalized: true, avatar, style, tone, badge });
//   2. the character staff approved for this exact publication row
//      ({ personalized: false, avatar });
//   3. neither: { personalized: false } and the page shows a neutral illustration.
// Nothing is inferred here from a name, rank, or any other record.
// ?week=2026-27:6 selects one published week; without it, the default (newest)
// board. Looks always come from the student's account, never from a week.
export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams;
  const level = params.get("level");
  const requested = params.has("week") ? parseWeekKey(params.get("week")) : null;
  if (![...params.keys()].every((name) => name === "level" || name === "week") || params.getAll("level").length !== 1 ||
      params.getAll("week").length > 1 || !["4", "5", "6"].includes(level) || (params.has("week") && !requested)) {
    return jsonResponse({ error: "invalid_filters" }, 400);
  }
  const client = anonymousAuthClient(env);
  const board = () => client.rpc("public_level_leaderboard_v5", {
    p_level: Number(level), p_academic_year: requested?.academicYear ?? null, p_week: requested?.week ?? null,
  });
  let [{ data, error }, weekList] = await Promise.all([board(), client.rpc("public_leaderboard_weeks")]);
  // Older projections while a database is not yet migrated (PostgREST PGRST202
  // = function not found): they only know the one live board.
  if (error?.code === "PGRST202" && !requested) {
    for (const name of ["public_level_leaderboard_v4", "public_level_leaderboard_v3", "public_level_leaderboard_v2", "public_level_leaderboard"]) {
      ({ data, error } = await client.rpc(name, { p_level: Number(level) }));
      if (error?.code !== "PGRST202") break;
    }
  }
  if (error || !Array.isArray(data)) return jsonResponse({ error: "unavailable" }, 503);
  const published = data[0]?.published_at ? new Date(data[0].published_at).toISOString().slice(0, 10) : null;
  const weeks = (Array.isArray(weekList.data) ? weekList.data : []).map((item) => ({
    key: weekKey(item.academic_year, item.week_number), year: item.academic_year, week: item.week_number,
    basis: item.ranking_basis ?? null, latest: item.is_default === true,
  }));
  return jsonResponse({
    level: Number(level),
    // The week these rows belong to, read from the rows' own publication.
    week: data[0]?.week_number ? weekKey(data[0].academic_year, data[0].week_number) : null,
    weeks,
    releaseLabel: data[0]?.release_label ?? null,
    publishedAt: published,
    rows: data.map((row) => {
      const v2 = row.character_v2 ? publicConfig(row.character_v2) : null;
      if (v2) return { position: row.position, name: row.public_name, v2, personalized: true };
      const chosen = CHARACTER_IDS.has(row.avatar_key) && CHARACTER_FAMILIES.has(row.avatar_family) &&
        CHARACTER_TONES.has(row.avatar_tone) && CHARACTER_BADGES.has(row.avatar_badge);
      if (chosen) {
        return { position: row.position, name: row.public_name, avatar: row.avatar_key, style: row.avatar_family,
          tone: row.avatar_tone, badge: row.avatar_badge, personalized: true };
      }
      if (CHARACTER_IDS.has(row.default_avatar_key)) {
        return { position: row.position, name: row.public_name, avatar: row.default_avatar_key, personalized: false };
      }
      return { position: row.position, name: row.public_name, personalized: false };
    }),
  });
}
