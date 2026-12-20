import { jsonResponse } from "../../lib/response.js";
import { first, studentRpc } from "../../lib/wins-v3.js";
import { parseWeekKey } from "../../lib/weeks.js";

// The signed-in student's own level and rank for one published week. Never a
// score, and never another student's rank.
export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams;
  const week = parseWeekKey(params.get("week"));
  if ([...params.keys()].length !== 1 || !week) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, {
    mutation: false, rpc: "my_week_standing", args: { p_academic_year: week.academicYear, p_week: week.week },
    map: (data) => {
      const row = first(data);
      if (row?.state === "ranked") return { state: "ranked", level: row.level, position: row.position };
      return { state: row?.state === "absent" ? "absent" : "unavailable" };
    },
  });
}
