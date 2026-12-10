import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN } from "../../../../lib/route-auth.js";
import { staffRpc } from "../../../../lib/wins-v3.js";

export async function onRequestPost({ request, env, params }) {
  const id = String(params.id || "");
  if (!UUID_PATTERN.test(id)) return jsonResponse({ error: "invalid_request" }, 400);
  return staffRpc(request, env, { permission: "campus_wins.recognize", mutation: true, rpc: "withdraw_staff_recognition", args: { p_id: id }, map: () => ({ ok: true }) });
}
