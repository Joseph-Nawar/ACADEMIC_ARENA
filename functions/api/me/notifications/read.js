import { jsonResponse } from "../../../lib/response.js";
import { UUID_PATTERN } from "../../../lib/route-auth.js";
import { count, studentRpc } from "../../../lib/wins-v3.js";
import { hasExactKeys, readJsonBody } from "../../../lib/validation.js";

export async function onRequestPost({ request, env }) {
  const body = await readJsonBody(request.clone(), 4096);
  const all = hasExactKeys(body, ["all"]) && body.all === true;
  const ids = hasExactKeys(body, ["ids"]) && Array.isArray(body.ids) && body.ids.length >= 1 && body.ids.length <= 100 &&
    body.ids.every((id) => typeof id === "string" && UUID_PATTERN.test(id)) ? body.ids : null;
  if (!all && !ids) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, { mutation: true, rpc: "mark_notifications_read", args: { p_ids: ids, p_all: all }, map: (data) => ({ unread: count(data) }) });
}
