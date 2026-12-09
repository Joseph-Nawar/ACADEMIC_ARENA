import { jsonResponse } from "../../../../lib/response.js";
import { UUID_PATTERN } from "../../../../lib/route-auth.js";
import { studentRpc } from "../../../../lib/wins-v3.js";

export async function onRequestPost({ request, env, params }) {
  const id = String(params.id || "");
  if (!UUID_PATTERN.test(id)) return jsonResponse({ error: "invalid_request" }, 400);
  return studentRpc(request, env, { mutation: true, rpc: "accept_celebration_invitation", args: { p_notification_id: id }, map: (data) => ({ autoCelebrate: true, posted: data === true }) });
}
