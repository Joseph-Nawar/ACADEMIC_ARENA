import { jsonResponse } from "../../../lib/response.js";
import { staffRpc } from "../../../lib/wins-v3.js";

// Search by approved public name only (3+ characters); never returns usernames, emails or student ids.
export async function onRequestGet({ request, env }) {
  const q = (new URL(request.url).searchParams.get("q") || "").normalize("NFKC").trim();
  if (q.length > 60) return jsonResponse({ error: "invalid_request" }, 400);
  if (q.length < 3) return jsonResponse({ students: [] });
  return staffRpc(request, env, {
    permission: "campus_wins.recognize", mutation: false, rpc: "search_recognition_students", args: { p_query: q },
    map: (data) => ({ students: (Array.isArray(data) ? data : []).slice(0, 10).map((row) => ({ id: row.account_id, name: String(row.display_name || "").slice(0, 60) })) }),
  });
}
