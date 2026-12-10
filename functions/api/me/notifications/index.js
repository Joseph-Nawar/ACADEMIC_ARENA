import { jsonResponse } from "../../../lib/response.js";
import { decodeCursor, encodeCursor, iso, studentRpc } from "../../../lib/wins-v3.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") || 30);
  const cursor = decodeCursor(url.searchParams.get("cursor"));
  if (!Number.isInteger(limit) || limit < 1 || limit > 30 || !cursor) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, {
    mutation: false, rpc: "my_notifications", args: { p_before: cursor.time, p_before_id: cursor.id, p_limit: limit + 1 },
    map: (data) => {
      const rows = Array.isArray(data) ? data : [];
      const page = rows.slice(0, limit);
      const items = page.map((row) => {
        const available = row.available === true;
        return {
          id: row.id, kind: row.kind, category: row.category, count: row.event_count, createdAt: iso(row.updated_at), read: row.is_read === true, available,
          ...(row.tier ? { tier: row.tier } : {}), ...(row.period ? { period: row.period } : {}),
          ...(row.invitation ? { invitation: row.invitation } : {}), ...(row.reason_code ? { feedback: row.reason_code } : {}),
          // Links are built here from a fixed allowlist, never from stored text.
          ...(available && row.post_id ? { link: `/?win=${row.post_id}` } : {}),
          ...(available && (row.kind === "submission.rejected" || row.kind === "recognition.invited") ? { link: "/?page=wins&mine=1" } : {}),
          ...(row.kind === "recognition.invited" && row.recognition_id ? { recognitionId: row.recognition_id } : {}),
        };
      });
      const last = page.at(-1);
      return { items, next: rows.length > limit && last ? encodeCursor(last.updated_at, last.id) : null };
    },
  });
}
